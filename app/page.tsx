"use client";

// Platform overview — an analytics/SRE console, not a module index. Everything
// here is a rollup over the shipped APIs: delivery (deploys, builds, workflow
// runs), reliability (alerts, service health, error rate) and capacity (nodes,
// utilization). No tables to manage anything; deep work happens on the module page.

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Gauge,
  LayoutDashboard,
  Loader2,
  Radio,
  Rocket,
  Server,
  ShieldAlert,
  Timer,
  X,
  Workflow as WorkflowIcon,
  type LucideIcon,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  Pie,
  PieChart,
  RadialBar,
  RadialBarChart,
  ReferenceLine,
  ResponsiveContainer,
  ComposedChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/api/QueryState";
import { DashboardView } from "@/components/dashboards/DashboardView";
import { FleetAgentMonitor } from "@/components/infra/FleetAgentMonitor";
import {
  useOverview,
  useServiceMetricsBatch,
  useServiceSummary,
  useServices,
} from "@/hooks/api/useObserve";
import { useAlerts, useAlertRules } from "@/hooks/api/useAlerts";
import { useInfrastructureSummary } from "@/hooks/api/useApplications";
import { useDeployments } from "@/hooks/api/useDeployments";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useAppInstalls } from "@/hooks/api/useApps";
import { useMe, useUpdateUserPreferences } from "@/hooks/api/useAuth";
import { useSupportCases, useSupportOverview } from "@/hooks/api/useSupport";
import { useAllWorkflowRuns, useWorkflowsMetrics } from "@/hooks/api/useWorkflows";
import type { AlertRule } from "@/lib/api/endpoints/alerts";
import { OBSERVE_RANGES } from "@/lib/api/endpoints/observe";
import type { MetricSeriesPoint, MonitoredService, ObserveRange } from "@/lib/api/endpoints/observe";

// The /overview payload is an opaque aggregate; read known-ish keys defensively.
type Ov = Record<string, unknown>;

/** Every list endpoint is cursor-paginated, so a page read is a floor, not a total. */
const PAGE = 100;
const DAY_MS = 86_400_000;

/** Stable empty page so a pending query does not re-key every memo below. */
const NONE: never[] = [];

const DEPLOY_KEYS = ["healthy", "failed", "in_progress"];
const RUN_KEYS = ["success", "error", "other"];
/** The three reserved keys the service monitor draws by name; anything else is a fallback series. */
const RESERVED_METRIC_KEYS = ["latency", "requests", "errors"];

/** Status colours are reserved — never reused as a "series 4". */
const C = {
  ok: "var(--chart-2)",
  fail: "var(--destructive)",
  warn: "var(--chart-3)",
  info: "var(--chart-1)",
  muted: "var(--muted-foreground)",
} as const;

const TOOLTIP = {
  contentStyle: {
    backgroundColor: "var(--card)",
    borderColor: "var(--border)",
    borderRadius: "8px",
    fontSize: "12px",
  },
  itemStyle: { color: "var(--foreground)" },
  labelStyle: { color: "var(--muted-foreground)" },
} as const;

// ── shaping helpers ─────────────────────────────────────────────────────────

type Row = { label: string } & Record<string, string | number>;

function dayBuckets(days: number): { label: string; start: number; end: number }[] {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const out: { label: string; start: number; end: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const start = midnight.getTime() - i * DAY_MS;
    out.push({
      label: new Date(start).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      start,
      end: start + DAY_MS,
    });
  }
  return out;
}

/** Counts `items` into one row per day, keyed by whatever `classify` returns. */
function bucketByDay<T>(
  items: T[],
  days: number,
  at: (x: T) => string | null | undefined,
  classify: (x: T) => string | null,
  keys: string[],
): Row[] {
  const rows: Row[] = dayBuckets(days).map((b) => {
    const row: Row = { label: b.label };
    for (const k of keys) row[k] = 0;
    row._start = b.start;
    row._end = b.end;
    return row;
  });
  for (const item of items) {
    const iso = at(item);
    if (!iso) continue;
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) continue;
    const row = rows.find((r) => t >= (r._start as number) && t < (r._end as number));
    if (!row) continue;
    const key = classify(item);
    if (!key || !keys.includes(key)) continue;
    row[key] = (row[key] as number) + 1;
  }
  return rows;
}

function sumRow(r: Row, keys: string[]): number {
  return keys.reduce((n, k) => n + ((r[k] as number) || 0), 0);
}

function pick(ov: Ov | undefined, ...keys: string[]): unknown {
  if (!ov) return undefined;
  for (const k of keys) {
    if (ov[k] !== undefined && ov[k] !== null) return ov[k];
  }
  return undefined;
}

function asText(v: unknown, fallback = "—"): string {
  if (v === undefined || v === null) return fallback;
  if (typeof v === "number" || typeof v === "string") return String(v);
  return fallback;
}

function relTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function duration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = s / 60;
  if (m < 60) return `${m.toFixed(1)}m`;
  return `${(m / 60).toFixed(1)}h`;
}

function pct(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return `${n.toFixed(digits)}%`;
}

/** Reads a number out of the opaque /services/:id/summary payload. */
function pickNum(obj: Record<string, unknown> | undefined, keys: string[]): number | null {
  if (!obj) return null;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

/** Worst first — an operator opens this page to look at what is broken. */
function statusRank(status: string | undefined): number {
  const v = (status ?? "").toLowerCase();
  if (["crit", "down", "error", "unhealthy", "fail"].some((k) => v.includes(k))) return 0;
  if (["degrad", "warn"].some((k) => v.includes(k))) return 1;
  if (v.includes("healthy") || v === "ok" || v === "up") return 3;
  return 2;
}

function statusTone(status: string | undefined): Tone {
  const rank = statusRank(status);
  return rank === 0 ? "bad" : rank === 1 ? "warn" : rank === 3 ? "good" : "default";
}

function clock(iso: string): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return iso;
  return t.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function ms(n: number | null): string {
  if (n === null) return "—";
  return n >= 1000 ? `${(n / 1000).toFixed(2)}s` : `${Math.round(n)}ms`;
}

function toErrorSeries(v: unknown): { time: string; errors: number }[] {
  if (!Array.isArray(v)) return [];
  return v.map((p, i) => {
    const o = (p ?? {}) as Record<string, unknown>;
    const ts = o.time ?? o.t ?? o.ts ?? o.bucket;
    const val = o.errors ?? o.value ?? o.count ?? o.v ?? 0;
    return {
      time: typeof ts === "string" ? ts : String(i),
      errors: typeof val === "number" ? val : Number(val) || 0,
    };
  });
}

// ── presentation pieces ─────────────────────────────────────────────────────

type Tone = "default" | "good" | "warn" | "bad";

const TONE_TEXT: Record<Tone, string> = {
  default: "",
  good: "text-emerald-500",
  warn: "text-amber-500",
  bad: "text-destructive",
};

const TONE_STROKE: Record<Tone, string> = {
  default: C.info,
  good: C.ok,
  warn: C.warn,
  bad: C.fail,
};

/** A headline number, its context line, and (optionally) its own shape over time. */
function Kpi({
  label,
  icon: Icon,
  value,
  hint,
  tone = "default",
  spark,
  sparkKey = "value",
}: {
  label: string;
  icon: LucideIcon;
  value: string;
  hint: string;
  tone?: Tone;
  spark?: Row[];
  sparkKey?: string;
}) {
  const id = `spark-${label.replace(/\W+/g, "-").toLowerCase()}`;
  const stroke = TONE_STROKE[tone];
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </CardTitle>
        <Icon className={`h-4 w-4 ${tone === "default" ? "text-muted-foreground" : TONE_TEXT[tone]}`} />
      </CardHeader>
      <CardContent className="pb-3">
        <div className={`text-2xl font-bold tabular-nums ${TONE_TEXT[tone]}`}>{value}</div>
        <p className="mt-1 truncate text-xs text-muted-foreground">{hint}</p>
        {spark && spark.length > 0 ? (
          <div className="-mx-2 mt-3 h-10">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={spark} margin={{ top: 2, right: 4, bottom: 0, left: 4 }}>
                <defs>
                  <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={stroke} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={stroke} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <Tooltip {...TOOLTIP} cursor={{ stroke: "var(--border)" }} />
                <Area
                  type="monotone"
                  dataKey={sparkKey}
                  stroke={stroke}
                  strokeWidth={2}
                  fill={`url(#${id})`}
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** One SLO number against the target the service declared. */
function SloTile({
  label,
  value,
  target,
  tone = "default",
}: {
  label: string;
  value: string;
  target: string;
  tone?: Tone;
}) {
  return (
    <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 text-xl font-bold tabular-nums ${TONE_TEXT[tone]}`}>{value}</p>
      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{target}</p>
    </div>
  );
}

function LegendDot({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      {children}
    </span>
  );
}

// ── page ────────────────────────────────────────────────────────────────────

/**
 * The built-in workspace overview — what every account sees until somebody
 * picks a dashboard to open instead. It is a separate component so that
 * choosing one does not leave a dozen of its queries running behind a page
 * nobody is looking at.
 */
function DefaultOverview() {
  // The service monitor is the one interactive thing on the page: which service
  // it reads and over what window. Everything else is a fixed workspace rollup.
  const [focusId, setFocusId] = useState<string | null>(null);
  const [range, setRange] = useState<ObserveRange>("6h");

  // Overview endpoint sets Cache-Control: max-age=15 — poll to match.
  const overview = useOverview();
  const activeAlerts = useAlerts({ status: "active", limit: PAGE });
  const allAlerts = useAlerts({ limit: PAGE });
  const rulesQuery = useAlertRules({ limit: PAGE });
  const services = useServices({ limit: PAGE });
  const nodes = useInfraNodes({ limit: PAGE });
  const deployments = useDeployments({ limit: PAGE });
  const appInstalls = useAppInstalls({ limit: PAGE });
  const runs = useAllWorkflowRuns({ limit: PAGE });
  const wfMetrics = useWorkflowsMetrics();
  const supportOverview = useSupportOverview();
  const supportCases = useSupportCases({ open: true, limit: PAGE });
  const summary = useInfrastructureSummary();

  const ov = overview.data as Ov | undefined;

  // ── alerts ────────────────────────────────────────────────────────────────
  const alerts = activeAlerts.data?.items ?? NONE;
  const criticalCount = alerts.filter((a) => a.severity === "critical").length;
  const recentAlerts = alerts.slice(0, 5);

  const ruleMap = useMemo(() => {
    const m = new Map<string, AlertRule>();
    for (const r of rulesQuery.data?.items ?? []) m.set(r.id, r);
    return m;
  }, [rulesQuery.data]);

  const alertHistory = allAlerts.data?.items ?? NONE;
  const alertSeries = useMemo(
    () =>
      bucketByDay(
        alertHistory,
        7,
        (a) => a.triggeredAt,
        (a) => a.severity,
        ["critical", "warning", "info"],
      ),
    [alertHistory],
  );
  const alertSpark = useMemo(
    () => alertSeries.map((r) => ({ ...r, value: sumRow(r, ["critical", "warning", "info"]) })),
    [alertSeries],
  );

  /** Mean time to resolve, over whatever resolved alerts this page holds. */
  const mttrMs = useMemo(() => {
    const spans = alertHistory
      .filter((a) => a.resolvedAt)
      .map((a) => new Date(a.resolvedAt as string).getTime() - new Date(a.triggeredAt).getTime())
      .filter((n) => Number.isFinite(n) && n >= 0);
    if (spans.length === 0) return null;
    return spans.reduce((s, n) => s + n, 0) / spans.length;
  }, [alertHistory]);

  // ── services ──────────────────────────────────────────────────────────────
  const serviceItems = services.data?.items ?? NONE;
  const servicesHealthy = serviceItems.filter((s) => s.status === "healthy").length;
  const servicesDown = serviceItems.filter(
    (s) => s.status === "down" || s.status === "unhealthy" || s.status === "critical",
  ).length;
  const servicesDegraded = serviceItems.length - servicesHealthy - servicesDown;
  const serviceDonut = [
    { name: "Healthy", value: servicesHealthy, color: C.ok },
    { name: "Degraded", value: Math.max(servicesDegraded, 0), color: C.warn },
    { name: "Down", value: servicesDown, color: C.fail },
  ].filter((s) => s.value > 0);
  const availability = serviceItems.length > 0 ? (servicesHealthy / serviceItems.length) * 100 : null;

  /** Worst status first, so the default focus is whatever needs looking at. */
  const rankedServices = useMemo(
    () =>
      [...serviceItems].sort(
        (a, b) => statusRank(a.status) - statusRank(b.status) || a.name.localeCompare(b.name),
      ),
    [serviceItems],
  );
  const focusService: MonitoredService | null = useMemo(
    () => rankedServices.find((s) => s.id === focusId) ?? rankedServices[0] ?? null,
    [rankedServices, focusId],
  );

  // No `keys` — read whatever this service actually maps, then draw the reserved
  // three by name and fall back to its own first key when it maps none of them.
  const focusMetrics = useServiceMetricsBatch(focusService?.id ?? "", undefined, { range });
  const focusSummary = useServiceSummary(focusService?.id, { range });
  const seriesMap = focusMetrics.data?.series;

  const latencyRows = useMemo(
    () =>
      (seriesMap?.latency ?? (NONE as MetricSeriesPoint[])).map((p) => ({
        time: clock(p.time),
        p50: p.p50 ?? p.value,
        p95: p.p95 ?? null,
        p99: p.p99 ?? null,
      })),
    [seriesMap],
  );

  const trafficRows = useMemo(() => {
    const req = seriesMap?.requests ?? (NONE as MetricSeriesPoint[]);
    const err = seriesMap?.errors ?? (NONE as MetricSeriesPoint[]);
    const byTime = new Map<string, { iso: string; time: string; requests: number | null; errors: number | null }>();
    for (const p of req) byTime.set(p.time, { iso: p.time, time: clock(p.time), requests: p.value, errors: null });
    for (const p of err) {
      const row = byTime.get(p.time);
      if (row) row.errors = p.value;
      else byTime.set(p.time, { iso: p.time, time: clock(p.time), requests: null, errors: p.value });
    }
    return [...byTime.values()].sort((a, b) => a.iso.localeCompare(b.iso));
  }, [seriesMap]);

  const fallbackKey = useMemo(
    () => Object.keys(seriesMap ?? {}).find((k) => !RESERVED_METRIC_KEYS.includes(k)) ?? null,
    [seriesMap],
  );
  const fallbackRows = useMemo(
    () =>
      fallbackKey
        ? (seriesMap?.[fallbackKey] ?? (NONE as MetricSeriesPoint[])).map((p) => ({
            time: clock(p.time),
            value: p.value,
          }))
        : (NONE as { time: string; value: number | null }[]),
    [seriesMap, fallbackKey],
  );

  const sloSummary = focusSummary.data as Ov | undefined;
  const focusUptime = pickNum(sloSummary, ["uptime", "uptimePct", "uptime30d"]);
  const focusErrRate = pickNum(sloSummary, ["errorRate", "errorRatePct"]);
  const focusP95 = pickNum(sloSummary, ["p95Latency", "p95", "latencyP95"]);
  const focusRps = pickNum(sloSummary, ["requestRate", "rps"]);
  const slo = focusService?.slo;
  const focusEmpty =
    latencyRows.length === 0 && trafficRows.length === 0 && fallbackRows.length === 0;

  // ── fleet ─────────────────────────────────────────────────────────────────
  const nodeItems = nodes.data?.items ?? NONE;
  const nodesOnline = nodeItems.filter(
    (n) => n.status === "online" || n.status === "ready" || n.status === "healthy",
  ).length;
  const util = summary.data?.utilization;
  const utilData = [
    { name: "Memory", value: util?.memoryPct ?? 0, fill: C.info },
    { name: "CPU", value: util?.cpuPct ?? 0, fill: C.warn },
  ];

  // ── delivery ──────────────────────────────────────────────────────────────
  const deployItems = deployments.data?.items ?? NONE;
  const deploySeries = useMemo(
    () =>
      bucketByDay(
        deployItems,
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
    [deployItems],
  );
  const deploySpark = useMemo(
    () => deploySeries.map((r) => ({ ...r, value: sumRow(r, DEPLOY_KEYS) })),
    [deploySeries],
  );
  const deploys7d = deploySeries.reduce((n, r) => n + sumRow(r, DEPLOY_KEYS), 0);
  const failed7d = deploySeries.reduce((n, r) => n + ((r.failed as number) || 0), 0);
  const changeFailureRate = deploys7d > 0 ? (failed7d / deploys7d) * 100 : null;
  const lastDeploy = deployItems[0];

  // ── workflow runs ─────────────────────────────────────────────────────────
  const runItems = runs.data?.items ?? NONE;
  const runSeries = useMemo(
    () =>
      bucketByDay(
        runItems,
        7,
        (r) => r.createdAt,
        (r) => (r.status === "success" ? "success" : r.status === "error" ? "error" : "other"),
        RUN_KEYS,
      ),
    [runItems],
  );

  /** Median-ish duration per day, drawn over the run counts as a second read. */
  const runDurationSeries = useMemo(() => {
    const buckets = dayBuckets(7);
    return runSeries.map((row, i) => {
      const b = buckets[i];
      const ds = runItems
        .filter((r) => {
          const t = new Date(r.createdAt).getTime();
          return !Number.isNaN(t) && t >= b.start && t < b.end && typeof r.durationMs === "number";
        })
        .map((r) => r.durationMs as number)
        .sort((a, z) => a - z);
      const p50 = ds.length > 0 ? ds[Math.floor(ds.length / 2)] : 0;
      return { ...row, p50Min: Number((p50 / 60000).toFixed(2)) };
    });
  }, [runSeries, runItems]);

  const runsSuccess = runItems.filter((r) => r.status === "success").length;
  const runsFinished = runItems.filter((r) => r.status === "success" || r.status === "error").length;
  const runSuccessRate =
    wfMetrics.data?.successRate ?? (runsFinished > 0 ? (runsSuccess / runsFinished) * 100 : null);
  const runningNow = runItems.filter((r) => r.status === "running" || r.status === "queued").length;

  // ── error rate ────────────────────────────────────────────────────────────
  const errorSeries = toErrorSeries(pick(ov, "errorSeries", "errorRate24h", "errors"));
  const clusterHealth = asText(pick(ov, "clusterHealth", "health", "status"), "—");

  // ── activity feed ─────────────────────────────────────────────────────────
  const activity = useMemo(() => {
    const events: { id: string; at: string; kind: string; text: string; tone: Tone }[] = [];
    for (const d of deployItems.slice(0, 12)) {
      const bad = d.status === "failed" || d.status === "unhealthy" || d.status === "rolled_back";
      events.push({
        id: `dep-${d.id}`,
        at: d.createdAt,
        kind: "deploy",
        text: `${d.environment} · ${d.version || d.commitSha.slice(0, 7)} · ${d.status}`,
        tone: bad ? "bad" : d.status === "healthy" ? "good" : "default",
      });
    }
    for (const r of runItems.slice(0, 12)) {
      events.push({
        id: `run-${r.id}`,
        at: r.createdAt,
        kind: "run",
        text: `${r.workflowName ?? r.workflowId} · ${r.status}${
          r.durationMs ? ` · ${duration(r.durationMs)}` : ""
        }`,
        tone: r.status === "error" ? "bad" : r.status === "success" ? "good" : "default",
      });
    }
    for (const a of alertHistory.slice(0, 12)) {
      events.push({
        id: `alert-${a.id}`,
        at: a.triggeredAt,
        kind: "alert",
        text: `${ruleMap.get(a.ruleId)?.name ?? a.ruleId} · ${a.severity}`,
        tone: a.severity === "critical" ? "bad" : "warn",
      });
    }
    return events
      .filter((e) => !Number.isNaN(new Date(e.at).getTime()))
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, 10);
  }, [deployItems, runItems, alertHistory, ruleMap]);

  const activityIcon: Record<string, LucideIcon> = {
    deploy: Rocket,
    run: WorkflowIcon,
    alert: AlertTriangle,
  };

  const appItems = appInstalls.data?.items ?? NONE;
  const appsInstalled = appItems.filter((a) => a.status === "installed").length;
  const appsFailed = appItems.filter((a) => a.status === "failed").length;
  const appsInstalling = appItems.filter((a) => a.status === "installing").length;
  const appRows = appItems.slice(0, 6).map((app) => ({
    id: app.id,
    label: app.schemaName || app.appId,
    meta: `${app.appId} / ${app.status}${app.error ? ` / ${app.error}` : ""}`,
    tone: app.status === "failed" ? "bad" : app.status === "installed" ? "good" : "default",
  })) satisfies { id: string; label: string; meta: string; tone?: Tone }[];

  const openCases = supportOverview.data?.open ?? supportCases.data?.items.length ?? 0;
  const unassignedCases = supportOverview.data?.unassigned ?? 0;
  const slaBreached = supportOverview.data?.slaBreached ?? 0;
  const slaAtRisk = supportOverview.data?.slaAtRisk ?? 0;
  const caseRows = (supportCases.data?.items ?? NONE).slice(0, 6).map((c) => ({
    id: c.id,
    label: `${c.key} / ${c.title}`,
    meta: `${c.priority} / ${c.status} / ${relTime(c.createdAt)}`,
    tone: c.sla.resolution === "breached" || c.priority === "P1" ? "bad" : c.sla.resolution === "at_risk" ? "warn" : "default",
  })) satisfies { id: string; label: string; meta: string; tone?: Tone }[];

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">Overview</h1>
          <p className="text-muted-foreground">
            Delivery, reliability and capacity across the workspace — last 7 days.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <LegendDot color={clusterHealth === "green" || clusterHealth === "healthy" ? C.ok : C.muted}>
            cluster {clusterHealth}
          </LegendDot>
          <LegendDot color={runningNow > 0 ? C.info : C.muted}>{runningNow} runs in flight</LegendDot>
        </div>
      </div>

      {/* KPI row — the six numbers an operator opens this page for. */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi
          label="Active alerts"
          icon={ShieldAlert}
          value={activeAlerts.isLoading ? "…" : activeAlerts.isError ? "—" : String(alerts.length)}
          hint={criticalCount > 0 ? `${criticalCount} critical` : "no critical alerts"}
          tone={criticalCount > 0 ? "bad" : alerts.length > 0 ? "warn" : "good"}
          spark={alertSpark}
        />
        <Kpi
          label="Availability"
          icon={Activity}
          value={availability === null ? "—" : pct(availability, 1)}
          hint={`${servicesHealthy}/${serviceItems.length} services healthy`}
          tone={availability === null ? "default" : availability >= 99 ? "good" : availability >= 90 ? "warn" : "bad"}
        />
        <Kpi
          label="Deploys / 7d"
          icon={Rocket}
          value={deployments.isLoading ? "…" : String(deploys7d)}
          hint={lastDeploy ? `last ${lastDeploy.status} · ${relTime(lastDeploy.createdAt)}` : "no deployments yet"}
          tone="default"
          spark={deploySpark}
        />
        <Kpi
          label="Change failure rate"
          icon={AlertTriangle}
          value={changeFailureRate === null ? "—" : pct(changeFailureRate, 1)}
          hint={`${failed7d} failed of ${deploys7d}`}
          tone={
            changeFailureRate === null ? "default" : changeFailureRate > 15 ? "bad" : changeFailureRate > 5 ? "warn" : "good"
          }
        />
        <Kpi
          label="Workflow success"
          icon={WorkflowIcon}
          value={runSuccessRate === null ? "—" : pct(runSuccessRate, 1)}
          hint={`${wfMetrics.data?.runs24h ?? runItems.length} runs · p̄ ${duration(wfMetrics.data?.avgDurationMs)}`}
          tone={runSuccessRate === null ? "default" : runSuccessRate >= 95 ? "good" : runSuccessRate >= 80 ? "warn" : "bad"}
        />
        <Kpi
          label="MTTR"
          icon={Timer}
          value={duration(mttrMs)}
          hint="mean time to resolve an alert"
          tone={mttrMs === null ? "default" : mttrMs > 3 * 3600_000 ? "warn" : "good"}
        />
      </div>

      {/* Monitored services — the headline of this page. One service in focus,
          picked from the dropdown in the card header; the rail is the fleet. */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-3">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2 text-base">
                <Radio className={`h-4 w-4 ${TONE_TEXT[statusTone(focusService?.status)] || "text-muted-foreground"}`} />
                {focusService ? focusService.name : "Service monitor"}
              </CardTitle>
              <CardDescription>
                {focusService
                  ? `${focusService.env} · ${focusService.status} · scraped ${relTime(focusService.lastScrapeAt)}`
                  : "No monitored service yet."}
              </CardDescription>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Select
                value={focusService?.id ?? null}
                onValueChange={(v) => setFocusId(v ?? null)}
                disabled={serviceItems.length === 0}
              >
                <SelectTrigger size="sm" className="w-[190px] text-xs">
                  <SelectValue placeholder="Pick a service" />
                </SelectTrigger>
                <SelectContent>
                  {rankedServices.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={range} onValueChange={(v) => setRange((v as ObserveRange) ?? "6h")}>
                <SelectTrigger size="sm" className="w-[80px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {OBSERVE_RANGES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <QueryState
              isLoading={services.isLoading}
              isError={services.isError}
              error={services.error}
              isEmpty={serviceItems.length === 0}
              emptyIcon={Activity}
              emptyTitle="No monitored services"
              emptyText="Promote a detected service on /observe to start tracking its SLO."
              onRetry={() => services.refetch()}
            >
              <>
                {/* SLO reads, each against the target the service declared. */}
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <SloTile
                    label="Uptime"
                    value={focusUptime === null ? "—" : pct(focusUptime, 2)}
                    target={slo ? `target ${pct(slo.uptimePct, 2)}` : "no target set"}
                    tone={
                      focusUptime === null || !slo
                        ? "default"
                        : focusUptime >= slo.uptimePct
                          ? "good"
                          : focusUptime >= slo.uptimePct - 1
                            ? "warn"
                            : "bad"
                    }
                  />
                  <SloTile
                    label="Error rate"
                    value={focusErrRate === null ? "—" : pct(focusErrRate, 2)}
                    target={slo ? `budget ${pct(slo.errorRatePct, 2)}` : "no target set"}
                    tone={
                      focusErrRate === null || !slo
                        ? "default"
                        : focusErrRate <= slo.errorRatePct
                          ? "good"
                          : focusErrRate <= slo.errorRatePct * 2
                            ? "warn"
                            : "bad"
                    }
                  />
                  <SloTile
                    label="p95 latency"
                    value={ms(focusP95)}
                    target={slo ? `target ${ms(slo.p95LatencyMs)}` : "no target set"}
                    tone={
                      focusP95 === null || !slo
                        ? "default"
                        : focusP95 <= slo.p95LatencyMs
                          ? "good"
                          : focusP95 <= slo.p95LatencyMs * 1.5
                            ? "warn"
                            : "bad"
                    }
                  />
                  <SloTile
                    label="Throughput"
                    value={focusRps === null ? "—" : `${focusRps.toFixed(focusRps < 10 ? 2 : 0)}/s`}
                    target={`over the last ${range}`}
                  />
                </div>

                <QueryState
                  isLoading={focusMetrics.isLoading}
                  isError={focusMetrics.isError}
                  error={focusMetrics.error}
                  isEmpty={focusEmpty}
                  emptyIcon={Activity}
                  emptyTitle="No metrics in this window"
                  emptyText="The service maps no series for this range, or has not been scraped yet."
                  onRetry={() => focusMetrics.refetch()}
                >
                  <div className="grid gap-4 md:grid-cols-2">
                    {/* Latency — percentiles share one axis, so they belong on one chart. */}
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground">Latency (ms)</p>
                      <div className="h-[190px] w-full">
                        {latencyRows.length === 0 ? (
                          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                            no latency series mapped
                          </div>
                        ) : (
                          <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart data={latencyRows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                              <XAxis dataKey="time" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} minTickGap={28} />
                              <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={38} />
                              <Tooltip {...TOOLTIP} />
                              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "var(--muted-foreground)" }} />
                              {slo ? (
                                <ReferenceLine
                                  y={slo.p95LatencyMs}
                                  stroke={C.fail}
                                  strokeDasharray="4 4"
                                  label={{ value: "p95 target", fill: "var(--muted-foreground)", fontSize: 10, position: "insideTopRight" }}
                                />
                              ) : null}
                              <Line type="monotone" dataKey="p50" name="p50" stroke={C.info} strokeWidth={2} dot={false} connectNulls />
                              <Line type="monotone" dataKey="p95" name="p95" stroke={C.warn} strokeWidth={2} dot={false} connectNulls />
                              <Line type="monotone" dataKey="p99" name="p99" stroke="var(--chart-5)" strokeWidth={2} dot={false} connectNulls />
                            </ComposedChart>
                          </ResponsiveContainer>
                        )}
                      </div>
                    </div>

                    {/* Traffic — requests and errors are the same unit, so one axis is honest. */}
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground">
                        {trafficRows.length === 0 && fallbackKey ? fallbackKey : "Requests vs errors"}
                      </p>
                      <div className="h-[190px] w-full">
                        {trafficRows.length === 0 && fallbackRows.length === 0 ? (
                          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                            no traffic series mapped
                          </div>
                        ) : trafficRows.length > 0 ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart data={trafficRows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                              <defs>
                                <linearGradient id="reqGrad" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor={C.info} stopOpacity={0.3} />
                                  <stop offset="100%" stopColor={C.info} stopOpacity={0} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                              <XAxis dataKey="time" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} minTickGap={28} />
                              <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={38} />
                              <Tooltip {...TOOLTIP} />
                              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "var(--muted-foreground)" }} />
                              <Area type="monotone" dataKey="requests" name="Requests" stroke={C.info} strokeWidth={2} fill="url(#reqGrad)" dot={false} connectNulls />
                              <Bar dataKey="errors" name="Errors" fill={C.fail} stroke="var(--card)" strokeWidth={2} radius={[3, 3, 0, 0]} />
                            </ComposedChart>
                          </ResponsiveContainer>
                        ) : (
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={fallbackRows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                              <XAxis dataKey="time" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} minTickGap={28} />
                              <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={38} />
                              <Tooltip {...TOOLTIP} />
                              <Area type="monotone" dataKey="value" name={fallbackKey ?? "value"} stroke={C.info} strokeWidth={2} fillOpacity={0.15} fill={C.info} dot={false} connectNulls />
                            </AreaChart>
                          </ResponsiveContainer>
                        )}
                      </div>
                    </div>
                  </div>
                </QueryState>

                {focusService ? (
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="truncate">
                      {focusMetrics.data?.step ? `${focusMetrics.data.step}s buckets` : ""}
                      {focusService.lastScrapeError ? ` · ${focusService.lastScrapeError}` : ""}
                    </span>
                    <Link href={`/observe/${focusService.id}`} className="shrink-0 text-primary hover:underline">
                      Open service →
                    </Link>
                  </div>
                ) : null}
              </>
            </QueryState>
          </CardContent>
        </Card>

        {/* The fleet beside the focus: mix by status, then every service, worst first. */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Service health</CardTitle>
            <CardDescription>
              {serviceItems.length > 0
                ? `${servicesHealthy}/${serviceItems.length} healthy · pick one to inspect`
                : "Monitored services by reported status."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <QueryState
              isLoading={services.isLoading}
              isError={services.isError}
              error={services.error}
              isEmpty={serviceItems.length === 0}
              emptyIcon={Activity}
              emptyTitle="No monitored services"
              emptyText="Promote a detected service to start tracking it."
              onRetry={() => services.refetch()}
            >
              <>
                <div className="h-[130px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Tooltip {...TOOLTIP} />
                      <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "var(--muted-foreground)" }} />
                      <Pie
                        data={serviceDonut}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={34}
                        outerRadius={52}
                        paddingAngle={2}
                        stroke="var(--card)"
                        strokeWidth={2}
                      >
                        {serviceDonut.map((s) => (
                          <Cell key={s.name} fill={s.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="max-h-[240px] space-y-1 overflow-y-auto pr-1">
                  {rankedServices.map((s) => {
                    const tone = statusTone(s.status);
                    const active = s.id === focusService?.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setFocusId(s.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/60 ${
                          active ? "bg-muted/70 ring-1 ring-primary/40" : ""
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                tone === "bad" ? C.fail : tone === "warn" ? C.warn : tone === "good" ? C.ok : C.muted,
                            }}
                          />
                          <span className="truncate text-sm">{s.name}</span>
                        </span>
                        <span className="shrink-0 text-[11px] uppercase tracking-wide text-muted-foreground">
                          {s.env}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            </QueryState>
          </CardContent>
        </Card>
      </div>

      {/* Fleet Agents — the host counterpart of the service row: one node in focus,
          the fleet beside it. */}
      <FleetAgentMonitor />

      {/* Reliability — error rate over the window, alert volume by severity. */}
      <div className="grid gap-4 lg:grid-cols-7">
        <Card className="lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Error rate (24h)</CardTitle>
            <CardDescription>System errors reported by the observability rollup.</CardDescription>
          </CardHeader>
          <CardContent className="pl-2">
            <div className="h-[260px] w-full">
              <QueryState
                isLoading={overview.isLoading}
                isError={overview.isError}
                error={overview.error}
                isEmpty={errorSeries.length === 0}
                emptyIcon={Activity}
                emptyTitle="No error data"
                emptyText="No error-rate series available for this window."
                onRetry={() => overview.refetch()}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={errorSeries} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="errGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={C.fail} stopOpacity={0.32} />
                        <stop offset="100%" stopColor={C.fail} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="time" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={36} />
                    <Tooltip {...TOOLTIP} />
                    <Area
                      type="monotone"
                      dataKey="errors"
                      name="Errors"
                      stroke={C.fail}
                      strokeWidth={2}
                      fill="url(#errGrad)"
                      dot={false}
                      activeDot={{ r: 4 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </QueryState>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Alert volume by severity</CardTitle>
            <CardDescription>Alerts triggered per day over the last 7 days.</CardDescription>
          </CardHeader>
          <CardContent className="pl-2">
            <div className="h-[260px] w-full">
              <QueryState
                isLoading={allAlerts.isLoading}
                isError={allAlerts.isError}
                error={allAlerts.error}
                isEmpty={alertHistory.length === 0}
                emptyIcon={CheckCircle2}
                emptyTitle="No alerts triggered"
                emptyText="Nothing has fired in this window."
                onRetry={() => allAlerts.refetch()}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={alertSeries} margin={{ top: 8, right: 16, bottom: 0, left: 0 }} barSize={18}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={28} allowDecimals={false} />
                    <Tooltip {...TOOLTIP} cursor={{ fill: "var(--muted)", opacity: 0.3 }} />
                    <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "var(--muted-foreground)" }} />
                    <Bar dataKey="critical" name="Critical" stackId="a" fill={C.fail} stroke="var(--card)" strokeWidth={2} />
                    <Bar dataKey="warning" name="Warning" stackId="a" fill={C.warn} stroke="var(--card)" strokeWidth={2} />
                    <Bar dataKey="info" name="Info" stackId="a" fill={C.info} stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </QueryState>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Delivery — deploy outcomes and workflow throughput vs duration. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Deployment outcomes</CardTitle>
            <CardDescription>Deploys per day, split by how they ended.</CardDescription>
          </CardHeader>
          <CardContent className="pl-2">
            <div className="h-[240px] w-full">
              <QueryState
                isLoading={deployments.isLoading}
                isError={deployments.isError}
                error={deployments.error}
                isEmpty={deployItems.length === 0}
                emptyIcon={Rocket}
                emptyTitle="No deployments"
                emptyText="Nothing has shipped in this window."
                onRetry={() => deployments.refetch()}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={deploySeries} margin={{ top: 8, right: 16, bottom: 0, left: 0 }} barSize={20}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={28} allowDecimals={false} />
                    <Tooltip {...TOOLTIP} cursor={{ fill: "var(--muted)", opacity: 0.3 }} />
                    <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "var(--muted-foreground)" }} />
                    <Bar dataKey="healthy" name="Healthy" stackId="d" fill={C.ok} stroke="var(--card)" strokeWidth={2} />
                    <Bar dataKey="in_progress" name="In progress" stackId="d" fill={C.info} stroke="var(--card)" strokeWidth={2} />
                    <Bar dataKey="failed" name="Failed / rolled back" stackId="d" fill={C.fail} stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </QueryState>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Workflow runs</CardTitle>
            <CardDescription>Runs per day, with the median run duration in minutes.</CardDescription>
          </CardHeader>
          <CardContent className="pl-2">
            <div className="h-[240px] w-full">
              <QueryState
                isLoading={runs.isLoading}
                isError={runs.isError}
                error={runs.error}
                isEmpty={runItems.length === 0}
                emptyIcon={WorkflowIcon}
                emptyTitle="No workflow runs"
                emptyText="No run has been recorded in this window."
                onRetry={() => runs.refetch()}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={runDurationSeries} margin={{ top: 8, right: 16, bottom: 0, left: 0 }} barSize={20}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={28} allowDecimals={false} />
                    <Tooltip {...TOOLTIP} cursor={{ fill: "var(--muted)", opacity: 0.3 }} />
                    <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "var(--muted-foreground)" }} />
                    <Bar dataKey="success" name="Success" stackId="r" fill={C.ok} stroke="var(--card)" strokeWidth={2} />
                    <Bar dataKey="other" name="Queued / skipped" stackId="r" fill={C.muted} stroke="var(--card)" strokeWidth={2} />
                    <Bar dataKey="error" name="Error" stackId="r" fill={C.fail} stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} />
                    <Line type="monotone" dataKey="p50Min" name="p50 duration (min)" stroke={C.warn} strokeWidth={2} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </QueryState>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Capacity + state: fleet utilization beside what is firing right now. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Fleet utilization</CardTitle>
            <CardDescription>CPU and memory across enrolled nodes.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[220px] w-full">
              <QueryState
                isLoading={summary.isLoading}
                isError={summary.isError}
                error={summary.error}
                isEmpty={util?.cpuPct === null && util?.memoryPct === null}
                emptyIcon={Cpu}
                emptyTitle="No utilization data"
                emptyText="Nodes are not reporting CPU or memory yet."
                onRetry={() => summary.refetch()}
              >
                <div className="flex h-full items-center">
                  <div className="h-full w-1/2">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadialBarChart
                        data={utilData}
                        innerRadius="45%"
                        outerRadius="95%"
                        startAngle={90}
                        endAngle={-270}
                      >
                        <Tooltip {...TOOLTIP} />
                        <RadialBar dataKey="value" background cornerRadius={4} />
                      </RadialBarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="w-1/2 space-y-3 pl-2">
                    <div>
                      <p className="text-xs text-muted-foreground">CPU</p>
                      <p className="text-2xl font-bold tabular-nums">{pct(util?.cpuPct, 1)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Memory</p>
                      <p className="text-2xl font-bold tabular-nums">{pct(util?.memoryPct, 1)}</p>
                    </div>
                    <div className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
                      <Server className="h-3.5 w-3.5" />
                      {nodesOnline}/{nodeItems.length} nodes online
                      {summary.data ? ` · ${summary.data.clusters.pods} pods` : ""}
                    </div>
                  </div>
                </div>
              </QueryState>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Firing now</CardTitle>
            <CardDescription>Active alerts, newest first.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[220px] overflow-y-auto pr-1">
              <QueryState
                isLoading={activeAlerts.isLoading}
                isError={activeAlerts.isError}
                error={activeAlerts.error}
                isEmpty={recentAlerts.length === 0}
                emptyIcon={CheckCircle2}
                emptyTitle="No active alerts"
                emptyText="Everything looks healthy right now."
                onRetry={() => activeAlerts.refetch()}
              >
                <div className="space-y-3">
                  {recentAlerts.map((alert) => {
                    const rule = ruleMap.get(alert.ruleId);
                    const critical = alert.severity === "critical";
                    return (
                      <div
                        key={alert.id}
                        className="flex items-center justify-between gap-3 border-b border-border/60 pb-3 last:border-0 last:pb-0"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className={`rounded-full p-2 ${
                              critical ? "bg-destructive/10 text-destructive" : "bg-amber-500/10 text-amber-500"
                            }`}
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium leading-none">
                              {rule?.name ?? alert.ruleId}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {relTime(alert.triggeredAt)} · {alert.value} / {alert.threshold}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            critical ? "bg-destructive/20 text-destructive" : "bg-amber-500/20 text-amber-500"
                          }`}
                        >
                          {alert.severity}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </QueryState>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* One merged stream — deploys, runs and alerts in the order they happened. */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Recent activity</CardTitle>
          <CardDescription>Deployments, workflow runs and alerts, newest first.</CardDescription>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={deployments.isLoading && runs.isLoading && allAlerts.isLoading}
            isEmpty={activity.length === 0}
            emptyIcon={Clock}
            emptyTitle="Nothing has happened yet"
            emptyText="Deployments, runs and alerts will appear here as they occur."
          >
            <div className="divide-y divide-border/60">
              {activity.map((e) => {
                const Icon = activityIcon[e.kind] ?? Gauge;
                return (
                  <div key={e.id} className="flex items-center justify-between gap-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <Icon className={`h-4 w-4 shrink-0 ${TONE_TEXT[e.tone] || "text-muted-foreground"}`} />
                      <span className="w-16 shrink-0 text-xs uppercase tracking-wide text-muted-foreground">
                        {e.kind}
                      </span>
                      <span className="truncate text-sm">{e.text}</span>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{relTime(e.at)}</span>
                  </div>
                );
              })}
            </div>
          </QueryState>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * What opens at "/".
 *
 * Either the built-in overview, or a dashboard this reader chose — the choice
 * is made on /dashboards and stored as a user preference, so it follows the
 * person and not the workspace, and two people sharing one workspace can open
 * different first pages.
 *
 * The default is the overview, and it stays the default for every account that
 * never picks anything. A chosen dashboard that has since been deleted, or that
 * a grant stopped this reader from opening, falls back to the overview rather
 * than showing an error where an overview belongs; the stale preference is left
 * alone, because silently clearing somebody's setting is a worse answer than
 * ignoring it until they change it themselves.
 */
export default function OverviewPage() {
  const me = useMe();
  const [unavailableId, setUnavailableId] = useState<string | null>(null);

  const chosenId = me.data?.user.preferences?.firstPageDashboard?.dashboardId ?? null;
  const markUnavailable = useCallback(() => setUnavailableId(chosenId), [chosenId]);

  // The session has not resolved yet — rendering the overview first and swapping
  // it for a dashboard a moment later would flash the page nobody chose.
  if (me.isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (chosenId && chosenId !== unavailableId) {
    return (
      <div className="space-y-4 p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-3xl font-bold tracking-tight">Home</h1>
            <p className="text-muted-foreground">
              Your first page. Change it under Dashboards → Set as first page.
            </p>
          </div>
          <Link href={`/dashboards?id=${chosenId}`}>
            <Button variant="outline" size="sm">
              <LayoutDashboard className="mr-2 h-4 w-4" />
              Open in Dashboards
            </Button>
          </Link>
        </div>
        <DashboardView id={chosenId} onUnavailable={markUnavailable} />
      </div>
    );
  }

  return <DefaultOverview />;
}
