"use client";

// docs/CI.md §3 — job health: one row per (pipeline, job), classified from
// evidence, with the reasons one click away and the auto-retry approval beside
// the job it applies to.

import { useState } from "react";
import Link from "next/link";
import { GitBranch, Inbox, LifeBuoy, RotateCcw } from "lucide-react";
import { toast } from "@/components/api/toast";
import { EmptyState, LedgerCard, ListSearch, ListToolbar, Notice, SortHead, ledgerRow, useSort, TableSkeleton } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { useCiJobs, useSetCiPolicy } from "@/hooks/api/useCi";
import { isApiError } from "@/lib/api";
import type { CiJobRow, CiWindowQuery } from "@/lib/api/endpoints/ci";
import { cn } from "@/lib/utils";
import { JobActions } from "./JobActions";
import { HEALTH_META, HealthChip, TrendDots, fmtCost, fmtMs, fmtPct, timeAgo } from "./shared";

type SortKey = "job" | "executions" | "failureRate" | "flakyRate" | "median" | "p95" | "total" | "queue" | "health" | "last";

const ACCESSORS: Record<SortKey, (r: CiJobRow) => string | number | null> = {
  job: (r) => r.jobName,
  executions: (r) => r.executions,
  failureRate: (r) => r.failureRate,
  flakyRate: (r) => r.flakyRate,
  median: (r) => r.medianDurationMs,
  p95: (r) => r.p95DurationMs,
  total: (r) => r.totalDurationMs,
  queue: (r) => r.medianQueueMs,
  health: (r) => ["broken", "flaky", "degraded", "possible_flake", "healthy", "insufficient"].indexOf(r.health),
  last: (r) => r.lastRunAt,
};

export function JobsTable({
  q,
  scoped,
  onOpenJob,
}: {
  q: CiWindowQuery;
  /** inside one application — the pipeline column is noise there */
  scoped?: boolean;
  onOpenJob: (row: CiJobRow) => void;
}) {
  const { data, isLoading, error } = useCiJobs(q);
  const [search, setSearch] = useState("");
  const [health, setHealth] = useState("all");
  const rows = (data?.items ?? []).filter(
    (r) =>
      (health === "all" || r.health === health) &&
      (!search || `${r.jobName} ${r.projectName ?? ""}`.toLowerCase().includes(search.toLowerCase())),
  );
  const { sorted, sort, toggle } = useSort(rows, ACCESSORS, { key: "health", dir: "asc" });
  const counts = (data?.items ?? []).reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.health]: (acc[r.health] ?? 0) + 1 }), {});
  const currency = data?.currency ?? "USD";

  return (
    <LedgerCard
      title={`${data?.items.length ?? 0} jobs`}
      description="Health is decided from evidence: a flake is a job that passed and failed on the same commit, never a guess."
      toolbar={
        <>
          <ListToolbar
            status={{
              options: [
                { value: "all", label: "All", count: data?.items.length },
                ...(Object.keys(HEALTH_META) as (keyof typeof HEALTH_META)[]).map((h) => ({
                  value: h as string,
                  label: HEALTH_META[h].label,
                  count: counts[h] ?? 0,
                })),
              ],
              value: health,
              onChange: setHealth,
            }}
            narrowed={!!search || health !== "all"}
            onClear={() => {
              setSearch("");
              setHealth("all");
            }}
          >
            <ListSearch value={search} onChange={setSearch} placeholder="Search jobs…" />
          </ListToolbar>
        </>
      }
    >
      {error ? (
        <Notice tone="error" className="m-3">Could not load jobs: {(error as Error).message}</Notice>
      ) : isLoading ? (
        <TableSkeleton rows={6} columns={5} />
      ) : sorted.length === 0 ? (
        <EmptyState icon={<Inbox />} title="No job executions" description="Nothing finished in this window. Run a build, or widen the window." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-[13px]">
            <thead>
              <tr>
                <SortHead label="Job" sortKey="job" sort={sort} onSort={toggle} />
                {!scoped && <SortHead<SortKey> label="Pipeline" />}
                <SortHead<SortKey> label="Branch" />
                <SortHead label="Executions" sortKey="executions" sort={sort} onSort={toggle} />
                <SortHead label="Failures" sortKey="failureRate" sort={sort} onSort={toggle} />
                <SortHead label="Flaky" sortKey="flakyRate" sort={sort} onSort={toggle} />
                <SortHead label="Median" sortKey="median" sort={sort} onSort={toggle} />
                <SortHead label="p95" sortKey="p95" sort={sort} onSort={toggle} />
                <SortHead label="Total" sortKey="total" sort={sort} onSort={toggle} />
                <SortHead label="Queue" sortKey="queue" sort={sort} onSort={toggle} />
                <SortHead label="Health" sortKey="health" sort={sort} onSort={toggle} />
                <SortHead<SortKey> label="Health trend" />
                <SortHead label="Last run" sortKey="last" sort={sort} onSort={toggle} />
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={`${r.projectId}:${r.jobId}`} className={cn(ledgerRow, "cursor-pointer")} onClick={() => onOpenJob(r)}>
                  <td className="max-w-[220px]">
                    <div className="truncate font-medium text-foreground">{r.jobName}</div>
                    {r.autoRetry?.enabled && (
                      <div className="flex items-center gap-1 text-xs text-muted-foreground">
                        <RotateCcw className="size-3" /> auto-retry ×{r.autoRetry.maxRetries}
                      </div>
                    )}
                    {r.openCase && (
                      <Link
                        href={`/support/cases/${r.openCase.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
                      >
                        <LifeBuoy className="size-3" /> SUP-{r.openCase.number}
                      </Link>
                    )}
                  </td>
                  {!scoped && (
                    <td className="max-w-[180px] truncate text-muted-foreground">
                      {r.applicationId ? (
                        <Link href={`/apps/${r.applicationId}/ci`} onClick={(e) => e.stopPropagation()} className="hover:text-foreground hover:underline">
                          {r.applicationName ?? r.projectName}
                        </Link>
                      ) : (
                        (r.projectName ?? "—")
                      )}
                    </td>
                  )}
                  <td className="text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <GitBranch className="size-3.5" />
                      {r.branches[0] ?? "—"}
                      {r.branches.length > 1 && <span className="text-xs">+{r.branches.length - 1}</span>}
                    </span>
                  </td>
                  <td className="tabular-nums">{r.executions}</td>
                  <td className={cn("tabular-nums", (r.failureRate ?? 0) >= 0.2 && "text-error")}>{fmtPct(r.failureRate)}</td>
                  <td className={cn("tabular-nums", r.flakyEvents > 0 && "text-warn")}>{fmtPct(r.flakyRate)}</td>
                  <td className="tabular-nums">
                    {fmtMs(r.medianDurationMs)}
                    {r.durationTrend === "slower" && <span className="ml-1 text-xs text-error">↑</span>}
                    {r.durationTrend === "faster" && <span className="ml-1 text-xs text-ok">↓</span>}
                  </td>
                  <td className="tabular-nums">{fmtMs(r.p95DurationMs)}</td>
                  <td className="tabular-nums" title={r.estimatedCost != null ? fmtCost(r.estimatedCost, currency) : undefined}>
                    {fmtMs(r.totalDurationMs)}
                  </td>
                  <td className="tabular-nums">{fmtMs(r.medianQueueMs)}</td>
                  <td>
                    <HealthChip health={r.health} />
                  </td>
                  <td>
                    <TrendDots trend={r.trend} />
                  </td>
                  <td className="whitespace-nowrap tabular-nums text-muted-foreground">{timeAgo(r.lastRunAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </LedgerCard>
  );
}

/** The job's detail: why it is classified as it is, and the auto-retry approval. */
export function JobDetail({ row, canWrite }: { row: CiJobRow; canWrite: boolean }) {
  const setPolicy = useSetCiPolicy();
  const enabled = row.autoRetry?.enabled ?? false;
  const suggest = row.health === "flaky" || row.health === "possible_flake";
  const toggle = async (next: boolean) => {
    try {
      await setPolicy.mutateAsync({ projectId: row.projectId, jobId: row.jobId, autoRetry: next, maxRetries: 1 });
      toast.success(next ? `${row.jobName} will be retried automatically when it is the only thing that failed` : "Auto-retry removed");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save");
    }
  };
  return (
    <div className="space-y-4 p-4 text-sm">
      <div className="flex items-center gap-2">
        <HealthChip health={row.health} />
        <TrendDots trend={row.trend} />
      </div>
      <ul className="space-y-1.5">
        {row.reasons.map((r) => (
          <li key={r} className="flex gap-2 text-muted-foreground">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-fg-subtle" />
            {r}
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        {[
          ["Executions", row.executions],
          ["Failures", `${row.failures} (${fmtPct(row.failureRate)})`],
          ["Failed then passed", row.failedThenPassed],
          ["Passed on step retry", row.passedOnRetry],
          ["Median", fmtMs(row.medianDurationMs)],
          ["Previous median", fmtMs(row.previousMedianDurationMs)],
          ["p95", fmtMs(row.p95DurationMs)],
          ["Median queue", fmtMs(row.medianQueueMs)],
        ].map(([k, v]) => (
          <div key={String(k)}>
            <dt className="text-fg-subtle">{k}</dt>
            <dd className="tabular-nums text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3">
        <div className="flex items-center gap-2 font-medium text-foreground">
          <RotateCcw className="size-4" /> Automatic retry
        </div>
        <p className="text-xs text-muted-foreground">
          When this job is the only thing that failed, start one new build of the same commit. Never for a job that
          deploys, pushes, publishes, gates or generates load, and never after something already shipped in that build.
          The workspace switch in Settings must be on too.
        </p>
        {suggest && !enabled && (
          <Notice tone="warn">The evidence says this job is {HEALTH_META[row.health].label}. A retry hides the flake — fix it if you can.</Notice>
        )}
        <Button
          size="sm"
          variant={enabled ? "outline" : "default"}
          disabled={!canWrite || setPolicy.isPending}
          onClick={() => toggle(!enabled)}
        >
          {enabled ? "Stop retrying automatically" : "Approve automatic retry"}
        </Button>
      </div>
      <div className="-mx-4">
        <JobActions row={row} canWrite={canWrite} />
      </div>
    </div>
  );
}
