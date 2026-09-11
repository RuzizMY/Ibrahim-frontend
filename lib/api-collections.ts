import type { ExtractRule } from "./api-variables";

// ─── Types ────────────────────────────────────────────────────────────────

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Request-level auth. Superset of Postman's common types. */
export type RequestAuth =
  | { type: "none" }
  | { type: "bearer"; token?: string }
  | { type: "basic"; username?: string; password?: string }
  | { type: "apiKey"; key?: string; value?: string; in?: "header" | "query" }
  | { type: "oauth2"; accessToken?: string; tokenUrl?: string; clientId?: string; clientSecret?: string; scope?: string };

export type AuthType = RequestAuth["type"];

export interface KeyValue {
  key: string;
  value: string;
  description?: string;
  enabled: boolean;
}

export interface RequestBody {
  /**
   * `form-data` is multipart, `x-www-form-urlencoded` is the classic key=value
   * pairs — the same distinction Postman draws, and the two go on the wire
   * differently, so they are two modes rather than one guess.
   */
  mode: "none" | "json" | "form-data" | "x-www-form-urlencoded" | "raw";
  content: string;
  /**
   * form modes only — the rows the editor shows, disabled ones included. The
   * payload is built from these at send time; `content` keeps the urlencoded
   * serialization so the body is still readable as text.
   */
  form?: KeyValue[];
}

export interface MockResponse {
  status: number;
  statusText: string;
  time: number;
  size: string;
  body: string;
  headers: { key: string; value: string }[];
}

// ─── Endpoint (published API) config ──────────────────────────────────────

export interface SqlApiConfig {
  datasourceId: string;
  query: string;
}

export interface EndpointAuthConfig {
  mode: "none" | "jwt" | "keycloak";
  jwtAlgorithm?: "HS256" | "RS256" | "ES256";
  jwtSecret?: string;
  jwtIssuer?: string;
  jwtAudience?: string;
  keycloakUrl?: string;
  keycloakRealm?: string;
  keycloakClientId?: string;
  keycloakRole?: string;
}

export interface EndpointCacheConfig {
  enabled: boolean;
  ttlSeconds: number;
  strategy: "in-memory" | "redis";
  varyByQuery: boolean;
  varyByAuth: boolean;
}

export interface EndpointCorsConfig {
  origins: string; // one per line, or *
  methods: HttpMethod[];
  headers: string;
  credentials: boolean;
  maxAgeSeconds: number;
}

export interface EndpointDeployment {
  status: "not-deployed" | "deploying" | "deployed";
  environment: "production" | "staging";
  url?: string;
  deployedAt?: string;
}

export interface EndpointConfig {
  auth: EndpointAuthConfig;
  cache: EndpointCacheConfig;
  cors: EndpointCorsConfig;
  deployment: EndpointDeployment;
}

export function defaultEndpointConfig(): EndpointConfig {
  return {
    auth: { mode: "none", jwtAlgorithm: "HS256" },
    cache: { enabled: false, ttlSeconds: 60, strategy: "in-memory", varyByQuery: true, varyByAuth: false },
    cors: { origins: "*", methods: ["GET"], headers: "Content-Type, Authorization", credentials: false, maxAgeSeconds: 3600 },
    deployment: { status: "not-deployed", environment: "production" },
  };
}

export interface ApiRequest {
  id: string;
  type: "request";
  method: HttpMethod;
  name: string;
  url: string;
  params: KeyValue[];
  headers: KeyValue[];
  body: RequestBody;
  auth: RequestAuth;
  mockResponse: MockResponse;
  /** Rules that pull values out of the response into variables (Postman "post-response"). */
  postResponse?: ExtractRule[];
  /** "http" (default) = plain request; "sql" = API generated from SQL query */
  source?: "http" | "sql";
  sql?: SqlApiConfig;
  endpoint?: EndpointConfig;
}

export interface ApiFolder {
  id: string;
  type: "folder";
  name: string;
  requests: ApiRequest[];
}

export type CollectionItem = ApiFolder | ApiRequest;

export interface ApiCollection {
  id: string;
  name: string;
  items: CollectionItem[];
}

// ─── Method helpers ────────────────────────────────────────────────────────

export const METHOD_COLOR: Record<HttpMethod, string> = {
  GET: "text-emerald-400",
  POST: "text-amber-400",
  PUT: "text-sky-400",
  PATCH: "text-violet-400",
  DELETE: "text-rose-400",
};

export const METHOD_BG: Record<HttpMethod, string> = {
  GET: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25",
  POST: "bg-amber-500/10 text-amber-400 border-amber-500/25",
  PUT: "bg-sky-500/10 text-sky-400 border-sky-500/25",
  PATCH: "bg-violet-500/10 text-violet-400 border-violet-500/25",
  DELETE: "bg-rose-500/10 text-rose-400 border-rose-500/25",
};

export const METHOD_SHORT: Record<HttpMethod, string> = {
  GET: "GET",
  POST: "POST",
  PUT: "PUT",
  PATCH: "PAT",
  DELETE: "DEL",
};

// ─── Lookup helper ─────────────────────────────────────────────────────────

export function findRequestBreadcrumb(
  requestId: string,
  collections: ApiCollection[]
): { collection: string; folder?: string } | null {
  for (const col of collections) {
    for (const item of col.items) {
      if (item.type === "request" && item.id === requestId) {
        return { collection: col.name };
      }
      if (item.type === "folder") {
        for (const req of item.requests) {
          if (req.id === requestId) {
            return { collection: col.name, folder: item.name };
          }
        }
      }
    }
  }
  return null;
}

// ─── Factory helpers ───────────────────────────────────────────────────────

export function defaultMockResponse(body?: string): MockResponse {
  return {
    status: 200,
    statusText: "OK",
    time: 84,
    size: "256 B",
    body: body ?? JSON.stringify({ message: "OK" }, null, 2),
    headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
  };
}

export function newApiRequest(partial: Partial<ApiRequest> & { id: string; name: string }): ApiRequest {
  return {
    type: "request",
    method: "GET",
    url: "{{base_url}}/v1/",
    params: [],
    headers: [],
    body: { mode: "none", content: "" },
    auth: { type: "none" },
    mockResponse: defaultMockResponse(),
    ...partial,
  };
}

// ─── Postman collection (v2.x) import ─────────────────────────────────────

interface PostmanItem {
  name?: string;
  item?: PostmanItem[];
  request?: {
    method?: string;
    url?: string | { raw?: string; query?: { key?: string; value?: string }[] };
    header?: { key?: string; value?: string; disabled?: boolean }[];
    body?: { mode?: string; raw?: string };
    auth?: { type?: string; bearer?: { key?: string; value?: string }[] };
  };
}

const VALID_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

function postmanItemToRequest(item: PostmanItem, idPrefix: string, index: number): ApiRequest {
  const req = item.request ?? {};
  const rawMethod = (req.method ?? "GET").toUpperCase();
  const method = (VALID_METHODS as string[]).includes(rawMethod) ? (rawMethod as HttpMethod) : "GET";
  const url = typeof req.url === "string" ? req.url : req.url?.raw ?? "";
  const params: KeyValue[] =
    typeof req.url === "object" && req.url?.query
      ? req.url.query.map((q) => ({ key: q.key ?? "", value: q.value ?? "", enabled: true }))
      : [];
  const headers: KeyValue[] = (req.header ?? []).map((h) => ({
    key: h.key ?? "",
    value: h.value ?? "",
    enabled: !h.disabled,
  }));
  const bearer = req.auth?.type === "bearer" ? req.auth.bearer?.find((b) => b.key === "token")?.value : undefined;
  return newApiRequest({
    id: `${idPrefix}-req-${index}`,
    name: item.name ?? `Request ${index + 1}`,
    method,
    url,
    params,
    headers,
    body:
      req.body?.mode === "raw" && req.body.raw
        ? { mode: "json", content: req.body.raw }
        : { mode: "none", content: "" },
    auth: bearer ? { type: "bearer", token: bearer } : { type: "none" },
  });
}

function flattenPostmanRequests(items: PostmanItem[], idPrefix: string): ApiRequest[] {
  const out: ApiRequest[] = [];
  items.forEach((it, i) => {
    if (it.item) out.push(...flattenPostmanRequests(it.item, `${idPrefix}-${i}`));
    else if (it.request) out.push(postmanItemToRequest(it, idPrefix, i));
  });
  return out;
}

/** Parse Postman collection JSON (v2.x). Returns null when shape unrecognized. */
export function parsePostmanCollection(raw: string, id: string): ApiCollection | null {
  let json: { info?: { name?: string }; item?: PostmanItem[] };
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!json || !Array.isArray(json.item)) return null;

  const items: CollectionItem[] = json.item.map((it, i) => {
    if (it.item) {
      // top-level folder — deeper nesting flattened into it
      const folder: ApiFolder = {
        id: `${id}-fld-${i}`,
        type: "folder",
        name: it.name ?? `Folder ${i + 1}`,
        requests: flattenPostmanRequests(it.item, `${id}-fld-${i}`),
      };
      return folder;
    }
    return postmanItemToRequest(it, id, i);
  });

  return { id, name: json.info?.name ?? "Imported Collection", items };
}

// ─── Mock data ─────────────────────────────────────────────────────────────

export const apiCollections: ApiCollection[] = [
  {
    id: "col-generated",
    name: "Generated APIs",
    items: [
      newApiRequest({
        id: "req-sql-top-users",
        name: "Top Users (SQL)",
        method: "GET",
        url: "https://api.ibrahim.dev/v1/generated/top-users",
        source: "sql",
        sql: {
          datasourceId: "pg-analytics",
          query:
            "SELECT u.id, u.name, u.email, COUNT(t.id) AS tx_count\nFROM users u\nJOIN transactions t ON t.user_id = u.id\nWHERE t.created_at > now() - interval '{{days}} days'\nGROUP BY u.id, u.name, u.email\nORDER BY tx_count DESC\nLIMIT {{limit}};",
        },
        endpoint: {
          auth: { mode: "jwt", jwtAlgorithm: "HS256", jwtSecret: "{{jwt_secret}}", jwtIssuer: "ibrahim.dev", jwtAudience: "api" },
          cache: { enabled: true, ttlSeconds: 300, strategy: "redis", varyByQuery: true, varyByAuth: false },
          cors: { origins: "https://app.example.com", methods: ["GET"], headers: "Content-Type, Authorization", credentials: true, maxAgeSeconds: 3600 },
          deployment: { status: "deployed", environment: "production", url: "https://api.ibrahim.dev/v1/generated/top-users", deployedAt: "2026-06-28T14:20:00Z" },
        },
        mockResponse: defaultMockResponse(
          JSON.stringify(
            {
              data: [
                { id: 42, name: "Alice Chen", email: "alice@example.com", tx_count: 182 },
                { id: 7, name: "Bob Martinez", email: "bob@example.com", tx_count: 141 },
              ],
              cached: true,
              ttl_remaining: 212,
            },
            null,
            2
          )
        ),
      }),
    ],
  },
  {
    id: "col-core-api",
    name: "Core API",
    items: [
      {
        id: "fld-auth",
        type: "folder",
        name: "Auth",
        requests: [
          {
            id: "req-auth-login",
            type: "request",
            method: "POST",
            name: "Login",
            url: "{{base_url}}/v1/auth/login",
            params: [],
            headers: [{ key: "Content-Type", value: "application/json", enabled: true }],
            body: { mode: "json", content: JSON.stringify({ email: "alice@example.com", password: "••••••••" }, null, 2) },
            auth: { type: "none" },
            mockResponse: {
              status: 200, statusText: "OK", time: 142, size: "428 B",
              body: JSON.stringify({ token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0MiIsInJvbGUiOiJhZG1pbiJ9.sig", refresh_token: "rt_9f8e7d6c5b4a", expires_in: 3600, user: { id: 42, email: "alice@example.com", role: "admin" } }, null, 2),
              headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }, { key: "X-Request-Id", value: "req_a1b2c3d4e5" }, { key: "Cache-Control", value: "no-cache, no-store" }],
            },
          },
          {
            id: "req-auth-me",
            type: "request",
            method: "GET",
            name: "Get Current User",
            url: "{{base_url}}/v1/auth/me",
            params: [],
            headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }],
            body: { mode: "none", content: "" },
            auth: { type: "bearer", token: "{{token}}" },
            mockResponse: {
              status: 200, statusText: "OK", time: 38, size: "312 B",
              body: JSON.stringify({ id: 42, email: "alice@example.com", name: "Alice Chen", role: "admin", created_at: "2024-01-15T10:30:00Z", last_login: "2026-04-12T08:22:00Z" }, null, 2),
              headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }, { key: "X-Request-Id", value: "req_b2c3d4e5f6" }],
            },
          },
          {
            id: "req-auth-refresh",
            type: "request",
            method: "POST",
            name: "Refresh Token",
            url: "{{base_url}}/v1/auth/refresh",
            params: [],
            headers: [{ key: "Content-Type", value: "application/json", enabled: true }],
            body: { mode: "json", content: JSON.stringify({ refresh_token: "rt_9f8e7d6c5b4a" }, null, 2) },
            auth: { type: "none" },
            mockResponse: {
              status: 200, statusText: "OK", time: 65, size: "286 B",
              body: JSON.stringify({ token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.newtoken.xyz789", expires_in: 3600 }, null, 2),
              headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
            },
          },
          {
            id: "req-auth-logout",
            type: "request",
            method: "DELETE",
            name: "Logout",
            url: "{{base_url}}/v1/auth/logout",
            params: [],
            headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }],
            body: { mode: "none", content: "" },
            auth: { type: "bearer", token: "{{token}}" },
            mockResponse: {
              status: 204, statusText: "No Content", time: 28, size: "0 B",
              body: "",
              headers: [{ key: "X-Request-Id", value: "req_c3d4e5f6g7" }],
            },
          },
        ],
      },
      {
        id: "fld-users",
        type: "folder",
        name: "Users",
        requests: [
          {
            id: "req-users-list",
            type: "request",
            method: "GET",
            name: "List Users",
            url: "{{base_url}}/v1/users",
            params: [{ key: "page", value: "1", enabled: true }, { key: "limit", value: "20", enabled: true }, { key: "sort", value: "created_at", enabled: true }],
            headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }],
            body: { mode: "none", content: "" },
            auth: { type: "bearer", token: "{{token}}" },
            mockResponse: {
              status: 200, statusText: "OK", time: 87, size: "2.4 KB",
              body: JSON.stringify({ data: [{ id: 1, name: "Alice Chen", email: "alice@example.com", role: "admin", status: "active", created_at: "2024-01-15T10:30:00Z" }, { id: 2, name: "Bob Martinez", email: "bob@example.com", role: "user", status: "active", created_at: "2024-02-20T14:15:00Z" }, { id: 3, name: "Carol Williams", email: "carol@example.com", role: "user", status: "inactive", created_at: "2024-03-05T09:00:00Z" }], total: 18472, page: 1, limit: 20, pages: 924 }, null, 2),
              headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }, { key: "X-Total-Count", value: "18472" }],
            },
          },
          {
            id: "req-users-create",
            type: "request",
            method: "POST",
            name: "Create User",
            url: "{{base_url}}/v1/users",
            params: [],
            headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }, { key: "Content-Type", value: "application/json", enabled: true }],
            body: { mode: "json", content: JSON.stringify({ name: "New User", email: "newuser@example.com", role: "user" }, null, 2) },
            auth: { type: "bearer", token: "{{token}}" },
            mockResponse: {
              status: 201, statusText: "Created", time: 112, size: "342 B",
              body: JSON.stringify({ id: 18473, name: "New User", email: "newuser@example.com", role: "user", status: "active", created_at: "2026-04-12T09:00:00Z" }, null, 2),
              headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }, { key: "Location", value: "/v1/users/18473" }],
            },
          },
          {
            id: "req-users-get",
            type: "request",
            method: "GET",
            name: "Get User by ID",
            url: "{{base_url}}/v1/users/:id",
            params: [{ key: "id", value: "42", enabled: true }],
            headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }],
            body: { mode: "none", content: "" },
            auth: { type: "bearer", token: "{{token}}" },
            mockResponse: {
              status: 200, statusText: "OK", time: 41, size: "298 B",
              body: JSON.stringify({ id: 42, name: "Alice Chen", email: "alice@example.com", role: "admin", status: "active", created_at: "2024-01-15T10:30:00Z", last_login: "2026-04-12T08:22:00Z" }, null, 2),
              headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
            },
          },
          {
            id: "req-users-update",
            type: "request",
            method: "PUT",
            name: "Update User",
            url: "{{base_url}}/v1/users/:id",
            params: [],
            headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }, { key: "Content-Type", value: "application/json", enabled: true }],
            body: { mode: "json", content: JSON.stringify({ name: "Alice Chen Updated", role: "moderator" }, null, 2) },
            auth: { type: "bearer", token: "{{token}}" },
            mockResponse: {
              status: 200, statusText: "OK", time: 78, size: "310 B",
              body: JSON.stringify({ id: 42, name: "Alice Chen Updated", email: "alice@example.com", role: "moderator", status: "active", updated_at: "2026-04-12T09:05:00Z" }, null, 2),
              headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
            },
          },
          {
            id: "req-users-delete",
            type: "request",
            method: "DELETE",
            name: "Delete User",
            url: "{{base_url}}/v1/users/:id",
            params: [],
            headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }],
            body: { mode: "none", content: "" },
            auth: { type: "bearer", token: "{{token}}" },
            mockResponse: {
              status: 200, statusText: "OK", time: 94, size: "128 B",
              body: JSON.stringify({ deleted: true, id: 42 }, null, 2),
              headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
            },
          },
        ],
      },
      {
        id: "req-health",
        type: "request",
        method: "GET",
        name: "Health Check",
        url: "{{base_url}}/v1/health",
        params: [],
        headers: [],
        body: { mode: "none", content: "" },
        auth: { type: "none" },
        mockResponse: {
          status: 200, statusText: "OK", time: 12, size: "186 B",
          body: JSON.stringify({ status: "healthy", version: "2.4.1", uptime_days: 14.3, services: { database: "ok", cache: "ok", queue: "ok" } }, null, 2),
          headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }, { key: "X-Version", value: "2.4.1" }],
        },
      },
    ],
  },
  {
    id: "col-webhooks",
    name: "Webhooks",
    items: [
      {
        id: "req-webhooks-register",
        type: "request",
        method: "POST",
        name: "Register Webhook",
        url: "{{base_url}}/v1/webhooks",
        params: [],
        headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }, { key: "Content-Type", value: "application/json", enabled: true }],
        body: { mode: "json", content: JSON.stringify({ url: "https://your-server.com/webhooks/receive", events: ["user.created", "payment.completed", "alert.triggered"], secret: "wh_secret_abc123" }, null, 2) },
        auth: { type: "bearer", token: "{{token}}" },
        mockResponse: {
          status: 201, statusText: "Created", time: 156, size: "412 B",
          body: JSON.stringify({ id: "wh_a1b2c3d4", url: "https://your-server.com/webhooks/receive", events: ["user.created", "payment.completed", "alert.triggered"], active: true, created_at: "2026-04-12T09:10:00Z" }, null, 2),
          headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
        },
      },
      {
        id: "req-webhooks-list",
        type: "request",
        method: "GET",
        name: "List Webhooks",
        url: "{{base_url}}/v1/webhooks",
        params: [],
        headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }],
        body: { mode: "none", content: "" },
        auth: { type: "bearer", token: "{{token}}" },
        mockResponse: {
          status: 200, statusText: "OK", time: 54, size: "890 B",
          body: JSON.stringify({ data: [{ id: "wh_a1b2c3d4", url: "https://your-server.com/webhooks/receive", events: ["user.created"], active: true }, { id: "wh_e5f6g7h8", url: "https://notify.slack.com/t/abc/...", events: ["alert.triggered"], active: true }], total: 2 }, null, 2),
          headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
        },
      },
      {
        id: "req-webhooks-test",
        type: "request",
        method: "POST",
        name: "Test Webhook",
        url: "{{base_url}}/v1/webhooks/:id/test",
        params: [],
        headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }],
        body: { mode: "none", content: "" },
        auth: { type: "bearer", token: "{{token}}" },
        mockResponse: {
          status: 200, statusText: "OK", time: 312, size: "198 B",
          body: JSON.stringify({ delivered: true, status: 200, duration_ms: 248 }, null, 2),
          headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
        },
      },
      {
        id: "req-webhooks-delete",
        type: "request",
        method: "DELETE",
        name: "Remove Webhook",
        url: "{{base_url}}/v1/webhooks/:id",
        params: [],
        headers: [{ key: "Authorization", value: "Bearer {{token}}", enabled: true }],
        body: { mode: "none", content: "" },
        auth: { type: "bearer", token: "{{token}}" },
        mockResponse: {
          status: 200, statusText: "OK", time: 67, size: "68 B",
          body: JSON.stringify({ deleted: true }, null, 2),
          headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
        },
      },
    ],
  },
  {
    id: "col-metrics",
    name: "Metrics API",
    items: [
      {
        id: "req-metrics-all",
        type: "request",
        method: "GET",
        name: "Get All Metrics",
        url: "https://metrics.external.io/v1/metrics",
        params: [{ key: "from", value: "now-1h", enabled: true }, { key: "to", value: "now", enabled: true }, { key: "resolution", value: "1m", enabled: true }],
        headers: [{ key: "Authorization", value: "Bearer {{external_token}}", enabled: true }, { key: "Accept", value: "application/json", enabled: true }],
        body: { mode: "none", content: "" },
        auth: { type: "bearer", token: "{{external_token}}" },
        mockResponse: {
          status: 200, statusText: "OK", time: 189, size: "3.1 KB",
          body: JSON.stringify({ metrics: [{ name: "cpu.usage", value: 42.1, unit: "percent", timestamp: "2026-04-12T09:00:00Z" }, { name: "memory.used", value: 85.4, unit: "percent", timestamp: "2026-04-12T09:00:00Z" }, { name: "requests.rate", value: 1240, unit: "req/s", timestamp: "2026-04-12T09:00:00Z" }], from: "2026-04-12T08:00:00Z", to: "2026-04-12T09:00:00Z" }, null, 2),
          headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }, { key: "X-RateLimit-Remaining", value: "498" }],
        },
      },
      {
        id: "req-metrics-health",
        type: "request",
        method: "GET",
        name: "Metrics Health",
        url: "https://metrics.external.io/v1/health",
        params: [],
        headers: [{ key: "Authorization", value: "Bearer {{external_token}}", enabled: true }],
        body: { mode: "none", content: "" },
        auth: { type: "bearer", token: "{{external_token}}" },
        mockResponse: {
          status: 200, statusText: "OK", time: 11, size: "92 B",
          body: JSON.stringify({ status: "ok", latency_ms: 11, region: "us-east-1" }, null, 2),
          headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
        },
      },
      {
        id: "req-metrics-nodes",
        type: "request",
        method: "GET",
        name: "Node Statistics",
        url: "https://metrics.external.io/v1/nodes",
        params: [{ key: "include_offline", value: "false", enabled: true }],
        headers: [{ key: "Authorization", value: "Bearer {{external_token}}", enabled: true }],
        body: { mode: "none", content: "" },
        auth: { type: "bearer", token: "{{external_token}}" },
        mockResponse: {
          status: 200, statusText: "OK", time: 77, size: "1.8 KB",
          body: JSON.stringify({ nodes: [{ id: "node-1", hostname: "prod-01.internal", status: "online", cpu: 38, memory: 72 }, { id: "node-2", hostname: "prod-02.internal", status: "online", cpu: 51, memory: 68 }, { id: "node-3", hostname: "prod-03.internal", status: "degraded", cpu: 92, memory: 94 }], total: 3, online: 2, offline: 0, degraded: 1 }, null, 2),
          headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }],
        },
      },
    ],
  },
];
