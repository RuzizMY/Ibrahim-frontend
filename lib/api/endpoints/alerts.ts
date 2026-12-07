// Alert rules + alert instances (acknowledge / resolve / silence / history).
import { get, post, del } from "../client";
import { patch } from "../client";
import type { ListQuery, Page, Severity } from "../types";
import type { TelemetryFilter } from "./telemetry";

export type AlertOperator = ">" | ">=" | "<" | "<=" | "==" | "!=";
export const ALERT_OPERATORS: AlertOperator[] = [">", ">=", "<", "<=", "==", "!="];

/** How a metric condition collapses its window into the compared scalar.
 * `count` is the number of samples, not a statistic over their values. */
export type MetricConditionAgg = "avg" | "sum" | "min" | "max" | "last" | "p95" | "count";
export const METRIC_CONDITION_AGGS: MetricConditionAgg[] = [
  "avg",
  "sum",
  "min",
  "max",
  "last",
  "p95",
  "count",
];

/** A metric the platform already scrapes — no data source, so `sourceId` is unset. */
export interface MetricAlertQuery {
  kind: "metric";
  serviceId: string;
  /** key in the service's scrape mapping */
  metric: string;
  agg?: MetricConditionAgg;
  /** lookback the agg runs over, e.g. "5m" */
  window?: string;
}

/**
 * PLAN_5 K3 — a Kubernetes check. Reads the platform's own cluster health and
 * resource cache, so like `metric` it carries no data source, and every check
 * answers with a count of offending objects: `> 0` reads as "any" for all of
 * them. The authoritative list is served by `/k8s/meta` → `alertChecks`.
 */
export interface K8sAlertQuery {
  kind: "k8s";
  check: string;
  /** omit for every cluster in the workspace */
  clusterId?: string;
  /** exact name or a single-`*` glob */
  namespace?: string;
  labelSelector?: string;
  /** `pod-restarts`: the cumulative restart count that counts as offending */
  minRestarts?: number;
  /** `cert-expiry`: certificates expiring inside this window */
  withinDays?: number;
  /** `version-below`: required — the floor the fleet must meet, e.g. "1.28" */
  minVersion?: string;
}

/**
 * PLAN_7 × alerts — a condition over the logs the platform collects itself.
 * The query half is `{ q, filters }`, the same shape `/logs` searches with, so
 * "alert on this search" ships the search rather than a translation of it. Like
 * `metric` it reads our own store, so it carries no `sourceId`.
 */
export const LOG_ALERT_AGGS = ["count", "distinct"] as const;
export type LogAlertAgg = (typeof LOG_ALERT_AGGS)[number];

export interface LogsAlertQuery {
  kind: "logs";
  q?: string;
  filters?: TelemetryFilter[];
  /** `count` = matching lines; `distinct` = approximate cardinality of `field` */
  agg?: LogAlertAgg;
  /** required by `distinct` — e.g. "host.name", "service.name" */
  field?: string;
  window?: string;
}

/**
 * Trace conditions. Everything but `trace-count` is measured over SPANS, which
 * is what the store holds; the names say so instead of implying a trace-level
 * join the evaluator cannot do.
 */
export const TRACE_ALERT_CHECKS = [
  "error-spans",
  "error-rate",
  "latency-p95",
  "latency-p99",
  "latency-avg",
  "span-count",
  "trace-count",
] as const;
export type TraceAlertCheck = (typeof TRACE_ALERT_CHECKS)[number];

export const TRACE_SPAN_KINDS = ["server", "client", "internal", "producer", "consumer"] as const;
export type TraceSpanKind = (typeof TRACE_SPAN_KINDS)[number];

export interface TracesAlertQuery {
  kind: "traces";
  check: TraceAlertCheck;
  q?: string;
  filters?: TelemetryFilter[];
  service?: string;
  operation?: string;
  /** a client span is us calling someone else — `server` means "we are failing" */
  spanKind?: TraceSpanKind;
  window?: string;
}

/**
 * PLAN_12 D6 §21 — a threshold over the analytics semantic layer.
 *
 * The rule IS a query model: the same object a chart sends, through the same
 * planner and the same read-only proxy. There is no `sourceId` because the
 * DATASET names the source.
 *
 * `compare` turns a level into a change — the signed percentage (or absolute)
 * difference against the same window one period earlier, which is §21's
 * "percentage change" without a second engine. There is deliberately no anomaly
 * kind: the honest version needs a baseline model, and a fabricated one fires
 * on noise until everyone mutes it.
 */
export interface AnalyticsAlertQuery {
  kind: "analytics";
  datasetId: string;
  /** a semantic field key */
  metric: string;
  agg?: "sum" | "count" | "count_distinct" | "avg" | "min" | "max" | "median";
  filters?: { field: string; operator: string; value?: unknown }[];
  /** required whenever `window` is set — the date field the window measures on */
  timeField?: string;
  window?: string;
  compare?: "none" | "percent" | "absolute";
}

/**
 * DATADOG_IMPLT_2 O4 — a rule over other rules. Runs no query: its value is how many
 * member rules are firing. The API pins the comparison to `>= ruleIds.length` for `and`
 * and `>= 1` for `or` — use `compositeComparison` rather than asking the user.
 */
export interface CompositeAlertQuery {
  kind: "composite";
  ruleIds: string[];
  op: "and" | "or";
}

export const compositeComparison = (q: Pick<CompositeAlertQuery, "ruleIds" | "op">) => ({
  operator: ">=" as AlertOperator,
  threshold: q.op === "and" ? q.ruleIds.length : 1,
});

/** O4 — the condition kinds that accept a warning threshold. */
export const WARNING_KINDS = ["metric", "logs", "traces", "analytics", "es", "sql"] as const;

/**
 * K6_TESTING L3 — a condition over performance test runs. `run-failure` counts
 * runs in `window` that failed, crossed a threshold or timed out (no `testId` =
 * every test). The other three read the LATEST run with a result and need the
 * test: `p95` in ms, `error-rate` in percent, `regression` as p95 against the
 * baseline in percent. A test with no such run is an evaluation error, never 0.
 */
export type LoadTestAlertCheck = "run-failure" | "p95" | "error-rate" | "regression";

export interface LoadTestAlertQuery {
  kind: "loadtest";
  check: LoadTestAlertCheck;
  testId?: string;
  window?: string;
}

/**
 * docs/CI.md — a condition over CI health, computed by the same functions `/ci`
 * draws with. `success-rate` in %, `failures` and `unhealthy-jobs` as counts,
 * `p95-queue` in seconds, `duration-regression` as % against the previous
 * window. A rate over a window with no runs is an evaluation error, never 0.
 */
export type CiAlertCheck = "success-rate" | "failures" | "unhealthy-jobs" | "p95-queue" | "duration-regression";
export type CiAlertHealth = "broken" | "flaky" | "degraded" | "possible_flake";

export interface CiAlertQuery {
  kind: "ci";
  check: CiAlertCheck;
  /** the pipeline (an application's project); absent = every pipeline */
  projectId?: string;
  /** one job inside `projectId` */
  jobId?: string;
  branch?: string;
  window?: string;
  /** `unhealthy-jobs` only */
  health?: CiAlertHealth[];
}

/**
 * docs/BARE_HOST.md BK — a rule over host backups. `hours-since-success` is the age of
 * the OLDEST last good backup among the matching enabled policies (one stale policy is
 * enough); `failed-runs` counts failed runs in the window. No matching policy is an
 * evaluation error, never 0.
 */
export type BackupAlertCheck = "hours-since-success" | "failed-runs";

export interface BackupAlertQuery {
  kind: "backup";
  check: BackupAlertCheck;
  policyId?: string;
  nodeId?: string;
  window?: string;
}

/**
 * A rule over application deployments, counted from the deploy runner's own rows:
 * `failed` (failed or unhealthy) and `rolled-back` inside `window`, `stuck` =
 * still pending/in progress after `stuckMinutes`. No `appId` = every deployment.
 */
export type DeployAlertCheck = "failed" | "rolled-back" | "stuck";

export interface DeployAlertQuery {
  kind: "deploy";
  check: DeployAlertCheck;
  appId?: string;
  environment?: "dev" | "staging" | "production";
  window?: string;
  stuckMinutes?: number;
}

/**
 * docs/ANALYTICS.md R5 — a rule over one application's real users (`ibrahim-rum*`):
 * `error-rate` = % of sessions that saw an error (needs `minSessions`), `errors` = error
 * events, `vital-p75` = p75 of `vital` (ms; CLS unitless), `sessions-drop` = % fewer
 * sessions than the window before. `window` ≤ 24h. A thin or empty window is "no answer".
 */
export type RumAlertCheck = "error-rate" | "errors" | "vital-p75" | "sessions-drop";
export type RumAlertVital = "LCP" | "INP" | "CLS" | "FCP" | "TTFB";

export interface RumAlertQuery {
  kind: "rum";
  check: RumAlertCheck;
  appId: string;
  env?: string;
  version?: string;
  vital?: RumAlertVital;
  window?: string;
  minSessions?: number;
}

export type AlertQuery =
  | CompositeAlertQuery
  | DeployAlertQuery
  | RumAlertQuery
  | BackupAlertQuery
  | LoadTestAlertQuery
  | CiAlertQuery
  | AnalyticsAlertQuery
  | MetricAlertQuery
  | K8sAlertQuery
  | LogsAlertQuery
  | TracesAlertQuery
  | { kind: "es"; index: string; dsl?: Record<string, unknown>; extract?: "count" | { agg: string } }
  | { kind: "sql"; text: string; extract?: "scalar" }
  | { kind: "http"; path?: string; extract: { jsonPath: string } };

export interface AlertCondition {
  /** required for es/sql/http; a metric condition carries none */
  sourceId?: string;
  query: AlertQuery;
  operator: AlertOperator;
  threshold: number;
  forDuration?: string;
  evaluateEvery: string;
  /** O4 — an earlier threshold: the rule goes `warning` and sends one warn, no alert is created */
  warning?: { threshold: number };
  /** O4 — open a support case of type incident when this fires */
  openIncident?: boolean;
  /** TRACKER_SYNC §6.3 — also open a record in these trackers when the incident opens (max 3) */
  incidentTrackers?: Array<{ connectorId: string; target?: Record<string, unknown> }>;
}

/** Dry-run result for a rule that may not be saved yet. */
export interface AlertRulePreview {
  /** null when the condition could not be evaluated — see `error` */
  value: number | null;
  wouldFire: boolean;
  error: string | null;
  /** `message` fell back to a stand-in value because evaluation failed */
  sampled: boolean;
  message: string;
  /** every variable a template may reference, already resolved */
  scope: Record<string, unknown>;
}

export interface CopyAlertRuleResult {
  results: Array<{
    serviceId: string;
    serviceName: string | null;
    status: "created" | "skipped" | "failed";
    ruleId?: string;
    reason?: string;
  }>;
  created: number;
  skipped: number;
  failed: number;
}

/**
 * The comparison in words, for the Basic form and every summary. The symbol is
 * what the API stores; nobody outside engineering reads ">=" as a sentence.
 */
export const OPERATOR_WORDS: Record<AlertOperator, string> = {
  ">": "goes above",
  ">=": "reaches or goes above",
  "<": "drops below",
  "<=": "drops to or below",
  "==": "is exactly",
  "!=": "is anything other than",
};

export interface AlertRulePreviewInput {
  name?: string;
  description?: string;
  severity?: Severity;
  condition: AlertCondition;
  template?: string;
  labels?: Record<string, string>;
  kind?: "fire" | "escalate" | "resolve" | "warn";
}

export interface AlertChannel {
  sourceId: string;
  template?: string;
}

export interface AlertEscalation {
  afterMinutes: number;
  channels: AlertChannel[];
}

export interface AlertRule {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  severity: Severity;
  enabled: boolean;
  condition: AlertCondition;
  channels: AlertChannel[];
  escalation: AlertEscalation | null;
  labels: Record<string, string>;
  autoResolve: boolean;
  state: {
    status: string;
    lastValue: number | null;
    lastEvaluatedAt: string | null;
    lastError: string | null;
    activeAlertId: string | null;
    /** O4 — the open incident case later firings append to */
    incidentCaseId: string | null;
  };
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAlertRuleInput {
  name: string;
  description?: string;
  severity: Severity;
  enabled?: boolean;
  condition: AlertCondition;
  channels?: AlertChannel[];
  escalation?: AlertEscalation | null;
  labels?: Record<string, string>;
  autoResolve?: boolean;
}

export type UpdateAlertRuleInput = Partial<CreateAlertRuleInput>;

export type AlertStatus = "active" | "acknowledged" | "resolved";

/** O4 — one change of a rule's evaluation status. */
export type RuleEvalStatus = "ok" | "warning" | "pending" | "firing";

export interface AlertTransition {
  id: string;
  from: RuleEvalStatus;
  to: RuleEvalStatus;
  /** null when a person resolved it and nothing was measured */
  value: number | null;
  threshold: number | null;
  alertId: string | null;
  at: string;
}

export interface Alert {
  id: string;
  ruleId: string;
  workspaceId: string;
  status: AlertStatus;
  severity: Severity;
  value: number;
  threshold: number;
  triggeredAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  silencedUntil: string | null;
  createdAt: string;
}

export const alerts = {
  rules: {
    /** `serviceId` narrows to rules on one monitored service — a metric
     * condition pointing at it, or any rule tagged `labels.serviceId`. */
    list: (query?: ListQuery & { enabled?: boolean; severity?: Severity; serviceId?: string }) =>
      get<Page<AlertRule>>("/alert-rules", { query }),
    get: (id: string) => get<AlertRule>(`/alert-rules/${id}`),
    create: (body: CreateAlertRuleInput) => post<AlertRule>("/alert-rules", { body }),
    update: (id: string, body: UpdateAlertRuleInput) =>
      patch<AlertRule>(`/alert-rules/${id}`, { body }),
    remove: (id: string) => del<void>(`/alert-rules/${id}`),
    test: (id: string) => post<{ value: number; wouldFire: boolean }>(`/alert-rules/${id}/test`),
    /** O4 — newest first */
    transitions: (id: string, query?: { limit?: number }) =>
      get<{ items: AlertTransition[] }>(`/alert-rules/${id}/transitions`, { query }),
    /** copy a metric rule onto other services — one result per service, never all-or-nothing */
    copy: (id: string, serviceIds: string[]) =>
      post<CopyAlertRuleResult>(`/alert-rules/${id}/copy`, { body: { serviceIds } }),
    /** Evaluate + render without saving — powers the editor's live sample. */
    preview: (body: AlertRulePreviewInput) =>
      post<AlertRulePreview>("/alert-rules/preview", { body }),
  },
  instances: {
    list: (query?: ListQuery & { status?: AlertStatus; severity?: Severity; ruleId?: string }) =>
      get<Page<Alert>>("/alerts", { query }),
    get: (id: string) => get<Alert>(`/alerts/${id}`),
    acknowledge: (id: string) => post<Alert>(`/alerts/${id}/acknowledge`),
    resolve: (id: string, body?: { note?: string }) =>
      post<Alert>(`/alerts/${id}/resolve`, { body: body ?? {} }),
    silence: (id: string, body: { until: string }) => post<Alert>(`/alerts/${id}/silence`, { body }),
    history: (id: string) =>
      get<{
        alert: Alert;
        transitions: { at: string; type: string; detail?: string }[];
        notifications: unknown[];
      }>(`/alerts/${id}/history`),
  },
};
