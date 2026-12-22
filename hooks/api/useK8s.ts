// Kubernetes hooks (PLAN_5 K0 + K1).
"use client";

import { useEffect, useMemo } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { openStream } from "@/lib/api/realtime";
import type {
  ApplyManifestInput,
  BlueprintInput,
  BulkInput,
  CreateBindingInput,
  CreateClusterInput,
  ExecSessionInput,
  HelmReleaseInput,
  CostRate,
  LogQuery,
  OperationInput,
  OwnerRuleInput,
  ResourceListQuery,
  SearchQuery,
  SetupFixInput,
  SetupRoutingInput,
  UpdateClusterInput,
} from "@/lib/api/endpoints/k8s";
import {
  buildWorkloads,
  capacityIssues,
  nodeIssues,
  sortIssues,
  trafficIssues,
  workloadIssue,
  type K8sIssue,
  type PodUsage,
  type Workload,
} from "@/lib/k8s-workloads";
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
          ["k8s-resources", "k8s-resource", "k8s-events", "k8s-traffic", "k8s-node-pools"].includes(String(q.queryKey[0])) &&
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

// ---- Helm releases (KUBERNETES.md §9) ----------------------------------------

export function useHelmRepos() {
  return useQuery({ queryKey: queryKeys.k8sHelmRepos(), queryFn: () => api.k8s.helm.repos.list() });
}

export function useAddHelmRepo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; url: string }) => api.k8s.helm.repos.add(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.k8sHelmRepos() }),
  });
}

export function useRemoveHelmRepo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (repoId: string) => api.k8s.helm.repos.remove(repoId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.k8sHelmRepos() }),
  });
}

/** The repository's index is cached server-side for minutes, so a search is cheap to repeat. */
export function useHelmCharts(repoId: string | null, q: string) {
  return useQuery({
    queryKey: queryKeys.k8sHelmCharts(repoId ?? "", q),
    queryFn: () => api.k8s.helm.repos.charts(repoId!, q),
    enabled: !!repoId,
    staleTime: 60_000,
  });
}

/** Downloads and unpacks the chart on the server to read its values — fetched only once a chart is chosen. */
export function useHelmChart(repoId: string | null, chart: string | null, version?: string) {
  return useQuery({
    queryKey: queryKeys.k8sHelmChart(repoId ?? "", chart ?? "", version),
    queryFn: () => api.k8s.helm.repos.chart(repoId!, chart!, version),
    enabled: !!repoId && !!chart,
    staleTime: 5 * 60_000,
  });
}

export function useHelmReleases(clusterId: string, namespace?: string) {
  return useQuery({
    queryKey: queryKeys.k8sHelmReleases(clusterId, namespace),
    queryFn: () => api.k8s.helm.releases.list(clusterId, namespace),
    enabled: !!clusterId,
    staleTime: LIVE_STALE_MS,
  });
}

export function useHelmRelease(clusterId: string, namespace: string, name: string, revision?: number) {
  return useQuery({
    queryKey: queryKeys.k8sHelmRelease(clusterId, namespace, name, revision),
    queryFn: () => api.k8s.helm.releases.get(clusterId, namespace, name, revision),
    enabled: !!clusterId && !!namespace && !!name,
    staleTime: 0,
  });
}

/** A preview changes nothing; only a real write moves the release lists and whatever it applied. */
export function useHelmReleaseRun(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: HelmReleaseInput) => api.k8s.helm.releases.run(clusterId, input),
    onSuccess: (_data, input) => {
      if (input.dryRun !== false) return;
      qc.invalidateQueries({
        predicate: (q) =>
          ["k8s-helm-releases", "k8s-helm-release", "k8s-resources", "k8s-resource", "k8s-events", "k8s-baseline"].includes(
            String(q.queryKey[0]),
          ) && q.queryKey[2] === clusterId,
      });
      // a blueprint's status is keyed by blueprint, not cluster — any of them may name this one
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "k8s-blueprint-status" });
      qc.invalidateQueries({ queryKey: queryKeys.k8sOverview(clusterId) });
      qc.invalidateQueries({ queryKey: queryKeys.k8sOperations() });
    },
  });
}

// ---- §13 node pools + §12 upgrade preflight -----------------------------------

/** Lists every node and every running pod, so it is not polled: Refresh re-reads it. */
export function useNodePools(clusterId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.k8sNodePools(clusterId),
    queryFn: () => api.k8s.nodePools(clusterId),
    enabled: enabled && !!clusterId,
    staleTime: LIVE_STALE_MS,
  });
}

// ---- §11 add-on catalog + blueprints ------------------------------------------

export function useAddons() {
  return useQuery({ queryKey: queryKeys.k8sAddons(), queryFn: () => api.k8s.addons(), staleTime: 60 * 60_000 });
}

export function useBlueprints() {
  return useQuery({ queryKey: queryKeys.k8sBlueprints(), queryFn: () => api.k8s.blueprints.list() });
}

/**
 * Live: it reads each assigned cluster's Helm records. Not polled — a baseline
 * moves when somebody installs something, and the screen refetches after that.
 */
export function useBlueprintStatus(id: string | null) {
  return useQuery({
    queryKey: queryKeys.k8sBlueprintStatus(id ?? ""),
    queryFn: () => api.k8s.blueprints.status(id!),
    enabled: !!id,
    staleTime: LIVE_STALE_MS,
  });
}

export function useClusterBaseline(clusterId: string) {
  return useQuery({
    queryKey: queryKeys.k8sBaseline(clusterId),
    queryFn: () => api.k8s.blueprints.baseline(clusterId),
    enabled: !!clusterId,
    staleTime: LIVE_STALE_MS,
  });
}

export function useSaveBlueprint() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: BlueprintInput }) =>
      id ? api.k8s.blueprints.update(id, body) : api.k8s.blueprints.create(body),
    onSuccess: (bp) => {
      qc.invalidateQueries({ queryKey: queryKeys.k8sBlueprints() });
      qc.invalidateQueries({ queryKey: queryKeys.k8sBlueprintStatus(bp.id) });
      for (const c of bp.clusters) qc.invalidateQueries({ queryKey: queryKeys.k8sBaseline(c.clusterId) });
    },
  });
}

export function useDeleteBlueprint() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.k8s.blueprints.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.k8sBlueprints() }),
  });
}

/** A plan for the Helm dialog. It writes nothing, so there is nothing to invalidate. */
export function useBlueprintPlan(id: string) {
  return useMutation({
    mutationFn: (body: { clusterId: string; itemId: string }) => api.k8s.blueprints.plan(id, body),
  });
}

// ---- §28 cluster setup ------------------------------------------------------

/**
 * The readiness checklist. Not polled: every line is a live read of the cluster,
 * and the panel refetches after a fix lands, which is the only time it changes.
 */
export function useClusterSetup(clusterId: string | null, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.k8sSetup(clusterId ?? ""),
    queryFn: () => api.k8s.setup.get(clusterId!),
    enabled: !!clusterId && (opts?.enabled ?? true),
    staleTime: LIVE_STALE_MS,
    retry: false,
  });
}

/** Plan a fix. Only `pull-secret` and a non-dry-run `certificate` write anything. */
export function useClusterSetupFix(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SetupFixInput) => api.k8s.setup.fix(clusterId, input),
    onSuccess: (plan, input) => {
      const wrote = plan.kind === "done" || (plan.kind === "applied" && input.fix === "certificate" && input.dryRun === false);
      if (wrote) qc.invalidateQueries({ queryKey: queryKeys.k8sSetup(clusterId) });
    },
  });
}

export function useClusterSetupRouting(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SetupRoutingInput) => api.k8s.setup.routing(clusterId, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.k8sSetup(clusterId) });
      qc.invalidateQueries({ queryKey: queryKeys.deployTargets() });
    },
  });
}

// ---- §7 · §8 · §20 traffic paths ---------------------------------------------

/** The joined traffic path. Nine list calls against the API server, so it is not polled. */
export function useK8sTraffic(clusterId: string | null, namespace?: string, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.k8sTraffic(clusterId ?? "", namespace),
    queryFn: () => api.k8s.traffic.get(clusterId!, namespace),
    enabled: !!clusterId && (opts?.enabled ?? true),
    staleTime: LIVE_STALE_MS,
  });
}

export function useK8sTrafficTimeline(
  clusterId: string,
  query: { namespace: string; service: string; hours?: number } | null,
) {
  return useQuery({
    queryKey: queryKeys.k8sTrafficTimeline(clusterId, query ?? undefined),
    queryFn: () => api.k8s.traffic.timeline(clusterId, query!),
    enabled: !!clusterId && !!query,
    staleTime: LIVE_STALE_MS,
  });
}

// ---- docs/KUBE.md workload workspace + issues ---------------------------------

const WORKLOAD_READS = [
  "deployments",
  "statefulsets",
  "daemonsets",
  "cronjobs",
  "jobs",
  "replicasets",
  "pods",
  "services",
  "ingresses",
] as const;

/**
 * Applications assembled from the live lists the cluster page already reads
 * (`lib/k8s-workloads.ts`). Nine list calls, each cached by the same key the
 * resource browser uses, so switching between the two views re-lists nothing.
 */
export function useClusterWorkloads(clusterId: string | null, namespace?: string, opts?: { enabled?: boolean }) {
  const enabled = !!clusterId && (opts?.enabled ?? true);
  const query = { ...(namespace ? { namespace } : {}), limit: 500 };
  const reads = useQueries({
    queries: WORKLOAD_READS.map((kind) => ({
      queryKey: queryKeys.k8sResources(clusterId ?? "", kind, query),
      queryFn: () => api.k8s.resources.list(clusterId!, kind, query),
      enabled,
      staleTime: LIVE_STALE_MS,
    })),
  });
  const usage = useK8sPodMetrics(clusterId ?? "", namespace, enabled);

  const stamps = reads.map((r) => r.dataUpdatedAt).join(",");
  const workloads = useMemo<Workload[]>(() => {
    const items = Object.fromEntries(WORKLOAD_READS.map((kind, i) => [kind, reads[i]!.data?.items ?? []]));
    return buildWorkloads({
      ...items,
      podUsage: usage.data?.available ? (usage.data.items as unknown as PodUsage[]) : null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stamps` changes exactly when a list does
  }, [stamps, usage.dataUpdatedAt]);

  const failed = reads.filter((r) => r.isError);
  return {
    workloads,
    isLoading: reads.some((r) => r.isLoading),
    isFetching: reads.some((r) => r.isFetching),
    /** the first failed list — a missing kind is reported, never read as "none" */
    error: failed[0]?.error ?? null,
    unread: WORKLOAD_READS.filter((_, i) => reads[i]!.isError),
    metricsAvailable: usage.data?.available ?? null,
    refetch: () => {
      reads.forEach((r) => r.refetch());
      usage.refetch();
    },
  };
}

/**
 * Every plain-language issue for one cluster: workloads, machines, traffic
 * paths and pool capacity. Each source is optional — one that failed to read
 * is listed in `unread` rather than silently contributing nothing.
 */
export function useClusterIssues(clusterId: string | null, namespace?: string, opts?: { enabled?: boolean }) {
  const enabled = !!clusterId && (opts?.enabled ?? true);
  const work = useClusterWorkloads(clusterId, namespace, { enabled });
  const nodes = useK8sResources(clusterId ?? "", "nodes", { limit: 500 }, enabled);
  const traffic = useK8sTraffic(clusterId, namespace || undefined, { enabled });
  const pools = useNodePools(clusterId ?? "", enabled);

  const issues = useMemo<K8sIssue[]>(
    () =>
      sortIssues([
        ...work.workloads.map((w) => workloadIssue(w)).filter((i): i is K8sIssue => i !== null),
        ...nodeIssues(nodes.data?.items ?? []),
        ...trafficIssues(traffic.data),
        ...capacityIssues(pools.data),
      ]),
    [work.workloads, nodes.data, traffic.data, pools.data],
  );

  const unread = [
    ...work.unread,
    ...(nodes.isError ? ["nodes"] : []),
    ...(traffic.isError ? ["traffic"] : []),
    ...(pools.isError ? ["node pools"] : []),
  ];
  return {
    issues,
    workloads: work.workloads,
    pools: pools.data,
    isLoading: work.isLoading || nodes.isLoading,
    isFetching: work.isFetching || nodes.isFetching || traffic.isFetching || pools.isFetching,
    error: work.error,
    unread,
    metricsAvailable: work.metricsAvailable,
    refetch: () => {
      work.refetch();
      nodes.refetch();
      traffic.refetch();
      pools.refetch();
    },
  };
}

// ---- docs/KUBE.md phase 5: insights · cost · forecast · ownership ----------------

/** What the rest of the platform knows about each workload. Live k8s reads + joins, so cached briefly. */
export function useWorkloadInsights(clusterId: string | null, namespace?: string, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.k8sWorkloadInsights(clusterId ?? "", namespace),
    queryFn: () => api.k8s.workloadInsights(clusterId!, namespace),
    enabled: !!clusterId && (opts?.enabled ?? true),
    staleTime: 30_000,
  });
}

/** Lists every node and pod, so it is not polled. */
export function useClusterCost(clusterId: string | null, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.k8sCost(clusterId ?? ""),
    queryFn: () => api.k8s.cost(clusterId!),
    enabled: !!clusterId && (opts?.enabled ?? true),
    staleTime: 60_000,
  });
}

export function useCostRate(clusterId: string) {
  return useQuery({ queryKey: queryKeys.k8sCostRate(clusterId), queryFn: () => api.k8s.costRate.get(clusterId), enabled: !!clusterId });
}

export function useSetCostRate(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CostRate | null): Promise<void> => {
      if (body) await api.k8s.costRate.set(clusterId, body);
      else await api.k8s.costRate.clear(clusterId);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.k8sCostRate(clusterId) });
      qc.invalidateQueries({ queryKey: queryKeys.k8sCost(clusterId) });
    },
  });
}

/** Read from stored daily rows — no cluster call. */
export function useCapacityForecast(clusterId: string | null, days = 30) {
  return useQuery({
    queryKey: queryKeys.k8sForecast(clusterId ?? "", days),
    queryFn: () => api.k8s.capacityForecast(clusterId!, days),
    enabled: !!clusterId,
  });
}

export function useOwnerRules(query?: { clusterId?: string; namespace?: string }) {
  return useQuery({ queryKey: queryKeys.k8sOwnerRules(query), queryFn: () => api.k8s.ownerRules.list(query) });
}

/** Create or edit an ownership rule; both move every resolved owner, so insights refetch too. */
export function useSaveOwnerRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { id?: string; body: OwnerRuleInput }) => {
      if (!args.id) return api.k8s.ownerRules.create(args.body);
      const { team, ownerUserId, contact, escalation, runbookUrl, notes } = args.body;
      return api.k8s.ownerRules.update(args.id, {
        ...(team !== undefined ? { team } : {}),
        ...(ownerUserId !== undefined ? { ownerUserId } : {}),
        ...(contact !== undefined ? { contact } : {}),
        ...(escalation !== undefined ? { escalation } : {}),
        ...(runbookUrl !== undefined ? { runbookUrl } : {}),
        ...(notes !== undefined ? { notes } : {}),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.k8sOwnerRules() });
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "k8s-workload-insights" });
    },
  });
}

export function useDeleteOwnerRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.k8s.ownerRules.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.k8sOwnerRules() });
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "k8s-workload-insights" });
    },
  });
}
