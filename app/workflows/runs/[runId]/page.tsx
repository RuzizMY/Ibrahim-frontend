"use client";

// WORKFLOW_DAG W0/W1/W2 — run detail.
//
// W0 gave it status, log and output; W1 the graph and resume; W2 makes the graph
// live (SSE recolours it), adds the Gantt, and puts every per-task answer —
// log slice, output, duration history, retry/skip/mark-success — one click away.

import { use, useCallback, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  CalendarRange,
  ChevronRight,
  Clock,
  CornerLeftUp,
  GitBranch,
  Layers,
  RotateCcw,
  Terminal,
  Timer,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { JsonViewer } from "@/components/ui/json-viewer";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useCancelWorkflowRun,
  useRetryWorkflowRun,
  useRunLogLines,
  useWorkflowRun,
  useWorkflowRunStream,
} from "@/hooks/api/useWorkflows";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { RUN_STATUS_STYLE, formatDuration } from "@/components/workflow/run-format";
import { RunDag, TASK_STATUS_ICON } from "@/components/workflow/RunDag";
import { RunGantt } from "@/components/workflow/RunGantt";
import { TaskDetailPanel } from "@/components/workflow/TaskDetailPanel";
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

  // stored lines first, live tail appended and de-duplicated against them
  const allLogs = useMemo(() => {
    const base = stored.data?.items ?? [];
    const keys = new Set(base.map((l) => `${l.ts}|${l.line}`));
    return [...base, ...liveLogs.filter((l) => !keys.has(`${l.ts}|${l.line}`))];
  }, [stored.data, liveLogs]);

  async function handleCancel() {
    if (!run) return;
    try {
      await cancelM.mutateAsync({ id: run.workflowId, runId });
      toast.success("Cancel requested");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to cancel run");
    }
  }

  async function handleRetryFailed() {
    if (!run) return;
    try {
      const res = await retryM.mutateAsync({ id: run.workflowId, runId });
      toast.success("Re-running failed tasks");
      router.push(`/workflows/runs/${res.runId}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to retry run");
    }
  }

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-background p-6">
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
        {run && (
          <>
            <div className="flex items-start justify-between gap-4 mb-6">
              <div className="flex items-start gap-3 min-w-0">
                <Button variant="ghost" size="icon" onClick={() => router.push("/workflows")}>
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-2xl font-bold tracking-tight truncate">
                      {run.workflowName ?? "Workflow run"}
                    </h1>
                    <Badge variant="outline" className={RUN_STATUS_STYLE[run.status] ?? "border-border"}>
                      {run.status}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {run.trigger}
                    </Badge>
                    {active && (
                      <span className="text-xs text-amber-500 flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                        live
                      </span>
                    )}
                    {/* W6 — late is a separate fact from failed: a run can be
                        successful and still have missed the window it was for */}
                    {run.slaBreached && (
                      <Badge variant="outline" className="border-amber-500 text-amber-500">
                        <Timer className="mr-1 h-3 w-3" />
                        SLA missed
                      </Badge>
                    )}
                    {run.workflowVersion && (
                      <Badge variant="outline" className="text-[10px]">
                        v{run.workflowVersion}
                      </Badge>
                    )}
                  </div>
                  <p className="text-muted-foreground mt-1 text-sm font-mono">{run.id}</p>
                  {/* W6 lineage: what window this run was for, and who called it */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    {run.interval && (
                      <span className="flex items-center gap-1 font-mono">
                        <CalendarRange className="h-3 w-3" />
                        {run.interval.start.slice(0, 16).replace("T", " ")} →{" "}
                        {run.interval.end.slice(0, 16).replace("T", " ")}
                      </span>
                    )}
                    {run.parentRunId && (
                      <button
                        className="flex items-center gap-1 hover:text-foreground"
                        onClick={() => router.push(`/workflows/runs/${run.parentRunId}`)}
                      >
                        <CornerLeftUp className="h-3 w-3" />
                        called by {run.parentTaskId ?? "a parent run"}
                      </button>
                    )}
                    {run.backfillId && (
                      <span className="flex items-center gap-1">
                        <Layers className="h-3 w-3" />
                        part of a backfill
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {active ? (
                  <Button variant="outline" size="sm" disabled={cancelM.isPending} onClick={handleCancel}>
                    <Ban className="mr-2 h-4 w-4" />
                    Cancel
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" disabled={retryM.isPending} onClick={handleRetryFailed}>
                    <RotateCcw className="mr-2 h-4 w-4" />
                    Retry failed tasks
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => router.push(`/workflows/${run.workflowId}/edit`)}
                >
                  Open workflow
                  <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              <Stat label="Duration" value={formatDuration(run.durationMs)} />
              <Stat label="Started" value={run.startedAt ? new Date(run.startedAt).toLocaleString() : "—"} />
              <Stat label="Finished" value={run.finishedAt ? new Date(run.finishedAt).toLocaleString() : "—"} />
              <Stat
                label="Tasks"
                value={`${tasks.length} · ${
                  tasks.filter((t) => statusOf(t.id) === "success").length
                } ok · ${tasks.filter((t) => statusOf(t.id) === "error").length} failed`}
              />
            </div>

            {run.error && (
              <Card className="mb-6 border-destructive/50">
                <CardContent className="p-4 text-sm text-destructive font-mono break-words">
                  {run.error}
                </CardContent>
              </Card>
            )}

            {/* graph + selected-task panel side by side */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
              <Card className="xl:col-span-2">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium flex items-center gap-2">
                    <GitBranch className="h-4 w-4" />
                    Graph
                    <span className="text-xs font-normal text-muted-foreground">
                      click a task for its log, output and history
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {tasks.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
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
                </CardContent>
              </Card>

              <Card className="xl:col-span-1">
                <CardContent className="p-0">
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
                    <div className="flex flex-col items-center justify-center h-full min-h-64 p-6 text-center space-y-2">
                      <Terminal className="h-7 w-7 text-muted-foreground/40" />
                      <p className="text-sm font-medium">No task selected</p>
                      <p className="text-xs text-muted-foreground">
                        Pick a task in the graph or the timeline to see its log slice, its output, how long it
                        usually takes, and the retry / skip / mark-success actions.
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <Tabs defaultValue="timeline" className="flex-1 min-h-0">
              <TabsList>
                <TabsTrigger value="timeline">
                  <Clock className="mr-2 h-4 w-4" />
                  Timeline
                </TabsTrigger>
                <TabsTrigger value="tasks">Tasks</TabsTrigger>
                <TabsTrigger value="logs">
                  <Terminal className="mr-2 h-4 w-4" />
                  Log
                </TabsTrigger>
                <TabsTrigger value="output">Output</TabsTrigger>
              </TabsList>

              <TabsContent value="timeline" className="mt-4">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-medium">
                      Where the wall-clock went
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        one bar per attempt · gaps are retry backoff or queue wait
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <RunGantt
                      tasks={tasks}
                      taskRuns={taskRuns}
                      runStartedAt={run.startedAt}
                      runFinishedAt={run.finishedAt}
                      selectedTaskId={selectedTaskId}
                      onSelect={setSelectedTaskId}
                    />
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="tasks" className="mt-4 space-y-2">
                {(tasks.length > 0
                  ? tasks.map((t) => ({ id: t.id, name: t.name }))
                  : (run.steps ?? []).map((s: RunStep) => ({ id: s.name, name: s.name }))
                ).map((row) => {
                  const status = statusOf(row.id);
                  const attempt = attempts.get(row.id);
                  const step = steps.get(row.id);
                  return (
                    <Card
                      key={row.id}
                      className={cn(
                        "cursor-pointer transition-colors hover:border-primary/50",
                        selectedTaskId === row.id && "border-primary",
                      )}
                      onClick={() => setSelectedTaskId(selectedTaskId === row.id ? null : row.id)}
                    >
                      <CardContent className="p-4 flex items-center gap-3">
                        {TASK_STATUS_ICON[status] ?? TASK_STATUS_ICON.pending}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm">{row.name}</span>
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {row.id}
                            </Badge>
                          </div>
                          <div className="mt-1 flex items-center gap-4 text-xs text-muted-foreground font-mono">
                            <span>{status}</span>
                            <span>{formatDuration(attempt?.durationMs)}</span>
                            {step?.inputSummary && <span>{step.inputSummary.rowCount} rows</span>}
                            {attempt && attempt.attempt > 1 && <span>attempt {attempt.attempt}</span>}
                            {attempt?.reusedFromRunId && <span className="text-sky-500">reused</span>}
                          </div>
                          {(attempt?.error || step?.error) && (
                            <p className="mt-2 text-xs text-destructive font-mono break-words">
                              {attempt?.error ?? step?.error?.message}
                            </p>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </TabsContent>

              <TabsContent value="logs" className="mt-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium">
                      Run log
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {allLogs.length} line{allLogs.length === 1 ? "" : "s"}
                        {stored.data?.source === "archive" && " · from the run archive"}
                        {stored.data?.truncated && " · older lines trimmed"}
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {allLogs.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No log lines for this run.</p>
                    ) : (
                      <div className="max-h-[28rem] overflow-y-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs space-y-0.5">
                        {allLogs.map((line, i) => (
                          <div key={`${line.ts}-${i}`} className="flex gap-3">
                            <span className="text-muted-foreground shrink-0">
                              {new Date(line.ts).toLocaleTimeString()}
                            </span>
                            {line.taskId && (
                              <button
                                className="text-primary shrink-0 hover:underline"
                                onClick={() => setSelectedTaskId(line.taskId!)}
                              >
                                [{line.taskId}]
                              </button>
                            )}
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
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="output" className="mt-4">
                <Card>
                  <CardContent className="p-4">
                    {run.output === null || run.output === undefined ? (
                      <p className="text-sm text-muted-foreground">This run produced no output.</p>
                    ) : (
                      <JsonViewer data={run.output} initiallyExpanded />
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </>
        )}
      </QueryState>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="mt-1 text-sm font-medium">{value}</p>
      </CardContent>
    </Card>
  );
}
