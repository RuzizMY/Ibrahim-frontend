// docs/BARE_HOST.md BK — backup destinations (workspace settings) and per-node backups.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { BackupDestinationInput, BackupPolicyInput } from "@/lib/api/endpoints/backups";
import { queryKeys } from "./queryKeys";

export function useBackupDestinations(enabled = true) {
  return useQuery({ queryKey: queryKeys.backupDestinations(), queryFn: () => api.backups.destinations.list(), enabled });
}

export function useBackupDestinationMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: queryKeys.backupDestinations() });
  return {
    create: useMutation({ mutationFn: (body: BackupDestinationInput) => api.backups.destinations.create(body), onSettled: invalidate }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: string; body: BackupDestinationInput }) => api.backups.destinations.update(id, body),
      onSettled: invalidate,
    }),
    remove: useMutation({ mutationFn: (id: string) => api.backups.destinations.remove(id), onSettled: invalidate }),
    test: useMutation({ mutationFn: (id: string) => api.backups.destinations.test(id), onSettled: invalidate }),
  };
}

/** Polls while a run or restore is in flight, so the list settles without a refresh. */
export function useNodeBackups(nodeId: string) {
  return useQuery({
    queryKey: queryKeys.nodeBackups(nodeId),
    queryFn: () => api.backups.node(nodeId),
    enabled: !!nodeId,
    refetchInterval: (q) => {
      const d = q.state.data;
      const busy =
        d?.runs.some((r) => r.status === "running") ||
        d?.restores.some((r) => r.status === "running" || r.status === "swapping");
      return busy ? 5000 : false;
    },
  });
}

export function useBackupMutations(nodeId: string) {
  const qc = useQueryClient();
  const invalidate = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.nodeBackups(nodeId) }),
      qc.invalidateQueries({ queryKey: queryKeys.backupDestinations() }),
    ]);
  return {
    createPolicy: useMutation({ mutationFn: (body: BackupPolicyInput) => api.backups.createPolicy(nodeId, body), onSettled: invalidate }),
    updatePolicy: useMutation({
      mutationFn: ({ pid, body }: { pid: string; body: BackupPolicyInput }) => api.backups.updatePolicy(nodeId, pid, body),
      onSettled: invalidate,
    }),
    deletePolicy: useMutation({ mutationFn: (pid: string) => api.backups.deletePolicy(nodeId, pid), onSettled: invalidate }),
    runNow: useMutation({ mutationFn: (pid: string) => api.backups.runNow(nodeId, pid), onSettled: invalidate }),
    download: useMutation({ mutationFn: (runId: string) => api.backups.download(nodeId, runId) }),
    restore: useMutation({
      mutationFn: ({ runId, confirm }: { runId: string; confirm: string }) => api.backups.restore(nodeId, runId, confirm),
      onSettled: invalidate,
    }),
    decide: useMutation({
      mutationFn: ({ rid, decision, confirm }: { rid: string; decision: "approve" | "reject"; confirm?: string }) =>
        api.backups.decide(nodeId, rid, decision, confirm),
      onSettled: invalidate,
    }),
    swap: useMutation({
      mutationFn: ({ rid, confirm }: { rid: string; confirm: string }) => api.backups.swap(nodeId, rid, confirm),
      onSettled: invalidate,
    }),
  };
}
