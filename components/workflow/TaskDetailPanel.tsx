"use client";

// WORKFLOW_DAG W2 — everything about one task in a run: its attempts, its output,
// its own log slice, how long it usually takes, and the three interventions
// (retry from here · skip · mark success).
//
// "Debugging a failed run never requires ES/S3 access" is the phase's done-when;
// this panel is where that promise is kept.

import { useState } from "react";
import { CheckCheck, Grid3x3, MinusCircle, RotateCcw, Terminal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Separator } from "@/components/ui/separator";
import { toast } from "@/components/api/toast";
import { useRetryTask, useSetTaskState, useTaskHistory, useTaskLogs } from "@/hooks/api/useWorkflows";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { DatasetPreview } from "./DatasetPreview";
import { MappedGrid } from "./MappedGrid";
import { RUN_STATUS_STYLE, formatDuration } from "./run-format";
import { TASK_STATUS_ICON } from "./RunDag";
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
 * anything past twice the median is amber — that ratio is the whole reason to draw
 * this rather than print a number.
 */
function DurationSparkline({ history, currentRunId }: { history: TaskHistoryEntry[]; currentRunId: string }) {
  const entries = [...history].reverse().filter((h) => h.durationMs !== null);
  if (entries.length < 2) {
    return <p className="text-[11px] text-muted-foreground">Not enough history yet.</p>;
  }
  const durations = entries.map((e) => e.durationMs ?? 0);
  const max = Math.max(...durations, 1);
  const sorted = [...durations].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;

  return (
    <div className="space-y-1.5">
      <div className="flex items-end gap-0.5 h-12">
        {entries.map((e) => {
          const d = e.durationMs ?? 0;
          const slow = median > 0 && d > median * 2;
          return (
            <div
              key={e.id}
              title={`${e.status} · ${formatDuration(d)} · ${new Date(e.createdAt).toLocaleString()}`}
              style={{ height: `${Math.max(6, (d / max) * 100)}%` }}
              className={cn(
                "flex-1 min-w-[3px] rounded-t-sm",
                e.runId === currentRunId
                  ? "bg-primary"
                  : e.status === "error"
                    ? "bg-destructive/70"
                    : slow
                      ? "bg-amber-500/80"
                      : "bg-muted-foreground/40",
              )}
            />
          );
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">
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
    try {
      const res = await retryTask.mutateAsync({ id: workflowId, runId, taskId: task.id });
      toast.success(`Re-running from "${task.id}"`);
      onOpenRun(res.runId);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to retry task");
    }
  }

  async function handleState(state: "skip" | "mark-success") {
    try {
      const res = await setState.mutateAsync({ id: workflowId, runId, taskId: task.id, state });
      toast.success(
        state === "skip" ? `Task marked skipped — run is ${res.runStatus}` : `Task marked success — run is ${res.runStatus}`,
      );
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to set task state");
    }
  }

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {TASK_STATUS_ICON[status] ?? TASK_STATUS_ICON.pending}
            <h3 className="text-sm font-semibold truncate">{task.name}</h3>
          </div>
          <div className="mt-1 flex items-center gap-1.5 flex-wrap">
            <Badge variant="outline" className="font-mono text-[10px]">
              {task.id}
            </Badge>
            <Badge variant="outline" className={cn("text-[10px]", RUN_STATUS_STYLE[status] ?? "border-border")}>
              {status}
            </Badge>
            {manual && (
              <Badge variant="outline" className="border-primary text-primary text-[10px]">
                set by hand
              </Badge>
            )}
            {task.executor && task.executor.kind !== "inline" && (
              <Badge variant="outline" className="border-violet-500 text-violet-500 text-[10px]">
                {task.executor.kind === "node"
                  ? `node ${task.executor.roleTag ?? task.executor.nodeId?.slice(0, 8) ?? ""}`
                  : task.executor.kind}
              </Badge>
            )}
            {task.pool && (
              <Badge variant="outline" className="text-[10px]">
                pool {task.pool}
              </Badge>
            )}
            {outputRef && (
              <Badge variant="outline" className="border-sky-500 text-sky-500 text-[10px]">
                output in storage
              </Badge>
            )}
            {latest?.reusedFromRunId && (
              <button
                className="text-[10px] text-sky-500 underline"
                onClick={() => onOpenRun(latest.reusedFromRunId!)}
              >
                reused from prior run
              </button>
            )}
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="text-sm font-mono">{formatDuration(latest?.durationMs)}</p>
          <p className="text-[10px] text-muted-foreground">
            {attempts.length} attempt{attempts.length === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      {latest?.error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive font-mono break-words">
          {latest.error}
        </p>
      )}

      {/* interventions — disabled while the scheduler still owns the run */}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={runActive || busy} onClick={handleRetry}>
          <RotateCcw className="mr-2 h-3.5 w-3.5" />
          Retry from here
        </Button>
        <Button variant="outline" size="sm" disabled={runActive || busy} onClick={() => handleState("mark-success")}>
          <CheckCheck className="mr-2 h-3.5 w-3.5" />
          Mark success
        </Button>
        <Button variant="outline" size="sm" disabled={runActive || busy} onClick={() => handleState("skip")}>
          <MinusCircle className="mr-2 h-3.5 w-3.5" />
          Skip
        </Button>
      </div>
      {runActive && (
        <p className="text-[11px] text-muted-foreground">
          The run is still active — cancel it before setting a task state by hand.
        </p>
      )}

      <Separator />

      <div className="space-y-2">
        <p className="text-xs font-medium">Duration history</p>
        <DurationSparkline history={history.data?.items ?? []} currentRunId={runId} />
      </div>

      <Separator />

      <div className="flex items-center gap-2">
        <Button
          variant={tab === "logs" ? "default" : "ghost"}
          size="sm"
          className="h-7"
          onClick={() => setTab("logs")}
        >
          <Terminal className="mr-2 h-3.5 w-3.5" />
          Log
        </Button>
        <Button
          variant={tab === "output" ? "default" : "ghost"}
          size="sm"
          className="h-7"
          onClick={() => setTab("output")}
        >
          Output
        </Button>
        {mapped && (
          <Button
            variant={tab === "instances" ? "default" : "ghost"}
            size="sm"
            className="h-7"
            onClick={() => setTab("instances")}
          >
            <Grid3x3 className="mr-2 h-3.5 w-3.5" />
            Instances
          </Button>
        )}
      </div>

      {tab === "instances" ? (
        <MappedGrid workflowId={workflowId} runId={runId} taskId={task.id} live={runActive} />
      ) : tab === "logs" ? (
        logs.isLoading ? (
          <p className="text-xs text-muted-foreground">Loading log…</p>
        ) : (logs.data?.items.length ?? 0) === 0 ? (
          <p className="text-xs text-muted-foreground">This task emitted no log lines.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-md border border-border bg-muted/30 p-2 font-mono text-[11px] space-y-0.5">
            {logs.data!.items.map((line, i) => (
              <div key={`${line.ts}-${i}`} className="flex gap-2">
                <span className="text-muted-foreground shrink-0">
                  {new Date(line.ts).toLocaleTimeString()}
                </span>
                <span
                  className={cn(
                    "break-all",
                    line.stream === "stderr" && "text-destructive",
                    line.stream === "system" && "text-muted-foreground",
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
        <div className="max-h-72 overflow-y-auto rounded-md border border-border bg-muted/30 p-2 text-xs">
          <JsonViewer data={latest.output} />
        </div>
      )}

      {attempts.length > 1 && (
        <>
          <Separator />
          <div className="space-y-1">
            <p className="text-xs font-medium">Attempts</p>
            {attempts.map((a) => (
              <div key={a.id} className="flex items-center gap-2 text-[11px] font-mono text-muted-foreground">
                <span className="w-6">#{a.attempt}</span>
                <span className={cn("w-20", a.status === "error" && "text-destructive")}>{a.status}</span>
                <span className="w-16">{formatDuration(a.durationMs)}</span>
                <span className="truncate">{a.error ?? ""}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
