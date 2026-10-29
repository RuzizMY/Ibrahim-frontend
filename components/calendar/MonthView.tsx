"use client";

// Month grid: six weeks, Monday first. A cell lists what touched that day — a span
// running across several days appears on each of them — up to three, then "+N more",
// which opens that day's week.
import { addDays, format, isSameMonth, isToday } from "date-fns";
import { useMemo } from "react";
import type { CalendarEntry } from "@/lib/api/endpoints/calendar";
import { StatusDot } from "@/components/ops";
import { cn } from "@/lib/utils";
import { KIND_META, entryTone, formatTime, overlapsDay, useNow } from "./shared";

const PER_CELL = 3;

export function MonthView({
  gridStart,
  month,
  entries,
  onSelect,
  onOpenDay,
  selectedId,
}: {
  gridStart: Date;
  month: Date;
  entries: CalendarEntry[];
  onSelect: (e: CalendarEntry) => void;
  onOpenDay: (day: Date) => void;
  selectedId?: string | null;
}) {
  const now = useNow();
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart]);
  const byDay = useMemo(
    () => days.map((d) => entries.filter((e) => overlapsDay(e, d, now))),
    [days, entries, now],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-x-auto">
      <div className="flex min-h-0 min-w-[42rem] flex-1 flex-col">
        <div className="grid grid-cols-7 border-b border-border">
          {days.slice(0, 7).map((d) => (
            <div key={d.toISOString()} className="px-2 py-2 text-sm text-muted-foreground">
              {format(d, "EEE")}
            </div>
          ))}
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">
          {days.map((d, i) => {
            const items = byDay[i];
            const inMonth = isSameMonth(d, month);
            return (
              <div
                key={d.toISOString()}
                className={cn(
                  "flex min-h-24 min-w-0 flex-col gap-0.5 border-border p-1",
                  i % 7 !== 0 && "border-l",
                  i >= 7 && "border-t",
                  !inMonth && "bg-muted/30",
                )}
              >
                <button
                  type="button"
                  onClick={() => onOpenDay(d)}
                  className={cn(
                    "mb-0.5 flex size-6 items-center justify-center self-start rounded-md text-xs tabular-nums hover:bg-muted",
                    inMonth ? "text-foreground" : "text-muted-foreground",
                    isToday(d) && "bg-primary font-semibold text-primary-foreground hover:bg-primary",
                  )}
                  aria-label={`Open the week of ${format(d, "d MMMM")}`}
                >
                  {format(d, "d")}
                </button>
                {items.slice(0, PER_CELL).map((e) => {
                  const Icon = KIND_META[e.kind].icon;
                  return (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => onSelect(e)}
                      title={`${KIND_META[e.kind].noun}: ${e.title}`}
                      className={cn(
                        "flex h-6 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-left text-xs hover:bg-muted/60",
                        selectedId === e.id && "bg-muted",
                      )}
                    >
                      <StatusDot status={entryTone(e, now)} />
                      <Icon className="size-3 shrink-0 text-muted-foreground" />
                      <span className="truncate text-foreground">{e.title}</span>
                      <span className="ml-auto hidden shrink-0 text-muted-foreground tabular-nums xl:inline">
                        {formatTime(e.start)}
                      </span>
                    </button>
                  );
                })}
                {items.length > PER_CELL && (
                  <button
                    type="button"
                    onClick={() => onOpenDay(d)}
                    className="px-1.5 text-left text-xs text-muted-foreground hover:text-foreground"
                  >
                    +{items.length - PER_CELL} more
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
