"use client";

import { useMemo, useState, type CSSProperties, type DragEvent } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { DbDateCell, DbRow } from "@/lib/api";
import { useDatabaseRows } from "@/hooks/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  addMonths,
  cellSpan,
  diffDays,
  keyToLocalDate,
  layoutWeek,
  monthGrid,
  shiftDateCell,
  startOfMonth,
  todayKey,
  type DayKey,
} from "@/lib/page-database/dates";
import { isDateCell } from "@/lib/page-database/format";
import { RowIcon } from "../cells/chips";
import { useDbView, useRowActions } from "../context";
import { resolveDateProperties } from "./useDateProperty";

const MONTH_FMT = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Month grid. Rows are fetched for the visible weeks only (`range`), laid out
 * as bars that span multiple days when the date cell has an end. Drag a bar
 * to another day to reschedule it (duration kept); "+" on a day creates a row
 * dated that day.
 */
export function CalendarView() {
  const { database, config, editable, queryBase } = useDbView();
  const actions = useRowActions();
  const [month, setMonth] = useState<DayKey>(() => startOfMonth(todayKey()));
  const [drag, setDrag] = useState<{ rowId: string; grabbed: DayKey } | null>(null);
  const [overDay, setOverDay] = useState<DayKey | null>(null);
  const { date: dateProp } = resolveDateProperties(database, config);

  const weeks = useMemo(() => monthGrid(month), [month]);
  const from = weeks[0][0];
  const to = weeks[weeks.length - 1][6];
  const rows = useDatabaseRows(
    database.id,
    { ...queryBase, range: dateProp ? { propertyId: dateProp.id, from, to } : undefined, limit: 500 },
    { enabled: Boolean(dateProp) },
  );

  const spans = useMemo(() => {
    if (!dateProp) return [];
    return rows.items.flatMap((row) => {
      const span = cellSpan(row.properties[dateProp.id] as DbDateCell | undefined);
      return span ? [{ id: row.id, ...span }] : [];
    });
  }, [rows.items, dateProp]);
  const rowById = useMemo(() => new Map(rows.items.map((r) => [r.id, r])), [rows.items]);

  if (!dateProp) {
    return (
      <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
        A calendar needs a date property. Add one to this database, then pick it in the view settings.
      </p>
    );
  }

  const today = todayKey();
  const dropOn = (day: DayKey) => {
    if (!drag) return;
    const row = rowById.get(drag.rowId);
    const cell = row?.properties[dateProp.id];
    const delta = diffDays(drag.grabbed, day);
    if (row && isDateCell(cell) && delta !== 0) actions.updateCell(row.id, dateProp.id, shiftDateCell(cell, delta));
    setDrag(null);
    setOverDay(null);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="min-w-40 text-sm font-semibold">{MONTH_FMT.format(keyToLocalDate(month))}</h3>
        <Button variant="ghost" size="icon-sm" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))}>
          <ChevronLeft />
        </Button>
        <Button variant="outline" size="xs" onClick={() => setMonth(startOfMonth(today))}>
          Today
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))}>
          <ChevronRight />
        </Button>
        {rows.isFetching && <span className="text-xs text-muted-foreground">Loading…</span>}
      </div>

      <div className="overflow-hidden rounded-md border border-border/60">
        <div className="grid grid-cols-7 border-b border-border/60 bg-muted/20 text-xs text-muted-foreground">
          {WEEKDAYS.map((d) => (
            <div key={d} className="px-2 py-1">
              {d}
            </div>
          ))}
        </div>
        {weeks.map((week) => {
          const segments = layoutWeek(week[0], spans);
          const lanes = segments.reduce((n, s) => Math.max(n, s.lane + 1), 0);
          return (
            <div
              key={week[0]}
              className="grid grid-cols-7 border-b border-border/40 last:border-b-0"
              style={{ gridTemplateRows: `1.75rem repeat(${lanes}, 1.625rem) minmax(1.5rem, 1fr)`, minHeight: "7rem" }}
            >
              {week.map((day, col) => (
                <DayCell
                  key={day}
                  day={day}
                  col={col}
                  inMonth={day.slice(0, 7) === month.slice(0, 7)}
                  isToday={day === today}
                  isOver={overDay === day}
                  editable={editable}
                  onCreate={() => void actions.createRow({ [dateProp.id]: { start: day } })}
                  onDragOver={(e) => {
                    if (!drag) return;
                    e.preventDefault();
                    setOverDay(day);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    dropOn(day);
                  }}
                />
              ))}
              {segments.map((seg) => {
                const row = rowById.get(seg.id);
                if (!row) return null;
                return (
                  <CalendarBar
                    key={seg.id}
                    row={row}
                    style={{ gridColumn: `${seg.startCol + 1} / ${seg.endCol + 2}`, gridRow: seg.lane + 2 }}
                    continuesBefore={seg.continuesBefore}
                    continuesAfter={seg.continuesAfter}
                    draggable={editable}
                    dragging={drag?.rowId === row.id}
                    onOpen={() => actions.openRow(row.id)}
                    onDragStart={(e) => {
                      // which day of the bar was grabbed, so the drop day maps to the same day
                      const rect = e.currentTarget.getBoundingClientRect();
                      const cols = seg.endCol - seg.startCol + 1;
                      const grabbedCol = seg.startCol + Math.min(cols - 1, Math.floor(((e.clientX - rect.left) / rect.width) * cols));
                      setDrag({ rowId: row.id, grabbed: week[grabbedCol] });
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", row.id);
                    }}
                    onDragEnd={() => {
                      setDrag(null);
                      setOverDay(null);
                    }}
                    onDragOver={(e) => {
                      // let drops land "through" other bars onto the day underneath
                      if (!drag) return;
                      e.preventDefault();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const cols = seg.endCol - seg.startCol + 1;
                      const col = seg.startCol + Math.min(cols - 1, Math.floor(((e.clientX - rect.left) / rect.width) * cols));
                      dropOn(week[col]);
                    }}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DayCell({
  day,
  col,
  inMonth,
  isToday,
  isOver,
  editable,
  onCreate,
  onDragOver,
  onDrop,
}: {
  day: DayKey;
  col: number;
  inMonth: boolean;
  isToday: boolean;
  isOver: boolean;
  editable: boolean;
  onCreate: () => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
}) {
  return (
    <div
      className={cn(
        "group/day flex items-start justify-between border-r border-border/40 px-1.5 pt-1 last:border-r-0",
        !inMonth && "bg-muted/15",
        isOver && "bg-primary/10",
      )}
      style={{ gridColumn: col + 1, gridRow: "1 / -1" }}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <span
        className={cn(
          "flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs",
          inMonth ? "text-foreground/80" : "text-muted-foreground/60",
          isToday && "bg-primary font-semibold text-primary-foreground",
        )}
      >
        {Number(day.slice(8))}
      </span>
      {editable && (
        <button
          type="button"
          aria-label={`New row on ${day}`}
          onClick={onCreate}
          className="rounded p-0.5 text-muted-foreground opacity-0 hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover/day:opacity-100"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

function CalendarBar({
  row,
  style,
  continuesBefore,
  continuesAfter,
  draggable,
  dragging,
  onOpen,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}: {
  row: DbRow;
  style: CSSProperties;
  continuesBefore: boolean;
  continuesAfter: boolean;
  draggable: boolean;
  dragging: boolean;
  onOpen: () => void;
  onDragStart: (e: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      draggable={draggable}
      onClick={onOpen}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={style}
      title={row.title || "Untitled"}
      className={cn(
        "z-[1] mx-0.5 my-px flex min-w-0 items-center gap-1 rounded-md border border-border/60 bg-card px-1.5 text-left text-xs shadow-xs hover:bg-muted",
        continuesBefore && "ml-0 rounded-l-none border-l-0",
        continuesAfter && "mr-0 rounded-r-none border-r-0",
        draggable && "cursor-grab active:cursor-grabbing",
        dragging && "opacity-50",
      )}
    >
      <RowIcon icon={row.icon} className="text-xs" />
      <span className="truncate">{row.title || "Untitled"}</span>
    </button>
  );
}
