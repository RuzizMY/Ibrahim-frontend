// CI/CD + edge: projects, runs, git connections, domains, firewall rules, analytics.
// All under /api/v1 (project/run/connection paths are workspace-scoped).
import { get, post, patch, put, del } from "../client";
import type { ListQuery, Page } from "../types";
import type { PipelineStepDef } from "./applications";

export type PipelineSource =
  | { type: "yaml"; path?: string }
  | { type: "visual"; definition: unknown };

export interface BranchRule {
  pattern: string;
  environment: string;
  autoDeploy?: boolean;
}

export interface Project {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  gitConnectionId: string;
  repo: string;
  defaultBranch: string;
  framework: string | null;
  pipelineSource: PipelineSource;
  branchRules: BranchRule[];
  team: string | null;
  concurrencyLimit: number;
  autoCancelSuperseded: boolean;
  webhookUrl?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectInput {
  name: string;
  gitConnectionId: string;
  repo: string;
  defaultBranch?: string;
  pipelineSource?: PipelineSource;
  branchRules?: BranchRule[];
  team?: string;
  concurrencyLimit?: number;
  autoCancelSuperseded?: boolean;
}

export type UpdateProjectInput = Partial<CreateProjectInput> & { framework?: string | null };

export type PipelineRunStatus = "queued" | "building" | "ready" | "error" | "canceled";

export interface PipelineRun {
  id: string;
  projectId: string;
  number: number;
  trigger: unknown;
  commit: unknown;
  /** environment slot a manual deploy named for this run; null = the definition decides */
  environment?: string | null;
  status: PipelineRunStatus;
  jobs: unknown[];
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  artifactRefs: unknown[];
  error: string | null;
  createdAt: string;
}

/** PLAN_11 §22 — the immutable artifact a deployment ships. */
export interface Release {
  id: string;
  workspaceId: string;
  projectId: string;
  runId: string;
  number: number;
  version: string;
  commitSha: string;
  shortSha: string | null;
  branch: string | null;
  repo: string;
  imageRef: string | null;
  imageDigest: string | null;
  artifactRefs: string[];
  testSummary: TestSummary | null;
  /** PLAN_11 R2 §12 — findings rolled up from every scan step of the build */
  scanSummary: ScanRollUp | null;
  /** PLAN_11 R2 §42 — the cosign record, when the image was signed */
  signature: ReleaseSignature | null;
  status: "available" | "revoked";
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface TestSummary {
  suites?: number;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
}

export interface TestFailure {
  suite: string;
  name: string;
  classname: string | null;
  type: "failure" | "error";
  message: string;
  durationMs: number;
}

/** PLAN_11 §17 — one `test-report` step's results. */
export interface TestRun {
  id: string;
  runId: string;
  jobId: string;
  stepName: string;
  format: string;
  reportPath: string;
  suites: number;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  failures: TestFailure[];
  createdAt: string;
}

export interface ArtifactEntry {
  name: string;
  sizeBytes: number;
  url: string;
  /** PLAN_11 R2 §21 — null for an artifact uploaded before checksums were recorded */
  sha256: string | null;
}

/** PLAN_11 R2 §12 — the severity counts a build's scans produced. */
export interface ScanRollUp {
  critical: number;
  high: number;
  medium: number;
  low: number;
  unknown: number;
  /** how many scan steps went into this — no scans is not no findings */
  scans: number;
}

export type ScanSeverity = "critical" | "high" | "medium" | "low";

export interface ScanFinding {
  severity: ScanSeverity;
  id: string;
  package: string | null;
  version: string | null;
  fixedVersion: string | null;
  title: string;
  target: string;
  url: string | null;
}

/** PLAN_11 R2 §12 — one `scan` step's results. */
export interface ScanRun {
  id: string;
  runId: string;
  jobId: string;
  stepName: string;
  kind: "container" | "filesystem" | "secrets" | "dependencies";
  scanner: string;
  target: string;
  failOn: ScanSeverity | "none";
  critical: number;
  high: number;
  medium: number;
  low: number;
  unknown: number;
  durationMs: number;
  findings: ScanFinding[];
  createdAt: string;
}

export interface ReleaseSignature {
  tool: "cosign";
  keyRef: string;
  digest: string;
  imageRef: string;
  tlogUploaded: boolean;
  signedAt: string;
}

export interface GitConnection {
  id: string;
  workspaceId: string;
  provider: "github" | "gitlab" | "bitbucket";
  /** `app` = a GitHub App installation (docs/CONNECT_APPS.md §3); no token is stored */
  authType: "oauth" | "pat" | "app";
  accountLogin: string;
  scopes: string[];
  baseUrl: string | null;
  /** GitHub App connections only */
  installationId: number | null;
  token: { set: boolean };
  /** where the installation's repositories and permissions are changed (GitHub App only) */
  manageUrl: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** The GitHub App this deployment uses, if any (docs/CONNECT_APPS.md §3). */
export interface GithubAppStatus {
  configured: boolean;
  /** env = the server's configuration; vault = registered from Settings */
  source: "env" | "vault" | null;
  slug: string | null;
  name: string | null;
  htmlUrl: string | null;
  owner: string | null;
  /** whether an owner may register one from here */
  selfSetup: boolean;
  /** without the App's OAuth client the installer cannot be verified, so Connect is refused */
  canVerifyInstaller: boolean;
  webhookUrl: string;
  publicUrl: { ok: boolean; origin: string; reason: string | null };
}

/** A provider with a plain OAuth "Connect with X" (docs/CONNECT_APPS.md §4). */
export type ConnectProviderId = "gitlab" | "bitbucket" | "slack" | "jira" | "notion" | "clickup" | "cloudflare" | "digitalocean";

export interface ConnectProviderStatus {
  id: ConnectProviderId;
  label: string;
  /** what a finished connect creates — `git` = a git connection, `data_source` = a connector, `cloud_account` = a cloud account */
  target: "git" | "data_source" | "cloud_account";
  /** `data_source` target: the connector type it creates */
  connectorType: string | null;
  configured: boolean;
  /** env = the server's configuration; vault = registered from Settings */
  source: "env" | "vault" | null;
  /** web host the application lives on (a self-managed GitLab's own) */
  host: string;
  hostConfigurable: boolean;
  clientId: string | null;
  /** whether an owner may register one from here */
  selfSetup: boolean;
  /** paste this into the provider's application form */
  callbackUrl: string;
  registerUrl: string;
  registerHint: string;
  /** what a sign-in asks for now (the registration's own list, where it has one) */
  scopes: string[];
  /** whether that list is edited with the registration */
  scopesConfigurable: boolean;
}

/**
 * The repo webhook as the provider reports it. `installed: null` means the
 * provider would not say — never render it as "missing".
 */
export interface WebhookStatus {
  url: string;
  installed: boolean | null;
  hookId: string | null;
  active: boolean | null;
  /** GitHub only; null = not reported, not "it worked" */
  lastDelivery: { ok: boolean; code: number | null; message: string | null } | null;
  publicUrl: { ok: boolean; origin: string; reason: string | null };
  reason: string | null;
}

/** Every project on one connection, plus what is true of the connection itself. */
export interface ConnectionWebhookCheck {
  provider: GitConnection["provider"];
  publicUrl: WebhookStatus["publicUrl"];
  token: {
    ok: boolean;
    login: string | null;
    scopes: string[];
    /** null = the provider does not report scopes for this kind of token */
    canManageHooks: boolean | null;
    reason: string | null;
  };
  projects: Array<WebhookStatus & { projectId: string; name: string; repo: string }>;
  truncated: boolean;
}

/** Repository as the provider reports it — the source picker's row. */
export interface GitRepo {
  id: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  url: string;
}

export interface GitBranch {
  name: string;
  sha: string;
}

/**
 * One commit as `/projects/:id/commits` returns it — the provider's own data,
 * merged with the latest pipeline run for that sha, so a picker row can say
 * whether the commit ever built.
 */
export interface ProjectCommit {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  authorAvatar: string | null;
  branch: string | null;
  date: string | null;
  /** the provider's permalink; "" when the payload omitted one */
  url: string;
  run: { id: string; number: number; status: PipelineRunStatus } | null;
}

export interface Domain {
  id: string;
  projectId: string;
  domain: string;
  branch: string;
  status: string;
  sslStatus: string;
  verificationRecord: string;
  addedAt: string;
  updatedAt: string;
}

export interface FirewallRule {
  id: string;
  name: string;
  matchType: "ip" | "country" | "path" | "ua";
  matchValue: string;
  action: "block" | "allow" | "challenge";
  active: boolean;
  hits: number;
  createdAt: string;
  updatedAt: string;
}

export type AnalyticsRange = "7d" | "30d" | "90d";

/**
 * PLAN_11 R6 §30 — one build's static files, kept resolvable after the next
 * release replaces it. `baseUrl` is what the framework's `assetPrefix` has to be
 * set to for a browser to ever ask this store for anything.
 */
export interface StaticBundle {
  runId: string;
  publishedAt: string;
  urlPath: string;
  files: number;
  bytes: number;
}

export interface StaticAssets {
  baseUrl: string;
  bundles: StaticBundle[];
}

// ── docs/CI_GAPS.md G8 — workspace step library ─────────────────────────────

export type LibraryKind = "step" | "job";

export interface LibraryInput {
  name: string;
  type: "string" | "number" | "boolean";
  required: boolean;
  default?: string | number | boolean;
  description?: string;
}

export interface LibraryItem {
  id: string;
  name: string;
  /** what a pipeline writes, before `@<version>` */
  ref: string;
  kind: LibraryKind;
  description: string;
  createdAt: string;
  updatedAt: string;
  latestVersion: number;
  inputs: LibraryInput[];
}

export interface LibraryVersion {
  version: number;
  inputs: LibraryInput[];
  definition: Record<string, unknown>;
  changelog: string;
  createdBy: string | null;
  createdAt: string;
  /** the version as YAML — what the editor opens */
  source?: string;
}

/** A ready-made item a workspace can add to its own library (backend `library-starters.ts`). */
export interface LibraryStarter {
  id: string;
  /** the name it is added under, `ws/<name>` */
  name: string;
  kind: LibraryKind;
  title: string;
  summary: string;
  audience: string;
  inputs: LibraryInput[];
  /** the workspace already has an item with this name */
  installed: boolean;
  /** the YAML that gets added — readable before adding */
  source: string;
}

/** Steps several pipelines repeat (backend `library-suggest.ts`). */
export interface LibraryDuplicate {
  id: string;
  /** distinct pipelines that hold it */
  pipelines: number;
  inputs: LibraryInput[];
  /** the item it would become — `${{ inputs.x }}` where the copies differ */
  steps: PipelineStepDef[];
  /** per occurrence, same order: that copy's values */
  values: Record<string, string | number | boolean>[];
  occurrences: { projectId: string; projectName: string; jobId: string; jobName: string; from: number }[];
}

export interface LibraryExtractPreview {
  inputs: LibraryInput[];
  steps: PipelineStepDef[];
  /** the inputs as they apply to the selected steps */
  values: Record<string, string | number | boolean>;
  /** other pipelines holding the same steps */
  matches: { projectId: string; projectName: string; jobId: string; jobName: string }[];
  /** publishing would refuse this — say why before anyone presses Save */
  problem: string | null;
}

export interface LibraryWriteResult {
  projectId: string;
  projectName: string;
  status: "updated" | "unchanged" | "refused";
  reason?: string;
}

export interface LibraryUsage {
  latestVersion: number;
  data: { projectId: string; projectName: string; version: number; where: string[]; behind: number }[];
  /** pipelines whose file lives in the repository — read at run time, so not listed */
  unscanned: number;
}

export interface LibraryDiff {
  from: number;
  to: number;
  fromYaml: string;
  toYaml: string;
  lines: { op: " " | "+" | "-"; text: string }[];
}

// ── docs/CI_GAPS.md G7 — debug a failed job ─────────────────────────────────

export interface DebugSession {
  id: string;
  runId: string;
  runNumber: number;
  jobId: string;
  jobName: string;
  status: "preparing" | "ready" | "failed" | "ended";
  error: string | null;
  failingStep: { index: number; name: string };
  /** only an admin's session gets the job's secrets; a pull request never does */
  withSecrets: boolean;
  createdAt: string;
  expiresAt: string;
  lastActivityAt: string;
  endedReason: string | null;
}

export interface DebugTicket {
  sessionToken: string;
  wsUrl: string;
  expiresAt: string;
}

// ── docs/CI_GAPS.md G10 / G11 — your own hosts, cloud identity ─────────────

export interface PlacedJob {
  jobId: string;
  name: string;
  runsOn: string;
  placement: { label?: string; node?: string; container: boolean; gpus?: "all" | number };
  /** step names, so the approver reads what will run */
  steps: string[];
  hash: string;
  /** `current: false` = the job changed since it was approved; builds fail closed until re-approved */
  approval: { approvedBy: string; approvedAt: string; current: boolean } | null;
}

export interface OidcIssuerInfo {
  enabled: boolean;
  issuer: string;
  providerUrl: string;
  defaultAudience: string;
  ttlSeconds: number;
  publiclyReachable: boolean;
}

export const pipelines = {
  oidc: () => get<OidcIssuerInfo>("/pipelines/oidc"),
  placements: {
    list: (projectId: string) => get<{ data: PlacedJob[] }>(`/projects/${projectId}/placements`),
    approve: (projectId: string, jobId: string) =>
      post<PlacedJob>(`/projects/${projectId}/placements/${encodeURIComponent(jobId)}/approve`),
    revoke: (projectId: string, jobId: string) =>
      del<void>(`/projects/${projectId}/placements/${encodeURIComponent(jobId)}/approve`),
  },
  library: {
    list: () => get<{ data: LibraryItem[] }>("/pipeline-library"),
    get: (id: string) => get<Omit<LibraryItem, "latestVersion" | "inputs"> & { versions: LibraryVersion[] }>(`/pipeline-library/${id}`),
    create: (
      body: { name: string; kind: LibraryKind; description?: string; changelog?: string } & (
        | { source: string }
        | { inputs: LibraryInput[]; definition: Record<string, unknown> }
      ),
    ) =>
      post<LibraryItem & { versions: LibraryVersion[] }>("/pipeline-library", { body }),
    publish: (id: string, body: { source: string; changelog?: string; description?: string }) =>
      post<LibraryVersion>(`/pipeline-library/${id}/versions`, { body }),
    usage: (id: string) => get<LibraryUsage>(`/pipeline-library/${id}/usage`),
    diff: (id: string, from: number, to: number) => get<LibraryDiff>(`/pipeline-library/${id}/diff`, { query: { from, to } }),
    remove: (id: string) => del<void>(`/pipeline-library/${id}`),
    starters: () => get<{ data: LibraryStarter[] }>("/pipeline-library/starters"),
    duplicates: () => get<{ data: LibraryDuplicate[]; unscanned: number }>("/pipeline-library/duplicates"),
    applyDuplicate: (id: string, body: { name: string; description?: string; replace: string[] }) =>
      post<{ item: LibraryItem; results: (LibraryWriteResult & { replaced: number })[] }>(
        `/pipeline-library/duplicates/${encodeURIComponent(id)}/apply`,
        { body },
      ),
    extract: (body: { steps: PipelineStepDef[]; projectId?: string }) =>
      post<LibraryExtractPreview>("/pipeline-library/extract", { body }),
    /** moves every pin of this item in the named pipelines; `to` defaults to the latest */
    upgrade: (id: string, body: { projectIds: string[]; to?: number }) =>
      post<{ to: number; results: (LibraryWriteResult & { from: number[] })[] }>(`/pipeline-library/${id}/upgrade`, { body }),
    /** adds a starter as an ordinary workspace item; answers in the list shape */
    addStarter: (starterId: string, body: { name?: string } = {}) =>
      post<LibraryItem>(`/pipeline-library/starters/${encodeURIComponent(starterId)}/add`, { body }),
  },
  debug: {
    start: (runId: string, jobId: string) =>
      post<DebugSession & DebugTicket>(`/runs/${runId}/jobs/${encodeURIComponent(jobId)}/debug`),
    get: (id: string) => get<DebugSession>(`/debug-sessions/${id}`),
    ticket: (id: string) => post<DebugTicket>(`/debug-sessions/${id}/ticket`),
    end: (id: string) => del<void>(`/debug-sessions/${id}`),
  },
  projects: {
    list: (query?: ListQuery) => get<Page<Project>>("/projects", { query }),
    get: (id: string) => get<Project>(`/projects/${id}`),
    create: (body: CreateProjectInput) => post<Project>("/projects", { body }),
    update: (id: string, body: UpdateProjectInput) => patch<Project>(`/projects/${id}`, { body }),
    remove: (id: string) => del<void>(`/projects/${id}`),
    branches: (id: string) => get<{ items: GitBranch[] }>(`/projects/${id}/branches`),
    commits: (id: string, query?: { branch?: string; limit?: number }) =>
      get<{ items: ProjectCommit[] }>(`/projects/${id}/commits`, { query }),
    listSecrets: (id: string) => get<{ items: Array<{ id: string; key: string }> }>(`/projects/${id}/secrets`),
    setSecret: (id: string, body: { key: string; value: string }) =>
      put<void>(`/projects/${id}/secrets`, { body }),
    deleteSecret: (id: string, key: string) => del<void>(`/projects/${id}/secrets/${key}`),
    runs: (id: string, query?: ListQuery & { status?: PipelineRunStatus; branch?: string }) =>
      get<Page<PipelineRun>>(`/projects/${id}/runs`, { query }),
    dispatchRun: (id: string, body?: { branch?: string; sha?: string }) =>
      post<PipelineRun>(`/projects/${id}/runs`, { body: body ?? {} }),
    webhook: (id: string) => get<WebhookStatus>(`/projects/${id}/webhook`),
    /** A provider refusal is the answer, not an error: 200 with `installed: false` and a reason. */
    installWebhook: (id: string) => post<WebhookStatus>(`/projects/${id}/webhook`),
    /** PLAN_11 R6 §30 — the asset bundles still being served, newest first. */
    staticAssets: (id: string) => get<StaticAssets>(`/projects/${id}/static-assets`),
  },
  runs: {
    get: (runId: string) => get<PipelineRun>(`/runs/${runId}`),
    cancel: (runId: string) => post<{ runId: string; canceling: true }>(`/runs/${runId}/cancel`),
    /** `noCache`: build again reading no cache; never inherited from the run being retried */
    retry: (runId: string, opts?: { noCache?: boolean }) =>
      post<PipelineRun>(`/runs/${runId}/retry`, opts?.noCache ? { body: { noCache: true } } : undefined),
    artifacts: (runId: string) => get<{ items: ArtifactEntry[] }>(`/runs/${runId}/artifacts`),
    /** PLAN_11 §17 — every `test-report` step of this run, plus the roll-up */
    tests: (runId: string) =>
      get<{ items: TestRun[]; summary: TestSummary | null }>(`/runs/${runId}/tests`),
    /** PLAN_11 §22 — 404s when the run produced none */
    release: (runId: string) => get<Release>(`/runs/${runId}/release`),
    /** PLAN_11 R2 §12 — every `scan` step of this run, plus the roll-up */
    scans: (runId: string) =>
      get<{ items: ScanRun[]; summary: ScanRollUp | null }>(`/runs/${runId}/scans`),
  },
  /** PLAN_11 R2 §42 — workspace cosign key. Write-only; reads only say whether one is set. */
  signingKey: {
    /** `publicKey` only for a key generated here — an uploaded key brings none */
    status: () => get<{ configured: boolean; publicKey: string | null }>("/pipelines/signing-key"),
    /** cosign makes the pair on the server; only the public half comes back. 409 `signing_key_exists` unless `replace` */
    generate: (body: { replace?: boolean } = {}) =>
      post<{ configured: true; publicKey: string }>("/pipelines/signing-key/generate", { body }),
    set: (body: { privateKey: string; password?: string }) =>
      put<void>("/pipelines/signing-key", { body }),
    remove: () => del<void>("/pipelines/signing-key"),
  },
  releases: {
    list: (query?: { projectId?: string; status?: Release["status"]; limit?: number; before?: string }) =>
      get<{ items: Release[] }>("/releases", { query }),
    get: (id: string) => get<Release>(`/releases/${id}`),
    artifacts: (id: string) => get<{ items: ArtifactEntry[] }>(`/releases/${id}/artifacts`),
    revoke: (id: string, body?: { notes?: string }) =>
      post<Release>(`/releases/${id}/revoke`, { body: body ?? {} }),
  },
  githubApp: {
    status: () => get<GithubAppStatus>("/git/github-app"),
    /** owner: the form GitHub's "register an App from a manifest" page expects */
    manifest: (body: { org?: string; public?: boolean }) =>
      post<{ action: string; manifest: string; publicUrl: GithubAppStatus["publicUrl"] }>("/git/github-app/manifest", { body }),
    remove: () => del<void>("/git/github-app"),
    /** editor: where to send the browser to install the App on an account */
    install: (body: { returnTo?: string }) => post<{ url: string }>("/git/github-app/install", { body }),
  },
  connect: {
    providers: () => get<{ items: ConnectProviderStatus[] }>("/connect/providers"),
    /** owner: register (or rotate the secret of) this server's OAuth application */
    register: (provider: ConnectProviderId, body: { clientId: string; clientSecret?: string; host?: string; scopes?: string[] }) =>
      put<{ provider: ConnectProviderId; configured: true; host: string; clientId: string }>(`/connect/${provider}/app`, { body }),
    remove: (provider: ConnectProviderId) => del<void>(`/connect/${provider}/app`),
    /** editor: where to send the browser to sign in and consent */
    start: (provider: ConnectProviderId, body: { returnTo?: string }) => post<{ url: string }>(`/connect/${provider}/start`, { body }),
    /** a sign-in that reached several things (Jira sites): what can be picked — read again from the provider */
    pickChoices: (provider: ConnectProviderId, pick: string) =>
      get<{ provider: ConnectProviderId; choices: Array<{ id: string; label: string; detail: string | null }>; returnTo: string | null }>(
        `/connect/${provider}/pick/${encodeURIComponent(pick)}`,
      ),
    pick: (provider: ConnectProviderId, pick: string, choice: string) =>
      post<{ provider: ConnectProviderId; sourceId: string | null; accountId: string | null; created: boolean }>(`/connect/${provider}/pick/${encodeURIComponent(pick)}`, {
        body: { choice },
      }),
  },
  gitConnections: {
    list: (query?: ListQuery) => get<Page<GitConnection>>("/git-connections", { query }),
    create: (body: {
      provider: "github" | "gitlab" | "bitbucket";
      authType: "oauth" | "pat";
      token: string;
      /** Bitbucket only: the Atlassian email an API token is paired with */
      username?: string;
      baseUrl?: string;
    }) => post<GitConnection>("/git-connections", { body }),
    remove: (id: string) => del<void>(`/git-connections/${id}`),
    repos: (id: string, query?: { search?: string }) =>
      get<{ items: GitRepo[] }>(`/git-connections/${id}/repos`, { query }),
    webhooks: (id: string) => get<ConnectionWebhookCheck>(`/git-connections/${id}/webhooks`),
    /** Branches of a repo that is not a project yet — the PLAN_6 A1 wizard. */
    branches: (id: string, repo: string) =>
      get<{ items: GitBranch[] }>(`/git-connections/${id}/branches`, { query: { repo } }),
  },
  domains: {
    list: (projectId: string) => get<{ items: Domain[] }>(`/projects/${projectId}/domains`),
    add: (projectId: string, body: { domain: string; branch?: string }) =>
      post<Domain>(`/projects/${projectId}/domains`, { body }),
    remove: (id: string) => del<void>(`/domains/${id}`),
    verify: (id: string) => post<Domain & { verified: boolean; detail?: string }>(`/domains/${id}/verify`),
  },
  firewallRules: {
    list: (query?: ListQuery) => get<Page<FirewallRule>>("/firewall-rules", { query }),
    create: (body: {
      name: string;
      matchType: FirewallRule["matchType"];
      matchValue: string;
      action: FirewallRule["action"];
      active?: boolean;
    }) => post<FirewallRule>("/firewall-rules", { body }),
    update: (id: string, body: Partial<FirewallRule>) =>
      patch<FirewallRule>(`/firewall-rules/${id}`, { body }),
    remove: (id: string) => del<void>(`/firewall-rules/${id}`),
  },
  analytics: {
    summary: (projectId: string, query?: { range?: AnalyticsRange }) =>
      get<{ range: string; visitors: number; pageviews: number; bounce: number }>(
        `/projects/${projectId}/analytics/summary`,
        { query },
      ),
    timeseries: (projectId: string, query?: { range?: AnalyticsRange }) =>
      get<{ range: string; items: { day: string; visitors: number; pageviews: number }[] }>(
        `/projects/${projectId}/analytics/timeseries`,
        { query },
      ),
    pages: (projectId: string, query?: { range?: AnalyticsRange }) =>
      get<{ range: string; items: unknown[] }>(`/projects/${projectId}/analytics/pages`, { query }),
    referrers: (projectId: string, query?: { range?: AnalyticsRange }) =>
      get<{ range: string; items: unknown[] }>(`/projects/${projectId}/analytics/referrers`, { query }),
    devices: (projectId: string, query?: { range?: AnalyticsRange }) =>
      get<{ range: string; items: unknown[] }>(`/projects/${projectId}/analytics/devices`, { query }),
    geo: (projectId: string, query?: { range?: AnalyticsRange }) =>
      get<{ range: string; items: unknown[] }>(`/projects/${projectId}/analytics/geo`, { query }),
  },
};
