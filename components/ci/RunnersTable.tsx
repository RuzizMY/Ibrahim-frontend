"use client";

// docs/CI.md §7 — runner intelligence. A runner is the Docker host a job
// container ran on; labels are the `runsOn` images asked of it. Rows expand into
// duration / queue / activity percentiles, the way a fleet operator reads them.

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, Server } from "lucide-react";
import { EmptyState, LedgerCard, Notice, Pill, StatusPill, ledgerRow, KpiRowSkeleton, TableSkeleton } from "@/components/ops";
import { useCiRunners } from "@/hooks/api/useCi";
import type { CiRunnerRow, CiWindowQuery } from "@/lib/api/endpoints/ci";
import { cn } from "@/lib/utils";
import { CompareChart } from "./CompareChart";
import { fmtCost, fmtMs, fmtPct } from "./shared";

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums text-foreground">{value}</span>
    </div>
  );
}

function Expanded({ r, currency }: { r: CiRunnerRow; currency: string }) {
  return (
    <div className="grid gap-6 px-4 py-3 md:grid-cols-3">
      <div className="space-y-1">
        <div className="mb-1 text-xs font-medium text-foreground">Duration</div>
        <Stat label="Median" value={fmtMs(r.medianDurationMs)} />
        <Stat label="p95" value={fmtMs(r.p95DurationMs)} />
        <Stat label="p99" value={fmtMs(r.p99DurationMs)} />
        <Stat label="Min / Max" value={`${fmtMs(r.minDurationMs)} / ${fmtMs(r.maxDurationMs)}`} />
      </div>
      <div className="space-y-1">
        <div className="mb-1 text-xs font-medium text-foreground">Queue time</div>
        <Stat label="Median" value={fmtMs(r.medianQueueMs)} />
        <Stat label="p95" value={fmtMs(r.p95QueueMs)} />
        <Stat label="p99" value={fmtMs(r.p99QueueMs)} />
        <Stat label="Min / Max" value={`${fmtMs(r.minQueueMs)} / ${fmtMs(r.maxQueueMs)}`} />
      </div>
      <div className="space-y-1">
        <div className="mb-1 text-xs font-medium text-foreground">Activity</div>
        <Stat label="Jobs (failed)" value={`${r.jobs} (${r.failures})`} />
        <Stat label="Failure rate" value={fmtPct(r.successRate == null ? null : 1 - r.successRate)} />
        <Stat label="Total duration" value={fmtMs(r.totalDurationMs)} />
        <Stat label="Total cost" value={fmtCost(r.estimatedCost, currency)} />
        {r.workers.length > 0 && <Stat label="Workers" value={r.workers.join(", ")} />}
      </div>
      {r.reasons.length > 0 && (
        <ul className="md:col-span-3 space-y-0.5 text-xs text-warn">
          {r.reasons.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function RunnersTable({ q, onOpenRunner }: { q: CiWindowQuery; onOpenRunner?: (host: string) => void }) {
  const { data, isLoading, error } = useCiRunners(q);
  const [open, setOpen] = useState<string | null>(null);
  if (error) return <Notice tone="error">Could not load runners: {(error as Error).message}</Notice>;
  if (isLoading || !data) return (
      <div className="space-y-3">
        <KpiRowSkeleton />
        <TableSkeleton rows={4} columns={5} className="rounded-xl border border-border bg-card" />
      </div>
    );
  const { fleet, previousFleet } = data;
  const bucketMs = data.window.bucketMs;

  return (
    <div className="space-y-3">
      {data.unattributed > 0 && (
        <Notice tone="info">
          {data.unattributed} executions ran before builds recorded their runner and are left out here rather than guessed.
        </Notice>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        <CompareChart
          title="Success rate"
          help="Share of jobs that passed. Dashed: the previous period."
          headline={<>{fmtPct(fleet.successRate, 1)} vs {fmtPct(previousFleet.successRate, 1)}</>}
          series={data.series}
          previous={data.previousSeries}
          value={(s) => (s.successRate == null ? null : s.successRate * 100)}
          kind="line"
          color="var(--ok)"
          bucketMs={bucketMs}
          formatValue={(v) => `${Math.round(v)}%`}
        />
        <CompareChart
          title="Throughput"
          help="Jobs finished per hour. Dashed: the previous period."
          headline={<>{data.runners.reduce((a, r) => a + r.jobsPerHour, 0).toFixed(1)} jobs/hr</>}
          series={data.series}
          previous={data.previousSeries}
          value={(s) => s.throughput}
          kind="line"
          color="var(--info)"
          bucketMs={bucketMs}
          formatValue={(v) => v.toFixed(v < 10 ? 1 : 0)}
        />
        <CompareChart
          title="Runtime"
          help="Average job duration. Dashed: the previous period."
          headline={<>{fmtMs(fleet.avgDurationMs)} vs {fmtMs(previousFleet.avgDurationMs)}</>}
          series={data.series}
          previous={data.previousSeries}
          value={(s) => (s.avgDurationMs == null ? null : s.avgDurationMs / 1000)}
          kind="line"
          color="var(--deploy)"
          bucketMs={bucketMs}
          formatValue={(v) => `${Math.round(v)}s`}
        />
      </div>

      <LedgerCard title={`${data.runners.length} runners`} description="A runner is the Docker host your job containers ran on." empty={data.runners.length === 0}>
        {data.runners.length === 0 ? (
          <EmptyState icon={<Server />} title="No runner data yet" description="Builds record their runner from now on — the next build will show up here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-[13px]">
              <thead>
                <tr className="[&>th]:h-10 [&>th]:border-b [&>th]:border-border [&>th]:px-4 [&>th]:text-left [&>th]:font-normal [&>th]:text-muted-foreground">
                  <th className="w-8" />
                  <th>Runner</th>
                  <th>Labels</th>
                  <th>p95 queue</th>
                  <th>Avg duration</th>
                  <th>Jobs / hr</th>
                  <th>vs fleet</th>
                  <th>Success rate</th>
                  <th>Health</th>
                </tr>
              </thead>
              <tbody>
                {data.runners.map((r) => (
                  <Fragment key={r.host}>
                    <tr className={cn(ledgerRow, "cursor-pointer")} onClick={() => setOpen(open === r.host ? null : r.host)}>
                      <td className="text-muted-foreground">{open === r.host ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</td>
                      <td className="font-medium">
                        {onOpenRunner ? (
                          <button
                            type="button"
                            className="hover:underline"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenRunner(r.host);
                            }}
                          >
                            {r.host}
                          </button>
                        ) : (
                          r.host
                        )}
                      </td>
                      <td>
                        <span className="flex flex-wrap gap-1">
                          {r.labels.slice(0, 3).map((l) => (
                            <Pill key={l} className="font-normal">{l}</Pill>
                          ))}
                          {r.labels.length > 3 && <span className="text-xs text-muted-foreground">+{r.labels.length - 3}</span>}
                        </span>
                      </td>
                      <td className="tabular-nums">{fmtMs(r.p95QueueMs)}</td>
                      <td className="tabular-nums">{fmtMs(r.avgDurationMs)}</td>
                      <td className="tabular-nums">{r.jobsPerHour.toFixed(2)}</td>
                      <td className={cn("tabular-nums", r.vsFleet != null && (r.vsFleet > 0.05 ? "text-error" : r.vsFleet < -0.05 ? "text-ok" : ""))}>
                        {r.vsFleet == null ? "—" : `${r.vsFleet > 0 ? "+" : ""}${Math.round(r.vsFleet * 100)}%`}
                      </td>
                      <td className="tabular-nums">{fmtPct(r.successRate)}</td>
                      <td>
                        <StatusPill
                          status={r.health === "healthy" ? "ok" : r.health === "degraded" ? "error" : "neutral"}
                          className="w-[84px] justify-center"
                        >
                          {r.health === "insufficient" ? "too few jobs" : r.health}
                        </StatusPill>
                      </td>
                    </tr>
                    {open === r.host && (
                      <tr className="border-b border-border bg-muted/30">
                        <td colSpan={9}>
                          <Expanded r={r} currency={data.currency} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LedgerCard>
    </div>
  );
}
