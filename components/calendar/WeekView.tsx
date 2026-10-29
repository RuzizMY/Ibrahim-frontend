"use client";

// Week grid: an all-day row for spans of half a day or more (an alert firing since
// Tuesday), then 24 hour rows where shorter entries sit at their real time. Entries
// that overlap share the column side by side instead of hiding each other.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { addDays, format, isSameDay, isToday, startOfDay } from "date-fns";
import type { CalendarEntry } from "@/lib/api/endpoints/calendar";
import { cn } from "@/lib/utils";
import {
  ENTRY_SURFACE,
  KIND_META,
  drawnSpan,
  entrySubtitle,
  entryTone,
  formatDuration,
  formatTime,
  isAllDay,
  useNow,
} from "./shared";

const HOUR_PX = 48;
const MIN_CARD_PX = 22;
const ALL_DAY_LANES = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Placed {
  entry: CalendarEntry;
  top: number;
  height: number;
  col: number;
  cols: number;
}

/** Greedy column packing per cluster of overlapping entries — the usual calendar layout. */
function layoutDay(entries: CalendarEntry[], day: Date, now: number): Placed[] {
  const d0 = startOfDay(day).getTime();
  const d1 = d0 + DAY_MS;
  const items = entries
    .map((entry) => {
      const s = drawnSpan(entry, now);
      const start = Math.max(s.start, d0);
      const end = Math.min(s.end, d1);
      const top = ((start - d0) / 3_600_000) * HOUR_PX;
      const height = Math.max(((end - start) / 3_600_000) * HOUR_PX, MIN_CARD_PX);
      return { entry, top, height, bottom: top + height };
    })
    .sort((a, b) => a.top - b.top || b.height - a.height);

  const placed: Placed[] = [];
  let cluster: { item: (typeof items)[number]; col: number }[] = [];
  let clusterBottom = -1;
  const flush = () => {
    const cols = Math.max(1, ...cluster.map((c) => c.col + 1));
    for (const c of cluster) placed.push({ entry: c.item.entry, top: c.item.top, height: c.item.height, col: c.col, cols });
    cluster = [];
  };
  for (const item of items) {
    if (item.top >= clusterBottom) {
      flush();
      clusterBottom = -1;
    }
    const taken = new Set(cluster.filter((c) => c.item.bottom > item.top).map((c) => c.col));
    let col = 0;
    while (taken.has(col)) col++;
    cluster.push({ item, col });
    clusterBottom = Math.max(clusterBottom, item.bottom);
  }
  flush();
  return placed;
}

interface Bar {
  entry: CalendarEntry;
  from: number;
  to: number;
  lane: number;
  clippedStart: boolean;
  clippedEnd: boolean;
}

function layoutAllDay(entries: CalendarEntry[], weekStart: Date, now: number): Bar[] {
  const w0 = startOfDay(weekStart).getTime();
  const bars = entries
    .map((entry) => {
      const s = drawnSpan(entry, now);
      const from = Math.max(0, Math.floor((s.start - w0) / DAY_MS));
      const to = Math.min(6, Math.floor((s.end - 1 - w0) / DAY_MS));
      return { entry, from, to, clippedStart: s.start < w0, clippedEnd: s.end > w0 + 7 * DAY_MS };
    })
    .filter((b) => b.to >= b.from)
    .sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from));
  const laneEnds: number[] = [];
  return bars.map((b) => {
    let lane = laneEnds.findIndex((end) => end < b.from);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = b.to;
    return { ...b, lane };
  });
}

export function WeekView({
  weekStart,
  entries,
  onSelect,
  selectedId,
}: {
  weekStart: Date;
  entries: CalendarEntry[];
  onSelect: (e: CalendarEntry) => void;
  selectedId?: string | null;
}) {
  const now = useNow();

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const { allDay, timed } = useMemo(() => {
    const allDay: CalendarEntry[] = [];
    const timed: CalendarEntry[] = [];
    for (const e of entries) (isAllDay(e, now) ? allDay : timed).push(e);
    return { allDay, timed };
  }, [entries, now]);

  const bars = useMemo(() => layoutAllDay(allDay, weekStart, now), [allDay, weekStart, now]);
  const [expanded, setExpanded] = useState(false);
  const laneCount = bars.reduce((n, b) => Math.max(n, b.lane + 1), 0);
  const shownLanes = expanded ? laneCount : Math.min(laneCount, ALL_DAY_LANES);
  const hiddenPerDay = days.map((_, i) => bars.filter((b) => b.lane >= shownLanes && b.from <= i && b.to >= i).length);

  const perDay = useMemo(
    () =>
      days.map((day) =>
        layoutDay(
          timed.filter((e) => isSameDay(new Date(drawnSpan(e, now).start), day)),
          day,
          now,
        ),
      ),
    [days, timed, now],
  );

  // open on the working day rather than at midnight
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 7.5 * HOUR_PX;
  }, []);

  const gridCols = "grid grid-cols-[3.5rem_repeat(7,minmax(7.5rem,1fr))]";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-x-auto">
      <div className="min-w-[56rem] flex min-h-0 flex-1 flex-col">
        {/* day headers */}
        <div className={cn(gridCols, "border-b border-border")}>
          <div />
          {days.map((d) => (
            <div key={d.toISOString()} className="flex items-baseline gap-1.5 border-l border-border px-2 py-2 text-sm">
              <span className="text-muted-foreground">{format(d, "EEE")}</span>
              <span
                className={cn(
                  "tabular-nums font-semibold",
                  isToday(d) && "flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground",
                )}
              >
                {format(d, "d")}
              </span>
            </div>
          ))}
        </div>

        {/* all-day row */}
        <div className={cn(gridCols, "border-b border-border")}>
          <div className="px-2 py-1.5 text-xs text-muted-foreground">All day</div>
          <div
            className="relative col-span-7 grid grid-cols-7"
            style={{ minHeight: Math.max(1, shownLanes) * 26 + 8 + (hiddenPerDay.some(Boolean) ? 20 : 0) }}
          >
            {days.map((d) => (
              <div key={d.toISOString()} className="border-l border-border" />
            ))}
            {bars
              .filter((b) => b.lane < shownLanes)
              .map((b) => (
                <EntryChip
                  key={b.entry.id}
                  entry={b.entry}
                  now={now}
                  selected={selectedId === b.entry.id}
                  onSelect={onSelect}
                  className={cn("absolute h-6", b.clippedStart && "rounded-l-none", b.clippedEnd && "rounded-r-none")}
                  style={{
                    top: 4 + b.lane * 26,
                    left: `calc(${(b.from / 7) * 100}% + 3px)`,
                    width: `calc(${((b.to - b.from + 1) / 7) * 100}% - 6px)`,
                  }}
                />
              ))}
            {hiddenPerDay.map((n, i) =>
              n > 0 ? (
                <button
                  key={i}
                  type="button"
                  onClick={() => setExpanded(true)}
                  className="absolute bottom-1 px-2 text-left text-xs text-muted-foreground hover:text-foreground"
                  style={{ left: `${(i / 7) * 100}%` }}
                >
                  +{n} more
                </button>
              ) : null,
            )}
            {expanded && laneCount > ALL_DAY_LANES && (
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="absolute right-2 bottom-1 text-xs text-muted-foreground hover:text-foreground"
              >
                Show less
              </button>
            )}
          </div>
        </div>

        {/* hours */}
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div className={cn(gridCols, "relative")} style={{ height: 24 * HOUR_PX }}>
            <div className="relative">
              {Array.from({ length: 24 }, (_, h) => (
                <span
                  key={h}
                  className="absolute right-2 -translate-y-1/2 text-xs text-muted-foreground tabular-nums"
                  style={{ top: h * HOUR_PX }}
                >
                  {h === 0 ? "" : format(new Date(2000, 0, 1, h), "h a")}
                </span>
              ))}
            </div>
            {days.map((day, i) => (
              <div key={day.toISOString()} className="relative border-l border-border">
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="absolute inset-x-0 border-t border-border/60" style={{ top: h * HOUR_PX }} />
                ))}
                {isToday(day) && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-10 h-px bg-brand"
                    style={{ top: ((now - startOfDay(day).getTime()) / 3_600_000) * HOUR_PX }}
                  >
                    <span className="absolute -top-[3px] -left-[3px] size-[7px] rounded-full bg-brand" />
                  </div>
                )}
                {perDay[i].map((p) => (
                  <EntryChip
                    key={p.entry.id}
                    entry={p.entry}
                    now={now}
                    stacked={p.height >= 40}
                    selected={selectedId === p.entry.id}
                    onSelect={onSelect}
                    className="absolute"
                    style={{
                      top: p.top + 1,
                      height: p.height - 2,
                      left: `calc(${(p.col / p.cols) * 100}% + 2px)`,
                      width: `calc(${100 / p.cols}% - 4px)`,
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function EntryChip({
  entry,
  now,
  stacked,
  selected,
  onSelect,
  className,
  style,
}: {
  entry: CalendarEntry;
  now: number;
  /** tall enough for a second line */
  stacked?: boolean;
  selected?: boolean;
  onSelect: (e: CalendarEntry) => void;
  className?: string;
  style?: CSSProperties;
}) {
  const Icon = KIND_META[entry.kind].icon;
  const tone = entryTone(entry, now);
  const duration = formatDuration(entry, now);
  const sub = entrySubtitle(entry);
  return (
    <button
      type="button"
      onClick={() => onSelect(entry)}
      title={`${KIND_META[entry.kind].noun}: ${entry.title}`}
      className={cn(
        "flex min-w-0 overflow-hidden rounded-md border-l-2 px-1.5 text-left text-xs transition-colors",
        stacked ? "flex-col gap-0.5 py-1" : "items-center gap-1.5",
        ENTRY_SURFACE[tone],
        selected && "ring-1 ring-foreground/40",
        className,
      )}
      style={style}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <Icon className="size-3 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium text-foreground">{entry.title}</span>
      </span>
      {stacked ? (
        <span className="truncate text-muted-foreground tabular-nums">
          {formatTime(entry.start)}
          {duration && ` · ${duration}`}
          {sub && ` · ${sub}`}
        </span>
      ) : (
        <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">{formatTime(entry.start)}</span>
      )}
    </button>
  );
}
