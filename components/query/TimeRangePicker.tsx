"use client";

// One time-range control: quick presets on the left, a single calendar on the right where
// two clicks pick a range, and a start / end time under it. Replaces the "preset dropdown
// plus two separate datetime fields" shape — a range is one thing, so it is one field.
//
// A preset applies on click. A custom range is a draft until Apply, so half-picking a
// range never fires a search.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  format,
  isAfter,
  isBefore,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  isCustomRange,
  rangeLabel,
  type TimeRangePreset,
  type TimeRangeValue,
} from "@/lib/time-range";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

interface Props {
  value: TimeRangeValue;
  onChange: (v: TimeRangeValue) => void;
  presets: TimeRangePreset[];
  /** the widest custom range the store answers; omitted = unbounded */
  maxDays?: number;
  /** the trigger's alignment against its popover */
  align?: "start" | "end";
  className?: string;
}

/** "HH:MM[:SS]" on a local day → Date */
function at(day: Date, time: string): Date {
  const [h = "0", m = "0", s = "0"] = time.split(":");
  const d = new Date(day);
  d.setHours(Number(h) || 0, Number(m) || 0, Number(s) || 0, 0);
  return d;
}

const timeOf = (d: Date) => format(d, "HH:mm:ss");

export function TimeRangePicker({ value, onChange, presets, maxDays, align = "end", className }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const custom = isCustomRange(value);

  // draft state for the custom range
  const [start, setStart] = useState<Date | null>(null);
  const [end, setEnd] = useState<Date | null>(null);
  const [startTime, setStartTime] = useState("00:00:00");
  const [endTime, setEndTime] = useState("23:59:59");
  const [hover, setHover] = useState<Date | null>(null);
  const [month, setMonth] = useState(() => startOfMonth(new Date()));

  // reopening starts from what is applied, not a draft abandoned last time
  const seedDraft = () => {
    if (custom) {
      const a = new Date(value.from!);
      const b = value.to ? new Date(value.to) : new Date();
      setStart(startOfDay(a));
      setEnd(startOfDay(b));
      setStartTime(timeOf(a));
      setEndTime(timeOf(b));
      setMonth(startOfMonth(b));
    } else {
      setStart(null);
      setEnd(null);
      setStartTime("00:00:00");
      setEndTime("23:59:59");
      setMonth(startOfMonth(new Date()));
    }
    setHover(null);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const today = startOfDay(new Date());
  const days = useMemo(() => {
    const first = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
    const last = endOfMonth(month);
    const out: Date[] = [];
    for (let d = first; out.length < 42 && (out.length % 7 !== 0 || !isAfter(d, last)); d = addDays(d, 1)) out.push(d);
    return out;
  }, [month]);

  const pick = (day: Date) => {
    if (!start || end) {
      setStart(day);
      setEnd(null);
    } else if (isBefore(day, start)) {
      setStart(day);
    } else {
      setEnd(day);
    }
  };

  // the range as it would apply — a single picked day is that whole day
  const fromDate = start ? at(start, startTime) : null;
  const toDate = start ? at(end ?? start, endTime) : null;
  const backwards = Boolean(fromDate && toDate && fromDate >= toDate);
  const tooWide = Boolean(
    maxDays && fromDate && toDate && toDate.getTime() - fromDate.getTime() > maxDays * 864e5,
  );
  const canApply = Boolean(fromDate && toDate) && !backwards && !tooWide;

  const apply = () => {
    if (!canApply) return;
    // a range ending in the future means "until now" — keep it open-ended rather than
    // pinning a bound that would quietly hide every line written after Apply
    const to = toDate!.getTime() >= Date.now() ? null : toDate!.toISOString();
    onChange({ from: fromDate!.toISOString(), to });
    setOpen(false);
  };

  const previewEnd = end ?? (start && hover && !isBefore(hover, start) ? hover : null);
  const inRange = (d: Date) => Boolean(start && previewEnd && isAfter(d, start) && isBefore(d, previewEnd));

  const label = rangeLabel(value, presets);

  return (
    <div className={cn("relative", className)} ref={rootRef}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          if (!open) seedDraft();
          setOpen(!open);
        }}
        className="inline-flex h-8 max-w-full items-center gap-2 rounded-md border border-border bg-elev-2 px-3 text-xs font-medium text-foreground transition-colors outline-none select-none hover:bg-elev-3 focus-visible:ring-1 focus-visible:ring-ring"
      >
        <CalendarClock className="size-3.5 shrink-0 text-fg-subtle" />
        <span className="truncate tabular-nums">{label}</span>
        <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Time range"
          className={cn(
            "absolute top-full z-50 mt-1 flex w-[min(calc(100vw-2rem),34rem)] flex-col overflow-hidden rounded-md border border-border bg-popover shadow-xs sm:flex-row",
            align === "end" ? "right-0" : "left-0",
          )}
        >
          {/* presets */}
          <div className="flex shrink-0 flex-row flex-wrap gap-1 border-b border-border p-2 sm:w-40 sm:flex-col sm:flex-nowrap sm:border-r sm:border-b-0">
            <span className="hidden px-2 pt-1 pb-1.5 text-xs text-muted-foreground sm:block">Quick ranges</span>
            {presets.map((p) => {
              // picking a custom range takes the selection off the preset, even before Apply
              const active = !custom && !start && p.from === value.from;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    onChange({ from: p.from, to: null });
                    setOpen(false);
                  }}
                  className={cn(
                    "flex h-7 items-center justify-between gap-2 rounded px-2 text-left text-xs transition-colors",
                    active ? "bg-elev-3 font-medium text-foreground" : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  {p.label}
                  {active && <Check className="hidden size-3.5 sm:block" />}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                // the calendar IS the custom range — send the reader there (it sits below on
                // a phone) and start them on today, the day a custom range most often ends
                calendarRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                calendarRef.current?.querySelector<HTMLButtonElement>("button[data-today]")?.focus();
              }}
              className={cn(
                "flex h-7 items-center justify-between gap-2 rounded px-2 text-left text-xs transition-colors",
                custom || start
                  ? "bg-elev-3 font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
              )}
            >
              Custom range
              {custom ? <Check className="hidden size-3.5 sm:block" /> : <ChevronRight className="hidden size-3.5 sm:block" />}
            </button>
          </div>

          {/* calendar */}
          <div ref={calendarRef} className="min-w-0 flex-1 space-y-3 p-3">
            <div className="flex items-center justify-between">
              <Button variant="ghost" size="icon-sm" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))}>
                <ChevronLeft className="size-3.5" />
              </Button>
              <span className="text-xs font-medium text-foreground">{format(month, "MMMM yyyy")}</span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Next month"
                disabled={!isBefore(month, startOfMonth(today))}
                onClick={() => setMonth((m) => addMonths(m, 1))}
              >
                <ChevronRight className="size-3.5" />
              </Button>
            </div>

            <div className="grid grid-cols-7 gap-y-0.5 text-center" onMouseLeave={() => setHover(null)}>
              {WEEKDAYS.map((w) => (
                <span key={w} className="pb-1 text-[11px] text-fg-subtle">
                  {w}
                </span>
              ))}
              {days.map((d) => {
                const future = isAfter(d, today);
                // with a start picked and no end yet, an end past the store's ceiling could
                // never apply — grey it out instead of letting the reader find out at Apply.
                // maxDays - 1 because a picked end day runs to 23:59:59.
                const pastLimit = Boolean(
                  maxDays && start && !end && differenceInCalendarDays(d, start) > maxDays - 1,
                );
                const isStart = start && isSameDay(d, start);
                const isEnd = previewEnd && isSameDay(d, previewEnd);
                const edge = isStart || isEnd;
                const between = inRange(d);
                return (
                  <button
                    key={d.toISOString()}
                    type="button"
                    disabled={future || pastLimit}
                    title={pastLimit ? `At most ${maxDays} days` : undefined}
                    data-today={isSameDay(d, today) || undefined}
                    onClick={() => pick(d)}
                    onMouseEnter={() => setHover(d)}
                    className={cn(
                      "h-8 text-xs tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-30",
                      !isSameMonth(d, month) && "text-fg-subtle",
                      between && "bg-brand/10 text-foreground",
                      edge ? "rounded-md bg-brand font-medium text-white" : between ? "hover:bg-brand/20" : "rounded-md hover:bg-muted/60",
                      isSameDay(d, today) && !edge && "font-semibold text-foreground underline underline-offset-4",
                    )}
                  >
                    {format(d, "d")}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["Start", start, startTime, setStartTime],
                  ["End", end ?? start, endTime, setEndTime],
                ] as const
              ).map(([name, day, time, setTime]) => (
                <label key={name} className="block space-y-1">
                  <span className="text-xs text-muted-foreground">
                    {name}
                    {day && <span className="ml-1 tabular-nums text-foreground">{format(day, "d MMM yyyy")}</span>}
                  </span>
                  <Input
                    type="time"
                    step={1}
                    disabled={!day}
                    className="h-8 text-xs tabular-nums [color-scheme:light] dark:[color-scheme:dark]"
                    value={time}
                    onChange={(e) => setTime(e.target.value || "00:00:00")}
                    onKeyDown={(e) => e.key === "Enter" && apply()}
                  />
                </label>
              ))}
            </div>

            <p className={cn("text-[11px]", backwards || tooWide ? "text-error" : "text-fg-subtle")}>
              {backwards
                ? "Start is after end."
                : tooWide
                  ? `At most ${maxDays} days.`
                  : !start
                    ? `Pick a start day, then an end day. Your local time.${maxDays ? ` At most ${maxDays} days.` : ""}`
                    : !end
                      ? `Pick an end day${maxDays ? ` (up to ${maxDays} days)` : ""} — or apply for this one day.`
                      : `Your local time.${maxDays ? ` At most ${maxDays} days.` : ""}`}
            </p>

            <div className="flex items-center justify-end gap-1.5 border-t border-border pt-2">
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" className="h-7 gap-1.5 text-xs" disabled={!canApply} onClick={apply}>
                <Check className="size-3.5" />
                Apply
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
