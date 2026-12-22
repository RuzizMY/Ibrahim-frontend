// Workload-first read model over the live resource lists (docs/KUBE.md §2 · §3).
//
// A person debugging "Checkout is down" does not think in Deployment →
// ReplicaSet → Pod → Service → Ingress; they think in one application. This
// module assembles that chain from the lists the cluster page already reads, and
// turns broken states into plain-language issues with a likely cause and a
// recommended, reversible action. It is pure on purpose — every rule here is
// tested (`k8s-workloads.test.ts`) without a cluster.
//
// Two rules hold throughout:
//   * A cause is only named when the cluster reported it (an exit reason, a
//     scheduling condition, an image-pull reason). Otherwise the issue says what
//     is wrong and points at the logs; it never guesses.
//   * "Unknown" is not zero. Usage without metrics-server is `null`, not 0%.

import type {
  FleetSummary,
  K8sOperation,
  NodePoolsView,
  PodContainerSummary,
  ResourceSummary,
  TrafficFinding,
  TrafficView,
} from "@/lib/api/endpoints/k8s";

export const WORKLOAD_KINDS = ["deployments", "statefulsets", "daemonsets", "cronjobs", "jobs"] as const;
export type WorkloadKind = (typeof WORKLOAD_KINDS)[number];

export type WorkloadHealth = "healthy" | "updating" | "degraded" | "down" | "idle";

export interface ObjectRef {
  kind: string;
  namespace: string;
  name: string;
}

export interface Workload {
  /** `kind/namespace/name` — stable across refetches */
  key: string;
  kind: WorkloadKind;
  name: string;
  namespace: string;
  summary: ResourceSummary;
  /** the application this workload belongs to — a label when one says so, else its own name */
  application: string;
  /** team / owner label, null when nobody claimed it */
  owner: string | null;
  environment: string | null;
  /** Helm release that installed it, from the standard labels */
  helmRelease: string | null;
  health: WorkloadHealth;
  desired: number;
  ready: number;
  images: string[];
  /** tag of the first image, or a digest prefix — what a person calls "the version" */
  version: string | null;
  pods: ResourceSummary[];
  restarts: number;
  services: ResourceSummary[];
  ingresses: ResourceSummary[];
  hosts: string[];
  /** when the current version started rolling out (newest ReplicaSet), null when unknown */
  lastRolloutAt: string | null;
  revision: string | null;
  /** a Deployment with an older ReplicaSet to step back to */
  canRollBack: boolean;
  requests: Resources;
  limits: Resources;
  /** live usage summed over pods — null without metrics-server */
  usage: Resources | null;
  /** jobs a CronJob created, newest first */
  jobs: ResourceSummary[];
}

/** cores · bytes. null = not declared (requests/limits) or not reported (usage). */
export interface Resources {
  cpu: number | null;
  memory: number | null;
}

export interface PodUsage {
  name: string;
  namespace: string;
  containers: Array<{ name: string; cpu: string; memory: string }>;
}

// ---- quantities ---------------------------------------------------------------------------

/** Kubernetes CPU quantity → cores. `250m` → 0.25, `12345n` → 0.000012345. */
export function parseCpu(q: string | null | undefined): number | null {
  if (q == null || q === "") return null;
  const m = /^([0-9.]+)([numk]?)$/.exec(String(q).trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  switch (m[2]) {
    case "n":
      return n / 1e9;
    case "u":
      return n / 1e6;
    case "m":
      return n / 1e3;
    case "k":
      return n * 1e3;
    default:
      return n;
  }
}

const MEM_UNITS: Record<string, number> = {
  "": 1,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
};

/** Kubernetes memory quantity → bytes. `128Mi` → 134217728. */
export function parseMemory(q: string | null | undefined): number | null {
  if (q == null || q === "") return null;
  const m = /^([0-9.]+)(Ki|Mi|Gi|Ti|k|M|G|T)?$/.exec(String(q).trim());
  if (!m) return null;
  const n = Number(m[1]) * (MEM_UNITS[m[2] ?? ""] ?? 1);
  return Number.isFinite(n) ? n : null;
}

const add = (a: number | null, b: number | null): number | null => (a == null ? b : b == null ? a : a + b);

// ---- labels -------------------------------------------------------------------------------

const APP_LABELS = ["app.kubernetes.io/part-of", "app.kubernetes.io/name", "app", "k8s-app"];
const OWNER_LABELS = ["team", "owner", "app.kubernetes.io/team", "ibrahim.io/owner", "ibrahim.io/team"];
const ENV_LABELS = ["environment", "env", "app.kubernetes.io/environment", "ibrahim.io/environment"];

const firstLabel = (labels: Record<string, string>, keys: string[]): string | null => {
  for (const k of keys) if (labels[k]) return labels[k]!;
  return null;
};

/** An environment from a label, else from a namespace that plainly names one. */
export function environmentOf(labels: Record<string, string>, namespace: string): string | null {
  const labelled = firstLabel(labels, ENV_LABELS);
  if (labelled) return labelled;
  const ns = namespace.toLowerCase();
  if (/(^|-)(prod|production)($|-)/.test(ns)) return "production";
  if (/(^|-)(staging|stage|stg)($|-)/.test(ns)) return "staging";
  if (/(^|-)(dev|development)($|-)/.test(ns)) return "development";
  return null;
}

function versionOf(image: string | undefined): string | null {
  if (!image) return null;
  const at = image.indexOf("@");
  if (at >= 0) return image.slice(at + 1, at + 1 + 19); // sha256:abcdef123456
  const lastSlash = image.lastIndexOf("/");
  const colon = image.indexOf(":", lastSlash + 1);
  return colon >= 0 ? image.slice(colon + 1) : "latest";
}

const matchesSelector = (labels: Record<string, string>, selector: Record<string, string>): boolean => {
  const entries = Object.entries(selector);
  return entries.length > 0 && entries.every(([k, v]) => labels[k] === v);
};

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export const containersOf = (pod: ResourceSummary): PodContainerSummary[] =>
  (pod.detail.containers as PodContainerSummary[] | undefined) ?? [];

// ---- assembly -----------------------------------------------------------------------------

export interface WorkloadInputs {
  deployments?: ResourceSummary[];
  statefulsets?: ResourceSummary[];
  daemonsets?: ResourceSummary[];
  cronjobs?: ResourceSummary[];
  jobs?: ResourceSummary[];
  replicasets?: ResourceSummary[];
  pods?: ResourceSummary[];
  services?: ResourceSummary[];
  ingresses?: ResourceSummary[];
  /** null = metrics-server absent */
  podUsage?: PodUsage[] | null;
}

const keyOf = (kind: string, namespace: string | null, name: string) => `${kind}/${namespace ?? ""}/${name}`;

/** The controller that owns a pod, walking ReplicaSet → Deployment and Job → CronJob. */
function podOwnerKey(
  pod: ResourceSummary,
  replicasets: Map<string, ResourceSummary>,
  jobs: Map<string, ResourceSummary>,
): string | null {
  const ns = pod.namespace ?? "";
  const owner = pod.ownerReferences.find((o) => o.controller) ?? pod.ownerReferences[0];
  if (!owner) return null;
  switch (owner.kind) {
    case "ReplicaSet": {
      const rs = replicasets.get(`${ns}/${owner.name}`);
      const dep = rs?.ownerReferences.find((o) => o.kind === "Deployment");
      return dep ? keyOf("deployments", ns, dep.name) : null;
    }
    case "StatefulSet":
      return keyOf("statefulsets", ns, owner.name);
    case "DaemonSet":
      return keyOf("daemonsets", ns, owner.name);
    case "Job": {
      const job = jobs.get(`${ns}/${owner.name}`);
      const cron = job?.ownerReferences.find((o) => o.kind === "CronJob");
      return cron ? keyOf("cronjobs", ns, cron.name) : keyOf("jobs", ns, owner.name);
    }
    default:
      return null;
  }
}

function healthOf(kind: WorkloadKind, s: ResourceSummary, pods: ResourceSummary[], jobs: ResourceSummary[]) {
  const d = s.detail;
  const badPod = pods.some((p) => isBrokenPodStatus(p.status));
  switch (kind) {
    case "deployments":
    case "statefulsets": {
      const desired = num(d.replicas);
      const ready = num(d.readyReplicas);
      if (desired === 0) return { health: "idle" as const, desired, ready };
      if (ready === 0) return { health: "down" as const, desired, ready };
      const updated = num(d.updatedReplicas);
      if (ready < desired) return { health: updated < desired && !badPod ? ("updating" as const) : ("degraded" as const), desired, ready };
      return { health: badPod ? ("degraded" as const) : ("healthy" as const), desired, ready };
    }
    case "daemonsets": {
      const desired = num(d.desired);
      const ready = num(d.ready);
      if (desired === 0) return { health: "idle" as const, desired, ready };
      if (ready === 0) return { health: "down" as const, desired, ready };
      return { health: ready < desired || badPod ? ("degraded" as const) : ("healthy" as const), desired, ready };
    }
    case "cronjobs": {
      const active = num(d.activeJobs);
      if (d.suspend) return { health: "idle" as const, desired: active, ready: active };
      const latest = jobs[0];
      const failed = latest?.status === "Failed";
      return { health: failed ? ("degraded" as const) : ("healthy" as const), desired: active, ready: active };
    }
    case "jobs": {
      const active = num(d.active);
      const health =
        s.status === "Failed" ? "down" : s.status === "Complete" ? "healthy" : s.status === "Running" ? "updating" : "idle";
      return { health: health as WorkloadHealth, desired: active, ready: active };
    }
  }
}

const BROKEN_POD = new Set([
  "CrashLoopBackOff",
  "ImagePullBackOff",
  "ErrImagePull",
  "InvalidImageName",
  "CreateContainerConfigError",
  "CreateContainerError",
  "RunContainerError",
  "OOMKilled",
  "Error",
  "Failed",
  "Evicted",
]);
export const isBrokenPodStatus = (status: string) => BROKEN_POD.has(status);

export function buildWorkloads(input: WorkloadInputs): Workload[] {
  const replicasets = new Map((input.replicasets ?? []).map((r) => [`${r.namespace ?? ""}/${r.name}`, r] as const));
  const jobsByName = new Map((input.jobs ?? []).map((j) => [`${j.namespace ?? ""}/${j.name}`, j] as const));
  const usageByPod = input.podUsage
    ? new Map(input.podUsage.map((u) => [`${u.namespace}/${u.name}`, u] as const))
    : null;

  const podsByOwner = new Map<string, ResourceSummary[]>();
  for (const pod of input.pods ?? []) {
    const key = podOwnerKey(pod, replicasets, jobsByName);
    if (!key) continue;
    const list = podsByOwner.get(key) ?? [];
    list.push(pod);
    podsByOwner.set(key, list);
  }

  const jobsByCron = new Map<string, ResourceSummary[]>();
  for (const job of input.jobs ?? []) {
    const cron = job.ownerReferences.find((o) => o.kind === "CronJob");
    if (!cron) continue;
    const key = keyOf("cronjobs", job.namespace, cron.name);
    const list = jobsByCron.get(key) ?? [];
    list.push(job);
    jobsByCron.set(key, list);
  }
  for (const list of jobsByCron.values()) list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const rsByDeployment = new Map<string, ResourceSummary[]>();
  for (const rs of input.replicasets ?? []) {
    const dep = rs.ownerReferences.find((o) => o.kind === "Deployment");
    if (!dep) continue;
    const key = keyOf("deployments", rs.namespace, dep.name);
    const list = rsByDeployment.get(key) ?? [];
    list.push(rs);
    rsByDeployment.set(key, list);
  }

  const out: Workload[] = [];
  for (const kind of WORKLOAD_KINDS) {
    for (const s of input[kind] ?? []) {
      // a Job a CronJob made belongs to the CronJob, not to the list
      if (kind === "jobs" && s.ownerReferences.some((o) => o.kind === "CronJob")) continue;
      const namespace = s.namespace ?? "";
      const key = keyOf(kind, namespace, s.name);
      const pods = podsByOwner.get(key) ?? [];
      const jobs = jobsByCron.get(key) ?? [];
      const { health, desired, ready } = healthOf(kind, s, pods, jobs);

      // services pick pods by label; with no pods running, fall back to the workload's selector
      const selector = (s.detail.selector as Record<string, string> | undefined) ?? {};
      const services = (input.services ?? []).filter((svc) => {
        if (svc.namespace !== s.namespace) return false;
        const sel = (svc.detail.selector as Record<string, string> | undefined) ?? {};
        if (Object.keys(sel).length === 0) return false;
        return pods.length > 0 ? pods.some((p) => matchesSelector(p.labels, sel)) : matchesSelector(selector, sel);
      });
      const serviceNames = new Set(services.map((x) => x.name));
      const ingresses = (input.ingresses ?? []).filter(
        (ing) =>
          ing.namespace === s.namespace &&
          ((ing.detail.rules as Array<{ service: string | null }> | undefined) ?? []).some(
            (r) => r.service != null && serviceNames.has(r.service),
          ),
      );
      const hosts = [...new Set(ingresses.flatMap((ing) => strs(ing.detail.hosts)))];

      const sets = (rsByDeployment.get(key) ?? []).slice().sort((a, b) => num(b.detail.revision) - num(a.detail.revision));
      const current = sets[0];

      let requests: Resources = { cpu: null, memory: null };
      let limits: Resources = { cpu: null, memory: null };
      let usage: Resources | null = usageByPod ? { cpu: null, memory: null } : null;
      for (const pod of pods) {
        for (const c of containersOf(pod)) {
          requests = {
            cpu: add(requests.cpu, parseCpu(c.requests?.cpu)),
            memory: add(requests.memory, parseMemory(c.requests?.memory)),
          };
          limits = {
            cpu: add(limits.cpu, parseCpu(c.limits?.cpu)),
            memory: add(limits.memory, parseMemory(c.limits?.memory)),
          };
        }
        const u = usageByPod?.get(`${pod.namespace ?? ""}/${pod.name}`);
        if (u && usage) {
          for (const c of u.containers) {
            usage = { cpu: add(usage.cpu, parseCpu(c.cpu)), memory: add(usage.memory, parseMemory(c.memory)) };
          }
        }
      }

      const images = strs(s.detail.images);
      const labels = s.labels ?? {};
      out.push({
        key,
        kind,
        name: s.name,
        namespace,
        summary: s,
        application: firstLabel(labels, APP_LABELS) ?? s.name,
        owner: firstLabel(labels, OWNER_LABELS),
        environment: environmentOf(labels, namespace),
        helmRelease: labels["app.kubernetes.io/managed-by"] === "Helm" ? (labels["app.kubernetes.io/instance"] ?? null) : null,
        health,
        desired,
        ready,
        images,
        version: versionOf(images[0]),
        pods,
        restarts: pods.reduce((n, p) => n + num(p.detail.restarts), 0),
        services,
        ingresses,
        hosts,
        lastRolloutAt: current?.createdAt ?? (kind === "jobs" ? s.createdAt : null),
        revision: current ? String(current.detail.revision ?? "") || null : null,
        canRollBack: kind === "deployments" && sets.length > 1,
        requests,
        limits,
        usage,
        jobs,
      });
    }
  }

  const rank: Record<WorkloadHealth, number> = { down: 0, degraded: 1, updating: 2, healthy: 3, idle: 4 };
  return out.sort((a, b) => rank[a.health] - rank[b.health] || a.name.localeCompare(b.name));
}

// ---- plain language -----------------------------------------------------------------------

/** "Application" for long-running kinds, "Scheduled task" / "One-off task" for the batch ones. */
export function kindLabel(kind: string): string {
  switch (kind) {
    case "deployments":
    case "statefulsets":
    case "daemonsets":
      return "Application";
    case "cronjobs":
      return "Scheduled task";
    case "jobs":
      return "One-off task";
    default:
      return kind;
  }
}

/** The technical name of the object — what an expert reads in the disclosure. */
export function technicalKind(kind: string): string {
  const map: Record<string, string> = {
    deployments: "Deployment",
    statefulsets: "StatefulSet",
    daemonsets: "DaemonSet",
    cronjobs: "CronJob",
    jobs: "Job",
    pods: "Pod",
    nodes: "Node",
    services: "Service",
    ingresses: "Ingress",
  };
  return map[kind] ?? kind;
}

export const HEALTH_WORD: Record<WorkloadHealth, string> = {
  healthy: "healthy",
  updating: "updating",
  degraded: "degraded",
  down: "down",
  idle: "idle",
};

/** "3 running copies, all healthy" — the line a non-expert reads first. */
export function runningSentence(w: Workload): string {
  if (w.kind === "cronjobs") {
    if (w.summary.detail.suspend) return "Paused — will not run on schedule";
    const schedule = String(w.summary.detail.schedule ?? "");
    const last = w.jobs[0];
    const tail = last ? `last run ${last.status === "Failed" ? "failed" : last.status.toLowerCase()}` : "has not run yet";
    return `Runs on schedule ${schedule} · ${tail}`;
  }
  if (w.kind === "jobs") {
    if (w.health === "down") return "Task failed";
    if (w.health === "healthy") return "Task finished";
    return w.desired > 0 ? `Task running (${w.desired} active)` : "Task waiting to start";
  }
  if (w.kind === "daemonsets") {
    if (w.desired === 0) return "Not scheduled on any machine";
    return w.ready >= w.desired
      ? `Running on all ${w.desired} machine${w.desired === 1 ? "" : "s"}`
      : `Running on ${w.ready} of ${w.desired} machines`;
  }
  const copies = (n: number) => `${n} running cop${n === 1 ? "y" : "ies"}`;
  if (w.desired === 0) return "Stopped — set to 0 running copies";
  if (w.ready === 0) return `None of ${w.desired} copies are ready`;
  if (w.ready < w.desired) return `${w.ready} of ${w.desired} copies ready`;
  return w.health === "degraded" ? `${copies(w.desired)}, some restarting` : `${copies(w.desired)}, all healthy`;
}

// ---- issues -------------------------------------------------------------------------------

export type IssueSeverity = "error" | "warn" | "info";
export type IssueCategory = "workload" | "capacity" | "machine" | "traffic" | "task";

export type IssueActionId =
  | "rollback"
  | "restart"
  | "scale"
  | "logs"
  | "previous-logs"
  | "yaml"
  | "open"
  | "machines"
  | "traffic"
  | "maintenance";

export interface IssueAction {
  id: IssueActionId;
  label: string;
  /** the object it acts on or opens */
  ref?: ObjectRef;
  /** the one action the diagnosis recommends */
  recommended?: boolean;
}

export interface K8sIssue {
  id: string;
  severity: IssueSeverity;
  category: IssueCategory;
  /** "Orders API is restarting repeatedly" */
  title: string;
  /** what is affected, in numbers */
  summary: string;
  /** most likely cause, only when the cluster reported one */
  cause: string | null;
  recommendation: string | null;
  /** what changed shortly before — correlation, never cause */
  recentChange: { at: string; text: string } | null;
  workloadKey?: string;
  ref?: ObjectRef;
  affected: Array<ObjectRef & { status: string }>;
  actions: IssueAction[];
  /** technical lines for the expert disclosure */
  evidence: string[];
  /** set on fleet issues, which come from many clusters */
  clusterId?: string;
  clusterName?: string;
}

const RECENT_MS = 2 * 60 * 60 * 1000;

const minutesAgo = (iso: string, now: number) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
const agoText = (iso: string, now: number) => {
  const m = minutesAgo(iso, now);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  return `${h} hour${h === 1 ? "" : "s"} ago`;
};

const formatMem = (bytes: number | null): string => {
  if (bytes == null) return "not set";
  const mi = bytes / 1024 ** 2;
  return mi >= 1024 ? `${(mi / 1024).toFixed(1)} GiB` : `${Math.round(mi)} MiB`;
};

interface Symptom {
  severity: IssueSeverity;
  category: IssueCategory;
  title: string;
  cause: string | null;
  recommendation: string | null;
  pods: ResourceSummary[];
  evidence: string[];
  /** actions specific to the symptom, before the generic ones */
  actions: IssueAction[];
}

/** The most specific thing wrong with a workload's pods, or null. Most specific first. */
function symptomOf(w: Workload): Symptom | null {
  const name = w.name;
  const ref = (p: ResourceSummary): ObjectRef => ({ kind: "pods", namespace: p.namespace ?? "", name: p.name });
  const withReason = (reasons: string[]) =>
    w.pods.filter(
      (p) => reasons.includes(p.status) || containersOf(p).some((c) => c.reason != null && reasons.includes(c.reason)),
    );

  const pull = withReason(["ImagePullBackOff", "ErrImagePull", "InvalidImageName"]);
  if (pull.length) {
    const image = containersOf(pull[0]!).find((c) => c.reason && /Image/.test(c.reason))?.image ?? w.images[0] ?? "its image";
    return {
      severity: "error",
      category: "workload",
      title: `${name} cannot download its image`,
      cause: `The image ${image} could not be pulled — the tag may not exist, or the cluster lacks credentials for the registry.`,
      recommendation: w.canRollBack
        ? "Return to the previous release, then fix the image reference."
        : "Check the image name and tag, and that the registry pull secret is present.",
      pods: pull,
      evidence: pull.map((p) => `Pod/${p.name}: ${p.status}`),
      actions: [{ id: "open", label: "View copy details", ref: ref(pull[0]!) }],
    };
  }

  const config = withReason(["CreateContainerConfigError", "CreateContainerError"]);
  if (config.length) {
    return {
      severity: "error",
      category: "workload",
      title: `${name} cannot start — a setting it needs is missing`,
      cause: "A container references an app setting (ConfigMap or Secret) or key that does not exist in this team space.",
      recommendation: "Create the missing setting, or return to the previous release.",
      pods: config,
      evidence: config.map((p) => `Pod/${p.name}: ${p.status}`),
      actions: [{ id: "open", label: "View copy details", ref: ref(config[0]!) }],
    };
  }

  const crashing = w.pods.filter(
    (p) => p.status === "CrashLoopBackOff" || p.status === "OOMKilled" || num(p.detail.restarts) >= 3,
  );
  if (crashing.length) {
    const containers = crashing.flatMap(containersOf);
    const oom = containers.find((c) => c.lastTerminationReason === "OOMKilled" || c.reason === "OOMKilled");
    const exited = containers.find((c) => c.exitCode != null && c.exitCode !== 0);
    const restarts = crashing.reduce((n, p) => n + num(p.detail.restarts), 0);
    let cause: string | null = null;
    let recommendation: string | null = "Read the logs of the copy that already stopped — that is where the crash is printed.";
    if (oom) {
      cause = `The latest copy ran out of memory (OOMKilled). Its memory limit is ${formatMem(parseMemory(oom.limits?.memory))}.`;
      recommendation = w.canRollBack
        ? "Increase its memory limit, or return to the previous release if this started with the latest change."
        : "Increase its memory limit.";
    } else if (exited) {
      cause = `The process exited with code ${exited.exitCode}${exited.lastTerminationReason ? ` (${exited.lastTerminationReason})` : ""}.`;
    }
    return {
      severity: crashing.length >= Math.max(1, w.desired) ? "error" : "warn",
      category: "workload",
      title: `${name} is restarting repeatedly`,
      cause,
      recommendation,
      pods: crashing,
      evidence: [
        `${crashing.length} of ${w.pods.length} pods restarting · ${restarts} restarts in total`,
        ...crashing.slice(0, 5).map((p) => `Pod/${p.name}: ${p.status} · restarts ${num(p.detail.restarts)}`),
      ],
      actions: [
        { id: "previous-logs", label: "View logs of the stopped copy", ref: ref(crashing[0]!), recommended: !oom },
      ],
    };
  }

  const unschedulable = w.pods.filter((p) =>
    ((p.detail.conditions as Array<{ type: string; status: string; reason: string | null }> | undefined) ?? []).some(
      (c) => c.type === "PodScheduled" && c.status === "False",
    ),
  );
  if (unschedulable.length) {
    const msg =
      ((unschedulable[0]!.detail.conditions as Array<{ type: string; message: string | null }> | undefined) ?? []).find(
        (c) => c.type === "PodScheduled",
      )?.message ?? null;
    return {
      severity: "warn",
      category: "capacity",
      title: `${name} has copies waiting for a machine`,
      cause: msg
        ? `No machine can take them: ${msg}`
        : "No machine has enough free CPU or memory, or none matches its placement rules.",
      recommendation: "Add capacity to the machine pool, or lower what each copy requests.",
      pods: unschedulable,
      evidence: unschedulable.map((p) => `Pod/${p.name}: Pending (Unschedulable)`),
      actions: [{ id: "machines", label: "Check machine capacity", recommended: true }],
    };
  }
  return null;
}

/** Issues for one workload's state, at most one per workload — the most specific symptom wins. */
export function workloadIssue(w: Workload, now = Date.now()): K8sIssue | null {
  if (w.kind === "jobs" || w.kind === "cronjobs") {
    const failed = w.kind === "jobs" ? (w.health === "down" ? w.summary : null) : w.jobs[0]?.status === "Failed" ? w.jobs[0] : null;
    if (!failed) return null;
    const ref: ObjectRef = { kind: "jobs", namespace: w.namespace, name: failed.name };
    return {
      id: `task:${w.key}`,
      severity: "warn",
      category: "task",
      title: `${w.kind === "cronjobs" ? "Scheduled task" : "Task"} ${w.name} failed`,
      summary: `${w.kind === "cronjobs" ? "The latest run" : "The task"} failed ${failed.createdAt ? agoText(failed.createdAt, now) : ""}`.trim() + ".",
      cause: null,
      recommendation: "Read the logs of its last run.",
      recentChange: null,
      workloadKey: w.key,
      ref,
      affected: [{ ...ref, status: failed.status }],
      actions: [
        { id: "open", label: "Open the failed run", ref, recommended: true },
        { id: "yaml", label: "Open YAML", ref: { kind: w.kind, namespace: w.namespace, name: w.name } },
      ],
      evidence: [`Job/${failed.name}: failed ${num(failed.detail.failed)} time(s)`],
    };
  }

  const symptom = symptomOf(w);
  if (!symptom && (w.health === "healthy" || w.health === "idle" || w.health === "updating")) return null;

  const self: ObjectRef = { kind: w.kind, namespace: w.namespace, name: w.name };
  const recent = w.lastRolloutAt && now - new Date(w.lastRolloutAt).getTime() < RECENT_MS ? w.lastRolloutAt : null;
  const recentChange = recent
    ? {
        at: recent,
        text: `A new version${w.version ? ` (${w.version}${w.revision ? `, revision ${w.revision}` : ""})` : ""} started rolling out ${agoText(recent, now)}.`,
      }
    : null;

  const base: Symptom = symptom ?? {
    severity: w.health === "down" ? "error" : "warn",
    category: "workload",
    title: w.health === "down" ? `${w.name} is unavailable` : `${w.name} is running with fewer copies than it needs`,
    cause: null,
    recommendation: "Look at the copies that are not ready and the cluster's events for them.",
    pods: w.pods.filter((p) => p.status !== "Running"),
    evidence: [],
    actions: [],
  };

  const actions: IssueAction[] = [...base.actions];
  if (w.canRollBack) {
    actions.push({ id: "rollback", label: "Return to previous release", ref: self, recommended: Boolean(recentChange) && !actions.some((a) => a.recommended) });
  }
  actions.push({ id: "restart", label: "Restart unhealthy copies", ref: self });
  if (!actions.some((a) => a.id === "previous-logs") && w.pods[0]) {
    actions.push({ id: "logs", label: "View logs", ref: { kind: "pods", namespace: w.namespace, name: (base.pods[0] ?? w.pods[0]).name } });
  }
  actions.push({ id: "yaml", label: "Open YAML", ref: self });

  const affected = (base.pods.length ? base.pods : w.pods).map((p) => ({
    kind: "pods",
    namespace: p.namespace ?? "",
    name: p.name,
    status: p.status,
  }));

  return {
    id: `workload:${w.key}`,
    severity: w.health === "down" ? "error" : base.severity,
    category: base.category,
    title: base.title,
    summary: `${runningSentence(w)}${w.environment ? ` in ${w.environment}` : ""}.`,
    cause: base.cause,
    recommendation: base.recommendation,
    recentChange,
    workloadKey: w.key,
    ref: self,
    affected,
    actions,
    evidence: [
      `${technicalKind(w.kind)}/${w.name} · namespace ${w.namespace} · desired ${w.desired} · ready ${w.ready}`,
      ...(w.images[0] ? [`image ${w.images[0]}`] : []),
      ...base.evidence,
    ],
  };
}

/** Machines that are down or under pressure. Node `detail.conditions` lists only the true ones. */
export function nodeIssues(nodes: ResourceSummary[]): K8sIssue[] {
  const out: K8sIssue[] = [];
  for (const node of nodes) {
    const ref: ObjectRef = { kind: "nodes", namespace: "", name: node.name };
    const conditions = (node.detail.conditions as Array<{ type: string; reason: string | null }> | undefined) ?? [];
    if (node.status === "NotReady") {
      out.push({
        id: `node:${node.name}:ready`,
        severity: "error",
        category: "machine",
        title: `Machine ${node.name} is not responding`,
        summary: "The node stopped reporting ready. Work on it is being moved elsewhere, if there is room.",
        cause: null,
        recommendation: "Check the machine itself; if it is coming back, prepare it for maintenance first.",
        recentChange: null,
        ref,
        affected: [{ ...ref, status: node.status }],
        actions: [
          { id: "open", label: "Open machine details", ref, recommended: true },
          { id: "maintenance", label: "Prepare this machine for maintenance", ref },
        ],
        evidence: [`Node/${node.name}: NotReady`],
      });
      continue;
    }
    const pressure = conditions.filter((c) => /Pressure$/.test(c.type));
    if (pressure.length) {
      const what = pressure.map((c) => c.type.replace("Pressure", "").toLowerCase()).join(" and ");
      out.push({
        id: `node:${node.name}:pressure`,
        severity: "warn",
        category: "machine",
        title: `Machine ${node.name} is low on ${what}`,
        summary: "The cluster may start evicting work from this machine.",
        cause: pressure.map((c) => `${c.type}${c.reason ? ` (${c.reason})` : ""}`).join(", "),
        recommendation: "Move work off it or add capacity to its pool.",
        recentChange: null,
        ref,
        affected: [{ ...ref, status: pressure.map((c) => c.type).join(", ") }],
        actions: [
          { id: "machines", label: "Check machine capacity", recommended: true },
          { id: "open", label: "Open machine details", ref },
        ],
        evidence: pressure.map((c) => `Node/${node.name}: ${c.type}=True`),
      });
    }
  }
  return out;
}

/** Broken traffic paths, from the traffic view's own findings (error + warn only). */
export function trafficIssues(view: TrafficView | undefined): K8sIssue[] {
  if (!view) return [];
  const out: K8sIssue[] = [];
  const all: TrafficFinding[] = [
    ...view.ingresses.flatMap((i) => i.findings),
    ...view.services.flatMap((svc) => svc.findings),
    ...(view.dns?.findings ?? []),
  ];
  const seen = new Set<string>();
  for (const f of all) {
    if (f.severity === "info") continue;
    const id = `traffic:${f.code}:${f.ref ? `${f.ref.kind}/${f.ref.namespace}/${f.ref.name}` : f.message}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      severity: f.severity,
      category: "traffic",
      title: f.ref ? `Traffic route to ${f.ref.name} is broken` : "A traffic route needs attention",
      summary: f.message,
      cause: null,
      recommendation: f.hint ?? null,
      recentChange: null,
      ...(f.ref ? { ref: f.ref } : {}),
      affected: f.ref ? [{ ...f.ref, status: f.code }] : [],
      actions: [
        { id: "traffic", label: "Inspect the route", recommended: true },
        ...(f.ref ? [{ id: "open" as const, label: "Open technical details", ref: f.ref }] : []),
      ],
      evidence: [`${f.code}: ${f.message}`],
    });
  }
  return out;
}

/** Capacity findings from the node-pool read (error + warn only). */
export function capacityIssues(view: NodePoolsView | undefined): K8sIssue[] {
  if (!view) return [];
  return view.pools.flatMap((pool) =>
    pool.findings
      .filter((f) => f.severity !== "info")
      .map<K8sIssue>((f) => ({
        id: `pool:${pool.name}:${f.code}`,
        severity: f.severity,
        category: "capacity",
        title: `Machine pool ${pool.name}: ${f.message}`,
        summary: `${pool.ready} of ${pool.nodes.length} machines ready.`,
        cause: null,
        recommendation: null,
        recentChange: null,
        affected: [],
        actions: [{ id: "machines", label: "Check machine capacity", recommended: true }],
        evidence: [`${f.code}: ${f.message}`],
      })),
  );
}

const SEVERITY_RANK: Record<IssueSeverity, number> = { error: 0, warn: 1, info: 2 };

export function sortIssues(issues: K8sIssue[]): K8sIssue[] {
  return issues.slice().sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.title.localeCompare(b.title));
}

/** Requested share of a pool: the number a scheduler actually fills. null when either side is unread. */
export function allocatedShare(m: { allocatable: number; requested: number | null }): number | null {
  if (m.requested == null || m.allocatable <= 0) return null;
  return m.requested / m.allocatable;
}

/** The plain-language headline over a set of issues. */
export function headline(issues: K8sIssue[]): { tone: "ok" | "warn" | "error"; title: string; sentence: string } {
  if (issues.length === 0) {
    return { tone: "ok", title: "Everything looks healthy", sentence: "No unhealthy workloads, machines or routes were found." };
  }
  const errors = issues.filter((i) => i.severity === "error").length;
  const by = (c: IssueCategory) => issues.filter((i) => i.category === c).length;
  const parts: string[] = [];
  const workloads = by("workload");
  if (workloads) parts.push(`${workloads} workload${workloads === 1 ? " is" : "s are"} unhealthy`);
  const capacity = by("capacity");
  if (capacity) parts.push(`${capacity} capacity warning${capacity === 1 ? "" : "s"}`);
  const machines = by("machine");
  if (machines) parts.push(`${machines} machine${machines === 1 ? "" : "s"} need${machines === 1 ? "s" : ""} attention`);
  const traffic = by("traffic");
  if (traffic) parts.push(`${traffic} traffic route${traffic === 1 ? "" : "s"} broken`);
  const tasks = by("task");
  if (tasks) parts.push(`${tasks} task${tasks === 1 ? "" : "s"} failed`);
  const sentence = parts.join(" · ");
  return {
    tone: errors > 0 ? "error" : "warn",
    title: errors > 0 ? "Kubernetes needs attention" : "Kubernetes has warnings",
    sentence: sentence.charAt(0).toUpperCase() + sentence.slice(1) + ".",
  };
}

// ---- fleet (cache) ------------------------------------------------------------------------

/** Kubernetes reason → what it means, for a title. Unknown reasons are kept as written. */
const PLAIN_STATUS: Record<string, string> = {
  CrashLoopBackOff: "is restarting repeatedly",
  OOMKilled: "ran out of memory",
  ImagePullBackOff: "cannot download its image",
  ErrImagePull: "cannot download its image",
  CreateContainerConfigError: "is missing a setting it needs",
  Pending: "is waiting to start",
  Unavailable: "is unavailable",
  Progressing: "is running with fewer copies than it needs",
  Failed: "failed",
  Error: "stopped with an error",
  Evicted: "was evicted",
  NotReady: "is not responding",
  NoEndpoints: "has no copies behind it",
  Lost: "lost its storage",
};

export const plainStatus = (status: string): string => PLAIN_STATUS[status] ?? `is ${status}`;

/**
 * The fleet overview reads the backend's resource cache, not N API servers, so
 * its issues are what the last sync saw — enough to say what is wrong and where.
 * The diagnosis (cause, recent change, recommended action) is one click away on
 * the cluster, where the live read can name a cause.
 */
export function fleetIssues(fleet: FleetSummary | undefined): K8sIssue[] {
  if (!fleet) return [];
  const out: K8sIssue[] = fleet.problems.items.map((p) => {
    const ref: ObjectRef = { kind: p.kind, namespace: p.namespace, name: p.name };
    const category: IssueCategory =
      p.kind === "nodes" ? "machine" : p.kind === "jobs" || p.kind === "cronjobs" ? "task" : p.kind === "services" || p.kind === "ingresses" || p.kind === "endpoints" ? "traffic" : p.kind === "persistentvolumeclaims" ? "capacity" : "workload";
    const subject = p.kind === "nodes" ? `Machine ${p.name}` : p.kind === "pods" ? `A copy of ${p.name.replace(/-[a-z0-9]{8,10}-[a-z0-9]{5}$/, "")}` : p.name;
    return {
      id: `fleet:${p.clusterId}:${p.kind}/${p.namespace}/${p.name}`,
      severity: /Pending|Progressing|Evicted/.test(p.status) ? "warn" : "error",
      category,
      title: `${subject} ${plainStatus(p.status)}`,
      summary: `In ${p.clusterName}${p.namespace ? ` · team space ${p.namespace}` : ""}. Seen by the last sync.`,
      cause: null,
      recommendation: "Open it on the cluster for the live diagnosis — cause, recent change and a safe action.",
      recentChange: null,
      ref,
      affected: [{ ...ref, status: p.status }],
      actions: [{ id: "open", label: "Diagnose on the cluster", ref, recommended: true }],
      evidence: [`${technicalKind(p.kind)}/${p.name} · namespace ${p.namespace || "—"} · status ${p.status} · seen ${p.seenAt}`],
      clusterId: p.clusterId,
      clusterName: p.clusterName,
    };
  });
  for (const c of fleet.clusters.stale) {
    out.push({
      id: `fleet:${c.id}:stale`,
      severity: "warn",
      category: "machine",
      title: `${c.name} has not reported recently`,
      summary: c.lastSeenAt ? `Last data ${agoText(c.lastSeenAt, Date.now())}. Its numbers on this page are that old.` : "It has never been probed.",
      cause: null,
      recommendation: "Probe it now, or check the credential if probes keep failing.",
      recentChange: null,
      affected: [],
      actions: [{ id: "open", label: "Open the cluster", recommended: true }],
      evidence: [`cluster ${c.id} · status ${c.status}`],
      clusterId: c.id,
      clusterName: c.name,
    });
  }
  return sortIssues(out);
}

/**
 * Operations that landed within two hours before an object they touched shows
 * up in `issues`. Correlation, never cause — the caller says it as such.
 */
export function correlatedOperations(ops: K8sOperation[], issues: K8sIssue[], now = Date.now()): Set<string> {
  const objects = new Set(issues.flatMap((i) => (i.ref ? [`${i.clusterId ?? ""}/${i.ref.namespace}/${i.ref.name}`] : [])));
  return new Set(
    ops
      .filter((op) => now - new Date(op.createdAt).getTime() < RECENT_MS && objects.has(`${op.clusterId}/${op.namespace}/${op.name}`))
      .map((op) => op.id),
  );
}
