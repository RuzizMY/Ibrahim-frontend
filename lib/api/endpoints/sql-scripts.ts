// Saved SQL scripts — the SQL console's library of previously written queries.
//
// A script is TEXT plus the connection it was last run against. It is not a
// saved search: `saved_searches` is Elasticsearch-shaped, and running a script
// is the same `api.query.sql.execute` call the console already makes, so there
// is no `execute` here.
import { get, post, patch, del } from "../client";
import type { ListQuery, Page } from "../types";

export interface SqlScript {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  sql: string;
  /** the connection it was written against — null once that source is gone */
  sourceId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSqlScriptInput {
  name: string;
  description?: string;
  sql?: string;
  sourceId?: string | null;
}

export type UpdateSqlScriptInput = Partial<CreateSqlScriptInput>;

export type ListSqlScriptsQuery = ListQuery & { sourceId?: string; q?: string };

export const sqlScripts = {
  list: (query?: ListSqlScriptsQuery) => get<Page<SqlScript>>("/sql-scripts", { query }),
  get: (id: string) => get<SqlScript>(`/sql-scripts/${id}`),
  create: (body: CreateSqlScriptInput) => post<SqlScript>("/sql-scripts", { body }),
  update: (id: string, body: UpdateSqlScriptInput) =>
    patch<SqlScript>(`/sql-scripts/${id}`, { body }),
  remove: (id: string) => del<void>(`/sql-scripts/${id}`),
};
