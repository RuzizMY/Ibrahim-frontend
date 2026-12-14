"use client";

// Per-connection Elasticsearch overview: cluster health, index inventory and
// per-index health in one place. Reached by clicking a connection name in the
// sidebar tree — the index children below it only carry Dashboard / Discover.

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Activity, Boxes, Database, FileText, LayoutDashboard, Network, RefreshCw, Search, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/api/QueryState";
import { api, isApiError } from "@/lib/api";
import { useDataSource } from "@/hooks/api/useDataSources";
import { useLayoutStore } from "@/lib/store";
import { useWorkspaceSlug } from "@/lib/auth-store";
import {
  Frame,
  Legend,
  Meta,
  PanelHeader,
  SegmentBar,
  StatCard,
  StatDetail,
  StatusPill,
  TickStrip,
  ValueBars,
  ValueSkeleton,
  statusTone,
  type Status,
} from "@/components/ops";

// ─── payload helpers (the ES proxy returns raw cat/cluster shapes) ──────────

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function toNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function readStr(row: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null && value !== "") return String(value);
  }
  return "";
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/** cat/indices reports either a pre-formatted "1.2gb" or raw sizeBytes. */
function parseSizeBytes(raw: string): number {
  const direct = Number(raw);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const m = raw.trim().toLowerCase().match(/^([\d.]+)\s*(b|kb|mb|gb|tb|pb)$/);
  if (!m) return 0;
  const scale = { b: 0, kb: 1, mb: 2, gb: 3, tb: 4, pb: 5 }[m[2]] ?? 0;
  return Number(m[1]) * Math.pow(1024, scale);
}

interface IndexRow {
  name: string;
  health: string;
  status: string;
  docs: number;
  sizeBytes: number;
  pri: string;
  rep: string;
}

function parseIndex(item: unknown): IndexRow {
  const row = toRecord(item);
  const rawSize = readStr(row, "sizeBytes", "store.size", "storeSize");
  return {
    name: readStr(row, "name", "index"),
    health: readStr(row, "health") || "unknown",
    status: readStr(row, "status"),
    docs: Number(readStr(row, "docs.count", "docsCount")) || 0,
    sizeBytes: parseSizeBytes(rawSize),
    pri: readStr(row, "pri", "numberOfShards"),
    rep: readStr(row, "rep", "numberOfReplicas"),
  };
}

export default function EsConnectionOverviewPage() {
  const params = useParams<{ id: string }>();
  const sourceId = params?.id ?? "";
  const router = useRouter();
  const { setSelection } = useLayoutStore();
  const [search, setSearch] = useState("");
  const workspaceSlug = useWorkspaceSlug();

  // Landing here IS selecting the connection, so the ES sub-pages that read the
  // layout store (Discover, Dashboard, Console) follow along.
  useEffect(() => {
    if (sourceId) setSelection(sourceId, "elasticsearch");
  }, [sourceId, setSelection]);

  const sourceQ = useDataSource(sourceId);
  const healthQ = useQuery({
    queryKey: ["es-health", sourceId],
    queryFn: () => api.query.es.health(sourceId),
    enabled: !!sourceId,
  });
  const indicesQ = useQuery({
    queryKey: ["es-indices", sourceId],
    queryFn: () => api.query.es.indices(sourceId),
    enabled: !!sourceId,
  });
  const statsQ = useQuery({
    queryKey: ["es-search-stats", sourceId],
    queryFn: () => api.query.es.searchStats(sourceId),
    enabled: !!sourceId,
  });

  const health = toRecord(healthQ.data);
  const clusterStatus = ["green", "yellow", "red"].includes(String(health.status))
    ? String(health.status)
    : "unknown";

  const indices: IndexRow[] = useMemo(
    () => (indicesQ.data?.items ?? []).map(parseIndex).filter((i) => i.name),
    [indicesQ.data],
  );

  const totals = useMemo(() => {
    const byHealth = { green: 0, yellow: 0, red: 0, unknown: 0 } as Record<string, number>;
    let docs = 0;
    let bytes = 0;
    for (const idx of indices) {
      byHealth[idx.health in byHealth ? idx.health : "unknown"] += 1;
      docs += idx.docs;
      bytes += idx.sizeBytes;
    }
    return { byHealth, docs, bytes };
  }, [indices]);

  const filtered = indices.filter((i) => i.name.toLowerCase().includes(search.toLowerCase()));

  const openIndex = (index: string, route: string) => {
    setSelection(sourceId, "elasticsearch", index);
    router.push(route);
  };

  const refreshAll = () => {
    healthQ.refetch();
    indicesQ.refetch();
    statsQ.refetch();
  };

  const source = sourceQ.data;
  const nodeUrl = readStr(toRecord(source?.config), "url", "node", "host");

  const connectionTone: Status =
    source?.status === "connected" ? "ok" : source?.status === "error" ? "error" : "warn";
  const clusterTone = statusTone(clusterStatus);
  const unassigned = toNumber(health.unassigned_shards);

  // a field the cluster did not send reads "—", never 0
  const read = (key: string): number | null => {
    const v = health[key];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const show = (v: number | null, loading: boolean) => (loading ? <ValueSkeleton /> : v == null ? "—" : v.toLocaleString());
  const healthLoading = healthQ.isLoading;
  const nodes = read("number_of_nodes");
  const dataNodes = read("number_of_data_nodes");
  const pendingTasks = read("number_of_pending_tasks");
  const activeShardsPct = read("active_shards_percent_as_number");
  const activeShards = read("active_shards");
  const relocating = toNumber(health.relocating_shards);
  const initializing = toNumber(health.initializing_shards);
  const delayed = read("delayed_unassigned_shards");

  const indexStates = indices.map((i) => statusTone(i.health));
  const worstIndex = indices.find((i) => i.health === "red") ?? indices.find((i) => i.health === "yellow");
  const bySize = [...indices].sort((a, b) => b.sizeBytes - a.sizeBytes);
  const largest = bySize[0]?.sizeBytes ? bySize[0] : undefined;
  const stats = statsQ.data;

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <div className="mt-1.5 flex items-center gap-2.5">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{source?.name ?? "Connection"}</h1>
            <StatusPill status={connectionTone}>{source?.status ?? "unknown"}</StatusPill>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">{nodeUrl || "Elasticsearch connection"}</p>
          {source?.statusMessage && <p className="mt-1 text-xs text-error">{source.statusMessage}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={refreshAll}>
            <RefreshCw className="size-3.5" />
            Refresh
          </Button>
          <Button variant="outline" size="sm" render={<Link href="/elasticsearch/discover" />}>
            <Search className="size-3.5" />
            Discover
          </Button>
          <Button variant="outline" size="sm" render={<Link href="/elasticsearch/dashboard" />}>
            <LayoutDashboard className="size-3.5" />
            Dashboard
          </Button>
          <Button variant="outline" size="sm" render={<Link href="/elasticsearch/console" />}>
            <Terminal className="size-3.5" />
            Console
          </Button>
        </div>
      </div>

      {/* Cluster summary */}
      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-5">
        <StatCard
          icon={<Network />}
          title="Cluster"
          subtitle="nodes in the cluster"
          value={show(nodes, healthLoading)}
          context={healthLoading ? undefined : nodes == null ? "not reported" : dataNodes != null ? `nodes · ${dataNodes} data` : "nodes"}
          badge={{ status: clusterTone, label: clusterStatus }}
          detail={
            <StatDetail label="Pending tasks" aside={activeShardsPct != null ? `${activeShardsPct.toFixed(activeShardsPct === 100 ? 0 : 1)}% shards active` : undefined}>
              {pendingTasks == null ? "—" : pendingTasks.toLocaleString()}
            </StatDetail>
          }
          chart={
            activeShardsPct != null ? (
              <SegmentBar
                parts={[
                  { status: "ok", value: activeShardsPct },
                  { status: clusterTone === "ok" ? "warn" : clusterTone, value: 100 - activeShardsPct },
                ]}
              />
            ) : undefined
          }
          footer={
            healthQ.isError ? (
              <span>Cluster health could not be read</span>
            ) : (
              <span>{clusterStatus === "green" ? "every shard is allocated" : clusterStatus === "yellow" ? "a replica is not allocated" : clusterStatus === "red" ? "a primary shard is not allocated" : "health not reported"}</span>
            )
          }
        />

        <StatCard
          icon={<Database />}
          title="Indices"
          subtitle="each index's own health"
          value={indicesQ.isLoading ? <ValueSkeleton /> : indices.length.toLocaleString()}
          context={indicesQ.isError ? "not reported" : undefined}
          badge={
            indices.length === 0
              ? null
              : totals.byHealth.red > 0
                ? { status: "error", label: `${totals.byHealth.red} red` }
                : totals.byHealth.yellow > 0
                  ? { status: "warn", label: `${totals.byHealth.yellow} yellow` }
                  : totals.byHealth.unknown === indices.length
                    ? { status: "neutral", label: "not reported" }
                    : { status: "ok", label: "all green" }
          }
          detail={
            worstIndex ? (
              <StatDetail label="Worst" aside={worstIndex.health}>
                <button type="button" className="truncate hover:underline" onClick={() => openIndex(worstIndex.name, "/elasticsearch/dashboard")}>
                  {worstIndex.name}
                </button>
              </StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={indexStates} />}
          footer={
            <Legend
              keepZero
              items={[
                { status: "ok", label: "green", value: totals.byHealth.green },
                { status: "warn", label: "yellow", value: totals.byHealth.yellow },
                { status: "error", label: "red", value: totals.byHealth.red },
                { status: "neutral", label: "unknown", value: totals.byHealth.unknown },
              ]}
            />
          }
        />

        <StatCard
          icon={<FileText />}
          title="Documents"
          subtitle="by index size"
          value={indicesQ.isLoading ? <ValueSkeleton /> : indicesQ.isError ? "—" : totals.docs.toLocaleString()}
          context={indicesQ.isError ? "not reported" : `${formatBytes(totals.bytes)} on disk`}
          detail={
            largest ? (
              <StatDetail label="Largest" aside={formatBytes(largest.sizeBytes)}>
                {largest.name}
              </StatDetail>
            ) : undefined
          }
          chart={<ValueBars values={bySize.slice(0, 32).map((i) => i.sizeBytes)} />}
          footer={
            totals.docs > 0 && totals.bytes > 0 ? (
              <span className="tabular-nums">{formatBytes(totals.bytes / totals.docs)} per document</span>
            ) : (
              <span>No documents</span>
            )
          }
        />

        <StatCard
          icon={<Boxes />}
          title="Shards"
          subtitle="active, moving and unassigned"
          value={show(activeShards, healthLoading)}
          context={healthLoading ? undefined : activeShards == null ? "not reported" : `active · ${toNumber(health.active_primary_shards)} primary`}
          badge={
            activeShards == null
              ? null
              : unassigned > 0
                ? { status: "error", label: `${unassigned} unassigned` }
                : relocating + initializing > 0
                  ? { status: "deploy", label: "moving" }
                  : { status: "ok", label: "all assigned" }
          }
          detail={
            <StatDetail label="Delayed unassigned">
              {delayed == null ? "—" : delayed.toLocaleString()}
            </StatDetail>
          }
          chart={
            <SegmentBar
              parts={[
                { status: "ok", value: activeShards ?? 0 },
                { status: "deploy", value: initializing },
                { status: "error", value: unassigned },
              ]}
            />
          }
          footer={
            <Legend
              keepZero
              items={[
                { status: "error", label: "unassigned", value: unassigned },
                { status: "deploy", label: "initializing", value: initializing },
                { status: "deploy", label: "relocating", value: relocating },
                { status: "ok", label: "active", value: activeShards ?? 0 },
              ]}
            />
          }
        />

        <StatCard
          icon={<Activity />}
          title="Search"
          subtitle="queries and fetches served"
          value={statsQ.isLoading ? <ValueSkeleton /> : stats ? stats.queryTotal.toLocaleString() : "—"}
          context={statsQ.isLoading ? undefined : stats ? `queries · ${stats.avgQueryLatencyMs.toFixed(2)} ms avg` : "not reported"}
          detail={
            stats ? (
              <StatDetail label="Fetches" aside={`${stats.avgFetchLatencyMs.toFixed(2)} ms avg`}>
                {stats.fetchTotal.toLocaleString()}
              </StatDetail>
            ) : undefined
          }
          footer={
            stats ? (
              <span className="tabular-nums">
                {stats.queryTotal > 0 ? `${(stats.fetchTotal / stats.queryTotal).toFixed(2)} fetches per query` : "no queries yet"}
              </span>
            ) : (
              <span>Search stats not reported</span>
            )
          }
        />
      </div>

      {/* Index inventory */}
      <Frame
        crumbs={[workspaceSlug, "elasticsearch", source?.name ?? sourceId, "Indices"]}
        right={indices.length > 0 ? <Meta parts={[`${filtered.length} of ${indices.length}`]} /> : undefined}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PanelHeader
            title="Indices"
            meta="every index on this connection, with its own health"
            className="min-w-0 flex-1"
          />
          <div className="relative w-full shrink-0 sm:w-64">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              type="search"
              placeholder="Search indices..."
              className="h-8 pl-8 text-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <QueryState
          isLoading={indicesQ.isLoading}
          isError={indicesQ.isError}
          error={isApiError(indicesQ.error) ? indicesQ.error : undefined}
          isEmpty={indices.length === 0}
          emptyIcon={Database}
          emptyTitle="No indices"
          emptyText="This cluster has no indices to display."
          onRetry={() => indicesQ.refetch()}
        >
          <div className="-mx-3 -mb-3 overflow-x-auto border-t border-border sm:-mx-4 sm:-mb-4">
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="text-[11px]">
                  <TableHead className="px-3 font-normal text-fg-subtle sm:px-4">index</TableHead>
                  <TableHead className="w-[100px] font-normal text-fg-subtle">health</TableHead>
                  <TableHead className="font-normal text-fg-subtle">status</TableHead>
                  <TableHead className="text-right font-normal text-fg-subtle">docs</TableHead>
                  <TableHead className="text-right font-normal text-fg-subtle">size</TableHead>
                  <TableHead className="text-right font-normal text-fg-subtle">shards</TableHead>
                  <TableHead className="px-3 text-right font-normal text-fg-subtle sm:px-4">open</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center text-[13px] text-fg-subtle">
                      No indices matching &quot;{search}&quot;
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((idx) => (
                    <TableRow key={idx.name} className="transition-colors hover:bg-elev-3">
                      <TableCell className="px-3 text-foreground sm:px-4">{idx.name}</TableCell>
                      <TableCell>
                        <StatusPill status={statusTone(idx.health)} className="w-[74px] justify-center">
                          {idx.health}
                        </StatusPill>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{idx.status || "—"}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {idx.docs.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {formatBytes(idx.sizeBytes)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-fg-subtle">
                        {idx.pri || "—"}
                        {idx.rep ? ` / ${idx.rep}` : ""}
                      </TableCell>
                      <TableCell className="px-3 sm:px-4">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openIndex(idx.name, "/elasticsearch/dashboard")}
                          >
                            <LayoutDashboard className="size-3.5" />
                            Dashboard
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openIndex(idx.name, "/elasticsearch/discover")}
                          >
                            <Search className="size-3.5" />
                            Discover
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </QueryState>
      </Frame>
    </div>
  );
}
