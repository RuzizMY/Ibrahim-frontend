// API Builder: collections + items, sending saved requests, deployed runtime endpoints.
import { get, post, patch, put, del } from "../client";
import type { HttpMethod, ListQuery, Page } from "../types";

export interface KeyValue {
  name: string;
  value: string;
  enabled?: boolean;
}

/** Request-level auth persisted on a collection item. */
export type ItemAuth =
  | { type: "none" }
  | { type: "bearer"; token: string }
  | { type: "basic"; username: string; password: string }
  | { type: "apiKey"; key: string; value: string; in: "header" | "query" }
  | { type: "oauth2"; accessToken?: string; tokenUrl?: string; clientId?: string; clientSecret?: string; scope?: string };

/** Post-response extraction rule (writes a response value into a variable). */
export interface ItemExtractRule {
  varName: string;
  scope: "global" | "collection" | "environment";
  path: string;
}

export type CollectionItem =
  | {
      type: "http";
      id: string;
      name: string;
      method: HttpMethod;
      url?: string;
      headers?: KeyValue[];
      query?: KeyValue[];
      body?: string;
      /** How the editor composed the body; absent on items stored before it existed. */
      bodyMode?: "none" | "json" | "form-data" | "x-www-form-urlencoded" | "raw";
      /** form modes — the rows behind the serialized body, disabled ones included. */
      bodyForm?: KeyValue[];
      auth?: ItemAuth;
      postResponse?: ItemExtractRule[];
    }
  | {
      type: "sql";
      id: string;
      name: string;
      datasourceId: string;
      query?: string;
      params?: Record<string, string | number | boolean>;
    }
  | { type: "folder"; id: string; name: string; children: CollectionItem[] };

export interface CollectionVariable {
  key: string;
  value: string;
  secret?: boolean;
  enabled?: boolean;
}

export interface ApiCollection {
  id: string;
  workspaceId: string;
  name: string;
  items: CollectionItem[];
  /** Collection-scoped variables. */
  variables?: CollectionVariable[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionShare {
  collectionId: string;
  /** Members the collection is shared with. */
  members: { userId: string; email: string; access: "view" | "edit" }[];
  /** Optional public read-only link token. */
  linkToken: string | null;
}

// ── Environments & variables ────────────────────────────────────────────────

export interface EnvVariable {
  key: string;
  value: string;
  secret?: boolean;
  enabled?: boolean;
}

export interface ApiEnvironmentDto {
  id: string;
  workspaceId: string;
  name: string;
  values: EnvVariable[];
  createdAt: string;
  updatedAt: string;
}

/** A send with nothing saved behind it — the whole request travels in the body. */
export interface AdhocSendInput {
  method: HttpMethod;
  url: string;
  headers?: KeyValue[];
  query?: KeyValue[];
  body?: string;
  auth?: ItemAuth;
  /** Left to the server to substitute; the caller may resolve them instead. */
  variables?: Record<string, string>;
  timeoutMs?: number;
}

/** What both send paths answer with. */
export interface SendResult {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  elapsedMs: number;
  sizeBytes: number;
}

/** Overrides sent alongside a request so the server executes the resolved call. */
export interface SendOverrides {
  /**
   * The method the editor is showing. Omitted, the server uses the stored one —
   * which is what a method changed but not yet saved used to fall back to.
   */
  method?: HttpMethod;
  url?: string;
  headers?: KeyValue[];
  query?: KeyValue[];
  body?: string;
  auth?: ItemAuth;
}

// ── Mock servers (canned-response endpoints) ────────────────────────────────

export type MockBodyType = "json" | "text" | "html" | "xml" | "raw" | "file";

/** One input a mock route declares. */
export interface MockParamDto {
  name: string;
  in: "query" | "path" | "header" | "cookie";
  type?: "string" | "number" | "integer" | "boolean";
  required?: boolean;
  example?: string;
}

export type MockRequestBodyType = "none" | "json" | "form-data" | "x-www-form-urlencoded" | "raw" | "xml";

export interface MockBodyFieldDto {
  name: string;
  type?: "string" | "number" | "integer" | "boolean" | "array" | "object" | "file";
  required?: boolean;
  example?: string;
}

/** What a mock route accepts — echoable from the response body, optionally validated. */
export interface MockRequestDto {
  params?: MockParamDto[];
  bodyType?: MockRequestBodyType;
  fields?: MockBodyFieldDto[];
  example?: string;
  validate?: boolean;
  /** With `validate`: 415 when the body arrives as another content type. */
  strictContentType?: boolean;
}

export interface MockRouteDto {
  id: string;
  name: string;
  method: HttpMethod;
  path: string;
  status: number;
  delayMs?: number;
  bodyType: MockBodyType;
  body: string;
  fileName?: string;
  contentType?: string;
  headers?: KeyValue[];
  enabled?: boolean;
  request?: MockRequestDto;
}

export interface MockServerDto {
  id: string;
  workspaceId: string;
  name: string;
  baseUrl: string;
  routes: MockRouteDto[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type EndpointMethod = HttpMethod;

export interface EndpointParam {
  name: string;
  /**
   * `body` reads a named field of the parsed body — JSON, multipart and
   * x-www-form-urlencoded all present fields, so one source covers every shape
   * a client sends. `body_raw` binds the whole unparsed body (text, XML, any
   * unrecognized content type). `query` / `path` read the URL.
   */
  in: "query" | "path" | "body" | "body_raw";
  type?: "string" | "number" | "boolean";
  required?: boolean;
}

export interface EndpointSource {
  kind: "sql";
  datasourceId: string;
  query: string;
  params?: EndpointParam[];
}

export type EndpointAuth =
  | { mode: "none" }
  | {
      mode: "jwt";
      algorithm: "HS256" | "RS256" | "ES256";
      issuer?: string;
      audience?: string;
      secret?: string | { set: true };
      jwksUrl?: string;
    }
  | { mode: "keycloak"; url: string; realm: string; clientId: string; requiredRole?: string };

export interface EndpointCache {
  enabled?: boolean;
  ttlSeconds?: number;
  strategy?: "in-memory" | "redis";
  varyByQuery?: boolean;
  varyByAuth?: boolean;
}

export interface EndpointCors {
  origins?: string[];
  methods?: HttpMethod[];
  headers?: string[];
  credentials?: boolean;
  maxAgeSeconds?: number;
}

export interface RuntimeEndpoint {
  id: string;
  workspaceId: string;
  requestId: string | null;
  path: string;
  method: EndpointMethod;
  source: EndpointSource;
  auth: EndpointAuth;
  cache: EndpointCache;
  cors: EndpointCors;
  environment: "production" | "staging";
  status: string;
  rateLimitRps: number;
  url: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeployEndpointInput {
  requestId?: string;
  path: string;
  method: EndpointMethod;
  source: EndpointSource;
  auth?: EndpointAuth;
  cache?: EndpointCache;
  cors?: EndpointCors;
  environment?: "production" | "staging";
  rateLimitRps?: number;
}

export const apiBuilder = {
  collections: {
    list: (query?: ListQuery) => get<Page<ApiCollection>>("/api-collections", { query }),
    get: (id: string) => get<ApiCollection>(`/api-collections/${id}`),
    create: (body: { name: string; items?: CollectionItem[] }) =>
      post<ApiCollection>("/api-collections", { body }),
    rename: (id: string, body: { name: string }) => patch<ApiCollection>(`/api-collections/${id}`, { body }),
    remove: (id: string) => del<void>(`/api-collections/${id}`),
    putItems: (id: string, body: { items: CollectionItem[] }) =>
      put<ApiCollection>(`/api-collections/${id}/items`, { body }),
    setVariables: (id: string, body: { variables: CollectionVariable[] }) =>
      put<ApiCollection>(`/api-collections/${id}/variables`, { body }),
    import: (body: { format: "postman"; data: Record<string, unknown> }) =>
      post<ApiCollection>("/api-collections/import", { body }),
    share: (id: string, body: { email?: string; access?: "view" | "edit"; link?: boolean }) =>
      post<CollectionShare>(`/api-collections/${id}/share`, { body }),
    getShare: (id: string) => get<CollectionShare>(`/api-collections/${id}/share`),
    unshare: (id: string, userId: string) => del<CollectionShare>(`/api-collections/${id}/share/${userId}`),
  },
  environments: {
    list: () => get<Page<ApiEnvironmentDto>>("/api-environments"),
    create: (body: { name: string; values?: EnvVariable[] }) => post<ApiEnvironmentDto>("/api-environments", { body }),
    update: (id: string, body: { name?: string; values?: EnvVariable[] }) =>
      patch<ApiEnvironmentDto>(`/api-environments/${id}`, { body }),
    remove: (id: string) => del<void>(`/api-environments/${id}`),
  },
  mocks: {
    list: (query?: ListQuery) => get<Page<MockServerDto>>("/mock-servers", { query }),
    get: (id: string) => get<MockServerDto>(`/mock-servers/${id}`),
    create: (body: { name: string; routes?: MockRouteDto[] }) => post<MockServerDto>("/mock-servers", { body }),
    update: (id: string, body: { name?: string }) => patch<MockServerDto>(`/mock-servers/${id}`, { body }),
    remove: (id: string) => del<void>(`/mock-servers/${id}`),
    putRoutes: (id: string, body: { routes: MockRouteDto[] }) => put<MockServerDto>(`/mock-servers/${id}/routes`, { body }),
    importOpenApi: (body: { format: "openapi"; data: Record<string, unknown> }) =>
      post<MockServerDto>("/mock-servers/import", { body }),
  },
  requests: {
    send: (
      id: string,
      body?: {
        params?: Record<string, string | number | boolean>;
        timeoutMs?: number;
        /** Resolved variables the server substitutes into the stored request. */
        variables?: Record<string, string>;
        /** Fully-resolved overrides (url/headers/query/body/auth) applied over the stored request. */
        overrides?: SendOverrides;
        /** Environment id the caller resolved against (audit / cache vary). */
        environmentId?: string;
      },
    ) => post<unknown>(`/api-requests/${id}/send`, { body: body ?? {} }),
    /**
     * Send a request that is not stored anywhere (the API catalog's "Try it").
     * Same server-side path as a saved send — SSRF guard included — so trying a
     * documented operation never has to write it into a collection first.
     */
    sendAdhoc: (body: AdhocSendInput) => post<SendResult>("/api-requests/send", { body }),
  },
  endpoints: {
    list: (query?: ListQuery) => get<Page<RuntimeEndpoint>>("/endpoints", { query }),
    get: (id: string) => get<RuntimeEndpoint>(`/endpoints/${id}`),
    deploy: (body: DeployEndpointInput) => post<RuntimeEndpoint>("/endpoints", { body }),
    update: (id: string, body: Partial<DeployEndpointInput>) =>
      patch<RuntimeEndpoint>(`/endpoints/${id}`, { body }),
    undeploy: (id: string) => post<RuntimeEndpoint>(`/endpoints/${id}/undeploy`),
    stats: (id: string) =>
      get<{ requests24h: number; p95Ms: number; cacheHitPct: number; errors: number }>(
        `/endpoints/${id}/stats`,
      ),
  },
};
