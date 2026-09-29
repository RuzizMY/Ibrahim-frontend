// Observability: monitored services, overview snapshot, topology graph.
import { get, post, patch, del } from "../client";
import type { ListQuery, Page } from "../types";

/**
 * Metric keys are free-form: a service maps as many as its exporter exposes.
 * The six below keep their reserved meaning — the summary, SLO status and the
 * overview count read them by name — but they are a convention, not a limit.
 */
export type MetricKey = string;
export const WELL_KNOWN_METRIC_KEYS = [
  "requests",
  "errors",
  "latency",
  "cpu",
  "memory",
  "connections",
] as const;
/** @deprecated kept for callers written against the fixed six; prefer the service's own mapping. */
export const METRIC_KEYS: MetricKey[] = [...WELL_KNOWN_METRIC_KEYS];

/** Key must be safe as an Elasticsearch aggregation name — mirrors the API regex. */
export const METRIC_KEY_PATTERN = /^[a-z][a-z0-9_]*$/;

export type ObserveRange = "15m" | "1h" | "6h" | "24h" | "7d";
export const OBSERVE_RANGES: ObserveRange[] = ["15m", "1h", "6h", "24h", "7d"];

/** How a metric's samples collapse into one value per bucket. */
export type MetricAgg = "avg" | "sum" | "min" | "max" | "last" | "p95";
export const METRIC_AGGS: MetricAgg[] = ["avg", "sum", "min", "max", "last", "p95"];

/** Formatting hint only — never changes the stored value. */
export type MetricUnit =
  | "none"
  | "percent"
  | "ms"
  | "s"
  | "bytes"
  | "ops"
  | "count"
  | "currency";
export const METRIC_UNITS: MetricUnit[] = [
  "none",
  "percent",
  "ms",
  "s",
  "bytes",
  "ops",
  "count",
  "currency",
];

/** One mapped metric. `expr` is the per-driver selector: a series name for the
 * prometheus scrape, a PromQL expression for promql, a numeric field for ES. */
export interface MetricDef {
  expr: string;
  label?: string;
  unit: MetricUnit;
  agg: MetricAgg;
  description?: string;
}

export const MAX_METRICS_PER_SERVICE = 60;

export type ScrapeDriver = "http" | "prometheus" | "promql" | "elasticsearch" | "telemetry" | "model";

/**
 * Environments a monitored service can live in. Widened by PLAN_7 T4: telemetry
 * environments are free text out of the collector config, so `development` is a
 * first-class value and anything unrecognised lands on `other` rather than being
 * mislabelled as staging.
 */
export type ObserveEnvironment = "production" | "staging" | "development" | "other";
export const OBSERVE_ENVIRONMENTS: ObserveEnvironment[] = [
  "production",
  "staging",
  "development",
  "other",
];

/** Narrower than the shared `HttpMethod` — a probe only ever reads. */
export const HTTP_METHODS = ["GET", "HEAD", "POST"] as const;
export type ProbeMethod = (typeof HTTP_METHODS)[number];

/**
 * Fields the `http` probe records on every check without the target exposing
 * anything. Any other mapping value on that driver is read as a dotted JSON
 * path into the response body.
 */
export const HTTP_PROBE_FIELDS: Array<{ field: string; description: string }> = [
  { field: "probe.checks", description: "always 1 — one document per check" },
  { field: "probe.up", description: "1 when the check passed, else 0" },
  { field: "probe.down", description: "1 when the check failed" },
  { field: "probe.status", description: "HTTP status code" },
  { field: "probe.latency_ms", description: "response time in milliseconds" },
  { field: "probe.bytes", description: "response body size" },
  { field: "probe.content_match", description: "1 when the expected text was found" },
];

/**
 * Outbound auth for the HTTP scrape drivers. `token`/`password` are write-only —
 * the API vaults them and never echoes them back, so a response only ever carries
 * the scheme. Omitting them on a PATCH keeps whatever is already stored.
 */
export type ScrapeAuth =
  | { type: "none" }
  | { type: "bearer"; token?: string }
  | { type: "basic"; username: string; password?: string };

/**
 * Every driver maps metric keys onto its own selector. A bare string is still
 * accepted on write (and normalized server-side to `{ expr, unit: "none",
 * agg: "avg" }`), but reads always come back as `MetricDef`.
 */
export type MetricMapping = Record<MetricKey, MetricDef>;
/** What a create/update may send — rich defs or the legacy bare selector. */
export type MetricMappingInput = Record<MetricKey, MetricDef | string>;

export type ScrapeConfig =
  | {
      /** probe a plain HTTP endpoint — a website, a frontend, a JSON API. The
       * platform makes the request itself, so the target needs no exporter. */
      type: "http";
      url: string;
      method?: ProbeMethod;
      headers?: Record<string, string>;
      body?: string;
      /** statuses counting as up: `200`, `2xx`, `200-299`, or a comma list */
      expectStatus?: string;
      /** substring that must appear in the body for the check to pass */
      contentMatch?: string;
      timeoutMs?: number;
      intervalSeconds?: number;
      auth?: ScrapeAuth;
      /** optional on write: omitted or empty means the default probe metrics
       * (checks, failures, response time, availability, status, page size) */
      mapping: MetricMapping;
    }
  | {
      /** pull an OpenMetrics/Prometheus text exposition endpoint */
      type: "prometheus";
      url: string;
      intervalSeconds?: number;
      auth?: ScrapeAuth;
      mapping: MetricMapping;
    }
  | {
      /** evaluate PromQL against a Prometheus-compatible query API */
      type: "promql";
      url: string;
      intervalSeconds?: number;
      auth?: ScrapeAuth;
      mapping: MetricMapping;
    }
  | {
      type: "elasticsearch";
      sourceId: string;
      index: string;
      timeField?: string;
      intervalSeconds?: number;
      mapping: MetricMapping;
    }
  | {
      /**
       * PLAN_7 T4 — read OUR OWN telemetry. The target is a `service.name` seen in
       * the logs/traces/metrics we already collect, not a URL, so there is nothing
       * to reach out to and nothing to authenticate against.
       */
      type: "telemetry";
      service: string;
      /** omitted watches the service across every environment it reports from */
      environment?: string;
      intervalSeconds?: number;
      mapping: TelemetryMapping;
    }
  | {
      /**
       * A registered model's own call traffic, aggregated out of the metrics the
       * predict route and the assistant already write. Created from the model
       * registry ("Monitor"), never by typing a model id into this form.
       */
      type: "model";
      modelId: string;
      intervalSeconds?: number;
      mapping: MetricMapping;
    };

/** Which datastream a telemetry metric reads. */
export type TelemetrySource = "logs" | "traces" | "metrics";
export const TELEMETRY_SOURCES: TelemetrySource[] = ["logs", "traces", "metrics"];

/**
 * A telemetry metric names its signal as well as its expression — "error rate"
 * is a different aggregation over logs than over traces. `expr` is the small
 * server-side language: `count()`, `rate(severity>=ERROR)`, `p95(durationMs)`,
 * `avg(system.cpu.utilization)`.
 */
export interface TelemetryMetricDef extends MetricDef {
  from: TelemetrySource;
}
export type TelemetryMapping = Record<MetricKey, TelemetryMetricDef>;

/**
 * Drivers a person picks in the service form. `telemetry` and `model` are missing
 * on purpose: both are created by promoting something we already observe — a
 * detected service, a registered model — never by typing its name into a form.
 */
export type EditableScrapeDriver = Exclude<ScrapeDriver, "telemetry" | "model">;

/** The drivers that reach out to a URL — the only ones carrying outbound auth. */
export function isUrlScrape(
  scrape: ScrapeConfig | undefined | null,
): scrape is Extract<ScrapeConfig, { type: "http" | "prometheus" | "promql" }> {
  return !!scrape && (scrape.type === "http" || scrape.type === "prometheus" || scrape.type === "promql");
}

/**
 * Re-attach each metric's signal after an editor that only knows about `expr`,
 * `unit` and `agg` has rewritten the mapping. Dropping `from` would silently move
 * every metric onto the default signal and change what the service measures.
 */
export function withTelemetrySources(
  previous: TelemetryMapping,
  next: MetricMapping,
): TelemetryMapping {
  const out: TelemetryMapping = {};
  for (const [key, def] of Object.entries(next)) {
    out[key] = { ...def, from: previous[key]?.from ?? "traces" };
  }
  return out;
}

/** Same shape as ScrapeConfig, but accepts the bare-string mapping form on write. */
export type ScrapeConfigInput =
  // the probe fills its own mapping when none is sent
  | (Omit<Extract<ScrapeConfig, { type: "http" }>, "mapping"> & { mapping?: MetricMappingInput })
  | (Omit<Extract<ScrapeConfig, { type: "prometheus" }>, "mapping"> & { mapping: MetricMappingInput })
  | (Omit<Extract<ScrapeConfig, { type: "promql" }>, "mapping"> & { mapping: MetricMappingInput })
  | (Omit<Extract<ScrapeConfig, { type: "elasticsearch" }>, "mapping"> & {
      mapping: MetricMappingInput;
    })
  | Extract<ScrapeConfig, { type: "telemetry" }>
  // the model driver fills its own mapping when none is sent
  | (Omit<Extract<ScrapeConfig, { type: "model" }>, "mapping"> & { mapping?: MetricMappingInput });

export interface Slo {
  p95LatencyMs: number;
  errorRatePct: number;
  uptimePct: number;
}

// ─── Dashboard panels ─────────────────────────────────────────────────────────

export type PanelType = "line" | "area" | "bar" | "stat" | "gauge" | "table";
export const PANEL_TYPES: PanelType[] = ["line", "area", "bar", "stat", "gauge", "table"];

/** Named accents resolved against the theme by the panel renderer. */
export type PanelColor =
  | "primary"
  | "emerald"
  | "amber"
  | "red"
  | "violet"
  | "sky"
  | "pink"
  | "slate";
export const PANEL_COLORS: PanelColor[] = [
  "primary",
  "emerald",
  "amber",
  "red",
  "violet",
  "sky",
  "pink",
  "slate",
];

export const PANEL_GRID_COLUMNS = 12;
export const MAX_PANELS_PER_DASHBOARD = 40;

export interface PanelSeries {
  /** a key in the service's scrape.mapping */
  key: MetricKey;
  label?: string;
  color?: PanelColor;
}

export interface PanelThreshold {
  value: number;
  color: "emerald" | "amber" | "red";
}

/** Named distinctly from the dashboards module's `PanelLayout` — both are
 * re-exported from `lib/api`, and they are not the same grid. */
export interface PanelGridLayout {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PanelConfig {
  id: string;
  title: string;
  description?: string;
  type: PanelType;
  series: PanelSeries[];
  /** overrides the unit of the first mapped metric */
  unit?: MetricUnit;
  min?: number;
  max?: number;
  stacked: boolean;
  /** draw p50/p95/p99 from a percentile metric */
  percentiles: boolean;
  thresholds: PanelThreshold[];
  layout: PanelGridLayout;
}

export interface DashboardConfig {
  panels: PanelConfig[];
  defaultRange: ObserveRange;
  refreshSeconds: number | null;
  /** template this dashboard was seeded from — provenance only, not a live link */
  templateId: string | null;
}

export const EMPTY_DASHBOARD: DashboardConfig = {
  panels: [],
  defaultRange: "1h",
  refreshSeconds: null,
  templateId: null,
};

// ─── Templates ────────────────────────────────────────────────────────────────

export type TemplateCategory =
  | "application"
  | "infrastructure"
  | "database"
  | "messaging"
  | "web"
  | "probe"
  | "logs";

export type TemplateAuth =
  | { type: "basic"; username: string; secretHint: string }
  | { type: "bearer"; secretHint: string };

export interface ObserveTemplateSummary {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  /** every shipped template targets something external — telemetry services come
   * from promoting a detection, which builds its own mapping */
  driver: EditableScrapeDriver;
  requires: string;
  urlHint: string;
  /** a target URL determined except for the caller's own identifiers, written as
   * `<placeholder>` — prefilled into the form, where a leftover `<…>` blocks the save */
  urlTemplate?: string;
  /** the credential shape the endpoint wants, prefilled on apply; never a secret */
  auth?: TemplateAuth;
  metricCount: number;
  panelCount: number;
}

/** `POST /observe/services/test` — one scrape of the form's target, nothing stored. */
export interface ScrapeTestResult {
  ok: boolean;
  /** `reach`: nothing usable came back; `metrics`: the target answered and the mapping was evaluated */
  stage: "reach" | "metrics";
  target: { status: number; latencyMs: number; bytes?: number; contentType?: string | null } | null;
  error: { code: string; message: string } | null;
  /** series on an exposition page — the wrong URL tends to read 0 */
  seriesOnPage?: number;
  metrics: Array<{
    key: MetricKey;
    label?: string;
    /** `pending`: the series is there, but a rate/mean needs a second scrape */
    status: "ok" | "pending" | "missing";
    value?: number;
    points?: number;
  }>;
}

/** `POST /observe/services/browse` — the target's own catalog of metrics. */
export interface CatalogMetric {
  name: string;
  type: "counter" | "gauge" | "histogram" | "summary" | "untyped";
  help: string | null;
  /** label key → the distinct values seen, capped. Empty for a promql target. */
  labels: Record<string, string[]>;
  seriesCount: number;
  /** one value, so the scale is visible before the metric is mapped */
  sample: number | null;
  /** the expression to drop into a mapping row */
  suggested: string;
  unit: MetricUnit;
  /** every series reads the exporter's "statistic off" sentinel — charting it would lie */
  allSentinel?: boolean;
}

export interface MetricCatalog {
  source: "exposition" | "promql";
  target: { status: number; latencyMs: number; bytes?: number } | null;
  series: number;
  truncated: boolean;
  /** a promql target's label values are not enumerated — one call per metric name */
  labelsKnown: boolean;
  metrics: CatalogMetric[];
}

/** `POST /observe/services/evaluate` — one expression against the target, right now. */
export interface ExprEvaluation {
  ok: boolean;
  /** `pending`: the series is there, but a rate/mean needs a second reading */
  status: "ok" | "pending" | "missing" | "invalid";
  error: string | null;
  values: Array<{ value: number; labels: Record<string, string> }>;
  matched: number;
}

/** Drivers whose target carries a metric catalog to browse. */
export const BROWSABLE_DRIVERS = ["prometheus", "promql"] as const;

export interface ObserveTemplate extends Omit<ObserveTemplateSummary, "metricCount" | "panelCount"> {
  intervalSeconds: number;
  slo: Slo;
  mapping: MetricMapping;
  panels: PanelConfig[];
  dashboard: DashboardConfig;
}

/** `null` marks a bucket the service was not scraped in — a gap, not a zero. */
export interface MetricSeriesPoint {
  time: string;
  value: number | null;
  p50?: number | null;
  p95?: number | null;
  p99?: number | null;
}

export interface MetricsBatchResponse {
  range: ObserveRange;
  step: number;
  /** definition of each requested key, so a panel can label/format without a second call */
  metrics: MetricMapping;
  series: Record<MetricKey, MetricSeriesPoint[]>;
}

export interface MonitoredService {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  env: ObserveEnvironment;
  team: string | null;
  scrape: ScrapeConfig;
  slo: Slo;
  dashboard: DashboardConfig;
  retentionDays: number;
  enabled: boolean;
  status: string;
  lastScrapeStatus: string | null;
  lastScrapeAt: string | null;
  lastScrapeError: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMonitoredServiceInput {
  name: string;
  env: ObserveEnvironment;
  team?: string | null;
  scrape: ScrapeConfigInput;
  slo: Slo;
  dashboard?: DashboardConfig;
  retentionDays?: number;
  enabled?: boolean;
}

export type UpdateMonitoredServiceInput = Partial<CreateMonitoredServiceInput>;

export const observe = {
  services: {
    list: (query?: ListQuery) => get<Page<MonitoredService>>("/services", { query }),
    get: (id: string) => get<MonitoredService>(`/services/${id}`),
    create: (body: CreateMonitoredServiceInput) => post<MonitoredService>("/services", { body }),
    update: (id: string, body: UpdateMonitoredServiceInput) =>
      patch<MonitoredService>(`/services/${id}`, { body }),
    remove: (id: string) => del<void>(`/services/${id}`),
    summary: (id: string, query?: { range?: ObserveRange }) =>
      get<Record<string, unknown>>(`/services/${id}/summary`, { query }),
    metrics: (id: string, metric: MetricKey, query?: { range?: ObserveRange; step?: number }) =>
      get<{
        metric: MetricKey;
        range: string;
        step: number;
        points: unknown[];
        definition: MetricDef | null;
      }>(`/services/${id}/metrics/${metric}`, { query }),
    /** One request per dashboard render instead of one per panel series.
     * Omit `keys` to read every mapped metric (capped server-side at 20). */
    metricsBatch: (
      id: string,
      query?: { keys?: MetricKey[]; range?: ObserveRange; step?: number },
    ) =>
      get<MetricsBatchResponse>(`/services/${id}/metrics`, {
        query: {
          ...(query?.keys?.length ? { keys: query.keys.join(",") } : {}),
          ...(query?.range ? { range: query.range } : {}),
          ...(query?.step ? { step: query.step } : {}),
        },
      }),
    events: (id: string, query?: { range?: ObserveRange }) =>
      get<{ range: string; items: unknown[] }>(`/services/${id}/events`, { query }),
    /** Test connection: scrape once and evaluate the mapping, storing nothing. `serviceId`
     * lets an edit reuse the vaulted credential when the secret field is left blank. */
    test: (body: { scrape: ScrapeConfigInput; serviceId?: string }) =>
      post<ScrapeTestResult>("/services/test", { body }),
    /** The target's metric catalog — what it exposes, so a mapping is picked rather
     * than typed. Nothing stored; same editor gate and SSRF guard as `test`. */
    browse: (body: { scrape: ScrapeConfigInput; serviceId?: string }) =>
      post<MetricCatalog>("/services/browse", { body }),
    /** Evaluate ONE expression against the target now. A `rate()` reads `pending` the
     * first time and answers with a number on a second call. */
    evaluate: (body: { scrape: ScrapeConfigInput; expr: string; serviceId?: string }) =>
      post<ExprEvaluation>("/services/evaluate", { body }),
    /** Replace mapping + panels from a template, keeping target, auth and SLO. */
    applyTemplate: (id: string, templateId: string) =>
      post<MonitoredService>(`/services/${id}/apply-template`, { body: { templateId } }),
  },
  templates: {
    list: () => get<{ items: ObserveTemplateSummary[] }>("/observe/templates"),
    get: (templateId: string) => get<ObserveTemplate>(`/observe/templates/${templateId}`),
  },
  overview: () => get<Record<string, unknown>>("/overview"),
  topologyGraph: () => get<Record<string, unknown>>("/topology/graph"),
};
