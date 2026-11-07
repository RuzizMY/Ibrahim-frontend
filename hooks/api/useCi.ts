// docs/CI.md — CI health hooks: job health, executions, tests, runners, run
// summaries, cost settings and auto-retry approvals.
"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CiExecutionsQuery, CiSettings, CiWindowQuery } from "@/lib/api/endpoints/ci";
import { queryKeys } from "./queryKeys";

export function useCiSummary(q: CiWindowQuery) {
  return useQuery({ queryKey: queryKeys.ci("summary", q), queryFn: () => api.ci.summary(q), placeholderData: keepPreviousData });
}

export function useCiJobs(q: CiWindowQuery) {
  return useQuery({ queryKey: queryKeys.ci("jobs", q), queryFn: () => api.ci.jobs(q), placeholderData: keepPreviousData });
}

export function useCiExecutions(q: CiExecutionsQuery) {
  return useQuery({
    queryKey: queryKeys.ci("executions", q),
    queryFn: () => api.ci.executions(q),
    placeholderData: keepPreviousData,
  });
}

export function useCiTests(q: CiWindowQuery) {
  return useQuery({ queryKey: queryKeys.ci("tests", q), queryFn: () => api.ci.tests(q), placeholderData: keepPreviousData });
}

export function useCiRunners(q: CiWindowQuery) {
  return useQuery({ queryKey: queryKeys.ci("runners", q), queryFn: () => api.ci.runners(q), placeholderData: keepPreviousData });
}

export function useCiRunSummary(runId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.ciRunSummary(runId ?? ""),
    queryFn: () => api.ci.runSummary(runId!),
    enabled: !!runId,
  });
}

export function useCiSettings() {
  return useQuery({ queryKey: queryKeys.ci("settings"), queryFn: () => api.ci.settings() });
}

export function useUpdateCiSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<Pick<CiSettings, "costPerMinute" | "currency" | "autoRetryEnabled">>) =>
      api.ci.updateSettings(body),
    // every cost figure on every CI tab is multiplied by the rate
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ci"] }),
  });
}

export function useCiPolicies() {
  return useQuery({ queryKey: queryKeys.ci("policies"), queryFn: () => api.ci.policies() });
}

export function useSetCiPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, jobId, ...body }: { projectId: string; jobId: string; autoRetry: boolean; maxRetries?: number; note?: string }) =>
      api.ci.setPolicy(projectId, jobId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ci"] }),
  });
}

export function useRemoveCiPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, jobId }: { projectId: string; jobId: string }) => api.ci.removePolicy(projectId, jobId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ci"] }),
  });
}

export function useCiAutoRetries(q: CiWindowQuery) {
  return useQuery({ queryKey: queryKeys.ci("auto-retries", q), queryFn: () => api.ci.autoRetries(q) });
}

/** One run row — the execution drawer reads its job's steps from it. */
export function useCiRun(runId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.ci("run", { runId }),
    queryFn: () => api.pipelines.runs.get(runId!),
    enabled: !!runId,
  });
}
