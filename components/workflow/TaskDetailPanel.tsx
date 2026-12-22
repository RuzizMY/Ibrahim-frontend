"use client";

// WORKFLOW_DAG W2 — everything about one task in a run: its attempts, its output,
// its own log slice, how long it usually takes, and the three interventions
// (retry from here · skip · mark success).
//
// "Debugging a failed run never requires ES/S3 access" is the phase's done-when;
// this panel is where that promise is kept.

import { useState } from "react";
import { CheckCheck, Grid3x3, MinusCircle, RotateCcw, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/ui/json-viewer";
import { FilterChips, Meta, PanelHeader, Pill, StatusPill, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useRetryTask, useSetTaskState, useTaskHistory, useTaskLogs } from "@/hooks/api/useWorkflows";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { DatasetPreview } from "./DatasetPreview";
import { MappedGrid } from "./MappedGrid";
import { formatDuration } from "./run-format";
import { TASK_STATUS_ICON, statusWord, taskTone } from "./RunDag";
import type { DataRef, TaskHistoryEntry, TaskRunStatus, TaskSpec, WorkflowTaskRun } from "@/lib/api/endpoints/workflows";

/**
 * W3 — a task output past the inline cap lives in object storage. The row keeps
 * the ref in `output_ref`; older rows carry it inside `output` as a `__dataref`
 * envelope, so both are accepted here.
 */
function outputRefOf(attempt: WorkflowTaskRun | undefined): DataRef | null {
  if (!attempt) return null;
  if (attempt.outputRef?.uri) return attempt.outputRef;
  const value = attempt.output as { __dataref?: DataRef } | null | undefined;
  return value && typeof value === "object" && value.__dataref?.uri ? value.__dataref : null;
}

/**
 * Duration history as bars, newest right. The current run's bar is highlighted and
 * anything past twice the median is warn — that ratio is the whole reason to draw
 * this rather than print a number.
 */
function DurationSparkline({ history, currentRunId }: { history: TaskHistoryEntry[]; currentRunId: string }) {
  const entries = [...history].reverse().filter((h) => h.durationMs !== null);
  if (entries.length < 2) {
    return <p className="text-[11px] text-fg-subtle">Not enough history yet.</p>;
  }
  const durations = entries.map((e) => e.durationMs ?? 0);
  const max = Math.max(...durations, 1);
  const sorted = [...durations].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;

  return (
    <div className="space-y-1.5">
      <div className="flex h-12 items-end gap-[3px] border-b border-border">
        {entries.map((e) => {
          const d = e.durationMs ?? 0;
          const slow = median > 0 && d > median * 2;
          return (
            <div
              key={e.id}
              title={`${e.status} · ${formatDuration(d)} · ${new Date(e.createdAt).toLocaleString()}`}
              style={{ height: `${Math.max(6, (d / max) * 100)}%` }}
              className={cn(
                "min-w-[3px] flex-1 rounded-t-[2px]",
                e.runId === currentRunId
                  ? "bg-primary"
                  : e.status === "error"
                    ? "bg-error/70"
                    : slow
                      ? "bg-warn/70"
                      : "bg-fg-subtle/40",
              )}
            />
          );
        })}
      </div>
      <p className="tabular-nums text-[11px] text-fg-subtle">
        Median {formatDuration(median)} over {entries.length} attempts · slowest {formatDuration(max)}
      </p>
    </div>
  );
}

export function TaskDetailPanel({
  workflowId,
  runId,
  task,
  status,
  attempts,
  runActive,
  onOpenRun,
}: {
  workflowId: string;
  runId: string;
  task: TaskSpec;
  status: TaskRunStatus;
  /** every attempt of this task in this run, oldest first */
  attempts: WorkflowTaskRun[];
  runActive: boolean;
  onOpenRun: (runId: string) => void;
}) {
  const mapped = Boolean(task.mapOver);
  const [tab, setTab] = useState<"logs" | "output" | "instances">(mapped ? "instances" : "logs");
  const logs = useTaskLogs(workflowId, runId, task.id);
  const history = useTaskHistory(workflowId, task.id);
  const retryTask = useRetryTask();
  const setState = useSetTaskState();

  const latest = attempts[attempts.length - 1];
  const outputRef = outputRefOf(latest);
  const manual = (latest?.executor as { kind?: string; by?: string } | null)?.kind === "manual";
  const busy = retryTask.isPending || setState.isPending;

  async function handleRetry() {
    if (
      !(await confirmAction({
        title: `Retry from "${task.name}"?`,
        description: "A new run starts from this task and runs everything downstream of it again.",
        confirmLabel: "Retry from here",
      }))
    )
      return;
    try {
      const res = await retryTask.mutateAsync({ id: workflowId, runId, taskId: task.id });
      toast.success(`Re-running from "${task.id}"`);
      onOpenRun(res.runId);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to retry task");
    }
  }

  async function handleState(state: "skip" | "mark-success") {
    const skip = state === "skip";
    if (
      !(await confirmAction({
        title: skip ? `Skip "${task.name}"?` : `Mark "${task.name}" as succeeded?`,
        description: skip
          ? "The task is recorded as skipped and the tasks downstream of it carry on as if it was skipped."
          : "The task is recorded as a success and the tasks downstream of it run as if it succeeded.",
        confirmLabel: skip ? "Skip task" : "Mark success",
      }))
    )
      return;
    try {
      const res = await setState.mutateAsync({ id: workflowId, runId, taskId: task.id, state });
      toast.success(
        state === "skip" ? `Task marked skipped — run is ${res.runStatus}` : `Task marked success — run is ${res.runStatus}`,
      );
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to set task state");
    }
  }

  const tone = taskTone(status);

  return (
    <div className="text-[13px]">
      <div className="space-y-3 p-3 sm:p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {TASK_STATUS_ICON[status] ?? TASK_STATUS_ICON.pending}
              <h3 className="truncate text-sm font-semibold">{task.name}</h3>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StatusPill status={tone}>{statusWord(status)}</StatusPill>
              <Pill className="py-0 text-[11px] leading-5">{task.id}</Pill>
              {manual && <StatusPill status="info">set by hand</StatusPill>}
              {task.executor && task.executor.kind !== "inline" && (
                <Pill className="py-0 text-[11px] leading-5">
                  {task.executor.kind === "node"
                    ? `node ${task.executor.roleTag ?? task.executor.nodeId?.slice(0, 8) ?? ""}`
                    : task.executor.kind}
                </Pill>
              )}
              {task.pool && <Pill className="py-0 text-[11px] leading-5">pool {task.pool}</Pill>}
              {outputRef && <Pill className="py-0 text-[11px] leading-5">output in storage</Pill>}
              {latest?.reusedFromRunId && (
                <button
                  className="text-[11px] text-primary hover:underline"
                  onClick={() => onOpenRun(latest.reusedFromRunId!)}
                >
                  reused from prior run
                </button>
              )}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-sm font-semibold tabular-nums text-foreground">{formatDuration(latest?.durationMs)}</p>
            <p className="tabular-nums text-[11px] text-fg-subtle">
              {attempts.length} attempt{attempts.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        {latest?.error && (
          <p className="break-words rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">{latest.error}</p>
        )}

        {/* interventions — disabled while the scheduler still owns the run */}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={runActive || busy} onClick={handleRetry}>
            <RotateCcw className="size-3.5" />
            Retry from here
          </Button>
          <Button variant="outline" size="sm" disabled={runActive || busy} onClick={() => handleState("mark-success")}>
            <CheckCheck className="size-3.5" />
            Mark success
          </Button>
          <Button variant="outline" size="sm" disabled={runActive || busy} onClick={() => handleState("skip")}>
            <MinusCircle className="size-3.5" />
            Skip
          </Button>
        </div>
        {runActive && (
          <p className="text-[11px] text-fg-subtle">
            The run is still active — cancel it before setting a task state by hand.
          </p>
        )}
      </div>

      <div className="space-y-3 border-t border-border p-3 sm:p-4">
        <PanelHeader title="Duration history" meta="newest right" />
        <DurationSparkline history={history.data?.items ?? []} currentRunId={runId} />
      </div>

      <FilterChips
        className="border-t"
        value={tab}
        onChange={setTab}
        options={[
          {
            value: "logs",
            label: (
              <>
                <Terminal className="size-3" />
                Log
              </>
            ),
          },
          { value: "output", label: "Output" },
          ...(mapped
            ? [
                {
                  value: "instances" as const,
                  label: (
                    <>
                      <Grid3x3 className="size-3" />
                      Instances
                    </>
                  ),
                },
              ]
            : []),
        ]}
      />

      <div className="p-3 sm:p-4">
        {tab === "instances" ? (
          <MappedGrid workflowId={workflowId} runId={runId} taskId={task.id} live={runActive} />
        ) : tab === "logs" ? (
          logs.isLoading ? (
            <p className="text-xs text-fg-subtle">Loading log…</p>
          ) : (logs.data?.items.length ?? 0) === 0 ? (
            <p className="text-xs text-muted-foreground">This task emitted no log lines.</p>
          ) : (
            <div className="max-h-72 space-y-0.5 overflow-y-auto rounded-md border border-border bg-elev-2 p-2.5 font-mono text-[11px] leading-5">
              {logs.data!.items.map((line, i) => (
                <div key={`${line.ts}-${i}`} className="flex gap-2">
                  <span className="shrink-0 tabular-nums text-fg-subtle">
                    {new Date(line.ts).toLocaleTimeString()}
                  </span>
                  <span
                    className={cn(
                      "break-all text-foreground",
                      line.stream === "stderr" && "text-error",
                      line.stream === "system" && "text-fg-subtle",
                    )}
                  >
                    {line.line}
                  </span>
                </div>
              ))}
            </div>
          )
        ) : outputRef ? (
          <DatasetPreview dataRef={outputRef} />
        ) : latest?.output === null || latest?.output === undefined ? (
          <p className="text-xs text-muted-foreground">
            This task stored no output{status === "skipped" ? " — it was skipped" : ""}.
          </p>
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-md border border-border bg-elev-2 p-2.5 text-xs">
            <JsonViewer data={latest.output} />
          </div>
        )}
      </div>

      {attempts.length > 1 && (
        <div className="space-y-2 border-t border-border p-3 sm:p-4">
          <PanelHeader title="Attempts" meta={attempts.length} />
          <ul className="-mx-1 divide-y divide-border">
            {attempts.map((a) => (
              <li key={a.id} className="flex h-9 items-center gap-3 px-1 text-xs">
                <span className="w-6 shrink-0 tabular-nums text-fg-subtle">#{a.attempt}</span>
                <StatusPill status={taskTone(a.status)} className="w-[74px] justify-center">
                  {statusWord(a.status)}
                </StatusPill>
                <span className="w-14 shrink-0 tabular-nums text-muted-foreground">
                  {formatDuration(a.durationMs)}
                </span>
                <Meta className="min-w-0 truncate" parts={[a.error ?? ""]} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
