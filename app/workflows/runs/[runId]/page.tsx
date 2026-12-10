"use client";

// WORKFLOW_DAG W0/W1/W2 — run detail.
//
// W0 gave it status, log and output; W1 the graph and resume; W2 makes the graph
// live (SSE recolours it), adds the Gantt, and puts every per-task answer —
// log slice, output, duration history, retry/skip/mark-success — one click away.

import { use, useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  CalendarRange,
  ChevronRight,
  CornerLeftUp,
  Layers,
  RotateCcw,
  Stethoscope,
  Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { JsonViewer } from "@/components/ui/json-viewer";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  EmptyState,
  Frame,
  KpiRow,
  KpiTile,
  LiveIndicator,
  Meta,
  Pill,
  StatusPill,
  confirmAction,
} from "@/components/ops";
import {
  useCancelWorkflowRun,
  useRetryWorkflowRun,
  useRunLogLines,
  useWorkflowRun,
  useWorkflowRunStream,
} from "@/hooks/api/useWorkflows";
import { isApiError } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import { formatDuration } from "@/components/workflow/run-format";
import { RunDag, statusWord, taskTone } from "@/components/workflow/RunDag";
import { RunGantt } from "@/components/workflow/RunGantt";
import { TaskDetailPanel } from "@/components/workflow/TaskDetailPanel";
import { RepairWorkflowDialog } from "@/components/workflow/RepairWorkflowDialog";
import type {
  RunLogLine,
  RunStep,
  TaskRunStatus,
  TaskSpec,
  WorkflowTaskRun,
} from "@/lib/api/endpoints/workflows";

/** Latest attempt per task — what the graph and the Gantt label with. */
function latestAttempts(taskRuns: WorkflowTaskRun[]): Map<string, WorkflowTaskRun> {
  const out = new Map<string, WorkflowTaskRun>();
  for (const tr of taskRuns) {
    const prev = out.get(tr.taskId);
    if (!prev || tr.attempt >= prev.attempt) out.set(tr.taskId, tr);
  }
  return out;
}

export default function WorkflowRunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = use(params);
  const router = useRouter();
  const q = useWorkflowRun(runId);
  const run = q.data;
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const ws = workspace?.slug ?? "workspace";
  const shortId = runId.slice(0, 8);

  const [liveLogs, setLiveLogs] = useState<RunLogLine[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const seen = useRef(new Set<string>());

  // The durable log comes from the archive/stream endpoint; SSE only adds the tail.
  const stored = useRunLogLines(run?.workflowId, runId, !!run);
  const appendLog = useCallback((line: RunLogLine) => {
    const key = `${line.ts}|${line.line}`;
    if (seen.current.has(key)) return;
    seen.current.add(key);
    setLiveLogs((prev) => [...prev, line]);
  }, []);
  useWorkflowRunStream(runId, !!run, appendLog);

  const cancelM = useCancelWorkflowRun();
  const retryM = useRetryWorkflowRun();
  const [repairing, setRepairing] = useState(false);

  const tasks = useMemo<TaskSpec[]>(() => run?.tasks ?? [], [run?.tasks]);
  const taskRuns = useMemo(() => run?.taskRuns ?? [], [run?.taskRuns]);
  const attempts = useMemo(() => latestAttempts(taskRuns), [taskRuns]);
  const steps = useMemo(() => new Map((run?.steps ?? []).map((s: RunStep) => [s.name, s])), [run?.steps]);

  const statusOf = useCallback(
    (taskId: string): TaskRunStatus =>
      attempts.get(taskId)?.status ?? (steps.get(taskId)?.status as TaskRunStatus) ?? "pending",
    [attempts, steps],
  );
  const attemptOf = useCallback((taskId: string) => attempts.get(taskId), [attempts]);

  const active = run?.status === "running" || run?.status === "queued";
  const selectedTask = tasks.find((t) => t.id === selectedTaskId) ?? null;
  const selectedAttempts = useMemo(
    () =>
      taskRuns
        .filter((tr) => tr.taskId === selectedTaskId)
        .sort((a, b) => a.attempt - b.attempt),
    [taskRuns, selectedTaskId],
  );

  const okCount = tasks.filter((t) => statusOf(t.id) === "success").length;
  const failedCount = tasks.filter((t) => statusOf(t.id) === "error").length;
  const taskRows =
    tasks.length > 0
      ? tasks.map((t) => ({ id: t.id, name: t.name }))
      : (run?.steps ?? []).map((s: RunStep) => ({ id: s.name, name: s.name }));

  // stored lines first, live tail appended and de-duplicated against them
  const allLogs = useMemo(() => {
    const base = stored.data?.items ?? [];
    const keys = new Set(base.map((l) => `${l.ts}|${l.line}`));
    return [...base, ...liveLogs.filter((l) => !keys.has(`${l.ts}|${l.line}`))];
  }, [stored.data, liveLogs]);

  async function handleCancel() {
    if (!run) return;
    if (
      !(await confirmAction({
        title: `Cancel this run of ${run.workflowName ?? "the workflow"}?`,
        description: "Tasks still running are stopped and the ones not started yet never run.",
        confirmLabel: "Cancel run",
        tone: "danger",
      }))
    )
      return;
    try {
      await cancelM.mutateAsync({ id: run.workflowId, runId });
      toast.success("Cancel requested");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to cancel run");
    }
  }

  async function handleRetryFailed() {
    if (!run) return;
    if (
      !(await confirmAction({
        title: `Retry the failed tasks of ${run.workflowName ?? "this run"}?`,
        description: "A new run starts that re-runs the failed tasks and everything downstream of them.",
        confirmLabel: "Retry failed tasks",
      }))
    )
      return;
    try {
      const res = await retryM.mutateAsync({ id: run.workflowId, runId });
      toast.success("Re-running failed tasks");
      router.push(`/workflows/runs/${res.runId}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to retry run");
    }
  }

  return (
    <div className="flex h-full flex-1 flex-col space-y-4 overflow-y-auto p-3 sm:p-4">
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
        {run && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <Link
                  href="/workflows"
                  className="mb-2 inline-flex items-center gap-1 text-[11px] text-fg-subtle transition-colors hover:text-foreground"
                >
                  <ArrowLeft className="size-3" />
                  All workflows
                </Link>
                <div>
                </div>
                <h1 className="mt-1.5 truncate text-2xl font-semibold tracking-tight">
                  {run.workflowName ?? "Workflow run"}
                </h1>
                <p className="mt-1 truncate text-[13px] tabular-nums text-muted-foreground">{run.id}</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <StatusPill status={taskTone(run.status)}>{statusWord(run.status)}</StatusPill>
                  <Pill className="py-0 text-[11px] leading-5">{run.trigger}</Pill>
                  {run.workflowVersion && (
                    <Pill className="py-0 text-[11px] leading-5 tabular-nums">v{run.workflowVersion}</Pill>
                  )}
                  {/* W6 — late is a separate fact from failed: a run can be
                      successful and still have missed the window it was for */}
                  {run.slaBreached && <StatusPill status="warn">SLA missed</StatusPill>}
                  {active && <LiveIndicator status="deploy" className="ml-1" />}
                </div>
                {/* W6 lineage: what window this run was for, and who called it */}
                {(run.interval || run.parentRunId || run.backfillId) && (
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-fg-subtle">
                    {run.interval && (
                      <span className="flex items-center gap-1 tabular-nums">
                        <CalendarRange className="size-3" />
                        {run.interval.start.slice(0, 16).replace("T", " ")}
                        <span className="text-fg-subtle"> → </span>
                        {run.interval.end.slice(0, 16).replace("T", " ")}
                      </span>
                    )}
                    {run.parentRunId && (
                      <button
                        className="flex items-center gap-1 transition-colors hover:text-foreground"
                        onClick={() => router.push(`/workflows/runs/${run.parentRunId}`)}
                      >
                        <CornerLeftUp className="size-3" />
                        called by {run.parentTaskId ?? "a parent run"}
                      </button>
                    )}
                    {run.backfillId && (
                      <span className="flex items-center gap-1">
                        <Layers className="size-3" />
                        part of a backfill
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {active ? (
                  <Button variant="outline" size="sm" disabled={cancelM.isPending} onClick={handleCancel}>
                    <Ban className="size-3.5" />
                    Cancel
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" disabled={retryM.isPending} onClick={handleRetryFailed}>
                    <RotateCcw className="size-3.5" />
                    Retry failed tasks
                  </Button>
                )}
                {run.status === "error" && (
                  <Button variant="outline" size="sm" onClick={() => setRepairing(true)}>
                    <Stethoscope className="size-3.5" />
                    Fix with AI
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => router.push(`/workflows/${run.workflowId}/edit`)}
                >
                  Open workflow
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>

            <KpiRow>
              <KpiTile label="Duration" value={formatDuration(run.durationMs)} />
              <KpiTile
                label="Started"
                value={run.startedAt ? new Date(run.startedAt).toLocaleTimeString() : "—"}
                hint={run.startedAt ? new Date(run.startedAt).toLocaleDateString() : undefined}
              />
              <KpiTile
                label="Finished"
                value={run.finishedAt ? new Date(run.finishedAt).toLocaleTimeString() : "—"}
                hint={run.finishedAt ? new Date(run.finishedAt).toLocaleDateString() : undefined}
              />
              <KpiTile
                label="Tasks"
                status={failedCount > 0 ? "error" : tasks.length > 0 && okCount === tasks.length ? "ok" : "neutral"}
                value={tasks.length}
                hint={`${okCount} ok · ${failedCount} failed`}
              />
            </KpiRow>

            {run.error && (
              <p className="break-words rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">{run.error}</p>
            )}

            {/* graph + selected-task panel side by side */}
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
              <Frame
                className="min-w-0 xl:col-span-2"
                crumbs={[ws, "workflows", run.workflowName ?? "run", shortId, "Graph"]}
                right={<Meta parts={["click a task for its log, output and history"]} />}
              >
                {tasks.length === 0 ? (
                  <p className="text-[13px] text-muted-foreground">
                    This run predates the task engine — see the step rollup below.
                  </p>
                ) : (
                  <RunDag
                    tasks={tasks}
                    statusOf={statusOf}
                    attemptOf={attemptOf}
                    selectedTaskId={selectedTaskId}
                    onSelect={setSelectedTaskId}
                  />
                )}
              </Frame>

              <Frame
                className="min-w-0 xl:col-span-1"
                crumbs={[shortId, "task", selectedTask?.id ?? "—"]}
                bodyClassName="p-0 sm:p-0"
              >
                {selectedTask ? (
                  <TaskDetailPanel
                    key={selectedTask.id}
                    workflowId={run.workflowId}
                    runId={runId}
                    task={selectedTask}
                    status={statusOf(selectedTask.id)}
                    attempts={selectedAttempts}
                    runActive={!!active}
                    onOpenRun={(next) => router.push(`/workflows/runs/${next}`)}
                  />
                ) : (
                  <EmptyState
                    className="min-h-64"
                    icon={<Terminal />}
                    title="No task selected"
                    description="Pick a task in the graph or the timeline to see its log slice, its output, how long it usually takes, and the retry / skip / mark-success actions."
                  />
                )}
              </Frame>
            </div>

            <Tabs defaultValue="timeline" className="min-h-0 flex-1">
              <TabsList>
                <TabsTrigger value="timeline">
                  Timeline
                </TabsTrigger>
                <TabsTrigger value="tasks">
                  Tasks
                </TabsTrigger>
                <TabsTrigger value="logs">
                  Log
                </TabsTrigger>
                <TabsTrigger value="output">Output</TabsTrigger>
              </TabsList>

              <TabsContent value="timeline" className="mt-3">
                <Frame
                  crumbs={[ws, "runs", shortId, "Timeline"]}
                  right={<Meta parts={["one bar per attempt", "gaps are retry backoff or queue wait"]} />}
                  bodyClassName="overflow-x-auto"
                >
                  <p className="text-xs font-medium text-foreground">Where the wall-clock went</p>
                  <RunGantt
                    tasks={tasks}
                    taskRuns={taskRuns}
                    runStartedAt={run.startedAt}
                    runFinishedAt={run.finishedAt}
                    selectedTaskId={selectedTaskId}
                    onSelect={setSelectedTaskId}
                  />
                </Frame>
              </TabsContent>

              <TabsContent value="tasks" className="mt-3">
                <Frame
                  crumbs={[ws, "runs", shortId, "Tasks"]}
                  right={<Meta parts={[`${taskRows.length} task${taskRows.length === 1 ? "" : "s"}`]} />}
                >
                  <ul className="-mx-1">
                    {taskRows.map((row) => {
                      const status = statusOf(row.id);
                      const attempt = attempts.get(row.id);
                      const step = steps.get(row.id);
                      const selected = selectedTaskId === row.id;
                      const error = attempt?.error ?? step?.error?.message;
                      return (
                        <li key={row.id} className="border-b border-border last:border-b-0">
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setSelectedTaskId(selected ? null : row.id)}
                            className={cn(
                              "flex min-h-[52px] w-full items-center gap-3 rounded-md px-2 py-2 text-left text-[13px] transition-colors duration-200 hover:bg-elev-3",
                              selected && "bg-elev-3",
                            )}
                          >
                            <StatusPill status={taskTone(status)} className="w-[74px] shrink-0 justify-center">
                              {statusWord(status)}
                            </StatusPill>
                            <div className="min-w-0 flex-1">
                              <p className={cn("truncate text-xs", selected ? "text-foreground" : "text-foreground/90")}>
                                {row.name}
                              </p>
                              <Meta
                                className="block truncate"
                                parts={[
                                  row.id,
                                  step?.inputSummary ? `${step.inputSummary.rowCount} rows` : null,
                                  attempt && attempt.attempt > 1 ? `attempt ${attempt.attempt}` : null,
                                  attempt?.reusedFromRunId ? "reused" : null,
                                ]}
                              />
                              {error && <p className="mt-1 break-words text-[11px] text-error">{error}</p>}
                            </div>
                            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                              {formatDuration(attempt?.durationMs)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </Frame>
              </TabsContent>

              <TabsContent value="logs" className="mt-3">
                <Frame
                  crumbs={[ws, "runs", shortId, "Task log"]}
                  right={
                    <Meta
                      parts={[
                        `${allLogs.length} line${allLogs.length === 1 ? "" : "s"}`,
                        stored.data?.source === "archive" && "from the run archive",
                        stored.data?.truncated && "older lines trimmed",
                      ]}
                    />
                  }
                  bodyClassName="p-0 sm:p-0"
                >
                  {allLogs.length === 0 ? (
                    <EmptyState icon={<Terminal />} title="No log lines" description="No log lines for this run." />
                  ) : (
                    <div className="max-h-[28rem] space-y-0.5 overflow-y-auto px-4 py-3 font-mono text-[11px] leading-5">
                      {allLogs.map((line, i) => (
                        <div key={`${line.ts}-${i}`} className="flex gap-3">
                          <span className="shrink-0 tabular-nums text-fg-subtle">
                            {new Date(line.ts).toLocaleTimeString()}
                          </span>
                          {line.taskId && (
                            <button
                              className="shrink-0 text-primary hover:underline"
                              onClick={() => setSelectedTaskId(line.taskId!)}
                            >
                              [{line.taskId}]
                            </button>
                          )}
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
                  )}
                </Frame>
              </TabsContent>

              <TabsContent value="output" className="mt-3">
                <Frame crumbs={[ws, "runs", shortId, "Output"]}>
                  {run.output === null || run.output === undefined ? (
                    <p className="text-[13px] text-muted-foreground">This run produced no output.</p>
                  ) : (
                    <JsonViewer data={run.output} initiallyExpanded />
                  )}
                </Frame>
              </TabsContent>
            </Tabs>
            <RepairWorkflowDialog
              workflowId={run.workflowId}
              runId={runId}
              open={repairing}
              onOpenChange={setRepairing}
            />
          </>
        )}
      </QueryState>
    </div>
  );
}
