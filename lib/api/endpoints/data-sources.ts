// Data source connector CRUD, connection testing, and schema introspection.
import { get, post, patch, del } from "../client";
import type { ConnectorType, ListQuery, Page, PingResult, SourceStatus } from "../types";

/** Masked secret map: plaintext is never serialized. */
export type MaskedSecrets = Record<string, { set: boolean; secretId?: string }>;

/** PATCH semantics: absent = keep, null = clear, string = replace. */
export type SecretWrites = Record<string, string | null>;

export interface Source {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  type: ConnectorType;
  category: string;
  status: SourceStatus;
  statusMessage: string | null;
  lastCheckedAt: string | null;
  config: Record<string, unknown>;
  secrets: MaskedSecrets;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSourceInput {
  slug: string;
  name: string;
  type: ConnectorType;
  config?: Record<string, unknown>;
  secrets?: SecretWrites;
}

export interface UpdateSourceInput {
  slug?: string;
  name?: string;
  config?: Record<string, unknown>;
  secrets?: SecretWrites;
}

export interface SourceHealth {
  status: SourceStatus;
  statusMessage: string | null;
  lastCheckedAt: string | null;
}

export const dataSources = {
  list: (query?: ListQuery & { type?: string; status?: SourceStatus }) =>
    get<Page<Source>>("/data-sources", { query }),
  get: (id: string) => get<Source>(`/data-sources/${id}`),
  create: (body: CreateSourceInput) => post<Source>("/data-sources", { body }),
  update: (id: string, body: UpdateSourceInput) =>
    patch<Source>(`/data-sources/${id}`, { body }),
  remove: (id: string) => del<void>(`/data-sources/${id}`),

  /** Test a persisted source (updates its stored health). */
  test: (id: string) => post<PingResult>(`/data-sources/${id}/test`),
  /** Pre-save test — nothing persisted. */
  testConfig: (body: {
    type: ConnectorType;
    config?: Record<string, unknown>;
    secrets?: Record<string, string>;
  }) => post<PingResult>("/data-sources/test", { body }),
  status: (id: string) => get<SourceHealth>(`/data-sources/${id}/status`),

  /** Notification connectors only — actually delivers a message. */
  sendTestMessage: (
    id: string,
    body?: { to?: string; subject?: string; message?: string },
  ) => post<PingResult>(`/data-sources/${id}/test-message`, { body: body ?? {} }),

  // Introspection ------------------------------------------------------------
  esIndices: (id: string) => get<{ items: string[] }>(`/data-sources/${id}/es/indices`),
  // The driver's own spelling — read it through `lib/sql-introspect.ts`, which
  // is tolerant of how each one names a column.
  sqlSchemas: (id: string) => get<{ items: unknown[] }>(`/data-sources/${id}/sql/schemas`),
  sqlTable: (id: string, schema: string, table: string) =>
    get<{ columns?: unknown[] }>(
      `/data-sources/${id}/sql/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}`,
    ),
  mongoCollections: (id: string) =>
    get<{ items: unknown[] }>(`/data-sources/${id}/mongo/collections`),
};
