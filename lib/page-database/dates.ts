import type { DbDateCell } from "@/lib/api/endpoints/page-databases";

// Calendar/timeline date math on *day keys* ("YYYY-MM-DD"). Keys are compared
// and shifted with UTC arithmetic so DST transitions never produce a 23- or
// 25-hour "day". Datetime cell values are reduced to the local calendar day
// they fall on — that is the day a person expects to see them on.

const DAY_MS = 86_400_000;
const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type DayKey = string;

/** Day number since the epoch (UTC) for a key. */
export function dayNumber(key: DayKey): number {
  const m = KEY_RE.exec(key);
  if (!m) throw new Error(`not a day key: ${key}`);
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
}

export function fromDayNumber(n: number): DayKey {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** Local calendar day of a Date. */
export function toDayKey(date: Date): DayKey {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export const todayKey = (): DayKey => toDayKey(new Date());

/** A cell value (date-only or ISO datetime) as the day it falls on; null when unparseable. */
export function valueToDayKey(value: string | null | undefined): DayKey | null {
  if (!value) return null;
  if (KEY_RE.test(value)) return value;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : toDayKey(new Date(ms));
}

/** A key as a local-midnight Date (for display formatting). */
export function keyToLocalDate(key: DayKey): Date {
  const m = KEY_RE.exec(key)!;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export const addDays = (key: DayKey, n: number): DayKey => fromDayNumber(dayNumber(key) + n);

/** b − a in whole days. */
export const diffDays = (a: DayKey, b: DayKey): number => dayNumber(b) - dayNumber(a);

/** 0 = Sunday … 6 = Saturday. */
export const weekday = (key: DayKey): number => (((dayNumber(key) + 4) % 7) + 7) % 7;

export function startOfWeek(key: DayKey, weekStartsOn = 0): DayKey {
  return addDays(key, -((weekday(key) - weekStartsOn + 7) % 7));
}

export function startOfMonth(key: DayKey): DayKey {
  return `${key.slice(0, 7)}-01`;
}

export function addMonths(key: DayKey, n: number): DayKey {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5, 7)) - 1 + n;
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  return `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

/**
 * The weeks a month view shows: whole weeks from the one containing the 1st
 * through the one containing the last day (4–6 rows).
 */
export function monthGrid(monthKey: DayKey, weekStartsOn = 0): DayKey[][] {
  const first = startOfMonth(monthKey);
  const last = addDays(addMonths(first, 1), -1);
  const weeks: DayKey[][] = [];
  for (let start = startOfWeek(first, weekStartsOn); dayNumber(start) <= dayNumber(last); start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }
  return weeks;
}

/** The [start, end] day span of a row, from its date cell and an optional separate end cell. */
export function cellSpan(
  cell: DbDateCell | null | undefined,
  endCell?: DbDateCell | null,
): { start: DayKey; end: DayKey } | null {
  const start = valueToDayKey(cell?.start);
  if (!start) return null;
  const endRaw = endCell ? endCell.start : cell?.end;
  const end = valueToDayKey(endRaw) ?? start;
  return dayNumber(end) < dayNumber(start) ? { start, end: start } : { start, end };
}

export interface SpanItem {
  id: string;
  start: DayKey;
  end: DayKey;
}

export interface WeekSegment {
  id: string;
  /** 0-based first and last column covered in this week */
  startCol: number;
  endCol: number;
  /** stacking row within the week, 0-based */
  lane: number;
  /** the item started before / continues after this week */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/**
 * Place multi-day items as bars across a 7-day week. Items go in start order
 * (longer first on a tie) and each takes the lowest lane free for all of its
 * columns — the usual calendar packing.
 */
export function layoutWeek(weekStart: DayKey, items: SpanItem[]): WeekSegment[] {
  const ws = dayNumber(weekStart);
  const we = ws + 6;
  const visible = items
    .map((it) => ({ it, s: dayNumber(it.start), e: dayNumber(it.end) }))
    .filter(({ s, e }) => e >= ws && s <= we)
    .sort((a, b) => a.s - b.s || b.e - b.s - (a.e - a.s) || a.it.id.localeCompare(b.it.id));

  const lanes: number[][] = []; // per lane: occupied columns
  const out: WeekSegment[] = [];
  for (const { it, s, e } of visible) {
    const startCol = Math.max(s, ws) - ws;
    const endCol = Math.min(e, we) - ws;
    let lane = lanes.findIndex((cols) => cols.every((c) => c < startCol || c > endCol));
    if (lane === -1) {
      lane = lanes.length;
      lanes.push([]);
    }
    for (let c = startCol; c <= endCol; c++) lanes[lane].push(c);
    out.push({ id: it.id, startCol, endCol, lane, continuesBefore: s < ws, continuesAfter: e > we });
  }
  return out;
}

/**
 * Move a date value by whole days. Date-only stays date-only; a datetime keeps
 * its time of day (shifted in UTC, which is exact for whole days).
 */
export function shiftDateValue(value: string, days: number): string {
  if (KEY_RE.test(value)) return addDays(value, days);
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? value : new Date(ms + days * DAY_MS).toISOString();
}

/** Shift a whole date cell, keeping its duration. */
export function shiftDateCell(cell: DbDateCell, days: number): DbDateCell {
  return cell.end
    ? { start: shiftDateValue(cell.start, days), end: shiftDateValue(cell.end, days) }
    : { start: shiftDateValue(cell.start, days) };
}

/** Replace the day of a date value, keeping a datetime's local time of day. */
export function setDay(value: string | null | undefined, key: DayKey): string {
  if (!value || KEY_RE.test(value)) return key;
  const cur = valueToDayKey(value);
  return cur ? shiftDateValue(value, diffDays(cur, key)) : key;
}

// ── timeline ───────────────────────────────────────────────────────────────

export type TimelineZoom = "day" | "week" | "month";

export const TIMELINE_ZOOM: Record<TimelineZoom, { pxPerDay: number; days: number; step: number }> = {
  // `step` = how far prev/next move the window
  day: { pxPerDay: 40, days: 42, step: 14 },
  week: { pxPerDay: 14, days: 16 * 7, step: 28 },
  month: { pxPerDay: 4, days: 366, step: 91 },
};

/** The first day shown for a zoom level, a little before `focus` so today is not at the edge. */
export function timelineStart(focus: DayKey, zoom: TimelineZoom): DayKey {
  switch (zoom) {
    case "day":
      return startOfWeek(addDays(focus, -7));
    case "week":
      return startOfWeek(addDays(focus, -21), 1);
    case "month":
      return startOfMonth(addMonths(focus, -2));
  }
}

export interface TimelineTick {
  key: DayKey;
  /** days from the window start */
  offset: number;
  /** a coarser boundary (month start, or week start at day zoom) — drawn stronger */
  major: boolean;
}

/** Header ticks for a window: every day, every Monday, or every 1st of the month. */
export function timelineTicks(start: DayKey, days: number, zoom: TimelineZoom): TimelineTick[] {
  const ticks: TimelineTick[] = [];
  for (let i = 0; i < days; i++) {
    const key = addDays(start, i);
    const isMonthStart = key.endsWith("-01");
    if (zoom === "day") ticks.push({ key, offset: i, major: weekday(key) === 1 || isMonthStart });
    else if (zoom === "week" && weekday(key) === 1) ticks.push({ key, offset: i, major: isMonthStart || Number(key.slice(8)) <= 7 });
    else if (zoom === "month" && isMonthStart) ticks.push({ key, offset: i, major: key.slice(5, 7) === "01" });
  }
  return ticks;
}

/** A bar's pixel box for a span inside a window; null when it is entirely outside. */
export function barGeometry(
  span: { start: DayKey; end: DayKey },
  windowStart: DayKey,
  windowDays: number,
  pxPerDay: number,
): { left: number; width: number; clippedStart: boolean; clippedEnd: boolean } | null {
  const s = diffDays(windowStart, span.start);
  const e = diffDays(windowStart, span.end);
  if (e < 0 || s >= windowDays) return null;
  const cs = Math.max(s, 0);
  const ce = Math.min(e, windowDays - 1);
  return { left: cs * pxPerDay, width: (ce - cs + 1) * pxPerDay, clippedStart: s < 0, clippedEnd: e > windowDays - 1 };
}

export type RescheduleMode = "move" | "start" | "end";

/**
 * New cell values after dragging a timeline bar by `days`. `endCell` is the
 * separate end-date property when the view has one (`useEndProperty`),
 * otherwise the bar's end is the date cell's own `end`. Resizes never let the
 * end cross the start; a range that collapses to one day drops its `end`.
 */
export function reschedule(
  dateCell: DbDateCell,
  endCell: DbDateCell | null | undefined,
  useEndProperty: boolean,
  mode: RescheduleMode,
  days: number,
): { date: DbDateCell; end?: DbDateCell } {
  const span = cellSpan(dateCell, useEndProperty ? endCell : undefined)!;
  const collapse = (start: string, end: string | null | undefined): DbDateCell => {
    if (!end || valueToDayKey(end) === valueToDayKey(start)) return { start };
    return { start, end };
  };

  if (mode === "move") {
    const date = shiftDateCell(dateCell, days);
    if (useEndProperty && endCell) return { date, end: shiftDateCell(endCell, days) };
    return { date };
  }

  if (mode === "end") {
    const clamped = Math.max(days, -diffDays(span.start, span.end));
    if (useEndProperty) {
      const base = endCell?.start ?? dateCell.start;
      return { date: dateCell, end: { start: shiftDateValue(base, clamped) } };
    }
    const base = dateCell.end ?? dateCell.start;
    return { date: collapse(dateCell.start, shiftDateValue(base, clamped)) };
  }

  // mode === "start"
  const clamped = Math.min(days, diffDays(span.start, span.end));
  const start = shiftDateValue(dateCell.start, clamped);
  if (useEndProperty) return { date: collapse(start, dateCell.end) };
  return { date: collapse(start, dateCell.end ?? dateCell.start) };
}
