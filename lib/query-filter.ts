// Shared column-filter + sort model for the Discover pages (SQL / Mongo / ES).
//
// One neutral condition shape, three compilers. The UI in
// components/query/FilterBar.tsx and the state in hooks/useQueryFilters.ts are
// driven entirely by the types here, so a page only has to supply a FieldDef[]
// and pick the compiler for its backend.

export type FilterOp =
  | "eq" | "neq" | "gt" | "lt" | "gte" | "lte"
  | "like" | "ilike" | "in" | "is";

export type SortDir = "asc" | "desc";

/** Neutral value classes — each backend maps them to its own literal syntax. */
export type FieldType = "string" | "number" | "bool" | "date" | "json";

export interface FieldDef {
  name: string;
  /** Omitted = unknown; values are then auto-detected (numeric/bool literals). */
  type?: FieldType;
}

export interface FilterCond {
  id: string;
  column: string;
  op: FilterOp;
  value: string;
}

export interface SortCond {
  id: string;
  column: string;
  dir: SortDir;
}

/** The committed (applied) query — what a page actually sends to its backend. */
export interface AppliedQuery {
  filters: FilterCond[];
  sorts: SortCond[];
}

export const FILTER_OPS: { op: FilterOp; label: string; symbol: string }[] = [
  { op: "eq",    label: "equals",           symbol: "=" },
  { op: "neq",   label: "not equals",       symbol: "<>" },
  { op: "gt",    label: "greater than",     symbol: ">" },
  { op: "lt",    label: "less than",        symbol: "<" },
  { op: "gte",   label: "greater or equal", symbol: ">=" },
  { op: "lte",   label: "less or equal",    symbol: "<=" },
  { op: "like",  label: "like",             symbol: "~~" },
  { op: "ilike", label: "ilike",            symbol: "~~*" },
  { op: "in",    label: "in list",          symbol: "in" },
  { op: "is",    label: "is",               symbol: "is" },
];

export const OP_LABEL: Record<FilterOp, string> = Object.fromEntries(
  FILTER_OPS.map((o) => [o.op, o.symbol]),
) as Record<FilterOp, string>;

export const IS_VALUES = ["NULL", "NOT NULL", "TRUE", "FALSE"];

// ── Construction ────────────────────────────────────────────────────────────

let _seq = 0;

export function newFilter(column = "", op: FilterOp = "eq"): FilterCond {
  return { id: `f${++_seq}`, column, op, value: "" };
}

export function newSort(column = "", dir: SortDir = "asc"): SortCond {
  return { id: `s${++_seq}`, column, dir };
}

/** Drop conditions the compilers would ignore anyway (no column / empty value). */
export function usableFilters(filters: FilterCond[]): FilterCond[] {
  return filters.filter((f) => f.column && (f.op === "is" || f.value.trim() !== ""));
}

export function usableSorts(sorts: SortCond[]): SortCond[] {
  return sorts.filter((s) => s.column);
}

// ── Value handling ──────────────────────────────────────────────────────────

export function fieldType(fields: FieldDef[], name: string): FieldType | undefined {
  return fields.find((f) => f.name === name)?.type;
}

/** Best-effort FieldType for a sampled value — used when a source is schemaless. */
export function inferFieldType(sample: unknown): FieldType {
  if (typeof sample === "boolean") return "bool";
  if (typeof sample === "number") return "number";
  if (sample && typeof sample === "object") return "json";
  if (typeof sample === "string" && !Number.isNaN(Date.parse(sample)) && /\d{4}-\d{2}-\d{2}/.test(sample)) {
    return "date";
  }
  return "string";
}

const NUMERIC = /^-?\d+(\.\d+)?$/;

/**
 * Turn the raw text from the filter input into a typed value.
 * Unknown type = auto-detect, so schemaless sources still match `{ age: 30 }`
 * rather than the string "30".
 */
export function coerceValue(raw: string, type?: FieldType): string | number | boolean {
  const v = raw.trim();
  if (type === "number") return NUMERIC.test(v) ? Number(v) : raw;
  if (type === "bool") {
    const b = v.toLowerCase();
    if (b === "true") return true;
    if (b === "false") return false;
    return raw;
  }
  if (type === undefined) {
    if (NUMERIC.test(v)) return Number(v);
    const b = v.toLowerCase();
    if (b === "true") return true;
    if (b === "false") return false;
  }
  return raw;
}

/** `a, b, c` → ["a","b","c"] for the `in` operator. */
export function listValues(raw: string): string[] {
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

/** Normalize the free-text side of `is` to one of IS_VALUES. */
export function isValue(raw: string): string {
  const v = raw.trim().toUpperCase();
  return IS_VALUES.includes(v) ? v : "NULL";
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** SQL LIKE pattern → anchored RegExp source (LIKE matches the whole value). */
function likeToRegex(pattern: string): string {
  return `^${escapeRegex(pattern).replace(/%/g, ".*").replace(/_/g, ".")}$`;
}

/** SQL LIKE pattern → Lucene/ES wildcard pattern. */
function likeToWildcard(pattern: string): string {
  return pattern.replace(/([*?\\])/g, "\\$1").replace(/%/g, "*").replace(/_/g, "?");
}

// ══════════════════════════════════════════════════════════════════
// SQL
// ══════════════════════════════════════════════════════════════════

/**
 * Identifier quoting differs by dialect: MySQL/MariaDB use backticks, Postgres
 * (and ANSI default) use double quotes. Escape the quote char by doubling.
 */
export function quoteIdent(name: string, dialect?: string | null): string {
  if (dialect === "mysql") return "`" + name.replace(/`/g, "``") + "`";
  return '"' + name.replace(/"/g, '""') + '"';
}

function sqlStr(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

/** Render a scalar literal: numbers/bools raw, everything else quoted. */
function sqlLit(raw: string, type?: FieldType): string {
  const v = coerceValue(raw, type);
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return sqlStr(v);
}

/** Build a WHERE clause (with leading space, or "") from active filters. */
export function toSqlWhere(
  filters: FilterCond[],
  fields: FieldDef[],
  dialect?: string | null,
): string {
  const parts: string[] = [];
  for (const f of usableFilters(filters)) {
    const col = quoteIdent(f.column, dialect);
    const t = fieldType(fields, f.column);
    switch (f.op) {
      case "eq":  parts.push(`${col} = ${sqlLit(f.value, t)}`); break;
      case "neq": parts.push(`${col} <> ${sqlLit(f.value, t)}`); break;
      case "gt":  parts.push(`${col} > ${sqlLit(f.value, t)}`); break;
      case "lt":  parts.push(`${col} < ${sqlLit(f.value, t)}`); break;
      case "gte": parts.push(`${col} >= ${sqlLit(f.value, t)}`); break;
      case "lte": parts.push(`${col} <= ${sqlLit(f.value, t)}`); break;
      case "like": parts.push(`${col} LIKE ${sqlStr(f.value)}`); break;
      case "ilike":
        parts.push(
          dialect === "mysql"
            ? `LOWER(${col}) LIKE LOWER(${sqlStr(f.value)})`
            : `${col} ILIKE ${sqlStr(f.value)}`,
        );
        break;
      case "in": {
        const items = listValues(f.value);
        if (items.length) parts.push(`${col} IN (${items.map((s) => sqlLit(s, t)).join(", ")})`);
        break;
      }
      case "is": parts.push(`${col} IS ${isValue(f.value)}`); break;
    }
  }
  return parts.length ? ` WHERE ${parts.join(" AND ")}` : "";
}

/** Build an ORDER BY clause (with leading space, or ""). */
export function toSqlOrderBy(sorts: SortCond[], dialect?: string | null): string {
  const parts = usableSorts(sorts).map(
    (s) => `${quoteIdent(s.column, dialect)} ${s.dir === "desc" ? "DESC" : "ASC"}`,
  );
  return parts.length ? ` ORDER BY ${parts.join(", ")}` : "";
}

// ══════════════════════════════════════════════════════════════════
// MongoDB
// ══════════════════════════════════════════════════════════════════

export function toMongoFilter(filters: FilterCond[], fields: FieldDef[] = []): Record<string, unknown> {
  const clauses: Record<string, unknown>[] = [];
  for (const f of usableFilters(filters)) {
    const c = f.column;
    const t = fieldType(fields, c);
    const v = coerceValue(f.value, t);
    switch (f.op) {
      case "eq":  clauses.push({ [c]: v }); break;
      case "neq": clauses.push({ [c]: { $ne: v } }); break;
      case "gt":  clauses.push({ [c]: { $gt: v } }); break;
      case "lt":  clauses.push({ [c]: { $lt: v } }); break;
      case "gte": clauses.push({ [c]: { $gte: v } }); break;
      case "lte": clauses.push({ [c]: { $lte: v } }); break;
      case "like":  clauses.push({ [c]: { $regex: likeToRegex(f.value) } }); break;
      case "ilike": clauses.push({ [c]: { $regex: likeToRegex(f.value), $options: "i" } }); break;
      case "in": {
        const items = listValues(f.value).map((s) => coerceValue(s, t));
        if (items.length) clauses.push({ [c]: { $in: items } });
        break;
      }
      case "is": {
        const val = isValue(f.value);
        if (val === "NULL") clauses.push({ [c]: null });
        else if (val === "NOT NULL") clauses.push({ [c]: { $ne: null } });
        else clauses.push({ [c]: val === "TRUE" });
        break;
      }
    }
  }
  if (clauses.length === 0) return {};
  if (clauses.length === 1) return clauses[0];
  // $and, not a merged object — two conditions on the same field would collide.
  return { $and: clauses };
}

export function toMongoSort(sorts: SortCond[]): Record<string, 1 | -1> | undefined {
  const usable = usableSorts(sorts);
  if (usable.length === 0) return undefined;
  const out: Record<string, 1 | -1> = {};
  for (const s of usable) out[s.column] = s.dir === "desc" ? -1 : 1;
  return out;
}

// ══════════════════════════════════════════════════════════════════
// Elasticsearch
// ══════════════════════════════════════════════════════════════════

/**
 * Prefer the `.keyword` sub-field when the mapping has one — `term` and `sort`
 * on an analyzed `text` field either miss or fail with "Fielddata is disabled".
 */
function esField(name: string, fields: FieldDef[]): string {
  const kw = `${name}.keyword`;
  return fields.some((f) => f.name === kw) ? kw : name;
}

/** term-style match for exact ops, tolerant of analyzed text fields. */
function esExact(name: string, fields: FieldDef[], v: string | number | boolean): unknown {
  if (typeof v === "string" && esField(name, fields) === name) {
    // No keyword sub-field and the value is text — match_phrase survives analysis.
    return { match_phrase: { [name]: v } };
  }
  return { term: { [esField(name, fields)]: v } };
}

/**
 * Compile filters into an ES query. `base` is the free-text part of the page's
 * search bar (query_string / match_all); it stays in `must` so scoring and the
 * text search still apply.
 */
export function toEsQuery(
  filters: FilterCond[],
  fields: FieldDef[] = [],
  base?: unknown,
): unknown {
  const must: unknown[] = [];
  const mustNot: unknown[] = [];
  for (const f of usableFilters(filters)) {
    const c = f.column;
    const t = fieldType(fields, c);
    const v = coerceValue(f.value, t);
    switch (f.op) {
      case "eq":  must.push(esExact(c, fields, v)); break;
      case "neq": mustNot.push(esExact(c, fields, v)); break;
      case "gt":  must.push({ range: { [c]: { gt: v } } }); break;
      case "lt":  must.push({ range: { [c]: { lt: v } } }); break;
      case "gte": must.push({ range: { [c]: { gte: v } } }); break;
      case "lte": must.push({ range: { [c]: { lte: v } } }); break;
      case "like":
        must.push({ wildcard: { [esField(c, fields)]: { value: likeToWildcard(f.value) } } });
        break;
      case "ilike":
        must.push({
          wildcard: { [esField(c, fields)]: { value: likeToWildcard(f.value), case_insensitive: true } },
        });
        break;
      case "in": {
        const items = listValues(f.value).map((s) => coerceValue(s, t));
        if (items.length) {
          must.push({
            bool: { should: items.map((i) => esExact(c, fields, i)), minimum_should_match: 1 },
          });
        }
        break;
      }
      case "is": {
        const val = isValue(f.value);
        if (val === "NULL") mustNot.push({ exists: { field: c } });
        else if (val === "NOT NULL") must.push({ exists: { field: c } });
        else must.push({ term: { [c]: val === "TRUE" } });
        break;
      }
    }
  }
  if (must.length === 0 && mustNot.length === 0) return base ?? { match_all: {} };
  return {
    bool: {
      must: base ? [base] : [],
      filter: must,
      ...(mustNot.length ? { must_not: mustNot } : {}),
    },
  };
}

export function toEsSort(sorts: SortCond[], fields: FieldDef[] = []): unknown[] | undefined {
  const usable = usableSorts(sorts);
  if (usable.length === 0) return undefined;
  return usable.map((s) => ({
    [esField(s.column, fields)]: { order: s.dir, unmapped_type: "keyword" },
  }));
}

// ── Date values ─────────────────────────────────────────────────────────────
//
// A date filter's value is stored as an ISO instant (UTC) so every backend reads
// one unambiguous string; the picker edits it in the viewer's local time.

/** Ops that compare a date to one instant — the ones a date picker can answer. */
export const DATE_OPS: FilterOp[] = ["gte", "lte", "gt", "lt", "eq", "neq"];

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO instant → `YYYY-MM-DDTHH:mm:ss` in local time, for `<input type="datetime-local">`. */
export function isoToLocalInput(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** `datetime-local` value (local time) → ISO instant; "" when cleared. */
export function localInputToIso(local: string): string {
  if (!local) return "";
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

/** Short local rendering of an ISO instant for chips — the raw string is unreadable. */
export function formatDateValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
