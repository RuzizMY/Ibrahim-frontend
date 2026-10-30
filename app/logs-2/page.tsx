"use client";

// `/logs-2` — an alternative layout for the platform log store, side by side with
// `/logs` (the Discover-style explorer). Same data, same API: `ibrahim-logs`
// through `/telemetry/logs/{search,histogram,facets}`, so the query guard, the
// workspace scoping and the 7-day ceiling all apply unchanged.
//
// The shape is a dashboard rather than a query tool: event volume stacked by
// severity, a short "to review" strip of the newest warnings per service, then a
// paged table. Filters, sort, range, page size and the search text live in the
// URL, so a reload, a shared link or the back button keeps exactly what was on
// screen — and changing a filter keeps the sort (only the page resets).

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Columns3,
  Copy,
  Download,
  Eye,
  Filter,
  GitBranch,
  Inbox,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  Search,
  X,
} from "lucide-react";

import { EmptyState, Frame, LegendDots, PageHeader, StatusPill, type Status } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { LogDocDrawer } from "@/components/telemetry/LogDocDrawer";
import { useNodeNames } from "@/components/telemetry/LogScopeBar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLogFacets, useLogHistogram, useLogSearch } from "@/hooks/api/useTelemetry";
import type { LogHit, LogSearchInput, TelemetryFilter } from "@/lib/api/endpoints/telemetry";
import { chartAxis, chartBar, chartColors, chartGrid, chartSeam, chartTooltip } from "@/lib/chart-theme";
import { useLayoutStore } from "@/lib/store";
import { formatDateValue, isoToLocalInput, localInputToIso } from "@/lib/query-filter";
import { cn } from "@/lib/utils";

// ─── vocabulary ──────────────────────────────────────────────────────────────

/** The query guard refuses anything wider than 7 days for logs, so 30d is not offered. */
const RANGES = {
  "15m": { from: "now-15m", prior: "now-30m", interval: "30s", bucket: "30-second" },
  "1h": { from: "now-1h", prior: "now-2h", interval: "1m", bucket: "1-minute" },
  "24h": { from: "now-24h", prior: "now-48h", interval: "30m", bucket: "30-minute" },
  "7d": { from: "now-7d", prior: "now-14d", interval: "3h", bucket: "3-hour" },
} as const;
type RangeKey = keyof typeof RANGES;

/** The facets the backend aggregates (`FACET_FIELDS`), in the order an operator narrows. */
const FACETS: Array<{ field: string; label: string }> = [
  { field: "severity", label: "Level" },
  { field: "service.name", label: "Service" },
  { field: "host.name", label: "Host" },
  { field: "nodeId", label: "Node" },
  { field: "source", label: "Ingest type" },
  { field: "sourceId", label: "Source" },
  { field: "container.name", label: "Container" },
  { field: "k8s.namespace.name", label: "Namespace" },
];
const FACET_LABEL = Object.fromEntries(FACETS.map((f) => [f.field, f.label])) as Record<string, string>;

type ColumnKey = "time" | "service" | "message" | "level" | "resource" | "source" | "host";
const COLUMNS: Array<{ key: ColumnKey; label: string; sortField?: string; className?: string }> = [
  { key: "time", label: "Time", sortField: "@timestamp", className: "w-[150px]" },
  { key: "service", label: "Service", sortField: "service.name", className: "w-[180px]" },
  { key: "message", label: "Event" },
  { key: "level", label: "Level", sortField: "severity", className: "w-[96px]" },
  { key: "resource", label: "Resource", sortField: "container.name", className: "w-[170px]" },
  { key: "source", label: "Source", sortField: "source", className: "w-[120px]" },
  { key: "host", label: "Host", sortField: "host.name", className: "w-[150px]" },
];
const DEFAULT_HIDDEN: ColumnKey[] = [];
const PAGE_SIZES = [10, 25, 50, 100];
/** Elasticsearch's default max_result_window — offset + limit past it is refused. */
const MAX_WINDOW = 10_000;

interface SortState {
  field: string;
  dir: "asc" | "desc";
}
const DEFAULT_SORT: SortState = { field: "@timestamp", dir: "desc" };

/** An explicit `@timestamp` window (ISO instants, "" = open). When set it replaces the range preset. */
interface TimeWindow {
  from: string;
  to: string;
}
const NO_WINDOW: TimeWindow = { from: "", to: "" };

interface ViewState {
  range: RangeKey;
  ts: TimeWindow;
  q: string;
  filters: Record<string, string[]>;
  sort: SortState;
  page: number;
  size: number;
}
const DEFAULT_VIEW: ViewState = { range: "24h", ts: NO_WINDOW, q: "", filters: {}, sort: DEFAULT_SORT, page: 1, size: 10 };

// ─── URL state ───────────────────────────────────────────────────────────────
//
// `?range=7d&q=timeout&f.severity=ERROR,WARN&sort=severity:asc&page=2&size=25`
// `&ts.from=2026-10-30T01:00:00.000Z&ts.to=…` — an explicit @timestamp window

const isoOrEmpty = (v: string | null) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : "");

function readView(): ViewState {
  const p = new URLSearchParams(window.location.search);
  const range = p.get("range");
  const size = Number(p.get("size"));
  const page = Number(p.get("page"));
  const [sortField, sortDir] = (p.get("sort") ?? "").split(":");
  const filters: Record<string, string[]> = {};
  p.forEach((value, key) => {
    if (!key.startsWith("f.")) return;
    const values = value.split(",").map((v) => v.trim()).filter(Boolean);
    if (values.length) filters[key.slice(2)] = values;
  });
  return {
    range: range && range in RANGES ? (range as RangeKey) : DEFAULT_VIEW.range,
    ts: { from: isoOrEmpty(p.get("ts.from")), to: isoOrEmpty(p.get("ts.to")) },
    q: p.get("q") ?? "",
    filters,
    sort: sortField ? { field: sortField, dir: sortDir === "asc" ? "asc" : "desc" } : DEFAULT_SORT,
    page: Number.isInteger(page) && page > 0 ? page : 1,
    size: PAGE_SIZES.includes(size) ? size : DEFAULT_VIEW.size,
  };
}

function writeView(v: ViewState) {
  const p = new URLSearchParams();
  if (v.range !== DEFAULT_VIEW.range) p.set("range", v.range);
  if (v.ts.from) p.set("ts.from", v.ts.from);
  if (v.ts.to) p.set("ts.to", v.ts.to);
  if (v.q.trim()) p.set("q", v.q.trim());
  for (const [field, values] of Object.entries(v.filters)) if (values.length) p.set(`f.${field}`, values.join(","));
  if (v.sort.field !== DEFAULT_SORT.field || v.sort.dir !== DEFAULT_SORT.dir) p.set("sort", `${v.sort.field}:${v.sort.dir}`);
  if (v.page > 1) p.set("page", String(v.page));
  if (v.size !== DEFAULT_VIEW.size) p.set("size", String(v.size));
  const qs = p.toString();
  window.history.replaceState(null, "", qs ? `/logs-2?${qs}` : "/logs-2");
}

const HIDDEN_KEY = "ibrahim.logs2.hiddenColumns";
function readHidden(): ColumnKey[] {
  try {
    const raw = window.localStorage.getItem(HIDDEN_KEY);
    return raw ? (JSON.parse(raw) as ColumnKey[]) : DEFAULT_HIDDEN;
  } catch {
    return DEFAULT_HIDDEN;
  }
}

const REVIEWED_KEY = "ibrahim.logs2.reviewed";
function readReviewed(): string[] {
  try {
    return JSON.parse(window.localStorage.getItem(REVIEWED_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

// ─── helpers ─────────────────────────────────────────────────────────────────

const str = (v: unknown): string =>
  v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

const toFilters = (filters: Record<string, string[]>): TelemetryFilter[] =>
  Object.entries(filters)
    .filter(([, values]) => values.length > 0)
    .map(([field, values]) =>
      values.length === 1 ? { field, op: "eq", value: values[0] } : { field, op: "in", value: values.join(",") },
    );

function severityTone(severity: string): Status {
  switch (severity.toUpperCase()) {
    case "FATAL":
    case "ERROR":
      return "error";
    case "WARN":
    case "WARNING":
      return "warn";
    case "DEBUG":
    case "TRACE":
      return "neutral";
    default:
      return "info";
  }
}

const levelLabel = (severity: string) => {
  const s = severity.toUpperCase() || "INFO";
  return s.charAt(0) + s.slice(1).toLowerCase();
};

const timeFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});
const fmtTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : timeFmt.format(d);
};

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

const initials = (name: string) =>
  name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-elev-3 text-[10px] font-medium text-muted-foreground"
    >
      {initials(name)}
    </span>
  );
}

const resourceOf = (src: Record<string, unknown>) =>
  str(src["k8s.pod.name"]) || str(src["container.name"]) || str(src.sourceId) || "";

function downloadCsv(rows: LogHit[]) {
  const head = ["time", "service", "level", "message", "resource", "source", "host"];
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = rows.map((h) => {
    const s = h.source;
    return [str(s["@timestamp"]), str(s["service.name"]), str(s.severity), str(s.body), resourceOf(s), str(s.source), str(s["host.name"])]
      .map(esc)
      .join(",");
  });
  const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `logs-${new Date().toISOString().slice(0, 19)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── page ────────────────────────────────────────────────────────────────────

export default function Logs2Page() {
  // URL + localStorage are read after mount so the server render and the first
  // client render agree; queries wait for `ready` so nothing fetches the default view first
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<ViewState>(DEFAULT_VIEW);
  const [hidden, setHidden] = useState<ColumnKey[]>(DEFAULT_HIDDEN);
  const [draftQ, setDraftQ] = useState("");
  useEffect(() => {
    const v = readView();
    /* eslint-disable react-hooks/set-state-in-effect -- one-time hydration from the URL */
    setView(v);
    setDraftQ(v.q);
    setHidden(readHidden());
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  useEffect(() => {
    if (ready) writeView(view);
  }, [view, ready]);

  // the search box commits after a pause; Enter commits at once
  useEffect(() => {
    if (!ready || draftQ === view.q) return;
    const t = setTimeout(() => setView((v) => ({ ...v, q: draftQ, page: 1 })), 400);
    return () => clearTimeout(t);
  }, [draftQ, view.q, ready]);

  const range = RANGES[view.range];
  const filters = useMemo(() => toFilters(view.filters), [view.filters]);
  // a picked @timestamp bound replaces that side of the preset window — ANDing it with
  // "last 24h" would quietly answer only the overlap
  const base: LogSearchInput = useMemo(
    () => ({
      q: view.q.trim() || undefined,
      filters,
      from: view.ts.from || range.from,
      to: view.ts.to || "now",
    }),
    [view.q, filters, range.from, view.ts.from, view.ts.to],
  );

  // changing what is shown resets the page — never the sort
  const patch = (next: Partial<ViewState>) => setView((v) => ({ ...v, ...next, page: next.page ?? 1 }));
  const toggleValue = (field: string, value: string) =>
    setView((v) => {
      const current = v.filters[field] ?? [];
      const nextValues = current.includes(value) ? current.filter((x) => x !== value) : [...current, value];
      const nextFilters = { ...v.filters, [field]: nextValues };
      if (nextValues.length === 0) delete nextFilters[field];
      return { ...v, filters: nextFilters, page: 1 };
    });
  const setOnly = (field: string, value: string) =>
    setView((v) => ({ ...v, filters: { ...v.filters, [field]: [value] }, page: 1 }));
  const clearField = (field: string) =>
    setView((v) => {
      const next = { ...v.filters };
      delete next[field];
      return { ...v, filters: next, page: 1 };
    });
  const onSort = (field: string) =>
    setView((v) => ({
      ...v,
      sort: v.sort.field === field ? { field, dir: v.sort.dir === "asc" ? "desc" : "asc" } : { field, dir: field === "@timestamp" ? "desc" : "asc" },
      page: 1,
    }));

  const nodeName = useNodeNames();
  const valueLabel = (field: string, value: string) => (field === "nodeId" ? nodeName(value) : value);

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        eyebrow="Observe"
        title="Logs"
        description={
          <>
            Platform telemetry by volume, what needs a look, and every line. The query explorer is still on{" "}
            <Link href="/logs" className="underline underline-offset-2 hover:text-foreground">
              /logs
            </Link>
            .
          </>
        }
        actions={
          <>
            <div className="inline-flex rounded-md border border-border bg-card p-0.5">
              {(Object.keys(RANGES) as RangeKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={view.range === key}
                  // a preset is "the last N" — it replaces a picked @timestamp window
                  onClick={() => patch({ range: key, ts: NO_WINDOW })}
                  className={cn(
                    "h-7 rounded px-2.5 text-xs tabular-nums transition-colors",
                    view.range === key
                      ? "bg-elev-3 font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {key}
                </button>
              ))}
            </div>
          </>
        }
      />

      {ready ? (
        <>
          <VolumeCard base={base} rangeKey={view.range} />
          <ReviewStrip base={base} onFilter={setOnly} />
          <EventsTable
            base={base}
            view={view}
            hidden={hidden}
            draftQ={draftQ}
            setDraftQ={setDraftQ}
            commitQ={() => patch({ q: draftQ })}
            onHidden={(next) => {
              setHidden(next);
              try {
                window.localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
              } catch {
                /* private window — the choice lasts this visit */
              }
            }}
            onSort={onSort}
            onPage={(page) => setView((v) => ({ ...v, page }))}
            onSize={(size) => patch({ size })}
            toggleValue={toggleValue}
            setOnly={setOnly}
            clearField={clearField}
            setTs={(ts) => patch({ ts })}
            clearAll={() => {
              setDraftQ("");
              patch({ filters: {}, q: "", ts: NO_WINDOW });
            }}
            valueLabel={valueLabel}
          />
        </>
      ) : (
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-fg-subtle" />
        </div>
      )}
    </div>
  );
}

// ─── event volume ────────────────────────────────────────────────────────────

const SEV_ERROR = "ERROR,FATAL";

function VolumeCard({ base, rangeKey }: { base: LogSearchInput; rangeKey: RangeKey }) {
  const range = RANGES[rangeKey];
  const withExtra = (extra: TelemetryFilter) => ({ ...base, filters: [...(base.filters ?? []), extra], interval: range.interval });

  const total = useLogHistogram({ ...base, interval: range.interval });
  const errors = useLogHistogram(withExtra({ field: "severity", op: "in", value: SEV_ERROR }));
  const warns = useLogHistogram(withExtra({ field: "severity", op: "eq", value: "WARN" }));
  const facets = useLogFacets(base);
  // the same window, one length earlier — `limit: 1` because only `total` is read
  const prior = useLogSearch({
    ...base,
    from: range.prior,
    to: range.from,
    limit: 1,
  });

  const data = useMemo(() => {
    const err = new Map((errors.data?.items ?? []).map((b) => [b.key, b.doc_count]));
    const warn = new Map((warns.data?.items ?? []).map((b) => [b.key, b.doc_count]));
    return (total.data?.items ?? []).map((b) => {
      const e = err.get(b.key) ?? 0;
      const w = warn.get(b.key) ?? 0;
      return { key: b.key, error: e, warn: w, info: Math.max(0, b.doc_count - e - w) };
    });
  }, [total.data, errors.data, warns.data]);

  const sev = facets.data?.items.severity ?? [];
  const count = (pred: (v: string) => boolean) => sev.filter((b) => pred(b.value.toUpperCase())).reduce((n, b) => n + b.count, 0);
  const errorN = count((v) => v === "ERROR" || v === "FATAL");
  const warnN = count((v) => v === "WARN" || v === "WARNING");
  const allN = sev.reduce((n, b) => n + b.count, 0);
  const infoN = Math.max(0, allN - errorN - warnN);

  const priorN = prior.data?.total ?? null;
  const delta = priorN && priorN > 0 ? Math.round(((allN - priorN) / priorN) * 100) : null;
  const pct = (n: number) => (allN > 0 ? `${((n / allN) * 100).toFixed(1)}%` : "0%");

  const tickFmt = (key: number) => {
    const d = new Date(key);
    return rangeKey === "7d"
      ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
      : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
  };

  const loading = total.isLoading || errors.isLoading || warns.isLoading;

  return (
    <Frame
      crumbs={["Event volume"]}
      description={`${range.bucket} buckets`}
      right={
        <LegendDots
          items={[
            { label: <span className="tabular-nums">Info {infoN.toLocaleString()}</span>, color: chartColors.info },
            { label: <span className="tabular-nums">Warn {warnN.toLocaleString()}</span>, color: chartColors.warn },
            { label: <span className="tabular-nums">Error {errorN.toLocaleString()}</span>, color: chartColors.error },
          ]}
        />
      }
    >
      <div className="surface-highlight rounded-lg border border-border bg-card p-4 shadow-xs">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <span className="text-2xl font-semibold tabular-nums text-foreground">
            {allN.toLocaleString()} <span className="text-sm font-normal text-muted-foreground">events</span>
          </span>
          <span className="text-xs tabular-nums text-muted-foreground">
            {delta === null ? (
              "no prior window to compare"
            ) : (
              <>
                <span className={delta > 0 ? "text-warn" : "text-ok"}>
                  {delta > 0 ? "+" : ""}
                  {delta}%
                </span>{" "}
                vs prior {rangeKey}
              </>
            )}
          </span>
          <span className="text-xs tabular-nums text-muted-foreground">
            <span className="text-warn">{pct(warnN)}</span> warn ·{" "}
            <span className="text-error">{pct(errorN)}</span> error
          </span>
        </div>
        <div className="h-44">
          {loading ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="size-4 animate-spin text-fg-subtle" />
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -16 }}>
                <CartesianGrid {...chartGrid} />
                <XAxis dataKey="key" {...chartAxis} tickFormatter={tickFmt} minTickGap={40} />
                <YAxis {...chartAxis} allowDecimals={false} width={44} />
                <Tooltip
                  {...chartTooltip}
                  labelFormatter={(key) => fmtTime(new Date(Number(key)).toISOString())}
                />
                <Bar dataKey="info" name="Info" stackId="sev" fill={chartColors.info} {...chartSeam} />
                <Bar dataKey="warn" name="Warn" stackId="sev" fill={chartColors.warn} {...chartSeam} />
                <Bar dataKey="error" name="Error" stackId="sev" fill={chartColors.error} {...chartSeam} {...chartBar} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </Frame>
  );
}

// ─── to review ───────────────────────────────────────────────────────────────

function ReviewStrip({ base, onFilter }: { base: LogSearchInput; onFilter: (field: string, value: string) => void }) {
  const setRightPanel = useLayoutStore((s) => s.setRightPanel);
  const search = useLogSearch({
    ...base,
    filters: [...(base.filters ?? []), { field: "severity", op: "in", value: `WARN,${SEV_ERROR}` }],
    sorts: [{ field: "@timestamp", direction: "desc" }],
    limit: 100,
  });
  const [reviewed, setReviewed] = useState<string[]>([]);
  useEffect(() => setReviewed(readReviewed()), []); // eslint-disable-line react-hooks/set-state-in-effect
  const saveReviewed = (next: string[]) => {
    setReviewed(next);
    try {
      window.localStorage.setItem(REVIEWED_KEY, JSON.stringify(next.slice(-500)));
    } catch {
      /* this visit only */
    }
  };

  // newest line per service, with how many more it is standing in for
  const cards = useMemo(() => {
    const by = new Map<string, { hit: LogHit; count: number }>();
    for (const hit of search.data?.items ?? []) {
      const svc = str(hit.source["service.name"]) || "unknown service";
      const entry = by.get(svc);
      if (entry) entry.count += 1;
      else by.set(svc, { hit, count: 1 });
    }
    return [...by.entries()].slice(0, 4).map(([service, v]) => ({ service, ...v }));
  }, [search.data]);

  const items = search.data?.items ?? [];
  const oldest = items.length ? str(items[items.length - 1]!.source["@timestamp"]) : "";
  const done = cards.filter((c) => reviewed.includes(c.hit.id)).length;

  return (
    <Frame
      crumbs={["To review"]}
      description={items.length ? `Newest warning or error per service · oldest shown ${ago(oldest)}` : "Warnings and errors in this window"}
      right={
        cards.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={done === cards.length}
            onClick={() => saveReviewed([...new Set([...reviewed, ...cards.map((c) => c.hit.id)])])}
          >
            <Check className="size-3.5" />
            Mark all reviewed
          </Button>
        )
      }
    >
      {search.isLoading ? (
        <div className="flex h-24 items-center justify-center">
          <Loader2 className="size-4 animate-spin text-fg-subtle" />
        </div>
      ) : cards.length === 0 ? (
        <div className="surface-highlight rounded-lg border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground shadow-xs">
          No warnings or errors in this window.
        </div>
      ) : (
        <>
          <p className="mb-2 px-1 text-xs tabular-nums text-muted-foreground">
            {cards.length} to review · {new Set(cards.map((c) => c.service)).size} services ·{" "}
            {items.length >= 100 ? "100+" : items.length} lines · {done} of {cards.length} reviewed
          </p>
          <div className="grid gap-2 @lg:grid-cols-2 @4xl:grid-cols-4">
            {cards.map(({ service, hit, count }) => {
              const src = hit.source;
              const sev = str(src.severity) || "WARN";
              const isDone = reviewed.includes(hit.id);
              return (
                <div
                  key={hit.id}
                  className={cn(
                    "surface-highlight flex flex-col gap-2 rounded-lg border border-border bg-card p-3 shadow-xs transition-opacity",
                    isDone && "opacity-55",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Avatar name={service} />
                    <button
                      type="button"
                      className="min-w-0 flex-1 truncate text-left text-sm font-medium text-foreground hover:underline"
                      title={`Filter to ${service}`}
                      onClick={() => onFilter("service.name", service)}
                    >
                      {service}
                    </button>
                    <StatusPill status={severityTone(sev)}>{levelLabel(sev)}</StatusPill>
                  </div>
                  <p className="line-clamp-2 min-h-[2.5rem] text-[13px] text-muted-foreground">{str(src.body) || "—"}</p>
                  <div className="flex items-center gap-2 text-[11px] tabular-nums text-fg-subtle">
                    <span className="truncate">{resourceOf(src) || str(src["host.name"]) || "—"}</span>
                    <span className="ml-auto shrink-0">{ago(str(src["@timestamp"]))}</span>
                    {count > 1 && <span className="shrink-0">· +{count - 1} more</span>}
                  </div>
                  <div className="flex gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 flex-1 text-xs"
                      onClick={() =>
                        setRightPanel("Log line", <LogDocDrawer doc={{ id: hit.id, index: "", source: src }} />)
                      }
                    >
                      <Eye className="size-3.5" />
                      Open
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 flex-1 text-xs"
                      onClick={() =>
                        saveReviewed(isDone ? reviewed.filter((id) => id !== hit.id) : [...reviewed, hit.id])
                      }
                    >
                      <Check className="size-3.5" />
                      {isDone ? "Reviewed" : "Mark reviewed"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </Frame>
  );
}

// ─── events table ────────────────────────────────────────────────────────────

function EventsTable({
  base,
  view,
  hidden,
  draftQ,
  setDraftQ,
  commitQ,
  onHidden,
  onSort,
  onPage,
  onSize,
  toggleValue,
  setOnly,
  clearField,
  setTs,
  clearAll,
  valueLabel,
}: {
  base: LogSearchInput;
  view: ViewState;
  hidden: ColumnKey[];
  draftQ: string;
  setDraftQ: (v: string) => void;
  commitQ: () => void;
  onHidden: (next: ColumnKey[]) => void;
  onSort: (field: string) => void;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
  toggleValue: (field: string, value: string) => void;
  setOnly: (field: string, value: string) => void;
  clearField: (field: string) => void;
  setTs: (ts: TimeWindow) => void;
  clearAll: () => void;
  valueLabel: (field: string, value: string) => string;
}) {
  const setRightPanel = useLayoutStore((s) => s.setRightPanel);
  const searchRef = useRef<HTMLInputElement>(null);

  const search = useLogSearch(
    {
      ...base,
      sorts: [{ field: view.sort.field, direction: view.sort.dir }],
      offset: (view.page - 1) * view.size,
      limit: view.size,
    },
    true,
    { keepPrevious: true },
  );
  // options come from the window and the text search only, so picking a value
  // never hides the other values of the same facet
  const facets = useLogFacets({ q: base.q, from: base.from, to: base.to, size: 20 });

  const rows = search.data?.items ?? [];
  const total = search.data?.total ?? 0;
  const reachable = Math.min(total, MAX_WINDOW);
  const pages = Math.max(1, Math.ceil(reachable / view.size));
  const first = total === 0 ? 0 : (view.page - 1) * view.size + 1;
  const last = Math.min(view.page * view.size, total);
  const services = new Set(rows.map((r) => str(r.source["service.name"])).filter(Boolean)).size;

  // a page past the end (filters narrowed it) snaps back to the last real one
  useEffect(() => {
    if (search.data && view.page > pages) onPage(pages);
  }, [search.data, view.page, pages, onPage]);

  const visible = COLUMNS.filter((c) => !hidden.includes(c.key));
  const tsCount = (view.ts.from ? 1 : 0) + (view.ts.to ? 1 : 0);
  const activeCount = Object.values(view.filters).reduce((n, v) => n + v.length, 0) + tsCount;

  const openDoc = (hit: LogHit) =>
    setRightPanel(
      "Log line",
      <LogDocDrawer
        doc={{ id: hit.id, index: "", source: hit.source }}
        onAddFilter={(f) => {
          if (f.value) setOnly(f.column, f.value);
        }}
      />,
    );

  const cell = (key: ColumnKey, hit: LogHit): ReactNode => {
    const s = hit.source;
    switch (key) {
      case "time":
        return <span className="whitespace-nowrap tabular-nums text-muted-foreground">{fmtTime(str(s["@timestamp"]))}</span>;
      case "service": {
        const svc = str(s["service.name"]);
        return svc ? (
          <button
            type="button"
            className="flex min-w-0 items-center gap-2 text-left hover:underline"
            title={`Filter to ${svc}`}
            onClick={(e) => {
              e.stopPropagation();
              setOnly("service.name", svc);
            }}
          >
            <Avatar name={svc} />
            <span className="truncate text-foreground">{svc}</span>
          </button>
        ) : (
          <span className="text-fg-subtle">—</span>
        );
      }
      case "message":
        return <span className="line-clamp-1 break-all font-mono text-xs text-foreground">{str(s.body) || "—"}</span>;
      case "level": {
        const sev = str(s.severity) || "INFO";
        return (
          <button
            type="button"
            title={`Filter to ${sev}`}
            onClick={(e) => {
              e.stopPropagation();
              setOnly("severity", sev);
            }}
          >
            <StatusPill status={severityTone(sev)} className="w-[60px] justify-center">
              {levelLabel(sev)}
            </StatusPill>
          </button>
        );
      }
      case "resource": {
        const r = resourceOf(s);
        return r ? (
          <span className="inline-flex max-w-full items-center rounded-md border border-border bg-elev-2 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            <span className="truncate">{r}</span>
          </span>
        ) : (
          <span className="text-fg-subtle">—</span>
        );
      }
      case "source":
        return <span className="capitalize text-muted-foreground">{str(s.source) || "—"}</span>;
      case "host":
        return <span className="truncate tabular-nums text-muted-foreground">{str(s["host.name"]) || "—"}</span>;
    }
  };

  return (
    <Frame
      crumbs={["Events"]}
      description={
        <span className="tabular-nums">
          {total >= MAX_WINDOW ? `${MAX_WINDOW.toLocaleString()}+` : total.toLocaleString()} events · {services} services on
          this page
        </span>
      }
      right={
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => search.refetch()}>
            <RefreshCw className={cn("size-3.5", search.isFetching && "animate-spin")} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={rows.length === 0}
            onClick={() => downloadCsv(rows)}
            title="Download the rows on this page as CSV"
          >
            <Download className="size-3.5" />
            Export
          </Button>
        </div>
      }
    >
      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        {/* toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              ref={searchRef}
              value={draftQ}
              placeholder='Search lines… (e.g. "connection refused" or severity:ERROR)'
              className="h-8 pl-8 text-sm"
              onChange={(e) => setDraftQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitQ();
                if (e.key === "Escape") setDraftQ("");
              }}
            />
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="h-8 gap-1.5" />}>
              <Filter className="size-3.5" />
              Filter
              {activeCount > 0 && (
                <span className="ml-0.5 rounded-sm bg-elev-3 px-1 text-[11px] tabular-nums text-foreground">
                  {activeCount}
                </span>
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-xs">Filter by</DropdownMenuLabel>
              {FACETS.map((facet) => {
                const options = facets.data?.items[facet.field] ?? [];
                const selected = view.filters[facet.field] ?? [];
                // a value picked from the URL that this window no longer has stays visible
                const extra = selected.filter((v) => !options.some((o) => o.value === v)).map((value) => ({ value, count: 0 }));
                const all = [...options, ...extra];
                return (
                  <DropdownMenuSub key={facet.field}>
                    <DropdownMenuSubTrigger className="text-xs">
                      <span className="flex-1">{facet.label}</span>
                      {selected.length > 0 && (
                        <span className="rounded-sm bg-elev-3 px-1 text-[11px] tabular-nums text-foreground">
                          {selected.length}
                        </span>
                      )}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="max-h-80 w-60 overflow-y-auto">
                      {all.length === 0 ? (
                        <p className="px-2 py-1.5 text-xs text-muted-foreground">
                          {facets.isLoading ? "Loading…" : "No values in this window"}
                        </p>
                      ) : (
                        all
                          .filter((o) => o.value !== "—")
                          .map((o) => (
                            <DropdownMenuCheckboxItem
                              key={o.value}
                              checked={selected.includes(o.value)}
                              closeOnClick={false}
                              onCheckedChange={() => toggleValue(facet.field, o.value)}
                              className="text-xs"
                            >
                              <span className="flex-1 truncate">{valueLabel(facet.field, o.value)}</span>
                              <span className="tabular-nums text-muted-foreground">{o.count.toLocaleString()}</span>
                            </DropdownMenuCheckboxItem>
                          ))
                      )}
                      {selected.length > 0 && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-xs" onClick={() => clearField(facet.field)}>
                            Clear {facet.label.toLowerCase()}
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                );
              })}
              {activeCount > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-xs" onClick={clearAll}>
                    Clear all filters
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <TimestampFilter value={view.ts} onChange={setTs} />

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="h-8 gap-1.5" />}>
              <Columns3 className="size-3.5" />
              Columns
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel className="text-xs">Show columns</DropdownMenuLabel>
              {COLUMNS.map((c) => (
                <DropdownMenuCheckboxItem
                  key={c.key}
                  checked={!hidden.includes(c.key)}
                  closeOnClick={false}
                  // the message is what a log line IS; it never hides
                  disabled={c.key === "message"}
                  onCheckedChange={() =>
                    onHidden(hidden.includes(c.key) ? hidden.filter((k) => k !== c.key) : [...hidden, c.key])
                  }
                  className="text-xs"
                >
                  {c.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* active filters — each value removable, sort stays as it is */}
        {(activeCount > 0 || view.q) && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
            {view.q && (
              <Chip label="Search" value={`“${view.q}”`} onRemove={() => setDraftQ("")} />
            )}
            {Object.entries(view.filters).flatMap(([field, values]) =>
              values.map((value) => (
                <Chip
                  key={`${field}=${value}`}
                  label={FACET_LABEL[field] ?? field}
                  value={valueLabel(field, value)}
                  onRemove={() => toggleValue(field, value)}
                />
              )),
            )}
            {view.ts.from && (
              <Chip
                label="@timestamp ≥"
                value={formatDateValue(view.ts.from)}
                onRemove={() => setTs({ ...view.ts, from: "" })}
              />
            )}
            {view.ts.to && (
              <Chip
                label="@timestamp ≤"
                value={formatDateValue(view.ts.to)}
                onRemove={() => setTs({ ...view.ts, to: "" })}
              />
            )}
            <button type="button" className="ml-1 text-xs text-muted-foreground hover:text-foreground" onClick={clearAll}>
              Clear all
            </button>
          </div>
        )}

        {/* table */}
        <div className="relative overflow-x-auto">
          {search.isFetching && !search.isLoading && (
            <div className="absolute inset-x-0 top-0 h-0.5 animate-pulse bg-brand/60" aria-hidden />
          )}
          <table className="w-full min-w-[900px] table-fixed text-sm">
            <thead>
              <tr>
                {visible.map((c) => (
                  <HeadCell key={c.key} column={c} sort={view.sort} onSort={onSort} />
                ))}
                <th className="h-10 w-[52px] border-b border-l border-border" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {search.isLoading ? (
                <tr>
                  <td colSpan={visible.length + 1} className="py-16 text-center">
                    <Loader2 className="mx-auto size-5 animate-spin text-fg-subtle" />
                  </td>
                </tr>
              ) : search.isError ? (
                <tr>
                  <td colSpan={visible.length + 1} className="px-4 py-10 text-center text-sm text-error">
                    {(search.error as Error)?.message ?? "Search failed"}
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={visible.length + 1}>
                    <EmptyState
                      icon={<Inbox />}
                      title="No events"
                      description="Nothing matches this window and these filters."
                      action={
                        activeCount > 0 || view.q ? (
                          <Button variant="outline" size="sm" onClick={clearAll}>
                            Clear filters
                          </Button>
                        ) : undefined
                      }
                    />
                  </td>
                </tr>
              ) : (
                rows.map((hit) => (
                  <tr
                    key={hit.id}
                    onClick={() => openDoc(hit)}
                    className="cursor-pointer border-b border-border transition-colors last:border-0 hover:bg-muted/40 [&>td]:px-4 [&>td]:py-2.5 [&>td]:align-middle"
                  >
                    {visible.map((c) => (
                      <td key={c.key} className="overflow-hidden">
                        {cell(c.key, hit)}
                      </td>
                    ))}
                    <td className="!px-2 text-right" onClick={(e) => e.stopPropagation()}>
                      <RowActions hit={hit} onOpen={() => openDoc(hit)} setOnly={setOnly} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-3 py-2.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            Rows per page
            <Select value={String(view.size)} onValueChange={(v) => onSize(Number(v ?? view.size))}>
              <SelectTrigger size="sm" className="h-7 w-[70px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZES.map((n) => (
                  <SelectItem key={n} value={String(n)} className="text-xs">
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs tabular-nums text-muted-foreground">
              {first.toLocaleString()} – {last.toLocaleString()} of {total.toLocaleString()} events
              {total > MAX_WINDOW && " (first 10,000 reachable — narrow the filters)"}
            </span>
            <Pager page={Math.min(view.page, pages)} pages={pages} onPage={onPage} />
          </div>
        </div>
      </div>
    </Frame>
  );
}

function HeadCell({
  column,
  sort,
  onSort,
}: {
  column: (typeof COLUMNS)[number];
  sort: SortState;
  onSort: (field: string) => void;
}) {
  const active = column.sortField != null && sort.field === column.sortField;
  const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
      className={cn(
        "h-10 border-b border-border px-4 text-left align-middle text-[13px] font-normal whitespace-nowrap text-muted-foreground [&:not(:first-child)]:border-l",
        column.className,
      )}
    >
      {column.sortField ? (
        <button
          type="button"
          onClick={() => onSort(column.sortField!)}
          className={cn(
            "-mx-1 inline-flex items-center gap-1.5 rounded px-1 py-0.5 transition-colors hover:text-foreground",
            active && "text-foreground",
          )}
        >
          {column.label}
          <Icon className={cn("size-3.5", !active && "opacity-60")} />
        </button>
      ) : (
        column.label
      )}
    </th>
  );
}

/**
 * `@timestamp` from / to, each a date + time picker in local time, stored as ISO.
 * Edits are a draft until Apply, so half-typing a date never fires a search.
 */
function TimestampFilter({ value, onChange }: { value: TimeWindow; onChange: (ts: TimeWindow) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const rootRef = useRef<HTMLDivElement>(null);
  const set = Boolean(value.from || value.to);
  const backwards = Boolean(draft.from && draft.to && draft.from > draft.to);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const apply = () => {
    if (backwards) return;
    onChange(draft);
    setOpen(false);
  };

  return (
    <div className="relative" ref={rootRef}>
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-1.5"
        aria-expanded={open}
        onClick={() => {
          // reopening starts from what is applied, not a draft abandoned last time
          if (!open) setDraft(value);
          setOpen(!open);
        }}
      >
        <CalendarClock className="size-3.5" />
        @timestamp
        {set && <span className="size-1.5 rounded-full bg-brand" aria-label="active" />}
      </Button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-1 w-72 space-y-3 rounded-md border border-border bg-popover p-3 shadow-xs">
          {(["from", "to"] as const).map((side) => (
            <label key={side} className="block space-y-1">
              <span className="text-xs text-muted-foreground">{side === "from" ? "From (≥)" : "To (≤)"}</span>
              <Input
                type="datetime-local"
                step={1}
                className="h-8 text-xs tabular-nums [color-scheme:light] dark:[color-scheme:dark]"
                value={isoToLocalInput(draft[side])}
                onChange={(e) => setDraft((d) => ({ ...d, [side]: localInputToIso(e.target.value) }))}
                onKeyDown={(e) => e.key === "Enter" && apply()}
              />
            </label>
          ))}
          <p className={cn("text-[11px]", backwards ? "text-error" : "text-fg-subtle")}>
            {backwards
              ? "From is after To."
              : "Your local time. Leave a side empty to keep the range preset for it. At most 7 days."}
          </p>
          <div className="flex items-center justify-end gap-1.5 border-t border-border pt-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              disabled={!draft.from && !draft.to && !set}
              onClick={() => {
                setDraft(NO_WINDOW);
                onChange(NO_WINDOW);
                setOpen(false);
              }}
            >
              Clear
            </Button>
            <Button size="sm" className="h-7 gap-1.5 text-xs" disabled={backwards} onClick={apply}>
              <Check className="size-3.5" />
              Apply
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Chip({ label, value, onRemove }: { label: string; value: string; onRemove: () => void }) {
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-elev-2 pr-0.5 pl-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="max-w-[200px] truncate text-foreground">{value}</span>
      <button
        type="button"
        aria-label={`Remove ${label} ${value}`}
        onClick={onRemove}
        className="inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-elev-3 hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

function RowActions({
  hit,
  onOpen,
  setOnly,
}: {
  hit: LogHit;
  onOpen: () => void;
  setOnly: (field: string, value: string) => void;
}) {
  const s = hit.source;
  const traceId = str(s.trace_id);
  const svc = str(s["service.name"]);
  const host = str(s["host.name"]);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-7" aria-label="Row actions" />}>
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem className="text-xs" onClick={onOpen}>
          <Eye className="size-3.5" />
          View details
        </DropdownMenuItem>
        <DropdownMenuItem
          className="text-xs"
          onClick={() =>
            navigator.clipboard.writeText(str(s.body)).then(
              () => toast.success("Message copied"),
              () => toast.error("Could not copy"),
            )
          }
        >
          <Copy className="size-3.5" />
          Copy message
        </DropdownMenuItem>
        {traceId && (
          <DropdownMenuItem className="text-xs" render={<Link href={`/traces/${traceId}`} />}>
            <GitBranch className="size-3.5" />
            View trace
          </DropdownMenuItem>
        )}
        {(svc || host) && <DropdownMenuSeparator />}
        {svc && (
          <DropdownMenuItem className="text-xs" onClick={() => setOnly("service.name", svc)}>
            <Filter className="size-3.5" />
            Only this service
          </DropdownMenuItem>
        )}
        {host && (
          <DropdownMenuItem className="text-xs" onClick={() => setOnly("host.name", host)}>
            <Filter className="size-3.5" />
            Only this host
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** `‹ 1 … 4 5 6 … 20 ›` */
function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const nums: Array<number | "…"> = [];
  const push = (n: number | "…") => nums[nums.length - 1] !== n && nums.push(n);
  for (let n = 1; n <= pages; n++) {
    if (n === 1 || n === pages || Math.abs(n - page) <= 1) push(n);
    else push("…");
  }
  return (
    <div className="flex items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label="Go to previous page"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft className="size-4" />
      </Button>
      {nums.map((n, i) =>
        n === "…" ? (
          <span key={`e${i}`} className="px-1 text-xs text-fg-subtle">
            …
          </span>
        ) : (
          <button
            key={n}
            type="button"
            aria-current={n === page ? "page" : undefined}
            onClick={() => onPage(n)}
            className={cn(
              "h-7 min-w-7 rounded-md px-1.5 text-xs tabular-nums transition-colors",
              n === page
                ? "border border-border bg-background font-medium text-foreground shadow-xs dark:bg-input/30"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {n}
          </button>
        ),
      )}
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label="Go to next page"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        <ChevronRight className="size-4" />
      </Button>
    </div>
  );
}
