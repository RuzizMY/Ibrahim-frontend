"use client";

// docs/CI.md §2 — the CI health overview: KPIs against the previous period of
// equal length, then the four trends a reviewer reads first.

import Link from "next/link";
import { CircleCheck, Coins, Hammer, Hourglass, Shuffle, Timer } from "lucide-react";
import {
  ChartSkeleton,
  DayBars,
  KpiRowSkeleton,
  Legend,
  Notice,
  StatCard,
  StatDetail,
  TickStrip,
  TrendLine,
  ValueBars,
  type Status,
} from "@/components/ops";
import { useCiJobs, useCiSummary } from "@/hooks/api/useCi";
import type { CiSeriesPoint, CiWindowQuery } from "@/lib/api/endpoints/ci";
import { CompareChart } from "./CompareChart";
import { Delta, HEALTH_META, fmtCost, fmtMs, fmtPct } from "./shared";

const TONE_RANK: Record<Status, number> = { error: 0, warn: 1, deploy: 2, info: 3, neutral: 4, ok: 5 };

export function CiOverview({ q }: { q: CiWindowQuery }) {
  const { data, isLoading, error } = useCiSummary(q);
  // the same query the jobs table under this strip reads, so it is one request
  const jobs = useCiJobs(q);
  if (error) return <Notice tone="error">Could not load CI health: {(error as Error).message}</Notice>;
  if (isLoading || !data) return (
      <div className="space-y-3">
        <KpiRowSkeleton count={6} className="md:grid-cols-3" />
        <div className="grid gap-3 lg:grid-cols-2">
          <ChartSkeleton />
          <ChartSkeleton />
        </div>
      </div>
    );
  const k = data.kpis;
  const p = data.previous;
  const bucketMs = data.window.bucketMs;

  // the shape behind each card — read from the series and the jobs list the table below already loads
  const bucketLabel = (t: string) =>
    new Date(t).toLocaleString(
      undefined,
      bucketMs < 86_400_000 ? { weekday: "short", hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric" },
    );
  const rateTone: Status | null =
    k.successRate == null ? null : k.successRate >= 0.9 ? "ok" : k.successRate >= 0.75 ? "warn" : "error";
  const execDays = data.series.map((s) => ({
    label: bucketLabel(s.t),
    parts: [
      { status: "error" as Status, value: s.failures },
      { status: "ok" as Status, value: Math.max(0, s.executions - s.failures) },
    ],
  }));
  const busiest = data.series.reduce<CiSeriesPoint | null>((b, s) => (!b || s.executions > b.executions ? s : b), null);
  const longestQueue = data.series.reduce<CiSeriesPoint | null>(
    (b, s) => (s.medianQueueMs != null && (!b || s.medianQueueMs > (b.medianQueueMs ?? 0)) ? s : b),
    null,
  );
  const jobRows = jobs.data?.items ?? [];
  const jobTones = jobRows.map((r) => HEALTH_META[r.health].tone).sort((a, b) => TONE_RANK[a] - TONE_RANK[b]);
  const hCount = (s: Status) => jobTones.filter((t) => t === s).length;
  const broken = jobRows.filter((r) => r.health === "broken").length;
  const worstJob =
    [...jobRows]
      .filter((r) => HEALTH_META[r.health].tone === "error" || HEALTH_META[r.health].tone === "warn")
      .sort((a, b) => TONE_RANK[HEALTH_META[a.health].tone] - TONE_RANK[HEALTH_META[b.health].tone] || b.flakyEvents - a.flakyEvents)[0] ??
    null;
  const worstRate =
    [...jobRows].filter((r) => (r.failureRate ?? 0) > 0).sort((a, b) => (b.failureRate ?? 0) - (a.failureRate ?? 0))[0] ?? null;
  const slowest =
    [...jobRows].filter((r) => r.p95DurationMs != null).sort((a, b) => (b.p95DurationMs ?? 0) - (a.p95DurationMs ?? 0))[0] ?? null;
  const slowerJobs = jobRows.filter((r) => r.durationTrend === "slower").length;
  const priciest =
    [...jobRows].filter((r) => r.estimatedCost != null).sort((a, b) => (b.estimatedCost ?? 0) - (a.estimatedCost ?? 0))[0] ?? null;
  return (
    <div className="space-y-3">
      {data.truncated && (
        <Notice tone="warn">This window holds more runs than CI health reads at once — figures cover the newest 5,000. Narrow the window or pick one application.</Notice>
      )}
      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3">
        <StatCard
          icon={<CircleCheck />}
          title="Success rate"
          subtitle={`${k.executions} executions in ${k.runs} runs`}
          value={fmtPct(k.successRate, 1)}
          context={k.successRate == null ? "no finished jobs" : <Delta current={k.successRate} previous={p.successRate} higherIsBetter />}
          badge={rateTone ? { status: rateTone, label: rateTone === "ok" ? "healthy" : rateTone === "warn" ? "slipping" : "failing" } : null}
          detail={
            worstRate ? (
              <StatDetail label="Worst" aside={`${fmtPct(worstRate.failureRate)} failed`}>
                {worstRate.jobName}
                {worstRate.projectName && <span className="text-muted-foreground"> · {worstRate.projectName}</span>}
              </StatDetail>
            ) : undefined
          }
          chart={<TrendLine values={data.series.map((s) => s.successRate)} status={rateTone && rateTone !== "ok" ? rateTone : "neutral"} />}
          footer={<span className="tabular-nums">previous period {fmtPct(p.successRate, 1)}</span>}
        />

        <StatCard
          icon={<Hammer />}
          title="Executions"
          subtitle="jobs that finished, per bucket"
          value={k.executions}
          context={<>in {k.runs} runs <Delta current={k.executions} previous={p.executions} higherIsBetter /></>}
          badge={k.failures > 0 ? { status: "error", label: `${k.failures} failed` } : k.executions > 0 ? { status: "ok", label: "none failed" } : null}
          detail={
            busiest && busiest.executions > 0 ? (
              <StatDetail label="Busiest" aside={`${busiest.failures} failed`}>
                {bucketLabel(busiest.t)} · {busiest.executions} jobs
              </StatDetail>
            ) : undefined
          }
          chart={<DayBars days={execDays} />}
          footer={
            <>
              <Legend
                keepZero
                items={[
                  { status: "error", label: k.failures === 1 ? "failure" : "failures", value: k.failures },
                  { status: "ok", label: "passed", value: k.executions - k.failures },
                ]}
              />
              <Delta current={k.failures} previous={p.failures} higherIsBetter={false} className="ml-auto" />
            </>
          }
        />

        <StatCard
          icon={<Timer />}
          title="Median duration"
          subtitle="per job"
          value={fmtMs(k.medianDurationMs)}
          context={k.medianDurationMs == null ? "not reported" : <Delta current={k.medianDurationMs} previous={p.medianDurationMs} higherIsBetter={false} />}
          badge={slowerJobs > 0 ? { status: "warn", label: `${slowerJobs} slower` } : null}
          detail={
            slowest ? (
              <StatDetail label="Slowest" aside={`p95 ${fmtMs(slowest.p95DurationMs)}`}>
                {slowest.jobName}
              </StatDetail>
            ) : undefined
          }
          chart={<TrendLine values={data.series.map((s) => s.medianDurationMs)} />}
          footer={
            <>
              <span className="tabular-nums">p95 {fmtMs(k.p95DurationMs)}</span>
              <span className="tabular-nums">{fmtMs(k.totalDurationMs)} runner time</span>
            </>
          }
        />

        <StatCard
          icon={<Hourglass />}
          title="Queue time"
          subtitle="waiting for a runner, median"
          value={fmtMs(k.medianQueueMs)}
          context={k.medianQueueMs == null ? "not reported" : <Delta current={k.medianQueueMs} previous={p.medianQueueMs} higherIsBetter={false} />}
          detail={
            longestQueue && (longestQueue.medianQueueMs ?? 0) > 0 ? (
              <StatDetail label="Longest wait" aside={fmtMs(longestQueue.medianQueueMs)}>
                {bucketLabel(longestQueue.t)}
              </StatDetail>
            ) : k.medianQueueMs != null ? (
              <StatDetail label="No wait">jobs started as soon as they were queued</StatDetail>
            ) : undefined
          }
          chart={<TrendLine values={data.series.map((s) => s.medianQueueMs)} />}
          footer={
            <>
              <span className="tabular-nums">p95 {fmtMs(k.p95QueueMs)}</span>
              <span className="tabular-nums">previous median {fmtMs(p.medianQueueMs)}</span>
            </>
          }
        />

        <StatCard
          icon={<Shuffle />}
          title="Flaky jobs"
          subtitle="failed, then passed on the same commit"
          value={k.flakyJobs}
          context={jobRows.length ? `of ${jobRows.length} jobs` : undefined}
          badge={
            broken > 0
              ? { status: "error", label: `${broken} broken` }
              : k.flakyJobs > 0
                ? { status: "warn", label: "flaky" }
                : jobRows.length
                  ? { status: "ok", label: "none flaky" }
                  : null
          }
          detail={
            worstJob ? (
              <StatDetail label="Worst" aside={HEALTH_META[worstJob.health].label}>
                {worstJob.jobName}
                {worstJob.projectName && <span className="text-muted-foreground"> · {worstJob.projectName}</span>}
              </StatDetail>
            ) : (
              <StatDetail label="Executions">{k.flakyExecutions} flaky</StatDetail>
            )
          }
          chart={<TickStrip items={jobTones} />}
          footer={
            <>
              <Legend
                keepZero
                items={[
                  { status: "ok", label: "healthy", value: hCount("ok") },
                  { status: "warn", label: "flaky or degraded", value: hCount("warn") },
                  { status: "error", label: "broken", value: hCount("error") },
                  { status: "neutral", label: "too few runs", value: hCount("neutral") },
                ]}
              />
              <span className="ml-auto tabular-nums">{fmtMs(k.flakyWasteMs)} lost · {k.flakyExecutions} flaky executions</span>
            </>
          }
        />

        <StatCard
          icon={<Coins />}
          title="Estimated cost"
          subtitle="runner minutes at your rate"
          value={data.costConfigured ? fmtCost(k.estimatedCost, data.currency) : "—"}
          context={
            data.costConfigured ? (
              <Delta current={k.estimatedCost} previous={p.estimatedCost} higherIsBetter={false} />
            ) : (
              "not configured"
            )
          }
          detail={
            data.costConfigured ? (
              priciest && priciest.estimatedCost != null ? (
                <StatDetail label="Costliest" aside={fmtCost(priciest.estimatedCost, data.currency)}>
                  {priciest.jobName}
                </StatDetail>
              ) : undefined
            ) : (
              <StatDetail label="Rate">
                <Link href="/settings?tab=ci" className="text-info hover:underline">
                  set a rate in Settings
                </Link>
              </StatDetail>
            )
          }
          chart={<ValueBars values={data.series.map((s) => s.totalDurationMs)} />}
          footer={
            <>
              <span className="tabular-nums">{fmtMs(k.totalDurationMs)} runner time</span>
              {data.costConfigured && <span className="tabular-nums">previous {fmtCost(p.estimatedCost, data.currency)}</span>}
            </>
          }
        />
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <CompareChart
          title="Total duration"
          help="Runner time spent on every job, per bucket. Dashed: the previous period."
          headline={fmtMs(k.totalDurationMs)}
          series={data.series}
          previous={data.previousSeries}
          value={(s) => s.totalDurationMs / 3_600_000}
          kind="bar"
          color="var(--info)"
          bucketMs={bucketMs}
          formatValue={(v) => `${v.toFixed(v < 10 ? 1 : 0)}h`}
        />
        <CompareChart
          title="Median duration"
          help="Median job duration per bucket. Dashed: the previous period."
          headline={<>{fmtMs(k.medianDurationMs)} vs {fmtMs(p.medianDurationMs)}</>}
          series={data.series}
          previous={data.previousSeries}
          value={(s) => (s.medianDurationMs == null ? null : s.medianDurationMs / 60_000)}
          kind="line"
          color="var(--info)"
          bucketMs={bucketMs}
          formatValue={(v) => `${v.toFixed(v < 10 ? 1 : 0)}m`}
        />
        <CompareChart
          title="Total executions"
          help="Jobs that finished (canceled ones excluded). Dashed: the previous period."
          headline={<>{k.executions} vs {p.executions}</>}
          series={data.series}
          previous={data.previousSeries}
          value={(s) => s.executions}
          kind="bar"
          color="var(--brand)"
          bucketMs={bucketMs}
          formatValue={(v) => String(Math.round(v))}
        />
        <CompareChart
          title="Total failures"
          help="Jobs that failed. Dashed: the previous period."
          headline={<>{k.failures} vs {p.failures}</>}
          series={data.series}
          previous={data.previousSeries}
          value={(s) => s.failures}
          kind="bar"
          color="var(--error)"
          bucketMs={bucketMs}
          formatValue={(v) => String(Math.round(v))}
        />
      </div>
    </div>
  );
}
