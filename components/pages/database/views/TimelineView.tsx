"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { DbDateCell, DbRow } from "@/lib/api";
import { useDatabaseRows } from "@/hooks/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  TIMELINE_ZOOM,
  addDays,
  barGeometry,
  cellSpan,
  diffDays,
  keyToLocalDate,
  reschedule,
  timelineStart,
  timelineTicks,
  todayKey,
  type DayKey,
  type RescheduleMode,
  type TimelineZoom,
} from "@/lib/page-database/dates";
import { andFilters } from "@/lib/page-database/filter-tree";
import { isDateCell } from "@/lib/page-database/format";
import { RowIcon } from "../cells/chips";
import { useDbView, useRowActions } from "../context";
import { MiniSelect } from "../ui/MiniSelect";
import { LoadMore } from "./shared";
import { resolveDateProperties } from "./useDateProperty";

const ROW_H = 36;
const NAME_W = 224;
const DAY_FMT = new Intl.DateTimeFormat("en-US", { day: "numeric" });
const MONTH_FMT = new Intl.DateTimeFormat("en-US", { month: "short" });
const MONTH_YEAR_FMT = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });

interface DragState {
  rowId: string;
  mode: RescheduleMode;
  startX: number;
  delta: number;
}

/**
 * Gantt-style timeline. Bars run from the date cell's start to the end-date
 * property (or the cell's own end); drag a bar to move it, drag an edge to
 * resize. Only rows overlapping the visible window are fetched (`range`);
 * undated rows are listed on the side and can be dropped onto the grid.
 */
export function TimelineView() {
  const { database, config, editable, inline, queryBase, effectiveFilter } = useDbView();
  const actions = useRowActions();
  const { date: dateProp, end: endProp } = resolveDateProperties(database, config);
  const [zoom, setZoom] = useState<TimelineZoom>("week");
  const [start, setStart] = useState<DayKey>(() => timelineStart(todayKey(), "week"));
  const [drag, setDrag] = useState<DragState | null>(null);
  const [dropping, setDropping] = useState<string | null>(null);
  const { pxPerDay, days, step } = TIMELINE_ZOOM[zoom];
  const end = addDays(start, days - 1);
  const today = todayKey();

  const rows = useDatabaseRows(
    database.id,
    {
      ...queryBase,
      range: dateProp ? { propertyId: dateProp.id, endPropertyId: endProp?.id, from: start, to: end } : undefined,
      limit: 500,
    },
    { enabled: Boolean(dateProp) },
  );
  const undated = useDatabaseRows(
    database.id,
    {
      ...queryBase,
      filter: dateProp ? andFilters(effectiveFilter, { property: dateProp.id, operator: "isEmpty" }) : undefined,
      limit: 100,
    },
    { enabled: Boolean(dateProp) },
  );

  const ticks = useMemo(() => timelineTicks(start, days, zoom), [start, days, zoom]);

  // commit a bar drag on pointerup; the listeners read the latest drag through a ref
  const dragRef = useRef<DragState | null>(null);
  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);
  const commitRef = useRef<(d: DragState) => void>(() => {});
  useEffect(() => {
    commitRef.current = (d: DragState) => {
      if (!dateProp) return;
      const row = rows.items.find((r) => r.id === d.rowId);
      if (!row) return;
      if (d.delta === 0) {
        if (d.mode === "move") actions.openRow(row.id);
        return;
      }
      const cell = row.properties[dateProp.id];
      if (!isDateCell(cell)) return;
      const endCell = endProp ? (row.properties[endProp.id] as DbDateCell | undefined) : undefined;
      const next = reschedule(cell, endCell, Boolean(endProp), d.mode, d.delta);
      actions.updateCells(row.id, {
        [dateProp.id]: next.date,
        ...(endProp && next.end ? { [endProp.id]: next.end } : {}),
      });
    };
  });

  const beginDrag = (row: DbRow, mode: RescheduleMode, e: ReactPointerEvent) => {
    if (!editable) return;
    e.preventDefault();
    e.stopPropagation();
    const initial = { rowId: row.id, mode, startX: e.clientX, delta: 0 };
    setDrag(initial);
    const onMove = (ev: PointerEvent) => {
      const delta = Math.round((ev.clientX - initial.startX) / pxPerDay);
      setDrag((d) => (d && d.delta !== delta ? { ...d, delta } : d));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const final = dragRef.current;
      setDrag(null);
      if (final) commitRef.current(final);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  if (!dateProp) {
    return (
      <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
        A timeline needs a date property. Add one to this database, then pick it in the view settings.
      </p>
    );
  }

  const spanOf = (row: DbRow) => {
    const base = cellSpan(
      row.properties[dateProp.id] as DbDateCell | undefined,
      endProp ? (row.properties[endProp.id] as DbDateCell | undefined) : undefined,
    );
    if (!base || drag?.rowId !== row.id || drag.delta === 0) return base;
    // live preview while dragging, with the same clamping rules as the commit
    const width = diffDays(base.start, base.end);
    if (drag.mode === "move") return { start: addDays(base.start, drag.delta), end: addDays(base.end, drag.delta) };
    if (drag.mode === "end") return { start: base.start, end: addDays(base.end, Math.max(drag.delta, -width)) };
    return { start: addDays(base.start, Math.min(drag.delta, width)), end: base.end };
  };

  // the grid wrapper is the drop target, so an undated row can land even when no row is scheduled yet
  const dropUndated = (rowId: string, e: ReactDragEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - NAME_W;
    if (x < 0) return;
    const day = addDays(start, Math.min(days - 1, Math.floor(x / pxPerDay)));
    actions.updateCell(rowId, dateProp.id, { start: day });
  };
  const trackWidth = days * pxPerDay;
  const todayOffset = diffDays(start, today);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-36 text-sm font-semibold">
          {MONTH_YEAR_FMT.format(keyToLocalDate(start))} – {MONTH_YEAR_FMT.format(keyToLocalDate(end))}
        </h3>
        <Button variant="ghost" size="icon-sm" aria-label="Earlier" onClick={() => setStart((s) => addDays(s, -step))}>
          <ChevronLeft />
        </Button>
        <Button variant="outline" size="xs" onClick={() => setStart(timelineStart(today, zoom))}>
          Today
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Later" onClick={() => setStart((s) => addDays(s, step))}>
          <ChevronRight />
        </Button>
        <MiniSelect<TimelineZoom>
          ariaLabel="Zoom"
          value={zoom}
          options={[
            { value: "day", label: "Days" },
            { value: "week", label: "Weeks" },
            { value: "month", label: "Months" },
          ]}
          onChange={(z) => {
            setZoom(z);
            setStart(timelineStart(today, z));
          }}
          className="w-24"
        />
        {rows.isFetching && <span className="text-xs text-muted-foreground">Loading…</span>}
      </div>

      <div className="flex gap-3">
        <div
          className={cn(
            "min-w-0 flex-1 overflow-auto rounded-md border border-border/60",
            inline ? "max-h-[28rem]" : "max-h-[calc(100vh-16rem)]",
          )}
        >
          <div
            style={{ width: NAME_W + trackWidth }}
            className={cn("relative min-h-32", dropping && "bg-primary/5")}
            onDragOver={(e) => {
              if (!dropping) return;
              e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dropping) dropUndated(dropping, e);
              setDropping(null);
            }}
          >
            {/* header */}
            <div className="sticky top-0 z-20 flex border-b border-border/60 bg-background">
              <div className="sticky left-0 z-10 shrink-0 border-r border-border/60 bg-background px-2 py-1.5 text-xs font-medium text-muted-foreground" style={{ width: NAME_W }}>
                Name
              </div>
              <div className="relative h-8" style={{ width: trackWidth }}>
                {ticks.map((t) => (
                  <span
                    key={t.key}
                    className={cn(
                      "absolute top-0 flex h-full items-end border-l pb-1 pl-1 text-[11px] whitespace-nowrap",
                      t.major ? "border-border text-foreground/80" : "border-border/40 text-muted-foreground",
                    )}
                    style={{ left: t.offset * pxPerDay, width: zoom === "day" ? pxPerDay : undefined }}
                  >
                    {zoom === "month"
                      ? MONTH_FMT.format(keyToLocalDate(t.key))
                      : zoom === "week"
                        ? `${MONTH_FMT.format(keyToLocalDate(t.key))} ${DAY_FMT.format(keyToLocalDate(t.key))}`
                        : DAY_FMT.format(keyToLocalDate(t.key))}
                  </span>
                ))}
              </div>
            </div>

            {/* today marker */}
            {todayOffset >= 0 && todayOffset < days && (
              <div
                aria-hidden
                className="pointer-events-none absolute top-8 bottom-0 z-[5] w-px bg-primary/60"
                style={{ left: NAME_W + todayOffset * pxPerDay + pxPerDay / 2 }}
              />
            )}

            {rows.items.map((row) => {
              const span = spanOf(row);
              const geo = span ? barGeometry(span, start, days, pxPerDay) : null;
              return (
                <div key={row.id} className="group/tl flex border-b border-border/30" style={{ height: ROW_H }}>
                  <div
                    className="sticky left-0 z-10 flex shrink-0 items-center gap-1.5 truncate border-r border-border/60 bg-background px-2 text-sm"
                    style={{ width: NAME_W }}
                  >
                    <RowIcon icon={row.icon} />
                    <button type="button" className="truncate text-left hover:underline" onClick={() => actions.openRow(row.id)}>
                      {row.title || "Untitled"}
                    </button>
                  </div>
                  <div className="relative" style={{ width: trackWidth }}>
                    {geo && (
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label={`${row.title || "Untitled"}: ${span!.start} to ${span!.end}`}
                        onPointerDown={(e) => beginDrag(row, "move", e)}
                        onKeyDown={(e) => e.key === "Enter" && actions.openRow(row.id)}
                        onClick={() => !editable && actions.openRow(row.id)}
                        className={cn(
                          "absolute top-1.5 flex h-6 touch-none items-center overflow-hidden rounded-md border border-primary/40 bg-primary/20 text-xs text-foreground select-none",
                          editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                          geo.clippedStart && "rounded-l-none",
                          geo.clippedEnd && "rounded-r-none",
                          drag?.rowId === row.id && "ring-2 ring-primary/60",
                        )}
                        style={{ left: geo.left, width: Math.max(geo.width, 6) }}
                      >
                        {editable && !geo.clippedStart && (
                          <span
                            aria-hidden
                            onPointerDown={(e) => beginDrag(row, "start", e)}
                            className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize hover:bg-primary/50"
                          />
                        )}
                        <span className="truncate px-2">{row.title || "Untitled"}</span>
                        {editable && !geo.clippedEnd && (
                          <span
                            aria-hidden
                            onPointerDown={(e) => beginDrag(row, "end", e)}
                            className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize hover:bg-primary/50"
                          />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {!rows.isLoading && rows.items.length === 0 && (
              <p className="px-3 py-6 text-sm text-muted-foreground" style={{ width: NAME_W + Math.min(trackWidth, 480) }}>
                Nothing scheduled in this window.
              </p>
            )}
          </div>
          <LoadMore hasMore={rows.hasMore} loading={rows.isLoadingMore} onLoad={() => void rows.loadMore()} />
        </div>

        <aside className="hidden w-52 shrink-0 flex-col gap-1 md:flex" aria-label="Rows without a date">
          <p className="px-1 text-xs font-medium text-muted-foreground">
            No date <span className="font-normal">({undated.total})</span>
          </p>
          <ul className="flex max-h-[24rem] flex-col gap-1 overflow-y-auto">
            {undated.items.map((row) => (
              <li
                key={row.id}
                draggable={editable}
                onDragStart={(e) => {
                  setDropping(row.id);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", row.id);
                }}
                onDragEnd={() => setDropping(null)}
                className={cn(
                  "flex items-center gap-1.5 rounded-md border border-border/60 bg-card px-2 py-1 text-sm",
                  editable && "cursor-grab",
                )}
              >
                <RowIcon icon={row.icon} />
                <button type="button" className="truncate text-left hover:underline" onClick={() => actions.openRow(row.id)}>
                  {row.title || "Untitled"}
                </button>
              </li>
            ))}
            {undated.items.length === 0 && !undated.isLoading && (
              <li className="px-1 text-xs text-muted-foreground">Every row has a date.</li>
            )}
          </ul>
          {editable && undated.items.length > 0 && (
            <p className="px-1 text-[11px] text-muted-foreground">Drag a row onto the timeline to schedule it.</p>
          )}
          <LoadMore hasMore={undated.hasMore} loading={undated.isLoadingMore} onLoad={() => void undated.loadMore()} />
        </aside>
      </div>
    </div>
  );
}
