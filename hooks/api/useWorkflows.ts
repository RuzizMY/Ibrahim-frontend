// Workflow hooks: CRUD, lifecycle (enable/disable/run), runs, metrics,
// and (WORKFLOW_DAG W0/W1) the workspace run feed, run detail + live stream,
// DAG validation and task-level resume.
"use client";

import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { openStream, type StreamHandle } from "@/lib/api/realtime";
import type {
  BackfillInput,
  CreateWorkflowInput,
  ImportFormat,
  RunLogLine,
  RunStatus,
  TaskSpec,
  UpdateWorkflowInput,
  WorkflowGenerateInput,
  WorkflowRunInput,
} from "@/lib/api/endpoints/workflows";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useWorkflows(
  args?: ListQuery & { status?: "active" | "paused"; sort?: "created_at" | "name" },
  opts?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.workflows(args),
    queryFn: () => api.workflows.list(args),
    enabled: opts?.enabled ?? true,
  });
}

export function useWorkflow(id: string) {
  return useQuery({
    queryKey: queryKeys.workflow(id),
    queryFn: () => api.workflows.get(id),
    enabled: !!id,
  });
}

export function useWorkflowRuns(id: string, args?: ListQuery & { status?: RunStatus }) {
  return useQuery({
    queryKey: queryKeys.workflowRuns(id, args),
    queryFn: () => api.workflows.runs(id, args),
    enabled: !!id,
  });
}

export function useWorkflowMetrics(id: string) {
  return useQuery({
    queryKey: [...queryKeys.workflow(id), "metrics"],
    queryFn: () => api.workflows.metrics(id),
    enabled: !!id,
  });
}

export function useCreateWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateWorkflowInput) => api.workflows.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["workflows"] }),
  });
}

export function useUpdateWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateWorkflowInput }) =>
      api.workflows.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["workflows"] }),
  });
}

export function useDeleteWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.workflows.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["workflows"] }),
  });
}

export function useSetWorkflowEnabled() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      enabled ? api.workflows.enable(id) : api.workflows.disable(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["workflows"] }),
  });
}

export function useRunWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dryRun, input }: { id: string; dryRun?: boolean; input?: WorkflowRunInput }) =>
      api.workflows.run(id, { dryRun, input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["workflows"] });
      void qc.invalidateQueries({ queryKey: ["workflow-runs"] });
      void qc.invalidateQueries({ queryKey: ["workflow-run-strips"] });
    },
  });
}

// ── W0: workspace-wide runs ──────────────────────────────────────────────────

/**
 * Every run in the workspace, newest first. A run belongs to a workflow, but an
 * operator asking "what failed last night" is not asking per workflow — that is
 * the whole reason this feed exists. Polls while anything is in flight.
 */
export function useAllWorkflowRuns(
  args?: ListQuery & { status?: RunStatus; trigger?: string; workflowId?: string },
) {
  return useQuery({
    queryKey: queryKeys.workflowAllRuns(args),
    queryFn: () => api.workflows.allRuns(args),
    refetchInterval: (q) =>
      (q.state.data?.items ?? []).some((r) => r.status === "running" || r.status === "queued")
        ? 4000
        : false,
  });
}

export function useWorkflowsMetrics() {
  return useQuery({
    queryKey: queryKeys.workflowsMetrics(),
    queryFn: () => api.workflows.workspaceMetrics(),
  });
}

/** Last N runs per workflow for the list-page strip. One request for the whole page. */
export function useWorkflowRunStrips(limit = 30) {
  return useQuery({
    queryKey: queryKeys.workflowRunStrips(limit),
    queryFn: () => api.workflows.runStrips(limit),
  });
}

/** Run detail addressed by run id — includes the graph and every task attempt. */
export function useWorkflowRun(runId: string) {
  return useQuery({
    queryKey: queryKeys.workflowRun(runId),
    queryFn: () => api.workflows.runById(runId),
    enabled: !!runId,
    refetchInterval: (q) =>
      q.state.data?.status === "running" || q.state.data?.status === "queued" ? 3000 : false,
  });
}

/**
 * Live log + task transitions for one run. The runner publishes `log`, `task`
 * and `status` frames on `workflow-run:<id>`; task/status frames invalidate the
 * run so the DAG recolours, log frames append locally so a chatty run does not
 * refetch the whole page per line.
 */
export function useWorkflowRunStream(
  runId: string | null | undefined,
  enabled: boolean,
  onLog: (line: RunLogLine) => void,
) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!runId || !enabled) return;
    let handle: StreamHandle | null = null;
    let closed = false;

    void openStream(`workflow-run:${runId}`, {
      events: {
        log: (e) => {
          try {
            const line = JSON.parse(e.data) as RunLogLine;
            if (typeof line?.line === "string") onLog(line);
          } catch {
            // one malformed frame must not kill the stream
          }
        },
        task: () => void qc.invalidateQueries({ queryKey: queryKeys.workflowRun(runId) }),
        status: () => {
          void qc.invalidateQueries({ queryKey: queryKeys.workflowRun(runId) });
          void qc.invalidateQueries({ queryKey: ["workflow-runs"] });
        },
      },
    },
      // replay from the start of the channel: opening a finished run must still
      // show how it got there, not an empty log pane
      { lastEventId: "0-0" },
    )
      .then((h) => {
        if (closed) h.close();
        else handle = h;
      })
      .catch(() => undefined);

    return () => {
      closed = true;
      handle?.close();
    };
    // onLog is re-created per render by design; the stream must not reopen for it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, enabled, qc]);
}

export function useCancelWorkflowRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, runId }: { id: string; runId: string }) => api.workflows.cancelRun(id, runId),
    onSuccess: (_res, { runId }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.workflowRun(runId) });
      void qc.invalidateQueries({ queryKey: ["workflow-runs"] });
    },
  });
}

// ── W1: DAG validation + resume ──────────────────────────────────────────────

/** Structural check of a graph before saving — issues and the parallel levels. */
export function useValidateWorkflow() {
  return useMutation({
    mutationFn: ({ id, tasks }: { id: string; tasks?: TaskSpec[] | null }) =>
      api.workflows.validate(id, { tasks }),
  });
}

/**
 * Retry from a task down. The new run reuses every successful upstream output,
 * so retrying a failed leaf does not re-run the expensive query above it.
 */
export function useRetryWorkflowRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, runId, fromTaskId }: { id: string; runId: string; fromTaskId?: string }) =>
      api.workflows.retryRun(id, runId, { fromTaskId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["workflow-runs"] });
      void qc.invalidateQueries({ queryKey: ["workflow-run-strips"] });
      void qc.invalidateQueries({ queryKey: ["workflows"] });
    },
  });
}

// ── W2: run observability + manual intervention ──────────────────────────────

/**
 * The run's log as data. This is the durable half: a finished run's log comes
 * from the archive, so it is complete long after the Redis resume stream is
 * trimmed. The SSE hook above adds the live tail on top.
 */
export function useRunLogLines(id: string | undefined, runId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.workflowRunLogs(id ?? "", runId),
    queryFn: () => api.workflows.runLogLines(id!, runId),
    enabled: !!id && !!runId && enabled,
  });
}

/** Log sliced to one task — every runner line carries its taskId. */
export function useTaskLogs(id: string | undefined, runId: string, taskId: string | null) {
  return useQuery({
    queryKey: queryKeys.workflowTaskLogs(id ?? "", runId, taskId ?? ""),
    queryFn: () => api.workflows.taskLogs(id!, runId, taskId!),
    enabled: !!id && !!runId && !!taskId,
  });
}

/** "Usually 40 s, today 9 min" — duration history of one task across runs. */
export function useTaskHistory(id: string | undefined, taskId: string | null, limit = 30) {
  return useQuery({
    queryKey: queryKeys.workflowTaskHistory(id ?? "", taskId ?? "", limit),
    queryFn: () => api.workflows.taskHistory(id!, taskId!, limit),
    enabled: !!id && !!taskId,
  });
}

/** Retry exactly one task and its descendants. */
export function useRetryTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, runId, taskId }: { id: string; runId: string; taskId: string }) =>
      api.workflows.retryTask(id, runId, taskId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["workflow-runs"] });
      void qc.invalidateQueries({ queryKey: ["workflow-run-strips"] });
    },
  });
}

/**
 * Mark a task skipped or successful by hand. The run rollup and status are
 * recomputed server-side, so the whole run view is refetched afterwards.
 */
export function useSetTaskState() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      runId,
      taskId,
      state,
      note,
    }: {
      id: string;
      runId: string;
      taskId: string;
      state: "skip" | "mark-success";
      note?: string;
    }) => api.workflows.setTaskState(id, runId, taskId, state, { note }),
    onSuccess: (_res, { runId }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.workflowRun(runId) });
      void qc.invalidateQueries({ queryKey: ["workflow-runs"] });
      void qc.invalidateQueries({ queryKey: ["workflow-run-strips"] });
    },
  });
}

// ── W3: datasets (spilled task outputs) ──────────────────────────────────────

/**
 * A spilled output is not a dead end: the dataset row outlives its run, so the
 * task panel can still say what the task produced long after the value stopped
 * fitting in Postgres.
 */
export function useWorkflowDataset(datasetId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.workflowDataset(datasetId ?? ""),
    queryFn: () => api.workflows.dataset(datasetId!),
    enabled: !!datasetId,
  });
}

/** First N rows + inferred schema. One bounded read, whatever the dataset weighs. */
export function useWorkflowDatasetPreview(
  datasetId: string | null | undefined,
  offset = 0,
  limit = 100,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.workflowDatasetPreview(datasetId ?? "", offset, limit),
    queryFn: () => api.workflows.datasetPreview(datasetId!, offset, limit),
    enabled: !!datasetId && enabled,
  });
}

/** Datasets this workspace still holds — optionally just one run's. */
export function useWorkflowDatasets(args?: ListQuery & { runId?: string }) {
  return useQuery({
    queryKey: queryKeys.workflowDatasets(args),
    queryFn: () => api.workflows.datasets(args),
  });
}

// ── W4: pools + mapped instances ─────────────────────────────────────────────

/** Named slots with live occupancy — the throttle in front of a shared thing. */
export function useWorkflowPools() {
  return useQuery({
    queryKey: queryKeys.workflowPools(),
    queryFn: () => api.workflows.pools(),
    // occupancy is live state, not configuration
    refetchInterval: 10_000,
  });
}

export function useCreatePool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; slots?: number; description?: string }) =>
      api.workflows.createPool(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workflowPools() }),
  });
}

export function useUpdatePool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: { name?: string; slots?: number; description?: string } }) =>
      api.workflows.updatePool(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workflowPools() }),
  });
}

export function useDeletePool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.workflows.deletePool(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.workflowPools() }),
  });
}

/**
 * Every instance of one mapped task. Kept out of the run payload on purpose: a
 * 200-instance task should not make the whole run view carry 200 rows.
 */
export function useTaskInstances(
  id: string | undefined,
  runId: string,
  taskId: string | null,
  live = false,
) {
  return useQuery({
    queryKey: queryKeys.workflowTaskInstances(id ?? "", runId, taskId ?? ""),
    queryFn: () => api.workflows.taskInstances(id!, runId, taskId!),
    enabled: !!id && !!runId && !!taskId,
    refetchInterval: live ? 3000 : false,
  });
}

// ── W5: executors + dual control ─────────────────────────────────────────────

/** What this workspace can target — real hosts, role tags and clusters. */
export function useExecutors() {
  return useQuery({
    queryKey: queryKeys.workflowExecutors(),
    queryFn: () => api.workflows.executors(),
    staleTime: 30_000,
  });
}

/** A second admin approves the graph once; editing a script revokes it. */
export function useApproveExecutors() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.workflows.approveExecutors(id),
    onSuccess: (_res, id) => {
      void qc.invalidateQueries({ queryKey: queryKeys.workflow(id) });
      void qc.invalidateQueries({ queryKey: ["workflows"] });
    },
  });
}

// ── W6: backfill + logical time ──────────────────────────────────────────────

/**
 * Backfills of one workflow, with live progress. Polls only while something is
 * running: a finished backfill is a historical record, and re-fetching it every
 * few seconds would be a request per idle tab.
 */
export function useBackfills(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.workflowBackfills(id ?? ""),
    queryFn: () => api.workflows.backfills(id!),
    enabled: !!id,
    refetchInterval: (q) =>
      (q.state.data?.items ?? []).some((b) => b.status === "running") ? 4000 : false,
  });
}

/**
 * "How many runs is this?" — asked before committing to them. A mutation rather
 * than a query because the answer depends on a window the operator is still
 * typing, and caching half-typed dates is worse than re-asking.
 */
export function usePlanBackfill() {
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & BackfillInput) => api.workflows.planBackfill(id, body),
  });
}

export function useCreateBackfill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & BackfillInput) => api.workflows.backfill(id, body),
    onSuccess: (_res, { id }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.workflowBackfills(id) });
      void qc.invalidateQueries({ queryKey: ["workflow-runs"] });
      void qc.invalidateQueries({ queryKey: ["workflow-intervals"] });
    },
  });
}

export function useCancelBackfill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, backfillId }: { id: string; backfillId: string }) =>
      api.workflows.cancelBackfill(id, backfillId),
    onSuccess: (_res, { id }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.workflowBackfills(id) });
      void qc.invalidateQueries({ queryKey: ["workflow-runs"] });
    },
  });
}

/**
 * Interval coverage. The view a run list cannot give: a missing window shows up
 * as a gap, where a list of runs ordered by start time shows it as nothing.
 */
export function useWorkflowIntervals(id: string | undefined, from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.workflowIntervals(id ?? "", from, to),
    queryFn: () => api.workflows.intervals(id!, from, to),
    enabled: !!id && enabled,
  });
}

// ── W7: code tier, versions, templates, import ───────────────────────────────

/** The workflow as YAML. Same object as the canvas — see `useSaveWorkflowSource`. */
export function useWorkflowSource(id: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.workflowSource(id ?? ""),
    queryFn: () => api.workflows.source(id!),
    enabled: !!id && enabled,
  });
}

export function useSaveWorkflowSource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, source, note }: { id: string; source: string; note?: string }) =>
      api.workflows.saveSource(id, source, note),
    onSuccess: (_res, { id }) => {
      // a code save changes the graph, the version list and the row in the table
      void qc.invalidateQueries({ queryKey: queryKeys.workflow(id) });
      void qc.invalidateQueries({ queryKey: queryKeys.workflowSource(id) });
      void qc.invalidateQueries({ queryKey: queryKeys.workflowVersions(id) });
      void qc.invalidateQueries({ queryKey: ["workflows"] });
    },
  });
}

export function useWorkflowVersions(id: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.workflowVersions(id ?? ""),
    queryFn: () => api.workflows.versions(id!),
    enabled: !!id && enabled,
  });
}

/** One version, optionally as a diff against another. */
export function useWorkflowVersion(
  id: string | undefined,
  version: number | null,
  diffAgainst?: number,
) {
  return useQuery({
    queryKey: queryKeys.workflowVersion(id ?? "", version ?? 0, diffAgainst),
    queryFn: () => api.workflows.version(id!, version!, diffAgainst),
    enabled: !!id && version !== null,
  });
}

export function useRollbackWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => api.workflows.rollback(id, version),
    onSuccess: (_res, { id }) => {
      void qc.invalidateQueries({ queryKey: queryKeys.workflow(id) });
      void qc.invalidateQueries({ queryKey: queryKeys.workflowSource(id) });
      void qc.invalidateQueries({ queryKey: queryKeys.workflowVersions(id) });
      void qc.invalidateQueries({ queryKey: ["workflows"] });
    },
  });
}

/** Starting points. Static catalog — cached hard, it changes with a deploy. */
export function useWorkflowTemplates() {
  return useQuery({
    queryKey: queryKeys.workflowTemplates(),
    queryFn: () => api.workflows.templates(),
    staleTime: 5 * 60_000,
  });
}

/** Parses an Airflow DAG / Prefect flow / YAML into a draft; only writes when asked. */
export function useImportWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { format: ImportFormat; source: string; name?: string; create?: boolean }) =>
      api.workflows.import(body),
    onSuccess: (_res, body) => {
      if (body.create) void qc.invalidateQueries({ queryKey: ["workflows"] });
    },
  });
}

/** Pull the definition from the repo. One-way: the repo is the source of truth. */
export function useGitSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      connectionId?: string;
      repo?: string;
      ref?: string;
      path?: string;
      dryRun?: boolean;
    }) => api.workflows.gitSync(id, body),
    onSuccess: (_res, { id, dryRun }) => {
      if (dryRun) return;
      void qc.invalidateQueries({ queryKey: queryKeys.workflow(id) });
      void qc.invalidateQueries({ queryKey: queryKeys.workflowSource(id) });
      void qc.invalidateQueries({ queryKey: queryKeys.workflowVersions(id) });
      void qc.invalidateQueries({ queryKey: ["workflows"] });
    },
  });
}

// ── W9 Level 1 — AI-authored workflows + AI repair ──────────────────────────

/** Generate (or revise) a draft. Only `create: true` writes, and then PAUSED. */
export function useGenerateWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: WorkflowGenerateInput) => api.workflows.generate(body),
    onSuccess: (_res, body) => {
      if (body.create) void qc.invalidateQueries({ queryKey: ["workflows"] });
    },
  });
}

/** Propose a fix for a failed run. Read-only on the server — applying is `useSaveWorkflowSource`. */
export function useRepairWorkflowRun() {
  return useMutation({
    mutationFn: ({ id, runId }: { id: string; runId: string }) => api.workflows.repairRun(id, runId),
  });
}
