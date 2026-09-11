// Turning a documented operation into a request somebody can actually send.
//
// The catalog stores what a specification SAYS; the request tool stores what a
// person means to SEND. This module is the one crossing between them, so the two
// features share a single reading of a spec — the "Try it" tab seeds its editor
// from these functions, and "Add to collection" builds its items from the same
// ones. A second, subtly different interpretation of `requestBody[0].example` in
// each place is exactly the drift this avoids.
//
// Pure functions only — no React, no fetching.

import {
  asNode,
  formatExample,
  paramsIn,
  refName,
} from "./api-catalog";
import { newApiRequest, type ApiRequest, type HttpMethod, type KeyValue, type RequestAuth, type RequestBody } from "./api-collections";
import { requestToApiItem } from "./api-collections-map";
import { serializeFormRows } from "./api-send";
import type { CollectionItem as ApiItemDto } from "./api/endpoints/api-builder";
import type { CatalogEndpoint, CatalogSchema } from "./api/endpoints/api-catalog";

/** The five methods the request editor can hold. A spec may document more. */
const EDITABLE_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

export const isEditableMethod = (method: string): method is HttpMethod =>
  (EDITABLE_METHODS as string[]).includes(method.toUpperCase());

/**
 * A collection item can only carry the five methods the editor knows. HEAD and
 * OPTIONS are still sendable from "Try it" (the server takes all seven) — they
 * simply cannot be SAVED as a request, and the caller says so rather than
 * silently storing a GET in their place.
 */
export const coerceEditableMethod = (method: string): HttpMethod =>
  isEditableMethod(method) ? (method.toUpperCase() as HttpMethod) : "GET";

// ---- example bodies ---------------------------------------------------------

const MAX_DEPTH = 6;

/**
 * A sample value for a schema fragment, following `$ref`s through the revision's
 * models. Used only when the specification carries no example of its own: a real
 * example always wins, because it is the author's, and this is a guess.
 *
 * Cycles are the normal case in a schema graph (a User with a `manager: User`),
 * so a ref already on the stack renders as `null` rather than recursing.
 */
export function exampleFromSchema(
  value: unknown,
  schemas: CatalogSchema[],
  seen: Set<string> = new Set(),
  depth = 0,
): unknown {
  const node = asNode(value);
  if (depth > MAX_DEPTH) return null;

  if (node.$ref) {
    if (seen.has(node.$ref)) return null;
    const target = schemas.find((s) => s.ref === node.$ref);
    if (!target) return refName(node.$ref);
    if (target.example !== undefined && target.example !== null) return target.example;
    return exampleFromSchema(target.definition, schemas, new Set([...seen, node.$ref]), depth + 1);
  }

  if (Array.isArray(node.enum) && node.enum.length > 0) return node.enum[0];

  for (const key of ["allOf", "oneOf", "anyOf"] as const) {
    const variants = node[key];
    if (!Array.isArray(variants) || variants.length === 0) continue;
    if (key !== "allOf") return exampleFromSchema(variants[0], schemas, seen, depth + 1);
    // allOf is a composition — merge the object members into one sample
    const merged: Record<string, unknown> = {};
    for (const part of variants) {
      const sample = exampleFromSchema(part, schemas, seen, depth + 1);
      if (sample && typeof sample === "object" && !Array.isArray(sample)) Object.assign(merged, sample);
    }
    return merged;
  }

  const type = Array.isArray(node.type) ? node.type[0] : node.type;

  if (type === "array") return [exampleFromSchema(node.items, schemas, seen, depth + 1)];

  if (type === "object" || node.properties) {
    const out: Record<string, unknown> = {};
    for (const [name, schema] of Object.entries(node.properties ?? {})) {
      out[name] = exampleFromSchema(schema, schemas, seen, depth + 1);
    }
    return out;
  }

  switch (type) {
    case "integer":
      return 0;
    case "number":
      return 0;
    case "boolean":
      return false;
    case "null":
      return null;
    default:
      break;
  }

  switch (node.format) {
    case "date-time":
      return new Date().toISOString();
    case "date":
      return new Date().toISOString().slice(0, 10);
    case "uuid":
      return "00000000-0000-0000-0000-000000000000";
    case "email":
      return "user@example.com";
    case "uri":
    case "url":
      return "https://example.com";
    default:
      return "string";
  }
}

/** The body to start from: the spec's example, else a sample built from the schema. */
export function seedBody(endpoint: CatalogEndpoint, schemas: CatalogSchema[], index = 0): RequestBody {
  const body = endpoint.requestBody[index];
  if (!body) return { mode: "none", content: "" };
  const mode = bodyMode(body.contentType);
  const value =
    body.example !== undefined && body.example !== null
      ? body.example
      : body.schema === undefined || body.schema === null
        ? undefined
        : exampleFromSchema(body.schema, schemas);

  // A form operation is edited as rows, so it is SEEDED as rows — the documented
  // object's own keys, rather than a JSON blob in a table's clothing.
  if (mode === "form-data" || mode === "x-www-form-urlencoded") {
    const obj = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    const form = Object.entries(obj).map(([key, v]) => ({
      key,
      value: v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v),
      enabled: true,
    }));
    return { mode, content: serializeFormRows(form), form };
  }

  if (value === undefined) return { mode, content: "" };
  return { mode, content: mode === "json" ? formatExample(value) : formatExample(value) };
}

function bodyMode(contentType: string): RequestBody["mode"] {
  if (contentType.includes("json")) return "json";
  if (contentType.includes("x-www-form-urlencoded")) return "x-www-form-urlencoded";
  if (contentType.includes("multipart/form-data")) return "form-data";
  return "raw";
}

// ---- parameters -------------------------------------------------------------

/**
 * Required parameters start enabled; optional ones start present-but-off, which
 * is how a reader sees what an operation accepts without accidentally sending
 * every filter it documents.
 */
function paramRows(endpoint: CatalogEndpoint, location: "query" | "header"): KeyValue[] {
  return paramsIn(endpoint, location).map((p) => ({
    key: p.name,
    value: p.example === undefined || p.example === null
      ? ""
      : typeof p.example === "string"
        ? p.example
        : JSON.stringify(p.example),
    ...(p.description ? { description: p.description } : {}),
    enabled: p.required,
  }));
}

export const seedQuery = (endpoint: CatalogEndpoint) => paramRows(endpoint, "query");

/** Header parameters, plus the content type the body implies. */
export function seedHeaders(endpoint: CatalogEndpoint): KeyValue[] {
  const rows = paramRows(endpoint, "header");
  const body = endpoint.requestBody[0];
  if (body && !rows.some((r) => r.key.toLowerCase() === "content-type")) {
    rows.unshift({ key: "Content-Type", value: body.contentType, enabled: true });
  }
  return rows;
}

/** Path parameters as a value map, seeded with their examples. */
export function seedPathValues(endpoint: CatalogEndpoint): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of paramsIn(endpoint, "path")) {
    out[p.name] =
      p.example === undefined || p.example === null
        ? ""
        : typeof p.example === "string"
          ? p.example
          : JSON.stringify(p.example);
  }
  return out;
}

/** Substitute path values into the template, leaving `{name}` where nothing was typed. */
export function fillPath(path: string, values: Record<string, string>): string {
  return path.replace(/\{([^}]+)\}/g, (whole, name: string) => {
    const value = values[name]?.trim();
    return value ? encodeURIComponent(value) : whole;
  });
}

/** `https://api.example.com` + `/v1/users` with exactly one slash between them. */
export function joinUrl(server: string, path: string): string {
  return `${server.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

// ---- security ---------------------------------------------------------------

export interface SeededAuth {
  auth: RequestAuth;
  /** What the specification asked for, in the reader's words. Null when it asked for nothing. */
  note: string | null;
}

/**
 * The auth block an operation's `security` requirement implies.
 *
 * Only the SHAPE is seeded — never a value. A specification names the scheme; the
 * credential is the reader's, and inventing one would be the one thing a docs page
 * must not do.
 */
export function seedAuth(
  endpoint: CatalogEndpoint,
  securitySchemes: Record<string, unknown>,
): SeededAuth {
  const requirement = endpoint.security.find(
    (r) => r && typeof r === "object" && Object.keys(r as object).length > 0,
  ) as Record<string, unknown> | undefined;
  const name = requirement ? Object.keys(requirement)[0] : undefined;
  if (!name) return { auth: { type: "none" }, note: null };

  const scheme = asNode(securitySchemes[name]) as {
    type?: string;
    scheme?: string;
    name?: string;
    in?: string;
    description?: string;
  };

  if (scheme.type === "http" && (scheme.scheme ?? "").toLowerCase() === "basic") {
    return { auth: { type: "basic", username: "", password: "" }, note: `${name}: HTTP basic` };
  }
  if (scheme.type === "http") {
    const kind = (scheme.scheme ?? "bearer").toLowerCase();
    return {
      auth: { type: "bearer", token: "" },
      note: `${name}: HTTP ${kind}${kind === "bearer" ? "" : " (sent as a bearer token)"}`,
    };
  }
  if (scheme.type === "apiKey") {
    const location = scheme.in === "query" ? "query" : "header";
    return {
      auth: { type: "apiKey", key: scheme.name ?? "", value: "", in: location },
      note: `${name}: API key in the ${location}${scheme.name ? ` as ${scheme.name}` : ""}`,
    };
  }
  if (scheme.type === "oauth2" || scheme.type === "openIdConnect") {
    return { auth: { type: "oauth2" }, note: `${name}: ${scheme.type}` };
  }
  return { auth: { type: "none" }, note: name };
}

// ---- catalog operation → saved request --------------------------------------

export interface BuildRequestOptions {
  /** Base URL the request is written against — a server, or `{{base_url}}`. */
  baseUrl: string;
  /** Override the seeded pieces with what the reader actually edited. */
  overrides?: {
    path?: string;
    query?: KeyValue[];
    headers?: KeyValue[];
    body?: RequestBody;
    auth?: RequestAuth;
  };
  schemas?: CatalogSchema[];
  securitySchemes?: Record<string, unknown>;
  idPrefix?: string;
}

/** A readable name for an operation: its summary, else `METHOD /path`. */
export const endpointName = (endpoint: CatalogEndpoint): string =>
  endpoint.summary?.trim() || `${endpoint.method} ${endpoint.path}`;

/**
 * One documented operation as a saved request.
 *
 * The URL keeps the spec's `{id}` path template unless the caller filled one in:
 * a saved request is a starting point somebody edits, and a template says what
 * has to be supplied where a stale sample id does not.
 */
export function endpointToRequest(endpoint: CatalogEndpoint, options: BuildRequestOptions): ApiRequest {
  const { baseUrl, overrides, schemas = [], securitySchemes = {}, idPrefix = "cat" } = options;
  return newApiRequest({
    id: `${idPrefix}-${endpoint.id}`,
    name: endpointName(endpoint),
    method: coerceEditableMethod(endpoint.method),
    url: joinUrl(baseUrl, overrides?.path ?? endpoint.path),
    params: overrides?.query ?? seedQuery(endpoint),
    headers: overrides?.headers ?? seedHeaders(endpoint),
    body: overrides?.body ?? seedBody(endpoint, schemas),
    auth: overrides?.auth ?? seedAuth(endpoint, securitySchemes).auth,
    source: "http",
  });
}

/** The same operation as the backend collection item `PUT /items` takes. */
export const endpointToItem = (endpoint: CatalogEndpoint, options: BuildRequestOptions): ApiItemDto =>
  requestToApiItem(endpointToRequest(endpoint, options));

/**
 * A whole revision as collection items — one folder per tag, operations inside.
 *
 * Grouping by tag rather than flattening is not cosmetic: a tag is the only
 * grouping the spec's author actually declared, so it is the only one we can
 * reproduce without inventing structure they did not write.
 */
export function endpointsToItems(
  endpoints: CatalogEndpoint[],
  options: BuildRequestOptions,
): ApiItemDto[] {
  const folders = new Map<string, ApiItemDto[]>();
  const loose: ApiItemDto[] = [];

  for (const endpoint of endpoints) {
    const item = endpointToItem(endpoint, options);
    const tag = endpoint.tags[0];
    if (!tag) {
      loose.push(item);
      continue;
    }
    const list = folders.get(tag);
    if (list) list.push(item);
    else folders.set(tag, [item]);
  }

  const items: ApiItemDto[] = [...folders.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tag, children]) => ({
      type: "folder" as const,
      id: `${options.idPrefix ?? "cat"}-fld-${slug(tag)}`,
      name: tag,
      children,
    }));

  return [...items, ...loose];
}

const slug = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "group";

/**
 * Rewrite a literal base URL into `{{base_url}}` across items.
 *
 * Offered because a collection outlives a revision's server list: pointing every
 * request at one variable is what makes the same collection run against staging
 * tomorrow without editing forty URLs.
 */
export function withBaseUrlVariable(items: ApiItemDto[], server: string): ApiItemDto[] {
  const base = server.replace(/\/+$/, "");
  const rewrite = (items: ApiItemDto[]): ApiItemDto[] =>
    items.map((item) => {
      if (item.type === "folder") return { ...item, children: rewrite(item.children) };
      if (item.type !== "http" || !item.url?.startsWith(base)) return item;
      return { ...item, url: `{{base_url}}${item.url.slice(base.length)}` };
    });
  return rewrite(items);
}
