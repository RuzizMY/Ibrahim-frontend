"use client";

// Case views — the same working set of cases shown three ways, shared by /support/inbox
// and every `CaseListView` (/support/cases, /incidents):
//
//   List      the page's own table / queue rows (rendered by the caller)
//   Board     kanban, one column per status; dragging a card PATCHes its status through
//             the same `useUpdateSupportCase` the case page uses — no second write path
//   Calendar  cases placed by the time they were OPENED (`createdAt`), on the /calendar
//             grids (Week · Month · Agenda). It fetches its own window with a server-side
//             `createdAt` filter, so a month view is that month's cases, not the newest 100
//             that happen to fall in it.
import Link from "next/link";
import { useCallback, useMemo, useState, useSyncExternalStore, type DragEvent, type ReactNode } from "react";
import {
  addDays,
  addMonths,
  addWeeks,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight, Columns3, List, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Meta, Notice, StatusDot, StatusPill } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api/errors";
import { useSupportCases, useUpdateSupportCase } from "@/hooks/api/useSupport";
import type { CalendarEntry } from "@/lib/api/endpoints/calendar";
import type { CaseListFilters, CaseStatus, SupportCase } from "@/lib/api/endpoints/support";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { AgendaView } from "@/components/calendar/AgendaView";
import { EntryDetail } from "@/components/calendar/EntryDetail";
import { MonthView } from "@/components/calendar/MonthView";
import { WeekView } from "@/components/calendar/WeekView";
import {
  PRIORITY_TONE,
  SLA_TONE,
  SLA_WORD,
  STATUS_LABEL,
  STATUS_TONE,
  TYPE_LABEL,
  timeAgo,
  worstSla,
} from "./shared";

// ─── view switch ────────────────────────────────────────────────────────────

export type CaseView = "list" | "board" | "calendar";

const CASE_VIEWS: { value: CaseView; label: string; icon: typeof List }[] = [
  { value: "list", label: "List", icon: List },
  { value: "board", label: "Board", icon: Columns3 },
  { value: "calendar", label: "Calendar", icon: CalendarDays },
];

// The view state lives in the URL itself (`?view=board`, `?cal=month&date=…`), so a link
// opens the same view. It is read through useSyncExternalStore: the server render has no
// URL (snapshot null → defaults) and the client picks the real value up without an
// effect-driven second render.
const urlListeners = new Set<() => void>();

function subscribeUrl(cb: () => void) {
  urlListeners.add(cb);
  window.addEventListener("popstate", cb);
  return () => {
    urlListeners.delete(cb);
    window.removeEventListener("popstate", cb);
  };
}

/** Write `key=value` into the URL without a navigation; `null` removes it. */
function setUrlParam(entries: Record<string, string | null>) {
  const p = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(entries)) {
    if (v == null) p.delete(k);
    else p.set(k, v);
  }
  const qs = p.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  for (const cb of urlListeners) cb();
}

function useUrlParam(key: string): string | null {
  return useSyncExternalStore(
    subscribeUrl,
    () => new URLSearchParams(window.location.search).get(key),
    () => null,
  );
}

export function useCaseView(): [CaseView, (v: CaseView) => void] {
  const raw = useUrlParam("view");
  const view: CaseView = raw === "board" || raw === "calendar" ? raw : "list";
  const change = useCallback((v: CaseView) => {
    // leaving the calendar takes its range params with it
    setUrlParam(v === "calendar" ? { view: v } : { view: v === "list" ? null : v, cal: null, date: null });
  }, []);
  return [view, change];
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; icon?: typeof List }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex h-8 items-center rounded-lg bg-muted p-[3px]">
      {options.map((o) => {
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={value === o.value}
            data-active={value === o.value ? "" : undefined}
            onClick={() => onChange(o.value)}
            className="inline-flex h-full items-center gap-1.5 rounded-md border border-transparent px-2.5 text-sm font-medium text-foreground/60 transition-colors data-active:bg-background data-active:text-foreground data-active:shadow-sm dark:data-active:border-input dark:data-active:bg-input/30"
          >
            {Icon && <Icon className="size-3.5" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function CaseViewSwitcher({ value, onChange }: { value: CaseView; onChange: (v: CaseView) => void }) {
  return <Segmented label="Case view" options={CASE_VIEWS} value={value} onChange={onChange} />;
}

// ─── board (kanban) ─────────────────────────────────────────────────────────

const DRAG_MIME = "application/x-ibrahim-case";

/**
 * One column per status. Cards are the rows the caller loaded, so the board shows the
 * same set the list does — and says so, rather than implying it is every case.
 */
export function CaseBoard({
  items,
  statuses,
  names,
  footnote,
}: {
  items: SupportCase[];
  /** the columns, in order — a status absent here has no column and accepts no drop */
  statuses: CaseStatus[];
  names: Map<string, string>;
  footnote?: ReactNode;
}) {
  const update = useUpdateSupportCase();
  // A moved card sits in its new column straight away. The override remembers the status
  // it was moved FROM and only applies while the loaded row still says that — once the
  // refetch lands (row changed) the row is the truth again; a failed write deletes it.
  const [moved, setMoved] = useState<Map<string, { to: CaseStatus; from: CaseStatus }>>(new Map());
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<CaseStatus | null>(null);

  const shownStatus = useCallback(
    (c: SupportCase): CaseStatus => {
      const m = moved.get(c.id);
      return m && m.from === c.status ? m.to : c.status;
    },
    [moved],
  );

  const columns = useMemo(() => {
    const by = new Map<CaseStatus, SupportCase[]>(statuses.map((s) => [s, []]));
    for (const c of items) by.get(shownStatus(c))?.push(c);
    return by;
  }, [items, statuses, shownStatus]);

  const drop = (e: DragEvent, status: CaseStatus) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData(DRAG_MIME) || dragId;
    setDragId(null);
    if (!id) return;
    const c = items.find((x) => x.id === id);
    if (!c) return;
    if (shownStatus(c) === status) return;
    setMoved((m) => new Map(m).set(id, { to: status, from: c.status }));
    update.mutate(
      { id, body: { status } },
      {
        onSuccess: () => toast.success(`${c.key} moved to ${STATUS_LABEL[status].toLowerCase()}`),
        onError: (err) => {
          setMoved((m) => {
            const next = new Map(m);
            next.delete(id);
            return next;
          });
          toast.error(isApiError(err) ? err.message : `Could not move ${c.key}`);
        },
      },
    );
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex gap-3 overflow-x-auto p-3">
        {statuses.map((s) => {
          const cards = columns.get(s) ?? [];
          return (
            <section
              key={s}
              aria-label={STATUS_LABEL[s]}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (over !== s) setOver(s);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === s ? null : o));
              }}
              onDrop={(e) => drop(e, s)}
              className={cn(
                "flex max-h-[70vh] w-72 shrink-0 flex-col rounded-lg border border-border bg-muted/40 transition-colors",
                over === s && "border-border-strong bg-elev-2",
              )}
            >
              <header className="flex items-center gap-2 px-3 py-2 text-sm">
                <StatusDot status={STATUS_TONE[s] ?? "neutral"} />
                <span className="truncate font-medium text-foreground">{STATUS_LABEL[s]}</span>
                <span className="ml-auto text-xs tabular-nums text-muted-foreground">{cards.length}</span>
              </header>
              <ul className="flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
                {cards.length === 0 && (
                  <li className="rounded-md border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                    {dragId ? "Drop here" : "No cases"}
                  </li>
                )}
                {cards.map((c) => (
                  <li key={c.id}>
                    <BoardCard
                      c={c}
                      assignee={c.assigneeId ? (names.get(c.assigneeId) ?? "assigned") : null}
                      saving={update.isPending && update.variables?.id === c.id}
                      dragging={dragId === c.id}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(DRAG_MIME, c.id);
                        e.dataTransfer.effectAllowed = "move";
                        setDragId(c.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setOver(null);
                      }}
                    />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="px-4 pb-3 text-xs text-muted-foreground">
        Drag a card to another column to change its status.{footnote ? <> {footnote}</> : null}
      </p>
    </div>
  );
}

function BoardCard({
  c,
  assignee,
  saving,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  c: SupportCase;
  assignee: string | null;
  saving: boolean;
  dragging: boolean;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const sla = worstSla(c);
  return (
    <Link
      href={`/support/cases/${c.id}`}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        "surface-highlight group block cursor-grab rounded-md border border-border bg-card p-2.5 transition-colors hover:border-border-strong active:cursor-grabbing",
        dragging && "opacity-50",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{c.key}</span>
        {saving && <Loader2 className="size-3 animate-spin text-muted-foreground" />}
        <StatusPill status={PRIORITY_TONE[c.priority] ?? "neutral"} className="ml-auto w-9 justify-center">
          {c.priority}
        </StatusPill>
      </div>
      <p className="mt-1 line-clamp-2 text-[13px] text-foreground transition-colors group-hover:text-primary">
        {c.title}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <Meta className="min-w-0 flex-1 truncate" parts={[TYPE_LABEL[c.type], assignee ?? "unassigned"]} />
        {sla !== "none" && (
          <StatusPill status={SLA_TONE[sla]} className="shrink-0">
            {SLA_WORD[sla]}
          </StatusPill>
        )}
      </div>
      <p className="mt-1 text-[11px] tabular-nums text-muted-foreground" title={new Date(c.createdAt).toLocaleString()}>
        opened {timeAgo(c.createdAt)}
      </p>
    </Link>
  );
}

// ─── calendar (by time opened) ──────────────────────────────────────────────

type CalMode = "week" | "month" | "agenda";

const CAL_MODES: { value: CalMode; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "agenda", label: "Agenda" },
];

const weekOf = (d: Date) => startOfWeek(d, { weekStartsOn: 1 });

function windowFor(mode: CalMode, anchor: Date): { start: Date; days: number } {
  if (mode === "month") return { start: weekOf(startOfMonth(anchor)), days: 42 };
  return { start: weekOf(anchor), days: 7 };
}

function rangeLabel(mode: CalMode, anchor: Date): string {
  if (mode === "month") return format(anchor, "MMMM yyyy");
  const start = weekOf(anchor);
  const end = addDays(start, 6);
  if (isSameMonth(start, end)) return `${format(start, "MMMM d")} – ${format(end, "d, yyyy")}`;
  return `${format(start, "MMM d")} – ${format(end, "MMM d, yyyy")}`;
}

/** The server caps one page at 200 rows; a window holding more says so. */
const CALENDAR_LIMIT = 200;

/** A case as a calendar point at the moment it was opened — the /calendar `case` kind. */
export function caseToEntry(c: SupportCase): CalendarEntry {
  return {
    id: `case:${c.id}`,
    kind: "case",
    refId: c.id,
    title: c.title,
    start: c.createdAt,
    end: null,
    status: c.status,
    ownerId: c.assigneeId,
    meta: { number: c.number, priority: c.priority, severity: c.severity, type: c.type, channel: c.channel },
  };
}

/** Add `createdAt ∈ [from, to)` to whatever conditions the search bar already holds. */
function withCreatedWindow(params: CaseListFilters, from: string, to: string): CaseListFilters {
  let conds: { column: string; op: string; value: string }[] = [];
  if (params.filters) {
    try {
      const parsed: unknown = JSON.parse(params.filters);
      if (Array.isArray(parsed)) conds = parsed as typeof conds;
    } catch {
      /* the search bar only ever writes JSON; a bad value is dropped rather than sent */
    }
  }
  conds = [
    ...conds,
    { column: "createdAt", op: "gte", value: from },
    { column: "createdAt", op: "lt", value: to },
  ];
  // the calendar has its own order (time) and fetches one page for the window
  const { cursor: _c, offset: _o, sort: _s, order: _r, ...rest } = params as CaseListFilters & { cursor?: string };
  void _c;
  void _o;
  void _s;
  void _r;
  return { ...rest, filters: JSON.stringify(conds), limit: CALENDAR_LIMIT };
}

export function CaseCalendar({
  params,
  filter,
}: {
  /** the list's own query (search, filters, open/type pins) — the calendar adds the window */
  params: CaseListFilters;
  /** an extra client-side narrowing, e.g. the inbox queue chips */
  filter?: (c: SupportCase) => boolean;
}) {
  const rawMode = useUrlParam("cal");
  const rawDate = useUrlParam("date");
  const mode: CalMode = rawMode === "month" || rawMode === "agenda" ? rawMode : "week";
  // `?date=2026-11-01` deep-links a range; no date means today
  const anchor = useMemo(
    () => (rawDate && !Number.isNaN(Date.parse(rawDate)) ? new Date(`${rawDate}T00:00:00`) : new Date()),
    [rawDate],
  );
  const setMode = useCallback((m: CalMode) => setUrlParam({ cal: m === "week" ? null : m }), []);
  const setAnchor = useCallback((d: Date) => setUrlParam({ date: format(d, "yyyy-MM-dd") }), []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { setRightPanel, closeRightPanel, isRightPanelOpen } = useLayoutStore();
  const activeId = isRightPanelOpen ? selectedId : null;

  const win = useMemo(() => windowFor(mode, anchor), [mode, anchor]);
  const from = win.start.toISOString();
  const to = addDays(win.start, win.days).toISOString();
  const query = useMemo(() => withCreatedWindow(params, from, to), [params, from, to]);
  const cases = useSupportCases(query);

  const rows = useMemo(() => {
    const all = cases.data?.items ?? [];
    return filter ? all.filter(filter) : all;
  }, [cases.data, filter]);
  const entries = useMemo(() => rows.map(caseToEntry), [rows]);
  const truncated = !!cases.data?.nextCursor || cases.data?.nextOffset != null;

  const monthAnchor = mode === "month" ? startOfMonth(anchor) : anchor;
  const step = (dir: 1 | -1) =>
    setAnchor(mode === "month" ? addMonths(startOfMonth(anchor), dir) : addWeeks(anchor, dir));

  const select = useCallback(
    (e: CalendarEntry) => {
      setSelectedId(e.id);
      setRightPanel("Case", <EntryDetail entry={e} onClose={closeRightPanel} />);
    },
    [setRightPanel, closeRightPanel],
  );

  return (
    <div className="flex h-[72vh] min-h-[32rem] flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <Button variant="outline" size="sm" onClick={() => setAnchor(new Date())}>
          Today
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Previous" onClick={() => step(-1)}>
          <ChevronLeft />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Next" onClick={() => step(1)}>
          <ChevronRight />
        </Button>
        <span className="min-w-44 text-sm font-medium tabular-nums">{rangeLabel(mode, monthAnchor)}</span>
        {cases.isFetching && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        <span className="ml-auto flex items-center gap-3">
          <span className="text-xs tabular-nums text-muted-foreground">
            {rows.length}
            {truncated ? "+" : ""} opened
          </span>
          <Segmented label="Calendar range" options={CAL_MODES} value={mode} onChange={setMode} />
        </span>
      </div>

      {truncated && (
        <div className="px-3 pt-3">
          <Notice tone="info">
            More than {CALENDAR_LIMIT} cases were opened in this range — showing the newest {CALENDAR_LIMIT}. Narrow
            to a week or add a filter to see them all.
          </Notice>
        </div>
      )}

      {cases.isError ? (
        <div className="p-4">
          <Notice tone="error">Could not load cases: {cases.error?.message}</Notice>
        </div>
      ) : cases.isLoading ? (
        <div className="flex flex-1 items-center justify-center py-20 text-sm text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin" /> Loading…
        </div>
      ) : mode === "week" ? (
        <WeekView weekStart={win.start} entries={entries} onSelect={select} selectedId={activeId} />
      ) : mode === "month" ? (
        <MonthView
          gridStart={win.start}
          month={monthAnchor}
          entries={entries}
          onSelect={select}
          selectedId={activeId}
          onOpenDay={(d) => {
            setAnchor(d);
            setMode("week");
          }}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          className="flex-1"
          icon={<CalendarDays />}
          title="No cases opened"
          description={`Nothing matching was opened between ${format(win.start, "MMM d")} and ${format(addDays(win.start, 6), "MMM d")}.`}
        />
      ) : (
        <AgendaView start={win.start} days={win.days} entries={entries} onSelect={select} selectedId={activeId} />
      )}
    </div>
  );
}
