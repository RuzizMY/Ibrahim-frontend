"use client";

// Board: the week as seven columns, one per day, each a stack of filled cards in time
// order. It is the default because a busy day reads top to bottom without hunting
// across an hour grid. A span that runs over several days (an alert firing since
// Tuesday) shows on every day it touches, and says where it began.
import { addDays, format, isSameDay, isToday } from "date-fns";
import { Clock } from "lucide-react";
import { useMemo } from "react";
import type { CalendarEntry } from "@/lib/api/endpoints/calendar";
import { StatusPill } from "@/components/ops";
import { cn } from "@/lib/utils";
import {
  ENTRY_CARD,
  ENTRY_CARD_SELECTED,
  ENTRY_FILL,
  ENTRY_ICON,
  KIND_META,
  drawnSpan,
  entryStateWord,
  entrySubtitle,
  entryTone,
  formatDuration,
  formatTime,
  overlapsDay,
  useNow,
  type SelectEntry,
} from "./shared";

export function BoardView({
  start,
  days: count,
  entries,
  onSelect,
  selectedId,
}: {
  start: Date;
  days: number;
  entries: CalendarEntry[];
  onSelect: SelectEntry;
  selectedId?: string | null;
}) {
  const now = useNow();
  const columns = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => addDays(start, i)).map((day) => ({
        day,
        items: entries
          .filter((e) => overlapsDay(e, day, now))
          .sort((a, b) => drawnSpan(a, now).start - drawnSpan(b, now).start),
      })),
    [start, count, entries, now],
  );

  return (
    <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-1">
      {columns.map(({ day, items }) => {
        const today = isToday(day);
        return (
          <section
            key={day.toISOString()}
            aria-label={format(day, "EEEE d MMMM")}
            className="flex min-h-0 w-72 shrink-0 flex-col rounded-xl border border-border bg-muted/50 dark:bg-background"
          >
            <header className="flex items-center gap-2 px-3 py-2.5 text-sm">
              <span className={cn("font-medium", today ? "text-foreground" : "text-muted-foreground")}>
                {format(day, "EEEE, d MMM")}
              </span>
              {today && <StatusPill status="info">today</StatusPill>}
              <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-md bg-elev-3 px-1.5 text-xs tabular-nums text-muted-foreground">
                {items.length}
              </span>
            </header>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
              {items.length === 0 ? (
                <p className="px-2 py-8 text-center text-xs text-muted-foreground">Nothing on this day.</p>
              ) : (
                items.map((e) => <BoardCard key={e.id} entry={e} day={day} now={now} onSelect={onSelect} selected={selectedId === e.id} />)
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function BoardCard({
  entry,
  day,
  now,
  onSelect,
  selected,
}: {
  entry: CalendarEntry;
  day: Date;
  now: number;
  onSelect: SelectEntry;
  selected: boolean;
}) {
  const meta = KIND_META[entry.kind];
  const Icon = meta.icon;
  const tone = entryTone(entry, now);
  const sub = entrySubtitle(entry);
  const duration = formatDuration(entry, now);
  const startedHere = isSameDay(new Date(entry.start), day);
  const when = startedHere ? formatTime(entry.start) : `since ${format(new Date(entry.start), "EEE h:mm a")}`;

  return (
    <button
      type="button"
      onClick={(ev) => onSelect(entry, ev.currentTarget)}
      className={cn("flex w-full flex-col gap-2 rounded-lg p-3 text-left", ENTRY_CARD, ENTRY_FILL[tone], selected && ENTRY_CARD_SELECTED)}
    >
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className={cn("size-3.5 shrink-0", ENTRY_ICON[tone])} />
        <span className="shrink-0 text-foreground">{meta.noun}</span>
        {sub && <span className="truncate">{sub}</span>}
      </span>
      <span className="line-clamp-2 text-sm font-medium text-foreground">{entry.title}</span>
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
        <Clock className="size-3.5 shrink-0" />
        <span className="truncate">{[when, duration].filter(Boolean).join(" · ")}</span>
        <StatusPill status={tone} className="ml-auto shrink-0">
          {entryStateWord(entry, now)}
        </StatusPill>
      </span>
    </button>
  );
}
