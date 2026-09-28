// Kubernetes hooks (PLAN_5 K0 + K1).
"use client";

import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { openStream } from "@/lib/api/realtime";
import type {
  ApplyManifestInput,
  BulkInput,
  CreateBindingInput,
  CreateClusterInput,
  ExecSessionInput,
  LogQuery,
  OperationInput,
  ResourceListQuery,
  SearchQuery,
  UpdateClusterInput,
} from "@/lib/api/endpoints/k8s";
import { queryKeys } from "./queryKeys";

/**
 * Live reads hit the API server on every fetch, so they carry a short staleTime
 * rather than the default zero: a tab switch between Workloads and Events should
 * not re-list every pod in the cluster.
 */
const LIVE_STALE_MS = 10_000;

export function useK8sMeta() {
  return useQuery({ queryKey: queryKeys.k8sMeta(), queryFn: () => api.k8s.meta(), staleTime: 60 * 60_000 });
}

// ---- cluster registry (K0) ------------------------------------------------

export function useClusters(
  args?: Parameters<typeof api.k8s.clusters.list>[0],
  opts?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.k8sClusters(args),
    queryFn: () => api.k8s.clusters.list(args),
    // health is written by a 60s backend probe; matching it here keeps the fleet
    // page current without asking every open tab to poll the API servers
    refetchInterval: 60_000,
    enabled: opts?.enabled ?? true,
  });
}

export function useCluster(id: string) {
  return useQuery({
    queryKey: queryKeys.k8sCluster(id),
    queryFn: () => api.k8s.clusters.get(id),
    enabled: !!id,
  });
}

export function useClusterHealth(id: string, limit = 30) {
  return useQuery({
    queryKey: queryKeys.k8sClusterHealth(id, limit),
    queryFn: () => api.k8s.clusters.health(id, limit),
    enabled: !!id,
  });
}

export function useAdoptable(args?: { cloudAccountId?: string; region?: string }) {
  return useQuery({ queryKey: queryKeys.k8sAdoptable(args), queryFn: () => api.k8s.adoptable(args) });
}

function invalidateClusters(qc: ReturnType<typeof useQueryClient>, id?: string) {
  qc.invalidateQueries({ queryKey: queryKeys.k8sClusters() });
  qc.invalidateQueries({ queryKey: queryKeys.k8sAdoptable() });
  if (id) {
    qc.invalidateQueries({ queryKey: queryKeys.k8sCluster(id) });
    qc.invalidateQueries({ queryKey: queryKeys.k8sClusterHealth(id) });
  }
}

export function useCreateCluster() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateClusterInput) => api.k8s.clusters.create(body),
    onSuccess: (cluster) => invalidateClusters(qc, cluster.id),
  });
}

export function useUpdateCluster() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateClusterInput }) => api.k8s.clusters.update(id, body),
    onSuccess: (cluster) => invalidateClusters(qc, cluster.id),
  });
}

export function useDeleteCluster() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.k8s.clusters.remove(id),
    onSuccess: () => invalidateClusters(qc),
  });
}

export function useTestCluster() {
  return useMutation({ mutationFn: (id: string) => api.k8s.clusters.test(id) });
}

/** Probe now — writes a health snapshot, so the cluster row is refreshed too. */
export function useProbeCluster() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.k8s.clusters.probe(id),
    onSuccess: (_res, id) => invalidateClusters(qc, id),
  });
}

// ---- read model (K1) -------------------------------------------------------

export function useK8sResources(clusterId: string, kind: string, query?: ResourceListQuery, enabled = true) {
  return useQuery({
    queryKey: queryKeys.k8sResources(clusterId, kind, query),
    queryFn: () => api.k8s.resources.list(clusterId, kind, query),
    enabled: enabled && !!clusterId && !!kind,
    staleTime: LIVE_STALE_MS,
  });
}

export function useK8sResource(clusterId: string, kind: string, namespace: string, name: string) {
  return useQuery({
    queryKey: queryKeys.k8sResource(clusterId, kind, namespace, name),
    queryFn: () =>
      namespace
        ? api.k8s.resources.get(clusterId, kind, namespace, name)
        : api.k8s.resources.getCluster(clusterId, kind, name),
    enabled: !!clusterId && !!kind && !!name,
  });
}

export function useK8sOwners(clusterId: string, kind: string, namespace: string, name: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.k8sOwners(clusterId, kind, namespace, name),
    queryFn: () => api.k8s.resources.owners(clusterId, kind, namespace, name),
    enabled: enabled && !!clusterId && !!namespace && !!name,
  });
}

export function useK8sOverview(clusterId: string) {
  return useQuery({
    queryKey: queryKeys.k8sOverview(clusterId),
    queryFn: () => api.k8s.overview(clusterId),
    enabled: !!clusterId,
    staleTime: LIVE_STALE_MS,
  });
}

export function useK8sEvents(
  clusterId: string,
  query?: { namespace?: string; name?: string; kind?: string; limit?: number },
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.k8sEvents(clusterId, query),
    queryFn: () => api.k8s.events(clusterId, query),
    enabled: enabled && !!clusterId,
    staleTime: LIVE_STALE_MS,
  });
}

/**
 * Pod logs. Not streamed: the backend returns a bounded tail, and a crashlooping
 * container's last 500 lines is the thing being read — a follow stream on a pod
 * that keeps dying reconnects more than it delivers.
 */
export function useK8sLogs(clusterId: string, query: LogQuery | null) {
  return useQuery({
    queryKey: queryKeys.k8sLogs(clusterId, query ?? undefined),
    queryFn: () => api.k8s.logs(clusterId, query!),
    enabled: !!clusterId && !!query?.pod && !!query?.namespace,
  });
}

export function useK8sNodeMetrics(clusterId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.k8sNodeMetrics(clusterId),
    queryFn: () => api.k8s.metrics.nodes(clusterId),
    enabled: enabled && !!clusterId,
    staleTime: LIVE_STALE_MS,
  });
}

export function useK8sPodMetrics(clusterId: string, namespace?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.k8sPodMetrics(clusterId, namespace),
    queryFn: () => api.k8s.metrics.pods(clusterId, namespace),
    enabled: enabled && !!clusterId,
    staleTime: LIVE_STALE_MS,
  });
}

// ---- operations (K2) -------------------------------------------------------

/**
 * Run a mutating verb. Everything the verb could have changed is invalidated:
 * the resource lists, the object itself, the namespace rollup, and the operations
 * log. A stale table next to a fresh "restarted" toast is worse than a spinner.
 */
export function useK8sOperation(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OperationInput) => api.k8s.ops.run(clusterId, input),
    onSuccess: () => {
      qc.invalidateQueries({
        predicate: (q) =>
          (q.queryKey[0] === "k8s-resources" || q.queryKey[0] === "k8s-resource") && q.queryKey[2] === clusterId,
      });
      qc.invalidateQueries({ queryKey: queryKeys.k8sOverview(clusterId) });
      qc.invalidateQueries({ queryKey: queryKeys.k8sOperations() });
    },
  });
}

export function useK8sOperations(query?: Parameters<typeof api.k8s.operations>[0]) {
  return useQuery({
    queryKey: queryKeys.k8sOperations(query),
    queryFn: () => api.k8s.operations(query),
  });
}

/**
 * Manifest apply / YAML edit / delete -f. A preview (`dryRun: true`) changes
 * nothing, so only a real write invalidates — the lists it could have moved,
 * the object reads, and the operations log it was recorded in.
 */
export function useK8sApply(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ApplyManifestInput) => api.k8s.ops.apply(clusterId, input),
    onSuccess: (_data, input) => {
      if (input.dryRun !== false) return;
      qc.invalidateQueries({
        predicate: (q) =>
          ["k8s-resources", "k8s-resource", "k8s-events"].includes(String(q.queryKey[0])) &&
          q.queryKey[2] === clusterId,
      });
      qc.invalidateQueries({ queryKey: queryKeys.k8sOverview(clusterId) });
      qc.invalidateQueries({ queryKey: queryKeys.k8sOperations() });
    },
  });
}

/** The object as editable YAML. Never cached across opens — a stale buffer is a guaranteed conflict. */
export function useK8sEditable(
  clusterId: string,
  target: { kind: string; namespace: string; name: string } | null,
) {
  return useQuery({
    queryKey: queryKeys.k8sEditable(clusterId, target?.kind ?? "", target?.namespace ?? "", target?.name ?? ""),
    queryFn: () => api.k8s.ops.editable(clusterId, target!),
    enabled: !!clusterId && !!target,
    staleTime: 0,
    gcTime: 0,
  });
}

/** Polls while a rollout is still progressing, then stops. */
export function useRolloutStatus(
  clusterId: string,
  target: { kind?: string; namespace: string; name: string } | null,
) {
  return useQuery({
    queryKey: queryKeys.k8sRollout(clusterId, target ?? undefined),
    queryFn: () => api.k8s.ops.rollout(clusterId, target!),
    enabled: !!clusterId && !!target?.name && !!target?.namespace,
    refetchInterval: (query) => (query.state.data?.complete === false ? 3000 : false),
  });
}

// ---- role bindings (K2) ----------------------------------------------------

export function useK8sBindings(query?: { subjectId?: string; clusterId?: string }) {
  return useQuery({ queryKey: queryKeys.k8sBindings(query), queryFn: () => api.k8s.rbac.list(query) });
}

export function useCreateK8sBinding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateBindingInput) => api.k8s.rbac.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.k8sBindings() }),
  });
}

export function useUpdateK8sBinding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<CreateBindingInput> }) => api.k8s.rbac.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.k8sBindings() }),
  });
}

export function useDeleteK8sBinding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.k8s.rbac.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.k8sBindings() }),
  });
}

// ---- fleet (K3) ------------------------------------------------------------

/**
 * The fleet rollup. Polled on the same 60s cadence as the backend health probe
 * that feeds it — asking more often cannot produce a newer number, it can only
 * produce the same one again.
 */
export function useK8sFleet() {
  return useQuery({
    queryKey: queryKeys.k8sFleet(),
    queryFn: () => api.k8s.fleet(),
    refetchInterval: 60_000,
  });
}

/**
 * Cross-cluster search. Served from the backend's resource cache, so this is one
 * database query no matter how many clusters are selected — and `enabled` keeps
 * it from firing on an empty form.
 */
export function useK8sSearch(query: SearchQuery, enabled = true) {
  return useQuery({
    queryKey: queryKeys.k8sSearch(query),
    queryFn: () => api.k8s.search(query),
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useK8sCompare(clusterIds: string[]) {
  return useQuery({
    queryKey: queryKeys.k8sCompare(clusterIds),
    queryFn: () => api.k8s.compare(clusterIds),
    enabled: clusterIds.length >= 2,
  });
}

/**
 * The bulk primitive. A dry run changes nothing, so it invalidates nothing; a
 * real run may have touched health, the cache and the operations log on every
 * selected cluster, so it drops all three.
 */
export function useK8sBulk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BulkInput) => api.k8s.bulk(body),
    onSuccess: (result) => {
      if (result.dryRun) return;
      // by domain rather than by exact key: a bulk run can touch any cluster in
      // the selection, and each of these keys is also parameterized by a query
      const touched = new Set([
        "k8s-clusters",
        "k8s-fleet",
        "k8s-search",
        "k8s-operations",
        "k8s-resources",
        "k8s-overview",
      ]);
      qc.invalidateQueries({ predicate: (q) => touched.has(String(q.queryKey[0])) });
    },
  });
}

/** Opens a pod-exec or kubectl-interpreter session; the caller drives the socket. */
export function useOpenK8sExec(clusterId: string) {
  return useMutation({ mutationFn: (body: ExecSessionInput) => api.k8s.exec(clusterId, body) });
}

/**
 * The cluster's cache-sync channel. The backend publishes one event per poll pass,
 * which is the signal to drop the live resource queries for that cluster — the
 * event says "the cluster changed", not "here is the change".
 */
export function useClusterStream(clusterId: string | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!clusterId) return;
    let close: (() => void) | undefined;
    let cancelled = false;
    void openStream(`k8s:cluster:${clusterId}`, {
      events: {
        "k8s.cache.synced": () => {
          qc.invalidateQueries({ queryKey: queryKeys.k8sOverview(clusterId) });
          qc.invalidateQueries({ queryKey: queryKeys.k8sCluster(clusterId) });
          // keys are [domain, workspaceId, clusterId, ...] — match on the cluster
          // slot so a sync on one cluster does not refetch the whole fleet
          qc.invalidateQueries({
            predicate: (q) => q.queryKey[0] === "k8s-resources" && q.queryKey[2] === clusterId,
          });
        },
      },
    }).then((handle) => {
      if (cancelled) handle.close();
      else close = handle.close;
    });
    return () => {
      cancelled = true;
      close?.();
    };
  }, [clusterId, qc]);
}
