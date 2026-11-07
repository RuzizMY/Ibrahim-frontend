// docs/CI.md — CI health. Computed by the backend from pipeline runs + test
// reports on read; the only stored state is the cost rate and which jobs a
// person approved for automatic retry.
import { del, get, put } from "../client";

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
  settings: () => get<CiSettings>("/ci/settings"),
  updateSettings: (body: Partial<Pick<CiSettings, "costPerMinute" | "currency" | "autoRetryEnabled">>) =>
    put<CiSettings>("/ci/settings", { body }),
  policies: () => get<{ items: CiPolicy[]; neverRetried: string[] }>("/ci/policies"),
  setPolicy: (projectId: string, jobId: string, body: { autoRetry: boolean; maxRetries?: number; note?: string }) =>
    put<CiPolicy>(`/ci/policies/${projectId}/${encodeURIComponent(jobId)}`, { body }),
  removePolicy: (projectId: string, jobId: string) =>
    del<void>(`/ci/policies/${projectId}/${encodeURIComponent(jobId)}`),
  autoRetries: (q: CiWindowQuery) => get<{ items: CiAutoRetry[] }>("/ci/auto-retries", { query: q }),
};
