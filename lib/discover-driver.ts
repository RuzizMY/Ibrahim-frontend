// PLAN_7 T2 — the seam that lets one Discover implementation serve two stores.
//
// `DiscoverView` is 900 lines of query bar, field list, structured filters, sorts,
// paging, histogram, saved searches and tabs. Copying it to point at platform
// telemetry would produce two files that diverge within a month (decision D7), so
// instead the *transport and query compilation* move behind this interface and the
// component keeps only UI state.
//
// The ES-proxy driver below is the default and reproduces the shipped behaviour
// exactly — `/elasticsearch/discover` rendering and behaving identically after the
// refactor is the acceptance test for it.

import type { ReactNode } from "react";
import { api } from "@/lib/api";
import type { LogSearchInput, TelemetryFilter } from "@/lib/api/endpoints/telemetry";
import {
  toEsQuery,
  toEsSort,
  usableFilters,
  usableSorts,
  type FieldDef,
  type FilterCond,
  type SortCond,
} from "@/lib/query-filter";

export interface DiscoverDoc {
  id: string;
  /** concrete index a hit came from; blank for stores that do not expose one */
  index: string;
  source: Record<string, unknown>;
}

/** What the user has expressed in the UI, before any store gets involved. */
export interface DiscoverQuery {
  text: string;
  filters: FilterCond[];
  sorts: SortCond[];
  /** relative anchor (`now-1h`) or an ISO instant (custom range), or null for "all time" */
  from: string | null;
  /** ISO upper bound of a custom range; absent / null = now */
  to?: string | null;
}

export interface DiscoverPaging {
  offset: number;
  limit: number;
}

export interface HistogramPoint {
  /** raw bucket key — the view formats it */
  key: number | string;
  hits: number;
}

export interface FacetBucket {
  value: string;
  count: number;
}

export interface DiscoverDriver {
  /** query-key namespace; must be stable per (driver, source, index) */
  id: string;
  /** breadcrumb: the store, then what inside it */
  sourceLabel: string;
  indexLabel: string;
  searchPlaceholder: string;
  /**
   * docs/CLICKHOUSE.md §9 — the "?" beside the query bar: the store's query syntax. Platform
   * telemetry only; the customer explorer keeps Elasticsearch's own query_string.
   */
  queryHelp?: ReactNode;

  fields(): Promise<FieldDef[]>;
  /**
   * Which field carries time, given the resolved field list. Returning null means
   * "no time field" and the view drops sorting, the range picker and the histogram.
   */
  resolveTimeField(fields: FieldDef[]): string | null;

  search(
    query: DiscoverQuery,
    paging: DiscoverPaging,
    ctx: { fields: FieldDef[]; timeField: string | null },
  ): Promise<{ docs: DiscoverDoc[]; total: number; warnings?: string[] }>;

  histogram(
    query: DiscoverQuery,
    interval: string,
    ctx: { fields: FieldDef[]; timeField: string | null },
  ): Promise<HistogramPoint[]>;

  /**
   * Present = the left panel shows clickable top-values facets above the field
   * list. Keys are field names, in display order. The view manages the selection
   * as `in` filters, so it sends the query with those excluded — a facet that
   * honoured its own selection could never offer a second value to combine.
   */
  facets?: (query: DiscoverQuery) => Promise<Record<string, FacetBucket[]>>;
  /** Facet heading per field (`service.name` → "Service"); an unlisted field shows its name. */
  facetTitles?: Record<string, string>;
  /** Display text for a facet value — a node id shown as the node's name. The filter keeps the raw value. */
  facetValueLabel?: (field: string, value: string) => string;
  /** Filters a fresh tab opens with (a deep link's `?service=`). Loaded once, then editable like any other. */
  initialFilters?: FilterCond[];
  /** Fired with the applied filters whenever they change — lets a page keep its URL in step. */
  onFiltersChange?: (filters: FilterCond[]) => void;

  /** Present = the saved-search menu and Save button are shown, bound to this source. */
  savedSearch?: { sourceId: string; indexPattern: string };
  /**
   * Present = saved VIEWS for a platform explorer (`/telemetry/saved-views`): query,
   * every filter with its operator, the columns and the window. Mutually exclusive
   * with `savedSearch`, which is bound to a connected source.
   */
  savedViews?: { signal: "logs" | "traces" | "events" };
  /** Present = a Console tab. ES-only; the platform store has no raw query surface. */
  renderConsole?: (query: DiscoverQuery, ctx: { fields: FieldDef[] }) => ReactNode;
  /** Present = a Health tab. */
  renderHealth?: () => ReactNode;
  /** Replaces the default document drawer in the right panel. */
  renderDoc?: (doc: DiscoverDoc, ctx: { addFilter: (f: FilterCond) => void }) => ReactNode;
  /**
   * Extra controls in the toolbar, right of the time-range picker (e.g. live
   * tail). Handed the query as it stands, so a control can act on the search the
   * person is looking at — that is what "alert on this search" ships.
   */
  renderToolbar?: (ctx: { query: DiscoverQuery }) => ReactNode;
  /** Rows to prepend to the table — the live tail's buffer, newest first. */
  liveDocs?: DiscoverDoc[];
  /**
   * DATADOG_IMPLT_2 O7 — the ranges this store accepts. Present = no "All time" option: the
   * platform store refuses an unbounded query (`time_range_required`) and a range past its
   * ceiling, so the picker offers only what will be answered.
   */
  timeRanges?: Array<{ label: string; from: string }>;
  /** the range a fresh tab opens on; defaults to the first of `timeRanges` */
  defaultFrom?: string;
  /** the widest custom range the store answers (O7's ceiling); omitted = unbounded */
  maxRangeDays?: number;
}

/** Logs and traces: the plane refuses wider than 7 days by default. */
export const TELEMETRY_TIME_RANGES = [
  { label: "Last 15 minutes", from: "now-15m" },
  { label: "Last 1 hour", from: "now-1h" },
  { label: "Last 24 hours", from: "now-24h" },
  { label: "Last 7 days", from: "now-7d" },
];

/** Events: a lower-volume store, 90 days by default. */
export const EVENT_TIME_RANGES = [
  ...TELEMETRY_TIME_RANGES,
  { label: "Last 30 days", from: "now-30d" },
  { label: "Last 90 days", from: "now-90d" },
];

// ---- Elasticsearch proxy driver (the shipped behaviour) --------------------

/** Candidate time fields, in priority order — the first present in the mapping wins. */
const TIME_CANDIDATES = [
  "@timestamp",
  "timestamp",
  "@time",
  "time",
  "created_at",
  "createdAt",
  "event_time",
  "eventTime",
  "date",
];

/* eslint-disable @typescript-eslint/no-explicit-any */
function parseEsSearch(res: unknown): { docs: DiscoverDoc[]; total: number } {
  const hits = (res as any)?.hits?.hits;
  const docs: DiscoverDoc[] = Array.isArray(hits)
    ? hits.map((h: any) => ({
        id: String(h?._id ?? ""),
        index: String(h?._index ?? ""),
        source: h?._source && typeof h._source === "object" ? h._source : {},
      }))
    : [];
  const totalRaw = (res as any)?.hits?.total;
  const total =
    typeof totalRaw === "number"
      ? totalRaw
      : typeof totalRaw?.value === "number"
        ? totalRaw.value
        : docs.length;
  return { docs, total };
}

function parseEsHistogram(res: { items: unknown[] } | undefined): HistogramPoint[] {
  return (res?.items ?? []).map((b: any) => ({
    key: b?.key_as_string ?? b?.key ?? 0,
    hits: typeof b?.doc_count === "number" ? b.doc_count : 0,
  }));
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface EsDriverOptions {
  sourceId: string;
  index: string;
  renderConsole?: DiscoverDriver["renderConsole"];
  renderHealth?: DiscoverDriver["renderHealth"];
}

/**
 * Customer-owned Elasticsearch through the shipped query proxy. Unchanged
 * behaviour: the same `api.query.es.*` calls, the same compiled query, the same
 * `sourceId`-scoped saved searches.
 */
export function esDiscoverDriver(opts: EsDriverOptions): DiscoverDriver {
  const { sourceId, index } = opts;

  const compile = (query: DiscoverQuery, fields: FieldDef[]) => {
    const text = query.text.trim();
    const textPart = text ? { query_string: { query: text } } : { match_all: {} };
    return toEsQuery(query.filters, fields, textPart);
  };

  const timeRangeOf = (query: DiscoverQuery, timeField: string | null) =>
    timeField
      ? { field: timeField, ...(query.from ? { from: query.from } : {}), ...(query.to ? { to: query.to } : {}) }
      : undefined;

  return {
    id: `es:${sourceId}:${index}`,
    sourceLabel: sourceId,
    indexLabel: index,
    searchPlaceholder: "Search... (e.g. level:error AND service:api-gateway)",
    savedSearch: { sourceId, indexPattern: index },
    renderConsole: opts.renderConsole,
    renderHealth: opts.renderHealth,

    fields: async () => (await api.query.es.fields(sourceId, index)).items.map((name) => ({ name })),

    resolveTimeField: (fields) => {
      const names = new Set(fields.map((f) => f.name));
      return TIME_CANDIDATES.find((c) => names.has(c)) ?? null;
    },

    search: async (query, paging, ctx) => {
      // an explicit sort from the filter bar wins; otherwise newest-first on the
      // detected time field, exactly as before the driver seam existed
      const sort =
        toEsSort(query.sorts, ctx.fields) ??
        (ctx.timeField ? [{ [ctx.timeField]: { order: "desc", unmapped_type: "date" } }] : undefined);
      const res = await api.query.es.search(sourceId, {
        index,
        query: compile(query, ctx.fields),
        from: paging.offset,
        size: paging.limit,
        sort,
        timeRange: timeRangeOf(query, ctx.timeField),
      });
      return parseEsSearch(res);
    },

    histogram: async (query, interval, ctx) => {
      const timeRange = timeRangeOf(query, ctx.timeField);
      if (!timeRange) return [];
      const res = await api.query.es.histogram(sourceId, {
        index,
        query: compile(query, ctx.fields),
        interval,
        timeRange,
      });
      return parseEsHistogram(res);
    },
  };
}

// ---- platform telemetry driver (PLAN_7 T2) ---------------------------------

/**
 * The UI's filter vocabulary is wider than the read API's on one axis only: `is`
 * (NULL / NOT NULL / TRUE / FALSE) has no single operator server-side, so it is
 * translated here rather than smuggled through as a value.
 */
function toTelemetryFilters(filters: FilterCond[]): TelemetryFilter[] {
  const out: TelemetryFilter[] = [];
  for (const f of usableFilters(filters)) {
    if (f.op === "is") {
      const v = f.value.trim().toUpperCase();
      if (v === "NULL") out.push({ field: f.column, op: "missing" });
      else if (v === "NOT NULL") out.push({ field: f.column, op: "exists" });
      else out.push({ field: f.column, op: "eq", value: v === "TRUE" ? "true" : "false" });
      continue;
    }
    out.push({ field: f.column, op: f.op, value: f.value });
  }
  return out;
}

/**
 * A `@timestamp` bound picked in the filter bar IS the search window: left as a plain
 * filter it would be ANDed with the range picker's `now-24h`, and "since last Monday"
 * would quietly answer only the last day. The filter still rides along, so a strict
 * `gt`/`lt` keeps its exclusive edge.
 */
function telemetryWindow(
  filters: FilterCond[],
  from: string | null | undefined,
  to?: string | null,
): { from?: string; to?: string } {
  let lower: string | undefined;
  let upper: string | undefined;
  for (const f of usableFilters(filters)) {
    if (f.column !== "@timestamp" || Number.isNaN(Date.parse(f.value))) continue;
    if (f.op === "gt" || f.op === "gte") lower = !lower || f.value > lower ? f.value : lower;
    if (f.op === "lt" || f.op === "lte") upper = !upper || f.value < upper ? f.value : upper;
  }
  return {
    ...(lower ? { from: lower } : from ? { from } : {}),
    ...(upper ? { to: upper } : to ? { to } : {}),
  };
}

const toTelemetryInput = (query: DiscoverQuery): LogSearchInput => ({
  q: query.text.trim() || undefined,
  filters: toTelemetryFilters(query.filters),
  sorts: usableSorts(query.sorts).map((s) => ({ field: s.column, direction: s.dir })),
  ...telemetryWindow(query.filters, query.from, query.to),
});

export interface TelemetryDriverOptions {
  /** extra filters the page pins — e.g. a node drawer's Logs tab pinned to its host */
  scope?: TelemetryFilter[];
  /** a pinned OR — at least one group matches (e.g. this app's id, OR a service linked to it) */
  scopeAnyOf?: TelemetryFilter[][];
  scopeLabel?: string;
  renderDoc?: DiscoverDriver["renderDoc"];
  renderToolbar?: DiscoverDriver["renderToolbar"];
  /** offer saved views (only honoured when nothing is pinned — see `savedViews` below) */
  savedViews?: boolean;
  liveDocs?: DiscoverDoc[];
  facetValueLabel?: DiscoverDriver["facetValueLabel"];
  initialFilters?: DiscoverDriver["initialFilters"];
  onFiltersChange?: DiscoverDriver["onFiltersChange"];
  queryHelp?: DiscoverDriver["queryHelp"];
}

/** Friendly headings for the log facet axes the plane returns (`FACET_FIELDS` server-side). */
export const LOG_FACET_TITLES: Record<string, string> = {
  "service.name": "Service",
  severity: "Severity",
  nodeId: "Node",
  source: "Ingest type",
  sourceId: "Source",
  "host.name": "Host",
  "container.name": "Container",
  "k8s.namespace.name": "Namespace",
};

/** Platform telemetry — `ibrahim-logs`, ours, never the query proxy. */
export function telemetryDiscoverDriver(opts: TelemetryDriverOptions = {}): DiscoverDriver {
  const scope = opts.scope ?? [];
  const anyOf = opts.scopeAnyOf?.length ? opts.scopeAnyOf : undefined;
  const withScope = (input: LogSearchInput): LogSearchInput => ({
    ...input,
    filters: [...scope, ...(input.filters ?? [])],
    ...(anyOf ? { anyOf } : {}),
  });

  return {
    id: `telemetry:logs:${JSON.stringify(scope)}${anyOf ? `:any:${JSON.stringify(anyOf)}` : ""}`,
    sourceLabel: "Platform telemetry",
    indexLabel: opts.scopeLabel ?? "logs",
    searchPlaceholder: 'Search... (e.g. severity:ERROR AND "connection refused")',
    queryHelp: opts.queryHelp,
    renderDoc: opts.renderDoc,
    renderToolbar: opts.renderToolbar,
    liveDocs: opts.liveDocs,
    // a scoped explorer (a node's or an app's logs) is not offered views: a view saved
    // there would not carry the pinned scope, and opening it on /logs would widen it
    savedViews: scope.length === 0 && !anyOf && opts.savedViews ? { signal: "logs" } : undefined,
    facetTitles: LOG_FACET_TITLES,
    facetValueLabel: opts.facetValueLabel,
    initialFilters: opts.initialFilters,
    onFiltersChange: opts.onFiltersChange,
    timeRanges: TELEMETRY_TIME_RANGES,
    defaultFrom: "now-24h",
    maxRangeDays: 7,

    fields: async () =>
      (await api.telemetry.logs.fields()).items.map((f) => ({
        name: f.name,
        type: f.type === "date" ? "date" : f.type === "bool" ? "bool" : "string",
      })),

    // every telemetry document carries @timestamp by contract (§4) — there is no
    // detection to do, and no "this store has no time field" branch to support
    resolveTimeField: () => "@timestamp",

    search: async (query, paging) => {
      const res = await api.telemetry.logs.search(
        withScope({ ...toTelemetryInput(query), offset: paging.offset, limit: paging.limit }),
      );
      return {
        docs: res.items.map((h) => ({ id: h.id, index: "", source: h.source })),
        total: res.total,
        warnings: res.warnings,
      };
    },

    histogram: async (query, interval) => {
      const res = await api.telemetry.logs.histogram({ ...withScope(toTelemetryInput(query)), interval });
      return res.items.map((b) => ({ key: b.key_as_string ?? b.key, hits: b.doc_count }));
    },

    facets: async (query) => {
      const res = await api.telemetry.logs.facets(withScope(toTelemetryInput(query)));
      return res.items;
    },
  };
}

// ---- platform events driver (DATADOG_IMPLT_2 O7) --------------------------

/**
 * `ibrahim-events` — alerts, deployments, audit entries and the agent lifecycle. The same
 * structured input and the same UI as `/logs` (D7: a driver, not a fork); the query bar
 * searches kind / resourceType / resourceId / actor, so `kind:node.*` finds every agent event.
 */
export function eventsDiscoverDriver(opts: { queryHelp?: ReactNode } = {}): DiscoverDriver {
  return {
    id: "telemetry:events",
    sourceLabel: "Platform events",
    indexLabel: "events",
    searchPlaceholder: 'Search... (e.g. kind:node.* OR kind:"alert.incident_failed")',
    queryHelp: opts.queryHelp,
    timeRanges: EVENT_TIME_RANGES,
    defaultFrom: "now-24h",
    maxRangeDays: 90,

    fields: async () =>
      (await api.telemetry.events.fields()).items.map((f) => ({
        name: f.name,
        type: f.type === "date" ? "date" : "string",
      })),

    resolveTimeField: () => "@timestamp",

    search: async (query, paging) => {
      const res = await api.telemetry.events.search({
        ...toTelemetryInput(query),
        offset: paging.offset,
        limit: paging.limit,
      });
      return {
        docs: res.items.map((h) => ({ id: h.id, index: "", source: h.source })),
        total: res.total,
        warnings: res.warnings,
      };
    },

    histogram: async (query, interval) => {
      const res = await api.telemetry.events.histogram({ ...toTelemetryInput(query), interval });
      return res.items.map((b) => ({ key: b.key_as_string ?? b.key, hits: b.doc_count }));
    },

    facets: async (query) => (await api.telemetry.events.facets(toTelemetryInput(query))).items,
  };
}

/** Shared by both drivers and the pages that embed them. */
export const telemetryScope = toTelemetryFilters;
