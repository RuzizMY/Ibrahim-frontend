// PLAN_6 A0 — the Application façade. One entity owning source + build +
// environments + deployments; it POINTS AT the shipped CI project and deploy
// service rather than replacing them, so /pipelines and /deployments keep working.
import { get, post, put, patch, del } from "../client";
import type { Environment, ListQuery, Page } from "../types";
import type { Deployment } from "./deployments";

export type AppKind = "web" | "api" | "static" | "docker" | "worker" | "k8s";
export type AppStatus = "never_deployed" | "deploying" | "healthy" | "failed";
export type AppEnvSlot = Environment;

/**
 * A1 detection output — stored verbatim on the app, shown in the wizard for
 * review. `confidence` + `needsReview` decide whether the wizard prefills or asks
 * (§8): a confidently wrong build command is worse than an empty one.
 */
export type JavaBuildTool = "maven" | "gradle";
export type JavaDistribution = "temurin" | "corretto" | "zulu" | "liberica";

export interface JavaBuildOption {
  tool: JavaBuildTool;
  framework: string;
  label: string;
  buildCommand: string | null;
  startCommand: string | null;
  testCommand: string | null;
  present: boolean;
}

export interface DockerfileFacts {
  /** the image the final stage starts FROM — what actually runs */
  baseImage: string | null;
  /** ENTRYPOINT then CMD of the final stage, as one command line */
  start: string | null;
  port: number | null;
  stages: number;
}

export interface AppDetected {
  stack?: string[];
  framework?: string | null;
  /** the framework as a reader knows it — the dependency that matched (`fastify`), else the rule's label */
  frameworkLabel?: string | null;
  language?: string | null;
  kind?: AppKind;
  packageManager?: string | null;
  installCommand?: string | null;
  buildCommand?: string | null;
  startCommand?: string | null;
  testCommand?: string | null;
  /** the package.json scripts the detected commands run, by name (`build` → `tsc -p .`) */
  scripts?: Record<string, string>;
  port?: number | null;
  rootDir?: string;
  dockerfilePath?: string | null;
  /** what that Dockerfile builds and runs — shown instead of commands it makes unused */
  dockerfile?: DockerfileFacts | null;
  /** folder the image is built from, repository-relative; "" is the whole checkout */
  dockerContext?: string;
  nodeVersion?: string | null;
  /** Next.js only: next.config sets `output: 'standalone'`, so the build assembles that server and it is what runs */
  nextStandalone?: boolean;
  /** the JDK major the build declares (`17`, `21`), for a java stack */
  javaVersion?: string | null;
  /** the build tool the detected commands use, for a java stack */
  javaBuildTool?: JavaBuildTool | null;
  /** the same framework's commands per build tool; `present` is whether the repository has its manifest */
  javaBuildOptions?: JavaBuildOption[];
  /** the interpreter the repository declares (`3.11`), for a python stack */
  pythonVersion?: string | null;
  /** a health endpoint the manifest proves the application serves */
  healthPath?: string | null;
  /**
   * Variable NAMES listed by the repository's `.env.example` (or `.env.sample` ·
   * `.env.template` · `.env.dist`) in the root directory — never a value.
   */
  envExample?: EnvExample | null;
  monorepo?: boolean;
  monorepoPackages?: string[];
  monorepoNote?: string | null;
  /** folders that could be the application — only filled for a detect at the repository root */
  packages?: RepoPackage[];
  /** folders discovery looked inside where nothing was recognized — still pickable */
  otherFolders?: string[];
  /** discovery stopped at its bound: there are folders it did not look inside */
  packagesTruncated?: boolean;
  /** set when `rootDir` is a package inside a workspace: lockfile + task runner live at the root */
  workspace?: { tool: "turbo" | "nx" | "lerna" | null; packageManager: string | null } | null;
  confidence?: number;
  needsReview?: boolean;
  /** files and dependencies that produced this answer */
  evidence?: string[];
  probedAt?: string;
}

export interface RepoPackage {
  /** relative to the repository root — what `rootDir` is set to */
  path: string;
  name: string | null;
  framework: string | null;
  language: string | null;
  kind: AppKind | null;
  /** false for a shared library: nothing to start, no Dockerfile */
  deployable: boolean;
}

/** `POST /applications/detect` — the resolved ref plus everything above. */
export interface DetectionResult extends AppDetected {
  ref: string;
  /** PLAN_11 R5 §9 — the template this stack + kind should start from */
  recommendedTemplate?: PipelineTemplate;
}

export interface DetectInput {
  connectionId: string;
  repo: string;
  ref?: string;
  /** re-run inside a monorepo package */
  rootDir?: string;
  /** PLAN_11 R5 §9 — what the user said they are deploying; biases a tie only */
  kind?: AppKind;
}

/** Repository binding created with the application (A1). */
export interface ApplicationSource {
  connectionId: string;
  repo: string;
  defaultBranch?: string;
}

/**
 * PLAN_13 S0 — HOW an application runs, beside the deploy target's WHERE.
 * `container` is the default and what every application stored before PLAN_13
 * reads as.
 */
export type AppRuntime = "container" | "script" | "static" | "managed";
export type ScriptRecipe = "pm2" | "systemd" | "plain" | "python_venv" | "java_jar" | "custom";

/** The reviewed config A2 provisions a pipeline + deploy service from. */
export interface AppConfig {
  /**
   * Run an image somebody else built, named WITHOUT its tag
   * (`quay.io/debezium/connect`). No repository, no pipeline, no registry
   * setting — mutually exclusive with a repository.
   */
  image?: string | null;
  /** `image` only — the tag a plain Deploy runs; absent reads as `latest` */
  imageTag?: string | null;
  buildCommand?: string | null;
  startCommand?: string | null;
  installCommand?: string | null;
  port?: number | null;
  rootDir?: string;
  /** null follows detection; "" opts out of the repository's Dockerfile */
  dockerfilePath?: string | null;
  dockerContext?: string | null;
  nodeVersion?: string | null;
  /** a JDK major; null follows detection */
  javaVersion?: string | null;
  /** whose JDK build the generated image runs on; null reads as Temurin */
  javaDistribution?: JavaDistribution | null;
  /** a Python minor (`3.11`); null follows detection */
  pythonVersion?: string | null;
  /** where the application answers "are you up"; null follows detection */
  healthPath?: string | null;
  template?: "simple" | "automatic" | "safe" | "enterprise";
  runtime?: AppRuntime;
  scriptRecipe?: ScriptRecipe;
  /** where releases are unpacked on the host (script / static runtimes) */
  installDir?: string | null;
  /** `static` only — the web root the host already serves */
  webRoot?: string | null;
  /** `static` only — the folder the build writes, relative to rootDir */
  outputDir?: string | null;
  /**
   * Next.js only — build as a standalone server even though next.config does not
   * say so (backend `slim-image.ts`); the usual image when the build cannot make one.
   */
  tryStandalone?: boolean;
  /**
   * The operator's own script. Absent means "the generated one": the server
   * writes it from the final config, so a preview is never sent back as this.
   */
  deployScript?: string | null;
}

/** `GET /applications/runtimes` — served, never duplicated in the client. */
export interface RuntimeCatalog {
  runtimes: { id: AppRuntime; title: string; summary: string; targets: string[] }[];
  recipes: { id: ScriptRecipe; title: string; summary: string }[];
  byTarget: Record<string, AppRuntime[]>;
}

export interface AppLiveEnvironment {
  environment: Environment;
  deploymentId: string;
  /** the release it runs — null for a manual version; absent on older servers */
  releaseId?: string | null;
  version: string;
  commitSha: string;
  deployedAt: string;
}

export interface AppEnvironment {
  id: string;
  appId: string;
  name: string;
  slot: AppEnvSlot;
  branchPattern: string;
  autoDeploy: boolean;
  targetId: string | null;
  /**
   * Kubernetes: the namespace this environment deploys into, under the app's bare
   * name. Null = the target's namespace, as `<slug>-<slot>`.
   */
  namespace: string | null;
  /**
   * How user traffic is moved between releases for this environment. This is
   * deliberately separate from `targetId`: the target says where the app runs,
   * the router says how production traffic reaches the old/new versions.
   */
  trafficRouter: TrafficRouterConfig | null;
  requiresApproval: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export type TrafficRouterType = "none" | "aws_alb" | "kubernetes_ingress" | "host_proxy";
export type RolloutStrategy = "instant" | "rolling" | "gradual";
export type RolloutPreset = "5-25-50-100" | "10-50-100" | "manual";

export interface TrafficRouterConfig {
  type: TrafficRouterType;
  strategy: RolloutStrategy;
  preset?: RolloutPreset;
  autoRollback?: boolean;
  healthCheckPath?: string;
  /**
   * AWS ALB/NLB routing. These ARNs are read server-side by the ALB router
   * driver; the deploy runtime still comes from the environment's target.
   */
  aws?: {
    cloudAccountId?: string;
    region?: string;
    listenerArn?: string;
    ruleArn?: string;
    stableTargetGroupArn?: string;
    canaryTargetGroupArn?: string;
    stickinessSeconds?: number;
  };
  /** Host-local proxy routing for a future Nginx/HAProxy/Traefik driver. */
  hostProxy?: {
    kind?: "nginx" | "haproxy" | "traefik";
    configPath?: string;
    reloadCommand?: string;
  };
}

export interface Application {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  description: string;
  kind: AppKind;
  projectId: string | null;
  serviceId: string | null;
  detected: AppDetected;
  config: AppConfig;
  /** derived on read from deployments + pipeline runs — never authored here */
  status: AppStatus;
  currentDeploymentId: string | null;
  lastDeployedAt: string | null;
  version: string | null;
  commitSha: string | null;
  lastEnvironment: Environment | null;
  /**
   * What each environment is serving: its newest HEALTHY deployment. A staging
   * deploy does not stop production, so the newest attempt alone is not the answer.
   * Absent on servers older than this field.
   */
  liveEnvironments?: AppLiveEnvironment[];
  labels: string[];
  archivedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** present on detail + create responses */
  environments?: AppEnvironment[];
  /** present on list + detail when the app is bound to a CI project */
  repo?: { repo: string; defaultBranch: string; framework: string | null } | null;
}

export interface ListApplicationsQuery extends ListQuery {
  status?: AppStatus;
  kind?: AppKind;
  label?: string;
  q?: string;
  includeArchived?: boolean;
}

export interface InstanceLogsQuery {
  environmentId?: string;
  tailLines?: number;
  /** the container's previous run — what it printed before it last restarted */
  previous?: boolean;
}

export interface InstanceLog {
  pod: string;
  phase: string;
  ready: boolean;
  restarts: number;
  startedAt: string | null;
  container: string | null;
  logs: string;
  /** why this pod could not be read — never the same thing as an empty log */
  error: string | null;
}

export type InstanceLogs =
  | { available: true; namespace: string; workload: string; pods: InstanceLog[]; truncatedPods: number }
  | { available: false; reason: "not_deployed" | "unsupported_target" | "unreachable"; message: string };

export interface CreateApplicationInput {
  name: string;
  slug?: string;
  description?: string;
  kind?: AppKind;
  projectId?: string | null;
  serviceId?: string | null;
  detected?: AppDetected;
  config?: AppConfig;
  labels?: string[];
  environments?: AppEnvSlot[];
  targetId?: string | null;
  /** bind a repository at create time — mutually exclusive with projectId */
  source?: ApplicationSource;
  /** variables given in the wizard, each filed where its `scope` says */
  vars?: CreateAppVar[];
}

/** Where a variable is needed: the running app, the build (a build secret), or both. */
export type AppVarScope = "runtime" | "build" | "both";

export interface EnvExample {
  /** relative to the application's root directory */
  file: string;
  /** `secret` — the name reads like a credential */
  keys: { key: string; secret: boolean }[];
  truncated: boolean;
}

export interface CreateAppVar {
  key: string;
  value: string;
  isSecret: boolean;
  scope: AppVarScope;
}

/**
 * What a saved start command or port did to the stored "Prepare container image"
 * step. The pipeline is written once, so a setting that did not reach it would
 * still build the old image.
 */
export type ImageStepSync =
  | { status: "updated" }
  | { status: "unchanged" }
  /** no pipeline stored yet — the first deploy generates one from these settings */
  | { status: "deferred" }
  | { status: "skipped"; reason: "no_repository" | "no_image_step" | "hand_edited" };

/**
 * What a saved build command did to the stored "Build" step — the same rule as
 * the image step: only a step the generator wrote is rewritten.
 */
export type BuildStepSync =
  | { status: "updated" }
  | { status: "unchanged" }
  /** no pipeline stored yet — the first deploy generates one from these settings */
  | { status: "deferred" }
  | {
      status: "skipped";
      /** shape_change = to or from no build command, which adds or removes steps */
      reason: "no_repository" | "no_build_step" | "hand_edited" | "shape_change";
    };

export type UpdateApplicationInput = Partial<
  Pick<CreateApplicationInput, "name" | "description" | "kind" | "projectId" | "serviceId" | "detected" | "config" | "labels">
> & { archived?: boolean };

export interface AdoptApplicationInput {
  projectId?: string;
  serviceId?: string;
  name?: string;
  kind?: AppKind;
  environments?: AppEnvSlot[];
}

/** CI projects / deploy services no Application wraps yet. */
export interface Adoptable {
  projects: {
    id: string;
    name: string;
    slug: string;
    repo: string;
    defaultBranch: string;
    framework: string | null;
  }[];
  services: { id: string; name: string; slug: string; projectId: string | null; targetId: string }[];
}

// ── A2: Magic Deploy + timeline ────────────────────────────────────────────

/** §33's eight phases plus the terminal failure states, projected from events. */
export type AppEventPhase =
  | "pending"
  | "queued"
  | "building"
  | "testing"
  | "packaging"
  | "deploying"
  | "health_check"
  | "success"
  | "failed"
  | "canceled"
  | "rolled_back";

/** `GET /applications/:id/attempts/:ref`. */
export interface AppAttempt {
  deployment: (Deployment & { phase: AppEventPhase }) | null;
  /** the build behind it, or the build itself when nothing was deployed */
  runId: string | null;
  live: boolean;
}

export type AppEventStatus = "info" | "running" | "success" | "failed" | "skipped";

export interface AppDeployEvent {
  id: string;
  appId: string;
  deploymentId: string | null;
  runId: string | null;
  environmentId: string | null;
  type: string;
  phase: AppEventPhase;
  status: AppEventStatus;
  message: string;
  durationMs: number | null;
  data: Record<string, unknown>;
  at: string;
}

/** One deploy attempt — a build and the deployment it triggered are one box. */
export interface TimelineAttempt {
  deploymentId: string | null;
  runId: string | null;
  phase: AppEventPhase;
  startedAt: string;
  finishedAt: string | null;
  events: AppDeployEvent[];
}

export interface Timeline {
  phase: AppEventPhase;
  attempts: TimelineAttempt[];
  events: AppDeployEvent[];
  /** SSE channel to subscribe to for live updates */
  channel: string;
}

export interface DeployInput {
  environmentId?: string;
  branch?: string;
  sha?: string;
  /** a prebuilt-image application only: run this tag instead of the configured one */
  tag?: string;
  /** production: the environment's name typed back (required from a browser session) */
  confirmEnvironment?: string;
  /** promote this exact release (the image another environment runs) — never with sha/branch/tag */
  releaseId?: string;
  /** build reading no cache (layers, dependencies, .next/cache); never with releaseId */
  noCache?: boolean;
}

export interface DeployResult {
  runId: string | null;
  deploymentId: string | null;
  environmentId: string;
  phase: "queued" | "deploying";
}

export interface ProvisionResult {
  serviceId: string;
  imageBase: string;
  created: boolean;
}

export interface CreateEnvironmentInput {
  name: string;
  slot: AppEnvSlot;
  branchPattern?: string;
  autoDeploy?: boolean;
  targetId?: string | null;
  trafficRouter?: TrafficRouterConfig | null;
  requiresApproval?: boolean;
  order?: number;
}

export type UpdateEnvironmentInput = Partial<CreateEnvironmentInput>;

// ── A3: failure UX (§14) + two-mode logs (§15) ────────────────────────────

/** The bounded set of things "Fix Automatically" may do. Anything else is manual. */
export type FixAction =
  | "add_env_var"
  | "change_port"
  | "raise_memory"
  | "set_registry_credentials"
  | "retry";

/**
 * The stored fix. `action` null means the platform explains but does not act —
 * which is the honest answer for a failing test or a full cluster.
 */
export interface FailureFix {
  action: FixAction | null;
  target?: string;
  params?: Record<string, unknown>;
  label?: string;
  /** what the user still has to supply before the button can run */
  needs?: ("value" | "confirmation")[];
  /** §14 "Recommended fix", always present */
  text: string;
}

export interface AppFailure {
  id: string;
  appId: string;
  deploymentId: string | null;
  runId: string | null;
  environmentId: string | null;
  /** rule code — `missing_env_var`, `oom_killed`, … or `unknown` */
  cause: string;
  source: "pipeline" | "deployment" | "k8s" | "unknown";
  phase: AppEventPhase;
  /** §14 what happened */
  what: string;
  /** §14 why it happened */
  why: string;
  fix: FailureFix | null;
  /** 0..100 — zero means "we did not recognise this", and the UI says so */
  confidence: number;
  logTail: string[];
  resolvedBy: { action?: string; userId?: string; at?: string; result?: string; applied?: boolean } | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface AutofixInput {
  /** required when `fix.needs` includes "value" */
  value?: string;
  isSecret?: boolean;
  /** §38 Rule 8 — production changes want the environment name typed back */
  confirmEnvironment?: string;
}

export interface AutofixResult {
  action: FixAction;
  applied: boolean;
  message: string;
  /** the change only takes effect on the next deploy */
  redeployRequired: boolean;
  deploymentId?: string | null;
  runId?: string | null;
  failure: AppFailure | null;
}

export interface AppLogLine {
  stream: string;
  line: string;
  t: string;
  jobId?: string;
  stepId?: string;
}

interface AppLogsBase {
  origin: "pipeline" | "deployment" | null;
  sourceId: string | null;
  deploymentId: string | null;
  runId: string | null;
  status: string | null;
  /** the attempt is still running, so more lines are coming */
  live: boolean;
  /** SSE channel carrying the live continuation */
  channel: string | null;
}

export interface TechnicalLogs extends AppLogsBase {
  mode: "technical";
  lines: AppLogLine[];
}

export interface SimpleLogs extends AppLogsBase {
  mode: "simple";
  /** one to three plain sentences */
  sentences: string[];
  cause: string | null;
  evidence: string[];
  lineCount: number;
}

export type AppLogs = TechnicalLogs | SimpleLogs;

export interface AppLogsQuery {
  mode?: "simple" | "technical";
  deploymentId?: string;
  runId?: string;
  limit?: number;
}

// ── A4: variables, secrets, promotion (§16) ───────────────────────────────

/**
 * A variable as the API returns it. A secret is `set: true` with `value: null`
 * and stays that way forever after the write (§28) — the browser never receives
 * a secret value, not on read and not through a promotion.
 */
export interface AppVar {
  key: string;
  isSecret: boolean;
  set: boolean;
  value: string | null;
  updatedAt: string;
}

export interface AppVarsResponse {
  environment: AppEnvironment;
  items: AppVar[];
  /** stored but not running: edited after the last deploy to this environment */
  pendingRestart: boolean;
  changedAt: string | null;
  deployedAt: string | null;
}

export interface AppVarInput {
  key: string;
  /** omit only to flip an existing plain variable to secret */
  value?: string;
  isSecret?: boolean;
}

export interface PutVarsInput {
  vars: AppVarInput[];
  /** §38 Rule 8 — production writes want the environment name typed back */
  confirmEnvironment?: string;
  redeploy?: boolean;
}

export type VarDiffKind = "added" | "changed" | "removed" | "unchanged";

export interface VarDiffEntry {
  key: string;
  kind: VarDiffKind;
  isSecret: boolean;
  /** plain values only — a secret is null on both sides */
  fromValue: string | null;
  toValue: string | null;
}

export interface VarDiff {
  from: { environmentId: string; name: string; slot: AppEnvSlot };
  to: { environmentId: string; name: string; slot: AppEnvSlot };
  entries: VarDiffEntry[];
  counts: Record<VarDiffKind, number>;
}

export interface CopyVarsInput {
  fromEnvironmentId: string;
  /** what the user ticked in the diff — omitted copies everything */
  keys?: string[];
  overwrite?: boolean;
  /** delete target keys the source lacks — the only irreversible option here */
  prune?: boolean;
  confirmEnvironment?: string;
  redeploy?: boolean;
}

export interface CopyVarsResult {
  added: string[];
  updated: string[];
  removed: string[];
  skipped: string[];
  pendingRestart: boolean;
  changedAt: string | null;
  deployedAt: string | null;
  deploy: DeployResult | null;
}

export interface PutVarsResult {
  updated: number;
  pendingRestart: boolean;
  changedAt: string | null;
  deployedAt: string | null;
  deploy: DeployResult | null;
}

// ── Guided "New environment" setup ────────────────────────────────────────

export interface SettingHint {
  likelyPerEnvironment: boolean;
  /** a plain sentence shown beside the key */
  reason: string | null;
  /** plain values only: the source value with the environment's name swapped */
  suggestedValue: string | null;
}

export interface EnvSetupPreviewVar {
  key: string;
  isSecret: boolean;
  /** plain values only; a secret is null */
  value: string | null;
  hint: SettingHint;
}

export interface EnvSetupPreview {
  from: { environmentId: string; name: string } | null;
  vars: EnvSetupPreviewVar[];
  domain: { basedOn: string | null; suggestion: string | null };
  /** namespaces other apps' environments already deploy into — join one to reach them by short name */
  namespaces: Array<{ targetId: string | null; slot: string; namespace: string; apps: string[] }>;
}

export interface EnvSetupVar {
  key: string;
  value: string;
  isSecret?: boolean;
}

export interface EnvSetupInput {
  name: string;
  slot: AppEnvSlot;
  branchPattern: string;
  autoDeploy: boolean;
  targetId?: string | null;
  /** Kubernetes only; null/absent = the target's namespace */
  namespace?: string | null;
  requiresApproval: boolean;
  settings?: { fromEnvironmentId: string; keys?: string[]; overrides?: EnvSetupVar[] } | null;
  vars?: EnvSetupVar[];
  domain?: string | null;
  deploy: boolean;
}

export type EnvSetupStepName = "environment" | "settings" | "domain" | "deploy";
export type EnvSetupStepStatus = "done" | "skipped" | "failed";

export interface EnvSetupStep {
  step: EnvSetupStepName;
  status: EnvSetupStepStatus;
  message: string;
  code?: string;
}

export interface EnvSetupResult {
  environment: AppEnvironment;
  steps: EnvSetupStep[];
  deploy: { runId: string | null; deploymentId: string | null; phase: string } | null;
}

// ── A5: domains + SSL (§17) ───────────────────────────────────────────────

export type DomainStatus = "pending" | "active" | "error";
export type SslStatus = "pending" | "issued" | "failed";
export type DomainProvider = "manual" | "cloudflare";
export type AcmeState = "none" | "pending" | "issued" | "failed" | "unsupported";

export interface DnsRecord {
  type: "CNAME" | "A";
  name: string;
  value: string;
}

/**
 * One hop between a browser and the app, as of the last check. `unknown` means
 * the cluster would not let us look — not that the hop is broken.
 */
export interface RouteStep {
  name: "dns" | "ingress" | "service" | "app";
  state: "ok" | "fail" | "unknown";
  message: string;
}

export interface AppDomain {
  id: string;
  appId: string;
  environmentId: string | null;
  domain: string;
  /**
   * `""` = the whole hostname. Otherwise `/service-a`: several applications
   * share the hostname and the path decides which one answers.
   */
  pathPrefix: string;
  /** the app is sent `/users`, not `/service-a/users`. Only read with a `pathPrefix` */
  stripPrefix: boolean;
  status: DomainStatus;
  sslStatus: SslStatus;
  provider: DomainProvider;
  cloudAccountId: string | null;
  /**
   * The Cloudflare binding (C5). Null until we published the record for the
   * user; together with `cloudAccountId` it is everything the domain card's
   * Cloudflare strip needs — there is no second place to bind a domain to a zone.
   */
  zoneId: string | null;
  recordId: string | null;
  /** the record to publish — null once we published it through the provider */
  record: DnsRecord | null;
  /** where the record must point: ingress hostname or load-balancer IP */
  target: string;
  routing: Record<string, unknown>;
  /** DNS → Ingress → Service → App. Empty until the first check, and only DNS on a target with no cluster */
  steps?: RouteStep[];
  acmeState: AcmeState;
  certExpiresAt: string | null;
  lastCheckAt: string | null;
  lastError: string | null;
  createdAt: string;
}

/** Which connected DNS provider holds a hostname — looked up, so nobody has to pick. */
export interface DnsDetection {
  provider: DomainProvider;
  cloudAccountId: string | null;
  accountName: string | null;
  zone: string | null;
  /** connected accounts that could not be asked */
  unreadable: Array<{ name: string; reason: string }>;
}

export interface CreateDomainInput {
  domain: string;
  /** `/service-a` — share the hostname with other applications. Blank = the whole hostname */
  pathPrefix?: string;
  /** remove the prefix before the request reaches the app; the server defaults to true */
  stripPrefix?: boolean;
  environmentId?: string;
  /** `auto` = the server publishes the record when a connected account holds the zone */
  provider?: DomainProvider | "auto";
  /** required when the provider publishes the record for the user */
  cloudAccountId?: string | null;
}

// ── A5: scaling (§18) ─────────────────────────────────────────────────────

/** One row, two renderings (§3): the stepper and the Advanced targets. */
export interface ScalingIntent {
  instances: number;
  autoscale: boolean;
  minInstances: number;
  maxInstances: number;
  cpuTargetPct: number;
  memoryTargetPct: number | null;
}

/** What one instance asks the scheduler for. Requests, plus an optional memory ceiling. */
export interface InstanceResources {
  cpuMillis: number;
  memoryMb: number;
  memoryLimitMb: number | null;
}

export interface LiveScaling {
  replicas: number | null;
  readyReplicas: number | null;
  /** raw cluster quantities ("250m", "512Mi"); absent from a server older than this field */
  resources?: { cpuRequest: string | null; memoryRequest: string | null; memoryLimit: string | null };
  hpa: {
    min: number;
    max: number;
    current: number | null;
    desired: number | null;
    cpuTargetPct: number | null;
  } | null;
}

/**
 * PLAN_11 R3 §29 — graceful shutdown. A property of the workload rather than of
 * one environment, surfaced here because this is where someone asking "why did
 * my deploy drop requests" comes looking. Takes effect on the next deploy.
 */
export interface DrainConfig {
  gracePeriodSeconds: number;
  preStopSleepSeconds: number;
}

export interface AppScaling extends ScalingIntent {
  environment: AppEnvironment;
  appliedAt: string | null;
  lastError: string | null;
  drain: DrainConfig | null;
  /** null = never set here; the Deployment's own resources are left alone */
  resources: InstanceResources | null;
  /** what the cluster is running — null when it cannot be read */
  live: LiveScaling | null;
}

export interface PutScalingInput extends Partial<ScalingIntent> {
  environmentId?: string;
  confirmEnvironment?: string;
  /** omitted leaves it alone; explicit null clears it to the cluster defaults */
  drain?: DrainConfig | null;
  /** omitted leaves it alone; explicit null removes the requests this screen wrote */
  resources?: InstanceResources | null;
}

export interface PutScalingResult extends AppScaling {
  applied: boolean;
  mode: "replicas" | "hpa" | "none";
  message: string;
}

// ── R2: resilience — would this environment survive losing a server? ────────

export interface ResilienceFinding {
  id: "single_copy" | "same_node" | "no_requests" | "not_applied" | "not_managed" | "off";
  severity: "error" | "warn" | "info";
  title: string;
  detail: string;
}

/** where one more copy would go: another server · only the same one · nowhere · no requests to check */
export type ResilienceFit = "other_node" | "same_node" | "none" | "unknown";

export interface AppResilience {
  environment: AppEnvironment;
  /** false when the target cannot run several copies, or nothing is deployed yet — `reason` says which */
  supported: boolean;
  reason: string | null;
  /** the defaults (spread · fast eviction · disruption budget) for this environment */
  enabled: boolean;
  /** the app must run as exactly one copy */
  singleInstance: boolean;
  production: boolean;
  managed: boolean | null;
  copies: { desired: number; ready: number; floor: number; autoscale: boolean } | null;
  nodes: string[];
  template: { spread: boolean; fastEviction: boolean } | null;
  budget: { name: string; ours: boolean } | null;
  requestsSet: boolean | null;
  findings: ResilienceFinding[];
  /** the one-click fix, made through the Scaling save */
  fix: { field: "instances" | "minInstances"; to: number; fits: ResilienceFit; reason: string } | null;
}

export interface PutResilienceInput {
  environmentId?: string;
  enabled?: boolean;
  singleInstance?: boolean;
  confirmEnvironment?: string;
}

export interface PutResilienceResult {
  environment: AppEnvironment;
  enabled: boolean;
  singleInstance: boolean;
  message: string;
}

// ── previews: one environment per pull request (docs/CI_GAPS.md B6) ─────────

export interface AppPreviewSettings {
  enabled: boolean;
  /** null = the staging environment's target, else the app's own */
  targetId: string | null;
  /** `preview.example.com` → `pr-42.preview.example.com` */
  baseDomain: string | null;
  ttlHours: number;
  maxOpen: number;
}

export type AppPreviewStatus = "deploying" | "live" | "failed" | "removing" | "removed" | "refused";

export interface AppPreview {
  id: string;
  prNumber: number;
  prUrl: string | null;
  branch: string | null;
  sha: string | null;
  runId: string | null;
  runNumber: number | null;
  targetType: string | null;
  status: AppPreviewStatus;
  url: string | null;
  error: string | null;
  expiresAt: string | null;
  removedAt: string | null;
  removedReason: string | null;
  updatedAt: string;
}

export interface AppPreviewsState {
  settings: AppPreviewSettings;
  target: { id: string; name: string; type: string } | null;
  /** why previews cannot run on that target; null = they can */
  refusal: string | null;
  /** null = the pipeline file lives in the repository and is read at build time */
  pipelineRunsOnPullRequests: boolean | null;
  previews?: AppPreview[];
}

// ── docs/APP_STORAGE.md: persistent disks ─────────────────────────────────

export type VolumeAccessMode = "ReadWriteOnce" | "ReadWriteMany";

/** The claim as the cluster has it — read live, never stored. */
export interface LiveClaim {
  claimName: string;
  volume: string;
  /** Pending · Bound · Lost · Unknown */
  phase: string;
  requestedGb: number | null;
  /** null until bound */
  capacityGb: number | null;
  storageClass: string | null;
  accessModes: string[];
}

export interface AppVolume {
  id: string;
  environmentId: string;
  name: string;
  mountPath: string;
  sizeGb: number;
  /** null = the cluster's default class */
  storageClass: string | null;
  accessMode: VolumeAccessMode;
  fsGroup: number | null;
  /** stamped by the deploy that mounted it */
  appliedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  live: LiveClaim | null;
  /** why the disk is not ready, in one sentence; null = nothing wrong (or the cluster was not read) */
  problem: VolumeProblem | null;
  /** from the kubelet; null = not reported — never read as 0 */
  usage: VolumeUsage | null;
}

export interface VolumeProblem {
  code: string;
  severity: "error" | "warn" | "info";
  title: string;
  fix: string;
  /** the cluster's own words */
  detail: string | null;
}

export interface VolumeUsage {
  usedBytes: number;
  capacityBytes: number;
}

export interface StorageClassInfo {
  name: string;
  isDefault: boolean;
  allowVolumeExpansion: boolean;
  provisioner: string;
}

export interface AppStorage {
  environment: AppEnvironment;
  /** false = not a Kubernetes target; `reason` says why */
  supported: boolean;
  reason: string | null;
  volumes: AppVolume[];
  /** claims kept in the cluster for disks that were detached */
  detached: LiveClaim[];
  /** null = the cluster could not be read */
  classes: StorageClassInfo[] | null;
  /** `<namespace>/<deployment>-` — the claim is this plus the disk name */
  claimPrefix: string | null;
  clusterError: string | null;
  /** why usage is missing, when it is */
  usageNote: string | null;
}

export interface PutVolumeInput {
  environmentId?: string;
  confirmEnvironment?: string;
  mountPath: string;
  sizeGb: number;
  storageClass?: string | null;
  accessMode?: VolumeAccessMode;
  fsGroup?: number | null;
}

export interface PutVolumeResult {
  volume: Omit<AppVolume, "live">;
  created: boolean;
  warnings: string[];
  applies: "next_deploy";
}

export interface VolumeEnvInput {
  environmentId?: string;
  confirmEnvironment?: string;
}

// ── power: stop / start an environment ────────────────────────────────────

/** Read from the target each time — there is no stored "stopped" flag to drift. */
export interface AppPower {
  environment: AppEnvironment;
  state: "running" | "stopped" | "unknown";
  /** false → `reason` says why this target cannot be stopped from here */
  supported: boolean;
  reason: string | null;
  /** what was read, in words — "0 of 0 instances ready", "container exited" */
  detail: string | null;
  targetType: string | null;
}

export interface AppPowerResult extends AppPower {
  message: string;
}

export interface AppPowerInput {
  environmentId?: string;
  /** production only: the environment's name typed back */
  confirmEnvironment?: string;
}

// ── A6: metrics (§21) + infrastructure summary (§20) ──────────────────────

export type AppMetricKey = "cpu" | "memory" | "instances" | "restarts" | "requests" | "latency" | "errors";
export type MetricRange = "15m" | "1h" | "6h" | "24h" | "7d";

export interface MetricPoint {
  time: string;
  value: number | null;
  p50?: number | null;
  p95?: number | null;
  p99?: number | null;
}

export interface RuntimeSample {
  /** millicores across every pod */
  cpu: number | null;
  /** bytes across every pod */
  memory: number | null;
  instances: number | null;
  restarts: number | null;
}

export type AppUsageGapReason =
  | "not_cluster"
  | "unreachable"
  | "metrics_server_missing"
  | "metrics_forbidden"
  | "no_samples"
  | "metrics_error";

export interface AppUsageGap {
  reason: AppUsageGapReason;
  message: string;
}

export interface AppMetrics {
  environment: AppEnvironment;
  environmentId: string;
  range: MetricRange;
  step: number;
  series: Record<AppMetricKey, MetricPoint[]>;
  /** why a chart is empty: nothing collects it yet vs it really is zero */
  sources: Record<AppMetricKey, "runtime" | "probe" | "none">;
  current: RuntimeSample;
  /** why CPU/memory are empty right now; null when they were read. Optional: older servers omit it */
  usageGap?: AppUsageGap | null;
  monitoredServiceId: string | null;
  /** deploys inside the window — the annotations that explain a spike */
  deployMarkers: { id: string; at: string; version: string; status: string }[];
  /** K6_TESTING L2 — load tests that watched this application inside the window */
  loadTestMarkers?: { id: string; at: string; endedAt: string | null; name: string; number: number; status: string }[];
}

export interface InfrastructureSummary {
  applications: { total: number; healthy: number; deploying: number; failed: number; neverDeployed: number };
  deployments: { last24h: number; failed24h: number; healthy: number };
  clusters: { total: number; connected: number; nodes: number; nodesReady: number; pods: number };
  nodes: { total: number; online: number; offline: number };
  utilization: { cpuPct: number | null; memoryPct: number | null };
}

// ── A7: pipeline builder + templates (§10, §11, §12) ──────────────────────

export type PipelineTemplate = "simple" | "automatic" | "safe" | "enterprise";

export interface PipelineStepDef {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  /** PLAN_11 §17 — run even when an earlier step in the job failed */
  always?: boolean;
  /** PLAN_11 R1 §43 — wall-clock cap for this step alone */
  timeoutSeconds?: number;
  /** PLAN_11 R1 §43 — `attempts` is the total number of tries; 1 is no retry */
  retry?: { attempts?: number; backoffSeconds?: number };
  /** PLAN_11 R1 §43 — the step may fail without failing the job (refused on `deploy`/`docker-push`) */
  continueOnError?: boolean;
  /**
   * docs/CI_GAPS.md G9 — run only when this holds: `branch`, `tag`, `trigger`, `env.X`,
   * `changed('glob')`, `success()` / `failure()` / `always()`, `&& || ! ( )`.
   */
  if?: string;
}

/** PLAN_11 R1 §16 — what the job asks the runner for; the runner clamps it. */
export interface PipelineResourcesDef {
  cpus?: number;
  memoryMb?: number;
  diskMb?: number;
}

/** PLAN_11 §18 — a sidecar container the job's steps reach by `id` as a hostname. */
export interface PipelineServiceDef {
  id: string;
  image: string;
  env?: Record<string, string>;
  ports?: number[];
  command?: string[];
  ready?: { logContains?: string; healthcheck?: boolean; timeoutSeconds?: number };
}

export interface PipelineJobDef {
  id: string;
  name: string;
  runsOn: string;
  needs: string[];
  services?: PipelineServiceDef[];
  /** PLAN_11 R1 §16 — cpu / memory / disk request for this job's container */
  resources?: PipelineResourcesDef;
  /** docs/CI_GAPS.md G12 — checkout paths handed to the jobs that need this one */
  persist?: string[];
  /** docs/CI_GAPS.md G12 — start from what upstream jobs persisted */
  attach?: boolean;
  /**
   * docs/CI_GAPS.md G5 — one run per combination (`{ node: [18, 20] }`, plus an
   * optional `exclude` list); `${{ matrix.node }}` is substituted when the run starts.
   */
  matrix?: Record<string, Array<string | number | boolean | Record<string, string | number | boolean>>>;
  /** docs/CI_GAPS.md G6 — N copies; a `test-split` step gives each its share of the test files */
  parallelism?: number;
  /** docs/CI_GAPS.md G9 — run this job only when this holds; `failure()` = a job it needs failed */
  if?: string;
  /** docs/CI_GAPS.md G10 — run on a Fleet Agent host by role tag or name; `container: false` = on the host itself */
  placement?: { label?: string; node?: string; container?: boolean; gpus?: "all" | number };
  /** docs/CI_GAPS.md G11 — a short-lived OIDC token (`IBRAHIM_OIDC_TOKEN`); `awsRoleArn` also sets the AWS SDK variables */
  oidc?: boolean | { audience?: string | string[]; awsRoleArn?: string };
  /** docs/CI_GAPS.md G8 — a job template from the workspace library (`ws/node-ci@1`); then `steps` is empty */
  uses?: string;
  with?: Record<string, unknown>;
  steps: PipelineStepDef[];
}

/** docs/CI_GAPS.md G4 — globs over changed paths; one or the other, never both */
export interface PipelinePathFilter {
  paths?: string[];
  pathsIgnore?: string[];
}

export interface PipelineDefinition {
  /** `push` is absent on a pipeline that only runs by hand or on tags (a taken-over file can say so) */
  triggers: {
    push?: { branches: string[] } & PipelinePathFilter;
    pullRequest?: PipelinePathFilter & Record<string, unknown>;
    manual: boolean;
  };
  jobs: PipelineJobDef[];
}

export interface PipelineStepView {
  name: string;
  uses: string | null;
  run: string | null;
  with: Record<string, unknown>;
  /** PLAN_11 §17 — runs even when an earlier step in the job failed */
  always?: boolean;
  /** PLAN_11 R1 §43 — the controls the definition carries for this step */
  timeoutSeconds?: number | null;
  retry?: { attempts: number; backoffSeconds: number } | null;
  continueOnError?: boolean;
  /** last run's outcome for this step */
  status: string | null;
  durationMs: number | null;
  image: string | null;
  /** PLAN_11 §17 — counts a `test-report` step recorded on the last run */
  tests?: { total: number; passed: number; failed: number; skipped: number; durationMs: number } | null;
  /** PLAN_11 §19 — what a `http-test` step checked on the last run */
  checks?: { total: number; passed: number; failed: number } | null;
  /** PLAN_11 R2 §12 — what a `scan` step found on the last run */
  scan?: { kind: string; critical: number; high: number; medium: number; low: number; unknown: number } | null;
  /** PLAN_11 R1 §43 — tries the last run spent here; null when it ran once */
  attempts?: number | null;
  /** PLAN_11 R1 §43 — it failed, and `continueOnError` let the job carry on */
  tolerated?: boolean;
  /** docs/CI_GAPS.md B1 — a `test-split` step's impact order on the last run (changedFiles null = not known) */
  impact?: { changedFiles: number | null; impacted: number; files: number } | null;
}

export interface PipelineJobView {
  /** docs/CI_GAPS.md G5/G6 — the last run's copies of a matrix / parallel job; `status` is the worst one */
  copies?: { id: string; name: string; status: string | null }[];
  /** G5/G6 — copied off the definition by the page so the canvas can say how many times the job runs */
  matrix?: PipelineJobDef["matrix"];
  parallelism?: number;
  id: string;
  name: string;
  runsOn: string;
  /** PLAN_11 §18 — sidecars this job's steps can reach */
  services?: { id: string; image: string; ports: number[] }[];
  /** PLAN_11 R1 §16 — what this job asks the runner for */
  resources?: PipelineResourcesDef | null;
  needs: string[];
  steps: PipelineStepView[];
  status: string | null;
}

export interface PipelineView {
  projectId: string | null;
  /** `visual` is editable; `yaml` is read-only and lives in the repository */
  sourceType: "visual" | "yaml" | "none";
  yamlPath: string | null;
  template: PipelineTemplate | null;
  definition: PipelineDefinition | null;
  jobs: PipelineJobView[];
  /** the approval node the canvas draws — derived from the environment */
  approval: { environmentId: string; environmentName: string; required: boolean } | null;
  lastRun: {
    id: string;
    number: number;
    status: string;
    branch: string | null;
    sha: string | null;
    createdAt: string;
    durationMs: number | null;
  } | null;
  templates: { id: PipelineTemplate; title: string; summary: string; audience: string; current: boolean }[];
}

/** One problem in the YAML editor's text — a line wherever the server could find one. */
export interface PipelineSourceIssue {
  message: string;
  /** canonical path into the definition, e.g. `jobs.1.steps.3.uses` */
  path: string | null;
  line: number | null;
  col: number | null;
}

/** `GET /applications/:id/pipeline/source` — the YAML tier over the same stored definition. */
export interface PipelineSourceView {
  /** false for a repository file and for an app with no repository */
  editable: boolean;
  /** GitHub Actions spellings in the text shown, and what they are read as */
  spellings?: PipelineSourceIssue[];
  source: string | null;
  /** `yours` = the text last saved here · `generated` = rendered · `repository` = the file */
  origin: "yours" | "generated" | "repository" | null;
  /** the user's own text exists, but the definition changed elsewhere since (canvas, environments) */
  setAside: boolean;
  /** version token a save sends back — moves on every definition change */
  hash: string;
  repository: { path: string; branch: string; error: string | null } | null;
  adoptedFrom: { path: string; branch: string; at: string } | null;
}

export interface PipelineSourceSaveResult {
  definition: PipelineDefinition;
  warnings: PipelineSourceIssue[];
  /** GitHub Actions spellings that were understood, and what they were read as */
  spellings?: PipelineSourceIssue[];
  saved: boolean;
  hash: string;
}

/** "Manage in Ibrahim" — preview (or result) of taking a repository file over. */
export interface PipelineTakeOver {
  path: string;
  branch: string;
  source: string;
  sourceHash: string;
  definition: PipelineDefinition;
  warnings: PipelineSourceIssue[];
  /** GitHub Actions spellings understood in the file */
  spellings?: PipelineSourceIssue[];
  applied: boolean;
}

export interface PipelineDiff {
  addedJobs: string[];
  removedJobs: string[];
  changedJobs: string[];
  addedSteps: { job: string; step: string }[];
  removedSteps: { job: string; step: string }[];
}

export interface TemplateSwitchInput {
  template: PipelineTemplate;
  environmentId?: string;
  /** false previews the diff, true commits to it */
  apply?: boolean;
  stagingSlot?: AppEnvSlot | null;
}

/**
 * PLAN_11 R5 §38 — `POST /applications/detect/pipeline`. The model proposes, the
 * server's schema decides, and nothing is stored unless `apply` says so (which
 * needs an `appId`, because there is nothing to store it on before then).
 */
export interface GeneratePipelineInput {
  appId?: string;
  environmentId?: string;
  environmentSlot?: AppEnvSlot;
  stagingSlot?: AppEnvSlot | null;
  branch?: string;
  kind?: AppKind;
  detected?: AppDetected;
  config?: AppConfig;
  template?: PipelineTemplate;
  /** false skips the model and returns the deterministic template */
  useModel?: boolean;
  /** a proposal the user already reviewed — re-pinned, never re-generated */
  definition?: PipelineDefinition;
  apply?: boolean;
}

export interface PipelineProposal {
  template: PipelineTemplate;
  /** `model` proposed it · `template` generated it · `reviewed` is one handed back */
  source: "model" | "template" | "reviewed";
  definition: PipelineDefinition;
  /** what the template alone produces — what the diff is against */
  baseline: PipelineDefinition;
  diff: PipelineDiff;
  notes: string[];
  /** what the server refused to take from the proposal, and why */
  warnings: string[];
  model: { id: string; name: string } | null;
  /** why the template was used instead of the model, when it was */
  fallbackReason: string | null;
  environment: { autoDeploy: boolean; requiresApproval: boolean };
  applied: boolean;
}

export interface TemplateSwitchResult {
  template: PipelineTemplate;
  definition: PipelineDefinition;
  diff: PipelineDiff;
  notes: string[];
  environment: { autoDeploy: boolean; requiresApproval: boolean };
  applied: boolean;
}

/** §12 — one commit, the stages it went through, and whether it shipped. */
export interface AppChange {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  authorAvatar: string | null;
  at: string | null;
  /** the provider's page for the commit, "" when it did not say */
  url: string;
  run: { id: string; number: number; status: string; stages: { name: string; status: string }[] } | null;
  /** the commit's newest build finished — NOT that it deployed anywhere */
  deployed: boolean;
  /** this environment has run the commit healthy, at any age; absent on older servers */
  servedHere?: boolean;
}

export interface CommitDiffFile {
  path: string;
  /** the path before a rename */
  previousPath: string | null;
  status: "added" | "removed" | "modified" | "renamed";
  additions: number | null;
  deletions: number | null;
  /** unified hunks from the first `@@`; null — `omitted` says why */
  patch: string | null;
  /** null with a null patch: renamed or mode-only, nothing to draw */
  omitted: "too_large" | "binary" | "budget" | null;
}

/** One commit against its parent, or `base`...`head` (merge-base) when `base` is set. */
export interface CommitDiff {
  base: string | null;
  head: string;
  /** the provider's own page for this diff, "" when not reported */
  url: string;
  /** commits in base...head; null for a single commit */
  commits: number | null;
  files: CommitDiffFile[];
  /** more files changed than are listed */
  truncated: boolean;
}

export type ApprovalStatus = "pending" | "approved" | "rejected" | "consumed" | "expired";

export interface DeployApproval {
  id: string;
  appId: string;
  environmentId: string;
  runId: string | null;
  deploymentId: string | null;
  commitSha: string;
  branch: string;
  status: ApprovalStatus;
  reason: string;
  requestedBy: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface ApprovalDecisionResult {
  approval: DeployApproval;
  deploy: { runId: string | null; deploymentId: string | null } | null;
  message: string;
}

/** A gated environment answers the Deploy button with a request, not a deploy. */
export interface AwaitingApprovalResult {
  runId: null;
  deploymentId: null;
  environmentId: string;
  phase: "awaiting_approval";
  approval: DeployApproval | null;
  message: string;
}

// ---- docs/APPS.md — the application as a service home ----------------------------------------

/** A typed pointer to evidence; `lib/app-context.ts` turns it into a route with the app scope applied. */
export type EvidenceLink =
  | { to: "build"; runId: string }
  | { to: "release"; releaseId: string }
  | { to: "deployment"; deploymentId: string }
  | { to: "approvals" }
  | { to: "failure"; failureId: string }
  | { to: "metrics" }
  | { to: "logs"; errorsOnly?: boolean }
  | { to: "traces"; errorsOnly?: boolean }
  | { to: "alert"; alertId: string }
  | { to: "observe_service"; serviceId: string }
  | { to: "load_test"; testId: string }
  | { to: "load_test_run"; runId: string }
  | { to: "security_target"; targetId: string }
  | { to: "security_finding"; findingId: string; targetId: string }
  | { to: "k8s_cluster"; clusterId: string; namespace?: string }
  | { to: "k8s_workload"; clusterId: string; namespace: string; name: string }
  | { to: "cloud_account"; accountId: string }
  | { to: "cloudflare_zone"; zoneId: string; hostname?: string }
  | { to: "domains" }
  | { to: "ci" }
  /** docs/APP_STORAGE.md — the environment's disks */
  | { to: "storage" }
  /** R2 — the resilience card on Scaling & storage */
  | { to: "scaling" };

export type StoryTone = "ok" | "info" | "warn" | "error" | "deploy" | "neutral";

export const RELATION_KINDS = [
  "runs_on",
  "routes_through",
  "depends_on",
  "tests",
  "scans",
  "observed_as",
  "built_by",
] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];

export const RELATION_ENTITY_TYPES = [
  "deploy_target",
  "k8s_cluster",
  "k8s_workload",
  "cloud_account",
  "cloud_resource",
  "cloudflare_zone",
  "hostname",
  "observe_service",
  "telemetry_service",
  "security_target",
  "load_test",
  "pipeline",
  "external_service",
] as const;
export type RelationEntityType = (typeof RELATION_ENTITY_TYPES)[number];

export interface AppRelation {
  /** derived: a deterministic key; manual: the row id */
  key: string;
  kind: RelationKind;
  entity: { type: RelationEntityType; id: string; name: string; ref: Record<string, string> };
  environmentId: string | null;
  source: "deployment" | "discovery" | "manifest" | "telemetry" | "manual";
  /** 0..100 — 100 is configuration, below it an observation */
  confidence: number;
  evidence: string;
  validFrom: string | null;
  validTo: string | null;
  manual: boolean;
}

export interface AppRelationSet {
  relations: AppRelation[];
  rejected: AppRelation[];
  gaps: string[];
}

export interface CreateRelationInput {
  environmentId?: string | null;
  kind: RelationKind;
  entityType: RelationEntityType;
  entityId: string;
  entityName?: string;
  ref?: Record<string, string>;
  evidence?: string;
}

export type StoryKind =
  | "build"
  | "tests"
  | "scan"
  | "release"
  | "deploy"
  | "canary"
  | "approval"
  | "failure"
  | "load_test"
  | "alert"
  | "security"
  | "k8s_operation"
  | "k8s_event"
  | "edge_change"
  | "storage_change";

export interface StoryEntry {
  id: string;
  at: string;
  kind: StoryKind;
  title: string;
  detail: string | null;
  tone: StoryTone;
  environmentId: string | null;
  version: string | null;
  commitSha: string | null;
  link: EvidenceLink | null;
}

export interface AppStory {
  from: string;
  to: string;
  entries: StoryEntry[];
  gaps: string[];
  truncated: boolean;
}

export type AppVerdict = "healthy" | "attention" | "failing" | "not_deployed";

export interface OverviewFinding {
  id: string;
  area: "health" | "delivery" | "security" | "performance" | "runtime" | "edge";
  severity: "error" | "warn" | "info";
  title: string;
  evidence: string | null;
  link: EvidenceLink | null;
}

export interface ConfidenceItem {
  id: "ci" | "tests" | "scan" | "signature" | "load_test" | "canary" | "rollback";
  label: string;
  state: "pass" | "fail" | "warn" | "running" | "unknown";
  detail: string;
  link: EvidenceLink | null;
  /**
   * Release readiness setup — on the Tests and Security gate rows while the live release
   * lacks the evidence. `configured`: the pipeline already produces it (a new release is
   * what is missing); null = the pipeline could not be read (e.g. it is a repository file).
   */
  setup?: {
    check: ReadinessCheck;
    configured: boolean | null;
    /** scan only — the pipeline's strictest scan; `none` = it reports and never blocks */
    gate?: ScanGate | null;
    /** scan only — recent builds would all have passed this stricter level */
    suggest?: { level: "high" | "critical"; reason: string } | null;
  } | null;
}

/** none = reports only · critical = stops on critical · high = stops on high or critical */
export type ScanGate = "none" | "critical" | "high";

/** How strict the pipeline's scan is and what recent builds say about going stricter. */
export interface ScanReadiness {
  current: ScanGate | null;
  builds: number;
  withCritical: number;
  withHigh: number;
  suggest: "high" | "critical" | null;
  sentence: string | null;
}

/** pipeline-step checks set up by the safety-setup sheet */
export type SafetyCheck = "tests" | "scan";
/** every readiness row that has a Set up action */
export type ReadinessCheck = SafetyCheck | "signature" | "load_test";

/** `GET /applications/:id/load-test-setup` — a proposed first load test; creating it stays on /performance */
export interface LoadTestSetup {
  environments: {
    id: string;
    name: string;
    slot: "dev" | "staging" | "production";
    url: string | null;
    testEnvironment: "development" | "staging" | "production";
    canGate: boolean;
  }[];
  suggestedEnvironmentId: string | null;
  paths: { path: string; label: string; source: "rum" | "health" | "home"; views: number | null }[];
  rumUsed: boolean;
  defaults: { users: number; rampSeconds: number; holdSeconds: number; p95Ms: number; errorRatePct: number };
  existing: { id: string; name: string; environment: string | null; lastRunAt: string | null }[];
  suggestedName: string;
  pipelineHash: string;
}
export type ScanLevel = "warn" | "high" | "critical";

/** `GET /applications/:id/safety-setup/:check` — the proposed pipeline change, in words and YAML */
export interface SafetyPlan {
  check: SafetyCheck;
  status: "ready" | "already" | "no_tests" | "no_repository" | "repository_file";
  sentences: string[];
  notes: string[];
  repoChange: { summary: string; command: string | null } | null;
  snippet: string | null;
  before: string | null;
  after: string | null;
  hash: string;
  level?: ScanLevel;
  /** scan only */
  readiness?: ScanReadiness | null;
}

export interface RuntimeFacet {
  label: string;
  tone: StoryTone;
  summary: string;
  link: EvidenceLink | null;
}

export interface ServiceMapNode {
  id: string;
  kind: "visitor" | "edge" | "hostname" | "router" | "app" | "workload" | "cluster" | "dependency";
  label: string;
  tone: StoryTone;
  fact: string;
  link: EvidenceLink | null;
}

export interface Recommendation {
  id: string;
  title: string;
  reason: string;
  link: EvidenceLink | null;
  /** `fromDeploymentId` is rolled back; it lands on `toVersion` */
  action: { kind: "rollback"; fromDeploymentId: string; toVersion: string } | null;
}

export interface AppOverview {
  environmentId: string | null;
  environmentName: string | null;
  generatedAt: string;
  verdict: AppVerdict;
  headline: string;
  live: { deploymentId: string; version: string; commitSha: string | null; releaseId: string | null; deployedAt: string } | null;
  rollback: { deploymentId: string; version: string } | null;
  attention: OverviewFinding[];
  confidence: ConfidenceItem[];
  runtime: { kubernetes: RuntimeFacet | null; cloud: RuntimeFacet | null; edge: RuntimeFacet | null };
  map: { nodes: ServiceMapNode[]; edges: { from: string; to: string }[] };
  recommendations: Recommendation[];
  freshness: { source: string; observedAt: string | null }[];
  relations: AppRelation[];
  gaps: string[];
}

export const applications = {
  list: (query?: ListApplicationsQuery) => get<Page<Application>>("/applications", { query }),
  get: (id: string) => get<Application>(`/applications/${id}`),
  create: (body: CreateApplicationInput) => post<Application>("/applications", { body }),
  update: (id: string, body: UpdateApplicationInput) =>
    patch<Application & { imageStep?: ImageStepSync; buildStep?: BuildStepSync }>(`/applications/${id}`, { body }),
  /** Removes the Application only — the CI project and deploy service survive. */
  remove: (id: string) => del<void>(`/applications/${id}`),
  adopt: (body: AdoptApplicationInput) => post<Application>("/applications/adopt", { body }),
  /** Scan a repo and recommend a configuration. Creates nothing. */
  detect: (body: DetectInput) => post<DetectionResult>("/applications/detect", { body }),
  /** the wizard's folder browser: sub-folders of one path in a repository */
  folders: (body: { connectionId: string; repo: string; ref: string; path: string }) =>
    post<{ path: string; supported: boolean; folders: string[] }>("/applications/detect/folders", { body }),
  /**
   * R5 §38 — propose a pipeline for what was detected. Preview by default; with
   * `apply` (and an `appId`) it saves through the same validation the canvas uses.
   */
  generatePipeline: (body: GeneratePipelineInput) =>
    post<PipelineProposal>("/applications/detect/pipeline", { body }),
  adoptable: () => get<Adoptable>("/applications/adoptable"),
  /** PLAN_13 S0 — which runtimes exist and which targets can honour each. */
  runtimes: () => get<RuntimeCatalog>("/applications/runtimes"),
  /**
   * The script a runtime + recipe would generate. Pure; writes nothing.
   * `recipe` is the one the config means when it names none.
   */
  runtimeScript: (body: { slug: string; config: AppConfig; detected?: Pick<AppDetected, "framework" | "nextStandalone"> }) =>
    post<{ script: string; recipe?: ScriptRecipe }>("/applications/runtime-script", { body }),
  deployments: (id: string, limit?: number) =>
    get<{ items: (Deployment & { phase: AppEventPhase })[] }>(`/applications/${id}/deployments`, {
      query: { limit },
    }),
  /**
   * One attempt by a deployment id or a build's run id — at any age, and only if
   * it is this application's. `deployment` is null for a build that deployed
   * nothing; `live` is whether its environment is serving this deployment now.
   */
  attempt: (id: string, ref: string) =>
    get<AppAttempt>(`/applications/${id}/attempts/${encodeURIComponent(ref)}`),
  /**
   * The Deploy button. Provisions on first use, then hands off to the runners —
   * unless the environment is gated (A7), in which case it answers with the
   * approval request instead of a deployment.
   */
  deploy: (id: string, body?: DeployInput) =>
    post<DeployResult | AwaitingApprovalResult>(`/applications/${id}/deploy`, { body: body ?? {} }),
  /** Release readiness setup: preview adding tests / a security scan to the pipeline. */
  safetySetup: (id: string, check: SafetyCheck, level?: ScanLevel) =>
    get<SafetyPlan>(`/applications/${id}/safety-setup/${check}`, { query: level ? { level } : undefined }),
  /** Apply the previewed change — 409 `pipeline_changed` when the pipeline moved since. */
  applySafetySetup: (id: string, check: SafetyCheck, body: { hash: string; level?: ScanLevel }) =>
    post<{ plan: SafetyPlan; applied: boolean; hash: string }>(`/applications/${id}/safety-setup/${check}`, { body }),
  loadTestSetup: (id: string) => get<LoadTestSetup>(`/applications/${id}/load-test-setup`),
  /** run a load test after every deploy to a (non-production) environment */
  loadTestGate: (id: string, body: { testId: string; environmentId: string; hash: string }) =>
    post<{ status: "updated" | "already"; hash: string }>(`/applications/${id}/load-test-setup/gate`, { body }),
  /** Provision without deploying — shows what Magic Deploy would create. */
  provision: (id: string, body?: DeployInput) =>
    post<ProvisionResult>(`/applications/${id}/provision`, { body: body ?? {} }),
  timeline: (id: string, query?: { deploymentId?: string; runId?: string; limit?: number }) =>
    get<Timeline>(`/applications/${id}/timeline`, { query }),
  /** A3 §14 — explanations, newest first. */
  failures: (id: string, limit?: number) =>
    get<{ items: AppFailure[] }>(`/applications/${id}/failures`, { query: { limit } }),
  /** One attempt's explanation. `ref` is a deployment id, a run id or "latest". */
  failure: (id: string, ref: string) =>
    get<{ failure: AppFailure | null }>(`/applications/${id}/failures/${ref}`),
  /**
   * "Fix Automatically". The action comes off the stored failure — the body only
   * carries what a human must supply, so this can never execute an arbitrary one.
   */
  autofix: (id: string, failureId: string, body?: AutofixInput) =>
    post<AutofixResult>(`/applications/${id}/failures/${failureId}/autofix`, { body: body ?? {} }),
  /** A3 §15 — the same stream read two ways. */
  logs: (id: string, query?: AppLogsQuery) => get<AppLogs>(`/applications/${id}/logs`, { query }),
  /** What the instances are printing right now, read from the cluster — needs no collector. */
  instanceLogs: (id: string, query?: InstanceLogsQuery) =>
    get<InstanceLogs>(`/applications/${id}/logs/instances`, { query }),
  environments: {
    list: (id: string) => get<{ items: AppEnvironment[] }>(`/applications/${id}/environments`),
    create: (id: string, body: CreateEnvironmentInput) =>
      post<AppEnvironment>(`/applications/${id}/environments`, { body }),
    update: (id: string, envId: string, body: UpdateEnvironmentInput) =>
      patch<AppEnvironment>(`/applications/${id}/environments/${envId}`, { body }),
    remove: (id: string, envId: string) => del<void>(`/applications/${id}/environments/${envId}`),
    /** the guided wizard: source settings with hints + a web address suggestion. Never a secret value */
    setupPreview: (id: string, query: { fromEnvironmentId?: string; name?: string }) =>
      get<EnvSetupPreview>(`/applications/${id}/environments/setup/preview`, { query }),
    /** create + copy settings + domain + first deploy; each step after the row reports on its own */
    setup: (id: string, body: EnvSetupInput) =>
      post<EnvSetupResult>(`/applications/${id}/environments/setup`, { body }),
  },
  /** A4 §16 — variables and secrets, per environment. */
  vars: {
    list: (id: string, envId: string) =>
      get<AppVarsResponse>(`/applications/${id}/environments/${envId}/vars`),
    put: (id: string, envId: string, body: PutVarsInput) =>
      put<PutVarsResult>(`/applications/${id}/environments/${envId}/vars`, { body }),
    remove: (id: string, envId: string, key: string, confirmEnvironment?: string) =>
      del<void>(`/applications/${id}/environments/${envId}/vars/${encodeURIComponent(key)}`, {
        query: { confirmEnvironment },
      }),
    /** promotion preview — secrets are compared server-side, never returned */
    diff: (id: string, envId: string, fromEnvironmentId: string) =>
      get<VarDiff>(`/applications/${id}/environments/${envId}/vars/diff`, {
        query: { fromEnvironmentId },
      }),
    copyFrom: (id: string, envId: string, body: CopyVarsInput) =>
      post<CopyVarsResult>(`/applications/${id}/environments/${envId}/copy-from`, { body }),
  },
  /** A5 §17 — domains, DNS records and certificate state. */
  domains: {
    list: (id: string) => get<{ items: AppDomain[] }>(`/applications/${id}/domains`),
    create: (id: string, body: CreateDomainInput) => post<AppDomain>(`/applications/${id}/domains`, { body }),
    /** Reads only: which connected account, if any, can publish the record for this name. */
    detect: (id: string, domain: string) =>
      get<DnsDetection>(`/applications/${id}/domains/detect`, { query: { domain } }),
    /** "Check now" — the same check the background sweep runs */
    verify: (id: string, domainId: string) =>
      post<AppDomain>(`/applications/${id}/domains/${domainId}/verify`, { body: {} }),
    /** Move a domain to another environment — the hostname stays, its Ingress changes. */
    move: (id: string, domainId: string, environmentId: string) =>
      patch<AppDomain>(`/applications/${id}/domains/${domainId}`, { body: { environmentId } }),
    remove: (id: string, domainId: string) => del<void>(`/applications/${id}/domains/${domainId}`),
  },
  /** A6 §21 — the seven series for one environment, plus deploy annotations. */
  metrics: (id: string, query?: { environmentId?: string; range?: MetricRange }) =>
    get<AppMetrics>(`/applications/${id}/metrics`, { query }),
  /** A6 §20 — workspace rollup over clusters, nodes, apps and deploys. */
  summary: () => get<InfrastructureSummary>("/applications/summary"),
  /** A7 §10/§11 — the pipeline as the builder shows it, with last-run status. */
  pipeline: {
    get: (id: string, environmentId?: string) =>
      get<PipelineView>(`/applications/${id}/pipeline`, { query: { environmentId } }),
    save: (id: string, definition: PipelineDefinition) =>
      put<{ definition: PipelineDefinition }>(`/applications/${id}/pipeline`, { body: { definition } }),
    /** omit `apply` to preview the diff — switching regenerates the definition */
    template: (id: string, body: TemplateSwitchInput) =>
      post<TemplateSwitchResult>(`/applications/${id}/pipeline/template`, { body }),
    /** the YAML tier — same definition as the canvas, rendered by the server */
    source: (id: string) => get<PipelineSourceView>(`/applications/${id}/pipeline/source`),
    /** `dryRun` only checks; a save must name the `hash` it loaded (409 `pipeline_changed`) */
    saveSource: (id: string, body: { source: string; hash?: string; dryRun?: boolean }) =>
      put<PipelineSourceSaveResult>(`/applications/${id}/pipeline/source`, { body }),
    /** omit `apply` to preview — taking over stops builds reading the repository file */
    takeOver: (id: string, body: { apply?: boolean; expectedSourceHash?: string }) =>
      post<PipelineTakeOver>(`/applications/${id}/pipeline/take-over`, { body }),
    returnToRepository: (id: string) =>
      post<{ path: string }>(`/applications/${id}/pipeline/return-to-repository`, { body: {} }),
  },
  /** A7 §12 — commits on the environment's branch with their pipeline stages. */
  changes: (id: string, query?: { environmentId?: string; limit?: number; branch?: string }) =>
    get<{ branch?: string | null; items: AppChange[] }>(`/applications/${id}/changes`, { query }),
  /** What one commit changed — or, with `base`, everything between `base` and it. */
  commitDiff: (id: string, sha: string, base?: string) =>
    get<CommitDiff>(`/applications/${id}/commits/${sha}/diff`, { query: base ? { base } : undefined }),
  /** A7 §11 — release approvals for gated environments. */
  approvals: {
    list: (id: string, limit?: number) =>
      get<{ items: DeployApproval[] }>(`/applications/${id}/approvals`, { query: { limit } }),
    approve: (id: string, approvalId: string, reason?: string) =>
      post<ApprovalDecisionResult>(`/applications/${id}/approvals/${approvalId}/approve`, { body: { reason } }),
    reject: (id: string, approvalId: string, reason?: string) =>
      post<DeployApproval>(`/applications/${id}/approvals/${approvalId}/reject`, { body: { reason } }),
  },
  /** A5 §18 — instances and autoscaling, intent plus what is really running. */
  scaling: {
    get: (id: string, environmentId?: string) =>
      get<AppScaling>(`/applications/${id}/scaling`, { query: { environmentId } }),
    put: (id: string, body: PutScalingInput) => put<PutScalingResult>(`/applications/${id}/scaling`, { body }),
  },
  /** R2 — spread, fast eviction, disruption budget, and whether one more copy fits. */
  resilience: {
    get: (id: string, environmentId?: string) =>
      get<AppResilience>(`/applications/${id}/resilience`, { query: { environmentId } }),
    put: (id: string, body: PutResilienceInput) =>
      put<PutResilienceResult>(`/applications/${id}/resilience`, { body }),
  },
  /** docs/APPS.md — the decision overview for one environment. */
  overview: (id: string, query?: { environmentId?: string; range?: MetricRange }) =>
    get<AppOverview>(`/applications/${id}/overview`, { query }),
  /** docs/APPS.md — commits, builds, scans, releases, deploys, canary, load tests, alerts on one axis. */
  story: (id: string, query?: { environmentId?: string; range?: MetricRange; from?: string; to?: string }) =>
    get<AppStory>(`/applications/${id}/story`, { query }),
  /** docs/APPS.md — the identity contract: derived + manual relationships. */
  relations: {
    list: (id: string, environmentId?: string) =>
      get<AppRelationSet>(`/applications/${id}/relations`, { query: { environmentId } }),
    add: (id: string, body: CreateRelationInput) => post<AppRelation>(`/applications/${id}/relations`, { body }),
    reject: (id: string, key: string) => post<void>(`/applications/${id}/relations/reject`, { body: { key } }),
    /** a manual row's id, or a rejected derivation's key (restores it) */
    remove: (id: string, key: string) => del<void>(`/applications/${id}/relations/${encodeURIComponent(key)}`),
  },
  previews: {
    get: (id: string) => get<AppPreviewsState>(`/applications/${id}/previews`),
    saveSettings: (id: string, body: AppPreviewSettings) => put<AppPreviewsState>(`/applications/${id}/previews/settings`, { body }),
    remove: (id: string, previewId: string) => del<{ status: string }>(`/applications/${id}/previews/${previewId}`),
  },
  /** docs/APP_STORAGE.md — disks per environment; saves apply on the next deploy. */
  storage: {
    get: (id: string, environmentId?: string) =>
      get<AppStorage>(`/applications/${id}/storage`, { query: { environmentId } }),
    put: (id: string, name: string, body: PutVolumeInput) =>
      put<PutVolumeResult>(`/applications/${id}/storage/${encodeURIComponent(name)}`, { body }),
    /** detach — the data stays in the cluster */
    detach: (id: string, name: string, query: VolumeEnvInput) =>
      del<{ applies: "next_deploy"; dataKept: true }>(`/applications/${id}/storage/${encodeURIComponent(name)}`, {
        query: { environmentId: query.environmentId, confirmEnvironment: query.confirmEnvironment },
      }),
    deleteData: (id: string, name: string, body: VolumeEnvInput & { confirmName: string }) =>
      post<{ deleted: true; claimName: string }>(
        `/applications/${id}/storage/${encodeURIComponent(name)}/delete-data`,
        { body },
      ),
  },
  power: {
    get: (id: string, environmentId?: string) =>
      get<AppPower>(`/applications/${id}/power`, { query: { environmentId } }),
    stop: (id: string, body: AppPowerInput) => post<AppPowerResult>(`/applications/${id}/stop`, { body }),
    start: (id: string, body: AppPowerInput) => post<AppPowerResult>(`/applications/${id}/start`, { body }),
  },
};
