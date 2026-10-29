"use client";

import { useMemo, type ReactNode } from "react";
import { CircleCheck, Gauge, Timer, TriangleAlert } from "lucide-react";

import { useServiceMetricsBatch } from "@/hooks/api/useObserve";
import type { MetricKey, MetricSeriesPoint, ObserveRange, Slo } from "@/lib/api/endpoints/observe";
import type { UptimeBucket } from "@/components/observe/AvailabilityStrip";
import { HealthStrip, signed, thinSpark, type HealthTone } from "@/components/ops";

/** The summary tiles read these three; anything else the service maps is the dashboard's business. */
const SPARK_KEYS: MetricKey[] = ["requests", "errors", "latency"];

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
      uptime: thinSpark(uptimeLine),
      requests: thinSpark(requests),
      requestTrend: trendPct(requests),
      errors: thinSpark(errorPct),
      latency: thinSpark(valuesOf(series?.latency, (p) => p.p95 ?? p.value)),
    };
  }, [series, buckets]);

  const uptimeDelta = uptime - slo.uptimePct;
  const uptimeTone: HealthTone = uptimeDelta >= 0 ? "ok" : uptime >= 99 ? "warn" : "error";
  const budgetLeft = slo.errorRatePct - errorRate;
  const errorTone: HealthTone = errorRate > slo.errorRatePct ? "error" : errorRate > 0 ? "warn" : "ok";
  const latencyHeadroom = slo.p95LatencyMs - p95;
  const latencyTone: HealthTone = latencyHeadroom >= 0 ? "ok" : "error";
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
    <HealthStrip
      title="Service health"
      sentence={sentence}
      action={action}
      cells={[
        {
          icon: <CircleCheck />,
          label: `Uptime (${range})`,
          value: uptime.toFixed(2),
          unit: "%",
          tone: uptimeTone,
          spark: sparks.uptime,
          chip: signed(uptimeDelta, 2),
          note: uptimeDelta >= 0 ? `SLO ${slo.uptimePct}% met` : `below the ${slo.uptimePct}% SLO`,
        },
        {
          icon: <Gauge />,
          label: "Request rate",
          value: requestRate,
          tone: "info",
          spark: sparks.requests,
          chip: trend == null ? null : signed(trend, 1, "%"),
          chipTone: "neutral",
          note: trend == null ? "over the window" : "vs earlier in the window",
        },
        {
          icon: <TriangleAlert />,
          label: "Error rate",
          value: errorRate.toFixed(2),
          unit: "%",
          tone: errorTone,
          spark: sparks.errors,
          chip: `${signed(budgetLeft, 2)}%`,
          note: budgetLeft >= 0 ? `under the ${slo.errorRatePct}% budget` : "budget burning",
        },
        {
          icon: <Timer />,
          label: "P95 latency",
          value: Math.round(p95),
          unit: "ms",
          tone: latencyTone,
          spark: sparks.latency,
          chip: `${signed(-latencyHeadroom, 0)}ms`,
          note: latencyHeadroom >= 0 ? `within the ${slo.p95LatencyMs}ms SLO` : `over the ${slo.p95LatencyMs}ms SLO`,
        },
      ]}
    />
  );
}
