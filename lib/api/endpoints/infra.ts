// Infrastructure: nodes, metrics/containers/logs, k8s introspection, cost.
// (Agent-token routes under /infra/agent/* are server-to-agent and omitted here.)
import { get, post, put, patch, del } from "../client";
import type { ListQuery, Page } from "../types";

export type InfraRange = "15m" | "1h" | "6h" | "24h" | "7d";
export type NodeMetric = "cpu" | "memory" | "disk" | "network";

export interface CloudInfo {
  provider: string;
  region?: string;
  instanceType?: string;
  hourlyCostUsd?: number;
}

export interface SshInfo {
  host: string;
  port?: number;
  user: string;
}

/**
 * A reusable enrollment credential (fleet token). The shipped join token is single-use
 * and bound to a node row that already exists, which is unusable for a baked image, a
 * DaemonSet across N nodes or an autoscaling group — every copy of the image carries the
 * same credential and the host does not exist in the registry until it boots.
 *
 * `token` is present only on the create response; it is never returned again.
 */
export interface FleetToken {
  id: string;
  workspaceId: string;
  name: string;
  roleTags: string[];
  environment: string | null;
  /** null = unlimited. Counted per node created, not per registration. */
  maxUses: number | null;
  uses: number;
  remaining: number | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  /** server-computed: unrevoked, unexpired and still within budget */
  active: boolean;
  createdBy: string | null;
  createdAt: string;
}

export interface CreateFleetTokenInput {
  name: string;
  roleTags?: string[];
  environment?: string | null;
  maxUses?: number | null;
  expiresInDays?: number | null;
}

/**
 * What the machine IS, as opposed to how busy it is. The metric series answers
 * "is this host loaded"; only these numbers answer "can it take another service",
 * because 80% of two cores and 80% of sixty-four are the same percentage and a
 * different decision.
 *
 * Every field is optional and arrives independently — a Windows agent reports no
 * load average, and an agent older than 2.4.0 reports none of it (`host: null`).
 */
export interface NodeHost {
  cpuCores?: number;
  memTotalMb?: number;
  diskTotalGb?: number;
  /** 1/5/15-minute load average. Read it against `cpuCores`, never against 100. */
  loadAvg?: number[];
  uptimeSeconds?: number;
  os?: string;
  kernel?: string;
  arch?: string;
  /** agent ≥ 2.7.0 — free root disk, and whether Docker / Caddy are there and running */
  diskFreeGb?: number;
  docker?: { ok: boolean; version: string | null; error?: string | null };
  caddy?: { installed: boolean; version: string | null; active: boolean };
  /** agent ≥ 2.10.0 (docs/BARE_HOST.md B0) — absent = not reported, never "none" */
  distro?: string;
  distroVersion?: string;
  distroFamily?: string;
  packageManager?: string;
}

/** One container as the agent last saw it. */
export interface NodeContainer {
  id: string;
  name: string;
  image: string;
  /** docker's own state word — `running`, `exited`, `restarting`, ... */
  status: string;
  /** percent of ONE core: a container on a busy 4-core host can legitimately read 260 */
  cpuPct: number;
  memMb: number;
  /** absent or 0 = no cgroup limit, so this container is bounded only by the host */
  memLimitMb?: number;
  startedAt?: string;
  /** docker HEALTHCHECK verdict, when the image declares one */
  health?: string;
  restarts: number;
}

/**
 * One process on the host. CPU is measured over the last heartbeat interval, not
 * averaged over the process lifetime the way `ps` reports it — a server started three
 * weeks ago has a lifetime average that cannot move.
 *
 * `name` is the executable name only. The command line is deliberately not collected:
 * an argv is where credentials passed as flags live.
 */
export interface NodeProcess {
  pid: number;
  name: string;
  user?: string;
  /** percent of one core */
  cpuPct: number;
  memPct: number;
  memMb: number;
}

export interface NodeContainersResponse {
  items: NodeContainer[];
  reportedAt: string | null;
  host: NodeHost | null;
  /** busiest processes, container or not. null from an agent that does not report them. */
  processes: NodeProcess[] | null;
  /** the node stopped heartbeating — this list is the last one it sent, not the truth now */
  stale: boolean;
}

export interface InfraNode {
  id: string;
  workspaceId: string;
  name: string;
  roleTags: string[];
  agentVersion: string | null;
  status: string;
  lastSeenAt: string | null;
  cloud: CloudInfo | null;
  ssh: SshInfo | null;
  enrolled: boolean;
  containerCount: number;
  /** of `containerCount`, the ones actually running — the agent reports stopped ones too */
  runningContainerCount: number;
  /** name + state of each container (first 60) — absent from an API that predates it */
  containerStates?: Array<{ name: string; status: string; health?: string }>;
  host: NodeHost | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateNodeInput {
  name: string;
  roleTags?: string[];
  cloud?: CloudInfo | null;
  ssh?: SshInfo | null;
  sshPrivateKey?: string;
}

export type UpdateNodeInput = Partial<CreateNodeInput>;

// --- Commands (PLAN_2 P0) --------------------------------------------------
// Every action here executes as root on the target host. The backend enforces the
// per-node allowlist and dual control; the UI must not be the only gate.

export const COMMAND_ACTIONS = [
  "logs",
  "service-status",
  "restart-service",
  "stop-service",
  "start-service",
  "docker-restart",
  "docker-stop",
  "docker-start",
  /** reclaim disk: unused images + build cache older than N hours */
  "docker-prune",
  /** json-file log rotation in /etc/docker/daemon.json */
  "docker-log-config",
  "pm2-restart",
  "pm2-stop",
  "run-script",
  "run-powershell",
  "file-list",
  "file-read",
  "file-write",
  "file-delete",
  "file-fetch",
  "file-push",
  /** point hostnames at an app's upstream through Caddy — structured params, the agent writes the file */
  "caddy-site",
  /** read-only: what Caddy holds and last said for some hostnames */
  "caddy-certs",
  "terminal-open",
  "reboot",
  "collect",
  /** PLAN_7 T1 — re-read the collector config now instead of on the next heartbeat. */
  "telemetry-apply",
  /**
   * DATADOG_IMPLT_2 O5 — replace the agent binary with a signed release. Only a rollout
   * (Fleet Agents → Updates) issues it; allowing it here is what makes a node eligible.
   */
  "agent-upgrade",
] as const;
export type CommandAction = (typeof COMMAND_ACTIONS)[number];

/** Off by default; needs a per-node opt-in and a second approver. */
export const DUAL_CONTROL_ACTIONS: CommandAction[] = ["run-script", "run-powershell", "reboot"];

/** Irreversible or service-affecting — the UI requires typed confirmation for these. */
export const DESTRUCTIVE_ACTIONS: CommandAction[] = [
  "reboot",
  "run-script",
  "run-powershell",
  "stop-service",
  "docker-stop",
  "pm2-stop",
  "file-delete",
  "file-write",
  // overwrites a path on the host with whatever landed in object storage
  "file-fetch",
];

/**
 * RCE-grade but NOT dual control: the agent pty is the twin of the SSH bridge,
 * which has always been admin-only without a second approver. What gates it is the
 * per-node allowlist plus a host-local opt-in on the agent.
 */
export const TERMINAL_ACTION: CommandAction = "terminal-open";

export type CommandStatus =
  | "pending"
  | "dispatched"
  | "ok"
  | "failed"
  | "rejected"
  | "timeout"
  | "cancelled";

export interface CommandResult {
  status: CommandStatus;
  exitCode: number | null;
  stdout: string | null;
  stderr: string | null;
  stdoutRef: string | null;
  stderrRef: string | null;
  durationMs: number | null;
  agentVersion: string | null;
  receivedAt: string;
}

export interface NodeCommand {
  id: string;
  workspaceId: string;
  nodeId: string;
  action: CommandAction;
  params: Record<string, unknown>;
  actor: { type: "user" | "rule" | "schedule"; id: string | null };
  approvedBy: string | null;
  status: CommandStatus;
  timeoutMs: number;
  issuedAt: string;
  expiresAt: string;
  dispatchedAt: string | null;
  settledAt: string | null;
  result: CommandResult | null;
}

export interface IssueCommandInput {
  action: CommandAction;
  params: Record<string, unknown>;
  timeoutMs?: number;
  /** Required for DUAL_CONTROL_ACTIONS — a second admin, never the requester. */
  approvedBy?: string;
}

export interface NodePolicy {
  nodeId: string;
  allowedActions: CommandAction[];
  allowedPaths: string[];
  allowedServices: string[];
  requiresApproval: CommandAction[];
  /** false when no policy row exists and the read-only defaults apply */
  explicit: boolean;
}

export type NodePolicyInput = Partial<Omit<NodePolicy, "nodeId" | "explicit">>;

export interface NodeCredential {
  id: string;
  nodeId: string;
  issuedAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

// --- Files, transfers, terminal (PLAN_2 P6) ---------------------------------

export interface FileEntry {
  name: string;
  type: "file" | "dir" | "link";
  size: number | null;
  modifiedAt: string | null;
  mode: string | null;
}

export interface FileTransfer {
  id: string;
  nodeId: string;
  direction: "upload" | "download";
  path: string;
  sizeBytes: number | null;
  partSizeBytes: number;
  partCount: number | null;
  /** parts object storage has accepted — anything missing is what a resume re-sends */
  completedParts: number[];
  status: "pending" | "transferring" | "completed" | "failed" | "aborted";
  commandId: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransferPart {
  partNumber: number;
  /** presigned PUT — the browser talks to object storage directly */
  url: string;
}

export type StartTransferInput =
  | { direction: "upload"; path: string; sizeBytes: number }
  | { direction: "download"; path: string };

export interface TerminalOpenInput {
  record?: boolean;
  /** `auto` prefers the agent pty and falls back to the SSH bridge */
  mode?: "auto" | "agent" | "ssh";
  cols?: number;
  rows?: number;
}

export interface TerminalSession {
  sessionId: string;
  mode: "agent" | "ssh";
  sessionToken: string;
  wsUrl: string;
  expiresAt: string;
}

// --- Agent upgrades (DATADOG_IMPLT_2 O5) -------------------------------------

export interface AgentReleaseArtifact {
  os: string;
  arch: string;
  file: string;
  sha256: string;
  size: number;
}

export interface AgentRelease {
  version: string;
  createdAt: string | null;
  artifacts: AgentReleaseArtifact[];
  /** false = unsigned, tampered or unreadable — never offered for a rollout */
  verified: boolean;
  problem: string | null;
}

/** One host, as the Updates tab sees it. `reason` is why a rollout cannot touch it. */
export interface FleetUpgradeNode {
  nodeId: string;
  name: string;
  status: string;
  agentVersion: string | null;
  platform: string;
  agentOs: string | null;
  agentArch: string | null;
  reason: string | null;
}

export interface AgentReleasesResponse {
  items: AgentRelease[];
  /** object storage configured but unreachable — releases cannot be listed */
  storageError: string | null;
  fleet: FleetUpgradeNode[];
  minUpgradableVersion: string;
  storageConfigured: boolean;
}

export type AgentRolloutStatus = "running" | "paused" | "completed" | "failed" | "cancelled";
export type AgentRolloutNodeStatus =
  | "pending"
  | "upgrading"
  | "applied"
  | "failed"
  | "rolled_back"
  | "skipped";

export interface AgentRolloutStage {
  index: number;
  /** cumulative share of the eligible nodes */
  percent: number;
  total: number;
  applied: number;
  failed: number;
  skipped: number;
  upgrading: number;
  pending: number;
  /** set once every node of the stage has settled and at least one applied */
  soakEndsAt: string | null;
}

export interface AgentRolloutNode {
  nodeId: string;
  name: string;
  nodeStatus: string | null;
  currentVersion: string | null;
  fromVersion: string | null;
  stage: number;
  status: AgentRolloutNodeStatus;
  error: string | null;
  commandId: string | null;
  startedAt: string | null;
  appliedAt: string | null;
}

export interface AgentRollout {
  id: string;
  workspaceId: string;
  targetVersion: string;
  stages: number[];
  soakMinutes: number;
  maxFailures: number;
  upgradeTimeoutSeconds: number;
  status: AgentRolloutStatus;
  statusReason: string | null;
  currentStage: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  counts: Record<AgentRolloutNodeStatus, number> & { total: number };
  failures: number;
  stageProgress: AgentRolloutStage[];
  /** detail reads only */
  nodes?: AgentRolloutNode[];
}

export interface CreateAgentRolloutInput {
  targetVersion: string;
  stages?: number[];
  soakMinutes?: number;
  maxFailures?: number;
  upgradeTimeoutSeconds?: number;
  /** omit to upgrade every eligible node */
  nodeIds?: string[];
}

export interface ResumeAgentRolloutInput {
  maxFailures?: number;
  retryFailed?: boolean;
}

export interface AgentInstallerStatus {
  builds: { os: "linux" | "darwin" | "windows"; arch: "amd64" | "arm64"; version: string | null }[];
  installers: ("install.sh" | "install.ps1")[];
}

export const infra = {
  agentReleases: () => get<AgentReleasesResponse>("/infra/agent-releases"),
  agentRollouts: {
    list: () => get<{ items: AgentRollout[] }>("/infra/agent-rollouts"),
    get: (id: string) => get<AgentRollout>(`/infra/agent-rollouts/${id}`),
    create: (body: CreateAgentRolloutInput) =>
      post<{ rollout: AgentRollout; excluded: Array<{ nodeId: string; name: string; reason: string }> }>(
        "/infra/agent-rollouts",
        { body },
      ),
    pause: (id: string) => post<AgentRollout>(`/infra/agent-rollouts/${id}/pause`),
    resume: (id: string, body: ResumeAgentRolloutInput) =>
      post<AgentRollout>(`/infra/agent-rollouts/${id}/resume`, { body }),
    cancel: (id: string) => post<AgentRollout>(`/infra/agent-rollouts/${id}/cancel`),
  },
  /**
   * The one-line installer's view of this plane (public route): which agent build it
   * would serve per os/arch, and whether install.sh / install.ps1 are published.
   */
  installer: {
    status: () => get<AgentInstallerStatus>("/agent/installer-status"),
  },
  fleetTokens: {
    list: () => get<{ items: FleetToken[] }>("/infra/fleet-tokens"),
    create: (body: CreateFleetTokenInput) =>
      post<FleetToken & { token: string }>("/infra/fleet-tokens", { body }),
    // revoke, not delete: the nodes it enrolled point back at it, and how a host got
    // into the registry is the first question asked about an unexpected one
    revoke: (id: string) => post<FleetToken>(`/infra/fleet-tokens/${id}/revoke`),
  },
  nodes: {
    list: (query?: ListQuery) => get<Page<InfraNode>>("/infra/nodes", { query }),
    get: (id: string) => get<InfraNode>(`/infra/nodes/${id}`),
    create: (body: CreateNodeInput) => post<InfraNode & { joinToken: string }>("/infra/nodes", { body }),
    update: (id: string, body: UpdateNodeInput) => patch<InfraNode>(`/infra/nodes/${id}`, { body }),
    remove: (id: string) => del<void>(`/infra/nodes/${id}`),
    rotateJoinToken: (id: string) =>
      post<{ joinToken: string }>(`/infra/nodes/${id}/rotate-join-token`),
    metrics: (id: string, query?: { range?: InfraRange; metric?: NodeMetric; step?: number }) =>
      get<{ metric: NodeMetric; range: string; step: number; points: unknown[] }>(
        `/infra/nodes/${id}/metrics`,
        { query },
      ),
    containers: (id: string) =>
      get<NodeContainersResponse>(`/infra/nodes/${id}/containers`),
    terminal: (id: string, body?: TerminalOpenInput) =>
      post<TerminalSession>(`/infra/nodes/${id}/terminal`, { body: body ?? {} }),
    files: {
      list: (id: string, path: string) =>
        get<{ path: string; truncated: boolean; items: FileEntry[]; commandId: string }>(
          `/infra/nodes/${id}/files`,
          { query: { path } },
        ),
      read: (id: string, path: string, maxBytes?: number) =>
        get<{ path: string; content: string; truncated: string | null; commandId: string }>(
          `/infra/nodes/${id}/files/content`,
          { query: { path, maxBytes } },
        ),
      write: (id: string, body: { path: string; contentBase64: string; mode?: string }) =>
        post<{ path: string; commandId: string; detail: string }>(`/infra/nodes/${id}/files`, { body }),
      remove: (id: string, path: string) =>
        del<{ path: string; commandId: string }>(`/infra/nodes/${id}/files`, { query: { path } }),
    },
    transfers: {
      list: (id: string, query?: { limit?: number }) =>
        get<{ items: FileTransfer[]; storageConfigured: boolean }>(`/infra/nodes/${id}/transfers`, { query }),
      start: (id: string, body: StartTransferInput) =>
        post<{ transfer: FileTransfer; parts?: TransferPart[]; downloadUrl?: string }>(
          `/infra/nodes/${id}/transfers`,
          { body },
        ),
    },
    commands: (id: string, query?: { limit?: number }) =>
      get<{ items: NodeCommand[] }>(`/infra/nodes/${id}/commands`, { query }),
    issueCommand: (id: string, body: IssueCommandInput) =>
      post<NodeCommand>(`/infra/nodes/${id}/commands`, { body }),
    policy: (id: string) => get<NodePolicy>(`/infra/nodes/${id}/policy`),
    updatePolicy: (id: string, body: NodePolicyInput) =>
      put<NodePolicy>(`/infra/nodes/${id}/policy`, { body }),
    credential: (id: string) =>
      get<{ credential: NodeCredential | null; connected: boolean }>(`/infra/nodes/${id}/credential`),
    /** Revokes the client credential AND the agent token — the node must re-enrol. */
    rotateCert: (id: string) =>
      post<{ revoked: number; joinToken: string }>(`/infra/nodes/${id}/rotate-cert`),
  },
  commands: {
    get: (commandId: string) => get<NodeCommand>(`/infra/commands/${commandId}`),
  },
  transfers: {
    get: (transferId: string) => get<FileTransfer>(`/infra/transfers/${transferId}`),
    /** Resume: re-sign only the parts whose PUT never landed. */
    resign: (transferId: string, partNumbers: number[]) =>
      post<{ parts: TransferPart[] }>(`/infra/transfers/${transferId}/parts/resign`, { body: { partNumbers } }),
    recordPart: (transferId: string, body: { partNumber: number; etag: string }) =>
      post<FileTransfer>(`/infra/transfers/${transferId}/parts`, { body }),
    complete: (transferId: string, body?: { sha256?: string; mode?: string }) =>
      post<FileTransfer>(`/infra/transfers/${transferId}/complete`, { body: body ?? {} }),
    abort: (transferId: string) => del<FileTransfer>(`/infra/transfers/${transferId}`),
  },
  k8s: {
    namespaces: (targetId: string) => get<{ items: unknown[] }>(`/infra/k8s/${targetId}/namespaces`),
    pods: (targetId: string, query?: { namespace?: string }) =>
      get<{ items: unknown[] }>(`/infra/k8s/${targetId}/pods`, { query }),
    deployments: (targetId: string, query?: { namespace?: string }) =>
      get<{ items: unknown[] }>(`/infra/k8s/${targetId}/deployments`, { query }),
    events: (targetId: string, query?: { namespace?: string }) =>
      get<{ items: unknown[] }>(`/infra/k8s/${targetId}/events`, { query }),
  },
  cost: (query?: { range?: InfraRange }) => get<Record<string, unknown>>("/infra/cost", { query }),
};
