"use client";

// docs/CI.md §2 — the CI health overview: KPIs against the previous period of
// equal length, then the four trends a reviewer reads first.

import { KpiRow, KpiTile, Notice, KpiRowSkeleton, ChartSkeleton } from "@/components/ops";
import { useCiSummary } from "@/hooks/api/useCi";
import type { CiWindowQuery } from "@/lib/api/endpoints/ci";
import { CompareChart } from "./CompareChart";
import { Delta, fmtCost, fmtMs, fmtPct } from "./shared";

export function CiOverview({ q }: { q: CiWindowQuery }) {
  const { data, isLoading, error } = useCiSummary(q);
  if (error) return <Notice tone="error">Could not load CI health: {(error as Error).message}</Notice>;
  if (isLoading || !data) return (
      <div className="space-y-3">
        <KpiRowSkeleton count={8} className="md:grid-cols-4 xl:grid-cols-8" />
        <div className="grid gap-3 lg:grid-cols-2">
          <ChartSkeleton />
          <ChartSkeleton />
        </div>
      </div>
    );
  const k = data.kpis;
  const p = data.previous;
  const bucketMs = data.window.bucketMs;
  return (
    <div className="space-y-3">
      {data.truncated && (
        <Notice tone="warn">This window holds more runs than CI health reads at once — figures cover the newest 5,000. Narrow the window or pick one application.</Notice>
      )}
      <KpiRow className="md:grid-cols-4 xl:grid-cols-8">
        <KpiTile
          label="Success rate"
          value={fmtPct(k.successRate, 1)}
          status={k.successRate == null ? undefined : k.successRate >= 0.9 ? "ok" : k.successRate >= 0.75 ? "warn" : "error"}
          hint={<Delta current={k.successRate} previous={p.successRate} higherIsBetter />}
        />
        <KpiTile label="Executions" value={k.executions} unit={`in ${k.runs} runs`} hint={<Delta current={k.executions} previous={p.executions} higherIsBetter />} />
        <KpiTile label="Failures" value={k.failures} hint={<Delta current={k.failures} previous={p.failures} higherIsBetter={false} />} />
        <KpiTile label="Median duration" value={fmtMs(k.medianDurationMs)} hint={<>p95 {fmtMs(k.p95DurationMs)}</>} />
        <KpiTile label="Queue time" value={fmtMs(k.medianQueueMs)} unit="median" hint={<>p95 {fmtMs(k.p95QueueMs)}</>} />
        <KpiTile
          label="Flaky jobs"
          value={k.flakyJobs}
          status={k.flakyJobs > 0 ? "warn" : undefined}
          hint={<>{k.flakyExecutions} flaky executions</>}
        />
        <KpiTile label="Lost to flakes" value={fmtMs(k.flakyWasteMs)} hint="failed, then passed on the same commit" />
        <KpiTile
          label="Estimated cost"
          value={data.costConfigured ? fmtCost(k.estimatedCost, data.currency) : "—"}
          hint={data.costConfigured ? <Delta current={k.estimatedCost} previous={p.estimatedCost} higherIsBetter={false} /> : "set a rate in Settings"}
        />
      </KpiRow>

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
