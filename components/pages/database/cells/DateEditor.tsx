"use client";

import { useState } from "react";
import type { DbDateCell } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { todayKey } from "@/lib/page-database/dates";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** ISO value → what a native input shows (local time for datetime-local). */
function toInput(value: string | null | undefined, includeTime: boolean): string {
  if (!value) return "";
  if (!includeTime) return value.slice(0, 10);
  if (DATE_ONLY.test(value)) return `${value}T09:00`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Native input value → what the API stores: `YYYY-MM-DD`, or a UTC ISO datetime. */
function fromInput(raw: string, includeTime: boolean): string | null {
  if (!raw) return null;
  if (!includeTime) return raw;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Date cell editor on native date inputs — keyboard-accessible and
 * locale-aware for free. `includeTime` comes from the property config.
 */
export function DateEditor({
  value,
  includeTime,
  onChange,
  onDone,
}: {
  value: DbDateCell | null;
  includeTime: boolean;
  onChange: (value: DbDateCell | null) => void;
  onDone?: () => void;
}) {
  const [hasEnd, setHasEnd] = useState(Boolean(value?.end));
  const type = includeTime ? "datetime-local" : "date";
  const inputClass =
    "h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring dark:bg-input/30 dark:[color-scheme:dark]";

  const setStart = (raw: string) => {
    const start = fromInput(raw, includeTime);
    if (!start) return;
    onChange({ start, ...(hasEnd && value?.end ? { end: value.end < start ? start : value.end } : {}) });
  };
  const setEnd = (raw: string) => {
    const end = fromInput(raw, includeTime);
    const start = value?.start ?? fromInput(toInput(todayKey(), includeTime), includeTime)!;
    onChange(end ? { start, end: end < start ? start : end } : { start });
  };

  return (
    <div className="flex flex-col gap-2 p-1">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {hasEnd ? "Start" : "Date"}
        <input
          type={type}
          autoFocus
          className={inputClass}
          value={toInput(value?.start, includeTime)}
          onChange={(e) => setStart(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onDone?.()}
        />
      </label>
      {hasEnd && (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          End
          <input
            type={type}
            className={inputClass}
            min={toInput(value?.start, includeTime) || undefined}
            value={toInput(value?.end, includeTime)}
            onChange={(e) => setEnd(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onDone?.()}
          />
        </label>
      )}
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={hasEnd}
          onChange={(e) => {
            setHasEnd(e.target.checked);
            if (!e.target.checked && value?.end) onChange({ start: value.start });
          }}
        />
        End date
      </label>
      <div className="flex justify-between">
        <Button variant="ghost" size="xs" onClick={() => onChange(null)} disabled={!value}>
          Clear
        </Button>
        {onDone && (
          <Button variant="secondary" size="xs" onClick={onDone}>
            Done
          </Button>
        )}
      </div>
    </div>
  );
}
