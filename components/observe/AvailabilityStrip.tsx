"use client";

import { useMemo } from "react";
import { Bar as RBar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { chartAxis, chartBar, chartColors, chartGrid, chartLegend, chartSeam, chartTooltip } from "@/lib/chart-theme";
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

const MAX_BARS = 30;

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

interface Bar {
  time: string;
  upPct: number;
  downPct: number;
  up: number;
  total: number;
}

/**
 * The uptime figure, unrolled: the buckets the server counted it from, grouped
 * into at most MAX_BARS bars so a 7-day window stays readable. A bar is the
 * share of its buckets that received a sample — the same calculation as the
 * Uptime tile, so the two cannot disagree. Time before the service existed is
 * not in the list — it was never measured, so it is not drawn at all.
 */
export function AvailabilityStrip({ buckets, range }: { buckets: UptimeBucket[] | undefined; range: ObserveRange }) {
  const bars = useMemo<Bar[]>(() => {
    if (!buckets?.length) return [];
    const per = Math.max(1, Math.ceil(buckets.length / MAX_BARS));
    const out: Bar[] = [];
    for (let i = 0; i < buckets.length; i += per) {
      const group = buckets.slice(i, i + per);
      const up = group.filter((b) => b.up).length;
      const upPct = (up / group.length) * 100;
      out.push({
        time: group[0].time,
        up,
        total: group.length,
        upPct,
        downPct: 100 - upPct,
      });
    }
    return out;
  }, [buckets]);

  if (!buckets) return null;
  const up = buckets.filter((b) => b.up).length;
  return (
    <div className="rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">Availability</span>
        <span className="tabular-nums text-[11px] text-fg-subtle">what the uptime figure counts · {range}</span>
      </div>
      {bars.length === 0 ? (
        <p className="mt-3 text-[11px] text-fg-subtle">no whole interval measured in this window yet</p>
      ) : (
        <div className="mt-3 h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bars} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} maxBarSize={18}>
              <CartesianGrid {...chartGrid} />
              <XAxis {...chartAxis} dataKey="time" tickFormatter={(t: string) => tickLabel(t, range)} minTickGap={32} />
              <YAxis {...chartAxis} domain={[0, 100]} ticks={[0, 50, 100]} unit="%" width={40} />
              <Tooltip
                {...chartTooltip}
                cursor={chartTooltip.cursor}
                labelFormatter={(t) => timeLabel(String(t))}
                formatter={(v, name) => [`${Number(v).toFixed(1)}%`, name]}
              />
              <Legend {...chartLegend} />
              <RBar
                dataKey="upPct"
                name={`up (${up})`}
                stackId="a"
                fill={chartColors.ok}
                {...chartSeam}
                isAnimationActive={false}
              />
              <RBar
                dataKey="downPct"
                name={`no sample (${buckets.length - up})`}
                stackId="a"
                fill={chartColors.error}
                {...chartSeam}
                {...chartBar}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
