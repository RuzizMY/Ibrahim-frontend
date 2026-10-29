"use client";

import { useMemo, type ReactNode } from "react";
import { CircleCheck, CircleHelp, Gauge, Timer, TriangleAlert } from "lucide-react";
import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";

import { useServiceMetricsBatch } from "@/hooks/api/useObserve";
import type { MetricKey, MetricSeriesPoint, ObserveRange, Slo } from "@/lib/api/endpoints/observe";
import type { UptimeBucket } from "@/components/observe/AvailabilityStrip";
import { cn } from "@/lib/utils";

type Tone = "ok" | "warn" | "error" | "neutral";

const CHIP: Record<Tone, string> = {
  ok: "border-ok/15 bg-ok/10 text-ok",
  warn: "border-warn/15 bg-warn/10 text-warn",
  error: "border-error/15 bg-error/10 text-error",
  neutral: "border-border bg-elev-2 text-foreground",
};

/** The summary tiles read these three; anything else the service maps is the dashboard's business. */
const SPARK_KEYS: MetricKey[] = ["requests", "errors", "latency"];
/** Enough points to show a shape, few enough that a 7-day window is not a solid smear. */
const SPARK_POINTS = 40;

type Spark = Array<{ v: number | null }>;

function thin(values: Array<number | null>): Spark {
  if (values.length <= SPARK_POINTS) return values.map((v) => ({ v }));
  const per = Math.ceil(values.length / SPARK_POINTS);
  const out: Spark = [];
  for (let i = 0; i < values.length; i += per) {
    const nums = values.slice(i, i + per).filter((v): v is number => v != null);
    out.push({ v: nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null });
  }
  return out;
}

const valuesOf = (points: MetricSeriesPoint[] | undefined, pick: (p: MetricSeriesPoint) => number | null | undefined) =>
  (points ?? []).map((p) => {
    const v = pick(p);
    return v != null && Number.isFinite(v) ? v : null;
  });

/** Later half against earlier half of the window — null when either half has nothing to say. */
function trendPct(values: Array<number | null>): number | null {
  const nums = values.filter((v): v is number => v != null);
  if (nums.length < 4) return null;
  const mid = Math.floor(nums.length / 2);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const before = mean(nums.slice(0, mid));
  if (before <= 0) return null;
  return ((mean(nums.slice(mid)) - before) / before) * 100;
}

const signed = (n: number, digits: number, unit = "") => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(digits)}${unit}`;

function Sparkline({ data }: { data: Spark }) {
  if (data.filter((d) => d.v != null).length < 2) return null;
  return (
    <div className="h-9 w-28 shrink-0 lg:w-32" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
          <YAxis hide domain={["dataMin", "dataMax"]} />
          <Line
            type="monotone"
            dataKey="v"
            stroke="var(--muted-foreground)"
            strokeWidth={1.5}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function Cell({
  icon,
  label,
  value,
  unit,
  spark,
  chip,
  chipTone,
  note,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  unit?: string;
  spark: Spark;
  chip?: string | null;
  chipTone: Tone;
  note: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3 p-4 shadow-[1px_0_0_0_var(--color-border),0_1px_0_0_var(--color-border)]">
      <div className="flex items-center gap-2 text-sm font-medium text-foreground [&_svg]:size-4 [&_svg]:text-muted-foreground">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <p className="text-2xl font-semibold tabular-nums text-foreground">
          {value}
          {unit && <span className="ml-0.5 text-base font-medium text-muted-foreground">{unit}</span>}
        </p>
        <Sparkline data={spark} />
      </div>
      <div className="flex min-w-0 items-center gap-2 text-xs">
        {chip && (
          <span className={cn("shrink-0 rounded-md border px-1.5 py-0.5 font-medium tabular-nums", CHIP[chipTone])}>
            {chip}
          </span>
        )}
        <span className="truncate text-muted-foreground">{note}</span>
      </div>
    </div>
  );
}

/**
 * The four SLO numbers as one strip: each with the shape of the window behind
 * it and a chip saying how far it sits from its objective. The values are the
 * summary's (the same ones status is computed from); the sparklines come from
 * the reserved `requests` / `errors` / `latency` series and the uptime buckets,
 * so a service that maps none of them still shows its numbers, just flat.
 */
export function ServiceHealthStrip({
  serviceId,
  mapping,
  slo,
  range,
  uptime,
  requestRate,
  errorRate,
  p95,
  buckets,
  action,
}: {
  serviceId: string;
  mapping: Record<string, unknown>;
  slo: Slo;
  range: ObserveRange;
  uptime: number;
  /** already formatted (`12/s`, `—`) — the summary may send it as text */
  requestRate: string;
  errorRate: number;
  p95: number;
  buckets: UptimeBucket[] | undefined;
  action?: ReactNode;
}) {
  const keys = useMemo(() => SPARK_KEYS.filter((k) => k in mapping), [mapping]);
  const metrics = useServiceMetricsBatch(serviceId, keys, { range });
  const series = metrics.data?.series;

  const sparks = useMemo(() => {
    const requests = valuesOf(series?.requests, (p) => p.value);
    const errors = valuesOf(series?.errors, (p) => p.value);
    const errorPct = requests.map((r, i) => {
      const e = errors[i];
      return r != null && r > 0 && e != null ? Math.min(100, (e / r) * 100) : null;
    });
    // running uptime: a per-bucket up/down line is a square wave, this is the figure as it accumulated
    const uptimeLine: number[] = [];
    for (let i = 0, up = 0; i < (buckets?.length ?? 0); i++) {
      if (buckets![i].up) up += 1;
      uptimeLine.push((up / (i + 1)) * 100);
    }
    return {
      uptime: thin(uptimeLine),
      requests: thin(requests),
      requestTrend: trendPct(requests),
      errors: thin(errorPct),
      latency: thin(valuesOf(series?.latency, (p) => p.p95 ?? p.value)),
    };
  }, [series, buckets]);

  const uptimeDelta = uptime - slo.uptimePct;
  const uptimeTone: Tone = uptimeDelta >= 0 ? "ok" : uptime >= 99 ? "warn" : "error";
  const budgetLeft = slo.errorRatePct - errorRate;
  const errorTone: Tone = errorRate > slo.errorRatePct ? "error" : errorRate > 0 ? "warn" : "ok";
  const latencyHeadroom = slo.p95LatencyMs - p95;
  const latencyTone: Tone = latencyHeadroom >= 0 ? "ok" : "error";
  const trend = sparks.requestTrend;

  const breaches = [
    uptimeDelta < 0 && "uptime",
    errorRate > slo.errorRatePct && "error rate",
    latencyHeadroom < 0 && "p95 latency",
  ].filter(Boolean) as string[];
  const sentence =
    breaches.length === 0
      ? `Uptime ${uptime.toFixed(2)}% over the last ${range}, every objective met.`
      : `Uptime ${uptime.toFixed(2)}% over the last ${range}; ${breaches.join(" and ")} outside the objective.`;

  return (
    <div className="rounded-xl border border-border bg-muted/50 p-1">
      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <h3 className="px-4 pt-3.5 text-sm font-semibold text-foreground">Service health</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          <Cell
            icon={<CircleCheck />}
            label={`Uptime (${range})`}
            value={uptime.toFixed(2)}
            unit="%"
            spark={sparks.uptime}
            chip={signed(uptimeDelta, 2)}
            chipTone={uptimeTone}
            note={uptimeDelta >= 0 ? `SLO ${slo.uptimePct}% met` : `below the ${slo.uptimePct}% SLO`}
          />
          <Cell
            icon={<Gauge />}
            label="Request rate"
            value={requestRate}
            spark={sparks.requests}
            chip={trend == null ? null : signed(trend, 1, "%")}
            chipTone="neutral"
            note={trend == null ? "over the window" : "vs earlier in the window"}
          />
          <Cell
            icon={<TriangleAlert />}
            label="Error rate"
            value={errorRate.toFixed(2)}
            unit="%"
            spark={sparks.errors}
            chip={`${signed(budgetLeft, 2)}%`}
            chipTone={errorTone}
            note={budgetLeft >= 0 ? `under the ${slo.errorRatePct}% budget` : "budget burning"}
          />
          <Cell
            icon={<Timer />}
            label="P95 latency"
            value={Math.round(p95)}
            unit="ms"
            spark={sparks.latency}
            chip={`${signed(-latencyHeadroom, 0)}ms`}
            chipTone={latencyTone}
            note={latencyHeadroom >= 0 ? `within the ${slo.p95LatencyMs}ms SLO` : `over the ${slo.p95LatencyMs}ms SLO`}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
        <p className="flex min-w-0 items-center gap-2 text-muted-foreground">
          <CircleHelp className="size-3.5 shrink-0" />
          <span className="truncate">{sentence}</span>
        </p>
        {action}
      </div>
    </div>
  );
}
