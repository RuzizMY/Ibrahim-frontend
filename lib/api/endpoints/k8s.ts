// Kubernetes management (PLAN_5 K0 + K1).
//
// K0 is the cluster registry: a cluster is finally its own entity instead of
// something implied by a deploy target. K1 is the generic read model — one
// endpoint shape per kind, one summary shape back, so a table can render a kind
// the UI has never been taught about.
//
// Nothing here replaces `/infra/k8s/:targetId/*`; those four routes still exist
// and still work. This is a new surface at `/k8s`.
import { get, post, patch, del } from "../client";

export const K8S_PROVIDERS = ["aws", "gcp", "azure", "digitalocean", "onprem", "other"] as const;
export type K8sProvider = (typeof K8S_PROVIDERS)[number];

export const K8S_DISTRIBUTIONS = [
  "eks",
  "gke",
  "aks",
  "doks",
  "rke2",
  "k3s",
  "openshift",
  "vanilla",
] as const;
export type K8sDistribution = (typeof K8S_DISTRIBUTIONS)[number];

export type K8sClusterStatus = "unknown" | "connected" | "degraded" | "error";

/** How the API server is reached. The credential itself never reaches the browser. */
export type ClusterConnectionMode = "kubeconfig" | "deploy_target" | "cloud_eks" | "cloud_doks";

export interface ClusterHealth {
  id: string;
  clusterId: string;
  status: K8sClusterStatus;
  version: string | null;
  nodeCount: number;
  nodeReady: number;
  nodeNotReady: number;
  namespaceCount: number;
  podCount: number;
  podRunning: number;
  podPending: number;
  podFailed: number;
  /** more than one entry is a kubelet version skew */
  nodeVersions: string[];
  capacity: {
    cpuCores?: number;
    memoryBytes?: number;
    cpuAllocatableCores?: number;
    memoryAllocatableBytes?: number;
  };
  apiLatencyMs: number | null;
  error: string | null;
  checkedAt: string;
}

export interface Cluster {
  id: string;
  workspaceId: string;
  name: string;
  provider: K8sProvider;
  region: string;
  distribution: K8sDistribution;
  version: string | null;
  status: K8sClusterStatus;
  connectionMode: ClusterConnectionMode | null;
  context: string | null;
  /** set when the cluster was adopted — it reads that target's vault kubeconfig */
  deployTargetId: string | null;
  cloudAccountId: string | null;
  cloudResourceId: string | null;
  labels: Record<string, string>;
  lastSeenAt: string | null;
  lastError: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  health: ClusterHealth | null;
}

export type CreateClusterInput = {
  name: string;
  provider?: K8sProvider;
  region?: string;
  distribution?: K8sDistribution;
  labels?: Record<string, string>;
  connect:
    | { mode: "kubeconfig"; kubeconfig: string; context?: string }
    | { mode: "deploy_target"; targetId: string; context?: string }
    | { mode: "cloud"; cloudAccountId: string; clusterRef: string; region?: string };
};

export type UpdateClusterInput = Partial<{
  name: string;
  provider: K8sProvider;
  region: string;
  distribution: K8sDistribution;
  labels: Record<string, string>;
  kubeconfig: string;
  context: string;
}>;

export interface AdoptableTarget {
  kind: "deploy_target";
  id: string;
  name: string;
  namespace: string | null;
  /** non-null when a cluster already points at this target */
  clusterId: string | null;
}

export interface AdoptableCloudCluster {
  kind: "cloud";
  cloudAccountId: string;
  provider: string;
  ref: string;
  name: string;
  region: string;
  version: string | null;
  status: string;
  clusterId: string | null;
}

export const K8S_KINDS = [
  "namespaces",
  "nodes",
  "pods",
  "deployments",
  "statefulsets",
  "daemonsets",
  "replicasets",
  "jobs",
  "cronjobs",
  "services",
  "endpoints",
  "ingresses",
  "configmaps",
  "secrets",
  "serviceaccounts",
  "persistentvolumeclaims",
  "persistentvolumes",
  "storageclasses",
  "horizontalpodautoscalers",
  "poddisruptionbudgets",
  "events",
  "crds",
] as const;
export type K8sKind = (typeof K8S_KINDS)[number];

/** One row, for every kind. `detail` carries the kind-specific columns. */
export interface ResourceSummary {
  kind: string;
  apiVersion: string;
  name: string;
  namespace: string | null;
  uid: string;
  resourceVersion: string;
  status: string;
  createdAt: string | null;
  labels: Record<string, string>;
  ownerReferences: Array<{ kind: string; name: string; uid: string; controller: boolean }>;
  detail: Record<string, unknown>;
}

export interface ResourceList {
  kind: string;
  namespaced: boolean;
  items: ResourceSummary[];
}

export interface ResourceDetail {
  summary: ResourceSummary;
  /** the raw object, secret values redacted server-side */
  object: Record<string, unknown>;
}

export interface NamespaceOverview {
  name: string;
  phase: string | null;
  createdAt: string | null;
  labels: Record<string, string>;
  pods: number;
  unhealthy: number;
  deployments: number;
}

export interface PodContainerSummary {
  name: string;
  image: string | null;
  ready: boolean;
  started: boolean | null;
  restartCount: number;
  state: string | null;
  reason: string | null;
  exitCode: number | null;
  lastTerminationReason: string | null;
  requests: Record<string, string> | null;
  limits: Record<string, string> | null;
}

/** metrics.k8s.io is optional — `available: false` means no metrics-server, not an error. */
export interface MetricsResult {
  available: boolean;
  items: Array<Record<string, unknown>>;
  reason?: string;
}

export interface ResourceListQuery {
  namespace?: string;
  labelSelector?: string;
  fieldSelector?: string;
  limit?: number;
}

export interface LogQuery {
  namespace: string;
  pod: string;
  container?: string;
  previous?: boolean;
  tailLines?: number;
  sinceSeconds?: number;
  timestamps?: boolean;
}

export interface SyncResult {
  clusterId: string;
  kinds: Array<{ kind: string; count: number; error?: string }>;
  upserted: number;
  removed: number;
}

// ---- K2: operations, RBAC, exec ------------------------------------------------

export const K8S_VERBS = [
  "restart",
  "scale",
  "rollout-undo",
  "delete",
  "cordon",
  "uncordon",
  "drain",
  "trigger-cronjob",
  "edit-configmap",
] as const;
export type K8sVerb = (typeof K8S_VERBS)[number];

/** Discriminated on `verb` — the route path picks the parser server-side. */
export type OperationInput =
  | { verb: "restart"; kind: string; namespace: string; name: string }
  | { verb: "scale"; kind: string; namespace: string; name: string; replicas: number }
  | { verb: "rollout-undo"; kind?: "deployments"; namespace: string; name: string; toRevision?: number }
  | { verb: "delete"; kind: string; namespace: string; name: string; gracePeriodSeconds?: number }
  | { verb: "cordon" | "uncordon"; kind?: "nodes"; namespace?: ""; name: string }
  | {
      verb: "drain";
      kind?: "nodes";
      namespace?: "";
      name: string;
      gracePeriodSeconds?: number;
      ignoreDaemonSets?: boolean;
      /** a pod with emptyDir data cannot be rescheduled with it — must be acknowledged */
      deleteEmptyDirData?: boolean;
      maxPods?: number;
    }
  | { verb: "trigger-cronjob"; kind?: "cronjobs"; namespace: string; name: string }
  | { verb: "edit-configmap"; kind?: "configmaps"; namespace: string; name: string; data: Record<string, string>; replace?: boolean };

export interface K8sOperation {
  id: string;
  clusterId: string;
  actorType: "user" | "workflow" | "system";
  actorId: string | null;
  verb: string;
  kind: string;
  namespace: string;
  name: string;
  params: Record<string, unknown>;
  status: "ok" | "failed";
  result: Record<string, unknown>;
  error: string | null;
  durationMs: number | null;
  createdAt: string;
}

export interface RolloutStatus {
  kind: string;
  complete: boolean;
  desired: number;
  ready: number;
  updated: number;
  available?: number;
  unavailable?: number;
  current?: number;
  revision?: string | null;
  conditions?: Array<{ type: string; status: string; reason: string | null; message: string | null }>;
}

/**
 * A binding narrows; it never promotes. Owners and admins are outside the table —
 * they can edit it, so it cannot fence them.
 */
export interface K8sRoleBinding {
  id: string;
  workspaceId: string;
  subjectType: "user" | "team";
  subjectId: string;
  /** null = every cluster in the workspace */
  clusterId: string | null;
  /** exact name or single-`*` glob */
  namespacePattern: string;
  verbs: Array<K8sBindingVerb | "*">;
  description: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CreateBindingInput = {
  subjectType?: "user" | "team";
  subjectId: string;
  clusterId?: string | null;
  namespacePattern?: string;
  verbs: Array<K8sBindingVerb | "*">;
  description?: string;
};

export interface ExecSessionInput {
  mode?: "exec" | "kubectl";
  namespace?: string;
  pod?: string;
  container?: string;
  command?: string[];
  record?: boolean;
  cols?: number;
  rows?: number;
}

export interface ExecSession {
  sessionId: string;
  mode: "exec" | "kubectl";
  sessionToken: string;
  wsUrl: string;
  expiresAt: string;
}

// ---- K3: fleet, search, compare, bulk -------------------------------------------

/**
 * Kubernetes-native alert checks. Each one counts offending objects, so every
 * k8s rule reads the same way: `> 0` is "any". The list is also served by
 * `/k8s/meta`, which is what the picker actually renders.
 */
export const K8S_ALERT_CHECKS = [
  "cluster-unreachable",
  "node-not-ready",
  "crashloop",
  "pod-restarts",
  "pods-pending",
  "replicas-unavailable",
  "pvc-unbound",
  "cert-expiry",
  "version-below",
] as const;
export type K8sAlertCheck = (typeof K8S_ALERT_CHECKS)[number];

export interface FleetSummary {
  clusters: {
    total: number;
    connected: number;
    degraded: number;
    error: number;
    unknown: number;
    /** probed, but not recently enough for the rest of these numbers to be current */
    stale: Array<{ id: string; name: string; lastSeenAt: string | null; status: string }>;
  };
  nodes: { total: number; ready: number; notReady: number };
  pods: { total: number; running: number; pending: number; failed: number };
  namespaces: number;
  capacity: {
    cpuCores: number;
    memoryBytes: number;
    cpuAllocatableCores: number;
    memoryAllocatableBytes: number;
  };
  versions: Array<{ version: string; clusters: number; clusterIds: string[] }>;
  /** more than one kubelet minor version inside one cluster */
  versionSkew: Array<{ id: string; name: string; versions: string[] }>;
  providers: Array<{ provider: string; distribution: string; clusters: number }>;
  connections: Array<{ mode: string; clusters: number }>;
  cache: {
    kinds: Array<{ kind: string; objects: number; clusters: number }>;
    objects: number;
    oldestSeenAt: string | null;
    newestSeenAt: string | null;
  };
  problems: {
    total: number;
    byCluster: Array<{ clusterId: string; name: string; objects: number }>;
    items: Array<{
      clusterId: string;
      clusterName: string;
      kind: string;
      namespace: string;
      name: string;
      status: string;
      seenAt: string;
    }>;
  };
}

export interface SearchHit {
  clusterId: string;
  clusterName: string;
  kind: string;
  apiVersion: string;
  namespace: string;
  name: string;
  status: string;
  labels: Record<string, string>;
  summary: ResourceSummary;
  /** when the poll last saw it — the age of this row, stated rather than implied */
  seenAt: string;
}

export interface SearchQuery {
  q?: string;
  kind?: string[];
  clusterId?: string[];
  namespace?: string;
  status?: string;
  labelSelector?: string;
  unhealthy?: boolean;
  limit?: number;
  offset?: number;
}

export interface ClusterFacts {
  id: string;
  name: string;
  provider: string;
  distribution: string;
  region: string;
  status: string;
  version: string | null;
  nodes: number;
  nodesReady: number;
  namespaces: number;
  pods: number;
  cpuCores: number;
  memoryBytes: number;
  kubeletVersions: string[];
  nodePools: Array<{ name: string; instanceType: string | null; nodes: number }>;
  objects: Record<string, number>;
  labels: Record<string, string>;
  lastSeenAt: string | null;
  cacheSeenAt: string | null;
}

export interface ClusterComparison {
  clusters: ClusterFacts[];
  /** only the fields that actually differ — the point of the view */
  differences: Array<{ field: string; values: Record<string, string> }>;
}

/** Ids answer "these ones"; a filter answers "everything that looks like this". */
export type ClusterSelector =
  | { clusterIds: string[] }
  | {
      filter: {
        status?: K8sClusterStatus;
        provider?: K8sProvider;
        distribution?: K8sDistribution;
        q?: string;
        labelSelector?: string;
      };
    };

export type BulkAction = { type: "sync" } | { type: "probe" } | { type: "op"; op: OperationInput };

export interface BulkInput {
  target: ClusterSelector;
  action: BulkAction;
  /** resolve the selection and return it without acting */
  dryRun?: boolean;
  /** blast-radius assertion: a selection larger than this is refused, not trimmed */
  maxClusters?: number;
}

export interface BulkResult {
  action: string;
  requested: number;
  succeeded: number;
  failed: number;
  dryRun: boolean;
  clusters: Array<{ id: string; name: string; status: string }>;
  results: Array<{ clusterId: string; name: string; ok: boolean; result?: unknown; error?: string }>;
}

// ---- manifest apply · YAML edit · delete -f (KUBERNETES.md §4–§6) --------------

export type ApplyMode = "apply" | "replace" | "delete";
export type ApplyAction = "create" | "update" | "unchanged" | "delete" | "absent";
export type ApplyObjectStatus = "ok" | "failed" | "skipped" | "not_run";
export type ApplyOutcome = "validated" | "invalid" | "stale" | "applied" | "failed";

/** What a role binding can grant: the verbs plus the manifest route's `apply`. */
export type K8sBindingVerb = K8sVerb | "apply";
export const K8S_BINDING_VERBS: K8sBindingVerb[] = [...K8S_VERBS, "apply"];

export interface ApplyManifestInput {
  manifest: string;
  mode?: ApplyMode;
  /** defaults to true server-side — a preview unless explicitly false */
  dryRun?: boolean;
  defaultNamespace?: string;
  /** server-side apply: take ownership of fields another manager holds */
  force?: boolean;
  /** key → live resourceVersion the preview saw ('' = absent); drift refuses the batch */
  expected?: Record<string, string>;
}

export interface ApplyObjectResult {
  key: string;
  index: number;
  apiVersion: string;
  kind: string;
  namespace: string | null;
  name: string;
  /** reader-registry kind (`deployments`) when the console can open it */
  resource: string | null;
  action: ApplyAction | null;
  status: ApplyObjectStatus;
  liveVersion: string | null;
  error: string | null;
  hint: string | null;
  causes: Array<{ field: string; message: string }>;
  warnings: string[];
  /** normalized YAML, Secret values masked */
  before: string | null;
  after: string | null;
}

export interface ApplyResult {
  mode: ApplyMode;
  dryRun: boolean;
  outcome: ApplyOutcome;
  operationId: string | null;
  summary: Record<ApplyAction | "failed", number>;
  objects: ApplyObjectResult[];
}

export const k8s = {
  meta: () =>
    get<{
      providers: K8sProvider[];
      distributions: K8sDistribution[];
      kinds: K8sKind[];
      cachedKinds: K8sKind[];
      verbs: K8sVerb[];
      verbKinds: Record<K8sVerb, string[]>;
      bindingVerbs: K8sBindingVerb[];
      applyModes: ApplyMode[];
      alertChecks: K8sAlertCheck[];
      unhealthyStatuses: string[];
    }>("/k8s/meta"),

  clusters: {
    list: (query?: { status?: K8sClusterStatus; provider?: K8sProvider; q?: string }) =>
      get<{ items: Cluster[] }>("/k8s/clusters", { query }),
    get: (id: string) => get<Cluster>(`/k8s/clusters/${id}`),
    create: (body: CreateClusterInput) => post<Cluster>("/k8s/clusters", { body }),
    update: (id: string, body: UpdateClusterInput) => patch<Cluster>(`/k8s/clusters/${id}`, { body }),
    remove: (id: string) => del<void>(`/k8s/clusters/${id}`),
    test: (id: string) => post<{ ok: boolean; message: string; version?: string }>(`/k8s/clusters/${id}/test`),
    /** probe history, newest first */
    health: (id: string, limit = 1) => get<{ items: ClusterHealth[] }>(`/k8s/clusters/${id}/health`, { query: { limit } }),
    probe: (id: string) => post<ClusterHealth>(`/k8s/clusters/${id}/health`),
    sync: (id: string) => post<SyncResult>(`/k8s/clusters/${id}/sync`),
  },

  /** What can still be imported, and what already has been. */
  adoptable: (query?: { cloudAccountId?: string; region?: string }) =>
    get<{ targets: AdoptableTarget[]; cloud: AdoptableCloudCluster[] }>("/k8s/adoptable", { query }),

  overview: (clusterId: string) => get<{ items: NamespaceOverview[] }>(`/k8s/clusters/${clusterId}/overview`),

  resources: {
    list: (clusterId: string, kind: string, query?: ResourceListQuery) =>
      get<ResourceList>(`/k8s/clusters/${clusterId}/resources/${kind}`, { query }),
    /** cluster-scoped kinds (nodes, namespaces, persistentvolumes, storageclasses, crds) */
    getCluster: (clusterId: string, kind: string, name: string) =>
      get<ResourceDetail>(`/k8s/clusters/${clusterId}/resources/${kind}/${encodeURIComponent(name)}`),
    get: (clusterId: string, kind: string, namespace: string, name: string) =>
      get<ResourceDetail>(
        `/k8s/clusters/${clusterId}/resources/${kind}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
      ),
    /** pod → replicaset → deployment */
    owners: (clusterId: string, kind: string, namespace: string, name: string) =>
      get<{ items: ResourceSummary[] }>(
        `/k8s/clusters/${clusterId}/owners/${kind}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
      ),
    /** last known shape from the poll cache — renders while a cluster is unreachable */
    cached: (clusterId: string, kind: string, namespace?: string) =>
      get<{ items: Array<ResourceSummary & { cachedAt: string }> }>(`/k8s/clusters/${clusterId}/cached/${kind}`, {
        query: { namespace },
      }),
  },

  logs: (clusterId: string, query: LogQuery) =>
    get<{ container: string; logs: string }>(`/k8s/clusters/${clusterId}/logs`, { query }),

  events: (clusterId: string, query?: { namespace?: string; name?: string; kind?: string; limit?: number }) =>
    get<{ items: ResourceSummary[] }>(`/k8s/clusters/${clusterId}/events`, { query }),

  metrics: {
    nodes: (clusterId: string) => get<MetricsResult>(`/k8s/clusters/${clusterId}/metrics/nodes`),
    pods: (clusterId: string, namespace?: string) =>
      get<MetricsResult>(`/k8s/clusters/${clusterId}/metrics/pods`, { query: { namespace } }),
  },

  custom: (
    clusterId: string,
    query: { group: string; version: string; plural: string; namespace?: string; limit?: number },
  ) => get<{ items: Array<Record<string, unknown>> }>(`/k8s/clusters/${clusterId}/custom`, { query }),

  // ---- K2 ----------------------------------------------------------------

  /** Every mutating verb. Editor+ plus a matching role binding; both are enforced. */
  ops: {
    run: (clusterId: string, input: OperationInput) =>
      post<{ operation: K8sOperation; result: Record<string, unknown> }>(
        `/k8s/clusters/${clusterId}/ops/${input.verb}`,
        { body: input },
      ),
    /** Manifest apply / YAML edit / delete -f. A preview (`dryRun`) unless told otherwise. */
    apply: (clusterId: string, body: ApplyManifestInput) =>
      post<ApplyResult>(`/k8s/clusters/${clusterId}/apply`, { body }),
    /** the object as editable YAML, resourceVersion kept as the save's precondition */
    editable: (clusterId: string, query: { kind: string; namespace?: string; name: string }) =>
      get<{ manifest: string; resourceVersion: string }>(`/k8s/clusters/${clusterId}/editable`, { query }),
    /** read-only, so it is deliberately absent from the operations log */
    rollout: (clusterId: string, query: { kind?: string; namespace: string; name: string }) =>
      get<RolloutStatus>(`/k8s/clusters/${clusterId}/rollout`, { query }),
  },

  operations: (query?: {
    clusterId?: string;
    verb?: K8sBindingVerb;
    namespace?: string;
    status?: "ok" | "failed";
    limit?: number;
  }) => get<{ items: K8sOperation[] }>("/k8s/operations", { query }),

  rbac: {
    list: (query?: { subjectId?: string; clusterId?: string }) =>
      get<{ items: K8sRoleBinding[] }>("/k8s/rbac/bindings", { query }),
    create: (body: CreateBindingInput) => post<K8sRoleBinding>("/k8s/rbac/bindings", { body }),
    update: (id: string, body: Partial<CreateBindingInput>) =>
      patch<K8sRoleBinding>(`/k8s/rbac/bindings/${id}`, { body }),
    remove: (id: string) => del<void>(`/k8s/rbac/bindings/${id}`),
  },

  /** Mints a single-use, expiry-bounded WS session. Admin+ for both modes. */
  exec: (clusterId: string, body: ExecSessionInput) =>
    post<ExecSession>(`/k8s/clusters/${clusterId}/exec`, { body }),

  // ---- K3 ----------------------------------------------------------------

  /** Whole-fleet rollup, served from cached health + resources — no API server is called. */
  fleet: () => get<FleetSummary>("/k8s/fleet"),

  /** Cross-cluster object search over the resource cache. Only cached kinds are searchable. */
  search: (query: SearchQuery) => get<{ items: SearchHit[]; total: number; limit: number; offset: number }>(
    "/k8s/search",
    { query },
  ),

  compare: (clusterIds: string[]) => get<ClusterComparison>("/k8s/compare", { query: { clusterId: clusterIds } }),

  /** One action, N clusters. The K2 binding gate re-runs per cluster for `op`. */
  bulk: (body: BulkInput) => post<BulkResult>("/k8s/fleet/bulk", { body }),
};
