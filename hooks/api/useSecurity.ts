// BURPSUITE Phase 3 — security testing hooks: targets, plans, runs, findings.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import type {
  CreateSecurityTargetInput,
  ListSecurityFindingsQuery,
  ListSecurityRunsQuery,
  ListSecurityTargetsQuery,
  SecurityFindingStatus,
  StartSecurityRunInput,
  UpdateSecurityFindingInput,
  UpdateSecurityTargetInput,
} from "@/lib/api/endpoints/security";
import { queryKeys } from "./queryKeys";

const ACTIVE = ["queued", "planning", "awaiting_approval", "running"];
export const isActiveSecurityRun = (status: string | undefined): boolean => !!status && ACTIVE.includes(status);

/**
 * What this member may do, so a screen offers an action instead of a button that
 * answers 403. The server decides either way.
 */
export function useSecurityRole(): { canWrite: boolean; canApprove: boolean } {
  const workspaces = useAuthStore((s) => s.workspaces);
  const activeId = useAuthStore((s) => s.activeWorkspaceId);
  const role = workspaces.find((w) => w.id === activeId)?.role;
  const canApprove = role === "admin" || role === "owner";
  return { canWrite: canApprove || role === "editor", canApprove };
}

/** The category catalogue changes only with a deploy. */
export function useSecurityChecks() {
  return useQuery({ queryKey: queryKeys.securityChecks(), queryFn: () => api.security.checks(), staleTime: 30 * 60_000 });
}

export function useSecuritySettings() {
  return useQuery({ queryKey: queryKeys.securitySettings(), queryFn: () => api.security.settings.get(), staleTime: 60_000 });
}

export function useUpdateSecuritySettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { allowProductionActive: boolean }) => api.security.settings.update(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["security-settings"] }),
  });
}

// ---- targets -------------------------------------------------------------------------

export function useSecurityTargets(args?: ListSecurityTargetsQuery) {
  return useQuery({ queryKey: queryKeys.securityTargets(args), queryFn: () => api.security.targets.list(args) });
}

export function useSecurityTarget(id: string | null | undefined) {
  return useQuery({ queryKey: queryKeys.securityTarget(id ?? ""), queryFn: () => api.security.targets.get(id!), enabled: !!id });
}

export function useCreateSecurityTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSecurityTargetInput) => api.security.targets.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["security-targets"] }),
  });
}

/** An edit can change what a plan holds (scope), so plans go stale with it. */
export function useUpdateSecurityTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateSecurityTargetInput }) => api.security.targets.update(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["security-targets"] });
      qc.invalidateQueries({ queryKey: ["security-plan"] });
    },
  });
}

export function useApproveSecurityTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.security.targets.approve(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["security-targets"] }),
  });
}

export function useDeleteSecurityTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.security.targets.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["security-targets"] });
      qc.invalidateQueries({ queryKey: ["security-runs"] });
      qc.invalidateQueries({ queryKey: ["security-findings"] });
    },
  });
}

/**
 * The plan a run of this target would follow. A POST on the server (it is
 * audited), but it changes nothing, so it is read like a query. Not refetched on
 * focus: each preview is a row in the audit log.
 */
export function useSecurityPlan(targetId: string | null | undefined, mode: "passive" | "safe_active", enabled = true) {
  return useQuery({
    queryKey: queryKeys.securityPlan(targetId ?? "", mode),
    queryFn: () => api.security.targets.plan(targetId!, mode),
    enabled: !!targetId && enabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

// ---- runs ----------------------------------------------------------------------------

/** A list that holds a run in flight refreshes itself; a settled one does not poll. */
export function useSecurityRuns(args?: ListSecurityRunsQuery) {
  return useQuery({
    queryKey: queryKeys.securityRuns(args),
    queryFn: () => api.security.runs.list(args),
    refetchInterval: (query) => (query.state.data?.items.some((r) => isActiveSecurityRun(r.status)) ? 3000 : false),
  });
}

export function useSecurityRun(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.securityRun(id ?? ""),
    queryFn: () => api.security.runs.get(id!),
    enabled: !!id,
    refetchInterval: (query) => (isActiveSecurityRun(query.state.data?.status) ? 2000 : false),
  });
}

/** A run files findings and becomes its target's last run. */
export function useStartSecurityRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StartSecurityRunInput) => api.security.runs.create(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["security-runs"] });
      qc.invalidateQueries({ queryKey: ["security-findings"] });
      qc.invalidateQueries({ queryKey: ["security-targets"] });
    },
  });
}

export function useCancelSecurityRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.security.runs.cancel(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["security-runs"] }),
  });
}

// ---- findings ------------------------------------------------------------------------

export function useSecurityFindings(args?: ListSecurityFindingsQuery, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.securityFindings(args),
    queryFn: () => api.security.findings.list(args),
    enabled: opts?.enabled ?? true,
  });
}

export function useSecurityFinding(id: string | null | undefined) {
  return useQuery({ queryKey: queryKeys.securityFinding(id ?? ""), queryFn: () => api.security.findings.get(id!), enabled: !!id });
}

/** Triage moves a target's open-finding count, so the target list goes stale too. */
const invalidateFindings = (qc: ReturnType<typeof useQueryClient>) => {
  qc.invalidateQueries({ queryKey: ["security-findings"] });
  qc.invalidateQueries({ queryKey: ["security-targets"] });
};

export function useUpdateSecurityFinding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateSecurityFindingInput }) => api.security.findings.update(id, body),
    onSuccess: () => invalidateFindings(qc),
  });
}

/**
 * The same decision for several findings. One request each — there is no bulk
 * route — so a partial failure is reported as a count rather than as all-or-nothing.
 */
export function useBulkUpdateSecurityFindings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, status }: { ids: string[]; status: SecurityFindingStatus }) => {
      const results = await Promise.allSettled(ids.map((id) => api.security.findings.update(id, { status })));
      const failed = results.filter((r) => r.status === "rejected").length;
      return { updated: ids.length - failed, failed };
    },
    onSettled: () => invalidateFindings(qc),
  });
}

export function useOpenSecurityFindingCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.security.findings.openCase(id),
    onSuccess: () => {
      invalidateFindings(qc);
      qc.invalidateQueries({ queryKey: ["support-cases"] });
    },
  });
}

// ---- AI analyst (Phase 5) ------------------------------------------------------------
//
// Mutations, not queries: each one calls a model, so nothing here fires on mount or on
// focus — only when somebody asks.

export function useExplainSecurityFinding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.security.findings.explain(id),
    onSuccess: (finding) => qc.setQueryData(queryKeys.securityFinding(finding.id), finding),
  });
}

export function useSuggestSecurityFix() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, stack }: { id: string; stack?: string }) => api.security.findings.suggestFix(id, stack),
    onSuccess: (finding) => qc.setQueryData(queryKeys.securityFinding(finding.id), finding),
  });
}

export function usePrioritizeSecurityFindings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (targetId?: string) => api.security.findings.prioritize(targetId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["security-findings"] }),
  });
}

export function useSecurityFindingClusters() {
  return useMutation({ mutationFn: (body: { targetId?: string; explain?: boolean }) => api.security.findings.clusters(body) });
}

export function useAnalyzeSecurityPlan() {
  return useMutation({
    mutationFn: ({ targetId, mode }: { targetId: string; mode?: "passive" | "safe_active" }) => api.security.targets.analyzePlan(targetId, mode),
  });
}
