"use client";

// docs/CI.md — the small pieces every CI health tab shares: formatting, the
// health chip, the trend strip and the window picker.

import { CalendarRange } from "lucide-react";
import { StatusPill, type Status } from "@/components/ops";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { CiJobHealth, CiTrendMark } from "@/lib/api/endpoints/ci";
import { cn } from "@/lib/utils";

export function fmtMs(ms: number | null | undefined): string {
  if (ms == null) return "—";
  if (ms === 0) return "0s";
  // under a second reads in ms: "0s" beside "+11%" says the number moved while showing it did not
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export const fmtPct = (v: number | null | undefined, digits = 0): string =>
  v == null ? "—" : `${(v * 100).toFixed(digits)}%`;

export function fmtCost(v: number | null | undefined, currency: string): string {
  if (v == null) return "—";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(v);
  } catch {
    return `${v.toFixed(2)} ${currency}`;
  }
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/** current against previous: "+12%" with the tone of what the change MEANS for this metric */
export function Delta({
  current,
  previous,
  higherIsBetter,
  className,
}: {
  current: number | null | undefined;
  previous: number | null | undefined;
  higherIsBetter: boolean;
  className?: string;
}) {
  if (current == null || previous == null || previous === 0) return null;
  const change = current / previous - 1;
  if (Math.abs(change) < 0.005) return <span className={cn("text-xs text-muted-foreground", className)}>no change</span>;
  const good = change > 0 === higherIsBetter;
  return (
    <span className={cn("text-xs tabular-nums", good ? "text-ok" : "text-error", className)}>
      {change > 0 ? "+" : ""}
      {(change * 100).toFixed(0)}%
    </span>
  );
}

export const HEALTH_META: Record<CiJobHealth, { label: string; tone: Status; hint: string }> = {
  healthy: { label: "healthy", tone: "ok", hint: "Passing reliably at its usual speed" },
  possible_flake: { label: "possible flake", tone: "warn", hint: "One piece of flaky evidence — not enough to be sure" },
  flaky: { label: "flaky", tone: "warn", hint: "Passed and failed on the same commit more than once" },
  degraded: { label: "degraded", tone: "warn", hint: "Failing often, or slower than the previous period" },
  broken: { label: "broken", tone: "error", hint: "Failing without passing on a re-run" },
  insufficient: { label: "too few runs", tone: "neutral", hint: "Fewer than 3 executions in this window" },
};

export function HealthChip({ health, className }: { health: CiJobHealth; className?: string }) {
  const m = HEALTH_META[health];
  return (
    <StatusPill status={m.tone} title={m.hint} className={cn("w-[96px] justify-center", className)}>
      {m.label}
    </StatusPill>
  );
}

const TREND_TONE: Record<CiTrendMark, string> = {
  success: "bg-ok",
  error: "bg-error",
  flaky: "bg-warn",
  canceled: "bg-fg-subtle",
};

/** the last 12 conclusions as a strip of dots, oldest left — the "health trend" column */
export function TrendDots({ trend }: { trend: CiTrendMark[] }) {
  const pad = Math.max(0, 12 - trend.length);
  return (
    <span className="inline-flex items-center gap-[3px]" aria-label={`last ${trend.length}: ${trend.join(", ")}`}>
      {Array.from({ length: pad }).map((_, i) => (
        <span key={`p${i}`} className="size-2 rounded-full bg-muted" />
      ))}
      {trend.map((t, i) => (
        <span key={i} title={t} className={cn("size-2 rounded-full", TREND_TONE[t])} />
      ))}
    </span>
  );
}

export type CiRange = "24h" | "7d" | "14d" | "30d" | "90d";

export const RANGES: { value: CiRange; label: string; ms: number }[] = [
  { value: "24h", label: "Past 24 hours", ms: 86_400_000 },
  { value: "7d", label: "Past 1 week", ms: 7 * 86_400_000 },
  { value: "14d", label: "Past 2 weeks", ms: 14 * 86_400_000 },
  { value: "30d", label: "Past 30 days", ms: 30 * 86_400_000 },
  { value: "90d", label: "Past 90 days", ms: 90 * 86_400_000 },
];

/** a window rounded to the minute, so the query key does not change on every render */
export function windowFor(range: CiRange): { from: string; to: string } {
  const to = Math.ceil(Date.now() / 60_000) * 60_000;
  const len = RANGES.find((r) => r.value === range)!.ms;
  return { from: new Date(to - len).toISOString(), to: new Date(to).toISOString() };
}

export function RangePicker({ value, onChange }: { value: CiRange; onChange: (v: CiRange) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange((v as CiRange) ?? "7d")}>
      <SelectTrigger size="sm" className="h-8 w-[160px] gap-2">
        <CalendarRange className="size-3.5 text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {RANGES.map((r) => (
          <SelectItem key={r.value} value={r.value}>
            {r.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
