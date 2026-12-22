// Visualization (chart config) CRUD + rendered data.
import { get, post, patch, del } from "../client";
import type { FieldTimeRange, ListQuery, Page } from "../types";

// PLAN_12 D2 — the registry's types live in lib/viz-types so the renderer and
// the API client cannot drift; this module re-exports them under the names the
// endpoint layer has always used.
export type { VizType } from "@/lib/viz-types";
import type { VizPanelConfig, VizType } from "@/lib/viz-types";
export type { VizPanelConfig };

/** `static` — a text/image/divider/iframe panel that resolves no data at all. */
export type QueryMode = "dataset" | "custom" | "static";
export type CompareMode = "overlay" | "side-by-side" | "normalized";

export interface GraphConfig {
  sourceKey: string;
  targetKey: string;
  labelKey?: string;
  valueKey?: string;
}

export type SemanticAggName =
  | "sum"
  | "count"
  | "count_distinct"
  | "avg"
  | "min"
  | "max"
  | "median"
  | "percentile";

export type GranularityName = "hour" | "day" | "week" | "month" | "quarter" | "year";

/**
 * PLAN_12 D2 — the D0 analytics model a visualization carries, minus its
 * datasetId (the field beside it). Present ⇒ the server plans and aggregates in
 * the database; absent ⇒ the legacy path of charting the dataset's raw result.
 */
export interface VizQueryModel {
  dimensions?: { field: string; granularity?: GranularityName; alias?: string }[];
  metrics?: { field: string; agg?: SemanticAggName; percentile?: number; alias?: string }[];
  filters?: {
    field: string;
    operator: string;
    value?: string | number | boolean | Array<string | number | boolean>;
  }[];
  orderBy?: { key: string; direction: "asc" | "desc" }[];
  limit?: number;
  offset?: number;
  timeRange?: { field: string; from?: string; to?: string };
}

/** Paging/sort a caller may apply to a panel that carries a query model. */
export interface VizPageRequest {
  limit?: number;
  offset?: number;
  orderBy?: { key: string; direction: "asc" | "desc" }[];
}

export interface Visualization {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  type: VizType;
  queryMode: QueryMode;
  datasetId: string | null;
  sourceId: string | null;
  customQuery: string | null;
  xKey: string;
  seriesKeys: string[];
  compare: CompareMode;
  graph: GraphConfig | null;
  /** §11 presentation — how it is drawn */
  config: VizPanelConfig;
  /** the D0 query model — what it asks; null ⇒ the dataset's raw result */
  query: VizQueryModel | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVisualizationInput {
  name: string;
  description?: string;
  type: VizType;
  queryMode: QueryMode;
  datasetId?: string;
  sourceId?: string;
  customQuery?: string;
  xKey?: string;
  seriesKeys?: string[];
  compare?: CompareMode;
  graph?: GraphConfig | null;
  config?: VizPanelConfig;
  query?: VizQueryModel | null;
}

export type UpdateVisualizationInput = Partial<CreateVisualizationInput>;

export interface VizData {
  fields: unknown[];
  rows: unknown[];
  elapsedMs?: number;
  /** present only when a query model ran — the D0 executor's own numbers */
  rowCount?: number;
  truncated?: boolean;
  fromCache?: boolean;
}

export const visualizations = {
  list: (query?: ListQuery) => get<Page<Visualization>>("/visualizations", { query }),
  get: (id: string) => get<Visualization>(`/visualizations/${id}`),
  create: (body: CreateVisualizationInput) => post<Visualization>("/visualizations", { body }),
  update: (id: string, body: UpdateVisualizationInput) =>
    patch<Visualization>(`/visualizations/${id}`, { body }),
  remove: (id: string) => del<void>(`/visualizations/${id}`),
  data: (
    id: string,
    body?: { variables?: Record<string, unknown>; timeRange?: FieldTimeRange; page?: VizPageRequest },
  ) => post<VizData>(`/visualizations/${id}/data`, { body: body ?? {} }),
};
