// One time window, shared by every picker that offers presets plus a custom range.
//
// A preset is relative (`from: "now-1h"`, no `to`); a custom range is two ISO instants.
// `from: null` is "all time" and only exists where a store accepts an unbounded query.

export interface TimeRangeValue {
  from: string | null;
  /** ISO instant for a custom range; absent / null = "now" */
  to?: string | null;
}

export interface TimeRangePreset {
  label: string;
  from: string | null;
}

/** A custom range is an absolute instant, never a `now-…` anchor. */
export function isCustomRange(v: TimeRangeValue): boolean {
  return Boolean(v.from && !v.from.startsWith("now"));
}

const UNIT_MS: Record<string, number> = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 };

/** Length of the window in ms, or null for "all time". */
export function rangeDurationMs(v: TimeRangeValue, now = Date.now()): number | null {
  if (!v.from) return null;
  const rel = /^now-(\d+)([smhdw])$/.exec(v.from);
  const start = rel ? now - Number(rel[1]) * UNIT_MS[rel[2]] : Date.parse(v.from);
  const end = v.to ? Date.parse(v.to) : now;
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, end - start);
}

/**
 * A histogram bucket size that keeps a window to roughly 30–120 bars, for any length.
 * `bucket` is the human phrase ("5-minute") for chart descriptions.
 */
export function autoInterval(ms: number | null): { interval: string; bucket: string } {
  const steps: Array<[number, string, string]> = [
    [15 * 6e4, "30s", "30-second"],
    [2 * 36e5, "1m", "1-minute"],
    [6 * 36e5, "5m", "5-minute"],
    [12 * 36e5, "10m", "10-minute"],
    [2 * 864e5, "30m", "30-minute"],
    [4 * 864e5, "1h", "1-hour"],
    [10 * 864e5, "3h", "3-hour"],
    [31 * 864e5, "12h", "12-hour"],
  ];
  if (ms === null) return { interval: "1d", bucket: "1-day" };
  for (const [max, interval, bucket] of steps) if (ms <= max) return { interval, bucket };
  return { interval: "1d", bucket: "1-day" };
}

const fmtShort = (d: Date, withYear: boolean) =>
  d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** "3 Nov, 14:00 – 10 Nov, 09:30" for a custom range; the preset's label otherwise. */
export function rangeLabel(v: TimeRangeValue, presets: TimeRangePreset[]): string {
  if (!isCustomRange(v)) return presets.find((p) => p.from === v.from)?.label ?? "All time";
  const a = new Date(v.from!);
  const b = v.to ? new Date(v.to) : null;
  const thisYear = new Date().getFullYear();
  const withYear = a.getFullYear() !== thisYear || (b !== null && b.getFullYear() !== thisYear);
  return `${fmtShort(a, withYear)} – ${b ? fmtShort(b, withYear) : "now"}`;
}

/** The window immediately before this one, of the same length — for "vs prior" deltas. */
export function priorWindow(v: TimeRangeValue, now = Date.now()): { from: string; to: string } | null {
  const ms = rangeDurationMs(v, now);
  if (ms === null) return null;
  if (!isCustomRange(v)) {
    const rel = /^now-(\d+)([smhdw])$/.exec(v.from!);
    if (rel) return { from: `now-${Number(rel[1]) * 2}${rel[2]}`, to: v.from! };
  }
  const end = Date.parse(v.from!);
  return { from: new Date(end - ms).toISOString(), to: new Date(end).toISOString() };
}
