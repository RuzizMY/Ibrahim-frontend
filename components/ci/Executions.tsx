"use client";

// docs/CI.md — job executions: every job that ran to an end, newest first, and
// the detail of one — its steps as bars against the slowest step, the tests it
// reported, where it ran, and the run's summary in sentences.

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GitBranch,
  GitCommitHorizontal,
  Inbox,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { EmptyState, LedgerCard, ListSelect, ListToolbar, Notice, Pill, StatusDot, StatusPill, ledgerRow, TableSkeleton, Skeleton } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { useCiExecutions, useCiRun } from "@/hooks/api/useCi";
import type { CiExecution, CiExecutionsQuery, CiWindowQuery } from "@/lib/api/endpoints/ci";
import { cn } from "@/lib/utils";
import { RunSummaryCard } from "./RunSummaryCard";
import { ShipVerdictCard } from "./ShipVerdictCard";
import { BuildCostCard } from "./BuildCostCard";
import { fmtMs, timeAgo } from "./shared";

const PAGE = 50;

function ExecIcon({ e }: { e: Pick<CiExecution, "status" | "flaky"> }) {
  if (e.flaky) return <AlertTriangle className="size-4 text-warn" aria-label="flaky" />;
  if (e.status === "success") return <CheckCircle2 className="size-4 text-ok" aria-label="success" />;
  if (e.status === "error") return <XCircle className="size-4 text-error" aria-label="failed" />;
  return <Ban className="size-4 text-fg-subtle" aria-label="canceled" />;
}

const FLAKY_LABEL = {
  passed_on_retry: "passed on retry",
  failed_then_passed: "failed, then passed",
} as const;

export function ExecutionsTable({
  q,
  jobId,
  runner,
  onOpen,
}: {
  q: CiWindowQuery;
  jobId?: string;
  runner?: string;
  onOpen: (e: CiExecution) => void;
}) {
  const [status, setStatus] = useState("all");
  const [flaky, setFlaky] = useState("all");
  const [offset, setOffset] = useState(0);
  const query: CiExecutionsQuery = {
    ...q,
    jobId,
    runner,
    status: status === "all" ? undefined : (status as CiExecution["status"]),
    flaky: flaky === "all" ? undefined : (flaky as "true" | "false"),
    limit: PAGE,
    offset,
  };
  const { data, isLoading, error } = useCiExecutions(query);
  const total = data?.total ?? 0;

  return (
    <LedgerCard
      title={`${total.toLocaleString()} executions`}
      description={jobId ? `Job ${jobId}` : runner ? `On ${runner}` : "Every job that ran to an end"}
      toolbar={
        <>
          <ListToolbar
            status={{
              options: [
                { value: "all", label: "All" },
                { value: "success", label: "Passed" },
                { value: "error", label: "Failed" },
                { value: "canceled", label: "Canceled" },
              ],
              value: status,
              onChange: (v) => {
                setStatus(v);
                setOffset(0);
              },
            }}
            narrowed={status !== "all" || flaky !== "all"}
            onClear={() => {
              setStatus("all");
              setFlaky("all");
              setOffset(0);
            }}
          >
            <ListSelect
              value={flaky}
              onChange={(v) => {
                setFlaky(v);
                setOffset(0);
              }}
              options={[
                { value: "true", label: "Flaky evidence" },
                { value: "false", label: "No flaky evidence" },
              ]}
              allLabel="Any flakiness"
              label="Flaky"
            />
            <div className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
              {total > 0 && `${offset + 1}–${Math.min(offset + PAGE, total)} of ${total}`}
              <Button variant="ghost" size="icon-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))} aria-label="Previous page">
                <ChevronLeft />
              </Button>
              <Button variant="ghost" size="icon-sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)} aria-label="Next page">
                <ChevronRight />
              </Button>
            </div>
          </ListToolbar>
        </>
      }
    >
      {error ? (
        <Notice tone="error" className="m-3">Could not load executions: {(error as Error).message}</Notice>
      ) : isLoading ? (
        <TableSkeleton rows={6} columns={5} />
      ) : (data?.items.length ?? 0) === 0 ? (
        <EmptyState icon={<Inbox />} title="No executions" description="Nothing matches in this window." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-[13px]">
            <thead>
              <tr className="[&>th]:h-10 [&>th]:border-b [&>th]:border-border [&>th]:px-4 [&>th]:text-left [&>th]:font-normal [&>th]:text-muted-foreground">
                <th>Started</th>
                <th>Job</th>
                <th>Build</th>
                <th>Commit</th>
                <th>Runner</th>
                <th>Queue</th>
                <th>Duration</th>
                <th>Tests</th>
              </tr>
            </thead>
            <tbody>
              {data!.items.map((e) => (
                <tr key={`${e.runId}:${e.jobId}`} className={cn(ledgerRow, "cursor-pointer")} onClick={() => onOpen(e)}>
                  <td className="whitespace-nowrap">
                    <span className="inline-flex items-center gap-2">
                      <ExecIcon e={e} />
                      <span className="tabular-nums text-muted-foreground">{new Date(e.startedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                    </span>
                  </td>
                  <td className="max-w-[200px]">
                    <div className="truncate font-medium">{e.jobName}</div>
                    {e.flaky && <div className="text-xs text-warn">{FLAKY_LABEL[e.flaky]}</div>}
                  </td>
                  <td className="whitespace-nowrap text-muted-foreground">
                    #{e.runNumber}
                    {e.applicationName || e.projectName ? <span className="ml-1.5 text-xs">{e.applicationName ?? e.projectName}</span> : null}
                  </td>
                  <td className="whitespace-nowrap text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <GitBranch className="size-3.5" />
                      {e.branch ?? "—"}
                    </span>
                    <span className="ml-2 font-mono text-xs">{e.shortSha}</span>
                  </td>
                  <td>{e.runner ? <Pill className="font-normal">{e.runner.label}</Pill> : <span className="text-fg-subtle">—</span>}</td>
                  <td className="tabular-nums">{fmtMs(e.queueMs)}</td>
                  <td className="tabular-nums">{fmtMs(e.durationMs)}</td>
                  <td className="whitespace-nowrap tabular-nums">
                    {e.tests ? (
                      <span>
                        <span className="text-ok">{e.tests.passed}</span>
                        {e.tests.failed > 0 && <span className="text-error"> / {e.tests.failed} failed</span>}
                      </span>
                    ) : (
                      <span className="text-fg-subtle">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </LedgerCard>
  );
}

interface StepRow {
  name: string;
  status: string;
  startedAt?: string;
  finishedAt?: string;
  attempts?: number;
  tolerated?: boolean;
  tests?: { total: number; passed: number; failed: number; skipped: number; durationMs: number };
}

const stepMs = (s: StepRow) =>
  s.startedAt && s.finishedAt ? Math.max(0, new Date(s.finishedAt).getTime() - new Date(s.startedAt).getTime()) : null;

const STEP_TONE: Record<string, "ok" | "error" | "neutral" | "warn" | "deploy"> = {
  success: "ok",
  error: "error",
  canceled: "neutral",
  skipped: "neutral",
  running: "deploy",
  queued: "neutral",
};

/** One execution — the screen behind a row (right-hand drawer). */
export function ExecutionDetail({ e }: { e: CiExecution }) {
  const runQ = useCiRun(e.runId);
  const job = ((runQ.data?.jobs ?? []) as { id: string; steps?: StepRow[] }[]).find((j) => j.id === e.jobId);
  const steps = job?.steps ?? [];
  const longest = Math.max(1, ...steps.map((s) => stepMs(s) ?? 0));
  const tone = e.status === "success" ? "ok" : e.status === "error" ? "error" : "neutral";

  return (
    <div className="space-y-4 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={tone}>{e.status === "success" ? "success" : e.status === "error" ? "failure" : "canceled"}</StatusPill>
        {e.flaky && <StatusPill status="warn">{FLAKY_LABEL[e.flaky]}</StatusPill>}
        <span className="ml-auto inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
          <Clock className="size-3.5" /> {fmtMs(e.durationMs)} · {timeAgo(e.finishedAt)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border bg-elev-2 px-3 py-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <GitBranch className="size-3.5" /> {e.branch ?? "—"}
        </span>
        <span className="inline-flex items-center gap-1 font-mono">
          <GitCommitHorizontal className="size-3.5" /> {e.shortSha ?? "—"}
        </span>
        {e.applicationId ? (
          <Link href={`/apps/${e.applicationId}/pipeline`} className="text-info hover:underline">
            Build #{e.runNumber}
          </Link>
        ) : (
          <span>Build #{e.runNumber}</span>
        )}
        {e.runner && <Pill className="font-normal">{e.runner.label}</Pill>}
        {e.runner && <span title={e.runner.worker ? `worker ${e.runner.worker}` : undefined}>on {e.runner.host}</span>}
        <span>queued {fmtMs(e.queueMs)}</span>
      </div>

      <div className="space-y-1.5">
        {runQ.isLoading && <Skeleton className="h-32 rounded-lg" />}
        {steps.map((s, i) => {
          const d = stepMs(s);
          return (
            <div key={i} className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5">
              <StatusDot status={STEP_TONE[s.status] ?? "neutral"} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-foreground">{s.name}</div>
                <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  {(s.attempts ?? 1) > 1 && (
                    <span className="inline-flex items-center gap-1 text-warn">
                      <RotateCcw className="size-3" /> {s.attempts} attempts
                    </span>
                  )}
                  {s.tolerated && <span className="text-warn">failed, allowed to continue</span>}
                  {s.tests && (
                    <>
                      <span className="text-ok">{s.tests.passed} passed</span>
                      {s.tests.skipped > 0 && <span>{s.tests.skipped} skipped</span>}
                      {s.tests.failed > 0 && <span className="text-error">{s.tests.failed} failed</span>}
                    </>
                  )}
                </div>
              </div>
              {d != null && (
                <>
                  <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-muted sm:block">
                    <div className="h-full rounded-full bg-info" style={{ width: `${Math.max(3, (d / longest) * 100)}%` }} />
                  </div>
                  <span className="w-16 text-right text-xs tabular-nums text-muted-foreground">{fmtMs(d)}</span>
                </>
              )}
            </div>
          );
        })}
        {!runQ.isLoading && steps.length === 0 && <p className="text-xs text-muted-foreground">This build did not record its steps.</p>}
      </div>

      <ShipVerdictCard runId={e.runId} />
      <BuildCostCard runId={e.runId} />
      <RunSummaryCard runId={e.runId} />
    </div>
  );
}
