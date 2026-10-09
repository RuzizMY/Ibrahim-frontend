// PLAN_12 D0 — the analytics query model, the semantic layer and dataset joins.
//
// A chart never sends SQL. It sends an AnalyticsQuery naming semantic fields;
// the server resolves, compiles and executes it. Everything a chart may ask for
// is what `fields(datasetId)` returns.
import { get, post, patch, del } from "../client";

export type SemanticFieldKind = "dimension" | "metric";

export type SemanticAgg =
  | "sum"
  | "count"
  | "count_distinct"
  | "avg"
  | "min"
  | "max"
  | "median"
  | "percentile";

export type SemanticType =
  | "text"
  | "number"
  | "currency"
  | "percentage"
  | "date"
  | "datetime"
  | "boolean"
  | "geo"
  | "email"
  | "phone"
  | "id";

export type Granularity = "hour" | "day" | "week" | "month" | "quarter" | "year";

export type FilterOperator =
  | "equals"
  | "not_equals"
  | "in"
  | "not_in"
  | "contains"
  | "starts_with"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "between"
  | "is_null"
  | "is_not_null"
  | "relative_date";

export interface FieldFormat {
  currency?: string;
  decimals?: number;
  unit?: string;
  prefix?: string;
  suffix?: string;
  dateFormat?: string;
  compact?: boolean;
}

export interface SemanticField {
  /** null for a field derived from the dataset's own result rather than curated */
  id: string | null;
  datasetId: string;
  key: string;
  label: string;
  description: string;
  kind: SemanticFieldKind;
  expression: string;
  agg: SemanticAgg | null;
  percentile: number | null;
  semanticType: SemanticType;
  format: FieldFormat | null;
  sensitive: boolean;
  hidden: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  derived: boolean;
}

export interface CreateSemanticFieldInput {
  key: string;
  label: string;
  description?: string;
  kind: SemanticFieldKind;
  expression: string;
  agg?: SemanticAgg;
  percentile?: number;
  semanticType?: SemanticType;
  format?: FieldFormat | null;
  sensitive?: boolean;
  hidden?: boolean;
}

export type UpdateSemanticFieldInput = Partial<CreateSemanticFieldInput>;

/** `full` keeps the unmatched rows of both sides — what a reconciliation reads. */
export type DatasetJoinKind = "inner" | "left" | "full";

export interface DatasetJoin {
  id: string;
  datasetId: string;
  targetDatasetId: string;
  alias: string;
  kind: DatasetJoinKind;
  on: { left: string; right: string }[];
  createdAt: string;
}

export interface CreateJoinInput {
  targetDatasetId: string;
  alias: string;
  kind?: DatasetJoinKind;
  on: { left: string; right: string }[];
}

export interface AnalyticsFilter {
  field: string;
  operator: FilterOperator;
  value?: string | number | boolean | Array<string | number | boolean>;
}

export interface AnalyticsQuery {
  datasetId: string;
  dimensions?: { field: string; granularity?: Granularity; alias?: string }[];
  metrics?: { field: string; agg?: SemanticAgg; percentile?: number; alias?: string }[];
  filters?: AnalyticsFilter[];
  orderBy?: { key: string; direction: "asc" | "desc" }[];
  limit?: number;
  offset?: number;
  /** field is a date/datetime dimension; bounds are ISO or `now-7d` */
  timeRange?: { field: string; from?: string; to?: string };
  variables?: Record<string, unknown>;
}

export interface AnalyticsResultField {
  key: string;
  label: string;
  kind: SemanticFieldKind;
  semanticType: SemanticType;
  format: FieldFormat | null;
  agg?: SemanticAgg;
}

export interface AnalyticsResult {
  queryId: string;
  fields: AnalyticsResultField[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  elapsedMs: number;
  fromCache: boolean;
  /** preview only — the statement the server compiled */
  sql?: string;
}

// ── PLAN_12 D5 — row/column policies ────────────────────────────────────────

export type PolicySubjectType = "role" | "user" | "embed";

/** A value is either literal, or `{ claim }` read from a signed embed's token. */
export type PolicyValue =
  | string
  | number
  | boolean
  | Array<string | number | boolean>
  | { claim: string };

export interface PolicyFilter {
  field: string;
  operator: FilterOperator;
  value?: PolicyValue;
}

export interface DatasetPolicy {
  id: string;
  datasetId: string;
  name: string;
  subjectType: PolicySubjectType;
  subjectId: string;
  rowFilter: PolicyFilter[];
  maskedFields: string[];
  maskSensitive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePolicyInput {
  name?: string;
  subjectType: PolicySubjectType;
  subjectId: string;
  rowFilter?: PolicyFilter[];
  maskedFields?: string[];
  maskSensitive?: boolean;
}

export type UpdatePolicyInput = Partial<CreatePolicyInput>;

/** What the CURRENT caller's policies come to — the honest "why am I seeing less". */
export interface EffectivePolicy {
  restricted: boolean;
  policyCount: number;
  rowFilterCount: number;
  maskedFields: string[];
}

export interface PolicySimulation {
  restricted: boolean;
  policies: string[];
  rowFilter: AnalyticsFilter[];
  maskedFields: string[];
}

// ── PLAN_12 D6 — AI ─────────────────────────────────────────────────────────

export interface GeneratedDashboardProposal {
  dashboard: {
    name: string;
    description: string;
    pages: { id: string; name: string; order: number; panels: unknown[] }[];
    panels: unknown[];
    tags: string[];
    variables: unknown[];
    filters: unknown[];
    refreshInterval: number | null;
    timeRange: { type: "relative"; value: string };
  };
  /** what the server DROPPED from the model's answer, and why */
  warnings: string[];
  model: { id: string; name: string } | null;
  retried: boolean;
}

export type InsightKind = "observed" | "calculated" | "interpretation";

export interface InsightsResult {
  insights: { kind: InsightKind; text: string }[];
  rowCount: number;
  truncatedForPrompt: boolean;
  fields: AnalyticsResultField[];
  model: { id: string; name: string } | null;
}

export const analytics = {
  run: (query: AnalyticsQuery, ctx?: { dashboardId?: string; panelId?: string }) =>
    post<AnalyticsResult>("/analytics/query", { body: { query, ...ctx } }),
  preview: (query: AnalyticsQuery) =>
    post<AnalyticsResult>("/analytics/query/preview", { body: { query } }),

  fields: {
    list: (datasetId: string) => get<{ items: SemanticField[] }>(`/datasets/${datasetId}/fields`),
    create: (datasetId: string, body: CreateSemanticFieldInput) =>
      post<SemanticField>(`/datasets/${datasetId}/fields`, { body }),
    update: (datasetId: string, fieldId: string, body: UpdateSemanticFieldInput) =>
      patch<SemanticField>(`/datasets/${datasetId}/fields/${fieldId}`, { body }),
    remove: (datasetId: string, fieldId: string) =>
      del<void>(`/datasets/${datasetId}/fields/${fieldId}`),
    /** run the dataset once and write back the columns it actually returned */
    derive: (datasetId: string, body?: { overwrite?: boolean; variables?: Record<string, unknown> }) =>
      post<{ created: string[]; updated: string[]; items: SemanticField[] }>(
        `/datasets/${datasetId}/fields/derive`,
        { body: body ?? {} },
      ),
  },

  joins: {
    list: (datasetId: string) => get<{ items: DatasetJoin[] }>(`/datasets/${datasetId}/joins`),
    create: (datasetId: string, body: CreateJoinInput) =>
      post<DatasetJoin>(`/datasets/${datasetId}/joins`, { body }),
    remove: (datasetId: string, joinId: string) =>
      del<void>(`/datasets/${datasetId}/joins/${joinId}`),
  },

  /**
   * PLAN_12 D5 — who sees which rows and which columns. Listing and editing are
   * admin-only server-side; `effective` is what the current caller is subject
   * to, and is readable by anyone who can open the dataset.
   */
  policies: {
    list: (datasetId: string) => get<{ items: DatasetPolicy[] }>(`/datasets/${datasetId}/policies`),
    effective: (datasetId: string) => get<EffectivePolicy>(`/datasets/${datasetId}/policies/effective`),
    create: (datasetId: string, body: CreatePolicyInput) =>
      post<DatasetPolicy>(`/datasets/${datasetId}/policies`, { body }),
    update: (datasetId: string, policyId: string, body: UpdatePolicyInput) =>
      patch<DatasetPolicy>(`/datasets/${datasetId}/policies/${policyId}`, { body }),
    remove: (datasetId: string, policyId: string) =>
      del<void>(`/datasets/${datasetId}/policies/${policyId}`),
    /** "what would this subject see" — without logging in as them */
    simulate: (
      datasetId: string,
      body: { userId?: string; role?: string; embedId?: string; claims?: Record<string, unknown> },
    ) => post<PolicySimulation>(`/datasets/${datasetId}/policies/simulate`, { body }),
  },

  ai: {
    datasets: () => get<{ items: { id: string; label: string }[] }>("/analytics/ai/datasets"),
    generateDashboard: (body: { datasetId: string; prompt: string; modelId?: string }) =>
      post<GeneratedDashboardProposal>("/analytics/ai/generate-dashboard", { body }),
    insights: (body: { query: AnalyticsQuery; question?: string; modelId?: string }) =>
      post<InsightsResult>("/analytics/ai/insights", { body }),
  },
};
