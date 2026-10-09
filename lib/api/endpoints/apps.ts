// App marketplace: catalog, DDL preview, install / list / upgrade / uninstall.
import { get, post, request } from "../client";
import type { ListQuery, Page } from "../types";
import type { Source } from "./data-sources";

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

export interface AppInstallOption {
  kind: "fleet_agent" | "docker_compose" | "helm" | "source" | "managed_external";
  label: string;
  url?: string;
  notes?: string;
}

export interface CatalogApp {
  id: string;
  name: string;
  description: string;
  category: string;
  version: string;
  tables: unknown[];
  endpoints?: AppEndpoint[]; // absent on older catalog payloads
  installOptions?: AppInstallOption[];
}

// ─── Apache Fineract server (CORE_BANKING.md) ───────────────────────────────
// Installs the Fineract server itself — separate from the staging-schema install.

export interface FineractStackOptions {
  dbEngine: "mariadb" | "postgresql";
  port: number;
  imageTag: string;
  timezone?: string;
}

export interface FineractManualBundle {
  installDir: string;
  files: { path: string; content: string; mode: string }[];
  commands: string[];
  apiBasePath: string;
  defaultCredentials: { username: string; password: string };
  requirements: string[];
}

export interface FineractDeployInput extends FineractStackOptions {
  nodeId: string;
  publicHost?: string;
  connectorName?: string;
  approvedBy?: string;
}

export interface FineractDeployResult {
  commandId: string;
  baseUrl: string;
  dataSource: Source;
  warnings: string[];
}

export interface FineractHealth {
  ready: boolean;
  /** UP | starting | blocked (egress allow-list) | http_<code> | unconfigured */
  status: string;
  error: string | null;
}

// ─── Container stacks ───────────────────────────────────────────────────────
// Compose bundles (Debezium + Kafka, PostgreSQL, Redis) installed on a fleet
// node that has Docker and nothing else. The catalog is served, never duplicated.

export type StackOptionValue = string | number | boolean;

/**
 * WHERE a stack runs. `kubernetes` is the production path and is listed first;
 * `docker` is one server with a compose file and no promise of availability.
 */
export type StackTarget = "kubernetes" | "docker";

export interface StackOption {
  key: string;
  label: string;
  type: "port" | "tag" | "boolean" | "host" | "name" | "int" | "optional-name";
  default: StackOptionValue;
  help: string | null;
  min: number | null;
  max: number | null;
  /** which targets ask this question */
  targets: StackTarget[];
  /** read once when the data is first created — a running install cannot change it */
  initOnly: boolean;
}

export interface Stack {
  id: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  homepageUrl: string;
  docsUrl: string;
  minMemoryMb: number;
  /** in the order a picker should offer them */
  targets: StackTarget[];
  options: StackOption[];
  /** labels of the passwords an install generates */
  secrets: string[];
  /**
   * Configuration the operator writes — Debezium Server's `application.properties`.
   * `template` is a starting point with CHANGE_ME placeholders; the filled file
   * goes to the target and is never stored by the platform.
   */
  files: { key: string; label: string; help: string; template: string }[];
  nextSteps: string[];
  kubernetes: {
    /** installed once per cluster, shared, never removed with a stack */
    operator: { title: string; chart: string; version: string; namespace: string } | null;
    nextSteps: string[];
  } | null;
}

export interface StackEndpoint {
  label: string;
  protocol: "http" | "tcp" | "postgresql" | "redis" | "kafka";
  port: number;
  /** null while the stack is bound to loopback */
  url: string | null;
  localUrl: string;
}

export interface StackServiceState {
  service: string;
  state: string;
  health: string;
  status: string;
}

export interface StackInstall {
  id: string;
  stackId: string;
  stackName: string;
  target: StackTarget;
  nodeId: string | null;
  clusterId: string | null;
  /** kubernetes only — the namespace the stack owns */
  namespace: string | null;
  name: string;
  options: Record<string, StackOptionValue>;
  host: string | null;
  /** the LAST RECORDED reading, not a live one — refresh asks the host */
  status: "installing" | "running" | "degraded" | "failed";
  services: StackServiceState[];
  error: string | null;
  endpoints: StackEndpoint[];
  checkedAt: string | null;
  createdAt: string;
}

/** Only what changes: an option or file left out keeps what the install has. */
export interface StackReconfigureInput {
  options?: Record<string, StackOptionValue>;
  files?: Record<string, string>;
  approvedBy?: string;
}

export interface StackReconfigureResult {
  install: StackInstall;
  commandId: string;
  changed: string[];
  /** keys of the files that were replaced on the host */
  replacedFiles: string[];
  warnings: string[];
}

export interface StackManualBundle {
  installDir: string;
  files: { path: string; content: string; mode: string }[];
  commands: string[];
  endpoints: StackEndpoint[];
  requirements: string[];
  warnings: string[];
  nextSteps: string[];
}

export interface StackDeployInput {
  /** exactly one of these: a registered cluster, or a fleet node with Docker */
  clusterId?: string;
  nodeId?: string;
  options: Record<string, StackOptionValue>;
  /** operator-written files by key; required when the stack lists any */
  files?: Record<string, string>;
  publicHost?: string;
  approvedBy?: string;
}

export interface StackDeployResult {
  install: StackInstall;
  /** null on a cluster, where no agent command is involved */
  commandId: string | null;
  /** generated passwords by variable name — returned here and nowhere else */
  secrets: Record<string, string>;
  warnings: string[];
  nextSteps: string[];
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
  stacks: {
    catalog: () => get<{ stacks: Stack[] }>("/apps/stacks"),
    manual: (stackId: string, target: StackTarget, options: Record<string, StackOptionValue>) =>
      get<StackManualBundle>(`/apps/stacks/${stackId}/manual`, { query: { target, ...options } }),
    deploy: (stackId: string, body: StackDeployInput) =>
      post<StackDeployResult>(`/apps/stacks/${stackId}/deploy`, { body }),
    installs: () => get<{ items: StackInstall[] }>("/apps/stacks/installs"),
    refresh: (id: string, body?: { approvedBy?: string }) =>
      post<StackInstall>(`/apps/stacks/installs/${id}/refresh`, { body: body ?? {} }),
    reconfigure: (id: string, body: StackReconfigureInput) =>
      post<StackReconfigureResult>(`/apps/stacks/installs/${id}/reconfigure`, { body }),
    // DELETE carries a body, so use request directly.
    remove: (id: string, body?: { removeVolumes?: boolean; forget?: boolean; approvedBy?: string }) =>
      request<{ removed: true; commandId: string | null }>(`/apps/stacks/installs/${id}`, {
        method: "DELETE",
        body: body ?? {},
      }),
  },
  fineract: {
    manual: (query: FineractStackOptions) =>
      get<FineractManualBundle>("/apps/fineract/manual", { query: { ...query } }),
    deploy: (body: FineractDeployInput) => post<FineractDeployResult>("/apps/fineract/deploy", { body }),
    health: (dataSourceId: string) => get<FineractHealth>("/apps/fineract/health", { query: { dataSourceId } }),
  },
};
