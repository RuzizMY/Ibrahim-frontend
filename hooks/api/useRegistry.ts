// KUBERNETES.md §28 CS4 — the workspace's container registry.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { SaveRegistryInput } from "@/lib/api/endpoints/registry";
import { queryKeys } from "./queryKeys";

export function useContainerRegistry() {
  return useQuery({ queryKey: queryKeys.containerRegistry(), queryFn: () => api.registry.get() });
}

/** An auth ping with what was typed. Stores nothing, so it invalidates nothing. */
export function useTestContainerRegistry() {
  return useMutation({ mutationFn: (body: SaveRegistryInput) => api.registry.test(body) });
}

function useRegistryWrite<TArgs>(mutationFn: (args: TArgs) => ReturnType<typeof api.registry.save>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.containerRegistry() });
      // the setup checklist reads the registry and the pull secret it just rewrote
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "k8s-setup" });
    },
  });
}

export const useSaveContainerRegistry = () => useRegistryWrite((body: SaveRegistryInput) => api.registry.save(body));
export const useRemoveContainerRegistry = () => useRegistryWrite((_: void) => api.registry.remove());
