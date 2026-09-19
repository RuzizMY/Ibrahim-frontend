"use client";

// Presentation pieces shared by the platform panels.
//
// Lifted verbatim out of the overview page (`app/page.tsx`), which is where
// these rollups were first drawn. They moved rather than being copied: the
// overview and a dashboard panel showing "service health" must be the same
// reading of the same numbers, and two implementations would be two answers.

import type { LucideIcon } from "lucide-react";
import { StatusDot, type Status } from "@/components/ops";
import { chartTooltip } from "@/lib/chart-theme";
import type { PlatformRange, PlatformScope } from "@/lib/viz-types";

export type Tone = "default" | "good" | "warn" | "bad";

/**
 * Status colours are reserved for series that ARE a status (healthy · failed ·
 * in progress) — never reused as a "series 4". Categorical series (CPU vs
 * memory vs disk) take `SERIES`, the `--chart-*` slots.
 */
export const C = {
  ok: "var(--ok)",
  fail: "var(--error)",
  warn: "var(--warn)",
  info: "var(--info)",
  muted: "color-mix(in oklab, var(--fg-subtle) 40%, transparent)",
} as const;

/** Categorical slots, in order — position, not meaning. */
export const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"] as const;

/** A rollup tone as one of the five status tones. */
export const TONE_STATUS: Record<Tone, Status> = {
  default: "neutral",
  good: "ok",
  warn: "warn",
  bad: "error",
};

/** The shared chart tooltip (lib/chart-theme.ts), kept under its old name. */
export const TOOLTIP = chartTooltip;

const DAY_MS = 86_400_000;

export type Row = { label: string } & Record<string, string | number>;

export function dayBuckets(days: number): { label: string; start: number; end: number }[] {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const out: { label: string; start: number; end: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const start = midnight.getTime() - i * DAY_MS;
    out.push({
      label: new Date(start).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      start,
      end: start + DAY_MS,
    });
  }
  return out;
}

/** Counts `items` into one row per day, keyed by whatever `classify` returns. */
export function bucketByDay<T>(
  items: T[],
  days: number,
  at: (x: T) => string | null | undefined,
  classify: (x: T) => string | null,
  keys: string[],
): Row[] {
  const rows: Row[] = dayBuckets(days).map((b) => {
    const row: Row = { label: b.label };
    for (const k of keys) row[k] = 0;
    row._start = b.start;
    row._end = b.end;
    return row;
  });
  for (const item of items) {
    const iso = at(item);
    if (!iso) continue;
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) continue;
    const row = rows.find((r) => t >= (r._start as number) && t < (r._end as number));
    if (!row) continue;
    const key = classify(item);
    if (!key || !keys.includes(key)) continue;
    row[key] = (row[key] as number) + 1;
  }
  return rows;
}

export function sumRow(r: Row, keys: string[]): number {
  return keys.reduce((n, k) => n + ((r[k] as number) || 0), 0);
}

export function relTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function duration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = s / 60;
  if (m < 60) return `${m.toFixed(1)}m`;
  return `${(m / 60).toFixed(1)}h`;
}

export function pct(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return `${n.toFixed(digits)}%`;
}

export function msLabel(n: number | null): string {
  if (n === null) return "—";
  return n >= 1000 ? `${(n / 1000).toFixed(2)}s` : `${Math.round(n)}ms`;
}

/** Reads a number out of an opaque summary payload. */
export function pickNum(obj: Record<string, unknown> | undefined, keys: string[]): number | null {
  if (!obj) return null;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

/** Worst first — an operator opens this to look at what is broken. */
export function statusRank(status: string | undefined): number {
  const v = (status ?? "").toLowerCase();
  if (["crit", "down", "error", "unhealthy", "fail"].some((k) => v.includes(k))) return 0;
  if (["degrad", "warn"].some((k) => v.includes(k))) return 1;
  if (v.includes("healthy") || v === "ok" || v === "up") return 3;
  return 2;
}

export function statusTone(status: string | undefined): Tone {
  const rank = statusRank(status);
  return rank === 0 ? "bad" : rank === 1 ? "warn" : rank === 3 ? "good" : "default";
}

export function MiniStat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: Tone;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-elev-2 p-3">
      <div className="flex items-center gap-2 text-[11px] text-fg-subtle">
        {tone !== "default" && <StatusDot status={TONE_STATUS[tone]} />}
        <span className="truncate">{label}</span>
      </div>
      <p className="mt-1.5 truncate text-xl font-semibold tracking-tight tabular-nums text-foreground">{value}</p>
    </div>
  );
}

export function PanelRows({
  rows,
  empty,
}: {
  rows: { id: string; label: string; meta: string; tone?: Tone }[];
  empty: string;
}) {
  if (rows.length === 0) {
    return <div className="py-10 text-center text-[13px] text-fg-subtle">{empty}</div>;
  }
  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => (
        <li key={row.id} className="flex h-[44px] items-center gap-3">
          <StatusDot status={TONE_STATUS[row.tone ?? "default"]} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-foreground">{row.label}</p>
            <p className="mt-0.5 truncate tabular-nums text-[11px] text-fg-subtle">{row.meta}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * A panel that could not read what it draws. It never guesses a zero: "no
 * services" and "the services list failed" are different answers and a rollup
 * that renders 0 for both is a panel that lies quietly.
 */
export function PanelUnavailable({ height, label }: { height: number; label: string }) {
  return (
    <div
      className="flex items-center justify-center rounded-md border border-dashed border-border bg-elev-2/50 px-4 text-center"
      style={{ height }}
    >
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

export function PanelLoading({ height }: { height: number }) {
  return <div className="animate-pulse rounded-md bg-elev-2" style={{ height }} />;
}

/** The shape every platform rollup is rendered through. */
export interface PlatformPanelProps {
  /** how much vertical room the frame gave this panel */
  height: number;
  /** the panel's own `config.platform` block */
  options: { range?: PlatformRange } & PlatformScope;
}

/** Which product area a rollup reads — the grouping every picker shows. */
export type PlatformSource = "Services" | "Apps" | "Workflows" | "Cases" | "Fleet" | "Kubernetes";

/**
 * The subject a rollup can be pinned to, if any. The picker reads this to know
 * which entity list to offer, so a rollup that reads the whole fleet is never
 * shown a chooser that would do nothing.
 */
export type PlatformScopeKind = "service" | "app" | "node" | "cluster";

export interface PlatformPanelDef {
  label: string;
  source: PlatformSource;
  hint: string;
  icon: LucideIcon;
  Component: React.ComponentType<PlatformPanelProps>;
  /** the footprint this rollup wants on a 12-column grid */
  layout: { w: number; h: number };
  /** absent ⇒ the rollup reads the whole fleet and has nothing to pin */
  scope?: PlatformScopeKind;
  /** true ⇒ the rollup reads a time window, so the picker offers one */
  ranged?: boolean;
}

/** A time series point, however the endpoint spelled its timestamp. */
export interface SeriesPoint {
  t: string;
  value: number | null;
}

/** Buckets a metric endpoint padded to the end of the window still read as gaps. */
export function clockLabel(iso: string | number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/**
 * The last bucket that actually reported, not the last bucket in the window —
 * a date_histogram pads the tail, and reading that as "current" would report a
 * quiet host as a dead one.
 */
export function lastReported(points: SeriesPoint[]): number | null {
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const v = points[i]?.value;
    if (typeof v === "number" && v !== 0) return v;
  }
  const tail = points.at(-1)?.value;
  return typeof tail === "number" ? tail : null;
}
