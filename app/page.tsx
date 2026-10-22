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
  Gauge,
  LayoutDashboard,
  Loader2,
  Radio,
  Rocket,
  ShieldAlert,
  Timer,
  Workflow as WorkflowIcon,
  type LucideIcon,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  ComposedChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/api/QueryState";
import {
  EdgeFade,
  Eyebrow,
  FilterChips,
  FocusRow,
  Frame,
  KpiTile,
  statusWashClass,
  LiveIndicator,
  Meta,
  Panel,
  Pill,
  StatusDot,
  StatusGrid,
  StatusLegend,
  StatusPill,
  Widget,
  type Status,
} from "@/components/ops";
import {
  barFill,
  chartAxis,
  chartBar,
  chartGrid,
  chartLabel,
  chartLegend,
  chartLine,
  chartSeam,
  chartTooltip,
} from "@/lib/chart-theme";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import { DashboardView } from "@/components/dashboards/DashboardView";
import { FleetAgentMonitor } from "@/components/infra/FleetAgentMonitor";
import {
  useOverview,
  useServiceMetricsBatch,
  useServiceSummary,
  useServices,
} from "@/hooks/api/useObserve";
import { useAlerts, useAlertRules } from "@/hooks/api/useAlerts";
import { useDeployments } from "@/hooks/api/useDeployments";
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
  ok: "var(--ok)",
  fail: "var(--error)",
  warn: "var(--warn)",
  info: "var(--info)",
  deploy: "var(--deploy)",
  muted: "var(--fg-subtle)",
} as const;

const TOOLTIP = {
  contentStyle: chartTooltip.contentStyle,
  itemStyle: chartTooltip.itemStyle,
  labelStyle: chartTooltip.labelStyle,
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

function toneOf(status: string | undefined): Tone {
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

/** Page tone → frame status tone (STYLING_WEB.md §2.2). */
const TONE_STATUS: Record<Tone, Status> = {
  default: "neutral",
  good: "ok",
  warn: "warn",
  bad: "error",
};

const TONE_STROKE: Record<Tone, string> = {
  default: C.info,
  good: C.ok,
  warn: C.warn,
  bad: C.fail,
};

/**
 * A headline number: state dot + label, the value in fg (colour lives in the
 * dot, never the number), a mono context line, and an optional sparkline.
 */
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
    <div className={cn("surface-highlight flex flex-col rounded-lg border border-border bg-card p-3.5", statusWashClass(TONE_STATUS[tone]))}>
      <div className="flex items-center gap-2 text-[11px] text-fg-subtle">
        <StatusDot status={TONE_STATUS[tone]} />
        <span className="truncate">{label}</span>
        <Icon className="ml-auto size-3.5 shrink-0" />
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-foreground">{value}</p>
      <p className="mt-0.5 truncate tabular-nums text-[11px] text-fg-subtle">{hint}</p>
      {spark && spark.length > 0 ? (
        <div className="-mx-1 mt-auto h-8 pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={spark} margin={{ top: 2, right: 2, bottom: 0, left: 2 }}>
              <defs>
                <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={stroke} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={stroke} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Tooltip {...TOOLTIP} cursor={{ stroke: "var(--border-strong)" }} />
              <Area
                type="monotone"
                dataKey={sparkKey}
                stroke={stroke}
                fill={`url(#${id})`}
                isAnimationActive={false}
                {...chartLine}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : null}
    </div>
  );
}

/** One SLO number against the target the service declared — a nested elev-2 tile. */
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
    <KpiTile
      label={label}
      value={value}
      hint={target}
      status={TONE_STATUS[tone]}
      className="[&>p:first-of-type]:text-xl"
    />
  );
}

/** A chart section: raised card, title-left / meta-right header. */
function Section({
  title,
  meta,
  icon,
  className,
  children,
}: {
  title: string;
  meta?: React.ReactNode;
  icon?: LucideIcon;
  className?: string;
  children: React.ReactNode;
}) {
  const Icon = icon;
  return (
    <Widget
      title={title}
      meta={meta}
      icon={Icon ? <Icon /> : undefined}
      className={cn("bg-card backdrop-blur-none", className)}
    >
      {children}
    </Widget>
  );
}

/** The empty-plot line inside a chart panel. */
function NoSeries({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center tabular-nums text-[11px] text-fg-subtle">{children}</div>
  );
}

type ActivityFilter = "all" | "deploy" | "run" | "alert";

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
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);

  // Overview endpoint sets Cache-Control: max-age=15 — poll to match.
  const overview = useOverview();
  const activeAlerts = useAlerts({ status: "active", limit: PAGE });
  const allAlerts = useAlerts({ limit: PAGE });
  const rulesQuery = useAlertRules({ limit: PAGE });
  const services = useServices({ limit: PAGE });
  const deployments = useDeployments({ limit: PAGE });
  const appInstalls = useAppInstalls({ limit: PAGE });
  const runs = useAllWorkflowRuns({ limit: PAGE });
  const wfMetrics = useWorkflowsMetrics();
  const supportOverview = useSupportOverview();
  const supportCases = useSupportCases({ open: true, limit: PAGE });

  const ov = overview.data as Ov | undefined;

  // ── alerts ────────────────────────────────────────────────────────────────
  const alerts = activeAlerts.data?.items ?? NONE;
  const criticalCount = alerts.filter((a) => a.severity === "critical").length;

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

  const visibleActivity = activityFilter === "all" ? activity : activity.filter((e) => e.kind === activityFilter);
  const activityCounts = {
    deploy: activity.filter((e) => e.kind === "deploy").length,
    run: activity.filter((e) => e.kind === "run").length,
    alert: activity.filter((e) => e.kind === "alert").length,
  };

  return (
    <div className="space-y-3 p-3 sm:p-4">
      {/* Page header — title, one muted line, live state on the right. */}
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>{workspace?.slug ?? "workspace"} · last 7 days</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Overview</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Delivery, reliability and capacity across the workspace.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Pill className="gap-2 tabular-nums text-[11px]">
            <StatusDot status={clusterHealth === "green" || clusterHealth === "healthy" ? "ok" : "neutral"} />
            cluster {clusterHealth}
          </Pill>
          <Pill className="gap-2 tabular-nums text-[11px]">
            <StatusDot status={runningNow > 0 ? "deploy" : "neutral"} pulse={runningNow > 0} />
            {runningNow} runs in flight
          </Pill>
        </div>
      </div>

      {/* KPI row — the six numbers an operator opens this page for. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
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
          hint="mean time to resolve"
          tone={mttrMs === null ? "default" : mttrMs > 3 * 3600_000 ? "warn" : "good"}
        />
      </div>

      {/* Monitored services — the headline of this page. One service in focus,
          framed as a window onto workspace / env / service; the rail is the fleet. */}
      <div className="grid gap-3 lg:grid-cols-3">
        <Frame
          className="lg:col-span-2"
          crumbs={[
            workspace?.slug ?? "workspace",
            focusService?.env ?? "services",
            focusService?.name ?? "service monitor",
          ]}
          right={
            <>
              <Select
                value={focusService?.id ?? null}
                onValueChange={(v) => setFocusId(v ?? null)}
                disabled={serviceItems.length === 0}
              >
                <SelectTrigger size="sm" className="h-6 w-[140px] font-sans text-xs sm:w-[170px]">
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
                <SelectTrigger size="sm" className="h-6 w-[72px] tabular-nums text-xs">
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
            </>
          }
        >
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
              {focusService ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <StatusPill status={TONE_STATUS[toneOf(focusService.status)]}>{focusService.status}</StatusPill>
                  <Meta
                    parts={[
                      `scraped ${relTime(focusService.lastScrapeAt)}`,
                      focusMetrics.data?.step ? `${focusMetrics.data.step}s buckets` : null,
                    ]}
                  />
                  {focusService.lastScrapeError ? (
                    <span className="truncate tabular-nums text-[11px] text-error">{focusService.lastScrapeError}</span>
                  ) : null}
                </div>
              ) : null}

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
                <div className="grid gap-3 md:grid-cols-2">
                  {/* Latency — percentiles share one axis, so they belong on one chart. */}
                  <Panel title="Latency" meta={`ms · ${range}`}>
                    <div className="h-[180px] w-full">
                      {latencyRows.length === 0 ? (
                        <NoSeries>no latency series mapped</NoSeries>
                      ) : (
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart data={latencyRows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                            <CartesianGrid {...chartGrid} />
                            <XAxis dataKey="time" {...chartAxis} minTickGap={28} />
                            <YAxis {...chartAxis} width={38} />
                            <Tooltip {...TOOLTIP} cursor={chartTooltip.cursor} />
                            <Legend {...chartLegend} />
                            {slo ? (
                              <ReferenceLine
                                y={slo.p95LatencyMs}
                                stroke={C.fail}
                                strokeDasharray="3 3"
                                label={{ value: "p95 target", ...chartLabel, position: "insideTopRight" }}
                              />
                            ) : null}
                            <Line type="monotone" dataKey="p50" name="p50" stroke="var(--primary)" connectNulls {...chartLine} />
                            <Line type="monotone" dataKey="p95" name="p95" stroke={C.warn} connectNulls {...chartLine} />
                            <Line type="monotone" dataKey="p99" name="p99" stroke={C.fail} connectNulls {...chartLine} />
                          </ComposedChart>
                        </ResponsiveContainer>
                      )}
                    </div>
                  </Panel>

                  {/* Traffic — requests and errors are the same unit, so one axis is honest. */}
                  <Panel
                    title={trafficRows.length === 0 && fallbackKey ? fallbackKey : "Requests vs errors"}
                    meta={`count · ${range}`}
                  >
                    <div className="h-[180px] w-full">
                      {trafficRows.length === 0 && fallbackRows.length === 0 ? (
                        <NoSeries>no traffic series mapped</NoSeries>
                      ) : trafficRows.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart data={trafficRows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                            <defs>
                              <linearGradient id="reqGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.28} />
                                <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid {...chartGrid} />
                            <XAxis dataKey="time" {...chartAxis} minTickGap={28} />
                            <YAxis {...chartAxis} width={38} />
                            <Tooltip {...TOOLTIP} cursor={chartTooltip.cursor} />
                            <Legend {...chartLegend} />
                            <Area type="monotone" dataKey="requests" name="Requests" stroke="var(--primary)" fill="url(#reqGrad)" connectNulls {...chartLine} />
                            <Bar dataKey="errors" name="Errors" fill={C.fail} {...chartBar} />
                          </ComposedChart>
                        </ResponsiveContainer>
                      ) : (
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={fallbackRows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                            <CartesianGrid {...chartGrid} />
                            <XAxis dataKey="time" {...chartAxis} minTickGap={28} />
                            <YAxis {...chartAxis} width={38} />
                            <Tooltip {...TOOLTIP} cursor={chartTooltip.cursor} />
                            <Area type="monotone" dataKey="value" name={fallbackKey ?? "value"} stroke="var(--primary)" fillOpacity={0.14} fill="var(--primary)" connectNulls {...chartLine} />
                          </AreaChart>
                        </ResponsiveContainer>
                      )}
                    </div>
                  </Panel>
                </div>
              </QueryState>

              {focusService ? (
                <div className="flex justify-end">
                  <Link
                    href={`/observe/${focusService.id}`}
                    className="inline-flex items-center gap-1 tabular-nums text-[11px] text-primary hover:underline"
                  >
                    open service →
                  </Link>
                </div>
              ) : null}
            </>
          </QueryState>
        </Frame>

        {/* The fleet beside the focus: mix by status, then every service, worst first. */}
        <Section
          title="Service health"
          icon={Radio}
          meta={serviceItems.length > 0 ? `${servicesHealthy}/${serviceItems.length} healthy` : undefined}
        >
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
              {/* One cell per service, worst first — click a cell to put it in focus. */}
              <StatusGrid
                cells={rankedServices.map((s) => ({
                  key: s.id,
                  status: TONE_STATUS[toneOf(s.status)],
                  label: `${s.name} · ${s.env} · ${s.status}`,
                }))}
                activeKey={focusService?.id}
                onSelect={setFocusId}
              />
              <StatusLegend
                className="mt-2.5"
                segments={[
                  { status: "ok", label: "healthy", value: servicesHealthy },
                  { status: "warn", label: "degraded", value: Math.max(servicesDegraded, 0) },
                  { status: "error", label: "down", value: servicesDown },
                ]}
              />

              <EdgeFade className="mt-3 -mx-1">
                <ul className="max-h-[300px] divide-y divide-border overflow-y-auto py-2">
                  {rankedServices.map((s) => {
                    const st = TONE_STATUS[toneOf(s.status)];
                    return (
                      <li key={s.id}>
                        <FocusRow
                          status={st}
                          name={s.name}
                          secondary={s.env}
                          chip={s.status}
                          active={s.id === focusService?.id}
                          onSelect={() => setFocusId(s.id)}
                        />
                      </li>
                    );
                  })}
                </ul>
              </EdgeFade>
            </>
          </QueryState>
        </Section>
      </div>

      {/* Fleet Agents — the host counterpart of the service row: one node in focus,
          the fleet beside it. */}
      <FleetAgentMonitor />

      {/* Reliability — error rate over the window, alert volume by severity. */}
      <div className="grid gap-3 lg:grid-cols-7">
        <Section title="Error rate" meta="errors · 24h" icon={Activity} className="lg:col-span-4">
          <div className="h-[240px] w-full">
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
                <AreaChart data={errorSeries} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="errGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={C.fail} stopOpacity={0.28} />
                      <stop offset="100%" stopColor={C.fail} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid {...chartGrid} />
                  <XAxis dataKey="time" {...chartAxis} minTickGap={24} />
                  <YAxis {...chartAxis} width={36} />
                  <Tooltip {...TOOLTIP} cursor={chartTooltip.cursor} />
                  <Area type="monotone" dataKey="errors" name="Errors" stroke={C.fail} fill="url(#errGrad)" {...chartLine} />
                </AreaChart>
              </ResponsiveContainer>
            </QueryState>
          </div>
        </Section>

        <Section title="Alert volume" meta="by severity · 7d" icon={ShieldAlert} className="lg:col-span-3">
          <div className="h-[240px] w-full">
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
                <BarChart data={alertSeries} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barSize={14}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis dataKey="label" {...chartAxis} />
                  <YAxis {...chartAxis} width={28} allowDecimals={false} />
                  <Tooltip {...TOOLTIP} cursor={chartTooltip.cursor} />
                  <Legend {...chartLegend} />
                  <Bar dataKey="critical" name="critical" stackId="a" fill={C.fail} {...chartSeam} />
                  <Bar dataKey="warning" name="warning" stackId="a" fill={C.warn} {...chartSeam} />
                  <Bar dataKey="info" name="info" stackId="a" fill={C.info} {...chartSeam} {...chartBar} />
                </BarChart>
              </ResponsiveContainer>
            </QueryState>
          </div>
        </Section>
      </div>

      {/* Delivery — deploy outcomes and workflow throughput vs duration. */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Section title="Deployment outcomes" meta="per day · 7d" icon={Rocket}>
          <div className="h-[220px] w-full">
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
                <BarChart data={deploySeries} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barSize={16}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis dataKey="label" {...chartAxis} />
                  <YAxis {...chartAxis} width={28} allowDecimals={false} />
                  <Tooltip {...TOOLTIP} cursor={chartTooltip.cursor} />
                  <Legend {...chartLegend} />
                  <Bar dataKey="healthy" name="healthy" stackId="d" fill={C.ok} {...chartSeam} />
                  <Bar dataKey="in_progress" name="deploying" stackId="d" fill={C.deploy} {...chartSeam} />
                  <Bar dataKey="failed" name="failed / rolled back" stackId="d" fill={C.fail} {...chartSeam} {...chartBar} />
                </BarChart>
              </ResponsiveContainer>
            </QueryState>
          </div>
        </Section>

        <Section title="Workflow runs" meta="per day · p50 min" icon={WorkflowIcon}>
          <div className="h-[220px] w-full">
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
                <ComposedChart data={runDurationSeries} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barSize={16}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis dataKey="label" {...chartAxis} />
                  <YAxis {...chartAxis} width={28} allowDecimals={false} />
                  <Tooltip {...TOOLTIP} cursor={chartTooltip.cursor} />
                  <Legend {...chartLegend} />
                  <Bar dataKey="success" name="success" stackId="r" fill={C.ok} {...chartSeam} />
                  <Bar dataKey="other" name="queued / skipped" stackId="r" fill={barFill(false)} {...chartSeam} />
                  <Bar dataKey="error" name="error" stackId="r" fill={C.fail} {...chartSeam} {...chartBar} />
                  <Line type="monotone" dataKey="p50Min" name="p50 (min)" stroke="var(--primary)" {...chartLine} />
                </ComposedChart>
              </ResponsiveContainer>
            </QueryState>
          </div>
        </Section>
      </div>

      {/* One merged stream — deploys, runs and alerts in the order they happened. */}
      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between gap-3 px-3 pt-3 text-[13px] sm:px-4">
          <span className="flex items-center gap-2 font-medium text-foreground">
            <Clock className="size-4 text-fg-subtle" /> Recent activity
          </span>
          <span className="tabular-nums text-[11px] text-fg-subtle">newest first</span>
        </div>
        <FilterChips<ActivityFilter>
          className="mt-2"
          value={activityFilter}
          onChange={setActivityFilter}
          options={[
            { value: "all", label: "All", count: activity.length },
            { value: "deploy", label: "Deploys", count: activityCounts.deploy },
            { value: "run", label: "Runs", count: activityCounts.run },
            { value: "alert", label: "Alerts", count: activityCounts.alert },
          ]}
          right={<LiveIndicator status={runningNow > 0 ? "deploy" : "ok"} />}
        />
        <div className="px-1.5 py-1.5 sm:px-2.5">
          <QueryState
            isLoading={deployments.isLoading && runs.isLoading && allAlerts.isLoading}
            isEmpty={visibleActivity.length === 0}
            emptyIcon={Clock}
            emptyTitle="Nothing has happened yet"
            emptyText="Deployments, runs and alerts will appear here as they occur."
          >
            <ul>
              {visibleActivity.map((e) => {
                const Icon = activityIcon[e.kind] ?? Gauge;
                const [head, ...rest] = e.text.split(" · ");
                return (
                  <li
                    key={e.id}
                    className="flex h-[52px] animate-feed-in items-center gap-3 border-b border-border px-2.5 text-[13px] last:border-b-0"
                  >
                    <StatusPill status={TONE_STATUS[e.tone]} className="w-[74px] shrink-0 justify-center">
                      {e.kind}
                    </StatusPill>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate text-foreground">
                        <Icon className="size-3.5 shrink-0 text-fg-subtle" />
                        <span className="truncate">{head}</span>
                      </p>
                      <Meta parts={rest} className="block truncate" />
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">{relTime(e.at)}</span>
                  </li>
                );
              })}
            </ul>
          </QueryState>
        </div>
      </div>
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
      <div className="space-y-3 p-3 sm:p-4">
        <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Home</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Your first page. Change it under Dashboards <span className="text-fg-subtle">→</span> Set as first page.
            </p>
          </div>
          <Link href={`/dashboards?id=${chosenId}`}>
            <Button variant="outline" size="sm">
              <LayoutDashboard className="size-3.5" />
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
