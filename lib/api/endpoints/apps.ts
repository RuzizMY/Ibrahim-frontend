// App marketplace: catalog, DDL preview, install / list / upgrade / uninstall.
import { get, post, request } from "../client";
import type { ListQuery, Page } from "../types";

export interface AppEndpointParam {
  name: string;
  in: "query" | "path" | "body";
  type?: "string" | "number" | "boolean";
  required?: boolean;
}

// A route the app seeds on install, served at /x/<schema>/<path>.
export interface AppEndpoint {
  method: string;
  path: string; // relative to the app, e.g. "accounts/:id"
  summary: string;
  mode: "read" | "write";
  params: AppEndpointParam[];
}

export interface CatalogApp {
  id: string;
  name: string;
  description: string;
  category: string;
  version: string;
  tables: unknown[];
  endpoints?: AppEndpoint[]; // absent on older catalog payloads
}

export interface AppInstall {
  id: string;
  appId: string;
  appVersion: string;
  dataSourceId: string;
  dataSourceName: string;
  schemaName: string;
  status: "installing" | "installed" | "failed" | "removed";
  error: string | null;
  installedAt: string | null;
  createdAt: string;
}

export const apps = {
  catalog: () => get<{ apps: CatalogApp[] }>("/apps/catalog"),
  ddl: (appId: string, query?: { dialect?: "postgresql" | "mysql"; schema?: string }) =>
    get<{ appId: string; dialect: string; schema: string; statements: string[]; sql: string }>(
      `/apps/catalog/${appId}/ddl`,
      { query },
    ),
  install: (body: { appId: string; dataSourceId: string; schemaName: string }) =>
    post<AppInstall & { installId: string; jobId: string | null }>("/apps/install", { body }),
  installs: {
    list: (query?: ListQuery & { status?: AppInstall["status"] }) =>
      get<Page<AppInstall>>("/apps/installs", { query }),
    get: (id: string) => get<AppInstall>(`/apps/installs/${id}`),
    // DELETE carries an optional { dropSchema } body, so use request directly.
    uninstall: (id: string, body?: { dropSchema?: boolean }) =>
      request<{ id: string; status: "removed"; dropSchema: boolean }>(`/apps/installs/${id}`, {
        method: "DELETE",
        body: body ?? {},
      }),
    upgrade: (id: string) =>
      post<{
        upgraded: boolean;
        fromVersion: string;
        toVersion: string;
        additions: unknown[];
        applied?: unknown;
      }>(`/apps/installs/${id}/upgrade`),
  },
};
