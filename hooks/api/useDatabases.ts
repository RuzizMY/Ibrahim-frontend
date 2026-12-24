"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";
import type { AttachInput, ClusterDatabaseInput, ManagedDatabase } from "@/lib/api/endpoints/databases";
import type { DatabaseInput } from "@/lib/api/endpoints/infra";

import { queryKeys } from "./queryKeys";

/** Every database in the workspace. Polls faster while one is being created. */
export function useManagedDatabases() {
  return useQuery({
    queryKey: queryKeys.managedDatabases(),
    queryFn: () => api.managedDatabases.list(),
    refetchInterval: (q) => (q.state.data?.items.some((d) => d.state === "creating" || d.state === "starting") ? 4000 : 30_000),
  });
}

/** Namespaces and storage classes of one cluster — asked only while it is the picked place. */
export function useClusterDatabaseOptions(clusterId: string | null) {
  return useQuery({
    queryKey: queryKeys.clusterDatabaseOptions(clusterId ?? ""),
    queryFn: () => api.managedDatabases.clusterOptions(clusterId!),
    enabled: !!clusterId,
    staleTime: 30_000,
  });
}

/** What the database printed. Asks its server or cluster, so only while open. */
export function useManagedDatabaseLogs(db: ManagedDatabase | null) {
  return useQuery({
    queryKey: queryKeys.managedDatabaseLogs(db?.id ?? ""),
    queryFn: () => api.managedDatabases.logs(db!),
    enabled: !!db,
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 0,
  });
}

export function useManagedDatabaseMutations() {
  const qc = useQueryClient();
  const invalidate = (db?: ManagedDatabase | null, nodeId?: string) => {
    void qc.invalidateQueries({ queryKey: queryKeys.managedDatabases() });
    // the server's own Databases view reads the same rows
    const node = nodeId ?? (db?.place.kind === "node" ? db.place.nodeId : null);
    if (node) void qc.invalidateQueries({ queryKey: queryKeys.hostDatabases(node) });
  };
  return {
    createOnHost: useMutation({
      mutationFn: ({ nodeId, body }: { nodeId: string; body: DatabaseInput }) => api.infra.databases.create(nodeId, body),
      onSettled: (_d, _e, v) => invalidate(null, v.nodeId),
    }),
    createInCluster: useMutation({
      mutationFn: ({ clusterId, body }: { clusterId: string; body: ClusterDatabaseInput }) => api.managedDatabases.createInCluster(clusterId, body),
      onSettled: () => invalidate(),
    }),
    enableHost: useMutation({ mutationFn: (nodeId: string) => api.infra.databases.enable(nodeId), onSettled: (_d, _e, nodeId) => invalidate(null, nodeId) }),
    retry: useMutation({ mutationFn: (db: ManagedDatabase) => api.managedDatabases.retry(db), onSettled: (_d, _e, db) => invalidate(db) }),
    /** a mutation, not a query: a reveal is audited, so it must never refetch by itself */
    reveal: useMutation({ mutationFn: (db: ManagedDatabase) => api.managedDatabases.credentials(db) }),
    control: useMutation({
      mutationFn: ({ db, op }: { db: ManagedDatabase; op: "start" | "stop" | "restart" }) => api.managedDatabases.control(db, op),
      onSettled: (_d, _e, v) => invalidate(v.db),
    }),
    remove: useMutation({
      mutationFn: ({ db, confirm, forget }: { db: ManagedDatabase; confirm: string; forget?: boolean }) => api.managedDatabases.remove(db, { confirm, forget }),
      onSettled: (_d, _e, v) => invalidate(v.db),
    }),
    /** `dryRun` answers whether the two can reach each other and writes nothing */
    attach: useMutation({
      mutationFn: ({ db, body }: { db: ManagedDatabase; body: AttachInput }) => api.managedDatabases.attach(db.id, body),
      onSuccess: (res, v) => {
        if (res.attached) void qc.invalidateQueries({ queryKey: queryKeys.applicationVars(v.body.applicationId, v.body.environmentId) });
      },
    }),
  };
}
