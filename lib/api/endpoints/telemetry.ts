// PLAN_7 T1 — the telemetry data plane's control surface: what a host is configured
// to collect, and how the collectors it supervises are actually doing.
//
// The ingest side (`POST /telemetry/logs`, OTLP `/v1/*`) is agent-to-plane and never
// called from the browser. The read side (`/telemetry/logs/search` and friends) is T2.
import { del, get, patch, post, put } from "../client";
import type { TelemetryMapping } from "./observe";

export type CollectorStatus = "pending" | "applied" | "failed";
export type LogSourceKind = "file" | "journald" | "docker" | "kubernetes" | "windows_event";
export type LogFormat =
  | "auto"
  | "json"
  | "docker"
  | "cri"
  | "journald"
  | "syslog"
  | "nginx"
  | "plain";

/**
 * PLAN_7 T5 — where a host's data plane runs. Reported by the agent at enrollment and
 * read-only here: it decides what the plane renders (pod tailing + enrichment on
 * kubernetes, the json-file driver on docker, the Event Log on windows), so a form
 * cannot change what a host is.
 */
export type TelemetryPlatform = "linux" | "kubernetes" | "docker" | "windows";

export interface LogSource {
  id: string;
  kind: LogSourceKind;
  /** file: path or glob. journald: optional unit. windows_event: the channel. */
  path?: string;
  unit?: string;
  format: LogFormat;
  /** absent on kubernetes/docker sources: the pod labels or container name say it per record */
  serviceName?: string;
  environment: string;
  /** correlation only — binds these lines to an Application */
  appId?: string | null;
  multiline?: "go" | "java" | "python" | "ruby" | "cri" | "docker" | null;
}

/**
 * DATADOG_IMPLT_2 O3c — tail sampling in the host's OTLP receiver. Errors are always kept,
 * traces at least `slowMs` long are always kept, and `percent` of the rest.
 */
export interface TraceSamplingConfig {
  enabled: boolean;
  percent: number;
  slowMs: number | null;
}

export interface OtlpConfig {
  enabled: boolean;
  grpcPort: number;
  httpPort: number;
  /** absent on every host nobody has configured sampling for */
  sampling?: TraceSamplingConfig;
}

/** One supervised child process as the host last reported it on its heartbeat. */
export interface CollectorReport {
  /** `pipeline` — DATADOG_IMPLT_2 A2: logs + OTLP receive in the agent's embedded collector */
  name: "fluentbit" | "otelcol" | "pipeline";
  running: boolean;
  pid?: number | null;
  restarts: number;
  configVersion?: number | null;
  configHash?: string | null;
  bufferBytes?: number | null;
  recordsShipped?: number | null;
  recordsDropped?: number | null;
  lastError?: string | null;
}

export interface NodeCollectors {
  nodeId: string;
  platform: TelemetryPlatform;
  /** the PLAN_5 cluster this DaemonSet belongs to; null when the name matched none */
  clusterId: string | null;
  sources: LogSource[];
  otlp: OtlpConfig;
  resource: Record<string, string>;
  /** 0 means no data plane has ever been configured for this host */
  version: number;
  desiredHash: string;
  appliedVersion: number | null;
  appliedAt: string | null;
  status: CollectorStatus;
  lastError: string | null;
  collectors: CollectorReport[];
  reportedAt: string | null;
  updatedAt: string | null;
}

export interface CollectorConfigInput {
  sources: LogSource[];
  otlp: OtlpConfig;
  resource: Record<string, string>;
}

/**
 * PLAN_7 T6 — where an app with no agent sends OTLP. Read from the plane rather than
 * derived from `API_ORIGIN`: ingest is a separate entrypoint (D5) and in a split
 * deployment it is a different origin from the API this UI talks to.
 */
export interface TelemetryIngestInfo {
  url: string;
  /** the API-token scope that authorises a direct exporter */
  scope: string;
  /** what OTEL_EXPORTER_OTLP_ENDPOINT should say for http/protobuf or http/json — the SDK appends /v1/<signal> */
  otlpEndpoint: string;
  /** OTLP/gRPC endpoint (DATADOG_IMPLT_2 O1); null when the plane runs no gRPC receiver */
  grpc: string | null;
  endpoints: { traces: string; logs: string; metrics: string; rawLogs: string };
}

export interface RenderedCollectors {
  version: number;
  hash: string;
  /** filename → contents, exactly as the agent writes them to /etc/ibrahim/collectors */
  files: Record<string, string>;
}


// --- T2/T3 read API --------------------------------------------------------
//
// Structured, not Elasticsearch DSL. The backend adds the `workspaceId` filter
// itself and no route takes an index name, so there is no shape the browser can
// send that reaches another tenant's documents.

export type TelemetryFilterOp =
  | "eq" | "neq" | "gt" | "gte" | "lt" | "lte"
  | "in" | "like" | "ilike" | "exists" | "missing";

export interface TelemetryFilter {
  field: string;
  op: TelemetryFilterOp;
  /** omitted for exists/missing; comma-separated for `in` */
  value?: string;
}

export interface TelemetrySort {
  field: string;
  direction: "asc" | "desc";
}

export interface LogSearchInput {
  q?: string;
  filters?: TelemetryFilter[];
  /** at least one group matches (each group ANDed), ANDed with `filters` — logs only */
  anyOf?: TelemetryFilter[][];
  sorts?: TelemetrySort[];
  /** `now-1h` style anchor or an ISO instant */
  from?: string;
  to?: string;
  offset?: number;
  limit?: number;
}

export interface LogHit {
  id: string;
  source: Record<string, unknown>;
}

export interface LogSearchResult {
  items: LogHit[];
  total: number;
  took: number;
  /** Elasticsearch stopped at the query timeout — the result is partial (O7) */
  timedOut?: boolean;
  /** some shards could not answer (timeout included) — what is shown is not everything (O7) */
  partial?: boolean;
  /**
   * docs/CLICKHOUSE.md §5 — `contains_unindexed:<field>` (a contains search scans) and
   * `iql_fallback:<reason>` (lint mode answered a query IQL refuses). Absent when empty.
   */
  warnings?: string[];
}

/** O7 — "has anything arrived since `from`". Cheap at any window: it stops at the first match. */
export interface ArrivalInput {
  filters?: TelemetryFilter[];
  from: string;
}

// --- O7 events --------------------------------------------------------------
//
// `ibrahim-events`: what every engine records — alerts, deployments, audit entries, and
// the agent lifecycle (`node.*`). Same structured input as logs; a time range is required.

export const NODE_EVENT_KINDS = {
  connected: "node.agent_connected",
  disconnected: "node.agent_disconnected",
  reboot: "node.host_reboot",
  containerStarted: "node.container_started",
  containerStopped: "node.container_stopped",
  collectorApplied: "node.collector_config_applied",
  collectorFailed: "node.collector_config_failed",
} as const;

/** K6_TESTING L2 — a load test that watches a resource marks its charts when it starts and ends. */
export const LOADTEST_EVENT_KINDS = {
  started: "loadtest.run_started",
  finished: "loadtest.run_finished",
} as const;

/** What a node chart draws — container churn stays on /events, it would bury the rest. */
export const NODE_MARKER_EVENT_KINDS: string[] = [
  LOADTEST_EVENT_KINDS.started,
  LOADTEST_EVENT_KINDS.finished,
  NODE_EVENT_KINDS.connected,
  NODE_EVENT_KINDS.disconnected,
  NODE_EVENT_KINDS.reboot,
  NODE_EVENT_KINDS.collectorApplied,
  NODE_EVENT_KINDS.collectorFailed,
];

export const EVENT_KIND_LABEL: Record<string, string> = {
  [NODE_EVENT_KINDS.connected]: "agent connected",
  [NODE_EVENT_KINDS.disconnected]: "agent disconnected",
  [NODE_EVENT_KINDS.reboot]: "host rebooted",
  [NODE_EVENT_KINDS.containerStarted]: "container started",
  [NODE_EVENT_KINDS.containerStopped]: "container stopped",
  [NODE_EVENT_KINDS.collectorApplied]: "collector config applied",
  [NODE_EVENT_KINDS.collectorFailed]: "collector config failed",
  [LOADTEST_EVENT_KINDS.started]: "load test started",
  [LOADTEST_EVENT_KINDS.finished]: "load test ended",
};

export interface HistogramBucket {
  key: number;
  key_as_string?: string;
  doc_count: number;
}

export interface LogField {
  name: string;
  type: string;
  /** discovered from recent documents rather than the mapping (`attributes.*`) */
  sampled?: boolean;
}

export interface TraceSearchInput {
  q?: string;
  filters?: TelemetryFilter[];
  service?: string;
  operation?: string;
  minDurationMs?: number;
  errorsOnly?: boolean;
  from?: string;
  to?: string;
  offset?: number;
  limit?: number;
}

export interface TraceSummary {
  traceId: string;
  rootService: string | null;
  rootOperation: string | null;
  startTime: string;
  durationMs: number;
  spanCount: number;
  errorCount: number;
  services: string[];
}

export interface TraceSpan {
  trace_id: string;
  span_id: string;
  parent_span_id: string | null;
  name: string;
  kind: string;
  startTime: string;
  endTime: string;
  durationMs: number;
  status: "unset" | "ok" | "error";
  statusMessage?: string;
  "service.name"?: string;
  "service.version"?: string;
  "host.name"?: string;
  nodeId?: string | null;
  events?: Array<Record<string, unknown>>;
  attributes?: Record<string, unknown>;
  "@timestamp": string;
  /** depth-first render order metadata */
  depth: number;
  offsetMs: number;
  /** parent never arrived — reparented to the root rather than dropped */
  orphan?: boolean;
}

export interface AssembledTrace {
  traceId: string;
  startTime: string;
  endTime: string;
  durationMs: number;
  spanCount: number;
  errorCount: number;
  services: string[];
  spans: TraceSpan[];
  truncated: boolean;
}

export interface ServiceEdge {
  source: string;
  target: string;
  count: number;
  errorCount: number;
  errorRate: number;
  p95DurationMs: number;
  avgDurationMs: number;
}

export interface ServiceEdgeGraph {
  nodes: Array<{ name: string; spanCount: number; errorCount: number; p95DurationMs: number }>;
  edges: ServiceEdge[];
  /** spans actually read — the map is a sample of a recent window, not the whole range */
  sampled: number;
  truncated: boolean;
}

const logs = {
  search: (body: LogSearchInput) => post<LogSearchResult>("/telemetry/logs/search", { body }),
  histogram: (body: LogSearchInput & { interval: string }) =>
    post<{ items: HistogramBucket[] }>("/telemetry/logs/histogram", { body }),
  fields: () => get<{ items: LogField[] }>("/telemetry/logs/fields"),
  arrival: (body: ArrivalInput) => post<{ received: boolean }>("/telemetry/logs/arrival", { body }),
  facets: (body: LogSearchInput & { size?: number }) =>
    post<{ items: Record<string, Array<{ value: string; count: number }>> }>(
      "/telemetry/logs/facets",
      { body },
    ),
};

const traces = {
  arrival: (body: ArrivalInput) => post<{ received: boolean }>("/telemetry/traces/arrival", { body }),
  search: (body: TraceSearchInput) =>
    post<{ items: TraceSummary[]; total: number; warnings?: string[] }>("/telemetry/traces/search", { body }),
  get: (traceId: string) => get<AssembledTrace>(`/telemetry/traces/${traceId}`),
  logs: (traceId: string, params?: { spanId?: string; limit?: number }) =>
    get<{ items: LogHit[]; total: number }>(`/telemetry/traces/${traceId}/logs`, { query: params }),
  operations: (service?: string) =>
    get<{ services: string[]; operations: string[] }>("/telemetry/traces/operations", {
      query: service ? { service } : undefined,
    }),
  serviceEdges: (params?: { from?: string; to?: string; sampleSize?: number }) =>
    get<ServiceEdgeGraph>("/telemetry/traces/service-edges", { query: params }),
};

// --- T4 service discovery --------------------------------------------------
//
// What telemetry says exists, whether or not anyone registered it. Promotion turns
// one of these into a `monitored_services` row on the `telemetry` scrape type, and
// from there the SHIPPED observe screens render it — no second monitoring UI.

/** Last-seen timestamp per signal; a missing key means the signal never arrived. */
export interface DetectedSignals {
  logs?: string;
  traces?: string;
  metrics?: string;
}

export interface DetectedService {
  id: string;
  /** `service.name` verbatim off the documents */
  name: string;
  environment: string;
  signals: DetectedSignals;
  nodeIds: string[];
  nodeCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  /** null until promoted — then the monitored service driving the observe screens */
  monitoredServiceId: string | null;
}

export interface PromoteServiceInput {
  name?: string;
  team?: string | null;
  intervalSeconds?: number;
  slo?: { p95LatencyMs: number; errorRatePct: number; uptimePct: number };
  /** omitted means the mapping derived from whichever signals the service emits */
  mapping?: TelemetryMapping;
}

const services = {
  list: (query?: { status?: "all" | "monitored" | "unmonitored"; staleAfterHours?: number }) =>
    get<{ items: DetectedService[] }>("/telemetry/services", { query }),
  /** One click: detected → monitored. Returns the new `monitored_services` id. */
  promote: (id: string, body: PromoteServiceInput = {}) =>
    post<{ serviceId: string; detected: DetectedService }>(`/telemetry/services/${id}/monitor`, {
      body,
    }),
  /** Forget a detection. It reappears if the service keeps sending — the row is a
   * rollup of observation, not a registration. */
  forget: (id: string) => del<void>(`/telemetry/services/${id}`),
};

const collectors = {
  list: () => get<{ items: NodeCollectors[] }>("/telemetry/collectors"),
  get: (nodeId: string) => get<NodeCollectors>(`/telemetry/collectors/${nodeId}`),
  put: (nodeId: string, body: CollectorConfigInput) =>
    put<NodeCollectors>(`/telemetry/collectors/${nodeId}`, { body }),
  /** the generated fluent-bit / otelcol files — safe to show, the token is an env reference */
  rendered: (nodeId: string) => get<RenderedCollectors>(`/telemetry/collectors/${nodeId}/rendered`),
  /**
   * Ask the host to reconcile now instead of on its next heartbeat. Requires
   * `telemetry-apply` in the node's allowlist; without it the config still arrives,
   * just one interval later.
   */
  apply: (nodeId: string) =>
    post<{ commandId: string; version: number }>(`/telemetry/collectors/${nodeId}/apply`),
};

/** T6 — the OTLP endpoints an application exports to when no agent runs beside it. */
const ingest = {
  info: () => get<TelemetryIngestInfo>("/telemetry/ingest"),
};

/**
 * Four surfaces on one namespace: the collector desired state (T1), the log read
 * API the `/logs` explorer runs on (T2), trace assembly (T3), and the services
 * discovery rollup that feeds `/observe` (T4).
 */
// ---- DATADOG_IMPLT_2 O2 — ingest guards ------------------------------------------------

export type TelemetrySignalName = "logs" | "traces" | "metrics";
export type IngestGuardCode = "ingest_rate_limited" | "ingest_quota_exceeded";

/** `value: null` is unlimited; `source` says whether the workspace row or the deployment default decided */
export interface ResolvedTelemetryLimit {
  value: number | null;
  source: "workspace" | "default";
}

export interface TelemetryLimits {
  bytesPerDay: ResolvedTelemetryLimit;
  recordsPerSecond: ResolvedTelemetryLimit;
  bytesPerSecond: ResolvedTelemetryLimit;
  metricSeriesPerDay: ResolvedTelemetryLimit;
  logRetentionTier: string | null;
}

export type IngestRefusalCounts = Partial<
  Record<IngestGuardCode, Partial<Record<TelemetrySignalName, number>>>
>;

export interface TelemetryUsageDay {
  /** YYYY-MM-DD, UTC */
  day: string;
  bytes: number;
  signals: Record<TelemetrySignalName, { bytes: number; records: number }>;
  /** batches answered 429 */
  refused: IngestRefusalCounts;
  /** batches that were over a limit while enforcement was off — admitted, and counted here */
  wouldRefuse: IngestRefusalCounts;
}

export interface TelemetryUsage {
  enforced: boolean;
  limits: TelemetryLimits;
  days: TelemetryUsageDay[];
}

export interface CardinalityLabel {
  key: string;
  /** estimated distinct values today */
  values: number;
  sample: string[];
  suspect: boolean;
  reason: "name" | "values" | null;
  dropped: boolean;
}

export interface CardinalityMetric {
  metric: string;
  series: number;
  labels: CardinalityLabel[];
}

export interface TelemetryCardinality {
  day: string;
  estimate: number;
  limit: number | null;
  exceeded: boolean;
  trackedMetrics: number;
  overflow: boolean;
  metrics: CardinalityMetric[];
}

export interface DropLabelRule {
  /** metric name or a `*` / `?` glob over names */
  metric: string;
  label: string;
}

const usage = {
  get: (query?: { days?: number }) => get<TelemetryUsage>("/telemetry/usage", { query }),
};

const cardinality = {
  get: (query?: { limit?: number }) =>
    get<TelemetryCardinality>("/telemetry/cardinality", { query }),
};

/** PUT replaces the whole list; admin only */
const dropLabels = {
  list: () => get<{ rules: DropLabelRule[] }>("/telemetry/drop-labels"),
  put: (rules: DropLabelRule[]) =>
    put<{ rules: DropLabelRule[] }>("/telemetry/drop-labels", { body: { rules } }),
};

// ---- DATADOG_IMPLT_2 O3 — retention + sampling ------------------------------------------

export type RetentionSignal = "logs" | "traces" | "metrics" | "events";

/** What Elasticsearch actually applied to a data stream — distinct from what is configured. */
export interface AppliedLifecycle {
  exists: boolean;
  managed: boolean;
  /** null = managed but kept forever, or not managed at all */
  retention: string | null;
  /** the ILM policy managing it, on a cluster below minVersion */
  policy?: string | null;
}

export interface TelemetryRetention {
  /** false when TELEMETRY_STORE=clickhouse: retention is the ClickHouse TTL and the platform ES is not read */
  esInUse?: boolean;
  reachable: boolean;
  esVersion: string | null;
  /** data stream lifecycle needs Elasticsearch ≥ minVersion; below it retention runs on ILM */
  supported: boolean;
  minVersion: string;
  /** what enforces retention: data stream lifecycle, or ILM below minVersion; null = unreachable */
  mechanism?: "dsl" | "ilm" | null;
  signals: Array<{
    signal: RetentionSignal;
    stream: string;
    /** null = keep forever */
    configured: string | null;
    applied: AppliedLifecycle;
  }>;
  tiers: Array<{ tier: string; stream: string; applied: AppliedLifecycle }>;
  /** where THIS workspace's logs are written */
  logs: { tier: string | null; tierUnknown: boolean; stream: string; configured: string | null };
  /** warm/cold ILM phases as configured (cold = searchable snapshot, Enterprise licence) */
  storage?: { enabled: boolean; warmAfter: string | null; coldAfter: string | null; snapshotRepo: string | null };
  /** SLM backup into object storage, as the cluster reports it; null = unreachable or no snapshot API */
  backup?: TelemetryBackup | null;
}

export interface TelemetryBackup {
  repository: { name: string; exists: boolean; type: string | null; bucket: string | null; basePath: string | null };
  /** a schedule is set in env — distinct from `policy`, which is what the cluster holds */
  configured: boolean;
  policy: {
    id: string;
    schedule: string;
    expireAfter: string | null;
    maxCount: number | null;
    lastSuccess: { snapshot: string; at: string | null } | null;
    lastFailure: { snapshot: string; at: string | null; reason: string | null } | null;
    nextAt: string | null;
    taken: number;
    failed: number;
  } | null;
}

export interface TelemetrySampling {
  traces: {
    /** direct-OTLP keep percentage; null = no policy, everything kept */
    percent: number | null;
    updatedAt: string | null;
  };
}

const retention = {
  get: () => get<TelemetryRetention>("/telemetry/retention"),
};

// ---- docs/CLICKHOUSE.md C4 — which store holds each signal -----------------------------------

export type TelemetryWriteMode = "es" | "dual" | "clickhouse";
export type TelemetryReadMode = "es" | "shadow" | "clickhouse";

export interface TelemetryStoreSignal {
  signal: RetentionSignal;
  write: TelemetryWriteMode;
  read: TelemetryReadMode;
  /** one word for the pair: es only · written to both · ES served + ClickHouse compared · ClickHouse */
  store: "elasticsearch" | "dual" | "shadow" | "clickhouse";
  /** when ClickHouse started receiving this signal; absent while it is ES-only */
  dualSince?: string;
  /** when reads switched to ClickHouse; present only while read is `clickhouse` (§7.5's 7-day wait) */
  readSince?: string;
}

export interface TelemetryStore {
  signals: TelemetryStoreSignal[];
  clickhouse: { configured: boolean; reachable: boolean };
}

const store = {
  get: () => get<TelemetryStore>("/telemetry/store"),
};

/** PUT is admin only; `null` removes the policy */
const sampling = {
  get: () => get<TelemetrySampling>("/telemetry/sampling"),
  put: (tracePercent: number | null) =>
    put<TelemetrySampling>("/telemetry/sampling", { body: { tracePercent } }),
};

const events = {
  search: (body: LogSearchInput) => post<LogSearchResult>("/telemetry/events/search", { body }),
  histogram: (body: LogSearchInput & { interval: string }) =>
    post<{ items: HistogramBucket[] }>("/telemetry/events/histogram", { body }),
  fields: () => get<{ items: LogField[] }>("/telemetry/events/fields"),
  facets: (body: LogSearchInput & { size?: number }) =>
    post<{ items: Record<string, Array<{ value: string; count: number }>> }>("/telemetry/events/facets", { body }),
};

// ─── saved views (`/logs` → Advanced) ────────────────────────────────────────

export type SavedViewSignal = "logs" | "traces" | "events";

/** A saved explorer view — restores the query, every filter (with its operator), the columns and the window. */
export interface TelemetrySavedView {
  id: string;
  signal: SavedViewSignal;
  name: string;
  query: string;
  filters: Array<{ column: string; op: string; value: string }>;
  columns: string[];
  range: { from: string; to: string | null };
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SaveTelemetryViewInput = Omit<TelemetrySavedView, "id" | "createdBy" | "createdAt" | "updatedAt">;

const savedViews = {
  list: (signal: SavedViewSignal) =>
    get<{ items: TelemetrySavedView[] }>("/telemetry/saved-views", { query: { signal } }),
  create: (body: SaveTelemetryViewInput) => post<TelemetrySavedView>("/telemetry/saved-views", { body }),
  update: (id: string, body: Partial<Omit<SaveTelemetryViewInput, "signal">>) =>
    patch<TelemetrySavedView>(`/telemetry/saved-views/${id}`, { body }),
  remove: (id: string) => del<void>(`/telemetry/saved-views/${id}`),
};

export const telemetry = {
  savedViews,
  events,
  collectors,
  ingest,
  logs,
  traces,
  services,
  usage,
  cardinality,
  dropLabels,
  retention,
  store,
  sampling,
};
