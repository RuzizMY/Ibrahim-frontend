// K6_TESTING L0–L4 — performance tests, their runs, and the hosts (Docker
// daemons, Kubernetes namespaces) that generate the load.
//
// The definition is engine-independent: nothing here is named after k6. A test
// is one document (target · steps · load · thresholds · variables), and a run
// carries its own copy, so editing a test never rewrites what an old run did.
import { get, post, patch, put, del } from "../client";
import type { ListQuery, Page } from "../types";
import type { RequestAuth } from "@/lib/api-collections";

export type LoadTestMode = "builder" | "script";
export type LoadTestEnvironment = "development" | "staging" | "production" | "custom";
export type LoadTestMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

export interface LoadTestPair {
  key: string;
  value: string;
  enabled: boolean;
}

export type LoadTestExtractSource = "body" | "header" | "status";
export type LoadTestAssertSource = "body" | "header" | "status" | "duration";
export type LoadTestAssertOp = "equals" | "not_equals" | "contains" | "not_contains" | "exists" | "not_exists" | "lt" | "gt";

/** A value read out of a response, kept per virtual user for the steps after it. */
export interface LoadTestExtract {
  var: string;
  from: LoadTestExtractSource;
  /** body: a JSON path, blank for the whole body · header: its name · status: unused */
  path: string;
}

export interface LoadTestAssertion {
  from: LoadTestAssertSource;
  path: string;
  op: LoadTestAssertOp;
  /** unused for exists / not_exists; milliseconds for duration */
  value: string;
}

/**
 * Authentication for every step that does not opt out. The same shape a
 * collection item stores, so `AuthEditor` edits both.
 */
export type LoadTestAuth = RequestAuth;

export interface LoadTestData {
  /** a `POST /datasets/uploads` reference — the rows are never in the definition */
  uploadRef: string;
  filename: string;
  /** per_user: a user keeps one row · shared: every iteration takes the next row */
  assign: "per_user" | "shared";
  columns: string[];
}

/**
 * L2 — what the test puts load on, in the platform's own terms. Changes nothing
 * about what executes: it says where the run page looks, and whose charts get a
 * marker when a run starts and ends.
 */
export interface LoadTestWatch {
  /** telemetry `service.name` — scopes the traces and logs panels */
  service: string;
  appId: string | null;
  nodeId: string | null;
  /** a monitored service on /observe */
  serviceId: string | null;
}

export interface LoadTestStep {
  id: string;
  name: string;
  method: LoadTestMethod;
  /** a path under the target's base URL, or an absolute URL on the same origin */
  url: string;
  headers: LoadTestPair[];
  query: LoadTestPair[];
  body: { mode: "none" | "json" | "raw" | "form"; content: string; form: LoadTestPair[] };
  /** null = anything below 400 passes */
  expectStatus: number | null;
  thinkSeconds: number;
  /** `none` sends this step without the test's authentication */
  auth: "inherit" | "none";
  extract: LoadTestExtract[];
  assertions: LoadTestAssertion[];
}

export interface LoadProfile {
  startVus: number;
  stages: Array<{ seconds: number; target: number }>;
}

export type LoadTestThresholdMetric =
  | "p50"
  | "p90"
  | "p95"
  | "p99"
  | "avg"
  | "max"
  | "error_rate"
  | "checks_rate"
  | "rps"
  // L5: web vitals, judged at the 75th percentile — need a browser journey
  | "lcp"
  | "fcp"
  | "ttfb"
  | "inp"
  | "cls";

export type LoadTestBrowserAction = "goto" | "click" | "fill" | "select" | "press" | "wait_for" | "assert_text" | "assert_url" | "wait";

/** L5 — one thing a person does in a page. Declarative: a selector and a value, never code. */
export interface LoadTestBrowserStep {
  id: string;
  name: string;
  action: LoadTestBrowserAction;
  /** a CSS selector — for the actions that touch an element */
  selector: string;
  /** goto: a path · fill: text · select: option value · press: key · assert_*: text it contains · wait: seconds */
  value: string;
}

/** L5 — a few real browsers repeating a journey beside the requests, for as long as the load lasts. */
export interface LoadTestBrowserJourney {
  vus: number;
  steps: LoadTestBrowserStep[];
}

export interface LoadTestThreshold {
  metric: LoadTestThresholdMetric;
  op: "<" | "<=" | ">" | ">=";
  /** ms for latency and web vitals, percent for a rate, requests/s for rps, a bare score for cls */
  value: number;
}

export interface LoadTestDefinition {
  environment: LoadTestEnvironment;
  target: {
    baseUrl: string;
    /**
     * L4, script mode: the other hosts the script calls. With the base URL's host
     * they are the only addresses the load generator may dial.
     */
    extraHosts: string[];
  };
  steps: LoadTestStep[];
  load: LoadProfile;
  thresholds: LoadTestThreshold[];
  variables: Array<{ key: string; value: string }>;
  auth: LoadTestAuth;
  data: LoadTestData | null;
  watch: LoadTestWatch;
  browser: LoadTestBrowserJourney;
}

export interface LoadTestLimits {
  maxVus: number;
  maxDurationSeconds: number;
  maxRps: number;
  cpus: number;
  memoryMb: number;
  /** L5 — browsers one run may keep open; absent on a run recorded before it */
  maxBrowserVus?: number;
  browserMemoryMb?: number;
}

/** L5 — one web vital over the run; `p75` is the figure it is judged at. */
export interface LoadTestVitalStats {
  p75: number | null;
  avg: number | null;
  med: number | null;
  p95: number | null;
  max: number | null;
}

export interface LoadTestBrowserSummary {
  /** ms, except `cls` (a score). Null = the browser never reported it. */
  vitals: Record<"lcp" | "fcp" | "ttfb" | "inp" | "cls", LoadTestVitalStats | null>;
  /** what the pages themselves requested */
  requests: number;
  failedRate: number | null;
  steps: Array<LatencyStats & { name: string }>;
}

export interface LatencyStats {
  avg: number | null;
  min: number | null;
  med: number | null;
  max: number | null;
  p90: number | null;
  p95: number | null;
  p99: number | null;
}

export interface LoadTestStepSummary extends LatencyStats {
  name: string;
  requests: number;
  failedRate: number | null;
}

export interface LoadTestSummary {
  durationMs: number;
  requests: number;
  rps: number;
  /** 0..1 */
  failedRate: number;
  latency: LatencyStats;
  vusMax: number;
  iterations: number;
  /** `items` is absent on a run recorded before checks were named */
  checks: { passes: number; fails: number; items?: Array<{ name: string; passes: number; fails: number }> };
  dataReceivedBytes: number;
  dataSentBytes: number;
  steps: LoadTestStepSummary[];
  /** L2: responses by status code from the live windows — a mix to read, not a count to reconcile */
  statusCodes?: Record<string, number>;
  /**
   * L4: present when the result was merged from several load generators. Counts,
   * rates, mean, min and max are exact; a percentile is either read from the
   * users' own histograms (high by at most 10%) or is the largest any one
   * generator reported — an upper bound.
   */
  merged?: { generators: number; percentiles: "histogram" | "upper_bound" };
  /** L5: present when the run drove a browser */
  browser?: LoadTestBrowserSummary;
}

/** L4 — one load generator of a distributed run. `runnerId: null` is the platform's Docker host. */
export interface LoadTestGeneratorChoice {
  runnerId: string | null;
  /** a share of the users and of the request-rate cap: 2 and 1 is two thirds and one third */
  weight: number;
}

/** L4 — what one generator was asked to carry, and how it ended. */
export interface LoadTestGeneratorRecord extends LoadTestGeneratorChoice {
  label: string;
  kind: string;
  /** 0..1 */
  share: number;
  status: "pending" | "running" | "completed" | "threshold_failed" | "failed" | "stopped";
  error: string | null;
  result: { requests: number; rps: number; failedRate: number; avgMs: number | null; p95Ms: number | null; vusMax: number } | null;
}

export interface LoadTestThresholdResult {
  label: string;
  ok: boolean;
}

export type LoadTestRunStatus =
  | "queued"
  | "validating"
  | "starting"
  | "running"
  | "stopping"
  | "completed"
  | "threshold_failed"
  | "failed"
  | "cancelled"
  | "timeout";

export interface LoadTestSeriesPoint {
  /** seconds since the run started */
  t: number;
  vus: number;
  rps: number;
  /** mean latency over the last interval */
  avgMs: number | null;
  /** p95 since the START of the run — the engine keeps no windowed percentile */
  p95Ms: number | null;
  /** 0..1 over the last interval */
  errorRate: number;
  /** L2 — percentiles over THIS interval (10%-wide buckets); null/absent when no user reported in it */
  wP50Ms?: number | null;
  wP95Ms?: number | null;
  wP99Ms?: number | null;
  /** responses in this interval by class: 2xx · 3xx · 4xx · 5xx · none */
  codes?: Record<string, number>;
}

export interface LoadTestLogLine {
  t: string;
  stream: "stdout" | "stderr" | "system";
  line: string;
}

export interface LoadTestRunBrief {
  id: string;
  testId: string;
  number: number;
  status: LoadTestRunStatus;
  trigger: string;
  testName: string;
  testVersion: number;
  mode: LoadTestMode;
  environment: LoadTestEnvironment;
  engine: string;
  runnerId: string | null;
  runnerLabel: string;
  summary: LoadTestSummary | null;
  thresholds: LoadTestThresholdResult[] | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface LoadTestRun extends LoadTestRunBrief {
  definition: LoadTestDefinition;
  /** the program that ran */
  script: string;
  engineImage: string | null;
  limits: LoadTestLimits | null;
  /** L4: one entry per generator of a distributed run; empty for a run with one */
  generators?: LoadTestGeneratorRecord[];
  series: LoadTestSeriesPoint[];
  logs: LoadTestLogLine[];
  /** L2 — this run is the one its test's later runs are compared against */
  isBaseline?: boolean;
  /** the test's baseline run; null when none is chosen or this run is it */
  baseline?: LoadTestRunBrief | null;
}

export interface LoadTest {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  mode: LoadTestMode;
  definition: LoadTestDefinition;
  script: string;
  /** null follows the workspace default, then the platform's Docker host */
  runnerId: string | null;
  /** L4: several generators with a weight each; empty = one, chosen by `runnerId` */
  generators: LoadTestGeneratorChoice[];
  version: number;
  baselineRunId: string | null;
  /** names only — a stored value is never returned */
  secretKeys: string[];
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type LoadTestListItem = LoadTest & { lastRun: LoadTestRunBrief | null };

export interface SaveLoadTestInput {
  name?: string;
  description?: string;
  mode?: LoadTestMode;
  definition?: LoadTestDefinition;
  script?: string;
  runnerId?: string | null;
  generators?: LoadTestGeneratorChoice[];
  /** write-only: a value stores it, null removes it */
  secrets?: Record<string, string | null>;
}

export interface LoadTestValidation {
  ok: boolean;
  problems: Array<{ path: string; message: string }>;
  script: string;
  /** null in script mode: only the engine can say, and it says so at run time */
  requirements: { maxVus: number; durationSeconds: number; browserVus?: number } | null;
  limits: LoadTestLimits;
  /** L5: a run of this test starts a browser */
  browser?: boolean;
}

export interface LoadTestLimitsInfo {
  engine: string;
  engineImage: string;
  /** L5: the image a test that drives a browser runs in */
  browserImage?: string;
  maxConcurrentRuns: number;
  /** L4: how many load generators one run may be spread across */
  maxGenerators?: number;
  /** L4: a script may only reach the hosts its test declares */
  scriptHostAllowlist?: boolean;
  default: LoadTestLimits;
  production: LoadTestLimits;
  platformRunnerLabel: string;
}

export interface LoadTestRunnerInfo {
  version: string;
  os: string;
  cpus: number;
  memoryBytes: number;
  name: string;
}

export interface LoadTestRunner {
  id: string;
  workspaceId: string;
  name: string;
  kind: "tcp" | "ssh" | "k8s";
  /** '' for a k8s runner */
  host: string;
  port: number;
  /** k8s only */
  clusterId: string | null;
  namespace: string | null;
  username: string | null;
  isDefault: boolean;
  /** tcp: a client certificate is stored. False means the daemon is reached in plaintext. */
  tls: boolean;
  hasSshKey: boolean;
  info: LoadTestRunnerInfo | null;
  lastStatus: "ok" | "error" | null;
  lastError: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaveLoadTestRunnerInput {
  name?: string;
  kind?: "tcp" | "ssh" | "k8s";
  host?: string;
  clusterId?: string;
  namespace?: string;
  port?: number;
  username?: string;
  isDefault?: boolean;
  secrets?: { ca?: string; cert?: string; key?: string; sshKey?: string; sshPassphrase?: string };
}

/** L3 — a host a workspace admin approved as a load test target. */
export interface LoadTestTarget {
  id: string;
  workspaceId: string;
  host: string;
  note: string;
  createdBy: string | null;
  createdAt: string;
}

/**
 * L3 — whether a base URL may be loaded. `basis: null` means a run would be
 * refused; `not_required` means this deployment does not enforce the rule.
 */
export interface LoadTestTargetStatus {
  host: string | null;
  basis: "verified_domain" | "approved" | "not_required" | null;
  required: boolean;
}

export type ListLoadTestRunsQuery = ListQuery & { testId?: string; status?: "active" | "completed" | "failed" };

export const loadTests = {
  limits: () => get<LoadTestLimitsInfo>("/performance/limits"),

  list: (query?: ListQuery & { q?: string }) => get<Page<LoadTestListItem>>("/performance/tests", { query }),
  get: (id: string) => get<LoadTest>(`/performance/tests/${id}`),
  create: (body: SaveLoadTestInput & { name: string; definition: LoadTestDefinition }) =>
    post<LoadTest>("/performance/tests", { body }),
  update: (id: string, body: SaveLoadTestInput) => patch<LoadTest>(`/performance/tests/${id}`, { body }),
  remove: (id: string) => del<void>(`/performance/tests/${id}`),
  validate: (id: string, body: Pick<SaveLoadTestInput, "mode" | "definition" | "script">) =>
    post<LoadTestValidation>(`/performance/tests/${id}/validate`, { body }),
  run: (
    id: string,
    body: { runnerId?: string | null; generators?: LoadTestGeneratorChoice[]; confirmProduction?: boolean } = {},
  ) =>
    post<LoadTestRun>(`/performance/tests/${id}/run`, { body }),
  /** L2 — the run later runs are compared against; null clears it */
  setBaseline: (id: string, runId: string | null) => put<LoadTest>(`/performance/tests/${id}/baseline`, { body: { runId } }),

  targets: {
    list: () => get<{ required: boolean; items: LoadTestTarget[] }>("/performance/targets"),
    check: (baseUrl: string) => get<LoadTestTargetStatus>("/performance/targets/check", { query: { baseUrl } }),
    approve: (body: { host: string; note?: string }) => post<LoadTestTarget>("/performance/targets", { body }),
    revoke: (id: string) => del<void>(`/performance/targets/${id}`),
  },

  runs: {
    list: (query?: ListLoadTestRunsQuery) => get<Page<LoadTestRunBrief>>("/performance/runs", { query }),
    get: (id: string) => get<LoadTestRun>(`/performance/runs/${id}`),
    cancel: (id: string) => post<LoadTestRun>(`/performance/runs/${id}/cancel`, { body: {} }),
    cancelAll: () => post<{ cancelled: number }>("/performance/runs/cancel-all", { body: {} }),
  },

  runners: {
    list: () => get<{ items: LoadTestRunner[]; platform: { label: string } }>("/performance/runners"),
    create: (body: SaveLoadTestRunnerInput) => post<LoadTestRunner>("/performance/runners", { body }),
    update: (id: string, body: SaveLoadTestRunnerInput) =>
      patch<LoadTestRunner>(`/performance/runners/${id}`, { body }),
    remove: (id: string) => del<void>(`/performance/runners/${id}`),
    test: (id: string) => post<LoadTestRunner>(`/performance/runners/${id}/test`, { body: {} }),
    testPlatform: () =>
      post<{ ok: boolean; info: LoadTestRunnerInfo | null; error: string | null }>(
        "/performance/runners/platform/test",
        { body: {} },
      ),
  },
};
