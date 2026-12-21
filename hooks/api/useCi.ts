// docs/CI.md — CI health hooks: job health, executions, tests, runners, run
// summaries, cost settings and auto-retry approvals.
"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CiExecutionsQuery, CiOpenCaseInput, CiSettings, CiWindowQuery } from "@/lib/api/endpoints/ci";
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

/** B2 — incidents and budget move while the build sits there, so this one refreshes */
export function useCiRunVerdict(runId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.ciRunVerdict(runId ?? ""),
    queryFn: () => api.ci.runVerdict(runId!),
    enabled: !!runId,
    refetchInterval: 60_000,
  });
}

/** B4 — the build's minutes, production's running cost and what this change adds to it */
export function useCiRunCost(runId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.ciRunCost(runId ?? ""),
    queryFn: () => api.ci.runCost(runId!),
    enabled: !!runId,
    staleTime: 5 * 60_000,
  });
}

/** B5 — what the last 30 days of builds say this pipeline should change */
export function useCiSuggestions(projectId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.ciSuggestions(projectId ?? ""),
    queryFn: () => api.ci.suggestions(projectId!),
    enabled: !!projectId,
  });
}

export function useApplyCiSuggestion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, suggestionId, hash }: { projectId: string; suggestionId: string; hash: string }) =>
      api.ci.applySuggestion(projectId, { suggestionId, hash }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ci"] });
      // the stored definition moved — the canvas and the YAML pane both read it
      qc.invalidateQueries({ queryKey: ["applications"] });
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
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
    // a deploy opens this build's page the moment it is queued — follow it to the end
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      return status === "queued" || status === "building" ? 4000 : false;
    },
  });
}

/** Open (or return the already-open) support case for a job, optionally sending it to a tracker. */
export function useOpenCiJobCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, jobId, ...body }: CiOpenCaseInput & { projectId: string; jobId: string }) =>
      api.ci.openJobCase(projectId, jobId, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ci"] });
      qc.invalidateQueries({ queryKey: ["support"] });
    },
  });
}

export function useCiPrComments() {
  return useQuery({ queryKey: queryKeys.ci("pr-comments"), queryFn: () => api.ci.prComments() });
}

export function useCiProjectSettings(projectId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.ci("project-settings", { projectId }),
    queryFn: () => api.ci.projectSettings(projectId!),
    enabled: !!projectId,
  });
}

export function useUpdateCiProjectSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, prComments }: { projectId: string; prComments: boolean }) =>
      api.ci.updateProjectSettings(projectId, { prComments }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ci"] });
    },
  });
}

export function useCheckCiToken() {
  return useMutation({ mutationFn: (projectId: string) => api.ci.checkToken(projectId) });
}

export function usePostCiPrComment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.ci.postPrComment(runId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ci"] });
    },
  });
}
