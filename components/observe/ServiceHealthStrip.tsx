"use client";

import { useMemo, type ReactNode } from "react";
import { CircleCheck, CircleHelp, Gauge, Timer, TriangleAlert } from "lucide-react";

import { useServiceMetricsBatch } from "@/hooks/api/useObserve";
import type { MetricKey, MetricSeriesPoint, ObserveRange, Slo } from "@/lib/api/endpoints/observe";
import type { UptimeBucket } from "@/components/observe/AvailabilityStrip";
import {
  Legend,
  StatCard,
  StatDetail,
  TickStrip,
  TrendLine,
  ValueBars,
  signed,
  type Status,
} from "@/components/ops";
import { relativeTime } from "@/lib/infra-format";

/** The summary cards read these three; anything else the service maps is the dashboard's business. */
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

/** The largest value of a series and the time it was seen. */
function peakOf(points: MetricSeriesPoint[] | undefined, pick: (p: MetricSeriesPoint) => number | null | undefined) {
  let best: { value: number; time: string } | null = null;
  for (const p of points ?? []) {
    const v = pick(p);
    if (v != null && Number.isFinite(v) && (!best || v > best.value)) best = { value: v, time: p.time };
  }
  return best;
}

const mean = (xs: Array<number | null>) => {
  const nums = xs.filter((v): v is number => v != null);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
};

const fmtRate = (v: number) => (v >= 100 ? Math.round(v).toLocaleString() : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * The four SLO numbers as StatCards: each with the shape of the window behind
 * it, how far it sits from its objective in a word, and the one interval worth
 * looking at. The values are the summary's (the same ones status is computed
 * from); the charts come from the reserved `requests` / `errors` / `latency`
 * series and the uptime buckets, so a service that maps none of them still
 * shows its numbers — the chart is then a flat line and the footer says why.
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
  /** null = the summary did not report it — shown as "—", never as 0 / on target */
  errorRate: number | null;
  p95: number | null;
  buckets: UptimeBucket[] | undefined;
  action?: ReactNode;
}) {
  const keys = useMemo(() => SPARK_KEYS.filter((k) => k in mapping), [mapping]);
  const metrics = useServiceMetricsBatch(serviceId, keys, { range });
  const series = metrics.data?.series;
  const loading = metrics.isLoading;
  const missing = (key: MetricKey) =>
    !(key in mapping) ? "not collected — no metric mapped" : loading ? "loading…" : "no samples in this window";

  // ── series ──
  const requests = valuesOf(series?.requests, (p) => p.value);
  const errors = valuesOf(series?.errors, (p) => p.value);
  const errorPct = requests.map((r, i) => {
    const e = errors[i];
    return r != null && r > 0 && e != null ? Math.min(100, (e / r) * 100) : null;
  });
  const latency = valuesOf(series?.latency, (p) => p.p95 ?? p.value);
  const requestTrend = trendPct(requests);
  const requestPeak = peakOf(series?.requests, (p) => p.value);
  const requestAvg = mean(requests);
  const latencyPeak = peakOf(series?.latency, (p) => p.p95 ?? p.value);
  const latencyAvg = mean(latency);
  const latencyOver = latency.filter((v) => v != null && v > slo.p95LatencyMs).length;

  // worst error interval, by share of requests
  let worst: { pct: number; time: string } | null = null;
  for (let i = 0; i < errorPct.length; i++) {
    const v = errorPct[i];
    const t = series?.requests?.[i]?.time;
    if (v != null && v > 0 && t && (!worst || v > worst.pct)) worst = { pct: v, time: t };
  }
  const errorIntervals = errorPct.filter((v) => v != null && v > 0).length;
  const cleanIntervals = errorPct.filter((v) => v === 0).length;

  // uptime buckets
  const upCount = (buckets ?? []).filter((b) => b.up).length;
  const downCount = (buckets ?? []).length - upCount;
  const lastDown = [...(buckets ?? [])].reverse().find((b) => !b.up) ?? null;

  // ── verdicts ──
  const uptimeDelta = uptime - slo.uptimePct;
  const uptimeTone: Status = uptimeDelta >= 0 ? "ok" : uptime >= 99 ? "warn" : "error";
  const budgetLeft = errorRate == null ? null : slo.errorRatePct - errorRate;
  const errorTone: Status =
    errorRate == null ? "neutral" : errorRate > slo.errorRatePct ? "error" : errorRate > 0 ? "warn" : "ok";
  const budgetUsedPct = errorRate != null && slo.errorRatePct > 0 ? (errorRate / slo.errorRatePct) * 100 : null;
  const latencyHeadroom = p95 == null ? null : slo.p95LatencyMs - p95;
  const latencyTone: Status = latencyHeadroom == null ? "neutral" : latencyHeadroom >= 0 ? "ok" : "error";

  const breaches = [
    uptimeDelta < 0 && "uptime",
    errorRate != null && errorRate > slo.errorRatePct && "error rate",
    latencyHeadroom != null && latencyHeadroom < 0 && "p95 latency",
  ].filter(Boolean) as string[];
  const sentence =
    breaches.length === 0
      ? `Uptime ${uptime.toFixed(2)}% over the last ${range}, every objective met.`
      : `Uptime ${uptime.toFixed(2)}% over the last ${range}; ${breaches.join(" and ")} outside the objective.`;

  const window = `last ${range}`;

  return (
    <section className="@container space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h3 className="text-sm font-semibold text-foreground">Service health</h3>
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <CircleHelp className="size-3.5 shrink-0" />
            <span className="truncate">{sentence}</span>
          </p>
        </div>
        {action && <div className="text-xs">{action}</div>}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-4">
        <StatCard
          icon={<CircleCheck />}
          title="Uptime"
          subtitle={window}
          value={`${uptime.toFixed(2)}%`}
          context={`of ${slo.uptimePct}% SLO`}
          badge={{
            status: uptimeTone,
            label: uptimeDelta >= 0 ? `met, ${signed(uptimeDelta, 2)}` : `below, ${signed(uptimeDelta, 2)}`,
          }}
          detail={
            lastDown ? (
              <StatDetail label="Last down" aside={relativeTime(lastDown.time)}>
                {new Date(lastDown.time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
              </StatDetail>
            ) : buckets?.length ? (
              <StatDetail label="Down">no interval missed in this window</StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={(buckets ?? []).map((b) => (b.up ? "ok" : "error"))} />}
          footer={
            buckets?.length ? (
              <Legend
                items={[
                  { status: "ok", label: plural(upCount, "interval up", "intervals up"), value: upCount },
                  { status: "error", label: plural(downCount, "interval down", "intervals down"), value: downCount },
                ]}
              />
            ) : (
              <span>Per-interval uptime not reported</span>
            )
          }
        />

        <StatCard
          icon={<Gauge />}
          title="Request rate"
          subtitle={window}
          value={requestRate}
          context={requestTrend == null ? undefined : "vs earlier in the window"}
          badge={requestTrend == null ? null : { status: "neutral", label: signed(requestTrend, 1, "%") }}
          detail={
            requestPeak ? (
              <StatDetail label="Peak" aside={relativeTime(requestPeak.time)}>
                {fmtRate(requestPeak.value)}
              </StatDetail>
            ) : undefined
          }
          chart={<TrendLine values={requests} />}
          footer={
            requestAvg != null ? (
              <>
                <span className="tabular-nums">avg {fmtRate(requestAvg)}</span>
                {requestPeak && <span className="tabular-nums">peak {fmtRate(requestPeak.value)}</span>}
              </>
            ) : (
              <span>Requests {missing("requests")}</span>
            )
          }
        />

        <StatCard
          icon={<TriangleAlert />}
          title="Error rate"
          subtitle={window}
          value={errorRate == null ? "—" : `${errorRate.toFixed(2)}%`}
          context={errorRate == null ? "not reported" : `of ${slo.errorRatePct}% budget`}
          badge={
            budgetLeft == null
              ? null
              : { status: errorTone, label: budgetLeft >= 0 ? `${signed(budgetLeft, 2)}% left` : "budget burning" }
          }
          detail={
            worst ? (
              <StatDetail label="Worst" aside={relativeTime(worst.time)}>
                {`${worst.pct.toFixed(2)}% of requests`}
              </StatDetail>
            ) : budgetUsedPct != null ? (
              <StatDetail label="Budget">{`${Math.round(budgetUsedPct)}% used`}</StatDetail>
            ) : undefined
          }
          chart={<ValueBars values={errorPct} status="error" />}
          footer={
            errorPct.some((v) => v != null) ? (
              <Legend
                keepZero
                items={[
                  { status: "error", label: plural(errorIntervals, "interval with errors", "intervals with errors"), value: errorIntervals },
                  { status: "neutral", label: "clean", value: cleanIntervals },
                ]}
              />
            ) : (
              <span>Errors {!("errors" in mapping) ? missing("errors") : missing("requests")}</span>
            )
          }
        />

        <StatCard
          icon={<Timer />}
          title="P95 latency"
          subtitle={window}
          value={p95 == null ? "—" : `${Math.round(p95)} ms`}
          context={p95 == null ? "not reported" : `of ${slo.p95LatencyMs} ms SLO`}
          badge={
            latencyHeadroom == null
              ? null
              : {
                  status: latencyTone,
                  label: latencyHeadroom >= 0 ? `within, ${signed(-latencyHeadroom, 0)}ms` : `over, ${signed(-latencyHeadroom, 0)}ms`,
                }
          }
          detail={
            latencyPeak ? (
              <StatDetail label="Peak" aside={relativeTime(latencyPeak.time)}>
                {`${Math.round(latencyPeak.value)} ms`}
              </StatDetail>
            ) : undefined
          }
          chart={<TrendLine values={latency} status={latencyTone === "error" ? "error" : "neutral"} />}
          footer={
            latencyAvg != null ? (
              <>
                <span className="tabular-nums">avg {Math.round(latencyAvg)} ms</span>
                <span className="tabular-nums">
                  {latencyOver === 0 ? "no interval over the SLO" : `${latencyOver} ${plural(latencyOver, "interval", "intervals")} over the SLO`}
                </span>
              </>
            ) : (
              <span>Latency {missing("latency")}</span>
            )
          }
        />
      </div>
    </section>
  );
}
