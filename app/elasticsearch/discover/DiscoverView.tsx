"use client";

import { useState, useEffect, useMemo, useCallback, useRef, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, Filter, Plus, X, Database, RefreshCw, Save, Play, Code, BarChart2, ChevronDown, ChevronLeft, ChevronRight, Trash2, Inbox, Maximize2, Minimize2 } from "lucide-react";
import { JsonViewer } from "@/components/ui/json-viewer";
import { ScrollArea } from "@/components/ui/scroll-area";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { isApiError } from "@/lib/api";
import { QueryBarFeedback } from "@/components/telemetry/QueryBarFeedback";
import { useSavedSearches, useCreateSavedSearch, useDeleteSavedSearch } from "@/hooks/api";
import { toast } from "@/components/api/toast";
import { QueryState } from "@/components/api/QueryState";
import { PanelHeader, Meta } from "@/components/ops";
import { chartGrid, chartAxis, chartTooltip, chartBar, barFill } from "@/lib/chart-theme";
import { useLayoutStore } from "@/lib/store";
import { useDiscoverTabs } from "@/lib/discover-tabs";
import { FilterBar } from "@/components/query/FilterBar";
import { TimeRangePicker } from "@/components/query/TimeRangePicker";
import { SavedViewsMenu } from "@/components/query/SavedViewsMenu";
import { autoInterval, isCustomRange, rangeDurationMs, rangeLabel as formatRangeLabel } from "@/lib/time-range";
import { ResultExportButtons } from "@/components/query/ResultExportButtons";
import { ResultGrid, type GridColumn } from "@/components/query/ResultGrid";
import { DiscoverToolbar, ToolbarDivider, ToolbarSpacer, ToolbarCount } from "@/components/query/DiscoverToolbar";
import type { ResultSet } from "@/lib/sheet-export";
import { useQueryFilters } from "@/hooks/useQueryFilters";
import { newFilter, type FieldDef, type FilterCond } from "@/lib/query-filter";
import type { DiscoverDoc, DiscoverDriver, DiscoverQuery } from "@/lib/discover-driver";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// ---- View-local types ------------------------------------------------------
//
// Everything store-specific (transport, query compilation, response shapes) lives
// behind `DiscoverDriver`. What is left here is UI state.

interface ChartPoint {
  time: string;
  hits: number;
}

const PAGE_SIZES = [25, 50, 100, 200, 500];

// Time range presets. `from: null` = no range filter at all — the same default
// the Console tab uses (`{"query":{"match_all":{}}}`), so every tab starts from
// the identical query instead of the table silently hiding anything older than
// the window.
const TIME_RANGES: { label: string; from: string | null }[] = [
  { label: "All time", from: null },
  { label: "Last 15 minutes", from: "now-15m" },
  { label: "Last 1 hour", from: "now-1h" },
  { label: "Last 24 hours", from: "now-24h" },
  { label: "Last 7 days", from: "now-7d" },
  { label: "Last 30 days", from: "now-30d" },
];

// Histogram bucket size per range. `min_doc_count: 0` fills empty buckets, so a
// fixed 5m interval over a wide/unbounded range would blow the 65 536 bucket cap.
const HISTOGRAM_INTERVALS: Record<string, string> = {
  "now-15m": "30s",
  "now-1h": "2m",
  "now-24h": "30m",
  "now-7d": "3h",
  "now-30d": "12h",
  "now-90d": "1d",
};
const ALL_TIME_INTERVAL = "1d";

// Read a possibly-dotted field path out of an _source object.
function getByPath(obj: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
    obj,
  );
}

function fmtValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function shortTime(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  const d = typeof v === "number" ? new Date(v) : new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// ---- Right-panel document details ------------------------------------------

const DocDetails = ({
  doc,
  onQuery,
  onVisualize,
  onDetails,
}: {
  doc: DiscoverDoc;
  onQuery: () => void;
  onVisualize: () => void;
  onDetails: () => void;
}) => {
  return (
    <div className="p-4 flex flex-col h-full">
      <div className="grid grid-cols-3 gap-2 mb-6 shrink-0">
        <Button variant="default" size="sm" className="w-full text-xs" onClick={onQuery}>
          <Search className="mr-1.5 size-3.5" />
          Query
        </Button>
        <Button variant="secondary" size="sm" className="w-full text-xs" onClick={onVisualize}>
          <BarChart2 className="mr-1.5 size-3.5" />
          Visualize
        </Button>
        <Button variant="outline" size="sm" className="w-full text-xs" onClick={onDetails}>
          <Code className="mr-1.5 size-3.5" />
          Details
        </Button>
      </div>

      <div className="space-y-4 flex-1 overflow-y-auto">
        <div>
          <div className="mb-1.5 tabular-nums text-[11px] font-medium text-fg-subtle">Index</div>
          <div className="rounded-md border border-border bg-elev-2 px-2 py-1.5 tabular-nums text-xs text-foreground break-all">
            {doc.index || "—"}
          </div>
        </div>
        <div>
          <div className="mb-1.5 tabular-nums text-[11px] font-medium text-fg-subtle">ID</div>
          <div className="rounded-md border border-border bg-elev-2 px-2 py-1.5 tabular-nums text-xs text-foreground break-all">
            {doc.id}
          </div>
        </div>
        <div>
          <div className="mb-2 tabular-nums text-[11px] font-medium text-fg-subtle">Source</div>
          <JsonViewer data={doc.source} />
        </div>
        <div className="pt-4 flex gap-2">
          <Button variant="outline" className="w-full text-xs h-8">View Surrounding</Button>
          <Button variant="outline" className="w-full text-xs h-8">Copy Link</Button>
        </div>
      </div>
    </div>
  );
};

/**
 * One Discover tab. The store it reads arrives as a `driver` prop, so the same
 * component serves customer-owned Elasticsearch through the query proxy and the
 * platform's own telemetry store (PLAN_7 T2, decision D7) — and several instances
 * can stay mounted side by side, each with its own columns, filters, paging and
 * time range.
 *
 * `visible` is false for background tabs — they stay mounted (that is the whole
 * point) but skip the charts, whose ResponsiveContainer measures 0 under
 * `display:none` and would render blank on the way back.
 */
export function DiscoverView({
  driver,
  visible,
  toolbarLeft,
}: {
  driver: DiscoverDriver;
  visible: boolean;
  /** Replaces the `source / index` crumb at the left of the toolbar — `/logs` puts its view switcher there. */
  toolbarLeft?: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeTab, setActiveTab] = useState("table");
  // Columns picked from the "Available Fields" panel. Empty = show a document summary.
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  // Pagination — backend LIMIT/OFFSET via ES `size`/`from`.
  const [pageSize, setPageSize] = useState(50);
  const [pageOffset, setPageOffset] = useState(0);
  // Full-height table: hides the tab strip and the histogram card above the rows.
  const [tableExpanded, setTableExpanded] = useState(false);
  // Checked rows are an export scope and nothing else: Discover has no write
  // path, so a checkbox here must not imply one.
  const [selectedDocs, setSelectedDocs] = useState<Set<string>>(new Set());
  // null = no time filter (matches the Console tab's raw match_all). A driver that
  // declares its ranges (the platform store, O7) never offers null — it would be refused.
  const timeRanges: { label: string; from: string | null }[] = driver.timeRanges ?? TIME_RANGES;
  const [rangeFrom, setRangeFrom] = useState<string | null>(() =>
    driver.timeRanges ? (driver.defaultFrom ?? driver.timeRanges[0]?.from ?? null) : null,
  );
  // ISO upper bound of a custom range; null = now
  const [rangeTo, setRangeTo] = useState<string | null>(null);
  const rangeValue = useMemo(() => ({ from: rangeFrom, to: rangeTo }), [rangeFrom, rangeTo]);
  const rangeLabel = formatRangeLabel(rangeValue, timeRanges);

  // Structured column filters + sort (shared with SQL / Mongo Discover).
  const filterCtl = useQueryFilters();
  const { filters: appliedFilters, sorts: appliedSorts } = filterCtl.appliedQuery;

  // A deep link's filters, loaded once as ordinary applied filters so they show as chips
  // and facet selections the person can remove. Reporting waits until they are in, or
  // the first report (no filters yet) would wipe the very URL they came from.
  const seeded = useRef(false);
  const initialFilters = driver.initialFilters;
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    if (initialFilters?.length) filterCtl.load({ filters: initialFilters, sorts: [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onFiltersChange = useRef(driver.onFiltersChange);
  onFiltersChange.current = driver.onFiltersChange;
  const reportedOnce = useRef(false);
  useEffect(() => {
    if (!reportedOnce.current) {
      reportedOnce.current = true;
      if (initialFilters?.length) return;
    }
    onFiltersChange.current?.(appliedFilters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedFilters]);

  const { setRightPanel, closeRightPanel } = useLayoutStore();
  const openTab = useDiscoverTabs((s) => s.openTab);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  // Clean up right panel on unmount
  useEffect(() => {
    return () => closeRightPanel();
  }, [closeRightPanel]);

  // Esc leaves the expanded table — the tab strip is hidden while it's on, so
  // the toolbar button isn't the only way out. Only the visible tab listens,
  // otherwise every background tab would swallow the same key.
  useEffect(() => {
    if (!tableExpanded || !visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTableExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tableExpanded, visible]);

  // Debounce the search text before it feeds the query keys
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 400);
    return () => clearTimeout(t);
  }, [query]);

  // Any change to the result set resets to the first page.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPageOffset(0);
  }, [debouncedQuery, appliedFilters, appliedSorts, pageSize, rangeFrom, rangeTo]);

  // Real field list from the store's schema, independent of query text/filters.
  // Resolved first so the time field can be picked before search/histogram run.
  const fieldsQuery = useQuery({
    queryKey: ["discover-fields", driver.id],
    queryFn: () => driver.fields(),
  });

  // The schema is what tells the query compilers about `.keyword` sub-fields and
  // field types, and it resolves independently of the search — so filters compile
  // from it rather than from the result-derived list below (which would be a cycle).
  const fields = useMemo<FieldDef[]>(() => fieldsQuery.data ?? [], [fieldsQuery.data]);
  const fieldNames = useMemo(() => fields.map((f) => f.name), [fields]);

  // null = this store has no time field, so sort, range and histogram are skipped
  // (an ES index without @timestamp would otherwise throw a shard exception).
  const timeField = useMemo(() => driver.resolveTimeField(fields), [driver, fields]);

  const histogramInterval = !rangeFrom
    ? ALL_TIME_INTERVAL
    : isCustomRange(rangeValue)
      ? autoInterval(rangeDurationMs(rangeValue)).interval
      : (HISTOGRAM_INTERVALS[rangeFrom] ?? "5m");

  /** Everything the user has expressed, before any store gets involved. */
  const discoverQuery = useMemo<DiscoverQuery>(
    () => ({ text: debouncedQuery, filters: appliedFilters, sorts: appliedSorts, from: rangeFrom, to: rangeTo }),
    [debouncedQuery, appliedFilters, appliedSorts, rangeFrom, rangeTo],
  );

  // Two parallel queries keyed by driver + query (+ timeField, so they refetch
  // once the schema resolves and a time field is found).
  const searchQuery = useQuery({
    queryKey: ["discover-search", driver.id, discoverQuery, timeField, pageOffset, pageSize],
    queryFn: () =>
      driver.search(discoverQuery, { offset: pageOffset, limit: pageSize }, { fields, timeField }),
    placeholderData: (prev) => prev,
  });

  const histogramQuery = useQuery({
    queryKey: ["discover-histogram", driver.id, discoverQuery, histogramInterval, timeField],
    queryFn: () => driver.histogram(discoverQuery, histogramInterval, { fields, timeField }),
    // No time field → no histogram (a date histogram needs one).
    enabled: !!timeField,
  });

  // Facet counts are computed with the facet selections themselves excluded — a
  // facet that honoured its own `in` filter could only ever show the values already
  // picked, so there would be nothing left to combine. Text, time range and any
  // hand-written filters still apply. `in` is the op the facet panel owns.
  const facetBaseQuery = useMemo<DiscoverQuery>(
    () => ({ ...discoverQuery, filters: appliedFilters.filter((f) => f.op !== "in") }),
    [discoverQuery, appliedFilters],
  );
  const facetsQuery = useQuery({
    queryKey: ["discover-facets", driver.id, facetBaseQuery],
    queryFn: () => driver.facets!(facetBaseQuery),
    enabled: !!driver.facets,
    placeholderData: (prev) => prev,
  });

  const facetSelection = useCallback(
    (field: string): string[] => {
      const f = appliedFilters.find((x) => x.column === field && x.op === "in");
      return f ? f.value.split(",").map((v) => v.trim()).filter(Boolean) : [];
    },
    [appliedFilters],
  );

  /** Toggle one value in a field's `in` filter — multi-select is an OR server-side. */
  const toggleFacetValue = (field: string, value: string) => {
    const current = facetSelection(field);
    const next = current.includes(value)
      ? current.filter((v) => v !== value)
      : [...current, value];
    const others = appliedFilters.filter((x) => !(x.column === field && x.op === "in"));
    filterCtl.load({
      filters: next.length
        ? [...others, { ...newFilter(field, "in"), value: next.join(",") }]
        : others,
      sorts: appliedSorts,
    });
  };

  const clearFacets = () => {
    filterCtl.load({
      filters: appliedFilters.filter((x) => x.op !== "in"),
      sorts: appliedSorts,
    });
  };

  const facetsActive = appliedFilters.some((f) => f.op === "in");

  const docs = searchQuery.data?.docs ?? [];
  const total = searchQuery.data?.total ?? 0;

  /**
   * Live-tail rows sit above page 1 only. Prepending them to page 5 would put
   * "just arrived" lines in the middle of a historical window, which is a lie
   * about ordering rather than a convenience.
   */
  const rows = useMemo(() => {
    const live = driver.liveDocs ?? [];
    if (live.length === 0 || pageOffset > 0) return docs;
    const seen = new Set(docs.map((d) => d.id));
    return [...live.filter((d) => !seen.has(d.id)), ...docs];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, driver.liveDocs, pageOffset]);
  // ES `total` can be a lower-bound (gte) on large indices, but is a safe
  // "next page exists" signal for the mock/proxy responses here.
  const hasMore = pageOffset + docs.length < total;

  // A new page or a new search is a new set of rows — keeping the old ids
  // checked would export documents the reader is no longer looking at.
  useEffect(() => {
    setSelectedDocs((prev) => (prev.size ? new Set() : prev));
  }, [pageOffset, query, appliedFilters, rangeFrom, rangeTo]);
  const chartData = useMemo<ChartPoint[]>(
    () => (histogramQuery.data ?? []).map((p) => ({ time: shortTime(p.key), hits: p.hits })),
    [histogramQuery.data],
  );

  // Available fields: prefer the real index mapping; fall back to keys seen in
  // the returned docs (flattened one level). No static defaults — every index
  // has different fields.
  const availableFields = useMemo(() => {
    if (fieldNames.length) return fieldNames;
    const set = new Set<string>();
    docs.slice(0, 5).forEach((d) => {
      Object.entries(d.source).forEach(([k, v]) => {
        if (v && typeof v === "object" && !Array.isArray(v)) {
          Object.keys(v as Record<string, unknown>).forEach((sub) => set.add(`${k}.${sub}`));
        } else {
          set.add(k);
        }
      });
    });
    return [...set];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldNames, docs]);

  // Filter-bar picker: the same list as the left panel, minus `.keyword`
  // duplicates — the compilers resolve those on their own. Types ride along so a date
  // field (the time field above all) gets a date + time picker instead of a text box.
  const pickFields = useMemo<FieldDef[]>(() => {
    const typeOf = new Map(fields.map((f) => [f.name, f.type]));
    const names = availableFields.filter((f) => !f.endsWith(".keyword"));
    if (timeField && !names.includes(timeField)) names.unshift(timeField);
    return names.map((name) => ({
      name,
      type: name === timeField ? "date" : typeOf.get(name),
    }));
  }, [availableFields, fields, timeField]);

  /**
   * Export payload for CSV / Sheet — the rows currently on screen (page + live
   * tail), flattened. Chosen columns win; with none picked the union of the
   * page's top-level `_source` keys is used, time field first, so a document
   * view still exports something tabular.
   */
  const buildExportSet = useCallback((): ResultSet | null => {
    if (rows.length === 0) return null;
    // Nothing checked exports the whole page — the shape before selection existed.
    const scope = selectedDocs.size ? rows.filter((d) => selectedDocs.has(d.id)) : rows;
    if (scope.length === 0) return null;
    let fields = selectedColumns;
    if (fields.length === 0) {
      const seen = new Set<string>();
      for (const d of scope) Object.keys(d.source).forEach((k) => seen.add(k));
      if (timeField) seen.delete(timeField);
      fields = [...(timeField ? [timeField] : []), ...seen];
    }
    return {
      name: driver.indexLabel || "documents",
      fields,
      rows: scope.map((d) => Object.fromEntries(fields.map((f) => [f, getByPath(d.source, f)]))),
      origin: `${driver.sourceLabel} / ${driver.indexLabel} · ${rangeLabel}${query ? ` · ${query}` : ""}`,
      backHref: driver.savedSearch ? "/elasticsearch/discover" : "/logs",
      backLabel: driver.savedSearch ? "Discover" : "Logs",
    };
  }, [rows, selectedDocs, selectedColumns, timeField, driver, rangeLabel, query]);

  // Saved searches. Bound to a data-source row, so a driver without one (the
  // platform telemetry store is not a `data_sources` row and never will be)
  // simply does not show the menu.
  const savedSearchSource = driver.savedSearch;
  const savedSearchesQuery = useSavedSearches({ sourceId: savedSearchSource?.sourceId ?? "" });
  const createSavedSearch = useCreateSavedSearch();
  const deleteSavedSearch = useDeleteSavedSearch();
  const savedSearches = savedSearchesQuery.data?.items ?? [];

  const toggleColumn = (field: string) => {
    setSelectedColumns((cols) =>
      cols.includes(field) ? cols.filter((c) => c !== field) : [...cols, field],
    );
  };

  const renderTime = (ts: unknown) => {
    if (ts === null || ts === undefined || ts === "") return "—";
    return mounted
      ? new Date(String(ts)).toLocaleString()
      : String(ts).replace("T", " ").substring(0, 19);
  };

  /**
   * "Filter for this value" from a document drawer. Goes through `load` because a
   * filter added from the drawer should apply immediately — an added-but-unapplied
   * condition would look like the click did nothing.
   */
  const addFilter = (cond: FilterCond) => {
    filterCtl.load({ filters: [...appliedFilters, cond], sorts: appliedSorts });
  };

  const handleRowClick = (doc: DiscoverDoc) => {
    // a driver may own the drawer entirely — the telemetry one shows parsed fields,
    // host/container chips and a View Trace link rather than a raw _source dump
    if (driver.renderDoc) {
      setRightPanel("Log details", driver.renderDoc(doc, { addFilter }));
      return;
    }
    setRightPanel(
      "Document Actions",
      <DocDetails
        doc={doc}
        onQuery={() => {
          setQuery(`_id:"${doc.id}"`);
          setActiveTab("table");
        }}
        onVisualize={() => setActiveTab("visualization")}
        onDetails={() => setActiveTab("json")}
      />,
    );
  };

  const handleSave = async () => {
    if (!savedSearchSource) return;
    const name = window.prompt("Name this saved search", query || "Untitled search");
    if (!name) return;
    try {
      await createSavedSearch.mutateAsync({
        name,
        sourceId: savedSearchSource.sourceId,
        indexPattern: savedSearchSource.indexPattern,
        queryLanguage: "kql",
        queryText: query,
        // SearchFilter only models field/value/negate, so only eq and neq
        // round-trip; richer operators stay local to the session.
        filters: appliedFilters
          .filter((f) => f.op === "eq" || f.op === "neq")
          .map((f) => ({ field: f.column, value: f.value, negate: f.op === "neq" })),
        columns: selectedColumns,
        timeField: timeField ?? "@timestamp",
        // Backend only accepts a fixed relative set — "All time" has no
        // representation, so persist the widest option it allows.
        timeRange: isCustomRange(rangeValue)
          ? { type: "absolute", from: rangeFrom!, to: rangeTo ?? new Date().toISOString() }
          : { type: "relative", value: rangeFrom === "now-1h" ? "1h" : rangeFrom === "now-24h" ? "24h" : rangeFrom === "now-15m" ? "15m" : "7d" },
      });
      toast.success(`Saved search "${name}"`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to save search");
    }
  };

  const loadSavedSearch = (id: string) => {
    const s = savedSearches.find((x) => x.id === id);
    if (!s) return;
    // A saved search pointing at another index opens its own tab rather than
    // hijacking this one.
    if (savedSearchSource && s.indexPattern && s.indexPattern !== savedSearchSource.indexPattern) {
      openTab("es", {
        sourceId: savedSearchSource.sourceId,
        sourceType: "elasticsearch",
        index: s.indexPattern,
      });
      toast.info(`Opened "${s.name}" in a new tab`);
      return;
    }
    setQuery(s.queryText ?? "");
    filterCtl.load({
      filters: (s.filters ?? []).map((f): FilterCond => ({
        ...newFilter(f.field, f.negate ? "neq" : "eq"),
        value: String(f.value),
      })),
      sorts: [],
    });
    toast.info(`Loaded "${s.name}"`);
  };

  const handleDeleteSavedSearch = async (id: string, name: string) => {
    try {
      await deleteSavedSearch.mutateAsync(id);
      toast.success(`Deleted "${name}"`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete search");
    }
  };

  const refresh = () => {
    // Flush any pending debounce so the current text applies immediately.
    // If the text is unchanged the key is stable, so refetch to force a re-run.
    if (query !== debouncedQuery) {
      setDebouncedQuery(query);
    } else {
      searchQuery.refetch();
      histogramQuery.refetch();
    }
  };

  const searchState = {
    isLoading: searchQuery.isLoading,
    isError: searchQuery.isError,
    error: searchQuery.error,
  };

  /**
   * Grid columns. With no column picked the table is a summary — time, then the
   * whole `_source` on one line — which is why that column opts out of the
   * grid's default cell clamp instead of the grid guessing when to clamp.
   */
  const gridColumns: GridColumn<DiscoverDoc>[] =
    selectedColumns.length === 0
      ? [
          ...(timeField
            ? [{
                key: timeField,
                header: <span className="tabular-nums">{timeField}</span>,
                headerClassName: "w-[180px]",
                cellClassName: "tabular-nums text-fg-subtle whitespace-nowrap align-top",
                render: (doc: DiscoverDoc) => renderTime(doc.source[timeField]),
              }]
            : []),
          {
            key: "__document",
            header: <span>Document</span>,
            cellClassName: "tabular-nums text-muted-foreground align-top max-w-none whitespace-normal py-1.5",
            render: (doc: DiscoverDoc) => (
              <div className="flex flex-wrap gap-x-4 gap-y-0.5">
                {Object.entries(doc.source).map(([k, v]) => (
                  <span key={k} className="truncate max-w-[320px]">
                    <span className="text-fg-subtle">{k}:</span> <span className="text-foreground">{fmtValue(v)}</span>
                  </span>
                ))}
              </div>
            ),
          },
        ]
      : selectedColumns.map((col) => ({
          key: col,
          header: (
            <span className="inline-flex items-center gap-1 tabular-nums">
              {col}
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); toggleColumn(col); }}
                className="text-fg-subtle transition-colors hover:text-error"
              >
                <X className="size-3" />
              </button>
            </span>
          ),
          cellClassName: "tabular-nums align-top max-w-[400px] truncate",
          render: (doc: DiscoverDoc) => {
            const v = getByPath(doc.source, col);
            if (col === timeField) return renderTime(v);
            return fmtValue(v) ? fmtValue(v) : <span className="text-fg-subtle">—</span>;
          },
        }));

  return (
    <div className="flex h-full w-full min-w-0 flex-1 flex-col overflow-hidden bg-background md:flex-row">
      {/* Left Panel: Facets + Fields */}
      <div className="w-full max-h-40 border-b md:w-64 md:max-h-none md:border-b-0 md:border-r border-border bg-elev-2 flex flex-col shrink-0 min-h-0 overflow-hidden">
        {/* Value facets — only for drivers that expose them (platform telemetry).
            Click = toggle the value in that field's `in` filter; several values on
            one field combine as OR, fields combine as AND. The selections appear
            in the FilterBar as chips, so they can also be removed there. */}
        {driver.facets && (
          <div className="flex max-h-[45%] shrink-0 flex-col border-b border-border">
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3 tabular-nums text-[11px] font-medium text-fg-subtle">
              Filter by
              {facetsActive ? (
                <button
                  onClick={clearFacets}
                  className="font-sans text-xs font-normal normal-case tracking-normal text-fg-subtle transition-colors hover:text-foreground"
                >
                  Clear
                </button>
              ) : (
                <Filter className="size-3.5 text-fg-subtle" />
              )}
            </div>
            <ScrollArea className="flex-1 min-h-0">
              <div className="p-2 space-y-3">
                {facetsQuery.isLoading && (
                  <div className="px-2 py-4 text-center text-xs text-fg-subtle">
                    Loading facets…
                  </div>
                )}
                {Object.entries(facetsQuery.data ?? {}).map(([field, buckets]) => {
                  const selected = facetSelection(field);
                  if (buckets.length === 0 && selected.length === 0) return null;
                  const valueLabel = (v: string) => driver.facetValueLabel?.(field, v) ?? v;
                  return (
                    <div key={field}>
                      <div
                        title={field}
                        className="px-2 pb-1 tabular-nums text-[11px] font-medium text-fg-subtle truncate"
                      >
                        {driver.facetTitles?.[field] ?? field}
                      </div>
                      <div className="space-y-0.5">
                        {buckets.map(({ value, count }) => {
                          // the backend's "missing" bucket — informative, but `in`
                          // cannot express "field absent", so it is not clickable
                          if (value === "—") {
                            return (
                              <div
                                key={value}
                                title="Documents without this field"
                                className="flex items-center justify-between px-2 py-1 rounded-md text-xs text-fg-subtle/70"
                              >
                                <span className="truncate italic">(not set)</span>
                                <span className="shrink-0 tabular-nums">{count}</span>
                              </div>
                            );
                          }
                          const active = selected.includes(value);
                          return (
                            <div
                              key={value}
                              onClick={() => toggleFacetValue(field, value)}
                              title={`${valueLabel(value) === value ? "" : `${value} · `}${active ? "Remove from filter" : "Filter to this value"}`}
                              className={`flex items-center justify-between gap-2 px-2 py-1 rounded-md cursor-pointer text-xs transition-colors ${
                                active
                                  ? "bg-elev-3 text-foreground font-medium"
                                  : "text-muted-foreground hover:bg-elev-3 hover:text-foreground"
                              }`}
                            >
                              <span className="truncate tabular-nums">{valueLabel(value)}</span>
                              <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                                {active ? <X className="size-3" /> : count}
                              </span>
                            </div>
                          );
                        })}
                        {/* a selected value the current text/time window no longer
                            returns still needs a row, or it could never be unpicked */}
                        {selected
                          .filter((v) => !buckets.some((b) => b.value === v))
                          .map((value) => (
                            <div
                              key={value}
                              onClick={() => toggleFacetValue(field, value)}
                              title="Remove from filter"
                              className="flex items-center justify-between gap-2 px-2 py-1 rounded-md cursor-pointer text-xs bg-elev-3 text-foreground font-medium transition-colors"
                            >
                              <span className="truncate tabular-nums">{valueLabel(value)}</span>
                              <X className="size-3 shrink-0 text-fg-subtle" />
                            </div>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          </div>
        )}

        <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3 tabular-nums text-[11px] font-medium text-fg-subtle">
          Available Fields
          {selectedColumns.length > 0 ? (
            <button
              onClick={() => setSelectedColumns([])}
              className="font-sans text-xs font-normal normal-case tracking-normal text-fg-subtle transition-colors hover:text-foreground"
            >
              Clear (<span className="tabular-nums">{selectedColumns.length}</span>)
            </button>
          ) : (
            <Filter className="size-3.5 text-fg-subtle" />
          )}
        </div>
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-2 space-y-0.5">
            {availableFields.length === 0 ? (
              <div className="px-2 py-6 text-center text-xs text-fg-subtle">
                {fieldsQuery.isLoading ? "Loading fields…" : "No fields found"}
              </div>
            ) : (
              availableFields.map((field) => {
                const active = selectedColumns.includes(field);
                return (
                  <div
                    key={field}
                    onClick={() => toggleColumn(field)}
                    title={active ? "Remove column" : "Add as column"}
                    className={`flex items-center justify-between px-2 py-1.5 rounded-md cursor-pointer group transition-colors ${
                      active ? "bg-elev-3 text-foreground" : "text-muted-foreground hover:bg-elev-3 hover:text-foreground"
                    }`}
                  >
                    <span className="text-xs tabular-nums truncate">{field}</span>
                    {active ? (
                      <X className="size-3 shrink-0 text-fg-subtle" />
                    ) : (
                      <Plus className="size-3 opacity-0 group-hover:opacity-100 text-fg-subtle shrink-0" />
                    )}
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>
      </div>

      {/* Center Panel: Search, Visualization, Table */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-border bg-card shrink-0">
          {toolbarLeft ?? (
            <div className="flex min-w-0 items-center gap-2 tabular-nums text-xs">
              <Database className="size-4 shrink-0 text-fg-subtle" />
              <span className="truncate text-foreground">{driver.sourceLabel}</span>
              <span className="text-fg-subtle/60">/</span>
              <span className="truncate text-muted-foreground">{driver.indexLabel}</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <TimeRangePicker
              value={rangeValue}
              presets={timeRanges}
              maxDays={driver.maxRangeDays}
              onChange={(v) => {
                setRangeFrom(v.from);
                setRangeTo(v.to ?? null);
              }}
            />
            {!timeField && <span className="text-xs text-fg-subtle">No time field — range ignored</span>}
            {driver.renderToolbar?.({ query: discoverQuery })}
            <Button variant="ghost" size="icon-sm" onClick={refresh} title="Refresh">
              <RefreshCw className={`size-3.5 text-fg-subtle ${searchQuery.isFetching ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>

        {/* Query Bar */}
        <div className="bg-card border-b border-border p-4 flex flex-col gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <div className="relative min-w-0 flex-1 basis-full sm:basis-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-fg-subtle" />
              <Input
                className="pl-9 tabular-nums text-sm h-10"
                placeholder={driver.searchPlaceholder}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {driver.queryHelp}

            {/* Saved searches menu — only for stores backed by a data-source row */}
            {savedSearchSource && (
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex items-center justify-center h-10 shrink-0 px-4 rounded-md border border-border bg-elev-2 text-sm font-medium text-foreground cursor-pointer select-none transition-colors hover:bg-elev-3 outline-none focus-visible:ring-1 focus-visible:ring-ring">
                Saved
                <ChevronDown className="ml-2 size-4 text-fg-subtle" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>Saved searches</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {savedSearches.length === 0 ? (
                  <div className="px-2 py-6 flex flex-col items-center gap-2 text-center text-fg-subtle">
                    <Inbox className="size-5" />
                    <span className="text-xs">No saved searches yet</span>
                  </div>
                ) : (
                  savedSearches.map((s) => (
                    <DropdownMenuItem
                      key={s.id}
                      onClick={() => loadSavedSearch(s.id)}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{s.name}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSavedSearch(s.id, s.name);
                        }}
                        className="shrink-0 text-fg-subtle transition-colors hover:text-error"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            )}

            {driver.savedViews && (
              <SavedViewsMenu
                signal={driver.savedViews.signal}
                current={{ query, filters: appliedFilters, columns: selectedColumns, range: rangeValue }}
                onLoad={(v) => {
                  setQuery(v.query);
                  filterCtl.load({ filters: v.filters, sorts: [] });
                  setSelectedColumns(v.columns);
                  setRangeFrom(v.range.from);
                  setRangeTo(v.range.to);
                }}
              />
            )}

            {savedSearchSource && (
              <Button variant="outline" className="h-10 shrink-0" onClick={handleSave} disabled={createSavedSearch.isPending}>
                <Save className="mr-2 size-4" />
                Save
              </Button>
            )}
            <Button className="h-10 shrink-0" onClick={refresh}>
              <Play className="mr-2 size-4" />
              Run
            </Button>
          </div>

          {/* docs/CLICKHOUSE.md §9 — where the platform query bar refused, and its warnings.
              The customer ES proxy sends neither, so this stays empty there. */}
          <QueryBarFeedback
            error={searchQuery.error}
            warnings={searchQuery.isError ? undefined : searchQuery.data?.warnings}
            query={debouncedQuery}
          />
        </div>

        {/* Structured column filters + sort (shared with SQL / Mongo Discover) */}
        <FilterBar control={filterCtl} fields={pickFields} className="px-4" dateInput />

        {/* Content Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col overflow-hidden">
          <div className={`px-4 py-2 border-b border-border bg-card shrink-0 ${tableExpanded ? "hidden" : ""}`}>
            <TabsList>
              <TabsTrigger value="table" className="px-3 text-xs">
                Table View
              </TabsTrigger>
              <TabsTrigger value="json" className="px-3 text-xs">
                JSON View
              </TabsTrigger>
              <TabsTrigger value="visualization" className="px-3 text-xs">
                Visualization
              </TabsTrigger>
              {driver.renderHealth && (
                <TabsTrigger value="health" className="px-3 text-xs">
                  Health
                </TabsTrigger>
              )}
              {driver.renderConsole && (
                <TabsTrigger value="console" className="px-3 text-xs">
                  Console
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          <TabsContent value="table" className="flex-1 flex flex-col min-h-0 m-0">
            {/* Visualization (Mini Chart) — dropped in expanded mode */}
            <div className={`h-32 border-b border-border bg-card px-4 pt-2.5 pb-2 shrink-0 flex-col gap-1.5 ${tableExpanded ? "hidden" : "hidden md:flex"}`}>
              <PanelHeader
                title="Hits over time"
                meta={<Meta parts={[`${total.toLocaleString()} hits`, timeField ? histogramInterval : "no time field"]} />}
              />
              <div className="flex-1 min-h-0">
                {visible && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 0, right: 0, bottom: 0, left: -20 }} barCategoryGap={1.5}>
                      <CartesianGrid {...chartGrid} />
                      <XAxis dataKey="time" {...chartAxis} />
                      <YAxis {...chartAxis} />
                      <Tooltip
                        contentStyle={chartTooltip.contentStyle}
                        labelStyle={chartTooltip.labelStyle}
                        itemStyle={chartTooltip.itemStyle}
                        cursor={chartTooltip.cursor}
                      />
                      <Bar dataKey="hits" fill={barFill(false)} {...chartBar} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Data Table */}
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-background">
              <DiscoverToolbar className="text-xs text-muted-foreground">
                <ToolbarCount>{total} hits</ToolbarCount>
                <span className="hidden tabular-nums text-[11px] text-fg-subtle sm:inline">{timeField ? `Sorted by ${timeField} desc` : "Unsorted (no time field)"}</span>
                <ToolbarSpacer />
                <div className="flex items-center gap-2 shrink-0">
                  <ResultExportButtons getResult={buildExportSet} disabled={rows.length === 0} compact />
                  <ToolbarDivider />
                  <Select
                    value={String(pageSize)}
                    disabled={searchQuery.isFetching}
                    onValueChange={(v) => v && setPageSize(Number(v))}
                  >
                    <SelectTrigger size="sm" className="tabular-nums text-[11px]" title="Rows per page"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)} className="text-xs tabular-nums">{n} / page</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <span className="px-1 text-[11px] tabular-nums text-muted-foreground">
                    {docs.length === 0 ? "0" : `${pageOffset + 1}–${pageOffset + docs.length}`}
                    {total > 0 && ` of ${total}`}
                  </span>
                  <Button
                    variant="ghost" size="icon-sm"
                    disabled={searchQuery.isFetching || pageOffset === 0}
                    onClick={() => setPageOffset(Math.max(0, pageOffset - pageSize))}
                    title="Previous page"
                  >
                    <ChevronLeft className="size-3.5 text-fg-subtle" />
                  </Button>
                  <Button
                    variant="ghost" size="icon-sm"
                    disabled={searchQuery.isFetching || !hasMore}
                    onClick={() => setPageOffset(pageOffset + pageSize)}
                    title="Next page"
                  >
                    <ChevronRight className="size-3.5 text-fg-subtle" />
                  </Button>
                  <Button
                    variant="ghost" size="icon-sm"
                    onClick={() => setTableExpanded((v) => !v)}
                    title={tableExpanded ? "Exit full table (Esc)" : "Expand table"}
                  >
                    {tableExpanded ? <Minimize2 className="size-3.5 text-fg-subtle" /> : <Maximize2 className="size-3.5 text-fg-subtle" />}
                  </Button>
                </div>
              </DiscoverToolbar>
              <QueryState
                isLoading={searchState.isLoading}
                isError={searchState.isError}
                error={searchState.error}
                isEmpty={rows.length === 0}
                emptyIcon={Inbox}
                emptyTitle="No documents match"
                emptyText={`No documents for ${rangeLabel.toLowerCase()}. Adjust the query, filters, or time range.`}
                onRetry={() => searchQuery.refetch()}
                className="flex-1"
              >
                {/* min-h-0: a flex child defaults to min-height:auto, which lets
                    the table stretch the column instead of scrolling inside it. */}
                <ResultGrid
                  rows={rows}
                  columns={gridColumns}
                  rowId={(doc) => doc.id}
                  startIndex={pageOffset}
                  selected={selectedDocs}
                  onSelectedChange={setSelectedDocs}
                  onExpand={(doc) => handleRowClick(doc)}
                />
              </QueryState>
            </div>
          </TabsContent>

          <TabsContent value="json" className="flex-1 overflow-hidden m-0">
            <ScrollArea className="h-full w-full p-4">
              <div className="rounded-lg border border-border bg-elev-2 p-4 tabular-nums text-xs">
                <QueryState
                  isLoading={searchState.isLoading}
                  isError={searchState.isError}
                  error={searchState.error}
                  isEmpty={rows.length === 0}
                  emptyIcon={Inbox}
                  emptyTitle="No documents"
                  onRetry={() => searchQuery.refetch()}
                >
                  <JsonViewer data={rows.map((d) => d.source)} />
                </QueryState>
              </div>
            </ScrollArea>
          </TabsContent>

          <TabsContent value="visualization" className="flex-1 overflow-hidden m-0 flex-col p-4">
            <div className="surface-highlight rounded-lg border border-border bg-card p-4 flex-1 flex flex-col">
              <PanelHeader
                title="Log Volume Over Time"
                className="mb-4 text-[13px]"
                meta={<Meta parts={[`${total.toLocaleString()} hits`, timeField ? histogramInterval : "no time field", rangeLabel.toLowerCase()]} />}
              />
              <div className="flex-1 min-h-0">
                <QueryState
                  isLoading={histogramQuery.isLoading}
                  isError={histogramQuery.isError}
                  error={histogramQuery.error}
                  isEmpty={chartData.length === 0}
                  emptyIcon={BarChart2}
                  emptyTitle="No data in range"
                  emptyText={`No documents matched the current query for ${rangeLabel.toLowerCase()}.`}
                  onRetry={() => histogramQuery.refetch()}
                  className="h-full"
                >
                  {visible ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 20, right: 30, bottom: 20, left: 0 }} barCategoryGap={3}>
                        <CartesianGrid {...chartGrid} />
                        <XAxis dataKey="time" {...chartAxis} />
                        <YAxis {...chartAxis} />
                        <Tooltip
                          contentStyle={chartTooltip.contentStyle}
                          labelStyle={chartTooltip.labelStyle}
                          itemStyle={chartTooltip.itemStyle}
                          cursor={chartTooltip.cursor}
                        />
                        <Bar dataKey="hits" fill={barFill(false)} {...chartBar} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : null}
                </QueryState>
              </div>
            </div>
          </TabsContent>

          {driver.renderHealth && (
            <TabsContent value="health" className="flex-1 overflow-hidden m-0 flex-col p-4">
              {driver.renderHealth()}
            </TabsContent>
          )}

          {driver.renderConsole && (
            <TabsContent value="console" className="flex-1 overflow-hidden m-0 flex-col">
              {driver.renderConsole(discoverQuery, { fields })}
            </TabsContent>
          )}
        </Tabs>
      </div>
    </div>
  );
}
