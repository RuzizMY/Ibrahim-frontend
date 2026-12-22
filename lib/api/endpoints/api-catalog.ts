// API catalog (PLAN_4): the normalized specification store and its live
// observability overlay. Specs are ingested once and read back as structured
// endpoints/schemas/events — never re-parsed in the browser.
import { get, post, patch, del } from "../client";
import type { ListQuery, Page, HttpMethod, RelativeRangeValue } from "../types";

export type SpecFormat = "openapi" | "asyncapi" | "graphql" | "protobuf" | "typespec";
export type ApiKind = "rest" | "graphql" | "async" | "grpc";
export type SpecSourceKind = "upload" | "url" | "git";

/** Which scraped metric labels carry the route/method for the overlay join. */
export interface MetricsBinding {
  pathLabels?: string[];
  methodLabels?: string[];
  statusLabels?: string[];
}

export interface CatalogApi {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: ApiKind;
  /** monitored service this API's docs overlay metrics from */
  observeServiceId: string | null;
  currentVersionId: string | null;
  tags: string[];
  metricsBinding: MetricsBinding;
  createdAt: string;
  updatedAt: string;
}

export interface SpecVersion {
  id: string;
  apiId: string;
  /** `info.version` — a label, not an identity: revisions may repeat it */
  version: string;
  format: SpecFormat;
  /** dialect version inside the format: "3.0.3", "2.0" */
  specVersion: string | null;
  sourceKind: SpecSourceKind;
  source: Record<string, unknown>;
  rawFormat: "json" | "yaml" | "text";
  sha256: string;
  sizeBytes: number;
  title: string | null;
  description: string | null;
  servers: string[];
  securitySchemes: Record<string, unknown>;
  warnings: string[];
  isCurrent: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ParameterLocation = "path" | "query" | "header" | "cookie";

export interface CatalogParameter {
  name: string;
  in: ParameterLocation;
  required: boolean;
  deprecated: boolean;
  description?: string;
  schema?: unknown;
  example?: unknown;
}

export interface CatalogBody {
  contentType: string;
  required: boolean;
  schema?: unknown;
  example?: unknown;
}

export interface CatalogResponse {
  status: string;
  description?: string;
  contentType?: string;
  schema?: unknown;
  example?: unknown;
  headers?: Record<string, unknown>;
}

export interface CatalogEndpoint {
  id: string;
  apiId: string;
  specVersionId: string;
  method: HttpMethod;
  /** template form as written in the spec: "/users/{id}" */
  path: string;
  operationId: string | null;
  summary: string | null;
  description: string | null;
  tags: string[];
  deprecated: boolean;
  parameters: CatalogParameter[];
  requestBody: CatalogBody[];
  responses: CatalogResponse[];
  security: unknown[];
  servers: string[];
}

export interface CatalogSchema {
  id: string;
  apiId: string;
  specVersionId: string;
  name: string;
  /** "#/components/schemas/User" — the cross-link target */
  ref: string;
  kind: string;
  description: string | null;
  /** `$ref`s left intact so the explorer can link between models */
  definition: unknown;
  example: unknown;
}

export interface CatalogEvent {
  id: string;
  apiId: string;
  specVersionId: string;
  channel: string;
  operation: "publish" | "subscribe";
  messageName: string;
  summary: string | null;
  description: string | null;
  payload: unknown;
  bindings: unknown;
}

export type SpecSource =
  | { kind: "upload"; filename?: string; content: string }
  | { kind: "url"; url: string }
  | { kind: "git"; provider: "github" | "gitlab"; repo: string; path: string; ref?: string };

export interface ImportSpecInput {
  apiId?: string;
  name?: string;
  slug?: string;
  format?: SpecFormat;
  source: SpecSource;
  setCurrent?: boolean;
}

export interface ImportResult {
  api: CatalogApi;
  version: SpecVersion;
  apiCreated: boolean;
  /** the same bytes were already stored — nothing was rewritten */
  unchanged: boolean;
  counts: { endpoints: number; schemas: number; events: number };
  warnings: string[];
}

export interface CreateCatalogApiInput {
  name: string;
  slug?: string;
  description?: string;
  kind?: ApiKind;
  observeServiceId?: string | null;
  tags?: string[];
}

export interface UpdateCatalogApiInput {
  name?: string;
  description?: string | null;
  kind?: ApiKind;
  observeServiceId?: string | null;
  tags?: string[];
  metricsBinding?: MetricsBinding;
}

// ---- observability overlay (PLAN_4 P3) --------------------------------------

/**
 * How an operation is being measured. `deployed` = this workspace hosts it as an
 * `/x/*` endpoint (exact counts); `service` = scraped from the linked monitored
 * service (rates, not counts); `none` = no data source, render docs only.
 */
export type MetricSource = "deployed" | "service" | "none";

export interface EndpointMetrics {
  source: MetricSource;
  /** exact request count — `deployed` source only, otherwise null */
  requests: number | null;
  /** average requests/second — `service` source reports this instead of a count */
  requestRate: number | null;
  /** percent */
  errorRate: number | null;
  latencyMs: { p50: number | null; p95: number | null; p99: number | null } | null;
  /** percent of sampling buckets that saw traffic */
  availability: number | null;
}

export interface MetricWindow {
  range: RelativeRangeValue;
  from: string;
  to: string;
}

export interface EndpointOverlay {
  endpointId: string;
  method: HttpMethod;
  path: string;
  metrics: EndpointMetrics;
}

export interface OverlaySeriesPoint {
  time: string;
  /** null is a gap in coverage, never a measured zero — do not plot it as 0 */
  value: number | null;
  errors: number | null;
  p95: number | null;
}

export interface ApiOverlay {
  apiId: string;
  specVersionId: string;
  window: MetricWindow;
  serviceId: string | null;
  serviceName: string | null;
  coverage: { deployed: number; service: number; none: number; total: number };
  endpoints: EndpointOverlay[];
  /** route labels carrying traffic that no documented operation matches */
  undocumented: { path: string; samples: number }[];
}

export interface EndpointOverlayDetail extends EndpointOverlay {
  window: MetricWindow;
  /** histogram bucket width in seconds */
  step: number;
  series: OverlaySeriesPoint[];
  statusCodes: { status: number; count: number }[];
}

export interface OverlayQuery {
  range?: RelativeRangeValue;
  /** spec version id, or "current" */
  version?: string;
}

interface ChildQuery extends ListQuery {
  version?: string;
}

interface ChildPage<T> extends Page<T> {
  specVersionId: string;
}

export const apiCatalog = {
  apis: {
    list: (query?: ListQuery) => get<Page<CatalogApi>>("/catalog/apis", { query }),
    /** `ref` is a slug or an id. */
    get: (ref: string) =>
      get<CatalogApi & { currentVersion: SpecVersion | null }>(`/catalog/apis/${ref}`),
    create: (body: CreateCatalogApiInput) => post<CatalogApi>("/catalog/apis", { body }),
    update: (id: string, body: UpdateCatalogApiInput) =>
      patch<CatalogApi>(`/catalog/apis/${id}`, { body }),
    remove: (id: string) => del<void>(`/catalog/apis/${id}`),
  },

  /** Parse a specification and store it as a revision. */
  import: (body: ImportSpecInput) => post<ImportResult>("/catalog/apis/import", { body }),

  /** Re-fetch a url/git revision from its source. */
  resync: (id: string, version?: string) =>
    post<{
      version: SpecVersion;
      unchanged: boolean;
      counts: ImportResult["counts"];
      warnings: string[];
    }>(`/catalog/apis/${id}/resync`, { body: { version } }),

  versions: {
    list: (ref: string, query?: ListQuery) =>
      get<{ items: SpecVersion[] }>(`/catalog/apis/${ref}/versions`, { query }),
    get: (id: string) => get<SpecVersion>(`/catalog/versions/${id}`),
    /** The untouched source document — JSON or YAML, returned as text. */
    raw: (id: string) => get<string>(`/catalog/versions/${id}/raw`, { parse: "text" }),
    promote: (id: string) => post<SpecVersion>(`/catalog/versions/${id}/promote`),
    remove: (id: string) => del<void>(`/catalog/versions/${id}`),
  },

  endpoints: {
    list: (ref: string, query?: ChildQuery) =>
      get<ChildPage<CatalogEndpoint>>(`/catalog/apis/${ref}/endpoints`, { query }),
    get: (id: string) => get<CatalogEndpoint>(`/catalog/endpoints/${id}`),
    metrics: (id: string, query?: OverlayQuery) =>
      get<EndpointOverlayDetail>(`/catalog/endpoints/${id}/metrics`, { query }),
  },

  schemas: {
    list: (ref: string, query?: ChildQuery) =>
      get<ChildPage<CatalogSchema>>(`/catalog/apis/${ref}/schemas`, { query }),
    get: (id: string) => get<CatalogSchema>(`/catalog/schemas/${id}`),
  },

  events: {
    list: (ref: string, query?: ChildQuery) =>
      get<ChildPage<CatalogEvent>>(`/catalog/apis/${ref}/events`, { query }),
  },

  /** Live overlay for every documented operation of one revision. */
  metrics: (ref: string, query?: OverlayQuery) =>
    get<ApiOverlay>(`/catalog/apis/${ref}/metrics`, { query }),
};
