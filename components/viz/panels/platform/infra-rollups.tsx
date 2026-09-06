"use client";

// Applications, Fleet Agents and Kubernetes rollups.
//
// Same contract as the rest: each calls the loader the dedicated screen calls,
// with the reader's own session, and each distinguishes "there is nothing" from
// "we could not read". They live in their own file because they are the ones
// that read a SINGLE entity — an application, a node — and that scoping is what
// the picker has to offer, not another chart option.

import { useMemo } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Boxes, Cpu, Layers, LayoutGrid, Server } from "lucide-react";
import { useApplications, useAppMetrics, useInfrastructureSummary } from "@/hooks/api/useApplications";
import { useInfraNodes, useNodeMetrics } from "@/hooks/api/useInfra";
import { useClusters } from "@/hooks/api/useK8s";
import type { AppMetricKey, MetricRange } from "@/lib/api/endpoints/applications";
import type { InfraRange, NodeMetric } from "@/lib/api/endpoints/infra";
import {
  C,
  MiniStat,
  PanelLoading,
  PanelRows,
  PanelUnavailable,
  TOOLTIP,
  clockLabel,
  lastReported,
  msLabel,
  pct,
  relTime,
  statusTone,
  type PlatformPanelDef,
  type PlatformPanelProps,
  type SeriesPoint,
  type Tone,
} from "./shared";

const PAGE = 100;

const chartHeight = (height: number, statsRows: number) =>
  Math.max(height - statsRows * 76 - 16, 90);

/** `15m` is a node window, not an application one — clamp rather than 400. */
const appRange = (range: string | undefined): MetricRange =>
  (["15m", "1h", "6h", "24h", "7d"] as const).includes(range as MetricRange)
    ? (range as MetricRange)
    : "6h";

const nodeRange = (range: string | undefined): InfraRange =>
  (["15m", "1h", "6h", "24h", "7d"] as const).includes(range as InfraRange)
    ? (range as InfraRange)
    : "6h";

/**
 * Whatever spelling a metric endpoint used for its timestamp and value.
 * `/applications/:id/metrics` returns `{ time, value }`; `/infra/nodes/:id/
 * metrics` returns loose objects or `[t, v]` pairs, so one reader covers both
 * rather than each rollup guessing.
 */
function toSeries(points: unknown[]): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  for (const raw of points) {
    let t: unknown = "";
    let value: unknown = null;
    if (Array.isArray(raw)) {
      [t, value] = raw as [unknown, unknown];
    } else if (raw && typeof raw === "object") {
      const p = raw as Record<string, unknown>;
      t = p.time ?? p.timestamp ?? p.t ?? p.ts ?? p["@timestamp"] ?? "";
      value = p.value ?? p.v ?? null;
    } else {
      continue;
    }
    const n = typeof value === "number" ? value : Number(value);
    out.push({ t: clockLabel(t as string), value: Number.isFinite(n) ? n : null });
  }
  return out;
}

// ── Applications ────────────────────────────────────────────────────────────

function AppHealth({ height }: PlatformPanelProps) {
  const apps = useApplications({ limit: PAGE });
  const summary = useInfrastructureSummary();
  const items = useMemo(() => apps.data?.items ?? [], [apps.data]);

  if (apps.isLoading && summary.isLoading) return <PanelLoading height={height} />;
  if (apps.isError && summary.isError) {
    return <PanelUnavailable height={height} label="Could not read applications" />;
  }

  // The summary is the authority when it answered; the list is the fallback, so
  // the panel still says something useful if only one of the two came back.
  const roll = summary.data?.applications;
  const healthy = roll?.healthy ?? items.filter((a) => a.status === "healthy").length;
  const failed = roll?.failed ?? items.filter((a) => a.status === "failed").length;
  const deploying = roll?.deploying ?? items.filter((a) => a.status === "deploying").length;
  const never = roll?.neverDeployed ?? items.filter((a) => !a.lastDeployedAt).length;

  return (
    <div>
      <div className="grid grid-cols-4 gap-3">
        <MiniStat label="Healthy" value={String(healthy)} tone="good" />
        <MiniStat label="Deploying" value={String(deploying)} />
        <MiniStat label="Failed" value={String(failed)} tone={failed > 0 ? "bad" : "default"} />
        <MiniStat label="Never shipped" value={String(never)} />
      </div>
      <div className="mt-4">
        <PanelRows
          empty="No applications yet."
          rows={items.slice(0, 6).map((app) => ({
            id: app.id,
            label: app.name,
            meta: `${app.status}${app.version ? ` / ${app.version}` : ""} / ${relTime(app.lastDeployedAt)}`,
            tone: statusTone(app.status),
          }))}
        />
      </div>
    </div>
  );
}

/** Which series to draw, and how to read its numbers. */
const APP_SERIES: { key: AppMetricKey; label: string; unit: "count" | "percent" | "ms" }[] = [
  { key: "requests", label: "Requests", unit: "count" },
  { key: "errors", label: "Errors", unit: "count" },
  { key: "latency", label: "Latency", unit: "ms" },
  { key: "cpu", label: "CPU", unit: "percent" },
  { key: "memory", label: "Memory", unit: "percent" },
];

const formatByUnit = (value: number | null, unit: "count" | "percent" | "ms") => {
  if (value === null) return "—";
  if (unit === "percent") return pct(value, 1);
  if (unit === "ms") return msLabel(value);
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(Math.round(value));
};

function AppMetricsPanel({ height, options }: PlatformPanelProps) {
  const apps = useApplications({ limit: PAGE });
  const items = useMemo(() => apps.data?.items ?? [], [apps.data]);
  // Unpinned, the panel reads the first application rather than refusing to
  // draw — a workspace with one app should not have to configure anything.
  const app = items.find((a) => a.id === options.appId) ?? items[0] ?? null;
  const metrics = useAppMetrics(app?.id, { range: appRange(options.range) });

  const series = useMemo(() => {
    const raw = metrics.data?.series;
    if (!raw) return [];
    const requests = toSeries(raw.requests ?? []);
    const errors = toSeries(raw.errors ?? []);
    const latency = toSeries(raw.latency ?? []);
    return requests.map((p, i) => ({
      t: p.t,
      requests: p.value,
      errors: errors[i]?.value ?? null,
      latency: latency[i]?.value ?? null,
    }));
  }, [metrics.data]);

  if (apps.isLoading) return <PanelLoading height={height} />;
  if (apps.isError) return <PanelUnavailable height={height} label="Could not read applications" />;
  if (!app) return <PanelUnavailable height={height} label="No applications yet" />;
  if (metrics.isLoading) return <PanelLoading height={height} />;
  if (metrics.isError) {
    return <PanelUnavailable height={height} label={`Could not read metrics for ${app.name}`} />;
  }

  const sources = metrics.data?.sources;

  return (
    <div>
      <p className="mb-2 truncate text-xs text-muted-foreground">
        {app.name} · {metrics.data?.environment?.name ?? "environment"} · last {appRange(options.range)}
      </p>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
        {APP_SERIES.map((s) => {
          const points = toSeries(metrics.data?.series?.[s.key] ?? []);
          // "Nothing collects this yet" and "it really is zero" are different
          // answers, and the endpoint already distinguishes them for us.
          const uncollected = sources?.[s.key] === "none";
          return (
            <MiniStat
              key={s.key}
              label={s.label}
              value={uncollected ? "—" : formatByUnit(lastReported(points), s.unit)}
              tone={s.key === "errors" && (lastReported(points) ?? 0) > 0 ? "bad" : "default"}
            />
          );
        })}
      </div>
      {series.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted-foreground">
          Nothing has reported metrics for this application yet.
        </div>
      ) : (
        <div className="mt-4 w-full" style={{ height: chartHeight(height, 1) }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
              <XAxis dataKey="t" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={30} />
              <Tooltip {...TOOLTIP} />
              <Area type="monotone" dataKey="requests" stroke={C.info} fill={C.info} fillOpacity={0.15} strokeWidth={2} dot={false} />
              <Area type="monotone" dataKey="errors" stroke={C.fail} fill={C.fail} fillOpacity={0.2} strokeWidth={2} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

// ── Fleet Agents ────────────────────────────────────────────────────────────

function FleetNodes({ height }: PlatformPanelProps) {
  const nodes = useInfraNodes({ limit: PAGE });
  const summary = useInfrastructureSummary();
  const items = useMemo(() => nodes.data?.items ?? [], [nodes.data]);

  if (nodes.isLoading) return <PanelLoading height={height} />;
  if (nodes.isError) return <PanelUnavailable height={height} label="Could not read the node registry" />;

  const online = items.filter(
    (n) => n.status === "online" || n.status === "ready" || n.status === "healthy",
  ).length;
  const enrolled = items.filter((n) => n.enrolled).length;
  const util = summary.data?.utilization;
  const bars = [
    { label: "CPU", value: util?.cpuPct ?? 0, fill: C.warn },
    { label: "Memory", value: util?.memoryPct ?? 0, fill: C.info },
  ];
  const haveUtil = util?.cpuPct !== null && util?.cpuPct !== undefined;

  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        <MiniStat label="Nodes" value={String(items.length)} />
        <MiniStat label="Online" value={String(online)} tone={online === items.length ? "good" : "warn"} />
        <MiniStat
          label="Enrolled"
          value={String(enrolled)}
          tone={enrolled < items.length ? "warn" : "good"}
        />
      </div>
      {haveUtil ? (
        <div className="mt-4 w-full" style={{ height: chartHeight(height, 2) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bars} layout="vertical" margin={{ top: 4, right: 12, bottom: 0, left: 0 }} barSize={18}>
              <XAxis type="number" domain={[0, 100]} stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="label" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={56} />
              <Tooltip {...TOOLTIP} />
              <Bar dataKey="value" radius={[0, 4, 4, 0]} fill={C.info} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : null}
      <div className="mt-4">
        <PanelRows
          empty="No agents enrolled yet."
          rows={items.slice(0, 5).map((n) => ({
            id: n.id,
            label: n.name,
            meta: `${n.status} / ${n.containerCount} containers / ${relTime(n.lastSeenAt)}`,
            tone: (n.enrolled ? statusTone(n.status) : "warn") as Tone,
          }))}
        />
      </div>
    </div>
  );
}

const NODE_SERIES: { key: NodeMetric; label: string; unit: "percent" | "kbps"; colour: string }[] = [
  { key: "cpu", label: "CPU", unit: "percent", colour: C.info },
  { key: "memory", label: "Memory", unit: "percent", colour: C.ok },
  { key: "disk", label: "Disk", unit: "percent", colour: C.warn },
  { key: "network", label: "Network", unit: "kbps", colour: C.fail },
];

const nodeValue = (v: number | null, unit: "percent" | "kbps") => {
  if (v === null) return "—";
  if (unit === "percent") return `${v.toFixed(1)}%`;
  return v >= 1000 ? `${(v / 1000).toFixed(2)} Mbps` : `${v.toFixed(1)} kbps`;
};

function FleetMetrics({ height, options }: PlatformPanelProps) {
  const nodes = useInfraNodes({ limit: PAGE });
  const items = useMemo(() => nodes.data?.items ?? [], [nodes.data]);
  const node = items.find((n) => n.id === options.nodeId) ?? items[0] ?? null;
  const range = nodeRange(options.range);

  // One chart, four series — CPU spiking while memory is flat is a different
  // incident from all four moving together, so they share an axis and a window.
  const cpu = useNodeMetrics(node?.id ?? "", { metric: "cpu", range });
  const memory = useNodeMetrics(node?.id ?? "", { metric: "memory", range });
  const disk = useNodeMetrics(node?.id ?? "", { metric: "disk", range });
  const network = useNodeMetrics(node?.id ?? "", { metric: "network", range });
  const queries = [cpu, memory, disk, network];

  const points = useMemo(() => {
    const c = toSeries(cpu.data?.points ?? []);
    const m = toSeries(memory.data?.points ?? []);
    const d = toSeries(disk.data?.points ?? []);
    return c.map((p, i) => ({
      t: p.t,
      cpu: p.value,
      memory: m[i]?.value ?? null,
      disk: d[i]?.value ?? null,
    }));
  }, [cpu.data, memory.data, disk.data]);

  if (nodes.isLoading) return <PanelLoading height={height} />;
  if (nodes.isError) return <PanelUnavailable height={height} label="Could not read the node registry" />;
  if (!node) return <PanelUnavailable height={height} label="No Fleet Agent nodes yet" />;
  if (queries.every((q) => q.isLoading)) return <PanelLoading height={height} />;
  if (queries.every((q) => q.isError)) {
    return <PanelUnavailable height={height} label={`Could not read metrics for ${node.name}`} />;
  }

  const latest: Record<NodeMetric, number | null> = {
    cpu: lastReported(toSeries(cpu.data?.points ?? [])),
    memory: lastReported(toSeries(memory.data?.points ?? [])),
    disk: lastReported(toSeries(disk.data?.points ?? [])),
    network: lastReported(toSeries(network.data?.points ?? [])),
  };

  return (
    <div>
      <p className="mb-2 truncate text-xs text-muted-foreground">
        {node.name} · {node.status} · last {range}
      </p>
      <div className="grid grid-cols-4 gap-3">
        {NODE_SERIES.map((s) => (
          <MiniStat
            key={s.key}
            label={s.label}
            value={nodeValue(latest[s.key], s.unit)}
            tone={s.unit === "percent" && (latest[s.key] ?? 0) > 90 ? "bad" : "default"}
          />
        ))}
      </div>
      {points.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted-foreground">
          This node reported no samples in the last {range}.
        </div>
      ) : (
        <div className="mt-4 w-full" style={{ height: chartHeight(height, 1) }}>
          <ResponsiveContainer width="100%" height="100%">
            {/* A percentage series belongs on a 0–100 axis: autoscaled, a quiet
                host zooms into its own noise and reads as a saturated one. */}
            <AreaChart data={points} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
              <XAxis dataKey="t" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis domain={[0, 100]} stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={30} />
              <Tooltip {...TOOLTIP} />
              <Area type="monotone" dataKey="cpu" stroke={C.info} fill={C.info} fillOpacity={0.15} strokeWidth={2} dot={false} />
              <Area type="monotone" dataKey="memory" stroke={C.ok} fill={C.ok} fillOpacity={0.15} strokeWidth={2} dot={false} />
              <Area type="monotone" dataKey="disk" stroke={C.warn} fill={C.warn} fillOpacity={0.12} strokeWidth={2} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

// ── Kubernetes ──────────────────────────────────────────────────────────────

function K8sClusters({ height, options }: PlatformPanelProps) {
  const clusters = useClusters();
  const items = useMemo(() => clusters.data?.items ?? [], [clusters.data]);

  if (clusters.isLoading) return <PanelLoading height={height} />;
  if (clusters.isError) return <PanelUnavailable height={height} label="Could not read the cluster registry" />;

  // Pinned to one cluster, the panel reports that cluster; otherwise it adds up
  // the fleet. Both read the SAME health record the cluster page reads — there
  // is no second probe and no number computed only here.
  const scope = options.clusterId ? items.filter((c) => c.id === options.clusterId) : items;
  const health = scope.map((c) => c.health).filter((h) => h !== null);
  const sum = (pick: (h: NonNullable<(typeof health)[number]>) => number) =>
    health.reduce((n, h) => n + pick(h!), 0);

  const nodes = sum((h) => h.nodeCount);
  const nodesReady = sum((h) => h.nodeReady);
  const pods = sum((h) => h.podCount);
  const podsFailed = sum((h) => h.podFailed);
  const connected = scope.filter((c) => c.status === "connected").length;

  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        <MiniStat
          label="Clusters"
          value={`${connected}/${scope.length}`}
          tone={scope.length > 0 && connected === scope.length ? "good" : "warn"}
        />
        <MiniStat
          label="Nodes ready"
          value={nodes > 0 ? `${nodesReady}/${nodes}` : "—"}
          tone={nodes > 0 && nodesReady < nodes ? "warn" : "default"}
        />
        <MiniStat
          label="Pods"
          value={pods > 0 ? String(pods) : "—"}
          tone={podsFailed > 0 ? "bad" : "default"}
        />
      </div>
      <div className="mt-4">
        <PanelRows
          empty="No clusters connected yet."
          rows={scope.slice(0, 6).map((c) => ({
            id: c.id,
            label: c.name,
            meta:
              c.health
                ? `${c.status} / ${c.health.nodeReady}/${c.health.nodeCount} nodes / ${c.health.podRunning} running`
                : // A cluster with no health record has never been probed —
                  // saying "0 nodes" would report that as an empty cluster.
                  `${c.status} / not probed yet`,
            tone: statusTone(c.status),
          }))}
        />
      </div>
    </div>
  );
}

// ── the catalog entries ─────────────────────────────────────────────────────

export const INFRA_PLATFORM_PANELS = {
  "app-health": {
    label: "Application health",
    source: "Apps",
    hint: "Every application by status, and what has never shipped.",
    icon: LayoutGrid,
    Component: AppHealth,
    layout: { w: 6, h: 12 },
  },
  "app-metrics": {
    label: "App metrics",
    source: "Apps",
    hint: "One application's requests, errors, latency, CPU and memory.",
    icon: Layers,
    Component: AppMetricsPanel,
    layout: { w: 6, h: 12 },
    scope: "app",
    ranged: true,
  },
  "fleet-nodes": {
    label: "Fleet agents",
    source: "Fleet",
    hint: "Enrolled hosts, what is online, and workspace CPU / memory.",
    icon: Server,
    Component: FleetNodes,
    layout: { w: 4, h: 13 },
  },
  "fleet-metrics": {
    label: "Agent metrics",
    source: "Fleet",
    hint: "One host's CPU, memory, disk and network over time.",
    icon: Cpu,
    Component: FleetMetrics,
    layout: { w: 6, h: 12 },
    scope: "node",
    ranged: true,
  },
  "k8s-clusters": {
    label: "Kubernetes",
    source: "Kubernetes",
    hint: "Clusters connected, nodes ready and pods running.",
    icon: Boxes,
    Component: K8sClusters,
    layout: { w: 4, h: 12 },
    scope: "cluster",
  },
} satisfies Record<string, PlatformPanelDef>;
