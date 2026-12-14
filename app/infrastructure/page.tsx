"use client";

// Fleet Agents — the node registry. Adding anything goes through the one Connect
// wizard (components/telemetry/AddDataWizard.tsx).
// Cloud spend lives at /cost; Kubernetes lives at /kubernetes.

import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { TeamFilter } from "@/components/teams/TeamFilter";
import Link from "next/link";
import { Box, Cpu, Gauge, HardDrive, LayoutGrid, List, MemoryStick, Plus, RefreshCw, Search, Server, Unplug } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { QueryState } from "@/components/api/QueryState";
import {
  DayBars,
  FilterChips,
  GlowCard,
  Legend,
  Meta,
  Pill,
  SegmentBar,
  StatCard,
  StatDetail,
  StatusDot,
  StatusGrid,
  StatusPill,
  type Status,
  type StatusCell,
  TickStrip,
  ValueSkeleton,
} from "@/components/ops";
import { AgentUpdates } from "@/components/infra/AgentUpdates";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AddDataWizard } from "@/components/telemetry/AddDataWizard";
import { CloudServersPanel } from "@/components/cloud/CloudServers";
import { CreateServerWizard } from "@/components/cloud/CreateServerWizard";
import { FleetTokens } from "@/components/telemetry/FleetTokens";
import type { InfraNode } from "@/lib/api/endpoints/infra";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { nodeStatus, relativeTime } from "@/lib/infra-format";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function InfrastructurePage() {
  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="pb-3">
        <h1 className="text-2xl font-semibold tracking-tight">Servers</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Machines running the Ibrahim agent. Kubernetes workloads live under Clusters; spend lives under Cost.
        </p>
      </div>

      <Tabs defaultValue="nodes">
        <TabsList>
          <TabsTrigger value="nodes">Servers</TabsTrigger>
          {/* DATADOG_IMPLT_2 O5 — versions across the fleet and staged agent rollouts */}
          <TabsTrigger value="updates">Updates</TabsTrigger>
        </TabsList>
        <TabsContent value="nodes" className="pt-2">
          <NodesTab />
        </TabsContent>
        <TabsContent value="updates" className="pt-2">
          <AgentUpdates />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Nodes tab
// ---------------------------------------------------------------------------

function NodesTab() {
  // docs/TEAMS.md §8 — by owning team, filtered server-side
  const [ownerTeam, setOwnerTeam] = useState<string | undefined>(undefined);
  const nodesQuery = useInfraNodes(ownerTeam ? { team: ownerTeam } : undefined);
  const [addDataOpen, setAddDataOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [layout, setLayout] = useServerLayout();

  const all = useMemo(() => nodesQuery.data?.items ?? [], [nodesQuery.data]);

  const roleOptions = useMemo(
    () => Array.from(new Set(all.flatMap((n) => n.roleTags))).sort(),
    [all],
  );

  const items = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return all.filter((node) => {
      if (statusFilter !== "all" && node.status !== statusFilter) return false;
      if (roleFilter !== "all" && !node.roleTags.includes(roleFilter)) return false;
      if (needle && !node.name.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [all, search, statusFilter, roleFilter]);

  const stats = useMemo(() => {
    const by = (st: string) => all.filter((n) => n.status === st).length;
    return { online: by("online"), degraded: by("degraded"), upgrading: by("upgrading"), offline: by("offline") };
  }, [all]);

  return (
    <div className="space-y-3">
      <FleetCards
        nodes={all}
        loading={nodesQuery.isLoading}
        offlinePressed={statusFilter === "offline"}
        onToggleOffline={() => setStatusFilter(statusFilter === "offline" ? "all" : "offline")}
      />

      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
        {/* toolbar — title + count left, actions right */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 pt-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex items-center gap-2 text-[13px] font-medium text-foreground">
              <Server className="size-4 text-fg-subtle" /> Servers
            </span>
            <Meta
              parts={[
                items.length === all.length ? `${all.length} enrolled` : `${items.length} of ${all.length} shown`,
              ]}
            />
          </div>
          <div className="flex items-center gap-2">
            <LayoutToggle value={layout} onChange={setLayout} />
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => nodesQuery.refetch()}
              aria-label="Refresh nodes"
            >
              <RefreshCw className={cn("size-3.5", nodesQuery.isFetching && "animate-spin")} />
            </Button>
            {/* One front door: servers, Docker hosts, clusters and apps (this replaced the
                separate "Enroll node" dialog — the same agent was behind both). */}
            <Button
              size="sm"
              className="cta"
              title="Connect a server, a Docker host, a Kubernetes cluster or an application"
              onClick={() => setAddDataOpen(true)}
            >
              <Plus className="size-3.5" />
              Connect
            </Button>
          </div>
        </div>

        <FilterChips
          className="mt-3 flex-wrap"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "all", label: "All", count: all.length },
            { value: "online", label: "Online", count: stats.online },
            { value: "degraded", label: "Degraded", count: stats.degraded },
            { value: "upgrading", label: "Upgrading", count: stats.upgrading },
            { value: "offline", label: "Offline", count: stats.offline },
          ]}
          right={
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                <Input
                  placeholder="Filter by name…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-7 w-40 pl-7 text-xs sm:w-48"
                />
              </div>
              <TeamFilter value={ownerTeam} onChange={setOwnerTeam} className="h-7 w-32 sm:w-36" />
              <Select value={roleFilter} onValueChange={(v) => setRoleFilter(v ?? "all")}>
                <SelectTrigger size="sm" className="h-7 w-32 text-xs sm:w-36">
                  <SelectValue placeholder="Role tag" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All roles</SelectItem>
                  {roleOptions.map((tag) => (
                    <SelectItem key={tag} value={tag}>
                      {tag}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          }
        />

        <div className="p-3 sm:p-4">
          <QueryState
            isLoading={nodesQuery.isLoading}
            isError={nodesQuery.isError}
            error={nodesQuery.error}
            isEmpty={items.length === 0}
            emptyIcon={Server}
            emptyTitle={all.length === 0 ? "No nodes yet" : "No node matches"}
            emptyText={
              all.length === 0
                ? "Enroll a node to start collecting metrics and running workloads."
                : "Clear a filter to see more of the fleet."
            }
            onRetry={() => nodesQuery.refetch()}
          >
            {layout === "list" ? (
              <NodeList nodes={items} />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((node) => (
                  <NodeCard key={node.id} node={node} />
                ))}
              </div>
            )}
          </QueryState>
        </div>
      </div>

      {/* Renders nothing until this workspace has minted one. A token baked into an
          image outlives whoever baked it, so revoking has to be reachable from the
          node list rather than only from the wizard that created it. */}
      <FleetTokens />

      {/* docs/BARE_HOST.md C1 — servers Ibrahim created in the workspace's own cloud; renders
          nothing until a cloud account is connected for it */}
      <CloudServersPanel onCreate={() => setCreateOpen(true)} />

      <AddDataWizard open={addDataOpen} onOpenChange={setAddDataOpen} onCreateServer={() => setCreateOpen(true)} />
      <CreateServerWizard open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fleet cards — the rollup over EVERY node, not the filtered view
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const NODE_RANK: Record<Status, number> = { error: 0, warn: 1, deploy: 2, info: 3, neutral: 4, ok: 5 };

/** load per core → tone; absent stays neutral ("not reported", never 0) */
const loadTone = (v: number | null): Status => (v == null ? "neutral" : v >= 1 ? "error" : v >= 0.7 ? "warn" : "ok");

function FleetCards({
  nodes,
  loading,
  offlinePressed,
  onToggleOffline,
}: {
  nodes: InfraNode[];
  loading: boolean;
  offlinePressed: boolean;
  onToggleOffline: () => void;
}) {
  const [now] = useState(() => Date.now());
  const total = nodes.length;
  const by = (st: string) => nodes.filter((n) => n.status === st).length;
  const online = by("online");
  const degraded = by("degraded");
  const upgrading = by("upgrading");
  const offline = by("offline");
  const other = total - online - degraded - upgrading - offline;
  const skeleton = (v: ReactNode) => (loading ? <ValueSkeleton /> : v);

  // servers — state per node, worst first
  const nodeTones = nodes.map((n) => nodeStatus(n.status)).sort((a, b) => NODE_RANK[a] - NODE_RANK[b]);
  const troubled =
    nodes.find((n) => n.status !== "online" && n.status !== "offline" && n.status !== "upgrading") ??
    nodes.find((n) => n.status === "upgrading") ??
    null;
  const newest = [...nodes].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];

  // offline — the longest silent, and the day each went quiet this week
  const quiet = nodes
    .filter((n) => n.status === "offline")
    .sort((a, b) => Date.parse(a.lastSeenAt ?? "") - Date.parse(b.lastSeenAt ?? ""));
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const weekStart = startOfToday - 6 * DAY_MS;
  const quietDays = Array.from({ length: 7 }, (_, i) => {
    const start = weekStart + i * DAY_MS;
    const value = quiet.filter((n) => {
      const ts = Date.parse(n.lastSeenAt ?? "");
      return ts >= start && ts < start + DAY_MS;
    }).length;
    return {
      label: i === 6 ? "Today" : new Date(start).toLocaleDateString(undefined, { weekday: "short" }),
      parts: [{ status: "error" as Status, value }],
    };
  });
  const quietBeforeWeek = quiet.filter((n) => !(Date.parse(n.lastSeenAt ?? "") >= weekStart)).length;

  // containers — every container the fleet reported, an offline node's drawn as stale
  const containerTones = nodes.flatMap((n) => containerCells(n, n.status === "offline").map((c) => c.status));
  const running = nodes.reduce((n, x) => n + x.runningContainerCount, 0);
  const containers = nodes.reduce((n, x) => n + x.containerCount, 0);
  const cCount = (s: Status) => containerTones.filter((t) => t === s).length;
  let worstContainer: { node: string; name: string; state: string; tone: Status } | null = null;
  for (const n of nodes) {
    if (n.status === "offline") continue;
    for (const c of n.containerStates ?? []) {
      const tone = containerTone(c.status, c.health);
      if ((tone === "error" || tone === "warn") && (!worstContainer || NODE_RANK[tone] < NODE_RANK[worstContainer.tone]))
        worstContainer = { node: n.name, name: c.name, state: c.health ?? c.status, tone };
    }
  }
  const unhealthy = cCount("error");
  const containerBadge =
    containers === 0
      ? null
      : unhealthy > 0
        ? { status: "error" as Status, label: `${unhealthy} unhealthy` }
        : cCount("warn") > 0
          ? { status: "warn" as Status, label: `${cCount("warn")} restarting` }
          : running === containers
            ? { status: "ok" as Status, label: "all running" }
            : { status: "neutral" as Status, label: `${containers - running} stopped` };

  // load per core — the one number that says "oversubscribed" rather than "busy"
  const loads = nodes.map((n) => ({ node: n, load: loadPerCoreOf(n) }));
  const reporting = loads.filter((l): l is { node: InfraNode; load: number } => l.load != null);
  const hottest = reporting.reduce<{ node: InfraNode; load: number } | null>(
    (best, l) => (!best || l.load > best.load ? l : best),
    null,
  );
  const loadTones = loads.map((l) => loadTone(l.load)).sort((a, b) => NODE_RANK[a] - NODE_RANK[b]);
  const lCount = (s: Status) => loadTones.filter((t) => t === s).length;
  const hotTone = loadTone(hottest?.load ?? null);

  // capacity — what the fleet adds up to, and how much of it is reachable right now
  const sized = nodes.filter((n) => n.host?.cpuCores);
  const cores = sized.reduce((n, x) => n + (x.host!.cpuCores ?? 0), 0);
  const memGb = nodes.reduce((n, x) => n + (x.host?.memTotalMb ?? 0), 0) / 1024;
  const diskGb = nodes.reduce((n, x) => n + (x.host?.diskTotalGb ?? 0), 0);
  const coresIn = (pred: (n: InfraNode) => boolean) => sized.filter(pred).reduce((n, x) => n + (x.host!.cpuCores ?? 0), 0);
  const coresOnline = coresIn((n) => n.status === "online");
  const coresOffline = coresIn((n) => n.status === "offline");
  const coresOther = cores - coresOnline - coresOffline;
  const largest = [...sized].sort((a, b) => (b.host!.cpuCores ?? 0) - (a.host!.cpuCores ?? 0))[0];
  const gbText = (g: number) => (g >= 10 ? `${Math.round(g)} GB` : `${g.toFixed(1)} GB`);

  return (
    <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-5">
      <StatCard
        icon={<Server />}
        title="Online"
        subtitle="servers heartbeating"
        value={skeleton(online)}
        context={`of ${total}`}
        badge={
          total === 0
            ? null
            : degraded + other > 0
              ? { status: "warn", label: `${degraded + other} degraded` }
              : upgrading > 0
                ? { status: "deploy", label: `${upgrading} upgrading` }
                : online === total
                  ? { status: "ok", label: "all online" }
                  : null
        }
        detail={
          troubled ? (
            <StatDetail label={troubled.status === "upgrading" ? "Upgrading" : "Worst"} aside={relativeTime(troubled.lastSeenAt)}>
              {troubled.name}
            </StatDetail>
          ) : newest ? (
            <StatDetail label="Newest" aside={`enrolled ${relativeTime(newest.createdAt)}`}>
              {newest.name}
            </StatDetail>
          ) : undefined
        }
        chart={<TickStrip items={nodeTones} />}
        footer={
          total ? (
            <Legend
              keepZero
              items={[
                { status: "ok", label: "online", value: online },
                { status: "warn", label: "degraded", value: degraded + other },
                { status: "deploy", label: "upgrading", value: upgrading },
                { status: "error", label: "offline", value: offline },
              ]}
            />
          ) : (
            <span>No servers enrolled</span>
          )
        }
      />

      <StatCard
        icon={<Unplug />}
        title="Offline"
        subtitle="not heartbeating"
        value={skeleton(offline)}
        context={`of ${total}`}
        badge={total === 0 ? null : offline > 0 ? { status: "error", label: "not heartbeating" } : { status: "ok", label: "every node reporting" }}
        detail={
          quiet[0] ? (
            <StatDetail label="Silent longest" aside={`seen ${relativeTime(quiet[0].lastSeenAt)}`}>
              {quiet[0].name}
            </StatDetail>
          ) : undefined
        }
        chart={<DayBars days={quietDays} />}
        footer={
          offline > 0 ? (
            <>
              <Legend
                items={[
                  { status: "error", label: "went quiet this week", value: offline - quietBeforeWeek },
                  { status: "neutral", label: "quiet for longer", value: quietBeforeWeek },
                ]}
              />
              <span className="ml-auto">{offlinePressed ? "showing offline only" : "click to list them"}</span>
            </>
          ) : (
            <Legend keepZero items={[{ status: "ok", label: "reporting", value: total }]} />
          )
        }
        onClick={offline > 0 || offlinePressed ? onToggleOffline : undefined}
        pressed={offlinePressed}
      />

      <StatCard
        icon={<Box />}
        title="Containers"
        subtitle="across the fleet, last heartbeat"
        value={skeleton(running)}
        context={`of ${containers} running`}
        badge={containerBadge}
        detail={
          worstContainer ? (
            <StatDetail label="Worst" aside={worstContainer.state}>
              {worstContainer.name}
              <span className="text-muted-foreground"> · {worstContainer.node}</span>
            </StatDetail>
          ) : undefined
        }
        chart={<TickStrip items={containerTones} />}
        footer={
          containers ? (
            <Legend
              keepZero
              items={[
                { status: "ok", label: "healthy", value: cCount("ok") },
                { status: "deploy", label: "starting", value: cCount("deploy") },
                { status: "warn", label: "restarting", value: cCount("warn") },
                { status: "error", label: "unhealthy", value: cCount("error") },
                { status: "neutral", label: "stopped or stale", value: cCount("neutral") },
              ]}
            />
          ) : (
            <span>No containers reported</span>
          )
        }
      />

      <StatCard
        icon={<Gauge />}
        title="Hottest load / core"
        subtitle="1-minute load against the core count"
        value={hottest ? hottest.load.toFixed(2) : "—"}
        context={hottest ? `${reporting.length} of ${total} reporting` : "not reported"}
        badge={
          hottest
            ? { status: hotTone, label: hotTone === "error" ? "oversubscribed" : hotTone === "warn" ? "busy" : "normal" }
            : null
        }
        detail={
          hottest ? (
            <StatDetail label="Hottest" aside={hottest.node.host?.cpuCores ? `${hottest.node.host.cpuCores} cores` : undefined}>
              {hottest.node.name}
            </StatDetail>
          ) : undefined
        }
        chart={<TickStrip items={loadTones} />}
        footer={
          total ? (
            <Legend
              keepZero
              items={[
                { status: "ok", label: "normal", value: lCount("ok") },
                { status: "warn", label: "busy", value: lCount("warn") },
                { status: "error", label: "oversubscribed", value: lCount("error") },
                { status: "neutral", label: "not reporting", value: lCount("neutral") },
              ]}
            />
          ) : (
            <span>No servers enrolled</span>
          )
        }
      />

      <StatCard
        icon={<Cpu />}
        title="Capacity"
        subtitle="what the fleet adds up to"
        value={cores ? `${cores} vCPU` : "—"}
        context={cores ? (memGb ? `· ${gbText(memGb)} memory` : undefined) : "not reported"}
        detail={
          largest ? (
            <StatDetail label="Largest" aside={`${largest.host!.cpuCores} vCPU`}>
              {largest.name}
            </StatDetail>
          ) : undefined
        }
        chart={
          <SegmentBar
            parts={[
              { status: "ok", value: coresOnline },
              { status: "warn", value: coresOther },
              { status: "error", value: coresOffline },
            ]}
          />
        }
        footer={
          cores ? (
            <>
              <Legend
                keepZero
                items={[
                  { status: "ok", label: "vCPU online", value: coresOnline },
                  { status: "warn", label: "vCPU degraded", value: coresOther },
                  { status: "error", label: "vCPU offline", value: coresOffline },
                ]}
              />
              {diskGb > 0 && <span className="tabular-nums">{Math.round(diskGb)} GB disk</span>}
              {total > sized.length && <span>{total - sized.length} not reporting size</span>}
            </>
          ) : (
            <span>Machine size not reported yet</span>
          )
        }
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cards ↔ list
// ---------------------------------------------------------------------------

type ServerLayout = "cards" | "list";
const LAYOUT_KEY = "ibrahim.servers.layout";
const layoutListeners = new Set<() => void>();

/** The chosen layout, kept per browser. Read through an external store so the
 *  server render (no localStorage) and the first client render agree. */
function useServerLayout(): [ServerLayout, (v: ServerLayout) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      layoutListeners.add(cb);
      return () => layoutListeners.delete(cb);
    },
    () => (localStorage.getItem(LAYOUT_KEY) === "list" ? "list" : "cards"),
    () => "cards" as const,
  );
  const set = (v: ServerLayout) => {
    localStorage.setItem(LAYOUT_KEY, v);
    layoutListeners.forEach((cb) => cb());
  };
  return [value, set];
}

function LayoutToggle({ value, onChange }: { value: ServerLayout; onChange: (v: ServerLayout) => void }) {
  const options = [
    { v: "cards" as const, icon: LayoutGrid, label: "Show as cards" },
    { v: "list" as const, icon: List, label: "Show as list" },
  ];
  return (
    <div role="group" aria-label="Layout" className="flex items-center rounded-md border border-border bg-elev-2 p-0.5">
      {options.map(({ v, icon: Icon, label }) => (
        <button
          key={v}
          type="button"
          aria-label={label}
          aria-pressed={value === v}
          title={label}
          onClick={() => onChange(v)}
          className={cn(
            "flex size-6 items-center justify-center rounded-[5px] text-muted-foreground transition-colors hover:text-foreground",
            value === v && "bg-elev-3 text-foreground shadow-xs",
          )}
        >
          <Icon className="size-3.5" />
        </button>
      ))}
    </div>
  );
}

/** Load per core — the one number that says "oversubscribed" rather than "busy". */
function loadPerCoreOf(node: InfraNode): number | null {
  const host = node.host;
  return host?.loadAvg?.length && host.cpuCores ? host.loadAvg[0] / host.cpuCores : null;
}

function NodeList({ nodes }: { nodes: InfraNode[] }) {
  const router = useRouter();
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <Table className="table-roomy">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Machine</TableHead>
            <TableHead className="text-right">Load / core</TableHead>
            <TableHead className="text-right">Containers</TableHead>
            <TableHead>Agent</TableHead>
            <TableHead>Last seen</TableHead>
            <TableHead>Tags</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {nodes.map((node) => {
            const st = nodeStatus(node.status);
            const host = node.host;
            const load = loadPerCoreOf(node);
            const href = `/infrastructure/nodes/${node.id}`;
            const platform = [host?.distro ?? host?.os, host?.arch].filter(Boolean).join(" · ");
            const machine = [
              host?.cpuCores ? `${host.cpuCores} vCPU` : null,
              host?.memTotalMb ? `${Math.round(host.memTotalMb / 1024)} GB` : null,
              host?.diskTotalGb ? `${Math.round(host.diskTotalGb)} GB disk` : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <TableRow
                key={node.id}
                className="cursor-pointer"
                onClick={() => router.push(href)}
              >
                <TableCell>
                  <div className="flex min-w-0 items-center gap-2">
                    <StatusDot status={st} />
                    <div className="min-w-0">
                      <Link
                        href={href}
                        className="block truncate text-sm font-medium text-foreground hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {node.name}
                      </Link>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {platform || "platform not reported"}
                      </p>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <StatusPill status={st} className="w-[74px] justify-center">
                    {node.status}
                  </StatusPill>
                </TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{machine || "—"}</TableCell>
                <TableCell
                  className={cn(
                    "text-right tabular-nums",
                    load == null ? "text-muted-foreground" : load >= 1 ? "text-error" : load >= 0.7 ? "text-warn" : "text-foreground",
                  )}
                >
                  {load == null ? "—" : load.toFixed(2)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {node.status === "offline" ? (
                    <span className="text-muted-foreground">stale</span>
                  ) : (
                    <>
                      {node.runningContainerCount}
                      {node.containerCount > node.runningContainerCount && (
                        <span className="text-muted-foreground">/{node.containerCount}</span>
                      )}
                    </>
                  )}
                </TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{node.agentVersion ?? "—"}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{relativeTime(node.lastSeenAt)}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {node.roleTags.length === 0 ? (
                      <span className="text-[11px] text-muted-foreground">—</span>
                    ) : (
                      node.roleTags.map((tag) => (
                        <Pill key={tag} className="px-2 py-0 tabular-nums text-[11px]">
                          {tag}
                        </Pill>
                      ))
                    )}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Node card
// ---------------------------------------------------------------------------

const CELL_RANK: Record<Status, number> = { error: 0, warn: 1, deploy: 2, info: 3, neutral: 4, ok: 5 };

/** Docker state (+ HEALTHCHECK verdict) → tone. Stopped is neutral: it is not running, not failing. */
function containerTone(status: string, health?: string): Status {
  const s = status.toLowerCase();
  if (s.startsWith("running")) return health === "unhealthy" ? "error" : health === "starting" ? "deploy" : "ok";
  if (s.startsWith("restarting") || s.startsWith("paused")) return "warn";
  if (s.startsWith("dead")) return "error";
  return "neutral";
}

/**
 * One cell per container, worst first. An offline node's last report is drawn
 * neutral rather than as still running. An API without `containerStates` only
 * gives counts, so the cells fall back to "a running one" / "one that is not".
 */
function containerCells(node: InfraNode, stale: boolean): StatusCell[] {
  const states = node.containerStates;
  if (!states || states.length === 0) {
    return Array.from({ length: node.containerCount }, (_, i) => ({
      key: String(i),
      status: !stale && i < node.runningContainerCount ? ("ok" as const) : ("neutral" as const),
    }));
  }
  const cells = states.map((c, i) => ({
    key: `${c.name}:${i}`,
    status: stale ? ("neutral" as const) : containerTone(c.status, c.health),
    label: `${c.name} · ${c.status}${c.health ? ` · ${c.health}` : ""}${stale ? " · last report" : ""}`,
  }));
  cells.sort((a, b) => CELL_RANK[a.status] - CELL_RANK[b.status]);
  // the list is capped server-side; the rest still count, as unnamed cells
  for (let i = states.length; i < node.containerCount; i++) cells.push({ key: `more:${i}`, status: "neutral", label: "not listed" });
  return cells;
}

function NodeCard({ node }: { node: InfraNode }) {
  const host = node.host;
  const st = nodeStatus(node.status);
  // Load per core is the one number that says "oversubscribed" rather than "busy";
  // it reads against the core count, never against 100. Absent = not reported.
  const loadPerCore =
    host?.loadAvg?.length && host.cpuCores ? host.loadAvg[0] / host.cpuCores : null;
  const loadPct = loadPerCore == null ? 0 : Math.min(100, loadPerCore * 100);
  const loadTone =
    loadPerCore == null ? "bg-fg-subtle/40" : loadPerCore >= 1 ? "bg-error" : loadPerCore >= 0.7 ? "bg-warn" : "bg-ok";
  const loadText =
    loadPerCore == null ? "text-fg-subtle" : loadPerCore >= 1 ? "text-error" : loadPerCore >= 0.7 ? "text-warn" : "text-muted-foreground";

  const specs: { key: string; icon: typeof Cpu; label: string }[] = [];
  if (host?.cpuCores) specs.push({ key: "cpu", icon: Cpu, label: `${host.cpuCores} vCPU` });
  if (host?.memTotalMb)
    specs.push({ key: "mem", icon: MemoryStick, label: `${Math.round(host.memTotalMb / 1024)} GB` });
  if (host?.diskTotalGb) specs.push({ key: "disk", icon: HardDrive, label: `${Math.round(host.diskTotalGb)} GB` });

  const stale = node.status === "offline";

  const platform = [host?.os, host?.arch].filter(Boolean).join(" · ");
  const cloud = node.cloud
    ? [node.cloud.provider, node.cloud.region, node.cloud.instanceType].filter(Boolean).join(" · ")
    : null;

  return (
    <Link
      href={`/infrastructure/nodes/${node.id}`}
      className="group block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <GlowCard status={st} className="flex h-full flex-col gap-3.5 p-4">
        {/* header — dot, mono name, platform, state chip */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <StatusDot status={st} />
              <span className="truncate tabular-nums text-[13px] text-foreground">{node.name}</span>
            </div>
            <p className="mt-1 truncate pl-3.5 tabular-nums text-[11px] text-fg-subtle">
              {platform || cloud || "platform not reported"}
            </p>
          </div>
          <StatusPill status={st} className="w-[74px] justify-center">
            {node.status}
          </StatusPill>
        </div>

        {/* machine size */}
        <div className="flex flex-wrap gap-1.5">
          {specs.length === 0 ? (
            <span className="tabular-nums text-[11px] text-fg-subtle">capacity not reported yet</span>
          ) : (
            specs.map(({ key, icon: Icon, label }) => (
              <Pill key={key} className="gap-1.5 px-2 text-[11px] tabular-nums">
                <Icon className="size-3 text-fg-subtle" />
                {label}
              </Pill>
            ))
          )}
        </div>

        {/* load per core */}
        <div>
          <div className="flex items-center justify-between tabular-nums text-[11px]">
            <span className="text-fg-subtle">load / core</span>
            <span className={cn("tabular-nums", loadText)}>
              {loadPerCore == null ? "—" : loadPerCore.toFixed(2)}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-elev-3">
            <div
              className={cn("h-full rounded-full transition-[width] duration-700 ease-out-expo", loadTone)}
              style={{ width: `${loadPct}%` }}
            />
          </div>
        </div>

        {/* containers — one cell each. The list read carries counts, not names, so
            a cell is "a running one" or "one that is not"; an offline node's last
            report is drawn neutral rather than as still running. */}
        {node.containerCount > 0 && (
          <div>
            <div className="flex items-center justify-between tabular-nums text-[11px]">
              <span className="text-fg-subtle">containers</span>
              <span className="text-muted-foreground">
                {stale ? "stale" : `${node.runningContainerCount}/${node.containerCount} running`}
              </span>
            </div>
            <StatusGrid size="sm" max={48} className="mt-1.5" cells={containerCells(node, stale)} />
          </div>
        )}

        {/* stats — nested elev-2 panel */}
        <div className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-elev-2 py-2 text-center">
          <div className="min-w-0 px-1">
            <div className="truncate text-xs tabular-nums text-foreground">
              {node.runningContainerCount}
              {node.containerCount > node.runningContainerCount && (
                <span className="text-fg-subtle">/{node.containerCount}</span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-fg-subtle">containers</div>
          </div>
          <div className="min-w-0 px-1">
            <div className="truncate tabular-nums text-xs text-foreground">{node.agentVersion ?? "—"}</div>
            <div className="mt-0.5 text-[11px] text-fg-subtle">agent</div>
          </div>
          <div className="min-w-0 px-1">
            <div className="truncate tabular-nums text-xs text-foreground">{relativeTime(node.lastSeenAt)}</div>
            <div className="mt-0.5 text-[11px] text-fg-subtle">last seen</div>
          </div>
        </div>

        {/* footer — role tags, enrollment */}
        <div className="mt-auto flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap gap-1">
            {node.roleTags.length === 0 ? (
              <span className="tabular-nums text-[11px] text-fg-subtle">no role tags</span>
            ) : (
              node.roleTags.map((tag) => (
                <Pill key={tag} className="px-2 py-0 tabular-nums text-[11px]">
                  {tag}
                </Pill>
              ))
            )}
          </div>
          <StatusPill status={node.enrolled ? "ok" : "warn"}>{node.enrolled ? "enrolled" : "pending"}</StatusPill>
        </div>
      </GlowCard>
    </Link>
  );
}

