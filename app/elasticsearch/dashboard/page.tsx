"use client";

import { useState } from "react";
import { useLayoutStore } from "@/lib/store";
import { api } from "@/lib/api";
import { QueryState } from "@/components/api/QueryState";
import { IndexSettingsDialog } from "@/components/elasticsearch/IndexSettingsDialog";
import { useEsIndexSettings } from "@/hooks/api/useEsIndexAdmin";
import { Badge } from "@/components/ui/badge";
import { useQuery } from "@tanstack/react-query";
import type { FieldTimeRange } from "@/lib/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Database,
  Activity,
  HardDrive,
  FileText,
  Clock,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  BarChart2,
  LineChart as LineChartIcon,
  Settings2,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from "recharts";

// ---- narrowing helpers (data comes back as `unknown`) ----
function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function toNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function toString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function formatBucketTime(item: Record<string, unknown>): string {
  const label = toString(item.key_as_string);
  const source = label || (typeof item.key === "number" ? new Date(item.key).toISOString() : "");
  const parsed = source ? new Date(source) : null;
  if (parsed && !Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return label;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function readStr(row: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const v = row[key];
    if (v !== undefined && v !== null && v !== "") return String(v);
  }
  return "";
}

// Sum a numeric field across indices matching the selected index/pattern.
function sumIndexField(items: unknown[], index: string, field: string): number {
  const wildcard = index === "*" || index === "";
  return items.reduce((sum: number, raw) => {
    const row = toRecord(raw);
    const name = readStr(row, "name", "index");
    if (!wildcard && name !== index) return sum;
    return sum + toNumber(row[field]);
  }, 0);
}


interface ChartPoint {
  time: string;
  count: number;
}

const HEALTH_STYLES: Record<string, { text: string; color: string }> = {
  green: { text: "Green", color: "text-emerald-500" },
  yellow: { text: "Yellow", color: "text-amber-500" },
  red: { text: "Red", color: "text-destructive" },
  unknown: { text: "Unknown", color: "text-muted-foreground" },
};

export default function DashboardPage() {
  const { selectedSource, selectedSourceType, selectedIndex } = useLayoutStore();
  const [editing, setEditing] = useState(false);

  const isEs = !!selectedSource && selectedSourceType === "elasticsearch";
  const index = selectedIndex ?? "*";
  const timeRange: FieldTimeRange = { field: "@timestamp", from: "now-1h" };

  const healthQuery = useQuery({
    queryKey: ["es-dashboard-health", selectedSource],
    queryFn: () => api.query.es.health(selectedSource!),
    enabled: isEs,
  });

  const histogramQuery = useQuery({
    queryKey: ["es-dashboard-histogram", selectedSource, index],
    queryFn: () =>
      api.query.es.histogram(selectedSource!, { index, interval: "5m", timeRange }),
    enabled: isEs,
  });

  const indicesQuery = useQuery({
    queryKey: ["es-dashboard-indices", selectedSource],
    queryFn: () => api.query.es.indices(selectedSource!),
    enabled: isEs,
  });

  const metaQuery = useQuery({
    queryKey: ["es-dashboard-index-meta", selectedSource, index],
    queryFn: () => api.query.es.indexMeta(selectedSource!, index),
    enabled: isEs,
  });

  const statsQuery = useQuery({
    queryKey: ["es-dashboard-search-stats", selectedSource],
    queryFn: () => api.query.es.searchStats(selectedSource!),
    enabled: isEs,
  });

  // Editable settings for the same index — the cards below show replicas and
  // write blocks, which the meta endpoint does not carry.
  const settingsQuery = useEsIndexSettings(isEs ? selectedSource : null, index);
  const indexSettings = settingsQuery.data?.items ?? [];
  const primarySettings = indexSettings.find((i) => i.index === index) ?? indexSettings[0] ?? null;

  // ---- derive health ----
  const health = toRecord(healthQuery.data);
  const status = toString(health.status) || "unknown";
  const healthStyle = HEALTH_STYLES[status] ?? HEALTH_STYLES.unknown;

  // ---- derive histogram series ----
  const buckets = Array.isArray(histogramQuery.data?.items) ? histogramQuery.data.items : [];
  const chartData: ChartPoint[] = buckets.map((raw) => {
    const item = toRecord(raw);
    return { time: formatBucketTime(item), count: toNumber(item.doc_count) };
  });

  // ---- derive latency from cluster-wide search stats ----
  const avgQueryLatencyMs = statsQuery.data?.avgQueryLatencyMs ?? 0;
  const queryTotal = statsQuery.data?.queryTotal ?? 0;

  // ---- derive totals + metadata from the indices listing ----
  const indexItems = Array.isArray(indicesQuery.data?.items) ? indicesQuery.data.items : [];
  const totalDocuments = sumIndexField(indexItems, index, "docsCount");
  const storageBytes = sumIndexField(indexItems, index, "sizeBytes");
  const storageSize = formatBytes(storageBytes);
  const shards = metaQuery.data?.shards != null ? String(metaQuery.data.shards) : "—";
  const refresh = metaQuery.data?.refreshInterval ?? "—";
  const fieldCount = metaQuery.data?.fieldCount ?? 0;
  const lifecyclePolicy = metaQuery.data?.lifecyclePolicy ?? null;

  const isLoading = healthQuery.isLoading || histogramQuery.isLoading || statsQuery.isLoading;
  const isError = healthQuery.isError || histogramQuery.isError || statsQuery.isError;
  const error = healthQuery.error ?? histogramQuery.error ?? statsQuery.error;

  const refetchAll = () => {
    healthQuery.refetch();
    histogramQuery.refetch();
    statsQuery.refetch();
    indicesQuery.refetch();
    metaQuery.refetch();
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-background p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Index Dashboard</h1>
          <div className="flex items-center gap-2 text-muted-foreground mt-1">
            <Database className="h-4 w-4" />
            <span>{selectedSource || "No source selected"}</span>
            <span>/</span>
            <span className="font-medium text-foreground">{selectedIndex || "All indices"}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm">
            <Clock className="mr-2 h-4 w-4" />
            Last 1 hour
          </Button>
          <Button variant="outline" size="icon" onClick={refetchAll}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {!isEs ? (
        <QueryState
          isLoading={false}
          isEmpty
          emptyIcon={Database}
          emptyTitle="No Elasticsearch index selected"
          emptyText="Select an Elasticsearch index from the sidebar"
        >
          {null}
        </QueryState>
      ) : (
        <QueryState
          isLoading={isLoading}
          isError={isError}
          error={error}
          onRetry={refetchAll}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Health Status</CardTitle>
                <Activity className={`h-4 w-4 ${healthStyle.color}`} />
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-bold flex items-center gap-2 ${healthStyle.color}`}>
                  {status === "green" ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : (
                    <Activity className="h-5 w-5" />
                  )}
                  {healthStyle.text}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Cluster status reported by Elasticsearch.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Total Documents</CardTitle>
                <FileText className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{totalDocuments.toLocaleString()}</div>
                <p className="text-xs text-muted-foreground mt-1">
                  Live document count from the index.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Storage Size</CardTitle>
                <HardDrive className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{storageSize}</div>
                <p className="text-xs text-muted-foreground mt-1">
                  Primary + replica store size.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Search Latency</CardTitle>
                <Clock className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{avgQueryLatencyMs} ms</div>
                <p className="text-xs text-muted-foreground mt-1">
                  Avg query time across {queryTotal.toLocaleString()} searches (since node start).
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            <Card className="col-span-1">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <BarChart2 className="h-5 w-5 text-primary" />
                  Document Ingestion Rate
                </CardTitle>
                <CardDescription>Documents per 5 minutes</CardDescription>
              </CardHeader>
              <CardContent className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 10, right: 10, bottom: 20, left: -20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="time" stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "var(--card)", borderColor: "var(--border)", borderRadius: "8px" }}
                      itemStyle={{ color: "var(--foreground)" }}
                      cursor={{ fill: "var(--muted/50)" }}
                    />
                    <Bar dataKey="count" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="col-span-1">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <LineChartIcon className="h-5 w-5 text-primary" />
                  Document Count Trend
                </CardTitle>
                <CardDescription>Documents per 5 minutes over the last hour</CardDescription>
              </CardHeader>
              <CardContent className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 10, right: 10, bottom: 20, left: -20 }}>
                    <defs>
                      <linearGradient id="colorCount" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="time" stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "var(--card)", borderColor: "var(--border)", borderRadius: "8px" }}
                      itemStyle={{ color: "var(--foreground)" }}
                    />
                    <Area type="monotone" dataKey="count" stroke="var(--primary)" strokeWidth={2} fillOpacity={1} fill="url(#colorCount)" />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="col-span-1 lg:col-span-2">
              <CardHeader className="flex flex-row items-start justify-between space-y-0">
                <div className="space-y-1.5">
                  <CardTitle>Index Settings & Analysis</CardTitle>
                  <CardDescription>
                    Live configuration for {selectedIndex || "all indices"}
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <Settings2 className="mr-2 h-4 w-4" />
                  Edit settings
                </Button>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-4 rounded-lg border border-border bg-muted/30">
                      <div className="text-sm font-medium text-muted-foreground mb-1">Number of Shards</div>
                      <div className="text-lg font-semibold">{shards}</div>
                    </div>
                    <div className="p-4 rounded-lg border border-border bg-muted/30">
                      <div className="text-sm font-medium text-muted-foreground mb-1">Refresh Interval</div>
                      <div className="text-lg font-semibold">{refresh}</div>
                    </div>
                    <div className="p-4 rounded-lg border border-border bg-muted/30">
                      <div className="text-sm font-medium text-muted-foreground mb-1">Mapping Fields</div>
                      <div className="text-lg font-semibold">{fieldCount || "—"}</div>
                    </div>
                    <div className="p-4 rounded-lg border border-border bg-muted/30">
                      <div className="text-sm font-medium text-muted-foreground mb-1">Lifecycle Policy</div>
                      <div
                        className={`text-lg font-semibold ${
                          lifecyclePolicy ? "" : "text-muted-foreground"
                        }`}
                      >
                        {lifecyclePolicy ?? "None"}
                      </div>
                    </div>
                  </div>
                  {primarySettings && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {primarySettings.numberOfReplicas ?? 0} replicas
                      </Badge>
                      <Badge variant="outline">
                        window {primarySettings.maxResultWindow ?? 10000}
                      </Badge>
                      <Badge variant="outline">
                        translog {primarySettings.translogDurability ?? "request"}
                      </Badge>
                      {primarySettings.blocksWrite && (
                        <Badge variant="outline" className="border-amber-500 text-amber-500">
                          writes blocked
                        </Badge>
                      )}
                      {primarySettings.blocksReadOnly && (
                        <Badge variant="outline" className="border-amber-500 text-amber-500">
                          read-only
                        </Badge>
                      )}
                      {primarySettings.blocksRead && (
                        <Badge variant="outline" className="border-destructive text-destructive">
                          reads blocked
                        </Badge>
                      )}
                      {primarySettings.aliases.map((a) => (
                        <Badge key={a} variant="outline" className="border-primary/50 text-primary">
                          {a}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Shards, refresh interval, field count, and lifecycle policy read live from the
                    index. Edit settings applies dynamic settings straight to Elasticsearch.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="col-span-1">
              <CardHeader>
                <CardTitle>Recent Alerts</CardTitle>
                <CardDescription>Placeholder notifications</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex items-start gap-3 p-3 rounded-md bg-muted/50 border border-border">
                    <AlertTriangle className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-medium">No live alerts</div>
                      <div className="text-xs text-muted-foreground mt-1">
                        Alert data is not yet connected for this index.
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </QueryState>
      )}

      {isEs && editing && (
        <IndexSettingsDialog
          sourceId={selectedSource!}
          index={index}
          open={editing}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}
