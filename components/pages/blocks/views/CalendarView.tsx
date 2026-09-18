"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { guessDateProperty, parseDate, propertyValue, type ViewRow } from "@/lib/blocknote/viewModel";
import { RowIcon, type ViewBodyProps } from "./shared";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Chips per day before collapsing into "+N more". */
const PER_DAY = 3;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** A Monday-first month grid; each row page sits on the day of `dateProperty`. */
export function CalendarView({ config, rows, schema, onOpen }: ViewBodyProps) {
  const dateProp = config.dateProperty ?? guessDateProperty(rows, schema);
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const byDay = new Map<string, ViewRow[]>();
  let undated = 0;
  for (const r of rows) {
    const d = parseDate(propertyValue(r, dateProp));
    if (!d) {
      undated++;
      continue;
    }
    const k = dayKey(d);
    byDay.set(k, [...(byDay.get(k) ?? []), r]);
  }

  // 6 weeks from the Monday on or before the 1st
  const lead = (month.getDay() + 6) % 7;
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - lead);
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const today = dayKey(new Date());

  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1">
        <span className="mr-auto text-sm font-medium text-foreground">
          {month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </span>
        {undated > 0 && <span className="mr-2 text-xs text-muted-foreground">{undated} without a date</span>}
        <button
          type="button"
          onClick={() => {
            const now = new Date();
            setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
          }}
          className="rounded px-2 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          Today
        </button>
        <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="rounded p-1 text-muted-foreground hover:bg-accent">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Next month" onClick={() => shift(1)} className="rounded p-1 text-muted-foreground hover:bg-accent">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 overflow-hidden rounded-lg border border-border/60 text-xs">
        {WEEKDAYS.map((d) => (
          <div key={d} className="border-b border-border/60 bg-muted/30 px-2 py-1 font-medium text-muted-foreground">
            {d}
          </div>
        ))}
        {days.map((d, i) => {
          const items = byDay.get(dayKey(d)) ?? [];
          const inMonth = d.getMonth() === month.getMonth();
          return (
            <div
              key={i}
              className={cn(
                "min-h-24 space-y-1 border-border/40 p-1",
                i % 7 !== 6 && "border-r",
                i < 35 && "border-b",
                !inMonth && "bg-muted/20",
              )}
            >
              <div
                className={cn(
                  "flex h-5 w-5 items-center justify-center rounded-full text-[11px]",
                  dayKey(d) === today ? "bg-primary text-primary-foreground" : inMonth ? "text-foreground" : "text-muted-foreground/50",
                )}
              >
                {d.getDate()}
              </div>
              {items.slice(0, PER_DAY).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onOpen(r.id)}
                  className="flex w-full items-center gap-1 truncate rounded bg-primary/10 px-1.5 py-0.5 text-left text-[11px] text-foreground hover:bg-primary/20"
                >
                  <RowIcon icon={r.icon} className="h-3 w-3" />
                  <span className="truncate">{r.title || "Untitled"}</span>
                </button>
              ))}
              {items.length > PER_DAY && (
                <p className="px-1.5 text-[11px] text-muted-foreground">+{items.length - PER_DAY} more</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
