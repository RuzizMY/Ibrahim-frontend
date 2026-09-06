"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fieldLabel, seriesColor } from "@/components/viz/ChartRenderer";
import { vizTypeList } from "@/components/viz/registry";
import { PanelRenderer } from "@/components/viz/PanelRenderer";
import { PlatformOptions } from "@/components/viz/panels/platform/PlatformOptions";
import { PLATFORM_PANEL_CATALOG } from "@/components/viz/panels/platform/rollups";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { api, isApiError } from "@/lib/api";
import type { ConnectorType } from "@/lib/api";
import type { Source } from "@/lib/api/endpoints/data-sources";
import type {
  CompareMode,
  CreateVisualizationInput,
  GraphConfig,
  QueryMode,
  VizType,
} from "@/lib/api/endpoints/visualizations";
import type { VizPanelConfig } from "@/lib/viz-types";
import {
  useDataSources,
  useDatasets,
  useVisualization,
  useCreateVisualization,
  useUpdateVisualization,
} from "@/hooks/api";
import { toVizDataset } from "@/lib/viz-adapt";
import {
  SQL_SOURCE_TYPES,
  TABULAR_SOURCE_TYPES,
  parseSqlColumns,
  parseSqlSchemas,
  quoteIdent,
  sqlTableRef,
  type SqlColumnMeta,
  type SqlTableMeta,
} from "@/lib/sql-introspect";
import { cn } from "@/lib/utils";
import {
  AreaChart,
  ArrowLeft,
  BarChart3,
  Database,
  Filter,
  GitFork,
  LayoutGrid,
  Layers,
  Leaf,
  Link2,
  LineChart,
  Loader2,
  Maximize2,
  PieChart,
  Play,
  Radar,
  Save,
  ScatterChart,
  Server,
  Table2,
  Target,
  CircleDot,
  Wand2,
} from "lucide-react";


const SOURCE_ICON: Partial<Record<ConnectorType, React.ElementType>> = {
  elasticsearch: Database,
  postgresql: Server,
  mysql: Server,
  mongodb: Leaf,
};

const SOURCE_KIND_LABEL: Partial<Record<ConnectorType, string>> = {
  elasticsearch: "Elasticsearch",
  postgresql: "PostgreSQL",
  mysql: "MySQL",
  mongodb: "MongoDB",
};

const QUERY_LANG: Partial<Record<ConnectorType, string>> = {
  elasticsearch: "Query DSL",
  postgresql: "SQL",
  mysql: "SQL",
  mongodb: "Aggregation",
};

const QUERY_TEMPLATE: Partial<Record<ConnectorType, string>> = {
  postgresql: `SELECT service, caller,
       count(*)        AS requests,
       avg(latency_ms) AS avg_latency
FROM   request_logs
WHERE  ts > now() - interval '1 hour'
GROUP  BY service, caller;`,
  mysql: `SELECT status,
       COUNT(*)   AS orders,
       SUM(total) AS revenue
FROM   orders
WHERE  created_at >= NOW() - INTERVAL 7 DAY
GROUP  BY status;`,
  elasticsearch: `GET logs-app-*/_search
{ "size": 0, "aggs": { "by_service": { "terms": { "field": "service.name" },
  "aggs": { "requests": { "value_count": { "field": "_id" } },
            "p95": { "percentiles": { "field": "event.duration" } } } } } }`,
};

// PLAN_12 D2 — the forms come from the registry, so this page and the dashboard
// studio cannot disagree about what can be rendered. Static dashboard furniture
// still belongs in dashboards; saved visualizations read data.
const BUILDER_TYPES: { type: VizType; label: string; icon: React.ElementType }[] = vizTypeList
  .filter((entry) => entry.capabilities.data)
  .map((entry) => ({ type: entry.type, label: entry.label, icon: entry.icon }));

// Single-value forms take exactly one metric; compare modes only apply to cartesian forms.
const SINGLE_METRIC_TYPES: VizType[] = ["pie", "donut", "radial", "treemap", "funnel"];
const COMPARABLE_TYPES: VizType[] = ["line", "area", "bar", "stacked-bar"];

const NONE = "__none";

/**
 * How this builder asks for data. `dataset` and `custom` are the shipped query
 * modes; `platform` is the third answer — a rollup of THIS product, which names
 * no dataset and no source and is stored as `queryMode: "static"` because
 * nothing about it goes through the planner.
 */
type DataMode = QueryMode | "platform";

interface GraphSuggestion {
  id: string;
  title: string;
  detail: string;
  query: string;
}

function sqlTextExpr(alias: string, column: string, prefix: string, sourceType?: ConnectorType): string {
  const col = `${alias}.${quoteIdent(column, sourceType)}`;
  const literal = `'${prefix.replace(/'/g, "''")}'`;
  return sourceType === "mysql"
    ? `CONCAT(${literal}, CAST(${col} AS CHAR))`
    : `${literal} || CAST(${col} AS TEXT)`;
}

function graphQueryForRelationship(table: SqlTableMeta, fk: SqlColumnMeta, sourceType?: ConnectorType): string | null {
  if (!fk.references?.table || !fk.references.column) return null;
  const childPk = table.columns.find((c) => c.isPrimaryKey)?.name ?? fk.name;
  const parentSchema = fk.references.schema ?? table.schema;
  const parentTable = fk.references.table;
  const parentPk = fk.references.column;
  const childLabel = `${table.name}.`;
  const parentLabel = `${parentTable}.`;
  return `SELECT
  ${sqlTextExpr("c", childPk, childLabel, sourceType)} AS source_node,
  ${sqlTextExpr("p", parentPk, parentLabel, sourceType)} AS target_node,
  '${table.name}.${fk.name} -> ${parentTable}.${parentPk}' AS edge_label,
  1 AS edge_weight
FROM ${sqlTableRef(table.schema, table.name, sourceType)} c
JOIN ${sqlTableRef(parentSchema, parentTable, sourceType)} p
  ON c.${quoteIdent(fk.name, sourceType)} = p.${quoteIdent(parentPk, sourceType)}
LIMIT 500;`;
}

function BuilderContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("id") ?? "";
  const initialType = searchParams.get("type") as VizType | null;

  // ── Live API: sources (tabular), datasets, and the existing viz when editing ──
  const sourcesQuery = useDataSources();
  const datasetsQuery = useDatasets();
  const existingQuery = useVisualization(editId);
  const createViz = useCreateVisualization();
  const updateViz = useUpdateVisualization();

  const tabularSources = useMemo<Source[]>(
    () => (sourcesQuery.data?.items ?? []).filter((s) => TABULAR_SOURCE_TYPES.includes(s.type)),
    [sourcesQuery.data],
  );
  const datasetList = useMemo(() => datasetsQuery.data?.items ?? [], [datasetsQuery.data]);

  // ── Form state ──
  const [name, setName] = useState("Untitled visualization");
  const [dataMode, setDataMode] = useState<DataMode>("dataset");
  const [platformConfig, setPlatformConfig] = useState<VizPanelConfig>({
    platform: { panel: "service-health" },
  });
  const [sourceId, setSourceId] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [customQuery, setCustomQuery] = useState("");
  const [type, setType] = useState<VizType>(
    initialType && BUILDER_TYPES.some((c) => c.type === initialType) ? initialType : "line",
  );
  const [xKey, setXKey] = useState("");
  const [seriesKeys, setSeriesKeys] = useState<string[]>([]);
  const [compare, setCompare] = useState<CompareMode>("overlay");

  // Graph mapping
  const [graphSource, setGraphSource] = useState("");
  const [graphTarget, setGraphTarget] = useState("");
  const [graphLabel, setGraphLabel] = useState(NONE);
  const [graphValue, setGraphValue] = useState(NONE);
  const [selectedSqlTable, setSelectedSqlTable] = useState("");

  const source = tabularSources.find((s) => s.id === sourceId);
  const selectedDataset = datasetList.find((d) => d.id === datasetId);
  const isSqlSource = !!source && SQL_SOURCE_TYPES.has(source.type);

  const sqlSchemasQuery = useQuery({
    queryKey: ["viz-builder-sql-schemas", sourceId],
    queryFn: () => api.dataSources.sqlSchemas(sourceId),
    enabled: dataMode === "custom" && isSqlSource && !!sourceId,
    staleTime: 60_000,
  });

  const sqlSchemas = useMemo(
    () => parseSqlSchemas(sqlSchemasQuery.data?.items ?? []),
    [sqlSchemasQuery.data],
  );

  const sqlTables = useMemo(
    () => sqlSchemas.flatMap((schema) => schema.tables),
    [sqlSchemas],
  );

  const selectedTableMeta = useMemo(() => {
    if (!selectedSqlTable) return undefined;
    const [schema, ...rest] = selectedSqlTable.split(".");
    const table = rest.join(".");
    return sqlTables.find((t) => t.schema === schema && t.name === table);
  }, [selectedSqlTable, sqlTables]);

  const sqlTableQuery = useQuery({
    queryKey: ["viz-builder-sql-table", sourceId, selectedTableMeta?.schema, selectedTableMeta?.name],
    queryFn: () => api.dataSources.sqlTable(sourceId, selectedTableMeta!.schema, selectedTableMeta!.name),
    enabled: dataMode === "custom" && isSqlSource && !!sourceId && !!selectedTableMeta,
    staleTime: 60_000,
  });

  const selectedTableWithColumns = useMemo<SqlTableMeta | undefined>(() => {
    if (!selectedTableMeta) return undefined;
    const columns = parseSqlColumns(sqlTableQuery.data);
    return columns.length > 0 ? { ...selectedTableMeta, columns } : selectedTableMeta;
  }, [selectedTableMeta, sqlTableQuery.data]);

  const graphSuggestions = useMemo<GraphSuggestion[]>(() => {
    if (!selectedTableWithColumns || !source) return [];
    return selectedTableWithColumns.columns
      .filter((c) => c.isForeignKey && c.references?.table && c.references.column)
      .map((fk) => {
        const query = graphQueryForRelationship(selectedTableWithColumns, fk, source.type);
        if (!query || !fk.references) return null;
        return {
          id: `${selectedTableWithColumns.schema}.${selectedTableWithColumns.name}.${fk.name}`,
          title: `${selectedTableWithColumns.name}.${fk.name}`,
          detail: `${fk.references.schema ? `${fk.references.schema}.` : ""}${fk.references.table}.${fk.references.column}`,
          query,
        };
      })
      .filter((s): s is GraphSuggestion => s !== null);
  }, [selectedTableWithColumns, source]);

  // ── Prefill from an existing visualization (runs once when it loads) ──
  const prefilled = useRef(false);
  useEffect(() => {
    const v = existingQuery.data;
    if (!v || prefilled.current) return;
    prefilled.current = true;
    setName(v.name);
    setType(v.type);
    // The stored `static` mode is shared with dashboard furniture, so the TYPE
    // is what says this is a platform rollup — a text panel opened here would
    // otherwise be mistaken for one.
    if (v.type === "platform") {
      setDataMode("platform");
      setPlatformConfig({ platform: v.config?.platform ?? { panel: "service-health" } });
    } else {
      setDataMode(v.queryMode);
      if (v.queryMode === "custom") {
        setSourceId(v.sourceId ?? "");
        setCustomQuery(v.customQuery ?? "");
      } else {
        setDatasetId(v.datasetId ?? "");
      }
    }
    setXKey(v.xKey);
    setSeriesKeys(v.seriesKeys);
    setCompare(v.compare);
    if (v.graph) {
      setGraphSource(v.graph.sourceKey);
      setGraphTarget(v.graph.targetKey);
      setGraphLabel(v.graph.labelKey ?? NONE);
      setGraphValue(v.graph.valueKey ?? NONE);
    }
  }, [existingQuery.data]);

  // ── Sensible defaults once the lists load (skipped while editing) ──
  useEffect(() => {
    if (editId) return;
    if (!sourceId && tabularSources.length > 0) setSourceId(tabularSources[0].id);
  }, [editId, sourceId, tabularSources]);

  useEffect(() => {
    setSelectedSqlTable("");
  }, [sourceId]);

  useEffect(() => {
    if (selectedSqlTable || sqlTables.length === 0) return;
    setSelectedSqlTable(`${sqlTables[0].schema}.${sqlTables[0].name}`);
  }, [selectedSqlTable, sqlTables]);

  useEffect(() => {
    if (editId) return;
    if (dataMode === "dataset" && !datasetId && datasetList.length > 0) {
      setDatasetId(datasetList[0].id);
    }
  }, [editId, dataMode, datasetId, datasetList]);

  // Entering custom mode with an empty editor → seed the source's template.
  useEffect(() => {
    if (dataMode === "custom" && customQuery.trim() === "" && source) {
      setCustomQuery(QUERY_TEMPLATE[source.type] ?? "");
    }
  }, [dataMode, customQuery, source]);

  // ── Debounce the custom query so preview fires ~500ms after typing stops ──
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(customQuery), 500);
    return () => clearTimeout(t);
  }, [customQuery]);

  // ── Preview: custom → (sourceId, debouncedQuery); dataset → its (sourceId, query) ──
  const previewInput = useMemo(() => {
    if (dataMode === "custom") return { sourceId, query: debouncedQuery };
    return { sourceId: selectedDataset?.sourceId ?? "", query: selectedDataset?.query ?? "" };
  }, [dataMode, sourceId, debouncedQuery, selectedDataset]);

  const previewQuery = useQuery({
    queryKey: ["viz-preview", previewInput.sourceId, previewInput.query],
    queryFn: () => api.datasets.preview({ sourceId: previewInput.sourceId, query: previewInput.query }),
    enabled: !!previewInput.sourceId && previewInput.query.trim().length > 0,
  });

  const previewDataset = useMemo(() => {
    if (!previewQuery.data) return undefined;
    return toVizDataset(
      {
        id: "preview",
        label: dataMode === "dataset" ? selectedDataset?.label ?? "Preview" : "Preview",
        sourceId: previewInput.sourceId,
        query: previewInput.query,
      },
      previewQuery.data,
    );
  }, [previewQuery.data, dataMode, selectedDataset, previewInput]);

  const dataset = previewDataset;
  const dimensions = useMemo(() => dataset?.fields.filter((f) => f.kind === "dimension") ?? [], [dataset]);
  const metrics = useMemo(() => dataset?.fields.filter((f) => f.kind === "metric") ?? [], [dataset]);

  // Keep chart selections valid when the previewed fields change.
  useEffect(() => {
    if (!dataset) return;
    if (!dataset.fields.some((f) => f.key === xKey && f.kind === "dimension")) {
      setXKey(dimensions[0]?.key ?? "");
    }
    setSeriesKeys((prev) => {
      const valid = prev.filter((k) => metrics.some((m) => m.key === k));
      return valid.length > 0 ? valid : metrics.slice(0, 2).map((m) => m.key);
    });
    const keys = dataset.fields.map((f) => f.key);
    const suggestedSource = keys.find((k) => /^(source|from)(_node|_id|_key)?$/i.test(k)) ?? dimensions[0]?.key ?? keys[0] ?? "";
    const suggestedTarget = keys.find((k) => /^(target|to)(_node|_id|_key)?$/i.test(k)) ?? dimensions.find((f) => f.key !== suggestedSource)?.key ?? keys.find((k) => k !== suggestedSource) ?? "";
    const suggestedLabel = keys.find((k) => /^(edge_)?label$/i.test(k));
    const suggestedValue = metrics.find((m) => /^(edge_)?(weight|value|count)$/i.test(m.key));
    if (!keys.includes(graphSource)) setGraphSource(suggestedSource);
    if (!keys.includes(graphTarget) || graphTarget === graphSource) {
      const second = suggestedTarget || dimensions[1]?.key || keys.find((k) => k !== suggestedSource);
      setGraphTarget(second ?? "");
    }
    if (graphLabel === NONE && suggestedLabel) setGraphLabel(suggestedLabel);
    if (graphValue === NONE && suggestedValue) setGraphValue(suggestedValue.key);
    if (graphLabel !== NONE && !keys.includes(graphLabel)) setGraphLabel(NONE);
    if (graphValue !== NONE && !metrics.some((m) => m.key === graphValue)) setGraphValue(NONE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset, dimensions, metrics]);

  const isPlatform = dataMode === "platform";
  const isGraph = type === "graph";
  const isTable = type === "table";
  const singleMetric = SINGLE_METRIC_TYPES.includes(type);
  const comparable = COMPARABLE_TYPES.includes(type) && seriesKeys.length > 1;
  const effectiveSeries = isTable ? [] : singleMetric ? seriesKeys.slice(0, 1) : seriesKeys;

  const toggleMetric = (key: string) => {
    setSeriesKeys((prev) => {
      if (singleMetric) return [key];
      if (prev.includes(key)) return prev.length > 1 ? prev.filter((k) => k !== key) : prev;
      return metrics.filter((m) => [...prev, key].includes(m.key)).map((m) => m.key);
    });
  };

  const graphMapping: GraphConfig | undefined = isGraph
    ? {
        sourceKey: graphSource,
        targetKey: graphTarget,
        labelKey: graphLabel === NONE ? undefined : graphLabel,
        valueKey: graphValue === NONE ? undefined : graphValue,
      }
    : undefined;

  const saving = createViz.isPending || updateViz.isPending;

  const applySqlTableQuery = () => {
    if (!selectedTableWithColumns || !source) return;
    setCustomQuery(`SELECT *
FROM ${sqlTableRef(selectedTableWithColumns.schema, selectedTableWithColumns.name, source.type)}
LIMIT 100;`);
  };

  const applyGraphSuggestion = (suggestion: GraphSuggestion) => {
    setType("graph");
    setCustomQuery(suggestion.query);
    setGraphSource("source_node");
    setGraphTarget("target_node");
    setGraphLabel("edge_label");
    setGraphValue("edge_weight");
    setDebouncedQuery(suggestion.query);
  };

  const handleSave = async () => {
    if (dataMode === "dataset" && !datasetId) {
      toast.error("Pick a dataset before saving.");
      return;
    }
    if (dataMode === "custom" && (!sourceId || customQuery.trim() === "")) {
      toast.error("Pick a source and write a query before saving.");
      return;
    }
    // A platform rollup has no preview to run: it draws itself, live.
    if (!isPlatform && !dataset) {
      toast.error("Run the query to load a preview before saving.");
      return;
    }
    if (isPlatform && !platformConfig.platform?.panel) {
      toast.error("Pick a rollup before saving.");
      return;
    }

    const body: CreateVisualizationInput = isPlatform
      ? {
          name,
          description: existingQuery.data?.description || undefined,
          type: "platform",
          // Stored `static`: no dataset, no source, nothing for the planner.
          // The server enforces the same pairing, so this is the shape it takes
          // or it is refused.
          queryMode: "static",
          xKey: "",
          seriesKeys: [],
          compare: "overlay",
          graph: null,
          config: platformConfig,
          query: null,
        }
      : {
          name,
          description: existingQuery.data?.description || undefined,
          type,
          queryMode: dataMode as QueryMode,
          datasetId: dataMode === "dataset" ? datasetId : undefined,
          sourceId: dataMode === "custom" ? sourceId : undefined,
          customQuery: dataMode === "custom" ? customQuery : undefined,
          xKey: isTable ? "" : xKey,
          seriesKeys: isGraph || isTable ? [] : effectiveSeries,
          compare: comparable ? compare : "overlay",
          graph: graphMapping ?? null,
        };

    try {
      const result = editId
        ? await updateViz.mutateAsync({ id: editId, body })
        : await createViz.mutateAsync(body);
      toast.success(editId ? "Visualization updated" : "Visualization created");
      router.push(`/visualize/view?id=${result.id}`);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not save visualization", "Save failed");
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="icon" onClick={() => router.push("/visualize")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-9 max-w-xs border-transparent bg-transparent text-lg font-semibold focus-visible:border-input"
          />
        </div>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          {editId ? "Update" : "Save"}
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* ── Config ── */}
        <Card className="lg:col-span-1 h-fit">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Configuration</CardTitle>
            <CardDescription className="text-xs">Source, query, form, and fields</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs text-muted-foreground">Data</Label>
                {dataMode === "custom" && source && (
                  <Badge variant="outline" className="text-[10px]">
                    {QUERY_LANG[source.type] ?? source.type}
                  </Badge>
                )}
              </div>
              <Tabs
                value={dataMode}
                onValueChange={(v) => setDataMode((v as DataMode | null) ?? "dataset")}
              >
                <TabsList className="w-full">
                  <TabsTrigger value="dataset" className="flex-1 text-xs">Saved dataset</TabsTrigger>
                  <TabsTrigger value="custom" className="flex-1 text-xs">Custom query</TabsTrigger>
                  <TabsTrigger value="platform" className="flex-1 text-xs">Platform</TabsTrigger>
                </TabsList>
              </Tabs>

              {isPlatform ? (
                <div className="space-y-2 pt-1">
                  <PlatformOptions
                    config={platformConfig}
                    onChange={(patch) =>
                      setPlatformConfig((current) => ({
                        ...current,
                        platform: { ...current.platform, ...patch.platform },
                      }))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    A rollup reads this workspace directly — no dataset, no connection, and no query to
                    run. It shows what the matching screen shows, with your own access.
                  </p>
                </div>
              ) : dataMode === "dataset" ? (
                <QueryState
                  isLoading={datasetsQuery.isLoading}
                  isError={datasetsQuery.isError}
                  error={datasetsQuery.error}
                  isEmpty={datasetList.length === 0}
                  emptyTitle="No datasets"
                  emptyText="Create a dataset first to build from it."
                  onRetry={() => datasetsQuery.refetch()}
                >
                  <div className="space-y-2">
                    <Select
                      value={datasetId}
                      onValueChange={(v) => setDatasetId(v ?? "")}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select a dataset" />
                      </SelectTrigger>
                      <SelectContent>
                        {datasetList.map((d) => (
                          <SelectItem key={d.id} value={d.id}>
                            {d.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedDataset && (
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">
                          {previewDataset ? `${previewDataset.rows.length} rows` : "Loading preview…"}
                        </p>
                        <pre className="max-h-36 overflow-auto rounded-md border border-border/60 bg-muted/40 p-2 font-mono text-[10px] leading-relaxed text-muted-foreground whitespace-pre-wrap">
                          {selectedDataset.query}
                        </pre>
                      </div>
                    )}
                  </div>
                </QueryState>
              ) : (
                <div className="space-y-2">
                  <Select value={sourceId} onValueChange={(v) => setSourceId(v ?? "")}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select a data source" />
                    </SelectTrigger>
                    <SelectContent>
                      {tabularSources.map((s) => {
                        const Icon = SOURCE_ICON[s.type] ?? Database;
                        return (
                          <SelectItem key={s.id} value={s.id}>
                            <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                            {s.name}
                            <span className="text-xs text-muted-foreground">
                              {SOURCE_KIND_LABEL[s.type] ?? s.type}
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  {source && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full shrink-0",
                          source.status === "connected" ? "bg-emerald-500" : "bg-destructive",
                        )}
                      />
                      {source.statusMessage ?? source.status}
                    </div>
                  )}
                  {isSqlSource && (
                    <div className="space-y-2 rounded-md border border-border/60 bg-muted/20 p-2.5">
                      <div className="flex items-center gap-2">
                        <Select value={selectedSqlTable} onValueChange={(v) => setSelectedSqlTable(v ?? "")}>
                          <SelectTrigger className="h-8 flex-1">
                            <SelectValue placeholder={sqlSchemasQuery.isLoading ? "Loading tables..." : "Select table"} />
                          </SelectTrigger>
                          <SelectContent>
                            {sqlSchemas.map((schema) => (
                              <SelectGroup key={schema.name}>
                                <SelectLabel className="text-[10px] font-medium uppercase tracking-wide">
                                  {schema.name}
                                </SelectLabel>
                                {schema.tables.map((table) => (
                                  <SelectItem key={`${table.schema}.${table.name}`} value={`${table.schema}.${table.name}`}>
                                    <Table2 className="h-3.5 w-3.5 text-muted-foreground" />
                                    {table.name}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 shrink-0"
                          disabled={!selectedTableWithColumns}
                          onClick={applySqlTableQuery}
                        >
                          <Table2 className="mr-1.5 h-3.5 w-3.5" />
                          Use table
                        </Button>
                      </div>

                      {sqlTableQuery.isFetching ? (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Loading keys...
                        </div>
                      ) : graphSuggestions.length > 0 ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                            <Link2 className="h-3.5 w-3.5" />
                            Relationships
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {graphSuggestions.map((suggestion) => (
                              <button
                                key={suggestion.id}
                                type="button"
                                className="rounded-md border border-border/70 bg-background px-2 py-1 text-left text-[11px] transition-colors hover:border-primary/50 hover:bg-primary/5"
                                onClick={() => applyGraphSuggestion(suggestion)}
                                title={suggestion.detail}
                              >
                                <span className="flex items-center gap-1.5 font-mono text-foreground">
                                  <GitFork className="h-3 w-3 text-primary" />
                                  {suggestion.title}
                                </span>
                                <span className="block max-w-[220px] truncate text-muted-foreground">
                                  {suggestion.detail}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : selectedTableWithColumns && !sqlTableQuery.isError ? (
                        <p className="text-xs text-muted-foreground">No foreign keys found for this table.</p>
                      ) : null}

                      {sqlSchemasQuery.isError && (
                        <p className="text-xs text-destructive">
                          {isApiError(sqlSchemasQuery.error)
                            ? sqlSchemasQuery.error.message
                            : "Could not load SQL tables."}
                        </p>
                      )}
                      {sqlTableQuery.isError && (
                        <p className="text-xs text-destructive">
                          {isApiError(sqlTableQuery.error)
                            ? sqlTableQuery.error.message
                            : "Could not load table keys."}
                        </p>
                      )}
                    </div>
                  )}
                  <Textarea
                    value={customQuery}
                    onChange={(e) => setCustomQuery(e.target.value)}
                    spellCheck={false}
                    className="min-h-36 font-mono text-[11px] leading-relaxed"
                    placeholder={source ? QUERY_TEMPLATE[source.type] ?? "" : "SELECT …"}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      {previewQuery.isFetching
                        ? "Running…"
                        : previewDataset
                          ? `${previewDataset.rows.length} rows · ${previewDataset.fields.length} columns`
                          : "Preview updates as you type."}
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setDebouncedQuery(customQuery);
                        previewQuery.refetch();
                      }}
                      disabled={!sourceId || customQuery.trim() === ""}
                    >
                      <Play className="mr-1.5 h-3 w-3" />
                      Run query
                    </Button>
                  </div>
                  {previewQuery.isError && (
                    <p className="text-xs text-destructive">
                      {isApiError(previewQuery.error)
                        ? previewQuery.error.message
                        : "Query failed."}
                    </p>
                  )}
                  {previewDataset && (
                    <div className="flex flex-wrap gap-1">
                      {previewDataset.fields.map((f) => (
                        <Badge
                          key={f.key}
                          variant="outline"
                          className={cn(
                            "text-[10px]",
                            f.kind === "metric" ? "border-primary/40 text-primary" : "text-muted-foreground",
                          )}
                        >
                          {f.label}
                          <span className="ml-1 opacity-60">{f.kind === "metric" ? "#" : "abc"}</span>
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* A rollup IS its form — there is no shape to pick, because the
                rollup already decided how it draws itself. */}
            {!isPlatform && (
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Visualization type</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {BUILDER_TYPES.map(({ type: t, label, icon: Icon }) => (
                  <button
                    key={t}
                    onClick={() => setType(t)}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-lg border px-1 py-2 text-[10px] transition-colors cursor-pointer",
                      type === t
                        ? "border-primary/60 bg-primary/10 text-primary font-medium"
                        : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>
            </div>
            )}

            {isPlatform ? null : isGraph ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">Source node</Label>
                    <Select value={graphSource} onValueChange={(v) => setGraphSource(v ?? "")}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(dataset?.fields ?? []).map((f) => (
                          <SelectItem key={f.key} value={f.key}>
                            {f.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">Target node</Label>
                    <Select value={graphTarget} onValueChange={(v) => setGraphTarget(v ?? "")}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(dataset?.fields ?? []).map((f) => (
                          <SelectItem key={f.key} value={f.key}>
                            {f.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">Edge label</Label>
                    <Select value={graphLabel} onValueChange={(v) => setGraphLabel(v ?? NONE)}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>None</SelectItem>
                        {(dataset?.fields ?? []).map((f) => (
                          <SelectItem key={f.key} value={f.key}>
                            {f.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">Edge weight</Label>
                    <Select value={graphValue} onValueChange={(v) => setGraphValue(v ?? NONE)}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>None</SelectItem>
                        {metrics.map((m) => (
                          <SelectItem key={m.key} value={m.key}>
                            {m.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Each row becomes one edge: source → target. Weight drives edge thickness and animates the heaviest paths.
                </p>
              </>
            ) : isTable ? (
              <div className="rounded-md border border-border/60 bg-muted/20 p-3 text-xs text-muted-foreground">
                Table visualizations show the columns returned by the selected dataset or custom data-source query.
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">
                    {type === "scatter" ? "Point label" : "X axis / category"}
                  </Label>
                  <Select value={xKey} onValueChange={(v) => setXKey(v ?? "")}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {dimensions.map((f) => (
                        <SelectItem key={f.key} value={f.key}>
                          {f.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">
                    Metrics
                    {singleMetric && <span className="ml-1">(this form takes one)</span>}
                    {type === "scatter" && <span className="ml-1">(X, Y, optional size)</span>}
                  </Label>
                  <div className="flex flex-wrap gap-1.5">
                    {metrics.map((m) => {
                      const active = effectiveSeries.includes(m.key);
                      return (
                        <button
                          key={m.key}
                          onClick={() => toggleMetric(m.key)}
                          className={cn(
                            "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors cursor-pointer",
                            active
                              ? "border-primary/50 bg-primary/10 text-foreground"
                              : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          <span
                            className={cn("h-2 w-2 rounded-full shrink-0", !active && "opacity-30")}
                            style={{ backgroundColor: dataset ? seriesColor(dataset, m.key) : undefined }}
                          />
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {comparable && (
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">Compare series</Label>
                    <Tabs
                      value={compare}
                      onValueChange={(v) => setCompare((v as CompareMode | null) ?? "overlay")}
                    >
                      <TabsList className="w-full">
                        <TabsTrigger value="overlay" className="flex-1 text-xs">Overlay</TabsTrigger>
                        <TabsTrigger value="side-by-side" className="flex-1 text-xs">Side by side</TabsTrigger>
                        <TabsTrigger value="normalized" className="flex-1 text-xs">Normalized</TabsTrigger>
                      </TabsList>
                    </Tabs>
                    <p className="text-xs text-muted-foreground">
                      {compare === "overlay" && "All series share one axis."}
                      {compare === "side-by-side" && "One panel per series, hover synced across panels."}
                      {compare === "normalized" && "Each series scaled to % of its own max — compares shape, not magnitude."}
                    </p>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {/* ── Preview ── */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-sm font-medium">{name}</CardTitle>
              <CardDescription className="text-xs">
                {isPlatform
                  ? (platformConfig.platform?.panel
                      ? PLATFORM_PANEL_CATALOG[platformConfig.platform.panel].hint
                      : "Pick a rollup to preview it.")
                  : dataset?.label}
                {!isPlatform && !isGraph && effectiveSeries.length > 0 && dataset && (
                  <> · {effectiveSeries.map((k) => fieldLabel(dataset, k)).join(", ")}</>
                )}
                {!isPlatform && isGraph && dataset && graphMapping?.sourceKey && graphMapping?.targetKey && (
                  <> · {fieldLabel(dataset, graphMapping.sourceKey)} → {fieldLabel(dataset, graphMapping.targetKey)}</>
                )}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="capitalize text-xs">
                {isPlatform
                  ? (platformConfig.platform?.panel
                      ? PLATFORM_PANEL_CATALOG[platformConfig.platform.panel].label
                      : "platform")
                  : type.replace("-", " ")}
              </Badge>
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                disabled={!editId}
                title={editId ? "Open full view in new tab" : "Save first to open full view"}
                onClick={() => editId && window.open(`/visualize/view?id=${editId}`, "_blank")}
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {isPlatform ? (
              // Live, not previewed: the rollup fetches its own data, so what is
              // shown here is the panel itself rather than a rendering of a
              // preview query that would not exist once it is saved.
              <PanelRenderer
                type="platform"
                dataset={null}
                config={platformConfig}
                xKey=""
                seriesKeys={[]}
                compare="overlay"
                height={420}
              />
            ) : previewQuery.isLoading && (previewQuery.isFetching || !dataset) ? (
              <div className="flex h-[420px] flex-col items-center justify-center gap-2 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin" />
                <p className="text-sm">Running query…</p>
              </div>
            ) : previewQuery.isError ? (
              <div className="flex h-[420px] flex-col items-center justify-center gap-2 text-muted-foreground">
                <Play className="h-6 w-6" />
                <p className="text-sm">
                  {isApiError(previewQuery.error) ? previewQuery.error.message : "Query failed."}
                </p>
              </div>
            ) : dataset ? (
              <PanelRenderer
                type={type}
                dataset={dataset}
                config={{}}
                xKey={xKey}
                seriesKeys={effectiveSeries}
                compare={comparable ? compare : "overlay"}
                graph={graphMapping}
                height={420}
              />
            ) : (
              <div className="flex h-[420px] flex-col items-center justify-center gap-2 text-muted-foreground">
                <Play className="h-6 w-6" />
                <p className="text-sm">
                  {dataMode === "custom"
                    ? "Write a query to preview."
                    : "Pick a dataset to preview."}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function BuilderPage() {
  return (
    <Suspense>
      <BuilderContent />
    </Suspense>
  );
}
