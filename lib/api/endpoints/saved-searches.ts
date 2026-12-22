// Saved-search CRUD for Elasticsearch sources.
import { get, post, patch, del } from "../client";
import type { ListQuery, Page } from "../types";

export type QueryLanguage = "kql" | "lucene" | "dsl";

export interface SearchFilter {
  field: string;
  value: string | number | boolean;
  negate?: boolean;
}

export type SavedSearchTimeRange =
  | { type: "relative"; value: "15m" | "1h" | "6h" | "24h" | "7d" }
  | { type: "absolute"; from: string; to: string };

export interface SavedSearch {
  id: string;
  workspaceId: string;
  name: string;
  sourceId: string;
  indexPattern: string;
  queryLanguage: QueryLanguage;
  queryText: string;
  filters: SearchFilter[];
  columns: string[];
  timeField: string;
  timeRange: SavedSearchTimeRange;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSavedSearchInput {
  name: string;
  sourceId: string;
  indexPattern: string;
  queryLanguage: QueryLanguage;
  queryText?: string;
  filters?: SearchFilter[];
  columns?: string[];
  timeField?: string;
  timeRange: SavedSearchTimeRange;
}

export type UpdateSavedSearchInput = Partial<CreateSavedSearchInput>;

export const savedSearches = {
  list: (query?: ListQuery & { sourceId?: string }) =>
    get<Page<SavedSearch>>("/saved-searches", { query }),
  get: (id: string) => get<SavedSearch>(`/saved-searches/${id}`),
  create: (body: CreateSavedSearchInput) => post<SavedSearch>("/saved-searches", { body }),
  update: (id: string, body: UpdateSavedSearchInput) =>
    patch<SavedSearch>(`/saved-searches/${id}`, { body }),
  remove: (id: string) => del<void>(`/saved-searches/${id}`),
};
