// Mock API servers — user-defined URL paths that return a canned response
// (JSON / text / HTML / XML / raw / file). Configured in the builder and,
// once the backend lands, served at runtime under `/m/*` (see API_IBRAHIM.md,
// "API Builder — Mock Servers"). Persisted client-side today so it works
// against the mock backend.

"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { HttpMethod, KeyValue } from "./api-collections";

export type MockBodyType = "json" | "text" | "html" | "xml" | "raw" | "file";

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
    ...partial,
  };
}

// ─── Store ──────────────────────────────────────────────────────────────────

interface MockState {
  servers: MockServer[];
  createServer: (name: string) => string;
  renameServer: (id: string, name: string) => void;
  deleteServer: (id: string) => void;
  addRoute: (serverId: string, route?: Partial<MockRoute>) => string;
  updateRoute: (serverId: string, routeId: string, patch: Partial<MockRoute>) => void;
  deleteRoute: (serverId: string, routeId: string) => void;
  /** Merge a batch of parsed routes into a server (used by OpenAPI import). */
  importRoutes: (name: string, routes: MockRoute[]) => string;
}

function mockBase(id: string) {
  return `https://mock.ibrahim.dev/m/${id.replace("srv-", "")}`;
}

export const useMockStore = create<MockState>()(
  persist(
    (set) => ({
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
        set((s) => ({ servers: [...s.servers, { id, name, baseUrl: mockBase(id), routes: [] }] }));
        return id;
      },
      renameServer: (id, name) =>
        set((s) => ({ servers: s.servers.map((sv) => (sv.id === id ? { ...sv, name } : sv)) })),
      deleteServer: (id) => set((s) => ({ servers: s.servers.filter((sv) => sv.id !== id) })),

      addRoute: (serverId, route) => {
        const r = newMockRoute(route);
        set((s) => ({
          servers: s.servers.map((sv) => (sv.id === serverId ? { ...sv, routes: [...sv.routes, r] } : sv)),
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
        })),

      importRoutes: (name, routes) => {
        const id = `srv-${crypto.randomUUID().slice(0, 8)}`;
        set((s) => ({ servers: [...s.servers, { id, name, baseUrl: mockBase(id), routes }] }));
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
