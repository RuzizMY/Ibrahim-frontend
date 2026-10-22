"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { EmptyState, Eyebrow, FilterChips, Frame, Panel, Pill, StatusDot } from "@/components/ops";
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
  AlertCircle,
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
    <div className="space-y-4 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-start gap-2">
          <Button variant="ghost" size="icon" className="-ml-2 mt-4" onClick={() => router.push("/visualize")}>
            <ArrowLeft className="size-4" />
          </Button>
          <div className="min-w-0">
            <Eyebrow>visualize · {editId ? "edit" : "new"}</Eyebrow>
            <Input
              value={name}
              aria-label="Visualization name"
              onChange={(e) => setName(e.target.value)}
              className="-ml-2.5 mt-0.5 h-9 max-w-md border-transparent bg-transparent px-2.5 text-2xl font-semibold tracking-tight shadow-none focus-visible:border-input md:text-2xl dark:bg-transparent"
            />
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Pick where the data comes from, then how it is drawn.
            </p>
          </div>
        </div>
        {/* The one brand CTA on this screen — teal via `cta`. */}
        <Button size="sm" className="cta" onClick={handleSave} disabled={saving}>
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
          {editId ? "Update" : "Save"}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {/* ── Config ── */}
        <Frame
          className="h-fit lg:col-span-1"
          crumbs={["visualize", "builder", "configuration"]}
          bodyClassName="space-y-3"
        >
            <Panel
              title="Data"
              meta={dataMode === "custom" && source ? QUERY_LANG[source.type] ?? source.type : undefined}
            >
             <div className="space-y-3">
              <FilterChips<DataMode>
                className="-mx-1 border-b-0 px-0 py-0"
                value={dataMode}
                onChange={setDataMode}
                options={[
                  { value: "dataset", label: "Saved dataset" },
                  { value: "custom", label: "Custom query" },
                  { value: "platform", label: "Platform" },
                ]}
              />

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
                  <p className="text-[11px] text-fg-subtle">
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
                        <p className="tabular-nums text-[11px] text-fg-subtle">
                          {previewDataset ? `${previewDataset.rows.length} rows` : "Loading preview…"}
                        </p>
                        <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-card p-2 font-mono text-[11px] leading-5 text-muted-foreground">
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
                            <Icon className="size-3.5 text-fg-subtle" />
                            {s.name}
                            <span className="text-[11px] text-fg-subtle">
                              {SOURCE_KIND_LABEL[s.type] ?? s.type}
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  {source && (
                    <div className="flex items-center gap-2 text-[11px] text-fg-subtle">
                      <StatusDot status={source.status === "connected" ? "ok" : "error"} />
                      {source.statusMessage ?? source.status}
                    </div>
                  )}
                  {isSqlSource && (
                    <div className="space-y-2 rounded-md border border-border bg-card p-2.5">
                      <div className="flex items-center gap-2">
                        <Select value={selectedSqlTable} onValueChange={(v) => setSelectedSqlTable(v ?? "")}>
                          <SelectTrigger className="h-8 flex-1">
                            <SelectValue placeholder={sqlSchemasQuery.isLoading ? "Loading tables..." : "Select table"} />
                          </SelectTrigger>
                          <SelectContent>
                            {sqlSchemas.map((schema) => (
                              <SelectGroup key={schema.name}>
                                <SelectLabel className="text-[11px] font-medium">
                                  {schema.name}
                                </SelectLabel>
                                {schema.tables.map((table) => (
                                  <SelectItem key={`${table.schema}.${table.name}`} value={`${table.schema}.${table.name}`}>
                                    <Table2 className="size-3.5 text-fg-subtle" />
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
                          <Table2 className="size-3.5" />
                          Use table
                        </Button>
                      </div>

                      {sqlTableQuery.isFetching ? (
                        <div className="flex items-center gap-2 text-[11px] text-fg-subtle">
                          <Loader2 className="size-3.5 animate-spin" />
                          Loading keys...
                        </div>
                      ) : graphSuggestions.length > 0 ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                            <Link2 className="size-3.5 text-fg-subtle" />
                            Relationships
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {graphSuggestions.map((suggestion) => (
                              <button
                                key={suggestion.id}
                                type="button"
                                className="rounded-md border border-border bg-elev-2 px-2 py-1 text-left text-[11px] transition-colors duration-200 hover:border-border-strong hover:bg-elev-3"
                                onClick={() => applyGraphSuggestion(suggestion)}
                                title={suggestion.detail}
                              >
                                <span className="flex items-center gap-1.5 text-foreground">
                                  <GitFork className="size-3 text-fg-subtle" />
                                  {suggestion.title}
                                </span>
                                <span className="block max-w-[220px] truncate text-fg-subtle">
                                  {suggestion.detail}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : selectedTableWithColumns && !sqlTableQuery.isError ? (
                        <p className="text-[11px] text-fg-subtle">No foreign keys found for this table.</p>
                      ) : null}

                      {sqlSchemasQuery.isError && (
                        <p className="text-xs text-error">
                          {isApiError(sqlSchemasQuery.error)
                            ? sqlSchemasQuery.error.message
                            : "Could not load SQL tables."}
                        </p>
                      )}
                      {sqlTableQuery.isError && (
                        <p className="text-xs text-error">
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
                    className="min-h-36 font-mono text-xs leading-5"
                    placeholder={source ? QUERY_TEMPLATE[source.type] ?? "" : "SELECT …"}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <p className="tabular-nums text-[11px] text-fg-subtle">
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
                      <Play className="size-3" />
                      Run query
                    </Button>
                  </div>
                  {previewQuery.isError && (
                    <p className="text-xs text-error">
                      {isApiError(previewQuery.error)
                        ? previewQuery.error.message
                        : "Query failed."}
                    </p>
                  )}
                  {previewDataset && (
                    <div className="flex flex-wrap gap-1">
                      {previewDataset.fields.map((f) => (
                        <Pill
                          key={f.key}
                          className={cn(
                            "px-2 text-[11px]",
                            f.kind === "metric" && "border-border-strong text-foreground",
                          )}
                        >
                          {f.label}
                          <span className="ml-1 text-fg-subtle">{f.kind === "metric" ? "#" : "abc"}</span>
                        </Pill>
                      ))}
                    </div>
                  )}
                </div>
              )}
             </div>
            </Panel>

            {/* A rollup IS its form — there is no shape to pick, because the
                rollup already decided how it draws itself. */}
            {!isPlatform && (
            <Panel title="Visualization type">
              <div className="grid grid-cols-4 gap-1.5">
                {BUILDER_TYPES.map(({ type: t, label, icon: Icon }) => (
                  <button
                    key={t}
                    onClick={() => setType(t)}
                    className={cn(
                      "flex cursor-pointer flex-col items-center gap-1 rounded-md border px-1 py-2 text-[11px] transition-colors duration-200",
                      type === t
                        ? "border-border-strong bg-elev-3 font-medium text-foreground"
                        : "border-border text-fg-subtle hover:bg-elev-3 hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4" />
                    {label}
                  </button>
                ))}
              </div>
            </Panel>
            )}

            {isPlatform ? null : isGraph ? (
              <Panel title="Edges">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label className="text-[11px] font-normal text-fg-subtle">Source node</Label>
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
                    <Label className="text-[11px] font-normal text-fg-subtle">Target node</Label>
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
                    <Label className="text-[11px] font-normal text-fg-subtle">Edge label</Label>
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
                    <Label className="text-[11px] font-normal text-fg-subtle">Edge weight</Label>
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
                <p className="mt-3 text-[11px] text-fg-subtle">
                  Each row becomes one edge: source → target. Weight drives edge thickness and animates the heaviest paths.
                </p>
              </Panel>
            ) : isTable ? (
              <Panel title="Columns">
                <p className="text-[11px] text-fg-subtle">
                  Table visualizations show the columns returned by the selected dataset or custom data-source query.
                </p>
              </Panel>
            ) : (
              <Panel title="Fields">
               <div className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-[11px] font-normal text-fg-subtle">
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
                  <Label className="text-[11px] font-normal text-fg-subtle">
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
                            "flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition-colors duration-200",
                            active
                              ? "border-border-strong bg-elev-3 text-foreground"
                              : "border-border text-fg-subtle hover:bg-elev-3 hover:text-foreground",
                          )}
                        >
                          <span
                            className={cn("size-1.5 shrink-0 rounded-full", !active && "opacity-30")}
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
                    <Label className="text-[11px] font-normal text-fg-subtle">Compare series</Label>
                    <FilterChips<CompareMode>
                      className="-mx-1 border-b-0 px-0 py-0"
                      value={compare}
                      onChange={setCompare}
                      options={[
                        { value: "overlay", label: "Overlay" },
                        { value: "side-by-side", label: "Side by side" },
                        { value: "normalized", label: "Normalized" },
                      ]}
                    />
                    <p className="text-[11px] text-fg-subtle">
                      {compare === "overlay" && "All series share one axis."}
                      {compare === "side-by-side" && "One panel per series, hover synced across panels."}
                      {compare === "normalized" && "Each series scaled to % of its own max — compares shape, not magnitude."}
                    </p>
                  </div>
                )}
               </div>
              </Panel>
            )}
        </Frame>

        {/* ── Preview ── */}
        <Frame
          className="lg:col-span-2"
          crumbs={["visualize", "preview", name || "untitled"]}
          right={
            <>
              <Pill className="px-2 py-0 text-[11px]">
                {isPlatform
                  ? (platformConfig.platform?.panel
                      ? PLATFORM_PANEL_CATALOG[platformConfig.platform.panel].label
                      : "platform")
                  : type.replace("-", " ")}
              </Pill>
              <Button
                variant="ghost"
                size="icon"
                className="size-6"
                disabled={!editId}
                title={editId ? "Open full view in new tab" : "Save first to open full view"}
                onClick={() => editId && window.open(`/visualize/view?id=${editId}`, "_blank")}
              >
                <Maximize2 className="size-3.5" />
              </Button>
            </>
          }
        >
              <p className="truncate text-[11px] text-fg-subtle">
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
              </p>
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
              <div className="flex h-[420px] flex-col items-center justify-center gap-2 text-fg-subtle">
                <Loader2 className="size-5 animate-spin" />
                <p className="text-[13px] text-muted-foreground">Running query…</p>
              </div>
            ) : previewQuery.isError ? (
              <EmptyState
                className="h-[420px]"
                icon={<AlertCircle />}
                title="The query failed"
                description={isApiError(previewQuery.error) ? previewQuery.error.message : "Query failed."}
              />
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
              <EmptyState
                className="h-[420px]"
                icon={<Play />}
                title="Nothing to preview yet"
                description={
                  dataMode === "custom"
                    ? "Write a query to preview."
                    : "Pick a dataset to preview."
                }
              />
            )}
        </Frame>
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
