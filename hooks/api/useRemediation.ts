// Remediation hooks (PLAN_2 P4): policies, executions, kill-switch, maintenance windows.
"use client";

import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreatePolicyInput,
  CreateWindowInput,
  ExecutionQuery,
  RemediationExecution,
  RemediationTarget,
  UpdatePolicyInput,
} from "@/lib/api/endpoints/remediation";
import { remediationStream, type StreamHandle } from "@/lib/api/realtime";
import { queryKeys } from "./queryKeys";

// --- settings / kill-switch --------------------------------------------------

export function useRemediationSettings() {
  return useQuery({
    queryKey: queryKeys.remediationSettings(),
    queryFn: () => api.remediation.settings.get(),
  });
}

export function useSetKillSwitch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { killSwitch: boolean; reason?: string }) => api.remediation.settings.set(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.remediationSettings() }),
  });
}

// --- policies -----------------------------------------------------------------

export function useRemediationPolicies(args?: { limit?: number; cursor?: string }) {
  return useQuery({
    queryKey: queryKeys.remediationPolicies(args),
    queryFn: () => api.remediation.policies.list(args),
  });
}

export function useRemediationPolicy(id: string) {
  return useQuery({
    queryKey: queryKeys.remediationPolicy(id),
    queryFn: () => api.remediation.policies.get(id),
    enabled: !!id,
  });
}

export function useRemediationActions() {
  return useQuery({
    queryKey: queryKeys.remediationActions(),
    queryFn: () => api.remediation.actions(),
    staleTime: 60 * 60 * 1000, // the action set only changes on deploy
  });
}

export function useCreatePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreatePolicyInput) => api.remediation.policies.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["remediation-policies"] }),
  });
}

export function useUpdatePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePolicyInput }) =>
      api.remediation.policies.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["remediation-policies"] }),
  });
}

export function useDeletePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.remediation.policies.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["remediation-policies"] }),
  });
}

export function useRunPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, nodeId, dryRun }: { id: string; nodeId?: string; dryRun?: boolean }) =>
      api.remediation.policies.run(id, { nodeId, dryRun }),
    // the run is enqueued, not finished — the execution list picks it up over SSE
    onSuccess: () => qc.invalidateQueries({ queryKey: ["remediation-executions"] }),
  });
}

/** Blast-radius preview for the builder: which hosts this target hits right now. */
export function useTargetPreview(target: RemediationTarget | null) {
  return useQuery({
    queryKey: queryKeys.remediationTargetPreview(target ?? {}),
    queryFn: () => api.remediation.policies.previewTarget(target!),
    enabled: !!target,
  });
}

// --- executions ------------------------------------------------------------------

export function useRemediationExecutions(args?: ExecutionQuery) {
  return useQuery({
    queryKey: queryKeys.remediationExecutions(args),
    queryFn: () => api.remediation.executions.list(args),
  });
}

export function useRemediationExecution(id: string) {
  return useQuery({
    queryKey: queryKeys.remediationExecution(id),
    queryFn: () => api.remediation.executions.get(id),
    enabled: !!id,
  });
}

/**
 * Live execution feed. The frame carries only the envelope (id, status, timings),
 * not the step log, so this invalidates rather than patching in place — the detail
 * a reader wants after a run finishes is exactly the part the frame omits.
 */
export function useRemediationStream(workspaceId: string | null | undefined, enabled = true) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!workspaceId || !enabled) return;
    let handle: StreamHandle | null = null;
    let cancelled = false;

    const onFrame = (event: MessageEvent) => {
      let frame: Partial<RemediationExecution> & { executionId?: string };
      try {
        frame = JSON.parse(event.data);
      } catch {
        return;
      }
      qc.invalidateQueries({ queryKey: ["remediation-executions"] });
      if (frame.executionId) {
        qc.invalidateQueries({ queryKey: queryKeys.remediationExecution(frame.executionId) });
      }
    };

    void remediationStream(workspaceId, {
      events: { started: onFrame, finished: onFrame, skipped: onFrame },
    }).then((h) => {
      // the effect may have been torn down while the ticket was in flight
      if (cancelled) h.close();
      else handle = h;
    });

    return () => {
      cancelled = true;
      handle?.close();
    };
  }, [workspaceId, enabled, qc]);
}

// --- maintenance windows -----------------------------------------------------------

export function useMaintenanceWindows() {
  return useQuery({
    queryKey: queryKeys.maintenanceWindows(),
    queryFn: () => api.remediation.windows.list(),
  });
}

export function useCreateWindow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateWindowInput) => api.remediation.windows.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.maintenanceWindows() }),
  });
}

export function useUpdateWindow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<CreateWindowInput> }) =>
      api.remediation.windows.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.maintenanceWindows() }),
  });
}

export function useDeleteWindow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.remediation.windows.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.maintenanceWindows() }),
  });
}
