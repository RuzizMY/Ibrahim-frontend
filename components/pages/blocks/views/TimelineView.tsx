"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { guessDateProperty, parseDate, propertyValue, type ViewRow } from "@/lib/blocknote/viewModel";
import { EmptyRows, RowIcon, type ViewBodyProps } from "./shared";

const DAY_MS = 86_400_000;
/** px per day at each zoom */
const SCALES = { week: 36, month: 12 } as const;
type Scale = keyof typeof SCALES;
const LABEL_W = 208;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysBetween = (a: Date, b: Date) => Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY_MS);

interface Bar {
  row: ViewRow;
  start: Date;
  end: Date;
}

/**
 * Horizontal bars from `dateProperty` to `endDateProperty` (a single day when
 * there is no end) over a scrollable day scale. Undated rows are listed below.
 */
export function TimelineView({ config, rows, schema, editable, onOpen }: ViewBodyProps) {
  const [scale, setScale] = useState<Scale>("week");
  const dateProp = config.dateProperty ?? guessDateProperty(rows, schema);
  const endProp = config.endDateProperty;

  const bars: Bar[] = [];
  const undated: ViewRow[] = [];
  for (const row of rows) {
    const raw = propertyValue(row, dateProp);
    const s = parseDate(raw);
    if (!s) {
      undated.push(row);
      continue;
    }
    // without an end property, a `{ start, end }` cell carries its own end
    const e =
      (endProp
        ? parseDate(propertyValue(row, endProp))
        : raw && typeof raw === "object" && !Array.isArray(raw)
          ? parseDate((raw as { end?: unknown }).end)
          : null) ?? s;
    bars.push({ row, start: startOfDay(s), end: startOfDay(e < s ? s : e) });
  }

  if (rows.length === 0) return <EmptyRows editable={editable} />;

  const today = startOfDay(new Date());
  const min = bars.reduce((m, b) => (b.start < m ? b.start : m), bars[0]?.start ?? today);
  const max = bars.reduce((m, b) => (b.end > m ? b.end : m), bars[0]?.end ?? today);
  const from = addDays(min < today ? min : today, -3);
  const span = Math.max(daysBetween(from, max > today ? max : today) + 7, scale === "week" ? 28 : 90);
  const dayW = SCALES[scale];
  const days = Array.from({ length: span }, (_, i) => addDays(from, i));
  const todayX = daysBetween(from, today) * dayW;

  return (
    <div className="space-y-2">
      <div className="flex justify-end gap-1">
        {(Object.keys(SCALES) as Scale[]).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setScale(s)}
            className={cn(
              "rounded px-2 py-0.5 text-xs capitalize",
              scale === s ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/50",
            )}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-border/60">
        <div style={{ width: LABEL_W + span * dayW }} className="relative text-xs">
          {/* scale */}
          <div className="flex border-b border-border/60 bg-muted/30">
            <div style={{ width: LABEL_W }} className="sticky left-0 z-10 shrink-0 bg-muted/30 px-3 py-1.5 font-medium text-muted-foreground backdrop-blur">
              Name
            </div>
            {days.map((d, i) => {
              const showLabel = scale === "week" || d.getDate() === 1 || i === 0 || d.getDay() === 1;
              return (
                <div
                  key={i}
                  style={{ width: dayW }}
                  className={cn(
                    "shrink-0 border-l border-border/30 py-1.5 text-center text-[10px] text-muted-foreground",
                    d.getDate() === 1 && "border-border",
                  )}
                >
                  {showLabel &&
                    (d.getDate() === 1 || i === 0
                      ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
                      : d.getDate())}
                </div>
              );
            })}
          </div>

          {/* bars */}
          {bars.map(({ row, start, end }) => {
            const left = daysBetween(from, start) * dayW;
            const width = (daysBetween(start, end) + 1) * dayW;
            return (
              <div key={row.id} className="flex h-9 items-center border-b border-border/30 last:border-b-0">
                <div style={{ width: LABEL_W }} className="sticky left-0 z-10 flex shrink-0 items-center gap-1.5 bg-card px-3">
                  <RowIcon icon={row.icon} />
                  <span className="truncate text-foreground">{row.title || "Untitled"}</span>
                </div>
                <div className="relative h-full flex-1">
                  <button
                    type="button"
                    onClick={() => onOpen(row.id)}
                    style={{ left, width: Math.max(width, 8) }}
                    title={`${start.toLocaleDateString()} → ${end.toLocaleDateString()}`}
                    className="absolute top-1.5 h-6 truncate rounded-md bg-primary/25 px-2 text-left text-[11px] text-foreground ring-1 ring-primary/40 hover:bg-primary/35"
                  >
                    {width > 60 ? row.title || "Untitled" : ""}
                  </button>
                </div>
              </div>
            );
          })}

          {todayX >= 0 && (
            <div
              style={{ left: LABEL_W + todayX + dayW / 2 }}
              className="pointer-events-none absolute inset-y-0 w-px bg-primary/60"
            />
          )}
        </div>
      </div>

      {undated.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>No date:</span>
          {undated.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onOpen(r.id)}
              className="rounded border border-border/60 px-1.5 py-0.5 hover:bg-accent/40 hover:text-foreground"
            >
              {r.title || "Untitled"}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
