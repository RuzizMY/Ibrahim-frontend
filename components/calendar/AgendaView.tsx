"use client";

// Agenda: the same week as a list, one group per day — what a phone shows, and the
// fastest way to read a busy day without hunting across the grid.
import { addDays, format, isToday } from "date-fns";
import type { CalendarEntry } from "@/lib/api/endpoints/calendar";
import { StatusPill } from "@/components/ops";
import { cn } from "@/lib/utils";
import { KIND_META, type SelectEntry, entryStateWord, entrySubtitle, entryTone, formatDuration, formatTime, overlapsDay, useNow } from "./shared";

export function AgendaView({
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
  const days = Array.from({ length: count }, (_, i) => addDays(start, i))
    .map((d) => ({ day: d, items: entries.filter((e) => overlapsDay(e, d, now)) }))
    .filter((g) => g.items.length > 0);

  if (days.length === 0) {
    return <p className="px-4 py-10 text-center text-sm text-muted-foreground">Nothing in this range.</p>;
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {days.map(({ day, items }) => (
        <section key={day.toISOString()} className="border-b border-border last:border-b-0">
          <h3 className="sticky top-0 z-10 flex items-baseline gap-2 bg-card px-4 py-2 text-sm">
            <span className={cn("font-semibold", isToday(day) && "text-brand")}>{format(day, "EEEE d MMMM")}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{items.length}</span>
          </h3>
          <ul className="px-2 pb-2">
            {items.map((e) => {
              const Icon = KIND_META[e.kind].icon;
              const tone = entryTone(e, now);
              const duration = formatDuration(e, now);
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={(ev) => onSelect(e, ev.currentTarget)}
                    className={cn(
                      "flex min-h-9 w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted/40",
                      selectedId === e.id && "bg-muted/50",
                    )}
                  >
                    <span className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">{formatTime(e.start)}</span>
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-foreground">{e.title}</span>
                      <span className="truncate text-xs text-muted-foreground tabular-nums">
                        {[KIND_META[e.kind].noun, entrySubtitle(e), duration].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <StatusPill status={tone} className="ml-auto w-[74px] justify-center">
                      {entryStateWord(e, now)}
                    </StatusPill>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
