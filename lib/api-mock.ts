// Mock API servers — user-defined URL paths that return a canned response
// (JSON / text / HTML / XML / raw / file). Configured in the builder and,
// once the backend lands, served at runtime under `/m/*` (see API_IBRAHIM.md,
// "API Builder — Mock Servers"). Persisted client-side today so it works
// against the mock backend.

"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  defaultEndpointConfig,
  type ApiRequest,
  type EndpointConfig,
  type HttpMethod,
  type KeyValue,
  type SqlApiConfig,
} from "./api-collections";

export type MockBodyType = "json" | "text" | "html" | "xml" | "raw" | "file";

/**
 * How a route answers. `static` returns the canned body below; `sql` runs a real
 * query against a connected data source and can be published to the gateway —
 * the SQL API builder lives here rather than on its own page.
 */
export type MockRouteMode = "static" | "sql";

// ─── What a route ACCEPTS ────────────────────────────────────────────────────

/** Where a mock route reads a declared input from. */
export type MockParamIn = "query" | "path" | "header";

export interface MockParam {
  name: string;
  in: MockParamIn;
  required: boolean;
  /** Used by the preview, and sent as the sample value in the generated curl. */
  example: string;
}

/** How a caller is expected to send a body — the shapes a real client sends. */
export type MockRequestBodyType = "none" | "json" | "form-data" | "x-www-form-urlencoded" | "raw" | "xml";

export interface MockBodyField {
  name: string;
  required: boolean;
  example: string;
}

export interface MockRequestSpec {
  params: MockParam[];
  bodyType: MockRequestBodyType;
  /** form-data / x-www-form-urlencoded (and named JSON fields): what to expect. */
  fields: MockBodyField[];
  /** json / raw / xml: an example payload. */
  example: string;
  /** Answer 400 when a required declared input is missing, instead of the canned body. */
  validate: boolean;
}

export function defaultRequestSpec(): MockRequestSpec {
  return { params: [], bodyType: "none", fields: [], example: "", validate: false };
}

/** A route with no declaration accepts anything and echoes nothing. */
export function routeRequest(r: MockRoute): MockRequestSpec {
  return r.request ?? defaultRequestSpec();
}

/**
 * Where a deployed SQL endpoint binds a parameter from. `body` reads a named
 * field of the parsed body — JSON, multipart and x-www-form-urlencoded all
 * present fields, so one source covers every shape; `body_raw` binds the whole
 * unparsed body.
 */
export type SqlParamIn = "query" | "path" | "body" | "body_raw";

export interface SqlParam {
  name: string;
  in: SqlParamIn;
  type: "string" | "number" | "boolean";
  required: boolean;
  /** Value used by "Test query" and by the generated curl — never deployed. */
  example: string;
}

export const SQL_PARAM_IN: { value: SqlParamIn; label: string }[] = [
  { value: "query", label: "Query string" },
  { value: "path", label: "Path" },
  { value: "body", label: "Body field" },
  { value: "body_raw", label: "Whole body" },
];

export const MOCK_REQUEST_BODY_TYPES: { value: MockRequestBodyType; label: string }[] = [
  { value: "none", label: "None" },
  { value: "json", label: "JSON" },
  { value: "form-data", label: "Form data" },
  { value: "x-www-form-urlencoded", label: "URL encoded" },
  { value: "raw", label: "Raw" },
  { value: "xml", label: "XML" },
];

export interface MockRoute {
  id: string;
  name: string;
  method: HttpMethod;
  /** Path only, e.g. `/api/users/:id`. Served relative to the server's base. */
  path: string;
  status: number;
  /** Artificial latency before responding. */
  delayMs: number;
  bodyType: MockBodyType;
  /** Response body. For `file`, a data: URL. */
  body: string;
  /** Original file name (file body type only). */
  fileName?: string;
  /** Explicit Content-Type; falls back to the body-type default. */
  contentType?: string;
  headers: KeyValue[];
  enabled: boolean;
  /** Absent = "static", so every route stored before SQL routes existed still reads. */
  mode?: MockRouteMode;
  /** sql mode only — the data source and query the endpoint is generated from. */
  sql?: SqlApiConfig;
  /** sql mode only — auth / cache / CORS / deployment policy for the published endpoint. */
  endpoint?: EndpointConfig;
  /** sql mode only — gateway URL once deployed. */
  deployedUrl?: string;
  /** sql mode only — id of the mirrored item in the "Generated APIs" collection. */
  requestId?: string;
  /** static mode — the inputs this route declares (absent = accepts anything). */
  request?: MockRequestSpec;
  /** sql mode — where each `{{param}}` in the query binds from. */
  sqlParams?: SqlParam[];
}

/** Names referenced as `:name` in a route path. */
export function pathParamNames(path: string): string[] {
  return [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]);
}

/** `{{param}}` placeholders in a SQL query, in first-seen order. */
export function sqlParamNames(query: string): string[] {
  const out: string[] = [];
  for (const m of query.matchAll(/\{\{(\w+)\}\}/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/**
 * Reconcile the declared params with the placeholders actually in the query:
 * keep what the user configured, add what appeared, drop what is gone. A name
 * that is also a `:path` segment defaults to a path param; on a GET the rest
 * default to the query string, otherwise to a body field.
 */
export function reconcileSqlParams(route: MockRoute): SqlParam[] {
  const names = sqlParamNames(route.sql?.query ?? "");
  const inPath = new Set(pathParamNames(route.path));
  const existing = route.sqlParams ?? [];
  return names.map(
    (name) =>
      existing.find((p) => p.name === name) ?? {
        name,
        in: inPath.has(name) ? "path" : route.method === "GET" ? "query" : "body",
        type: "string",
        required: false,
        example: "",
      },
  );
}

/**
 * Render `{{query.x}}` / `{{path.x}}` / `{{header.x}}` / `{{body.a.b}}` /
 * `{{rawBody}}` the way the `/m/*` runtime does, so the editor's preview shows
 * what a caller would actually receive. An unresolved reference renders empty —
 * the mock answers with a value or with nothing, never with its own template.
 */
export function renderMockBody(
  body: string,
  ctx: {
    query?: Record<string, string>;
    path?: Record<string, string>;
    header?: Record<string, string>;
    body?: Record<string, unknown>;
    rawBody?: string;
  },
): string {
  if (!body.includes("{{")) return body;
  return body.replace(
    /\{\{\s*(query|path|header|body|rawBody)(?:\.([A-Za-z0-9_.\-]+))?\s*\}\}/g,
    (_m, scope: string, key?: string) => {
      if (scope === "rawBody") return ctx.rawBody ?? "";
      if (!key) return "";
      if (scope === "body") {
        let cur: unknown = ctx.body ?? {};
        for (const part of key.split(".")) {
          if (cur == null || typeof cur !== "object") return "";
          cur = (cur as Record<string, unknown>)[part];
        }
        return cur == null ? "" : typeof cur === "object" ? JSON.stringify(cur) : String(cur);
      }
      const source = (ctx[scope as "query" | "path" | "header"] ?? {}) as Record<string, string>;
      return source[key] ?? "";
    },
  );
}

/** Example values a declared body would carry, for the preview. */
export function exampleBodyObject(spec: MockRequestSpec): Record<string, unknown> {
  if (spec.bodyType === "json" && spec.example.trim()) {
    try {
      const parsed = JSON.parse(spec.example);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      /* fall through to the declared fields */
    }
  }
  return Object.fromEntries(spec.fields.map((f) => [f.name, f.example]));
}

/** A route with no `mode` predates SQL routes and is a canned response. */
export function routeMode(r: MockRoute): MockRouteMode {
  return r.mode ?? "static";
}

export interface MockServer {
  id: string;
  name: string;
  /** Display base, e.g. `https://mock.ibrahim.dev/m/<slug>`. */
  baseUrl: string;
  routes: MockRoute[];
}

export const MOCK_BODY_TYPES: { type: MockBodyType; label: string }[] = [
  { type: "json", label: "JSON" },
  { type: "text", label: "Text" },
  { type: "html", label: "HTML" },
  { type: "xml", label: "XML" },
  { type: "raw", label: "Raw" },
  { type: "file", label: "File" },
];

export const CONTENT_TYPE: Record<MockBodyType, string> = {
  json: "application/json",
  text: "text/plain",
  html: "text/html",
  xml: "application/xml",
  raw: "application/octet-stream",
  file: "application/octet-stream",
};

/** Effective Content-Type for a route (explicit override wins). */
export function routeContentType(r: MockRoute): string {
  return r.contentType?.trim() || CONTENT_TYPE[r.bodyType];
}

export function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "mock";
}

export function newMockRoute(partial: Partial<MockRoute> = {}): MockRoute {
  return {
    id: `mock-${crypto.randomUUID().slice(0, 8)}`,
    name: "New route",
    method: "GET",
    path: "/api/example",
    status: 200,
    delayMs: 0,
    bodyType: "json",
    body: JSON.stringify({ message: "Hello from Ibrahim mock" }, null, 2),
    headers: [],
    enabled: true,
    mode: "static",
    ...partial,
  };
}

export function newSqlRoute(partial: Partial<MockRoute> = {}): MockRoute {
  return newMockRoute({
    name: "New SQL endpoint",
    path: "/v1/generated/my-api",
    mode: "sql",
    body: "",
    sql: { datasourceId: "", query: "SELECT id, name, email\nFROM users\nLIMIT {{limit}};" },
    endpoint: defaultEndpointConfig(),
    ...partial,
  });
}

/** Server that holds SQL endpoints opened from the sidebar's collection tree. */
export const GENERATED_SERVER_NAME = "Generated APIs";

// ─── Store ──────────────────────────────────────────────────────────────────

interface MockState {
  servers: MockServer[];
  /**
   * Which route the editor is on. It lives in the store rather than in page
   * state so that opening a route from elsewhere (the sidebar's saved SQL APIs,
   * "New SQL API") is one store write instead of a render-time hand-off.
   */
  activeServerId: string | null;
  activeRouteId: string | null;
  select: (serverId: string | null, routeId: string | null) => void;
  createServer: (name: string) => string;
  renameServer: (id: string, name: string) => void;
  deleteServer: (id: string) => void;
  addRoute: (serverId: string, route?: Partial<MockRoute>) => string;
  updateRoute: (serverId: string, routeId: string, patch: Partial<MockRoute>) => void;
  deleteRoute: (serverId: string, routeId: string) => void;
  /** Merge a batch of parsed routes into a server (used by OpenAPI import). */
  importRoutes: (name: string, routes: MockRoute[]) => string;
  /**
   * Open a saved SQL API (a collection item) as a route here. Upserts by the
   * request id, so clicking the same request twice edits one route.
   */
  importSqlRequest: (req: ApiRequest) => { serverId: string; routeId: string };
}

function mockBase(id: string) {
  return `https://mock.ibrahim.dev/m/${id.replace("srv-", "")}`;
}

export const useMockStore = create<MockState>()(
  persist(
    (set) => ({
      activeServerId: null,
      activeRouteId: null,
      select: (serverId, routeId) => set({ activeServerId: serverId, activeRouteId: routeId }),

      servers: [
        {
          id: "srv-demo",
          name: "Demo Mock",
          baseUrl: mockBase("srv-demo"),
          routes: [
            newMockRoute({
              id: "mock-users",
              name: "List users",
              method: "GET",
              path: "/api/users",
              body: JSON.stringify({ data: [{ id: 1, name: "Alice" }, { id: 2, name: "Bob" }], total: 2 }, null, 2),
            }),
            newMockRoute({
              id: "mock-health",
              name: "Health",
              method: "GET",
              path: "/api/health",
              bodyType: "text",
              contentType: "text/plain",
              body: "ok",
            }),
          ],
        },
      ],

      createServer: (name) => {
        const id = `srv-${crypto.randomUUID().slice(0, 8)}`;
        set((s) => ({
          servers: [...s.servers, { id, name, baseUrl: mockBase(id), routes: [] }],
          activeServerId: id,
          activeRouteId: null,
        }));
        return id;
      },
      renameServer: (id, name) =>
        set((s) => ({ servers: s.servers.map((sv) => (sv.id === id ? { ...sv, name } : sv)) })),
      deleteServer: (id) =>
        set((s) => ({
          servers: s.servers.filter((sv) => sv.id !== id),
          activeServerId: s.activeServerId === id ? null : s.activeServerId,
          activeRouteId: s.activeServerId === id ? null : s.activeRouteId,
        })),

      addRoute: (serverId, route) => {
        const r = newMockRoute(route);
        set((s) => ({
          servers: s.servers.map((sv) => (sv.id === serverId ? { ...sv, routes: [...sv.routes, r] } : sv)),
          activeServerId: serverId,
          activeRouteId: r.id,
        }));
        return r.id;
      },
      updateRoute: (serverId, routeId, patch) =>
        set((s) => ({
          servers: s.servers.map((sv) =>
            sv.id === serverId
              ? { ...sv, routes: sv.routes.map((r) => (r.id === routeId ? { ...r, ...patch } : r)) }
              : sv,
          ),
        })),
      deleteRoute: (serverId, routeId) =>
        set((s) => ({
          servers: s.servers.map((sv) =>
            sv.id === serverId ? { ...sv, routes: sv.routes.filter((r) => r.id !== routeId) } : sv,
          ),
          activeRouteId: s.activeRouteId === routeId ? null : s.activeRouteId,
        })),

      importSqlRequest: (req) => {
        let serverId = "";
        let routeId = "";
        set((s) => {
          let servers = s.servers;
          let target = servers.find((sv) => sv.name === GENERATED_SERVER_NAME);
          if (!target) {
            const id = `srv-${crypto.randomUUID().slice(0, 8)}`;
            target = { id, name: GENERATED_SERVER_NAME, baseUrl: mockBase(id), routes: [] };
            servers = [...servers, target];
          }
          serverId = target.id;
          const existing = target.routes.find((r) => r.requestId === req.id);
          const patch: Partial<MockRoute> = {
            name: req.name,
            method: req.method,
            path: req.url.replace(/^https?:\/\/[^/]+/, "") || "/v1/generated/my-api",
            sql: req.sql ?? { datasourceId: "", query: "" },
            endpoint: req.endpoint ?? defaultEndpointConfig(),
            deployedUrl: req.endpoint?.deployment.url,
            requestId: req.id,
          };
          const next = existing ? { ...existing, ...patch } : newSqlRoute(patch);
          routeId = next.id;
          return {
            activeServerId: serverId,
            activeRouteId: routeId,
            servers: servers.map((sv) =>
              sv.id !== serverId
                ? sv
                : {
                    ...sv,
                    routes: existing
                      ? sv.routes.map((r) => (r.id === next.id ? next : r))
                      : [...sv.routes, next],
                  },
            ),
          };
        });
        return { serverId, routeId };
      },

      importRoutes: (name, routes) => {
        const id = `srv-${crypto.randomUUID().slice(0, 8)}`;
        set((s) => ({
          servers: [...s.servers, { id, name, baseUrl: mockBase(id), routes }],
          activeServerId: id,
          activeRouteId: routes[0]?.id ?? null,
        }));
        return id;
      },
    }),
    { name: "ibrahim-api-mocks" },
  ),
);

// ─── OpenAPI import ───────────────────────────────────────────────────────────

const VALID_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

interface OpenApiDoc {
  openapi?: string;
  swagger?: string;
  info?: { title?: string };
  paths?: Record<string, Record<string, OpenApiOperation>>;
  components?: { schemas?: Record<string, OpenApiSchema> };
  definitions?: Record<string, OpenApiSchema>; // swagger 2.0
}

interface OpenApiOperation {
  operationId?: string;
  summary?: string;
  responses?: Record<string, OpenApiResponse>;
}

interface OpenApiResponse {
  description?: string;
  content?: Record<string, { schema?: OpenApiSchema; example?: unknown; examples?: Record<string, { value?: unknown }> }>;
  schema?: OpenApiSchema; // swagger 2.0
  examples?: Record<string, unknown>; // swagger 2.0
}

interface OpenApiSchema {
  $ref?: string;
  type?: string;
  format?: string;
  example?: unknown;
  enum?: unknown[];
  properties?: Record<string, OpenApiSchema>;
  items?: OpenApiSchema;
  required?: string[];
}

/** Resolve a local `#/components/schemas/X` (or swagger `#/definitions/X`) ref. */
function resolveRef(ref: string, doc: OpenApiDoc): OpenApiSchema | undefined {
  const name = ref.split("/").pop();
  if (!name) return undefined;
  return doc.components?.schemas?.[name] ?? doc.definitions?.[name];
}

/** Best-effort example value from a JSON schema (depth-guarded). */
function exampleFromSchema(schema: OpenApiSchema | undefined, doc: OpenApiDoc, depth = 0): unknown {
  if (!schema || depth > 6) return null;
  if (schema.$ref) return exampleFromSchema(resolveRef(schema.$ref, doc), doc, depth + 1);
  if (schema.example !== undefined) return schema.example;
  if (schema.enum?.length) return schema.enum[0];
  switch (schema.type) {
    case "array":
      return [exampleFromSchema(schema.items, doc, depth + 1)];
    case "object":
    case undefined: {
      if (!schema.properties) return {};
      const obj: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(schema.properties)) obj[k] = exampleFromSchema(v, doc, depth + 1);
      return obj;
    }
    case "integer":
    case "number":
      return 0;
    case "boolean":
      return true;
    case "string":
      return schema.format === "date-time" ? "2026-01-01T00:00:00Z" : schema.format === "uuid" ? "00000000-0000-0000-0000-000000000000" : "string";
    default:
      return null;
  }
}

/** Pick the first 2xx (or `default`) response for an operation. */
function pickResponse(op: OpenApiOperation): { status: number; res: OpenApiResponse } | null {
  const entries = Object.entries(op.responses ?? {});
  const twoxx = entries.find(([code]) => /^2\d\d$/.test(code));
  const chosen = twoxx ?? entries.find(([code]) => code === "default") ?? entries[0];
  if (!chosen) return { status: 200, res: {} };
  const status = /^\d+$/.test(chosen[0]) ? Number(chosen[0]) : 200;
  return { status, res: chosen[1] };
}

function bodyTypeFor(contentType: string): MockBodyType {
  if (contentType.includes("json")) return "json";
  if (contentType.includes("html")) return "html";
  if (contentType.includes("xml")) return "xml";
  if (contentType.includes("text")) return "text";
  return "raw";
}

/** Convert OpenAPI/Swagger `{param}` path syntax to `:param`. */
function normalizePath(p: string): string {
  return p.replace(/\{(\w+)\}/g, ":$1");
}

export interface ParsedOpenApi {
  name: string;
  routes: MockRoute[];
}

/** Parse an OpenAPI 3 / Swagger 2 JSON string into mock routes. Returns null if unrecognized. */
export function parseOpenApi(raw: string): ParsedOpenApi | null {
  let doc: OpenApiDoc;
  try {
    doc = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!doc || typeof doc !== "object" || !doc.paths) return null;

  const routes: MockRoute[] = [];
  for (const [rawPath, methods] of Object.entries(doc.paths)) {
    for (const [rawMethod, op] of Object.entries(methods)) {
      const method = rawMethod.toUpperCase();
      if (!(VALID_METHODS as string[]).includes(method)) continue;
      const picked = pickResponse(op);
      if (!picked) continue;

      const { status, res } = picked;
      // Prefer JSON content; else first content key; else swagger 2.0 schema.
      const content = res.content ?? {};
      const ctKey =
        Object.keys(content).find((k) => k.includes("json")) ?? Object.keys(content)[0];
      const media = ctKey ? content[ctKey] : undefined;
      const contentType = ctKey ?? "application/json";
      const bodyType = bodyTypeFor(contentType);

      let value: unknown =
        media?.example ??
        (media?.examples && Object.values(media.examples)[0]?.value) ??
        (res.examples && Object.values(res.examples)[0]);
      if (value === undefined) value = exampleFromSchema(media?.schema ?? res.schema, doc);

      const body =
        bodyType === "json"
          ? JSON.stringify(value ?? {}, null, 2)
          : typeof value === "string"
            ? value
            : JSON.stringify(value ?? "");

      routes.push(
        newMockRoute({
          name: op.summary || op.operationId || `${method} ${rawPath}`,
          method: method as HttpMethod,
          path: normalizePath(rawPath),
          status,
          bodyType,
          contentType,
          body,
        }),
      );
    }
  }

  if (routes.length === 0) return null;
  return { name: doc.info?.title || "Imported API", routes };
}
