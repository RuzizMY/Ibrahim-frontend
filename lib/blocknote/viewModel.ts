// The M1 "views over child pages" model — pure functions behind the
// tableView / kanbanView / calendarView / timelineView blocks.
//
// A view block's props are written by the backend's template fixtures as well
// as by this editor, so everything here reads them defensively: `filters` and
// `properties` are real arrays in storage, but a pasted block (BlockNote
// round-trips props through HTML attributes on copy/paste) can hand back a
// string, and an older page may simply lack a key. Reading never rewrites the
// props — the persisted shape stays exactly what was written.

export type ViewFilterOperator = "equals" | "notEquals" | "withinDays";

export interface ViewFilter {
  property: string;
  operator: ViewFilterOperator;
  value: unknown;
}

export interface ViewConfig {
  title: string;
  source: "children";
  sourcePageId?: string;
  groupBy?: string;
  sortBy?: string;
  sortDirection: "asc" | "desc";
  dateProperty?: string;
  endDateProperty?: string;
  filters: ViewFilter[];
  /** explicit column list; otherwise the union of the rows' property keys */
  properties?: string[];
}

/** One child page, as a view sees it. */
export interface ViewRow {
  id: string;
  title: string;
  icon: unknown;
  properties: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/**
 * Optional per-property hints a source page may carry in
 * `properties.schema` (the task-tracker fixture does): option order drives
 * kanban lanes and select sorting.
 */
export type PropertySchema = Record<string, { type?: string; options?: string[] }>;

/** Pseudo-properties every row has, addressable by filters and sorts. */
const PSEUDO = new Set(["title", "createdAt", "updatedAt"]);

const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

export function readViewConfig(props: Record<string, unknown>): ViewConfig {
  const filters = Array.isArray(props.filters)
    ? (props.filters as unknown[]).filter(
        (f): f is ViewFilter =>
          !!f &&
          typeof f === "object" &&
          typeof (f as ViewFilter).property === "string" &&
          ["equals", "notEquals", "withinDays"].includes((f as ViewFilter).operator),
      )
    : [];
  const properties = Array.isArray(props.properties)
    ? (props.properties as unknown[]).filter((p): p is string => typeof p === "string")
    : undefined;
  return {
    title: typeof props.title === "string" ? props.title : "",
    source: "children",
    sourcePageId: str(props.sourcePageId),
    groupBy: str(props.groupBy),
    sortBy: str(props.sortBy),
    sortDirection: props.sortDirection === "desc" ? "desc" : "asc",
    dateProperty: str(props.dateProperty),
    endDateProperty: str(props.endDateProperty),
    filters,
    properties: properties && properties.length > 0 ? properties : undefined,
  };
}

export function readPropertySchema(pageProperties: Record<string, unknown> | undefined): PropertySchema {
  const raw = pageProperties?.schema;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: PropertySchema = {};
  for (const [key, spec] of Object.entries(raw as Record<string, unknown>)) {
    if (!spec || typeof spec !== "object") continue;
    const s = spec as Record<string, unknown>;
    out[key] = {
      type: typeof s.type === "string" ? s.type : undefined,
      options: Array.isArray(s.options)
        ? (s.options as unknown[]).filter((o): o is string => typeof o === "string")
        : undefined,
    };
  }
  return out;
}

export function propertyValue(row: ViewRow, key: string): unknown {
  if (key === "title") return row.title;
  if (key === "createdAt") return row.createdAt;
  if (key === "updatedAt") return row.updatedAt;
  return row.properties[key];
}

export const isEmptyValue = (v: unknown): boolean =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

function sameValue(a: unknown, b: unknown): boolean {
  if (isEmptyValue(a) && isEmptyValue(b)) return true;
  if (isEmptyValue(a) || isEmptyValue(b)) return false;
  return a === b || String(a) === String(b);
}

/** A date from a cell: ISO string, `YYYY-MM-DD`, epoch ms, or `{ start }`. */
export function parseDate(v: unknown): Date | null {
  if (v && typeof v === "object" && !Array.isArray(v) && "start" in v) {
    return parseDate((v as { start: unknown }).start);
  }
  if (typeof v === "number") return Number.isFinite(v) ? new Date(v) : null;
  if (typeof v !== "string" || !v) return null;
  // a bare date is a calendar day, not UTC midnight — parse it as local time so
  // it does not slide to the previous day west of Greenwich
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
  // ISO datetimes only: V8's lenient parser reads "Sprint 1" as a date
  if (!/^\d{4}-\d{2}-\d{2}T/.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

const DAY_MS = 86_400_000;

export interface FilterContext {
  /** substituted for the "@me" value */
  userId?: string | null;
  now?: Date;
}

export function matchesFilter(row: ViewRow, f: ViewFilter, ctx: FilterContext = {}): boolean {
  const actual = propertyValue(row, f.property);
  const target = f.value === "@me" ? (ctx.userId ?? null) : f.value;

  if (f.operator === "withinDays") {
    const days = Number(target);
    const date = parseDate(actual);
    if (!date || !Number.isFinite(days)) return false;
    const now = (ctx.now ?? new Date()).getTime();
    return Math.abs(now - date.getTime()) <= days * DAY_MS;
  }

  // a list cell (tags, people) matches when any element does
  const hit = Array.isArray(actual) && actual.length > 0
    ? actual.some((v) => sameValue(v, target))
    : sameValue(actual, target);
  return f.operator === "equals" ? hit : !hit;
}

export function applyFilters(rows: ViewRow[], filters: ViewFilter[], ctx: FilterContext = {}): ViewRow[] {
  if (filters.length === 0) return rows;
  return rows.filter((r) => filters.every((f) => matchesFilter(r, f, ctx)));
}

function compareValues(a: unknown, b: unknown, options?: string[]): number {
  if (options && options.length > 0) {
    const ia = options.indexOf(String(a));
    const ib = options.indexOf(String(b));
    if (ia !== -1 || ib !== -1) return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);
  }
  if (typeof a === "number" && typeof b === "number") return a - b;
  const da = parseDate(a);
  const db = parseDate(b);
  if (da && db && typeof a !== "number" && typeof b !== "number") return da.getTime() - db.getTime();
  return formatValue(a).localeCompare(formatValue(b), undefined, { numeric: true, sensitivity: "base" });
}

/** Stable sort; empty values always sink to the bottom, whichever the direction. */
export function sortRows(
  rows: ViewRow[],
  sortBy: string | undefined,
  direction: "asc" | "desc",
  schema: PropertySchema = {},
): ViewRow[] {
  if (!sortBy) return rows;
  const options = schema[sortBy]?.options;
  const sign = direction === "desc" ? -1 : 1;
  return rows
    .map((row, i) => ({ row, i }))
    .sort((x, y) => {
      const a = propertyValue(x.row, sortBy);
      const b = propertyValue(y.row, sortBy);
      const ea = isEmptyValue(a);
      const eb = isEmptyValue(b);
      if (ea || eb) return ea === eb ? x.i - y.i : ea ? 1 : -1;
      return sign * compareValues(a, b, options) || x.i - y.i;
    })
    .map((x) => x.row);
}

/** Columns: the explicit list, else every property key any row carries (first-seen order). */
export function columnsFor(rows: ViewRow[], config: ViewConfig, schema: PropertySchema = {}): string[] {
  if (config.properties) return config.properties;
  const seen = new Set<string>(Object.keys(schema));
  for (const r of rows) for (const k of Object.keys(r.properties)) if (k !== "schema") seen.add(k);
  return [...seen].filter((k) => !PSEUDO.has(k));
}

/** Kanban lanes: schema options first (in order), then values seen in rows; "" is the no-value lane. */
export function laneValues(rows: ViewRow[], groupBy: string, schema: PropertySchema = {}): string[] {
  const lanes = [...(schema[groupBy]?.options ?? [])];
  let hasEmpty = false;
  for (const r of rows) {
    const v = laneOf(r, groupBy);
    if (v === "") hasEmpty = true;
    else if (!lanes.includes(v)) lanes.push(v);
  }
  return hasEmpty ? [...lanes, ""] : lanes;
}

/** The lane a row sits in — a list cell groups under its first element. */
export function laneOf(row: ViewRow, groupBy: string): string {
  const v = propertyValue(row, groupBy);
  const first = Array.isArray(v) ? v[0] : v;
  return isEmptyValue(first) ? "" : String(first);
}

export function formatValue(v: unknown): string {
  if (isEmptyValue(v)) return "";
  if (Array.isArray(v)) return v.map(formatValue).filter(Boolean).join(", ");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("start" in o) return [o.start, o.end].filter((x) => !isEmptyValue(x)).map(String).join(" → ");
    if (typeof o.name === "string") return o.name;
    return JSON.stringify(v);
  }
  return String(v);
}

/** `dueDate` → "Due date", `pm_owner` → "Pm owner". */
export function humanize(key: string): string {
  const spaced = key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Best guess at the date column when a calendar/timeline block names none. */
export function guessDateProperty(rows: ViewRow[], schema: PropertySchema = {}): string {
  const typed = Object.entries(schema).find(([, s]) => s.type === "date");
  if (typed) return typed[0];
  for (const r of rows) {
    for (const [k, v] of Object.entries(r.properties)) {
      if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return k;
    }
  }
  return "updatedAt";
}
