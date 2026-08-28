// State machine hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CreateMachineInput, UpdateMachineInput } from "@/lib/api/endpoints/state-machines";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useStateMachines(args?: ListQuery & { status?: "active" | "paused" }) {
  return useQuery({
    queryKey: queryKeys.stateMachines(args),
    queryFn: () => api.stateMachines.list(args),
  });
}

export function useStateMachine(id: string) {
  return useQuery({
    queryKey: queryKeys.stateMachines({ id }),
    queryFn: () => api.stateMachines.get(id),
    enabled: !!id,
  });
}

export function useMachineInstances(
  id: string,
  args?: ListQuery & { state?: string; status?: "running" | "completed" | "failed" },
) {
  return useQuery({
    queryKey: queryKeys.stateMachines({ id, instances: true, ...args }),
    queryFn: () => api.stateMachines.instances.list(id, args),
    enabled: !!id,
  });
}

export function useCreateStateMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateMachineInput) => api.stateMachines.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["state-machines"] }),
  });
}

export function useUpdateStateMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateMachineInput }) =>
      api.stateMachines.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["state-machines"] }),
  });
}

export function useDeleteStateMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.stateMachines.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["state-machines"] }),
  });
}
