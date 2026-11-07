// Kubernetes management (PLAN_5 K0 + K1).
//
// K0 is the cluster registry: a cluster is finally its own entity instead of
// something implied by a deploy target. K1 is the generic read model — one
// endpoint shape per kind, one summary shape back, so a table can render a kind
// the UI has never been taught about.
//
// Nothing here replaces `/infra/k8s/:targetId/*`; those four routes still exist
// and still work. This is a new surface at `/k8s`.
import { get, post, put, patch, del } from "../client";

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
  "networkpolicies",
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

// ---- Helm releases (KUBERNETES.md §9) ----------------------------------------------

export type HelmReleaseStatus =
  | "deployed"
  | "superseded"
  | "failed"
  | "uninstalled"
  | "pending-install"
  | "pending-upgrade";

export interface HelmRepository {
  id: string;
  name: string;
  url: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface HelmChartSummary {
  name: string;
  version: string;
  appVersion: string;
  description: string;
  icon: string;
  deprecated: boolean;
  versions: number;
}

export interface HelmChartDetail {
  chart: string;
  version: string;
  appVersion: string;
  description: string;
  icon: string;
  versions: Array<{ version: string; appVersion: string; created: string; deprecated: boolean }>;
  /** the chart's default values.yaml — the install dialog is seeded from it */
  values: string;
  readme: string;
}

export interface HelmRelease {
  name: string;
  namespace: string;
  revision: number;
  status: HelmReleaseStatus;
  chart: string;
  chartVersion: string;
  appVersion: string;
  description: string;
  updated: string;
  firstDeployed: string;
}

export interface HelmChartSource {
  repoId: string;
  repoName: string;
  repoUrl: string;
  chart: string;
  version: string;
  appVersion: string;
  description: string;
  icon: string;
}

export interface HelmReleaseDetail {
  release: HelmRelease;
  history: Array<
    Pick<HelmRelease, "revision" | "status" | "chart" | "chartVersion" | "appVersion" | "updated" | "description">
  >;
  /** null for a viewer — values routinely carry credentials */
  values: string | null;
  valuesHidden: boolean;
  /** the applied manifest, Secret values masked */
  manifest: string;
  objects: Array<{ apiVersion: string; kind: string; name: string; namespace: string | null }>;
  hooks: Array<{ name: string; kind: string; events: string[] }>;
  source: HelmChartSource | null;
}

interface HelmWriteBase {
  releaseName: string;
  namespace: string;
  /** defaults to true server-side — a preview unless explicitly false */
  dryRun?: boolean;
  force?: boolean;
  /** key → live resourceVersion the preview saw; drift refuses the batch */
  expected?: Record<string, string>;
}

interface HelmChartFields {
  repoId: string;
  chart: string;
  version?: string;
  /** the whole configuration for this revision as YAML, not a diff from the defaults */
  values?: string;
}

export type HelmReleaseInput =
  | ({ op: "install"; createNamespace?: boolean } & HelmWriteBase & HelmChartFields)
  | ({ op: "upgrade" } & HelmWriteBase & HelmChartFields)
  | ({ op: "rollback"; revision: number } & HelmWriteBase)
  | ({ op: "uninstall" } & HelmWriteBase);

export interface HelmReleaseOutcome {
  op: HelmReleaseInput["op"];
  dryRun: boolean;
  /** the release after a real write; null for a preview or an uninstall */
  release: HelmRelease | null;
  apply: ApplyResult;
  /** objects the previous revision had that this one drops */
  prune: ApplyResult | null;
  hooksSkipped: Array<{ kind: string; name: string; hook: string }>;
  warnings: string[];
}

// ---- §28 cluster setup -----------------------------------------------------

export type SetupCheckStatus = "ok" | "warn" | "fail" | "unknown";
export type SetupFixId = "namespace" | "traefik" | "https" | "pull-secret" | "entry";
export type TlsMode = "acme" | "external" | "certificate" | "none";

export interface SetupCheck {
  id: string;
  title: string;
  status: SetupCheckStatus;
  detail: string;
  /** a named fix that runs through the apply / Helm preview */
  fix?: { id: SetupFixId; label: string; available: boolean; unavailableReason?: string };
  /** where the fix is outside the cluster: the exact steps */
  manual?: string[];
  link?: { href: string; label: string };
}

export interface TargetRouting {
  ingressClass: string;
  tlsMode: TlsMode;
  clusterIssuer: string;
  /** the public address app domains point at, when stated; "" = what the cluster reports */
  entryAddress?: string;
  source: { ingressClass: "target" | "env" | "none"; tls: "target" | "env" | "none" };
}

export interface SetupNode {
  name: string;
  hostname: string;
  controlPlane: boolean;
  address: string;
}

export interface ClusterSetup {
  checks: SetupCheck[];
  summary: { ok: number; total: number };
  can: { createNamespace: boolean; createCrd: boolean; createClusterRole: boolean; createDaemonSet: boolean } | null;
  /** the deploy target this cluster was adopted from; null for a pasted kubeconfig or a cloud import */
  target: { id: string; name: string; namespace: string } | null;
  routing: TargetRouting;
  nodes: SetupNode[];
  ingressClasses: Array<{ name: string; controller: string; isDefault: boolean }>;
  controller: {
    kind: "traefik" | "ingress-nginx";
    namespace: string;
    usesHostPort?: boolean;
    services?: Array<{ name: string; type: string; externalAddress: string | null }>;
  } | null;
  certManagerInstalled: boolean;
  addons: {
    traefik: { chart: string; version: string; ingressClass: string };
    certManager: { chart: string; version: string; clusterIssuer: string };
  };
}

export type SetupFixInput =
  | { fix: "namespace" }
  | { fix: "pull-secret" }
  | { fix: "traefik"; nodes: string[]; exposure: "hostPort" | "loadBalancer"; address?: string }
  | { fix: "cert-manager" }
  | { fix: "entry-loadbalancer" }
  | { fix: "cluster-issuer"; email: string; staging?: boolean }
  | { fix: "certificate"; certificate: string; privateKey: string; dryRun?: boolean; expected?: Record<string, string> };

export interface CertificateInfo {
  subject: string;
  names: string[];
  notBefore: string;
  notAfter: string;
}

export type SetupFixPlan =
  | { kind: "manifest"; title: string; manifest: string; defaultNamespace?: string; warnings: string[] }
  | {
      kind: "helm";
      title: string;
      addon: "traefik" | "cert-manager";
      repoId: string;
      chart: string;
      version: string;
      releaseName: string;
      namespace: string;
      createNamespace: boolean;
      values: string;
      warnings: string[];
    }
  | {
      kind: "helm-upgrade";
      title: string;
      releaseName: string;
      namespace: string;
      source: HelmChartSource | null;
      values: string;
      warnings: string[];
    }
  | { kind: "done"; message: string }
  | { kind: "applied"; certificate: CertificateInfo; secret: { namespace: string; name: string }; result: ApplyResult };

export interface SetupRoutingInput {
  ingressClass?: string;
  /** "" clears it, back to what the cluster reports */
  entryAddress?: string;
  tls?: { mode: TlsMode; clusterIssuer?: string };
}

// ---- §13 node pools + §12 upgrade preflight ----------------------------------------

export type NodePoolSource = "eks" | "gke" | "aks" | "doks" | "karpenter" | "role" | "none";

export interface NodeTaint {
  key: string;
  value: string;
  effect: string;
}

/** cores for cpu, bytes for memory. `null` = that input could not be read — never zero */
export interface NodeMeasure {
  allocatable: number;
  requested: number | null;
  used: number | null;
}

export interface PoolNode {
  name: string;
  ready: boolean;
  notReadyReason: string | null;
  cordoned: boolean;
  instanceType: string | null;
  zone: string | null;
  capacityType: "spot" | "on-demand" | null;
  kubeletVersion: string;
  cpu: NodeMeasure;
  memory: NodeMeasure;
  /** `items`: scheduled, unfinished pods from the same read as `count`; null = pod list not read */
  pods: { count: number | null; capacity: number; items?: Array<{ namespace: string; name: string; status: string }> | null };
  taints: NodeTaint[];
  labels: Record<string, string>;
  createdAt: string | null;
}

export interface NodePoolFinding {
  code: string;
  severity: "error" | "warn" | "info";
  message: string;
}

export interface NodePool {
  name: string;
  /** where the grouping came from; `none` = the nodes name no pool */
  source: NodePoolSource;
  nodes: PoolNode[];
  ready: number;
  instanceTypes: string[];
  zones: string[];
  capacityTypes: Array<"spot" | "on-demand">;
  kubeletVersions: string[];
  taints: NodeTaint[];
  cpu: NodeMeasure;
  memory: NodeMeasure;
  pods: { count: number | null; capacity: number };
  findings: NodePoolFinding[];
}

export interface UpgradePreflightCheck {
  id: string;
  title: string;
  status: "ok" | "warn" | "fail" | "unknown";
  message: string;
  items: string[];
}

export interface UpgradeRunbook {
  distribution: string;
  owner: string;
  steps: Array<{ title: string; detail: string; command?: string }>;
}

export interface NodePoolsView {
  version: string | null;
  pools: NodePool[];
  unread: Array<{ what: "nodes" | "pods" | "metrics" | "version"; error: string }>;
  /** false = no metrics-server; usage is absent, not zero */
  metrics: boolean;
  podsTruncated: boolean;
  preflight: UpgradePreflightCheck[];
  runbook: UpgradeRunbook;
  checkedAt: string;
}

// ---- §11 add-on catalog + cluster blueprints --------------------------------------

export interface Addon {
  id: string;
  title: string;
  category: "ingress" | "certificates" | "metrics" | "secrets" | "policy";
  description: string;
  repoUrl: string;
  chart: string;
  /** the catalog's pinned version — what a new blueprint item starts from */
  version: string;
  releaseName: string;
  namespace: string;
  defaultValues: string;
  notes: string[];
}

export interface BlueprintItem {
  /** stable key — per-cluster overrides name it */
  id: string;
  /** a catalog entry, or … */
  addon?: string;
  /** … any chart from a registered repository */
  repoId?: string;
  chart: string;
  /** pinned, always */
  version: string;
  releaseName: string;
  namespace: string;
  /** YAML. null for a viewer — values routinely carry credentials */
  values: string | null;
}

export interface BlueprintOverride {
  skip?: boolean;
  /** YAML merged over the item's values on this cluster. null for a viewer */
  values?: string | null;
}

export interface Blueprint {
  id: string;
  name: string;
  description: string;
  items: BlueprintItem[];
  clusters: Array<{ clusterId: string; clusterName: string; overrides: Record<string, BlueprintOverride> }>;
  valuesHidden: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BlueprintInput {
  name: string;
  description?: string;
  items: Array<Omit<BlueprintItem, "values"> & { values: string }>;
  clusters: Array<{ clusterId: string; overrides: Record<string, { skip?: boolean; values?: string }> }>;
}

export type BlueprintItemState =
  | "in_sync"
  | "missing"
  | "version_drift"
  | "values_drift"
  | "unhealthy"
  | "failed"
  | "pending"
  | "conflict"
  | "elsewhere"
  | "skipped"
  | "unknown";

export interface BlueprintItemStatus {
  itemId: string;
  state: BlueprintItemState;
  message: string;
  wanted: { chart: string; version: string; releaseName: string; namespace: string };
  live: {
    name: string;
    namespace: string;
    chartVersion: string;
    appVersion: string;
    revision: number;
    status: HelmReleaseStatus;
    updated: string;
  } | null;
  /** value key paths that differ — never the values */
  drift: string[];
  health: { ready: number; total: number; notReady: string[] } | null;
  /** what the Helm dialog would be opened with */
  action: "install" | "upgrade" | null;
}

export interface BlueprintClusterStatus {
  clusterId: string;
  clusterName: string;
  items: BlueprintItemStatus[];
  inSync: number;
  /** everything not skipped */
  total: number;
}

export interface BlueprintPlan {
  op: "install" | "upgrade";
  title: string;
  repoId: string;
  chart: string;
  version: string;
  releaseName: string;
  namespace: string;
  createNamespace: boolean;
  values: string;
  source: HelmChartSource | null;
  warnings: string[];
}

// ---- §7 · §8 · §20 traffic paths ----------------------------------------------

export type TrafficSeverity = "error" | "warn" | "info";
export type HopStatus = "ok" | "warn" | "error";

export interface TrafficObjectRef {
  /** reader kind — opens in the detail drawer */
  kind: string;
  namespace: string;
  name: string;
}

export interface TrafficFinding {
  severity: TrafficSeverity;
  code: string;
  message: string;
  hint?: string;
  ref?: TrafficObjectRef;
}

export interface TrafficPod {
  namespace: string;
  name: string;
  status: string;
  ready: boolean;
  ip: string | null;
  node: string | null;
  /** null = the node list could not be read */
  nodeReady: boolean | null;
  restarts: number;
  /** why this pod takes no traffic; null when it does */
  problem: string | null;
}

export interface TrafficServicePort {
  name: string | null;
  port: number;
  protocol: string;
  targetPort: string | number;
  nodePort: number | null;
  /** null = nothing to check the target port against */
  resolves: boolean | null;
}

export interface TrafficService {
  key: string;
  namespace: string;
  name: string;
  type: string;
  clusterIP: string | null;
  headless: boolean;
  externalName: string | null;
  externalAddresses: string[];
  selector: Record<string, string> | null;
  ports: TrafficServicePort[];
  /** null = EndpointSlices could not be read */
  endpoints: { ready: number; notReady: number } | null;
  /** capped; `podsTotal` / `podsReady` are complete */
  pods: TrafficPod[];
  podsTotal: number;
  podsReady: number;
  nodes: Array<{ name: string; ready: boolean | null }>;
  policies: string[];
  dnsNames: string[];
  routedBy: Array<{ namespace: string; name: string }>;
  status: HopStatus;
  findings: TrafficFinding[];
}

export interface TrafficIngressRule {
  host: string;
  path: string;
  pathType: string;
  service: string | null;
  port: string | number | null;
  /** key of the backend TrafficService when it exists */
  serviceKey: string | null;
  /** this rule's own break, not one inherited from the Service behind it */
  problem: "backend-missing" | "backend-port" | null;
  status: HopStatus;
}

export type TrafficTlsState = "ok" | "expiring" | "expired" | "missing" | "pending" | "wrong-type" | "default" | "unknown";

export interface TrafficIngressTls {
  hosts: string[];
  secretName: string | null;
  state: TrafficTlsState;
  notAfter: string | null;
  names: string[];
  message: string;
}

export interface TrafficIngress {
  key: string;
  namespace: string;
  name: string;
  className: string | null;
  classSource: "spec" | "annotation" | "default" | "none";
  controller: string | null;
  addresses: string[];
  hosts: string[];
  issuer: string | null;
  tls: TrafficIngressTls[];
  rules: TrafficIngressRule[];
  defaultBackend: { service: string | null; port: string | number | null } | null;
  status: HopStatus;
  findings: TrafficFinding[];
}

export interface TrafficRouteConflict {
  className: string | null;
  host: string;
  path: string;
  pathType: string;
  ingresses: Array<{ namespace: string; name: string; service: string | null }>;
}

export interface TrafficView {
  namespace: string | null;
  ingresses: TrafficIngress[];
  services: TrafficService[];
  conflicts: TrafficRouteConflict[];
  ingressClasses: Array<{ name: string; controller: string; isDefault: boolean }>;
  /** null = cluster DNS could not be read */
  dns: {
    status: HopStatus;
    podsReady: number;
    podsTotal: number;
    clusterIP: string | null;
    clusterDomain: string;
    findings: TrafficFinding[];
  } | null;
  summary: { ingresses: number; services: number; broken: number; warnings: number; conflicts: number };
  /** reads that failed — every check that needed one was skipped, never passed */
  unread: Array<{ what: string; error: string }>;
  truncated: string[];
}

// ---- docs/KUBE.md phase 5 + data enhancements ------------------------------------

export type EscalationChannel = "email" | "slack" | "teams" | "pagerduty" | "phone" | "other";
export interface EscalationStep {
  afterMinutes: number;
  channel: EscalationChannel;
  contact: string;
}

export interface OwnerRule {
  id: string;
  /** null = this namespace on every cluster */
  clusterId: string | null;
  namespace: string;
  /** both null = the namespace default */
  kind: string | null;
  name: string | null;
  team: string;
  ownerUserId: string | null;
  contact: string;
  escalation: EscalationStep[];
  runbookUrl: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type OwnerRuleInput = {
  clusterId?: string | null;
  namespace: string;
  kind?: string | null;
  name?: string | null;
  team?: string;
  ownerUserId?: string | null;
  contact?: string;
  escalation?: EscalationStep[];
  runbookUrl?: string | null;
  notes?: string;
};

export interface ResolvedOwner {
  source: "workload" | "namespace" | "label";
  ruleId: string | null;
  anyCluster: boolean;
  team: string | null;
  ownerUserId: string | null;
  contact: string | null;
  escalation: EscalationStep[];
  runbookUrl: string | null;
}

export interface DeploymentRef {
  id: string;
  version: string;
  commitSha: string;
  status: string;
  releaseId: string | null;
  finishedAt: string | null;
  scan: { critical: number; high: number; medium: number; low: number } | null;
}

export interface WorkloadChange {
  at: string;
  source: "deployment" | "rollout" | "operation" | "autoscale" | "build";
  text: string;
  status?: string;
}

export interface WorkloadInsight {
  key: string;
  kind: string;
  namespace: string;
  name: string;
  application: { id: string; name: string; slug: string; environment: string | null } | null;
  owner: ResolvedOwner | null;
  release: { current: DeploymentRef | null; previous: DeploymentRef | null } | null;
  ci: { runId: string; number: number; status: string; commitSha: string | null; message: string | null; finishedAt: string | null } | null;
  loadTest: {
    runId: string;
    testId: string;
    testName: string;
    status: string;
    finishedAt: string | null;
    thresholdsPassed: boolean | null;
    p95Ms: number | null;
    failedRatePct: number | null;
  } | null;
  security: { open: number; critical: number; high: number; medium: number; low: number } | null;
  /** null = no trace matched (not "no traffic") */
  traffic: {
    windowMinutes: number;
    requests: number;
    requestsPerMinute: number;
    errorRatePct: number | null;
    p95Ms: number | null;
    basis: "pods" | "application";
  } | null;
  logs: { errorLines: number; windowMinutes: number } | null;
  changes: WorkloadChange[];
}

export interface WorkloadInsightsResponse {
  clusterId: string;
  namespace: string | null;
  workloads: WorkloadInsight[];
  unread: Array<{ what: string; error: string }>;
  generatedAt: string;
}

export interface CostLine {
  key: string;
  hourly: number;
  monthly: number;
  cpuRequested: number;
  memoryRequested: number;
  pods: number;
}

export interface ClusterCost {
  clusterId: string;
  currency: string;
  basis: {
    prices: "rate" | "list_price" | "mixed" | "none";
    allocation: string;
    catalog: { source: string; fetchedAt: string } | null;
  };
  rate: CostRate | null;
  totalMonthly: number;
  allocatedMonthly: number;
  idleMonthly: number;
  pools: Array<{
    pool: string;
    nodes: number;
    unpricedNodes: number;
    hourly: number;
    monthly: number;
    allocatedMonthly: number;
    idleMonthly: number;
    idleShare: number | null;
  }>;
  namespaces: CostLine[];
  workloads: Array<CostLine & { namespace: string; kind: string | null; name: string }>;
  unpriced: Array<{ node: string; pool: string; reason: string }>;
  podsUnpriced: number;
  unread: Array<{ what: string; error: string }>;
  podsTruncated: boolean;
  generatedAt: string;
}

export interface CostRate {
  costPerCoreHour: number;
  costPerGibHour: number;
  currency: string;
}

export interface ResourceForecast {
  share: number | null;
  slopePerDay: number | null;
  daysToTight: number | null;
  daysToFull: number | null;
  r2: number | null;
}

export interface PoolForecast {
  pool: string;
  days: number;
  nodes: number;
  cpu: ResourceForecast;
  memory: ResourceForecast;
  limiting: "cpu" | "memory" | null;
  confidence: "high" | "medium" | "low";
  reason: string;
  sentence: string;
  podsPendingPeak: number;
  history: Array<{ day: string; cpuShare: number | null; memoryShare: number | null }>;
}

export interface CapacityForecast {
  clusterId: string;
  windowDays: number;
  pools: PoolForecast[];
  generatedAt: string;
}

export interface TrafficTimelineEntry {
  at: string;
  source: "event" | "operation" | "deployment" | "alert";
  tone: "ok" | "info" | "warn" | "error";
  title: string;
  detail: string;
  ref?: TrafficObjectRef;
}

export interface TrafficTimeline {
  items: TrafficTimelineEntry[];
  unread: Array<{ what: string; error: string }>;
  since: string;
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
      get<{ manifest: string; resourceVersion: string; object: Record<string, unknown> }>(
        `/k8s/clusters/${clusterId}/editable`,
        { query },
      ),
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

  // ---- §7 · §8 · §20 traffic paths ---------------------------------------

  traffic: {
    /** Ingress → Service → endpoints → pod → node, joined, with the break named. Live, read-only. */
    get: (clusterId: string, namespace?: string) =>
      get<TrafficView>(`/k8s/clusters/${clusterId}/traffic`, { query: { namespace } }),
    /** events · operations · deployments · alerts around one Service's path, newest first */
    timeline: (clusterId: string, query: { namespace: string; service: string; hours?: number }) =>
      get<TrafficTimeline>(`/k8s/clusters/${clusterId}/traffic/timeline`, { query }),
  },

  // ---- §28 cluster setup -------------------------------------------------

  setup: {
    /** The readiness checklist. Every line is a read the server ran; `unknown` is never `ok`. */
    get: (clusterId: string) => get<ClusterSetup>(`/k8s/clusters/${clusterId}/setup`),
    /** A plan for the apply / Helm dialog — or, for a certificate, a dry-run-first apply. */
    fix: (clusterId: string, body: SetupFixInput) =>
      post<SetupFixPlan>(`/k8s/clusters/${clusterId}/setup/fix`, { body }),
    /** Ingress class + HTTPS mode, merged onto the adopted deploy target. */
    routing: (clusterId: string, body: SetupRoutingInput) =>
      post<{ targetId: string; routing: TargetRouting; trafficRouting: string | null }>(
        `/k8s/clusters/${clusterId}/setup/routing`,
        { body },
      ),
  },

  /** §13 + §12 preflight: pools from the nodes' own labels, requests vs allocatable, upgrade readiness. Live, read-only. */
  nodePools: (clusterId: string) => get<NodePoolsView>(`/k8s/clusters/${clusterId}/node-pools`),

  // ---- docs/KUBE.md phase 5: insights · cost · forecast · ownership --------

  /** Per workload: application, release, build, load test, security, traffic, owner, changes. */
  workloadInsights: (clusterId: string, namespace?: string) =>
    get<WorkloadInsightsResponse>(`/k8s/clusters/${clusterId}/workload-insights`, {
      query: namespace ? { namespace } : undefined,
    }),
  cost: (clusterId: string) => get<ClusterCost>(`/k8s/clusters/${clusterId}/cost`),
  costRate: {
    get: (clusterId: string) => get<{ rate: CostRate | null }>(`/k8s/clusters/${clusterId}/cost-rate`),
    set: (clusterId: string, body: CostRate) => put<{ rate: CostRate }>(`/k8s/clusters/${clusterId}/cost-rate`, { body }),
    clear: (clusterId: string) => del<void>(`/k8s/clusters/${clusterId}/cost-rate`),
  },
  capacityForecast: (clusterId: string, days = 30) =>
    get<CapacityForecast>(`/k8s/clusters/${clusterId}/capacity/forecast`, { query: { days } }),
  ownerRules: {
    list: (query?: { clusterId?: string; namespace?: string }) => get<{ items: OwnerRule[] }>("/k8s/owners", { query }),
    create: (body: OwnerRuleInput) => post<OwnerRule>("/k8s/owners", { body }),
    update: (id: string, body: Partial<Omit<OwnerRuleInput, "clusterId" | "namespace" | "kind" | "name">>) =>
      patch<OwnerRule>(`/k8s/owners/${id}`, { body }),
    remove: (id: string) => del<void>(`/k8s/owners/${id}`),
  },

  // ---- §11 add-ons + blueprints -------------------------------------------

  /** The curated catalog a blueprint item can start from. */
  addons: () => get<{ items: Addon[] }>("/k8s/addons"),

  blueprints: {
    list: () => get<{ items: Blueprint[] }>("/k8s/blueprints"),
    get: (id: string) => get<Blueprint>(`/k8s/blueprints/${id}`),
    /** Admin+. Saving installs nothing — each install is still a reviewed Helm operation. */
    create: (body: BlueprintInput) => post<Blueprint>("/k8s/blueprints", { body }),
    update: (id: string, body: BlueprintInput) => put<Blueprint>(`/k8s/blueprints/${id}`, { body }),
    /** Removes the declaration; releases it installed stay on their clusters. */
    remove: (id: string) => del<void>(`/k8s/blueprints/${id}`),
    /** Every assigned cluster measured against the blueprint — live, from the clusters' Helm records. */
    status: (id: string, clusterId?: string) =>
      get<{ clusters: BlueprintClusterStatus[]; checkedAt: string }>(`/k8s/blueprints/${id}/status`, {
        query: { clusterId },
      }),
    /** A prefilled install/upgrade for the Helm dialog. Writes nothing. */
    plan: (id: string, body: { clusterId: string; itemId: string }) =>
      post<BlueprintPlan>(`/k8s/blueprints/${id}/plan`, { body }),
    /** The blueprints one cluster is assigned to, judged against a single read of it. */
    baseline: (clusterId: string) =>
      get<{ items: Array<{ blueprint: { id: string; name: string }; status: BlueprintClusterStatus }>; checkedAt: string }>(
        `/k8s/clusters/${clusterId}/baseline`,
      ),
  },

  // ---- §9 Helm -----------------------------------------------------------

  helm: {
    repos: {
      list: () => get<{ items: HelmRepository[] }>("/k8s/helm/repositories"),
      /** Admin+ — it makes the server fetch the URL, so the index is read before anything is stored */
      add: (body: { name: string; url: string }) => post<HelmRepository>("/k8s/helm/repositories", { body }),
      remove: (repoId: string) => del<void>(`/k8s/helm/repositories/${repoId}`),
      charts: (repoId: string, q?: string) =>
        get<{ items: HelmChartSummary[] }>(`/k8s/helm/repositories/${repoId}/charts`, { query: { q } }),
      chart: (repoId: string, chart: string, version?: string) =>
        get<HelmChartDetail>(`/k8s/helm/repositories/${repoId}/charts/${encodeURIComponent(chart)}`, {
          query: { version },
        }),
    },
    releases: {
      list: (clusterId: string, namespace?: string) =>
        get<{ items: HelmRelease[] }>(`/k8s/clusters/${clusterId}/helm/releases`, { query: { namespace } }),
      get: (clusterId: string, namespace: string, name: string, revision?: number) =>
        get<HelmReleaseDetail>(
          `/k8s/clusters/${clusterId}/helm/releases/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
          { query: { revision } },
        ),
      /** install · upgrade · rollback · uninstall — a preview unless `dryRun: false` */
      run: (clusterId: string, body: HelmReleaseInput) =>
        post<HelmReleaseOutcome>(`/k8s/clusters/${clusterId}/helm/releases`, { body }),
    },
  },
};
