"use client";

import { useState } from "react";
import { useLayoutStore } from "@/lib/store";
import { api } from "@/lib/api";
import { QueryState } from "@/components/api/QueryState";
import { IndexSettingsDialog } from "@/components/elasticsearch/IndexSettingsDialog";
import { useEsIndexSettings } from "@/hooks/api/useEsIndexAdmin";
import { useQuery } from "@tanstack/react-query";
import type { FieldTimeRange } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Database,
  Clock,
  RefreshCw,
  BellOff,
  BarChart2,
  LineChart as LineChartIcon,
  Settings2,
} from "lucide-react";
import { useWorkspaceSlug } from "@/lib/auth-store";
import {
  EmptyState,
  Eyebrow,
  Frame,
  KpiRow,
  KpiTile,
  Panel,
  Pill,
  StatusPill,
  statusTone,
} from "@/components/ops";
import { useSourceCrumb } from "@/components/query/DiscoverFrame";
import { areaStops, barFill, chartAxis, chartBar, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";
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

/** One setting as a small label → value tile. */
function SettingTile({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="rounded-md border border-border bg-card p-3">
      <div className="text-[11px] text-fg-subtle">{label}</div>
      <div className={`mt-1 text-sm font-semibold tabular-nums ${muted ? "text-fg-subtle" : "text-foreground"}`}>{value}</div>
    </div>
  );
}

export default function DashboardPage() {
  const { selectedSource, selectedSourceType, selectedIndex } = useLayoutStore();
  const [editing, setEditing] = useState(false);
  const workspaceSlug = useWorkspaceSlug();
  const sourceName = useSourceCrumb(selectedSource);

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
  const healthTone = statusTone(status);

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
    <div className="flex h-full flex-1 flex-col space-y-3 overflow-y-auto p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>data · elasticsearch</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Index Dashboard</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {selectedSource ? (
              <>
                {sourceName}
                <span className="px-1.5 text-fg-subtle/60">/</span>
                <span className="text-foreground">{selectedIndex || "All indices"}</span>
              </>
            ) : (
              "No source selected"
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm">
            <Clock className="size-3.5" />
            Last 1 hour
          </Button>
          <Button variant="outline" size="icon-sm" onClick={refetchAll} title="Refresh">
            <RefreshCw className="size-3.5" />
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
          <div className="space-y-3">
            <KpiRow>
              <KpiTile
                label="Health status"
                status={healthTone}
                value={<StatusPill status={healthTone} className="h-6 px-2.5 text-sm">{status}</StatusPill>}
                hint="cluster status reported by Elasticsearch"
              />
              <KpiTile
                label="Total documents"
                value={totalDocuments.toLocaleString()}
                hint="live document count from the index"
              />
              <KpiTile label="Storage size" value={storageSize} hint="primary + replica store size" />
              <KpiTile
                label="Search latency"
                value={avgQueryLatencyMs}
                unit="ms"
                hint={`avg across ${queryTotal.toLocaleString()} searches since node start`}
              />
            </KpiRow>

            <Frame crumbs={[workspaceSlug, "elasticsearch", sourceName, selectedIndex || "all indices"]}>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <Panel icon={<BarChart2 />} title="Document ingestion rate" meta="docs / 5m">
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                        <CartesianGrid {...chartGrid} />
                        <XAxis dataKey="time" {...chartAxis} />
                        <YAxis {...chartAxis} />
                        <Tooltip {...chartTooltip} />
                        <Bar dataKey="count" {...chartBar} fill={barFill(true)} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Panel>

                <Panel icon={<LineChartIcon />} title="Document count trend" meta="docs / 5m · last hour">
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                        <defs>
                          <linearGradient id="colorCount" x1="0" y1="0" x2="0" y2="1">
                            {areaStops("var(--primary)").map((st) => (
                              <stop key={st.offset} offset={st.offset} stopColor={st.color} stopOpacity={st.opacity} />
                            ))}
                          </linearGradient>
                        </defs>
                        <CartesianGrid {...chartGrid} />
                        <XAxis dataKey="time" {...chartAxis} />
                        <YAxis {...chartAxis} />
                        <Tooltip {...chartTooltip} />
                        <Area
                          type="monotone"
                          dataKey="count"
                          {...chartLine}
                          stroke="var(--primary)"
                          fillOpacity={1}
                          fill="url(#colorCount)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </Panel>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                <Panel
                  className="lg:col-span-2"
                  title="Index settings & analysis"
                  meta={
                    <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                      <Settings2 className="size-3.5" />
                      Edit settings
                    </Button>
                  }
                >
                  <div className="space-y-3">
                    <p className="text-[11px] text-fg-subtle">Live configuration for {selectedIndex || "all indices"}</p>
                    <div className="grid grid-cols-2 gap-3">
                      <SettingTile label="Number of shards" value={shards} />
                      <SettingTile label="Refresh interval" value={refresh} />
                      <SettingTile label="Mapping fields" value={fieldCount ? String(fieldCount) : "—"} />
                      <SettingTile label="Lifecycle policy" value={lifecyclePolicy ?? "None"} muted={!lifecyclePolicy} />
                    </div>
                    {primarySettings && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Pill className="tabular-nums">{primarySettings.numberOfReplicas ?? 0} replicas</Pill>
                        <Pill className="tabular-nums">window {primarySettings.maxResultWindow ?? 10000}</Pill>
                        <Pill>translog {primarySettings.translogDurability ?? "request"}</Pill>
                        {primarySettings.blocksWrite && <StatusPill status="warn">writes blocked</StatusPill>}
                        {primarySettings.blocksReadOnly && <StatusPill status="warn">read-only</StatusPill>}
                        {primarySettings.blocksRead && <StatusPill status="error">reads blocked</StatusPill>}
                        {primarySettings.aliases.map((a) => (
                          <Pill key={a} className="text-primary">
                            {a}
                          </Pill>
                        ))}
                      </div>
                    )}
                    <p className="text-[11px] text-fg-subtle">
                      Shards, refresh interval, field count, and lifecycle policy read live from the index. Edit settings
                      applies dynamic settings straight to Elasticsearch.
                    </p>
                  </div>
                </Panel>

                <Panel title="Recent alerts" meta="placeholder">
                  <EmptyState
                    className="py-8"
                    icon={<BellOff />}
                    title="No live alerts"
                    description="Alert data is not yet connected for this index."
                  />
                </Panel>
              </div>
            </Frame>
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
