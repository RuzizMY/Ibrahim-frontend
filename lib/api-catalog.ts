// Presentation helpers for the API catalog explorer (PLAN_4 P2).
// Pure functions only — no React, no fetching.

import type {
  CatalogEndpoint,
  CatalogParameter,
  CatalogSchema,
  EndpointMetrics,
  MetricSource,
} from "@/lib/api/endpoints/api-catalog";

/** Method accents. Kept as full class strings so Tailwind can see them statically. */
export const METHOD_CLASS: Record<string, string> = {
  GET: "border-sky-500 text-sky-500",
  POST: "border-emerald-500 text-emerald-500",
  PUT: "border-amber-500 text-amber-500",
  PATCH: "border-violet-500 text-violet-500",
  DELETE: "border-destructive text-destructive",
  HEAD: "border-border/60 text-muted-foreground",
  OPTIONS: "border-border/60 text-muted-foreground",
};

export const methodClass = (method: string) =>
  METHOD_CLASS[method.toUpperCase()] ?? "border-border/60 text-muted-foreground";

/** 2xx green, 3xx sky, 4xx amber, 5xx red — `default` and `2XX` forms included. */
export function statusClass(status: string): string {
  const head = status.trim().charAt(0);
  if (head === "2") return "border-emerald-500 text-emerald-500";
  if (head === "3") return "border-sky-500 text-sky-500";
  if (head === "4") return "border-amber-500 text-amber-500";
  if (head === "5") return "border-destructive text-destructive";
  return "border-border/60 text-muted-foreground";
}

export const SOURCE_LABEL: Record<MetricSource, string> = {
  deployed: "self-hosted",
  service: "monitored service",
  none: "not measured",
};

export const sourceClass = (source: MetricSource) =>
  source === "deployed"
    ? "border-emerald-500 text-emerald-500"
    : source === "service"
      ? "border-sky-500 text-sky-500"
      : "border-border/60 text-muted-foreground";

// ---- grouping ---------------------------------------------------------------

export interface EndpointGroup {
  tag: string;
  endpoints: CatalogEndpoint[];
}

const UNTAGGED = "Untagged";

/** Group operations by their first tag, tags alphabetical, untagged last. */
export function groupByTag(endpoints: CatalogEndpoint[]): EndpointGroup[] {
  const groups = new Map<string, CatalogEndpoint[]>();
  for (const e of endpoints) {
    const tag = e.tags[0] ?? UNTAGGED;
    const list = groups.get(tag);
    if (list) list.push(e);
    else groups.set(tag, [e]);
  }
  return [...groups.entries()]
    .map(([tag, list]) => ({
      tag,
      endpoints: list.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method)),
    }))
    .sort((a, b) =>
      a.tag === UNTAGGED ? 1 : b.tag === UNTAGGED ? -1 : a.tag.localeCompare(b.tag),
    );
}

export function matchesFilter(endpoint: CatalogEndpoint, filter: string): boolean {
  if (!filter) return true;
  const q = filter.toLowerCase();
  return (
    endpoint.path.toLowerCase().includes(q) ||
    endpoint.method.toLowerCase().includes(q) ||
    (endpoint.summary ?? "").toLowerCase().includes(q) ||
    (endpoint.operationId ?? "").toLowerCase().includes(q) ||
    endpoint.tags.some((t) => t.toLowerCase().includes(q))
  );
}

// ---- schema rendering --------------------------------------------------------

interface SchemaNode {
  $ref?: string;
  type?: string | string[];
  format?: string;
  items?: unknown;
  properties?: Record<string, unknown>;
  required?: string[];
  enum?: unknown[];
  description?: string;
  allOf?: unknown[];
  oneOf?: unknown[];
  anyOf?: unknown[];
  nullable?: boolean;
}

export const asNode = (value: unknown): SchemaNode =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as SchemaNode) : {};

/** Trailing segment of a JSON pointer: "#/components/schemas/Pet" → "Pet". */
export const refName = (ref: string): string => ref.split("/").pop() ?? ref;

/** One-line type label for a schema fragment — what the explorer shows inline. */
export function typeLabel(value: unknown): string {
  const node = asNode(value);
  if (node.$ref) return refName(node.$ref);
  if (node.enum?.length) return "enum";
  for (const key of ["oneOf", "anyOf", "allOf"] as const) {
    const variants = node[key];
    if (Array.isArray(variants) && variants.length > 0) {
      return variants.map(typeLabel).join(key === "allOf" ? " & " : " | ");
    }
  }
  const type = Array.isArray(node.type) ? node.type[0] : node.type;
  if (type === "array") return `${typeLabel(node.items)}[]`;
  if (type === "object" || node.properties) return "object";
  return node.format ? `${type ?? "string"} (${node.format})` : (type ?? "unknown");
}

/** The schema a fragment points at, if it is a direct or array-of `$ref`. */
export function linkedSchema(value: unknown, schemas: CatalogSchema[]): CatalogSchema | null {
  const node = asNode(value);
  const ref = node.$ref ?? asNode(node.items).$ref;
  if (!ref) return null;
  return schemas.find((s) => s.ref === ref) ?? null;
}

export interface SchemaField {
  name: string;
  required: boolean;
  type: string;
  description?: string;
  /** the fragment itself, so a row can cross-link to another model */
  schema: unknown;
}

/** Flatten one level of an object schema into rows, following `allOf` members. */
export function schemaFields(value: unknown): SchemaField[] {
  const node = asNode(value);
  const sources: SchemaNode[] = [node];
  if (Array.isArray(node.allOf)) for (const part of node.allOf) sources.push(asNode(part));

  const fields: SchemaField[] = [];
  for (const source of sources) {
    const required = new Set(source.required ?? []);
    for (const [name, schema] of Object.entries(source.properties ?? {})) {
      if (fields.some((f) => f.name === name)) continue;
      const child = asNode(schema);
      fields.push({
        name,
        required: required.has(name),
        type: typeLabel(schema),
        ...(child.description ? { description: child.description } : {}),
        schema,
      });
    }
  }
  return fields;
}

// ---- request construction ------------------------------------------------------

export const paramsIn = (endpoint: CatalogEndpoint, location: CatalogParameter["in"]) =>
  endpoint.parameters.filter((p) => p.in === location);

/** Default value for a parameter input: its example, else a readable placeholder. */
export function paramPlaceholder(param: CatalogParameter): string {
  if (param.example !== undefined && param.example !== null) {
    return typeof param.example === "string" ? param.example : JSON.stringify(param.example);
  }
  return typeLabel(param.schema);
}

export interface RequestDraft {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
}

/** Substitute path params, append enabled query params, and pick a body example. */
export function buildRequest(
  endpoint: CatalogEndpoint,
  server: string,
  values: Record<string, string>,
  bodyIndex = 0,
): RequestDraft {
  let path = endpoint.path;
  for (const p of paramsIn(endpoint, "path")) {
    const value = values[`path:${p.name}`]?.trim();
    path = path.replace(`{${p.name}}`, encodeURIComponent(value || `{${p.name}}`));
  }

  const query = paramsIn(endpoint, "query")
    .map((p) => [p.name, values[`query:${p.name}`]?.trim() ?? ""] as const)
    .filter(([, v]) => v.length > 0)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

  const base = server.replace(/\/+$/, "");
  const url = `${base}${path}${query ? `?${query}` : ""}`;

  const headers: Record<string, string> = {};
  for (const p of paramsIn(endpoint, "header")) {
    const value = values[`header:${p.name}`]?.trim();
    if (value) headers[p.name] = value;
  }

  const body = endpoint.requestBody[bodyIndex];
  if (body) headers["Content-Type"] = body.contentType;

  return {
    method: endpoint.method,
    url,
    headers,
    body: body ? formatExample(body.example) : null,
  };
}

/** Pretty-print an example; strings pass through untouched. */
export function formatExample(example: unknown): string {
  if (example === null || example === undefined) return "";
  if (typeof example === "string") return example;
  return JSON.stringify(example, null, 2);
}

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

export function curlSnippet(draft: RequestDraft): string {
  const lines = [`curl -X ${draft.method} ${shellQuote(draft.url)}`];
  for (const [key, value] of Object.entries(draft.headers)) {
    lines.push(`  -H ${shellQuote(`${key}: ${value}`)}`);
  }
  if (draft.body) lines.push(`  -d ${shellQuote(draft.body)}`);
  return lines.join(" \\\n");
}

export function fetchSnippet(draft: RequestDraft): string {
  const init: string[] = [`  method: ${JSON.stringify(draft.method)}`];
  if (Object.keys(draft.headers).length > 0) {
    init.push(`  headers: ${JSON.stringify(draft.headers, null, 2).replace(/\n/g, "\n  ")}`);
  }
  if (draft.body) init.push(`  body: ${JSON.stringify(draft.body)}`);
  return `await fetch(${JSON.stringify(draft.url)}, {\n${init.join(",\n")},\n});`;
}

// ---- metric formatting ---------------------------------------------------------

/**
 * `null` means "no coverage", which is not the same fact as zero — every
 * formatter here renders it as an em dash rather than a number.
 */
export const DASH = "—";

export function formatMs(value: number | null | undefined): string {
  if (value == null) return DASH;
  return value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${Math.round(value)}ms`;
}

export function formatPercent(value: number | null | undefined, dp = 2): string {
  return value == null ? DASH : `${value.toFixed(dp)}%`;
}

export function formatCount(value: number | null | undefined): string {
  if (value == null) return DASH;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

/** Volume reads differently per source: a count for `deployed`, a rate for `service`. */
export function formatVolume(metrics: EndpointMetrics): { value: string; unit: string } {
  if (metrics.requests != null) return { value: formatCount(metrics.requests), unit: "requests" };
  if (metrics.requestRate != null) return { value: formatCount(metrics.requestRate), unit: "req/s avg" };
  return { value: DASH, unit: "no data" };
}

export const RANGE_OPTIONS = ["15m", "1h", "6h", "24h", "7d"] as const;
export type RangeOption = (typeof RANGE_OPTIONS)[number];

/** Axis label for a series timestamp — date only once the window exceeds a day. */
export function formatSeriesTime(iso: string, range: RangeOption): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return range === "7d"
    ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}
