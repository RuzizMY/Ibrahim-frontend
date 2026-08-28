// Visualization (chart config) CRUD + rendered data.
import { get, post, patch, del } from "../client";
import type { FieldTimeRange, ListQuery, Page } from "../types";

export type VizType =
  | "line"
  | "area"
  | "bar"
  | "stacked-bar"
  | "pie"
  | "donut"
  | "scatter"
  | "radar"
  | "radial"
  | "treemap"
  | "funnel"
  | "heatmap"
  | "graph";

export type QueryMode = "dataset" | "custom";
export type CompareMode = "overlay" | "side-by-side" | "normalized";

export interface GraphConfig {
  sourceKey: string;
  targetKey: string;
  labelKey?: string;
  valueKey?: string;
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
}

export type UpdateVisualizationInput = Partial<CreateVisualizationInput>;

export interface VizData {
  fields: unknown[];
  rows: unknown[];
}

export const visualizations = {
  list: (query?: ListQuery) => get<Page<Visualization>>("/visualizations", { query }),
  get: (id: string) => get<Visualization>(`/visualizations/${id}`),
  create: (body: CreateVisualizationInput) => post<Visualization>("/visualizations", { body }),
  update: (id: string, body: UpdateVisualizationInput) =>
    patch<Visualization>(`/visualizations/${id}`, { body }),
  remove: (id: string) => del<void>(`/visualizations/${id}`),
  data: (id: string, body?: { variables?: Record<string, unknown>; timeRange?: FieldTimeRange }) =>
    post<VizData>(`/visualizations/${id}/data`, { body: body ?? {} }),
};
