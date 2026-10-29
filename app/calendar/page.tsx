"use client";

// Calendar — deployments, support tickets (opened + SLA due) and alerts on one time
// axis, from `GET /calendar`. Week (the default, hour by hour), Month and Agenda views
// over the same window math. Colour is the entry's state; its kind is the icon. Read
// only: an entry opens a detail panel that links to where it lives.
import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import {
  addDays,
  addMonths,
  addWeeks,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useCalendar } from "@/hooks/api";
import type { CalendarEntry, CalendarKind } from "@/lib/api/endpoints/calendar";
import { useAuthStore } from "@/lib/auth-store";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState, Frame, Notice, PageHeader } from "@/components/ops";
import { AgendaView } from "@/components/calendar/AgendaView";
import { EntryDetail } from "@/components/calendar/EntryDetail";
import { MonthView } from "@/components/calendar/MonthView";
import { WeekView } from "@/components/calendar/WeekView";
import { KIND_META, KIND_ORDER } from "@/components/calendar/shared";

type View = "week" | "month" | "agenda";
type Ownership = "everyone" | "mine";

const VIEWS: { value: View; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "agenda", label: "Agenda" },
];

const weekOf = (d: Date) => startOfWeek(d, { weekStartsOn: 1 });

/** The window a view asks for: a week, or the six-week grid around a month. */
function windowFor(view: View, anchor: Date): { start: Date; days: number } {
  if (view === "month") return { start: weekOf(startOfMonth(anchor)), days: 42 };
  return { start: weekOf(anchor), days: 7 };
}

function rangeLabel(view: View, anchor: Date): string {
  if (view === "month") return format(anchor, "MMMM yyyy");
  const start = weekOf(anchor);
  const end = addDays(start, 6);
  if (isSameMonth(start, end)) return `${format(start, "MMMM d")} – ${format(end, "d, yyyy")}`;
  return `${format(start, "MMM d")} – ${format(end, "MMM d, yyyy")}`;
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="tablist" className="inline-flex h-8 items-center rounded-lg bg-muted p-[3px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          data-active={value === o.value ? "" : undefined}
          onClick={() => onChange(o.value)}
          className="h-full rounded-md border border-transparent px-2.5 text-sm font-medium text-foreground/60 transition-colors data-active:bg-background data-active:text-foreground data-active:shadow-sm dark:data-active:border-input dark:data-active:bg-input/30"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function FilterRow({
  active,
  onToggle,
  icon,
  label,
  count,
  muted,
}: {
  active: boolean;
  onToggle: () => void;
  icon?: ReactNode;
  label: string;
  count?: number | string;
  muted?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      className={cn(
        "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors hover:bg-muted/40",
        muted && "opacity-60",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded-[4px] border",
          active ? "border-foreground bg-foreground text-background" : "border-border-strong",
        )}
      >
        {active && (
          <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M2.5 6.5 5 9l4.5-6" />
          </svg>
        )}
      </span>
      {icon}
      <span className={cn("truncate", active ? "text-foreground" : "text-muted-foreground")}>{label}</span>
      {count != null && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{count}</span>}
    </button>
  );
}

export default function CalendarPage() {
  return (
    <Suspense>
      <CalendarScreen />
    </Suspense>
  );
}

function CalendarScreen() {
  // `?view=month&date=2026-10-01` deep-links a range, so a link in chat opens the same week
  const params = useSearchParams();
  const [view, setView] = useState<View>(() => {
    const v = params.get("view");
    return v === "month" || v === "agenda" ? v : "week";
  });
  const [anchor, setAnchor] = useState(() => {
    const d = params.get("date");
    return d && !Number.isNaN(Date.parse(d)) ? new Date(`${d}T00:00:00`) : new Date();
  });
  const [hidden, setHidden] = useState<Set<CalendarKind>>(new Set());
  const [ownership, setOwnership] = useState<Ownership>("everyone");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const { setRightPanel, closeRightPanel, isRightPanelOpen } = useLayoutStore();
  // the highlight follows the panel: closing it clears the selection
  const activeId = isRightPanelOpen ? selectedId : null;

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    p.set("view", view);
    p.set("date", format(anchor, "yyyy-MM-dd"));
    window.history.replaceState(null, "", `${window.location.pathname}?${p}`);
  }, [view, anchor]);

  const win = useMemo(() => windowFor(view, anchor), [view, anchor]);
  const from = win.start.toISOString();
  const to = addDays(win.start, win.days).toISOString();
  const { data, isLoading, isFetching, error } = useCalendar({ from, to });

  const owned = useMemo(() => {
    const all = data?.entries ?? [];
    return ownership === "mine" ? all.filter((e) => e.ownerId != null && e.ownerId === userId) : all;
  }, [data, ownership, userId]);
  const visible = useMemo(() => owned.filter((e) => !hidden.has(e.kind)), [owned, hidden]);
  const counts = useMemo(() => {
    const c = {} as Record<CalendarKind, number>;
    for (const k of KIND_ORDER) c[k] = 0;
    for (const e of owned) c[e.kind]++;
    return c;
  }, [owned]);

  const step = (dir: 1 | -1) =>
    setAnchor((a) => (view === "month" ? addMonths(startOfMonth(a), dir) : addWeeks(a, dir)));

  const select = useCallback(
    (e: CalendarEntry) => {
      setSelectedId(e.id);
      setRightPanel(KIND_META[e.kind].noun, <EntryDetail entry={e} onClose={closeRightPanel} />);
    },
    [setRightPanel, closeRightPanel],
  );

  const toggleKind = (k: CalendarKind) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const denied = data ? KIND_ORDER.filter((k) => !data.kinds[k].allowed) : [];
  const truncated = data ? KIND_ORDER.filter((k) => data.kinds[k].truncated) : [];
  const monthAnchor = view === "month" ? startOfMonth(anchor) : anchor;

  return (
    <div className="mx-auto flex h-full w-full max-w-[96rem] flex-col gap-4 overflow-hidden p-4 lg:p-6">
      <PageHeader
        eyebrow="delivery · calendar"
        title="Calendar"
        description="Deployments, tickets and alerts on one timeline."
        actions={
          <>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" onClick={() => setAnchor(new Date())}>
                Today
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Previous" onClick={() => step(-1)}>
                <ChevronLeft />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Next" onClick={() => step(1)}>
                <ChevronRight />
              </Button>
            </div>
            <span className="min-w-44 text-sm font-medium tabular-nums">{rangeLabel(view, monthAnchor)}</span>
            {isFetching && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
            <Segmented options={VIEWS} value={view} onChange={setView} />
          </>
        }
      />

      {(denied.length > 0 || truncated.length > 0) && (
        <div className="flex flex-col gap-2">
          {denied.length > 0 && (
            <Notice tone="warn">
              Your token cannot read {denied.map((k) => KIND_META[k].label.toLowerCase()).join(", ")} — those are left
              out, not empty.
            </Notice>
          )}
          {truncated.length > 0 && (
            <Notice tone="info">
              More {truncated.map((k) => KIND_META[k].label.toLowerCase()).join(", ")} fell in this range than one view
              shows (500 each). Narrow to a week to see them all.
            </Notice>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
        <Frame crumbs={["Filters"]} className="shrink-0 lg:w-60" bodyClassName="space-y-4 p-2 sm:p-2">
          <div className="space-y-0.5">
            <p className="px-2 pb-1 text-xs text-muted-foreground">Category</p>
            {KIND_ORDER.map((k) => {
              const Icon = KIND_META[k].icon;
              const allowed = data ? data.kinds[k].allowed : true;
              return (
                <FilterRow
                  key={k}
                  active={!hidden.has(k)}
                  onToggle={() => toggleKind(k)}
                  icon={<Icon className="size-3.5 shrink-0 text-muted-foreground" />}
                  label={KIND_META[k].label}
                  count={allowed ? `${counts[k]}${data?.kinds[k].truncated ? "+" : ""}` : "—"}
                  muted={!allowed}
                />
              );
            })}
          </div>
          <div className="space-y-0.5">
            <p className="px-2 pb-1 text-xs text-muted-foreground">Ownership</p>
            <FilterRow
              active={ownership === "everyone"}
              onToggle={() => setOwnership("everyone")}
              label="Everyone"
              count={data?.entries.length}
            />
            <FilterRow
              active={ownership === "mine"}
              onToggle={() => setOwnership("mine")}
              label="Mine"
              count={userId ? (data?.entries ?? []).filter((e) => e.ownerId === userId).length : undefined}
            />
            <p className="px-2 pt-1 text-xs text-muted-foreground">
              Deploys you started, tickets assigned to you, alerts you acknowledged.
            </p>
          </div>
        </Frame>

        <Frame
          crumbs={["Calendar", rangeLabel(view, monthAnchor)]}
          className="min-h-[32rem] min-w-0 flex-1"
          bodyClassName="flex min-h-0 flex-1 flex-col space-y-0 p-0 sm:p-0"
          right={
            <span className="text-xs text-muted-foreground tabular-nums">
              {visible.length} {visible.length === 1 ? "entry" : "entries"}
            </span>
          }
        >
          {error ? (
            <div className="p-4">
              <Notice tone="error">Could not load the calendar: {error.message}</Notice>
            </div>
          ) : isLoading ? (
            <div className="flex flex-1 items-center justify-center py-20 text-sm text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" /> Loading…
            </div>
          ) : view === "week" ? (
            <WeekView weekStart={win.start} entries={visible} onSelect={select} selectedId={activeId} />
          ) : view === "month" ? (
            <MonthView
              gridStart={win.start}
              month={monthAnchor}
              entries={visible}
              onSelect={select}
              selectedId={activeId}
              onOpenDay={(d) => {
                setAnchor(d);
                setView("week");
              }}
            />
          ) : visible.length === 0 ? (
            <EmptyState
              className="flex-1"
              icon={<CalendarDays />}
              title="A quiet week"
              description={`No deployments, tickets or alerts between ${format(win.start, "MMM d")} and ${format(addDays(win.start, 6), "MMM d")}.`}
            />
          ) : (
            <AgendaView start={win.start} days={win.days} entries={visible} onSelect={select} selectedId={activeId} />
          )}
        </Frame>
      </div>
    </div>
  );
}
