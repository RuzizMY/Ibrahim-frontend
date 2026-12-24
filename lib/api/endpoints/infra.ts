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
  /** docs/BARE_HOST.md H1 — read-only security inspection; always allowed */
  "host-inspect",
  /** docs/BARE_HOST.md H1 — apply hardening items; only the Security page issues it */
  "host-harden",
  /** docs/BARE_HOST.md W1 — install/remove one closed-catalog item; the Software page issues it */
  "host-package",
  /** docs/BARE_HOST.md W1 + W2 — one nginx site from typed params; the Web page issues it */
  "web-site",
  /** docs/BARE_HOST.md W1 — reload/restart nginx after `nginx -t` */
  "web-server",
  /** docs/BARE_HOST.md W1 — read-only web server status; always allowed */
  "web-status",
  /** docs/BARE_HOST.md W4 — approved custom directives (dual control; the Web page issues it) */
  "web-snippet",
  /** docs/BARE_HOST.md W4 — a command as a systemd unit (dual control; the Processes page issues it) */
  "host-process",
  /** docs/BARE_HOST.md W4 — start/stop/restart/remove a process Ibrahim wrote */
  "host-process-control",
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
  // deletes images and build cache — they cannot be brought back, only rebuilt or re-pulled
  "docker-prune",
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

// --- Host security (docs/BARE_HOST.md H1) ------------------------------------

export const HARDEN_ITEMS = ["unattended", "fail2ban", "ssh-no-root-password", "ssh-keys-only", "ufw"] as const;
export type HardenItem = (typeof HARDEN_ITEMS)[number];

export interface HostSupport {
  inspect: boolean;
  harden: boolean;
  inspectReason: string | null;
  /** agent_too_old · not_linux · harden_not_enabled · unsupported_os · os_not_reported · policy · offline */
  hardenBlock: { code: string; message: string } | null;
  items: HardenItem[];
  minVersion: string;
}

export interface HostInspection {
  distro: string;
  distroVersion: string;
  packageManager: string;
  supported: boolean;
  unsupportedReason?: string;
  root: boolean;
  listening: number[];
  webServer: boolean;
  docker: boolean;
  ufw: { installed: boolean; active: boolean; defaultIncoming?: string; rules: string[]; error?: string };
  fail2ban: { installed: boolean; active: boolean; jails: string[]; error?: string };
  unattended: { installed: boolean; enabled: boolean };
  sshd: {
    installed: boolean;
    ports: number[];
    passwordAuthentication?: string;
    kbdInteractiveAuthentication?: string;
    permitRootLogin?: string;
    pubkeyAuthentication?: string;
    includesDropIns: boolean;
    error?: string;
  };
  loginUsers: string[];
  keyUsers: string[];
  managed: string[];
  allowHarden: boolean;
}

export type FindingState = "ok" | "attention" | "blocked" | "unknown" | "not_applicable";

export interface HostFinding {
  item: HardenItem;
  title: string;
  state: FindingState;
  detail: string;
  effect: string;
  recommended: boolean;
}

export interface HostInspectAnswer {
  observedAt: string;
  report: HostInspection;
  findings: HostFinding[];
}

export type HardenItemStatus = "applied" | "already" | "skipped" | "failed";

export interface HardenRun {
  commandId: string;
  status: NodeCommand["status"];
  done: boolean;
  issuedAt: string;
  report: { items: { item: HardenItem; status: HardenItemStatus; detail: string }[]; notes: string[] } | null;
  error: string | null;
}

// --- Web hosting (docs/BARE_HOST.md W1 + W2) ---------------------------------

export const CATALOG_IDS = [
  "nginx",
  "apache",
  "caddy",
  "traefik",
  "php@8.1",
  "php@8.2",
  "php@8.3",
  "php@8.4",
  "node@20",
  "node@22",
  "node@24",
  "java@17",
  "java@21",
  "composer",
] as const;
export const WEB_SERVERS = ["nginx", "apache", "caddy", "traefik"] as const;
export type WebServer = (typeof WEB_SERVERS)[number];
export type CatalogId = (typeof CATALOG_IDS)[number];
export const SITE_KINDS = ["static", "proxy", "redirect", "php"] as const;
export type SiteKind = (typeof SITE_KINDS)[number];
export const PHP_VERSIONS = ["8.1", "8.2", "8.3", "8.4"] as const;
export type PhpVersion = (typeof PHP_VERSIONS)[number];
export const PHP_PRESETS = ["plain", "laravel", "wordpress"] as const;
export type PhpPreset = (typeof PHP_PRESETS)[number];
/** the actions a node's policy must allow before the Web/Software pages can act */
export const WEB_ACTIONS: CommandAction[] = [
  "host-package",
  "web-site",
  "web-server",
  "host-process",
  "host-process-control",
  "web-snippet",
];

export interface SiteSpec {
  root?: string;
  port?: number;
  /** proxy to the port `ibrahim-agent upstream <app>` last set (deploys) */
  app?: string;
  to?: string;
  code?: 301 | 302 | 307 | 308;
  keepPath?: boolean;
  phpVersion?: PhpVersion;
  preset?: PhpPreset;
}

export interface HostSite {
  id: string;
  nodeId: string;
  name: string;
  hosts: string[];
  kind: SiteKind;
  spec: SiteSpec;
  options: { maxUploadMb?: number; securityHeaders?: boolean; basicAuth: { user: string } | null };
  tls: { enabled: boolean; forceHttps?: boolean; email?: string } | null;
  snippet: { text: string; hash: string; editedBy: string | null; approved: boolean; approvedBy: string | null; applied: boolean };
  /** applied · failed · unknown (sent, the agent has not answered) · pending */
  status: "applied" | "failed" | "unknown" | "pending";
  lastError: string | null;
  appliedAt: string | null;
  inSync: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SiteInput {
  name?: string;
  hosts?: string[];
  kind?: SiteKind;
  spec?: SiteSpec;
  options?: {
    maxUploadMb?: number;
    securityHeaders?: boolean;
    /** null turns basic auth off; omitting password keeps the stored one */
    basicAuth?: { user: string; password?: string } | null;
  };
  tls?: { enabled: boolean; forceHttps?: boolean; email?: string } | null;
}

export type CertState =
  | "off"
  | "ok"
  | "expiring"
  | "issuing"
  | "dns_missing"
  | "dns_elsewhere"
  | "cloudflare_proxied"
  | "port_80"
  | "caa"
  | "rate_limited"
  | "challenge_failed"
  | "failed";

export interface CertVerdict {
  host: string;
  state: CertState;
  tone: "ok" | "warn" | "error" | "info" | "neutral";
  message: string;
  notAfter: string | null;
  issuer: string | null;
}

export interface HostProcess {
  id: string;
  nodeId: string;
  name: string;
  user: string;
  userSet: boolean;
  cwd: string;
  command: string;
  env: Record<string, string>;
  hash: string;
  approved: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  editedBy: string | null;
  inSync: boolean;
  /** draft · applied · failed · unknown */
  status: "draft" | "applied" | "failed" | "unknown";
  lastError: string | null;
  appliedAt: string | null;
  updatedAt: string;
}

export interface ProcessInput {
  name?: string;
  user?: string;
  cwd?: string;
  command?: string;
  env?: Record<string, string>;
}

export interface WebSupport {
  status: boolean;
  manage: boolean;
  statusReason: string | null;
  manageBlock: { code: string; message: string; missingActions?: CommandAction[] } | null;
}

export interface CatalogEntry {
  id: CatalogId;
  label: string;
  group: "Web servers" | "Runtimes" | "Tools";
  effects: string[];
}

export interface HostWebView {
  support: WebSupport;
  minVersion: string;
  server: string | null;
  sites: HostSite[];
  catalog: CatalogEntry[];
}

export interface WebStatusReport {
  /** "" when no web server is installed */
  server: WebServer | "";
  installed: boolean;
  version?: string;
  active: boolean;
  configOk?: boolean;
  configTest?: string;
  managed: { name: string; hosts: string[]; php?: string }[];
  unmanaged: { file: string; serverNames: string[] }[];
  php: { version: string; installed: boolean; active: boolean; pools: number }[];
  packages: { id: CatalogId; label: string; installed: boolean; version?: string; active?: boolean }[];
  otherServers: string[];
  certs?: { site: string; host: string; source: string; notAfter?: string; lastError?: string; log?: string[] }[];
  processes?: { name: string; active: string; sub: string; since?: string; pid?: number }[];
  allowWeb: boolean;
}

export interface SiteWriteResult {
  site: HostSite;
  detail: string[];
  /** set when the agent has not answered yet; the change is queued */
  pending: string | null;
  tls?: { state: string; notAfter?: string; error?: string; errorType?: string } | null;
}

export interface PackageRun {
  commandId: string;
  status: NodeCommand["status"];
  done: boolean;
  params: { id: CatalogId; remove?: boolean };
  result: { id: string; status: "installed" | "already" | "removed" | "absent"; version?: string; detail: string[] } | null;
  error: string | null;
}

// --- One-click databases (agent-go/database.go) -----------------------------------

export type DatabaseEngineId = "postgres" | "mysql" | "mariadb" | "mongodb" | "redis" | "elasticsearch" | "clickhouse";

export interface DatabaseEngine {
  id: DatabaseEngineId;
  label: string;
  blurb: string;
  /** newest first; the first one is the default */
  versions: string[];
  defaultPort: number;
  secondaryPort: number | null;
  minMemoryMb: number | null;
  defaultMemoryMb: number | null;
}

export interface DatabaseSupport {
  supported: boolean;
  /** not_enrolled · offline · agent_too_old · not_enabled · docker_missing · policy */
  block: { code: string; message: string; missingActions?: string[] } | null;
  docker: { ok: boolean; version: string | null } | null;
}

export interface HostDatabase {
  id: string;
  nodeId: string;
  name: string;
  engine: DatabaseEngineId;
  engineLabel: string;
  version: string;
  port: number;
  secondaryPort: number | null;
  access: "local" | "public";
  memoryMb: number | null;
  username: string;
  database: string | null;
  container: string;
  state: "creating" | "running" | "starting" | "unhealthy" | "stopped" | "failed" | "missing" | "unknown";
  /** the node stopped heartbeating: `state` is the last thing it said */
  stale: boolean;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HostDatabases {
  support: DatabaseSupport;
  host: { memTotalMb: number | null; publicAddress: string | null };
  engines: DatabaseEngine[];
  items: HostDatabase[];
}

export interface DatabaseInput {
  name: string;
  engine: DatabaseEngineId;
  version?: string;
  port?: number;
  secondaryPort?: number;
  access?: "local" | "public";
  memoryMb?: number;
}

export interface DatabaseCredentials {
  username: string;
  password: string;
  database: string | null;
  connections: { from: "host" | "container" | "outside"; title: string; detail: string; urls: { label: string; url: string }[] }[];
}

export const infra = {
  databases: {
    list: (nodeId: string) => get<HostDatabases>(`/infra/nodes/${nodeId}/databases`),
    enable: (nodeId: string) => post<{ support: DatabaseSupport }>(`/infra/nodes/${nodeId}/databases/enable`),
    create: (nodeId: string, body: DatabaseInput) => post<HostDatabase>(`/infra/nodes/${nodeId}/databases`, { body }),
    retry: (nodeId: string, dbId: string) => post<HostDatabase>(`/infra/nodes/${nodeId}/databases/${dbId}/retry`),
    credentials: (nodeId: string, dbId: string) => get<DatabaseCredentials>(`/infra/nodes/${nodeId}/databases/${dbId}/credentials`),
    control: (nodeId: string, dbId: string, op: "start" | "stop" | "restart") =>
      post<HostDatabase>(`/infra/nodes/${nodeId}/databases/${dbId}/control`, { body: { op } }),
    logs: (nodeId: string, dbId: string, tail = 200) =>
      get<{ lines: string[]; state: string | null; health: string | null }>(`/infra/nodes/${nodeId}/databases/${dbId}/logs`, { query: { tail } }),
    remove: (nodeId: string, dbId: string, body: { confirm: string; forget?: boolean }) =>
      post<{ deleted: boolean; removedOnHost: boolean; detail: string[] }>(`/infra/nodes/${nodeId}/databases/${dbId}/delete`, { body }),
  },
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
  web: {
    get: (nodeId: string) => get<HostWebView>(`/infra/nodes/${nodeId}/web`),
    status: (nodeId: string, refresh?: boolean) =>
      get<{ observedAt: string; report: WebStatusReport; verdicts?: Record<string, CertVerdict[]> }>(`/infra/nodes/${nodeId}/web/status`, {
        query: refresh ? { refresh: "1" } : undefined,
      }),
    package: (nodeId: string, body: { id: CatalogId; remove?: boolean }) =>
      post<{ commandId: string }>(`/infra/nodes/${nodeId}/web/packages`, { body }),
    packageRun: (nodeId: string, commandId: string) => get<PackageRun>(`/infra/nodes/${nodeId}/host/runs/${commandId}`),
    createSite: (nodeId: string, body: SiteInput) =>
      post<SiteWriteResult>(`/infra/nodes/${nodeId}/web/sites`, { body }),
    updateSite: (nodeId: string, siteId: string, body: SiteInput) =>
      patch<SiteWriteResult>(`/infra/nodes/${nodeId}/web/sites/${siteId}`, { body }),
    applySite: (nodeId: string, siteId: string) =>
      post<SiteWriteResult>(`/infra/nodes/${nodeId}/web/sites/${siteId}/apply`),
    deleteSite: (nodeId: string, siteId: string) => del<void>(`/infra/nodes/${nodeId}/web/sites/${siteId}`),
    server: (nodeId: string, op: "reload" | "restart" | "renew") =>
      post<{ ok: boolean; message: string }>(`/infra/nodes/${nodeId}/web/server`, { body: { op } }),
    saveSnippet: (nodeId: string, siteId: string, text: string) =>
      put<{ site: HostSite }>(`/infra/nodes/${nodeId}/web/sites/${siteId}/snippet`, { body: { text } }),
    approveSnippet: (nodeId: string, siteId: string, hash: string) =>
      post<{ site: HostSite }>(`/infra/nodes/${nodeId}/web/sites/${siteId}/snippet/approve`, { body: { hash } }),
    processes: (nodeId: string) => get<{ items: HostProcess[] }>(`/infra/nodes/${nodeId}/web/processes`),
    createProcess: (nodeId: string, body: ProcessInput) =>
      post<HostProcess>(`/infra/nodes/${nodeId}/web/processes`, { body }),
    updateProcess: (nodeId: string, pid: string, body: ProcessInput) =>
      patch<HostProcess>(`/infra/nodes/${nodeId}/web/processes/${pid}`, { body }),
    approveProcess: (nodeId: string, pid: string, hash: string) =>
      post<HostProcess>(`/infra/nodes/${nodeId}/web/processes/${pid}/approve`, { body: { hash } }),
    applyProcess: (nodeId: string, pid: string) => post<HostProcess>(`/infra/nodes/${nodeId}/web/processes/${pid}/apply`),
    controlProcess: (nodeId: string, pid: string, op: "start" | "stop" | "restart") =>
      post<{ ok: boolean; state: { active?: string } | null; log: string[] }>(`/infra/nodes/${nodeId}/web/processes/${pid}/control`, {
        body: { op },
      }),
    deleteProcess: (nodeId: string, pid: string) => del<void>(`/infra/nodes/${nodeId}/web/processes/${pid}`),
  },
  host: {
    support: (nodeId: string) => get<HostSupport>(`/infra/nodes/${nodeId}/host/support`),
    inspect: (nodeId: string, refresh?: boolean) =>
      get<HostInspectAnswer>(`/infra/nodes/${nodeId}/host/inspect`, { query: refresh ? { refresh: "1" } : undefined }),
    harden: (nodeId: string, body: { items: HardenItem[]; extraPorts?: number[] }) =>
      post<{ commandId: string }>(`/infra/nodes/${nodeId}/host/harden`, { body }),
    hardenRun: (nodeId: string, commandId: string) =>
      get<HardenRun>(`/infra/nodes/${nodeId}/host/harden/${commandId}`),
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
