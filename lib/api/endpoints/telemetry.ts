// PLAN_7 T1 — the telemetry data plane's control surface: what a host is configured
// to collect, and how the collectors it supervises are actually doing.
//
// The ingest side (`POST /telemetry/logs`, OTLP `/v1/*`) is agent-to-plane and never
// called from the browser. The read side (`/telemetry/logs/search` and friends) is T2.
import { del, get, post, put } from "../client";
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

export interface OtlpConfig {
  enabled: boolean;
  grpcPort: number;
  httpPort: number;
}

/** One supervised child process as the host last reported it on its heartbeat. */
export interface CollectorReport {
  name: "fluentbit" | "otelcol";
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
}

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
  facets: (body: LogSearchInput & { size?: number }) =>
    post<{ items: Record<string, Array<{ value: string; count: number }>> }>(
      "/telemetry/logs/facets",
      { body },
    ),
};

const traces = {
  search: (body: TraceSearchInput) =>
    post<{ items: TraceSummary[]; total: number }>("/telemetry/traces/search", { body }),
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
export const telemetry = { collectors, ingest, logs, traces, services };
