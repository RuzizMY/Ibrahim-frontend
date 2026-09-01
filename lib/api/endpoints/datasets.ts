// Datasets bound to tabular sources.
import { get, post, patch, del } from "../client";
import type { ListQuery, Page } from "../types";

export interface DatasetField {
  key: string;
  label: string;
  kind: "dimension" | "metric";
}

export interface Dataset {
  id: string;
  workspaceId: string;
  label: string;
  sourceId: string;
  query: string;
  fields: DatasetField[];
  cache: { ttlSeconds: number } | null;
  refreshedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDatasetInput {
  label: string;
  sourceId: string;
  query: string;
  fields?: DatasetField[];
  cache?: { ttlSeconds: number } | null;
}

export type UpdateDatasetInput = Partial<CreateDatasetInput>;

export interface DatasetResult {
  // The server derives these from the result columns when the dataset declares
  // none — which is what makes a preview enough to author a dataset's fields.
  fields: DatasetField[];
  rows: unknown[];
  elapsedMs?: number;
  fromCache?: boolean;
}

export const datasets = {
  list: (query?: ListQuery) => get<Page<Dataset>>("/datasets", { query }),
  get: (id: string) => get<Dataset>(`/datasets/${id}`),
  create: (body: CreateDatasetInput) => post<Dataset>("/datasets", { body }),
  update: (id: string, body: UpdateDatasetInput) => patch<Dataset>(`/datasets/${id}`, { body }),
  remove: (id: string) => del<void>(`/datasets/${id}`),
  preview: (body: { sourceId: string; query: string; variables?: Record<string, unknown> }) =>
    post<DatasetResult>("/datasets/preview", { body }),
  run: (id: string, body?: { variables?: Record<string, unknown> }) =>
    post<DatasetResult>(`/datasets/${id}/run`, { body: body ?? {} }),
};
