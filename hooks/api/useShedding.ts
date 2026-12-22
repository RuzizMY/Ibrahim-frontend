// Service priority + load shedding hooks (PLAN_2 P5).
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreatePriorityInput,
  SheddingSettingsInput,
  UpdatePriorityInput,
} from "@/lib/api/endpoints/shedding";
import { queryKeys } from "./queryKeys";

/**
 * Everything a shedding write touches — the graph, the plan derived from it, the
 * controller state, and the event log — is invalidated together. They are four
 * views of one decision, and a stale plan next to a fresh graph is worse than a
 * spinner.
 */
function invalidateNode(qc: ReturnType<typeof useQueryClient>, nodeId: string) {
  qc.invalidateQueries({ queryKey: queryKeys.servicePriorities(nodeId) });
  qc.invalidateQueries({ queryKey: queryKeys.sheddingPlan(nodeId) });
  qc.invalidateQueries({ queryKey: queryKeys.sheddingState(nodeId) });
  qc.invalidateQueries({ queryKey: queryKeys.sheddingSettings(nodeId) });
  qc.invalidateQueries({ queryKey: queryKeys.sheddingEvents(nodeId) });
}

export function useServicePriorities(nodeId: string) {
  return useQuery({
    queryKey: queryKeys.servicePriorities(nodeId),
    queryFn: () => api.shedding.services.list(nodeId),
    enabled: !!nodeId,
  });
}

export function useCreateServicePriority(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Omit<CreatePriorityInput, "nodeId">) =>
      api.shedding.services.create({ ...body, nodeId }),
    onSuccess: () => invalidateNode(qc, nodeId),
  });
}

export function useUpdateServicePriority(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePriorityInput }) =>
      api.shedding.services.update(id, body),
    onSuccess: () => invalidateNode(qc, nodeId),
  });
}

export function useDeleteServicePriority(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.shedding.services.remove(id),
    onSuccess: () => invalidateNode(qc, nodeId),
  });
}

export function useSheddingSettings(nodeId: string) {
  return useQuery({
    queryKey: queryKeys.sheddingSettings(nodeId),
    queryFn: () => api.shedding.settings.get(nodeId),
    enabled: !!nodeId,
  });
}

export function useUpdateSheddingSettings(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SheddingSettingsInput) => api.shedding.settings.put(nodeId, body),
    onSuccess: () => invalidateNode(qc, nodeId),
  });
}

export function useSheddingState(nodeId: string) {
  return useQuery({
    queryKey: queryKeys.sheddingState(nodeId),
    queryFn: () => api.shedding.state(nodeId),
    enabled: !!nodeId,
  });
}

export function useSheddingPlan(nodeId: string) {
  return useQuery({
    queryKey: queryKeys.sheddingPlan(nodeId),
    queryFn: () => api.shedding.plan(nodeId),
    enabled: !!nodeId,
  });
}

export function useSheddingEvents(nodeId: string, limit = 50) {
  return useQuery({
    queryKey: queryKeys.sheddingEvents(nodeId, { limit }),
    queryFn: () => api.shedding.events({ nodeId, limit }),
    enabled: !!nodeId,
  });
}

/** Run one controller tick now — bypasses the schedule, not the guards. */
export function useEvaluateShedding(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.shedding.evaluate(nodeId),
    onSuccess: () => invalidateNode(qc, nodeId),
  });
}
