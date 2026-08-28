"use client";

// Per-connection Elasticsearch overview: cluster health, index inventory and
// per-index health in one place. Reached by clicking a connection name in the
// sidebar tree — the index children below it only carry Dashboard / Discover.

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import {
  Activity,
  Database,
  GitBranch,
  HardDrive,
  LayoutDashboard,
  RefreshCw,
  Search,
  Server,
  Terminal,
  Timer,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/api/QueryState";
import { api, isApiError } from "@/lib/api";
import { useDataSource } from "@/hooks/api/useDataSources";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";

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

const HEALTH_CLASS: Record<string, string> = {
  green: "border-emerald-500 text-emerald-500",
  yellow: "border-amber-500 text-amber-500",
  red: "border-destructive text-destructive",
  unknown: "border-border text-muted-foreground",
};

const STATUS_COLOR: Record<string, string> = {
  green: "text-emerald-500",
  yellow: "text-amber-500",
  red: "text-destructive",
  unknown: "text-muted-foreground",
};

function StatCard({
  title,
  value,
  hint,
  icon: Icon,
  valueClass,
}: {
  title: string;
  value: string | number;
  hint?: string;
  icon: typeof Database;
  valueClass?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Icon className={cn("h-4 w-4 text-muted-foreground", valueClass)} />
      </CardHeader>
      <CardContent>
        <div className={cn("text-2xl font-bold", valueClass)}>{value}</div>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

export default function EsConnectionOverviewPage() {
  const params = useParams<{ id: string }>();
  const sourceId = params?.id ?? "";
  const router = useRouter();
  const { setSelection } = useLayoutStore();
  const [search, setSearch] = useState("");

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

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight">{source?.name ?? "Connection"}</h1>
            <Badge
              variant="outline"
              className={
                source?.status === "connected"
                  ? "border-emerald-500 text-emerald-500"
                  : source?.status === "error"
                  ? "border-destructive text-destructive"
                  : "border-amber-500 text-amber-500"
              }
            >
              {source?.status ?? "unknown"}
            </Badge>
          </div>
          <p className="text-muted-foreground font-mono text-sm">
            {nodeUrl || "Elasticsearch connection"}
          </p>
          {source?.statusMessage && (
            <p className="text-xs text-destructive">{source.statusMessage}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={refreshAll}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button variant="outline" size="sm" render={<Link href="/elasticsearch/discover" />}>
            <Search className="h-3.5 w-3.5" />
            Discover
          </Button>
          <Button variant="outline" size="sm" render={<Link href="/elasticsearch/dashboard" />}>
            <LayoutDashboard className="h-3.5 w-3.5" />
            Dashboard
          </Button>
          <Button variant="outline" size="sm" render={<Link href="/elasticsearch/console" />}>
            <Terminal className="h-3.5 w-3.5" />
            Console
          </Button>
        </div>
      </div>

      {/* Cluster summary */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Cluster Status"
          value={clusterStatus}
          hint={`${toNumber(health.number_of_nodes)} nodes · ${toNumber(health.number_of_data_nodes)} data`}
          icon={Activity}
          valueClass={STATUS_COLOR[clusterStatus]}
        />
        <StatCard
          title="Indices"
          value={indices.length}
          hint={`${totals.byHealth.green} green · ${totals.byHealth.yellow} yellow · ${totals.byHealth.red} red`}
          icon={Database}
        />
        <StatCard
          title="Documents"
          value={totals.docs.toLocaleString()}
          hint={formatBytes(totals.bytes) + " on disk"}
          icon={HardDrive}
        />
        <StatCard
          title="Shards"
          value={toNumber(health.active_shards)}
          hint={`${toNumber(health.active_primary_shards)} primary · ${toNumber(health.unassigned_shards)} unassigned`}
          icon={GitBranch}
        />
      </div>

      {/* Search performance */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Queries"
          value={(statsQ.data?.queryTotal ?? 0).toLocaleString()}
          hint={`${(statsQ.data?.avgQueryLatencyMs ?? 0).toFixed(2)} ms avg`}
          icon={Search}
        />
        <StatCard
          title="Fetches"
          value={(statsQ.data?.fetchTotal ?? 0).toLocaleString()}
          hint={`${(statsQ.data?.avgFetchLatencyMs ?? 0).toFixed(2)} ms avg`}
          icon={Timer}
        />
        <StatCard
          title="Relocating"
          value={toNumber(health.relocating_shards)}
          hint={`${toNumber(health.initializing_shards)} initializing`}
          icon={Server}
        />
        <StatCard
          title="Delayed Unassigned"
          value={toNumber(health.delayed_unassigned_shards)}
          hint={`${toNumber(health.number_of_pending_tasks)} pending tasks`}
          icon={Activity}
        />
      </div>

      {/* Index inventory */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Indices</CardTitle>
              <CardDescription>Every index on this connection, with its own health.</CardDescription>
            </div>
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                placeholder="Search indices..."
                className="pl-8"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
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
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Index</TableHead>
                  <TableHead>Health</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Docs</TableHead>
                  <TableHead className="text-right">Size</TableHead>
                  <TableHead className="text-right">Shards</TableHead>
                  <TableHead className="text-right">Open</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center h-24 text-muted-foreground">
                      No indices matching &quot;{search}&quot;
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((idx) => (
                    <TableRow key={idx.name} className="hover:bg-muted/50">
                      <TableCell className="font-medium font-mono text-sm">{idx.name}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={HEALTH_CLASS[idx.health] ?? HEALTH_CLASS.unknown}>
                          {idx.health}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{idx.status || "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{idx.docs.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatBytes(idx.sizeBytes)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {idx.pri || "—"}
                        {idx.rep ? ` / ${idx.rep}` : ""}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openIndex(idx.name, "/elasticsearch/dashboard")}
                          >
                            <LayoutDashboard className="h-3.5 w-3.5" />
                            Dashboard
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openIndex(idx.name, "/elasticsearch/discover")}
                          >
                            <Search className="h-3.5 w-3.5" />
                            Discover
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </QueryState>
        </CardContent>
      </Card>
    </div>
  );
}
