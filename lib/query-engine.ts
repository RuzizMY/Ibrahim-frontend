import { getDataset, getSource } from "./mock-viz";
import type { SourceKind, VizDataset, VizField } from "./viz-types";

// ─── Mock query engine ───────────────────────────────────────────────────────
// There is no backend yet. This module "executes" a user-authored query by
// parsing its shape (SQL select list, ES aggs, Mongo $group, API path) into
// fields, then synthesizing rows deterministically from a hash of the query —
// same query text always yields the same preview, so saved visualizations
// re-render identically without persisting rows.

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Field extraction per query language ────────────────────────────────────

const AGG_FN = /^(count|sum|avg|min|max|percentile|percentiles|median|stddev|total|rate)\s*\(/i;
const METRIC_NAME = /(count|sum|avg|total|rate|revenue|amount|value|latency|p\d{2}|pct|percent|size|bytes|docs|errors|requests|calls|duration|score|qty|num)/i;

/** Split a SQL select list on top-level commas (ignores commas inside parens). */
function splitTopLevel(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of list) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function labelize(key: string): string {
  return key
    .replace(/[_.-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function sqlFields(query: string): VizField[] {
  const m = query.match(/select([\s\S]*?)\bfrom\b/i);
  if (!m) return [];
  const fields: VizField[] = [];
  for (const item of splitTopLevel(m[1])) {
    if (!item || item === "*") continue;
    // alias: `expr AS name` or trailing bare identifier after expression
    const asMatch = item.match(/\bas\s+"?([\w.]+)"?\s*$/i);
    let key: string;
    if (asMatch) {
      key = asMatch[1];
    } else {
      // bare column, possibly qualified (t.col) or a function call
      const fn = item.match(/^(\w+)\s*\(/);
      key = fn ? fn[1].toLowerCase() : (item.split(".").pop() ?? item).replace(/\W/g, "_");
    }
    const isMetric = AGG_FN.test(item) || (!asMatch && /\(/.test(item)) || METRIC_NAME.test(key);
    fields.push({ key, label: labelize(key), kind: isMetric ? "metric" : "dimension" });
  }
  return fields;
}

function esFields(query: string): VizField[] {
  const fields: VizField[] = [];
  // bucket aggs → dimension named after the agg key
  const bucketRe = /"(\w+)"\s*:\s*\{\s*"(date_histogram|terms|histogram|range|composite)"/g;
  const metricRe = /"(\w+)"\s*:\s*\{\s*"(avg|sum|min|max|value_count|cardinality|percentiles|filter|rate)"/g;
  let m: RegExpExecArray | null;
  while ((m = bucketRe.exec(query))) {
    fields.push({ key: m[1], label: labelize(m[1]), kind: "dimension" });
  }
  while ((m = metricRe.exec(query))) {
    fields.push({ key: m[1], label: labelize(m[1]), kind: "metric" });
  }
  return fields;
}

function mongoFields(query: string): VizField[] {
  const fields: VizField[] = [];
  const group = query.match(/\$group\s*:\s*\{([\s\S]*?)\}\s*\}/);
  if (!group) return fields;
  const idMatch = group[1].match(/_id\s*:\s*"\$([\w.]+)"/);
  if (idMatch) {
    const key = idMatch[1].split(".").pop() ?? idMatch[1];
    fields.push({ key, label: labelize(key), kind: "dimension" });
  }
  const accRe = /(\w+)\s*:\s*\{\s*\$(sum|avg|min|max|count|first|push)/g;
  let m: RegExpExecArray | null;
  while ((m = accRe.exec(group[1]))) {
    if (m[1] === "_id") continue;
    fields.push({ key: m[1], label: labelize(m[1]), kind: "metric" });
  }
  return fields;
}

function apiFields(query: string): VizField[] {
  // Pull ?metric=/&fields= hints if present; otherwise generic shape.
  const hinted = query.match(/[?&]metrics?=([\w,]+)/i);
  const fields: VizField[] = [{ key: "name", label: "Name", kind: "dimension" }];
  if (hinted) {
    for (const k of hinted[1].split(",")) {
      fields.push({ key: k, label: labelize(k), kind: "metric" });
    }
  }
  return fields;
}

// ─── Row synthesis ──────────────────────────────────────────────────────────

const TIME_KEY = /^(time|date|week|day|hour|month|ts|timestamp|@timestamp|created_at|bucket|per_\w+)$/i;
const NAME_POOLS: Record<string, string[]> = {
  service: ["api-gateway", "auth-service", "worker-service", "billing-service", "notification-svc", "search-service", "ingest-service"],
  caller: ["api-gateway", "auth-service", "worker-service", "billing-service", "web-frontend", "mobile-app", "cron-runner"],
  status: ["pending", "active", "paid", "shipped", "delivered", "failed", "refunded"],
  level: ["debug", "info", "warn", "error", "fatal"],
  region: ["us-east-1", "us-west-2", "eu-west-1", "ap-southeast-1", "ap-northeast-1"],
  endpoint: ["/auth/login", "/orders", "/search", "/billing/invoice", "/notifications", "/users", "/reports"],
  index: ["logs-app-*", "metrics-system-*", "audit-events-*", "traces-otel-*", "alerts-history-*"],
  table: ["events", "orders", "users", "invoices", "sessions", "payments"],
  generic: ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf"],
};

function poolFor(key: string): string[] {
  const k = key.toLowerCase();
  if (/(service|svc|app|component|target|callee|downstream|to|dst)/.test(k)) return NAME_POOLS.service;
  if (/(caller|source|upstream|from|src|client)/.test(k)) return NAME_POOLS.caller;
  if (/status|stage|state/.test(k)) return NAME_POOLS.status;
  if (/level|severity/.test(k)) return NAME_POOLS.level;
  if (/region|zone|dc/.test(k)) return NAME_POOLS.region;
  if (/endpoint|path|route|url/.test(k)) return NAME_POOLS.endpoint;
  if (/index|idx/.test(k)) return NAME_POOLS.index;
  if (/table|collection|entity/.test(k)) return NAME_POOLS.table;
  return NAME_POOLS.generic;
}

function timeLabels(key: string, n: number): string[] {
  const k = key.toLowerCase();
  if (/week/.test(k)) return Array.from({ length: n }, (_, i) => `W${22 + i}`);
  if (/day|date/.test(k)) return Array.from({ length: n }, (_, i) => `Jun ${24 + i}`);
  if (/month/.test(k)) return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul"].slice(0, n);
  return Array.from({ length: n }, (_, i) => `10:${String(i * 5).padStart(2, "0")}`);
}

function synthesizeRows(fields: VizField[], seed: number): Record<string, string | number>[] {
  const rand = mulberry32(seed);
  const dims = fields.filter((f) => f.kind === "dimension");
  const metrics = fields.filter((f) => f.kind === "metric");
  const n = 5 + Math.floor(rand() * 3); // 5–7 rows

  // Per-metric base magnitude so each column has its own scale.
  const bases = metrics.map(() => {
    const mag = Math.pow(10, 1 + Math.floor(rand() * 3)); // 10 / 100 / 1000
    return Math.round(mag * (0.5 + rand() * 4));
  });

  // Per-dimension value generators. Multiple dimensions get offset picks from
  // their pools so a two-dimension query (edges) produces varied pairs.
  const dimValues = dims.map((d, di) => {
    if (TIME_KEY.test(d.key)) return timeLabels(d.key, n);
    const pool = poolFor(d.key);
    const offset = Math.floor(rand() * pool.length) + di;
    return Array.from({ length: n }, (_, i) => pool[(offset + i * (di + 1)) % pool.length]);
  });

  return Array.from({ length: n }, (_, i) => {
    const row: Record<string, string | number> = {};
    dims.forEach((d, di) => {
      row[d.key] = dimValues[di][i];
    });
    metrics.forEach((m, mi) => {
      const jitter = 0.4 + rand() * 1.2;
      row[m.key] = Math.round(bases[mi] * jitter);
    });
    return row;
  });
}

// ─── Public API ─────────────────────────────────────────────────────────────

export function runMockQuery(sourceId: string, query: string): VizDataset {
  const kind: SourceKind = getSource(sourceId)?.kind ?? "postgresql";
  let fields: VizField[] =
    kind === "elasticsearch"
      ? esFields(query)
      : kind === "mongodb"
        ? mongoFields(query)
        : kind === "api"
          ? apiFields(query)
          : sqlFields(query);

  if (fields.length === 0) {
    fields = [
      { key: "category", label: "Category", kind: "dimension" },
      { key: "value", label: "Value", kind: "metric" },
    ];
  }
  // A query with no metric still needs something to plot.
  if (!fields.some((f) => f.kind === "metric")) {
    fields = [...fields, { key: "count", label: "Count", kind: "metric" }];
  }
  if (!fields.some((f) => f.kind === "dimension")) {
    fields = [{ key: "category", label: "Category", kind: "dimension" }, ...fields];
  }

  const seed = hashString(`${sourceId}::${query.trim()}`);
  return {
    id: `custom-${seed.toString(36)}`,
    label: "Custom query",
    sourceId,
    query,
    fields,
    rows: synthesizeRows(fields, seed),
  };
}

/** Resolve the dataset a visualization renders from — saved dataset or re-run custom query. */
export function resolveDataset(viz: {
  datasetId: string;
  queryMode?: string;
  sourceId?: string;
  customQuery?: string;
}): VizDataset | undefined {
  if (viz.queryMode === "custom" && viz.sourceId && viz.customQuery) {
    return runMockQuery(viz.sourceId, viz.customQuery);
  }
  return getDataset(viz.datasetId);
}
