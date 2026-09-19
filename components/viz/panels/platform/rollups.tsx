"use client";

// The platform rollups a `platform` panel can draw.
//
// Services, Apps, Workflows and Cases live here; Applications, Fleet Agents and
// Kubernetes live in `infra-rollups.tsx` and are merged into the one catalog
// below, because those are the rollups that read a SINGLE entity and the
// scoping they need is a picker concern, not another chart option.
//
// Each is self-contained: it calls the same `hooks/api` loaders the dedicated
// screen calls, with the reader's own session and workspace, so a panel can
// never show something its author could not open himself. None of them touch
// the dashboard's panel-data route — there is no dataset underneath a monitored
// service, and inventing one would mean a second copy of the observe module
// expressed as SQL.
//
// A failed read says so. A rollup that rendered 0 for "no services" and for
// "the services call failed" would be a panel that lies quietly, so every one
// of these distinguishes the two.

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AppWindow,
  BriefcaseBusiness,
  Gauge,
  Inbox,
  Radio,
  Rocket,
  Workflow as WorkflowIcon,
} from "lucide-react";
import { useServices, useServiceSummary } from "@/hooks/api/useObserve";
import { useDeployments } from "@/hooks/api/useDeployments";
import { useAppInstalls } from "@/hooks/api/useApps";
import { useSupportCases, useSupportOverview } from "@/hooks/api/useSupport";
import { useAllWorkflowRuns, useWorkflowsMetrics } from "@/hooks/api/useWorkflows";
import type { MonitoredService } from "@/lib/api/endpoints/observe";
import { StatusMix } from "@/components/ops";
import { chartAxis, chartBar, chartGrid, chartLine, chartSeam } from "@/lib/chart-theme";
import type { PlatformPanelId } from "@/lib/viz-types";
import { INFRA_PLATFORM_PANELS } from "./infra-rollups";
import {
  C,
  MiniStat,
  SERIES,
  PanelLoading,
  PanelRows,
  PanelUnavailable,
  TOOLTIP,
  bucketByDay,
  dayBuckets,
  duration,
  msLabel,
  pct,
  pickNum,
  relTime,
  statusRank,
  statusTone,
  sumRow,
  type PlatformPanelDef,
  type PlatformPanelProps,
  type PlatformSource,
  type Tone,
} from "./shared";

/** One page of each list is plenty for a rollup; a panel is not a table. */
const PAGE = 100;

const DEPLOY_KEYS = ["healthy", "failed", "in_progress"];
const RUN_KEYS = ["success", "error", "other"];

/** The chart under a stat row gets whatever the frame did not give the stats. */
const chartHeight = (height: number, statsRows: number) =>
  Math.max(height - statsRows * 76 - 16, 90);

// ── Services ────────────────────────────────────────────────────────────────

function ServiceHealth({ height }: PlatformPanelProps) {
  const services = useServices({ limit: PAGE });
  const items = useMemo(() => services.data?.items ?? [], [services.data]);

  if (services.isLoading) return <PanelLoading height={height} />;
  if (services.isError) return <PanelUnavailable height={height} label="Could not read monitored services" />;

  const healthy = items.filter((s) => s.status === "healthy").length;
  const down = items.filter((s) => statusRank(s.status) === 0).length;
  const degraded = Math.max(items.length - healthy - down, 0);
  // A status mix is a bar and a dot legend, not a donut — colour is a dot, a
  // chip or a bar. The worst services follow, since that is why it was opened.
  const worst = [...items].sort(
    (a, b) => statusRank(a.status) - statusRank(b.status) || a.name.localeCompare(b.name),
  );

  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        <MiniStat label="Healthy" value={String(healthy)} tone="good" />
        <MiniStat label="Degraded" value={String(degraded)} tone="warn" />
        <MiniStat label="Down" value={String(down)} tone={down > 0 ? "bad" : "default"} />
      </div>
      {items.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-fg-subtle">No monitored services yet.</div>
      ) : (
        <>
          <StatusMix
            className="mt-4"
            segments={[
              { status: "ok", label: "healthy", value: healthy },
              { status: "warn", label: "degraded", value: degraded },
              { status: "error", label: "down", value: down },
            ]}
          />
          <div className="mt-3 overflow-hidden" style={{ maxHeight: Math.max(chartHeight(height, 1) - 40, 44) }}>
            <PanelRows
              empty="No monitored services yet."
              rows={worst.slice(0, 5).map((svc) => ({
                id: svc.id,
                label: svc.name,
                meta: `${svc.env} · ${svc.status} · ${relTime(svc.lastScrapeAt)}`,
                tone: statusTone(svc.status),
              }))}
            />
          </div>
        </>
      )}
    </div>
  );
}

function ServiceFocus({ height, options }: PlatformPanelProps) {
  const services = useServices({ limit: PAGE });
  const ranked: MonitoredService[] = useMemo(
    () =>
      [...(services.data?.items ?? [])].sort(
        (a, b) => statusRank(a.status) - statusRank(b.status) || a.name.localeCompare(b.name),
      ),
    [services.data],
  );
  // The panel's author may pin one service; otherwise the worst one is the one
  // an operator opened this for.
  const focus = ranked.find((s) => s.id === options.serviceId) ?? ranked[0] ?? null;
  const summary = useServiceSummary(focus?.id, { range: options.range ?? "6h" });

  if (services.isLoading) return <PanelLoading height={height} />;
  if (services.isError) return <PanelUnavailable height={height} label="Could not read monitored services" />;
  if (!focus) return <PanelUnavailable height={height} label="No monitored services yet" />;

  const s = summary.data as Record<string, unknown> | undefined;
  const uptime = pickNum(s, ["uptime", "uptimePct", "uptime30d"]);
  const errRate = pickNum(s, ["errorRate", "errorRatePct"]);
  const p95 = pickNum(s, ["p95Latency", "p95", "latencyP95"]);
  const rps = pickNum(s, ["requestRate", "rps"]);

  return (
    <div>
      <p className="mb-2 truncate tabular-nums text-[11px] text-fg-subtle">
        {focus.name} · {focus.env} · {focus.status}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <MiniStat label="Uptime" value={uptime === null ? "—" : pct(uptime, 2)} tone={uptime === null ? "default" : "good"} />
        <MiniStat
          label="Error rate"
          value={errRate === null ? "—" : pct(errRate, 2)}
          tone={errRate !== null && errRate > 1 ? "warn" : "default"}
        />
        <MiniStat label="p95 latency" value={msLabel(p95)} />
        <MiniStat
          label="Throughput"
          value={rps === null ? "—" : `${rps.toFixed(rps < 10 ? 2 : 0)}/s`}
        />
      </div>
      <div className="mt-4">
        <PanelRows
          empty="No monitored services yet."
          rows={ranked.slice(0, 4).map((svc) => ({
            id: svc.id,
            label: svc.name,
            meta: `${svc.env} · ${svc.status} · ${relTime(svc.lastScrapeAt)}`,
            tone: statusTone(svc.status),
          }))}
        />
      </div>
    </div>
  );
}

// ── Apps ────────────────────────────────────────────────────────────────────

function AppInstalls({ height }: PlatformPanelProps) {
  const apps = useAppInstalls();
  const items = useMemo(() => apps.data?.items ?? [], [apps.data]);

  if (apps.isLoading) return <PanelLoading height={height} />;
  if (apps.isError) return <PanelUnavailable height={height} label="Could not read app installs" />;

  const installed = items.filter((a) => a.status === "installed").length;
  const failed = items.filter((a) => a.status === "failed").length;
  const installing = items.filter((a) => a.status === "installing").length;

  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        <MiniStat label="Installed" value={String(installed)} tone="good" />
        <MiniStat label="Installing" value={String(installing)} />
        <MiniStat label="Failed" value={String(failed)} tone={failed > 0 ? "bad" : "default"} />
      </div>
      <div className="mt-4">
        <PanelRows
          empty="No apps installed yet."
          rows={items.slice(0, 6).map((app) => ({
            id: app.id,
            label: app.schemaName || app.appId,
            meta: `${app.appId} · ${app.status}${app.error ? ` · ${app.error}` : ""}`,
            tone: (app.status === "failed" ? "bad" : app.status === "installed" ? "good" : "default") as Tone,
          }))}
        />
      </div>
    </div>
  );
}

function Deployments({ height }: PlatformPanelProps) {
  const deployments = useDeployments({ limit: PAGE });
  const items = useMemo(() => deployments.data?.items ?? [], [deployments.data]);

  const series = useMemo(
    () =>
      bucketByDay(
        items,
        7,
        (d) => d.createdAt,
        (d) =>
          d.status === "healthy"
            ? "healthy"
            : d.status === "failed" || d.status === "unhealthy" || d.status === "rolled_back"
              ? "failed"
              : "in_progress",
        DEPLOY_KEYS,
      ),
    [items],
  );

  if (deployments.isLoading) return <PanelLoading height={height} />;
  if (deployments.isError) return <PanelUnavailable height={height} label="Could not read deployments" />;

  const total = series.reduce((n, r) => n + sumRow(r, DEPLOY_KEYS), 0);
  const failed = series.reduce((n, r) => n + ((r.failed as number) || 0), 0);
  // Change failure rate over nothing is not 0% — it is no answer.
  const cfr = total > 0 ? (failed / total) * 100 : null;

  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        <MiniStat label="Deploys" value={String(total)} />
        <MiniStat label="Failed" value={String(failed)} tone={failed > 0 ? "bad" : "good"} />
        <MiniStat label="CFR" value={cfr === null ? "—" : pct(cfr, 1)} tone={cfr !== null && cfr > 15 ? "bad" : "default"} />
      </div>
      <div className="mt-4 w-full" style={{ height: chartHeight(height, 1) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={series} margin={{ top: 8, right: 10, bottom: 0, left: 0 }} barSize={16}>
            <CartesianGrid {...chartGrid} />
            <XAxis dataKey="label" {...chartAxis} />
            <YAxis {...chartAxis} width={26} allowDecimals={false} />
            <Tooltip {...TOOLTIP} />
            <Bar dataKey="healthy" stackId="d" fill={C.ok} {...chartSeam} />
            <Bar dataKey="in_progress" stackId="d" fill={C.info} {...chartSeam} />
            <Bar dataKey="failed" stackId="d" fill={C.fail} {...chartSeam} radius={chartBar.radius} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ── Workflows ───────────────────────────────────────────────────────────────

function WorkflowRuns({ height }: PlatformPanelProps) {
  const runs = useAllWorkflowRuns({ limit: PAGE });
  const items = useMemo(() => runs.data?.items ?? [], [runs.data]);

  const series = useMemo(() => {
    const counts = bucketByDay(
      items,
      7,
      (r) => r.createdAt,
      (r) => (r.status === "success" ? "success" : r.status === "error" ? "error" : "other"),
      RUN_KEYS,
    );
    const buckets = dayBuckets(7);
    return counts.map((row, i) => {
      const b = buckets[i];
      const ds = items
        .filter((r) => {
          const t = new Date(r.createdAt).getTime();
          return !Number.isNaN(t) && t >= b.start && t < b.end && typeof r.durationMs === "number";
        })
        .map((r) => r.durationMs as number)
        .sort((a, z) => a - z);
      const p50 = ds.length > 0 ? ds[Math.floor(ds.length / 2)] : 0;
      return { ...row, p50Min: Number((p50 / 60000).toFixed(2)) };
    });
  }, [items]);

  if (runs.isLoading) return <PanelLoading height={height} />;
  if (runs.isError) return <PanelUnavailable height={height} label="Could not read workflow runs" />;

  return (
    <div className="w-full" style={{ height: Math.max(height - 8, 120) }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={series} margin={{ top: 8, right: 10, bottom: 0, left: 0 }} barSize={16}>
          <CartesianGrid {...chartGrid} />
          <XAxis dataKey="label" {...chartAxis} />
          <YAxis {...chartAxis} width={26} allowDecimals={false} />
          <Tooltip {...TOOLTIP} />
          <Bar dataKey="success" stackId="r" fill={C.ok} {...chartSeam} />
          <Bar dataKey="other" stackId="r" fill={C.muted} {...chartSeam} />
          <Bar dataKey="error" stackId="r" fill={C.fail} {...chartSeam} radius={chartBar.radius} />
          {/* Duration is not a state — a categorical slot, not the warn tone. */}
          <Line type="monotone" dataKey="p50Min" stroke={SERIES[0]} {...chartLine} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function WorkflowKpis({ height }: PlatformPanelProps) {
  const runs = useAllWorkflowRuns({ limit: PAGE });
  const metrics = useWorkflowsMetrics();
  const items = useMemo(() => runs.data?.items ?? [], [runs.data]);

  if (runs.isLoading && metrics.isLoading) return <PanelLoading height={height} />;
  if (runs.isError && metrics.isError) {
    return <PanelUnavailable height={height} label="Could not read workflow metrics" />;
  }

  const succeeded = items.filter((r) => r.status === "success").length;
  const finished = items.filter((r) => r.status === "success" || r.status === "error").length;
  const successRate = metrics.data?.successRate ?? (finished > 0 ? (succeeded / finished) * 100 : null);
  const running = items.filter((r) => r.status === "running" || r.status === "queued").length;

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <MiniStat label="Runs 24h" value={String(metrics.data?.runs24h ?? items.length)} />
        <MiniStat
          label="Success"
          value={successRate === null ? "—" : pct(successRate, 1)}
          tone={
            successRate === null ? "default" : successRate >= 95 ? "good" : successRate >= 80 ? "warn" : "bad"
          }
        />
        <MiniStat label="Running" value={String(metrics.data?.runningCount ?? running)} />
        <MiniStat label="Avg duration" value={duration(metrics.data?.avgDurationMs)} />
      </div>
      <div className="mt-4">
        <PanelRows
          empty="No workflow runs yet."
          rows={items.slice(0, 4).map((r) => ({
            id: r.id,
            label: r.workflowName ?? r.workflowId,
            meta: `${r.status}${r.durationMs ? ` · ${duration(r.durationMs)}` : ""} · ${relTime(r.createdAt)}`,
            tone: (r.status === "error" ? "bad" : r.status === "success" ? "good" : "default") as Tone,
          }))}
        />
      </div>
    </div>
  );
}

// ── Support ─────────────────────────────────────────────────────────────────

function SupportInbox({ height }: PlatformPanelProps) {
  const overview = useSupportOverview();
  const cases = useSupportCases({ open: true, limit: PAGE });
  const items = useMemo(() => cases.data?.items ?? [], [cases.data]);

  if (cases.isLoading && overview.isLoading) return <PanelLoading height={height} />;
  if (cases.isError && overview.isError) {
    return <PanelUnavailable height={height} label="Could not read support cases" />;
  }

  const open = overview.data?.open ?? items.length;
  const unassigned = overview.data?.unassigned ?? 0;
  const p1 = items.filter((c) => c.priority === "P1").length;

  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        <MiniStat label="Open" value={String(open)} />
        <MiniStat label="Unassigned" value={String(unassigned)} tone={unassigned > 0 ? "warn" : "good"} />
        <MiniStat label="P1" value={String(p1)} tone={p1 > 0 ? "bad" : "default"} />
      </div>
      <div className="mt-4">
        <PanelRows
          empty="No open cases."
          rows={items.slice(0, 6).map((c) => ({
            id: c.id,
            label: `${c.key} · ${c.title}`,
            meta: `${c.priority} · ${c.status} · ${relTime(c.createdAt)}`,
            tone: (c.sla.resolution === "breached" || c.priority === "P1"
              ? "bad"
              : c.sla.resolution === "at_risk"
                ? "warn"
                : "default") as Tone,
          }))}
        />
      </div>
    </div>
  );
}

function SupportSla({ height }: PlatformPanelProps) {
  const overview = useSupportOverview();

  if (overview.isLoading) return <PanelLoading height={height} />;
  if (overview.isError) return <PanelUnavailable height={height} label="Could not read the support overview" />;

  const breached = overview.data?.slaBreached ?? 0;
  const atRisk = overview.data?.slaAtRisk ?? 0;
  const open = overview.data?.open ?? 0;
  const unassigned = overview.data?.unassigned ?? 0;
  const bars = [
    { label: "Breached", value: breached, fill: C.fail },
    { label: "At risk", value: atRisk, fill: C.warn },
    { label: "Open", value: open, fill: C.info },
  ];

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <MiniStat label="Breached" value={String(breached)} tone={breached > 0 ? "bad" : "good"} />
        <MiniStat label="At risk" value={String(atRisk)} tone={atRisk > 0 ? "warn" : "good"} />
        <MiniStat label="Open cases" value={String(open)} />
        <MiniStat label="Unassigned" value={String(unassigned)} tone={unassigned > 0 ? "warn" : "good"} />
      </div>
      <div className="mt-4 w-full" style={{ height: chartHeight(height, 2) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={bars} margin={{ top: 8, right: 10, bottom: 0, left: 0 }} barSize={26}>
            <CartesianGrid {...chartGrid} />
            <XAxis dataKey="label" {...chartAxis} />
            <YAxis {...chartAxis} width={26} allowDecimals={false} />
            <Tooltip {...TOOLTIP} />
            <Bar dataKey="value" {...chartBar}>
              {bars.map((entry) => (
                <Cell key={entry.label} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ── the catalog ─────────────────────────────────────────────────────────────

/**
 * What a `platform` panel may be. Adding one is an entry here — the backend
 * stores the id inside `config.platform.panel`, so another rollup is never a
 * migration. The id list is mirrored by the backend enum, which is what stops a
 * panel being stored pointing at a renderer this app does not ship.
 */
export const PLATFORM_PANEL_CATALOG: Record<PlatformPanelId, PlatformPanelDef> = {
  ...INFRA_PLATFORM_PANELS,
  "service-health": {
    label: "Service health",
    source: "Services",
    hint: "Monitored services by status.",
    icon: Activity,
    Component: ServiceHealth,
    layout: { w: 4, h: 10 },
  },
  "service-focus": {
    label: "Service focus",
    source: "Services",
    hint: "SLO posture for one service, worst-first.",
    icon: Radio,
    Component: ServiceFocus,
    layout: { w: 4, h: 12 },
    scope: "service",
    ranged: true,
  },
  "app-installs": {
    label: "App installs",
    source: "Apps",
    hint: "Installed app schemas and install health.",
    icon: AppWindow,
    Component: AppInstalls,
    layout: { w: 4, h: 12 },
  },
  deployments: {
    label: "Deployments",
    source: "Apps",
    hint: "Deploys per day over the last 7 days, and change failure rate.",
    icon: Rocket,
    Component: Deployments,
    layout: { w: 6, h: 10 },
  },
  "workflow-runs": {
    label: "Workflow runs",
    source: "Workflows",
    hint: "Run outcomes per day with p50 duration.",
    icon: WorkflowIcon,
    Component: WorkflowRuns,
    layout: { w: 6, h: 10 },
  },
  "workflow-kpis": {
    label: "Workflow KPIs",
    source: "Workflows",
    hint: "Runs, success rate, in-flight work and average duration.",
    icon: Gauge,
    Component: WorkflowKpis,
    layout: { w: 4, h: 12 },
  },
  "support-inbox": {
    label: "Case inbox",
    source: "Cases",
    hint: "Open cases, what is unassigned and what is P1.",
    icon: Inbox,
    Component: SupportInbox,
    layout: { w: 4, h: 12 },
  },
  "support-sla": {
    label: "Support SLA",
    source: "Cases",
    hint: "Breach and risk pressure across open cases.",
    icon: BriefcaseBusiness,
    Component: SupportSla,
    layout: { w: 4, h: 12 },
  },
};

export const PLATFORM_PANEL_IDS = Object.keys(PLATFORM_PANEL_CATALOG) as PlatformPanelId[];

/** The order the pickers group by — broadest concern first. */
export const PLATFORM_SOURCES: PlatformSource[] = [
  "Services",
  "Apps",
  "Fleet",
  "Kubernetes",
  "Workflows",
  "Cases",
];

export const isPlatformPanelId = (value: unknown): value is PlatformPanelId =>
  typeof value === "string" && value in PLATFORM_PANEL_CATALOG;
