// docs/CI.md — CI health. Computed by the backend from pipeline runs + test
// reports on read; the only stored state is the cost rate and which jobs a
// person approved for automatic retry.
import { del, get, post, put } from "../client";

export interface CiWindowQuery {
  from?: string;
  to?: string;
  projectId?: string;
  branch?: string;
}

export interface CiProjectRef {
  projectId: string;
  projectName: string | null;
  repo: string | null;
  applicationId: string | null;
  applicationName: string | null;
}

export interface CiKpis {
  executions: number;
  runs: number;
  failures: number;
  successRate: number | null;
  medianDurationMs: number | null;
  p95DurationMs: number | null;
  totalDurationMs: number;
  medianQueueMs: number | null;
  p95QueueMs: number | null;
  flakyExecutions: number;
  flakyJobs: number;
  flakyWasteMs: number;
  /** null until a cost rate is configured — never "free" */
  estimatedCost: number | null;
}

export interface CiSeriesPoint {
  t: string;
  executions: number;
  failures: number;
  successRate: number | null;
  totalDurationMs: number;
  medianDurationMs: number | null;
  avgDurationMs: number | null;
  medianQueueMs: number | null;
  throughput: number;
}

export interface CiSummary {
  window: { from: string; to: string; bucketMs: number };
  previousWindow: { from: string; to: string };
  kpis: CiKpis;
  previous: CiKpis;
  series: CiSeriesPoint[];
  previousSeries: CiSeriesPoint[];
  currency: string;
  costConfigured: boolean;
  truncated: boolean;
}

export type CiJobHealth = "healthy" | "possible_flake" | "flaky" | "degraded" | "broken" | "insufficient";
export type CiTrendMark = "success" | "error" | "flaky" | "canceled";

export interface CiJobRow extends CiProjectRef {
  jobId: string;
  jobName: string;
  branches: string[];
  executions: number;
  failures: number;
  failureRate: number | null;
  flakyEvents: number;
  flakyRate: number | null;
  passedOnRetry: number;
  failedThenPassed: number;
  medianDurationMs: number | null;
  p95DurationMs: number | null;
  totalDurationMs: number;
  medianQueueMs: number | null;
  previousMedianDurationMs: number | null;
  durationChange: number | null;
  durationTrend: "slower" | "faster" | "steady" | null;
  health: CiJobHealth;
  reasons: string[];
  trend: CiTrendMark[];
  lastRunAt: string | null;
  lastRunId: string | null;
  lastStatus: CiExecStatus | null;
  estimatedCost: number | null;
  autoRetry: { enabled: boolean; maxRetries: number } | null;
  /** the open support case for this job, opened from CI health — one at a time */
  openCase: CiCaseRef | null;
}

export interface CiCaseRef {
  id: string;
  number: number;
  status: string;
}

export type CiExecStatus = "success" | "error" | "canceled";

export interface CiRunner {
  host: string;
  label: string;
  image?: string;
  worker?: string;
}

export interface CiExecution extends CiProjectRef {
  runId: string;
  runNumber: number;
  jobId: string;
  jobName: string;
  status: CiExecStatus;
  sha: string | null;
  shortSha: string | null;
  branch: string | null;
  trigger: string;
  createdAt: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  queueMs: number | null;
  runner: CiRunner | null;
  retriedSteps: number;
  tests: { total: number; passed: number; failed: number; skipped: number } | null;
  flaky: "passed_on_retry" | "failed_then_passed" | null;
}

export interface CiExecutionsQuery extends CiWindowQuery {
  jobId?: string;
  status?: CiExecStatus;
  flaky?: "true" | "false";
  runner?: string;
  limit?: number;
  offset?: number;
}

export interface CiTestRow extends CiProjectRef {
  key: string;
  suite: string | null;
  classname: string | null;
  name: string;
  jobs: string[];
  failures: number;
  runsFailed: number;
  flakyFailures: number;
  flaky: boolean;
  lastFailedAt: string;
  lastRunId: string;
  lastMessage: string | null;
}

export interface CiRunnerRow {
  host: string;
  labels: string[];
  workers: string[];
  jobs: number;
  failures: number;
  successRate: number | null;
  avgDurationMs: number | null;
  medianDurationMs: number | null;
  p95DurationMs: number | null;
  p99DurationMs: number | null;
  minDurationMs: number | null;
  maxDurationMs: number | null;
  medianQueueMs: number | null;
  p95QueueMs: number | null;
  p99QueueMs: number | null;
  minQueueMs: number | null;
  maxQueueMs: number | null;
  jobsPerHour: number;
  vsFleet: number | null;
  totalDurationMs: number;
  estimatedCost: number | null;
  health: "healthy" | "degraded" | "insufficient";
  reasons: string[];
}

export interface CiFleet {
  jobs: number;
  successRate: number | null;
  avgDurationMs: number | null;
  p95QueueMs: number | null;
}

export interface CiRunnersResponse {
  runners: CiRunnerRow[];
  unattributed: number;
  fleet: CiFleet;
  previousFleet: CiFleet;
  series: CiSeriesPoint[];
  previousSeries: CiSeriesPoint[];
  window: { from: string; to: string; bucketMs: number };
  currency: string;
  truncated: boolean;
}

export interface CiSummaryLine {
  tone: "ok" | "info" | "warn" | "error";
  text: string;
}

export interface CiRunSummary {
  runId: string;
  lines: CiSummaryLine[];
  autoRetriedAs: { runId: string } | null;
  autoRetryOf: { runId: string } | null;
}

/** docs/CI_GAPS.md B2 — one build as "safe to ship?" */
export type CiShipCheckState = "pass" | "warn" | "fail" | "running" | "unknown";
export type CiShipVerdictWord = "ship" | "caution" | "hold" | "pending";
export type CiShipLink =
  | { to: "build"; runId: string }
  | { to: "release"; releaseId: string }
  | { to: "load_test_run"; runId: string }
  | { to: "case"; caseId: string }
  | { to: "observe_service"; serviceId: string };

export interface CiShipCheck {
  id: "build" | "tests" | "scan" | "load_test" | "incidents" | "error_budget";
  label: string;
  state: CiShipCheckState;
  detail: string;
  link: CiShipLink | null;
}

export interface CiShipVerdict {
  runId: string;
  runNumber: number;
  verdict: CiShipVerdictWord;
  headline: string;
  checks: CiShipCheck[];
  /** labels of the checks that could not be answered — never read as a pass */
  unchecked: string[];
  applicationId: string | null;
  environment: { id: string; name: string } | null;
  generatedAt: string;
}

/** docs/CI_GAPS.md B4 — build minutes beside what production costs to run, and what this change adds */
export interface CiCostLine {
  tone: "ok" | "info" | "warn";
  text: string;
}

export interface CiBuildCost {
  runId: string;
  currency: string;
  build: {
    minutes: number;
    /** null until a cost per runner minute is set */
    cost: number | null;
    baseline: { medianMinutes: number; runs: number; branch: string } | null;
    deltaPct: number | null;
  };
  runtime: {
    environment: string;
    instances: string;
    perInstance: { cpu: number | null; memoryMb: number | null } | null;
    /** null = requests were never set on the platform — not zero */
    total: { cpu: number; memoryGib: number } | null;
    monthly: number | null;
    priced: "rate" | "none";
    note: string | null;
  } | null;
  /** resource manifests this change touched, read at base and head */
  change: {
    files: Array<{ path: string; before: { cpu: number; memoryGib: number } | null; after: { cpu: number; memoryGib: number } | null; note: string | null }>;
    delta: { cpu: number; memoryGib: number };
    monthly: number | null;
    note: string | null;
  } | null;
  lines: CiCostLine[];
}

/** docs/CI_GAPS.md B5 — a change the builds themselves say the pipeline should make */
export type CiSuggestionKind = "retry_flaky_step" | "ignore_docs_pushes" | "step_timeout" | "split_tests" | "next_standalone";

export interface CiSuggestion {
  id: string;
  kind: CiSuggestionKind;
  title: string;
  why: string;
  savesMinutes: number | null;
  /** null = advice to act on by hand */
  patch: Record<string, unknown> | null;
  diff: Array<{ op: " " | "+" | "-"; text: string }> | null;
}

export interface CiSuggestionReport {
  projectId: string;
  /** the definition version an apply must name */
  hash: string | null;
  applicable: boolean;
  reason: string | null;
  windowDays: number;
  runsRead: number;
  items: CiSuggestion[];
}

export interface CiSettings {
  costPerMinute: number;
  currency: string;
  autoRetryEnabled: boolean;
  updatedAt: string | null;
}

export interface CiPolicy extends CiProjectRef {
  id: string;
  jobId: string;
  autoRetry: boolean;
  maxRetries: number;
  note: string;
  approvedBy: string | null;
  approvedAt: string | null;
}

export interface CiAutoRetry extends CiProjectRef {
  id: string;
  fromRunId: string;
  toRunId: string;
  commitSha: string;
  jobIds: string[];
  reason: string;
  createdAt: string;
}

/** The one comment kept on a pull request; a failed post carries the provider's reason. */
export interface CiPrComment {
  id: string;
  projectId: string;
  prNumber: number;
  prUrl: string | null;
  commentId: string | null;
  commentUrl: string | null;
  lastRunId: string;
  lastRunNumber: number;
  lastSha: string | null;
  status: "posted" | "failed";
  /** permission = the token can read the repo but not write to it */
  errorKind: "permission" | "provider" | null;
  error: string | null;
  updatedAt: string;
}

export interface CiProjectSettings {
  projectId: string;
  /** on unless somebody turned it off for this pipeline */
  prComments: boolean;
  provider: string | null;
  permissionHint: string | null;
  recentComments: CiPrComment[];
}

export interface CiTokenCheck {
  /** unknown = the provider does not list a token's permissions; the first post is the real check */
  verdict: "ok" | "missing" | "unknown" | "error";
  login: string | null;
  scopes: string[];
  hint: string | null;
  error?: string;
}

export interface CiOpenCaseInput {
  note?: string;
  windowDays?: number;
  tracker?: { connectorId: string; target?: Record<string, unknown> };
}

export interface CiOpenCaseResult {
  case: CiCaseRef;
  created: boolean;
  tracker: { link: { key?: string | null; url?: string | null }; reused: boolean } | null;
  /** the case was opened; only the tracker record was refused */
  trackerError: string | null;
}

export const ci = {
  summary: (q: CiWindowQuery) => get<CiSummary>("/ci/summary", { query: q }),
  jobs: (q: CiWindowQuery) => get<{ items: CiJobRow[]; currency: string; truncated: boolean }>("/ci/jobs", { query: q }),
  executions: (q: CiExecutionsQuery) =>
    get<{ items: CiExecution[]; total: number; truncated: boolean }>("/ci/executions", { query: q }),
  tests: (q: CiWindowQuery) =>
    get<{ items: CiTestRow[]; reports: number; failingTests: number; flakyTests: number; truncated: boolean }>(
      "/ci/tests",
      { query: q },
    ),
  runners: (q: CiWindowQuery) => get<CiRunnersResponse>("/ci/runners", { query: q }),
  runSummary: (runId: string) => get<CiRunSummary>(`/ci/runs/${runId}/summary`),
  runVerdict: (runId: string) => get<CiShipVerdict>(`/ci/runs/${runId}/verdict`),
  runCost: (runId: string) => get<CiBuildCost>(`/ci/runs/${runId}/cost`),
  suggestions: (projectId: string) => get<CiSuggestionReport>(`/ci/projects/${projectId}/suggestions`),
  applySuggestion: (projectId: string, body: { suggestionId: string; hash: string }) =>
    post<{ applied: true; hash: string; suggestion: CiSuggestion }>(`/ci/projects/${projectId}/suggestions/apply`, { body }),
  settings: () => get<CiSettings>("/ci/settings"),
  updateSettings: (body: Partial<Pick<CiSettings, "costPerMinute" | "currency" | "autoRetryEnabled">>) =>
    put<CiSettings>("/ci/settings", { body }),
  policies: () => get<{ items: CiPolicy[]; neverRetried: string[] }>("/ci/policies"),
  setPolicy: (projectId: string, jobId: string, body: { autoRetry: boolean; maxRetries?: number; note?: string }) =>
    put<CiPolicy>(`/ci/policies/${projectId}/${encodeURIComponent(jobId)}`, { body }),
  removePolicy: (projectId: string, jobId: string) =>
    del<void>(`/ci/policies/${projectId}/${encodeURIComponent(jobId)}`),
  autoRetries: (q: CiWindowQuery) => get<{ items: CiAutoRetry[] }>("/ci/auto-retries", { query: q }),
  openJobCase: (projectId: string, jobId: string, body: CiOpenCaseInput) =>
    post<CiOpenCaseResult>(`/ci/jobs/${projectId}/${encodeURIComponent(jobId)}/case`, { body }),
  projectSettings: (projectId: string) => get<CiProjectSettings>(`/ci/projects/${projectId}/settings`),
  updateProjectSettings: (projectId: string, body: { prComments: boolean }) =>
    put<{ projectId: string; prComments: boolean }>(`/ci/projects/${projectId}/settings`, { body }),
  prComments: () =>
    get<{ items: (CiPrComment & CiProjectRef & { provider: string | null; permissionHint: string | null })[]; disabledProjects: string[] }>(
      "/ci/pr-comments",
    ),
  checkToken: (projectId: string) => post<CiTokenCheck>(`/ci/projects/${projectId}/pr-comments/check`),
  postPrComment: (runId: string) =>
    post<{ outcome: "posted" | "failed" | "skipped"; reason?: string }>(`/ci/runs/${runId}/pr-comment`),
};
