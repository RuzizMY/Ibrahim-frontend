"use client";

import { useId, useMemo } from "react";
import { Area, CartesianGrid, ComposedChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { chartAxis, chartColors, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";
import type { ObserveRange } from "@/lib/api/endpoints/observe";

export interface UptimeBucket {
  time: string;
  up: boolean;
}

/** `uptimeBuckets` off the summary response; undefined from an API that predates it. */
export function readUptimeBuckets(summary: Record<string, unknown> | undefined): UptimeBucket[] | undefined {
  const raw = summary?.uptimeBuckets;
  if (!Array.isArray(raw)) return undefined;
  return raw.filter(
    (b): b is UptimeBucket =>
      !!b && typeof (b as UptimeBucket).time === "string" && typeof (b as UptimeBucket).up === "boolean",
  );
}

const MAX_POINTS = 30;

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const tickLabel = (iso: string, range: ObserveRange) =>
  range !== "7d"
    ? new Date(iso).toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      })
    : new Date(iso).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      });

interface Point {
  time: string;
  /** Share of this point's buckets that received a sample. */
  upPct: number;
  /** Share of every bucket so far — the line the Uptime tile ends on. */
  runningPct: number;
  up: number;
  total: number;
}

const SERIES = {
  interval: { label: "Per interval", color: chartColors.primary },
  running: { label: "Running uptime", color: chartColors.deploy },
  target: { label: "SLO target", color: chartColors.subtle },
} as const;

const pct = (n: number) => `${n.toFixed(n >= 99.95 || n === 0 ? 0 : n >= 99 ? 2 : 1)}%`;

/** Cross-hatch fill under a line: a faint tint plus diagonal hairlines in the series colour. */
function Hatch({ id, color }: { id: string; color: string }) {
  return (
    <pattern id={id} width="8" height="8" patternUnits="userSpaceOnUse">
      <rect width="8" height="8" fill={color} fillOpacity={0.06} />
      <path d="M0 8 L8 0 M-2 2 L2 -2 M6 10 L10 6" stroke={color} strokeOpacity={0.28} strokeWidth={0.75} />
      <path d="M0 0 L8 8 M-2 6 L2 10 M6 -2 L10 2" stroke={color} strokeOpacity={0.28} strokeWidth={0.75} />
    </pattern>
  );
}

/**
 * The uptime figure, unrolled: the buckets the server counted it from, grouped
 * into at most MAX_POINTS points so a 7-day window stays readable. A point is the
 * share of its buckets that received a sample — the same calculation as the
 * Uptime tile, so the two cannot disagree; the running line is that figure as it
 * accumulated and ends on the tile's number. Time before the service existed is
 * not in the list — it was never measured, so it is not drawn at all.
 */
export function AvailabilityStrip({
  buckets,
  range,
  target,
}: {
  buckets: UptimeBucket[] | undefined;
  range: ObserveRange;
  /** SLO uptime percentage, drawn as a dashed reference line. */
  target?: number;
}) {
  const uid = useId().replace(/:/g, "");
  const points = useMemo<Point[]>(() => {
    if (!buckets?.length) return [];
    const per = Math.max(1, Math.ceil(buckets.length / MAX_POINTS));
    const out: Point[] = [];
    let seenUp = 0;
    let seen = 0;
    for (let i = 0; i < buckets.length; i += per) {
      const group = buckets.slice(i, i + per);
      const up = group.filter((b) => b.up).length;
      seenUp += up;
      seen += group.length;
      out.push({
        time: group[0].time,
        up,
        total: group.length,
        upPct: (up / group.length) * 100,
        runningPct: (seenUp / seen) * 100,
      });
    }
    return out;
  }, [buckets]);

  if (!buckets) return null;
  const up = buckets.filter((b) => b.up).length;
  const missed = buckets.length - up;
  const uptime = buckets.length ? (up / buckets.length) * 100 : 0;
  const delta = target != null ? uptime - target : undefined;

  // Availability lives near the top of the scale; a fixed 0–100 axis would draw
  // 99.9% and 95% as the same flat line. Floor the axis just under the lowest value.
  const lowest = Math.min(...points.map((p) => p.upPct), target ?? 100);
  const floor = Math.max(0, Math.floor((lowest - Math.max(1, (100 - lowest) * 0.25)) / 5) * 5);

  const legend = [SERIES.interval, SERIES.running, ...(target != null ? [SERIES.target] : [])];

  return (
    <div className="rounded-xl border border-border bg-muted/50 p-1">
      <div className="flex flex-wrap items-start justify-between gap-3 px-3.5 pb-3 pt-2.5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">Availability</h3>
          <p className="text-xs text-muted-foreground">What the uptime figure counts · {range}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs text-muted-foreground">
          {legend.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      </div>

      <div className="surface-highlight rounded-lg border border-border bg-card p-4 shadow-xs">
        <div className="grid grid-cols-3 gap-4">
          <div>
            <p className="text-xs text-muted-foreground">Uptime</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
              {buckets.length ? pct(uptime) : "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">vs SLO</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
              {delta == null || !buckets.length ? "—" : `${delta >= 0 ? "+" : "−"}${Math.abs(delta).toFixed(2)}`}
              {delta != null && buckets.length > 0 && (
                <span className={`ml-1.5 text-xs font-medium ${delta >= 0 ? "text-ok" : "text-error"}`}>
                  {delta >= 0 ? "met" : "at risk"}
                </span>
              )}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Missed intervals</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
              {missed}
              <span className={`ml-1.5 text-xs font-medium ${missed > 0 ? "text-error" : "text-ok"}`}>
                of {buckets.length}
              </span>
            </p>
          </div>
        </div>

        {points.length === 0 ? (
          <p className="mt-4 text-xs text-muted-foreground">no whole interval measured in this window yet</p>
        ) : (
          <div className="mt-4 h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                <defs>
                  <Hatch id={`${uid}-interval`} color={SERIES.interval.color} />
                  <Hatch id={`${uid}-running`} color={SERIES.running.color} />
                </defs>
                <CartesianGrid {...chartGrid} strokeDasharray="3 3" />
                <XAxis {...chartAxis} dataKey="time" tickFormatter={(t: string) => tickLabel(t, range)} minTickGap={48} />
                <YAxis
                  {...chartAxis}
                  domain={[floor, 100]}
                  tickFormatter={(v: number) => `${v}%`}
                  tickCount={3}
                  width={44}
                />
                <Tooltip
                  {...chartTooltip}
                  cursor={{ stroke: "var(--border)" }}
                  labelFormatter={(t) => timeLabel(String(t))}
                  formatter={(v, name) => [pct(Number(v)), name]}
                />
                <Area
                  type="monotone"
                  dataKey="runningPct"
                  name={SERIES.running.label}
                  stroke={SERIES.running.color}
                  fill={`url(#${uid}-running)`}
                  baseValue={floor}
                  {...chartLine}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="upPct"
                  name={`${SERIES.interval.label} (${up} up · ${missed} missed)`}
                  stroke={SERIES.interval.color}
                  fill={`url(#${uid}-interval)`}
                  baseValue={floor}
                  {...chartLine}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                {target != null && (
                  <ReferenceLine y={target} stroke={SERIES.target.color} strokeDasharray="4 4" strokeWidth={1.5} />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
