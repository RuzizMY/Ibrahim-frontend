// Workflow automation: CRUD, enable/disable/run, runs, cancel, metrics.
import { get, post, patch, put, del } from "../client";
import { COMMAND_ACTIONS, type CommandAction } from "./infra";
import type { HttpMethod, ListQuery, Page } from "../types";

export type WorkflowTrigger =
  | { type: "schedule"; cron: string; timezone?: string }
  | { type: "interval"; everySeconds: number }
  | { type: "webhook" }
  | { type: "alert"; alertRuleId: string; on: "fired" | "resolved" }
  /**
   * WORKFLOW_DAG W6 — cross-workflow dependency. Fires when the upstream run
   * settles, carrying its logical interval, so "report once the ETL for that day
   * succeeded" needs no polling and stays exact during a backfill.
   */
  | { type: "workflow"; workflowId: string; on: "success" | "failure" | "any" }
  /**
   * PLAN_10 Phase 5 — a support domain event. The optional filters narrow the
   * subscription; the event payload becomes the run ctx ({{ctx.caseId}} etc.).
   */
  | { type: "support"; event: SupportTriggerEvent; priority?: string; channel?: string };

export const SUPPORT_TRIGGER_EVENTS = [
  "case.created",
  "case.updated",
  "message.received",
  "sla.breached",
  "diagnostic.received",
] as const;
export type SupportTriggerEvent = (typeof SUPPORT_TRIGGER_EVENTS)[number];

export type WorkflowQuery =
  | { kind: "es"; index: string; dsl?: Record<string, unknown> }
  | { kind: "sql"; text: string }
  | { kind: "mongo"; collection: string; filter?: Record<string, unknown> }
  | { kind: "http"; method?: HttpMethod; path?: string };

export type WorkflowSource =
  | { type: "datasource"; sourceId: string; query: WorkflowQuery }
  | { type: "saved_search"; savedSearchId: string }
  | { type: "none" };

export interface WorkflowTransform {
  language: "python" | "nodejs";
  code: string;
  timeoutMs?: number;
  memoryMb?: number;
}

export type WorkflowAction =
  | { type: "slack"; sourceId: string; channel: string; template: string }
  | { type: "email"; sourceId: string; to: string[]; subject: string; template: string }
  | { type: "telegram"; sourceId: string; template: string }
  | {
      type: "webhook";
      url: string;
      method?: HttpMethod;
      headers?: Record<string, string>;
      bodyTemplate?: string;
    }
  | { type: "index"; sourceId: string; index: string }
  | { type: "k8s"; targetId: string; operation: string; payload?: Record<string, unknown> }
  /**
   * PLAN_2 P4 — queue an agent command on a node. Delivery is "queued and
   * signed", not "ran": the agent's result lands on the command row. `logs`
   * streams and never posts a result, so a workflow cannot observe it and the
   * backend excludes it from this action's enum.
   */
  | {
      type: "node-command";
      nodeId: string;
      action: Exclude<CommandAction, "logs">;
      params?: Record<string, unknown>;
      timeoutMs?: number;
    }
  /**
   * PLAN_10 Phase 5 — act on a support case. `caseId` is a template (default
   * `{{ctx.caseId}}`, a rendered SUP-n key works too); `template` is the note /
   * reply body or task title. Which fields matter depends on `op`.
   */
  | {
      type: "support";
      op: SupportActionOp;
      caseId: string;
      assigneeId?: string;
      status?: string;
      priority?: string;
      /** required in the stored shape — the API defaults it to "" */
      template: string;
    }
  /**
   * PLAN_10 — ask the case AI. Analysis only: the result is stamped on the
   * case's `metadata.ai`, never applied to its fields. `modelId` absent → the
   * workspace support model → the assistant default.
   */
  | {
      type: "support_ai";
      op: SupportAiActionOp;
      caseId: string;
      modelId?: string;
    }
  /**
   * TRACKER_SYNC.md §6.4 — act on the tracker records of a support case.
   * `sourceId` is the tracker connector: required for create / link /
   * publish_postmortem; "" for comment / set_status means every record linked
   * to the case. `status` is the REMOTE status, by name or id.
   */
  | {
      type: "tracker";
      op: TrackerActionOp;
      caseId: string;
      sourceId: string;
      status?: string;
      template: string;
    }
  /**
   * PLAN_12 D6 §20 — the scheduled report, as a DIGEST.
   *
   * PLAN_12_IMPLT §2.1 removed server-side export, so there is no attachment to
   * send. What goes out instead is the numbers themselves: the dashboard's
   * summary panels are run on the cron and rendered inline, with a link back.
   *
   * It runs as the workflow's AUTHOR, with the dataset policies they hold
   * today — so a digest can never mail somebody rows its author could not open.
   */
  | {
      type: "report";
      dashboardId: string;
      /** empty ⇒ every KPI / gauge panel on the dashboard */
      panelIds?: string[];
      channels: { sourceId: string; to?: string[] }[];
      /** required in the stored shape — the API defaults it, as with `support` */
      subject: string;
      /** prepended to the values, templated like every other action */
      template: string;
      dashboardUrl?: string;
    }
  /**
   * K6_TESTING L3 — run a saved performance test, as the workflow's author.
   * `wait` (default true) holds the task until the run ends and fails it on a
   * crossed threshold; with a cron trigger this is a scheduled test.
   */
  | {
      type: "loadtest";
      testId: string;
      wait?: boolean;
      /** wait only: also fail when slower than the test's baseline */
      failOnRegression?: boolean;
      /** must be true for a production test */
      confirmProduction?: boolean;
    };

export const SUPPORT_AI_ACTION_OPS = [
  "triage",
  "summarize",
  "correlate",
  "investigate",
  "propose_knowledge",
] as const;
export type SupportAiActionOp = (typeof SUPPORT_AI_ACTION_OPS)[number];

export const SUPPORT_ACTION_OPS = [
  "assign",
  "set_status",
  "set_priority",
  "add_note",
  "create_task",
  "reply",
  /** deprecated — use the `support_ai` action; kept so older graphs still load */
  "ai_triage",
  "ai_summarize",
] as const;
export type SupportActionOp = (typeof SUPPORT_ACTION_OPS)[number];

export const TRACKER_ACTION_OPS = ["create", "comment", "set_status", "link", "publish_postmortem"] as const;
export type TrackerActionOp = (typeof TRACKER_ACTION_OPS)[number];

/** Actions a workflow may queue — `logs` is stream-only, so it is not one. */
export const WORKFLOW_NODE_COMMAND_ACTIONS = COMMAND_ACTIONS.filter(
  (a): a is Exclude<CommandAction, "logs"> => a !== "logs",
);

// ── WORKFLOW_DAG W1 — the task graph ────────────────────────────────────────
//
// `tasks` is the program. A workflow saved before W1 has `tasks: null` and the
// backend compiles its source/transform/action into `compiledTasks`, so the
// builder can always render a graph even for rows that never stored one.

// ── WORKFLOW_DAG W3 — DataRef ───────────────────────────────────────────────
//
// A task output over the inline cap (256 KB) is written to object storage; the
// task run keeps a ref and the value downstream tasks see is `{ __dataref }`.

export interface DataFieldSchema {
  name: string;
  type: string;
}

export interface DataRef {
  uri: string;
  format: "ndjson" | "csv" | "parquet" | "arrow";
  rows?: number;
  bytes?: number;
  partitions?: number;
  schema?: DataFieldSchema[];
  /** registry id — what the preview/download routes are addressed by */
  datasetId?: string;
  truncated?: boolean;
}

export interface WorkflowDataset {
  id: string;
  workflowId: string | null;
  runId: string | null;
  taskId: string | null;
  attempt: number | null;
  uri: string;
  format: string;
  rows: number | null;
  bytes: number | null;
  partitions: number | null;
  schema: DataFieldSchema[] | null;
  /** the retention sweep deletes the object and the row past this */
  expiresAt: string | null;
  createdAt: string;
}

export interface DatasetPreview {
  dataset: WorkflowDataset;
  rows: unknown[];
  schema: DataFieldSchema[];
  offset: number;
  hasMore: boolean;
}

/** Where a sql_transform puts its result: back in the database, or in storage. */
export type SqlMaterialize =
  | { type: "table"; schema?: string; table: string; mode: "replace" | "append" }
  | { type: "dataset"; batchRows?: number; maxRows?: number };

export type DatasetVersionFormat = "ndjson" | "csv" | "parquet" | "arrow";
export type LakehouseTableFormat = "iceberg";
export type SparkOutputFormat = DatasetVersionFormat | LakehouseTableFormat;
export type SparkInputFormat = DatasetVersionFormat | LakehouseTableFormat | "json";
export type SparkProviderKind = "livy" | "spark-submit" | "kubernetes" | "emr" | "dataproc";
export type SparkStagingFormat = "parquet" | "ndjson" | "csv";

export type SparkInput =
  | { type: "dataset"; datasetId: string; versionId?: string }
  | { type: "object_uri"; uri: string; format?: SparkInputFormat }
  | { type: "upstream_ref"; taskId: string }
  | { type: "sql_query"; sourceId: string; query: string; stagingFormat?: SparkStagingFormat }
  | { type: "api_export"; sourceId: string; path: string; method?: HttpMethod; stagingFormat?: SparkStagingFormat };

export type SparkOutput =
  | { type: "dataset_version"; datasetId?: string; label?: string; format: SparkOutputFormat; uri?: string }
  | { type: "object_uri"; uri: string; format: SparkOutputFormat }
  | { type: "sql_table"; sourceId: string; schema?: string; table: string; mode: "replace" | "append" }
  | { type: "model_feature_set"; name: string; datasetId?: string; format?: SparkOutputFormat }
  | { type: "batch_prediction"; modelId: string; uri?: string; format?: SparkOutputFormat };

export type DatasetValidationRule =
  | { type: "not_null"; field: string }
  | { type: "unique"; field: string }
  | { type: "range"; field: string; min?: number; max?: number }
  | { type: "regex"; field: string; pattern: string }
  | { type: "freshness"; field: string; maxAgeSeconds: number }
  | { type: "row_count"; min?: number; max?: number };

/**
 * Where a script task's program comes from. `inline` is code typed here and
 * shipped to wherever the task runs; `file` runs a script that is already on
 * the target, which needs a node / docker / k8sJob executor to have a
 * filesystem to find it on.
 */
export type ScriptSource =
  | { type: "inline" }
  | { type: "file"; path: string; args?: string[] };

/** Shell prologue run before the interpreter — activate a venv, or anything. */
export type ScriptPrepare =
  | { type: "none" }
  | { type: "venv"; path: string }
  | { type: "command"; run: string };

export type TaskRun =
  | {
      /** PLAN_8 P1/P2 — read an immutable dataset version as rows or a storage ref. */
      kind: "dataset_read";
      datasetId: string;
      /** absent = current published/seed version */
      versionId?: string;
      output?: "rows" | "ref";
      limit?: number;
    }
  | {
      /** PLAN_8 P2 — quality gate over upstream rows before writing the next version. */
      kind: "validation";
      inputTaskId?: string;
      rules: DatasetValidationRule[];
      onFail?: "fail" | "continue";
    }
  | {
      /** PLAN_8 P1/P2 — persist an upstream task output as a new immutable dataset version. */
      kind: "dataset_write";
      label: string;
      inputTaskId?: string;
      parentDatasetId?: string;
      parentVersionId?: string;
      format?: DatasetVersionFormat;
      storageUri?: string;
    }
  | {
      kind: "script";
      language: "python" | "nodejs";
      code: string;
      memoryMb?: number;
      source?: ScriptSource;
      prepare?: ScriptPrepare;
    }
  | { kind: "query"; sourceId: string; query: WorkflowQuery }
  | { kind: "saved-search"; savedSearchId: string }
  | { kind: "sql_transform"; sourceId: string; sql: string; materialize: SqlMaterialize }
  /** One INSERT / UPDATE / DELETE — every `{{reference}}` is bound, never pasted into the text. */
  | { kind: "sql_exec"; sourceId: string; sql: string }
  | {
      /**
       * PLAN_8 — distributed processing. Ibrahim submits and observes the job;
       * Spark does the heavy read/transform/write against object storage.
       */
      kind: "spark";
      provider?: SparkProviderKind;
      application: "python" | "jar" | "sql";
      mainFile?: string;
      mainClass?: string;
      code?: string;
      args?: string[];
      input: SparkInput;
      output: SparkOutput;
      conf?: Record<string, string>;
      env?: Record<string, string>;
    }
  | {
      /** WORKFLOW_DAG W5 — run an image; `command` is argv, never a shell string */
      kind: "container";
      image: string;
      command?: string[];
      args?: string[];
      env?: Record<string, string>;
      workdir?: string;
      input?: "none" | "rows-json" | "rows-ndjson";
    }
  | {
      /** WORKFLOW_DAG W6 — poke until the condition holds, then let the branch run */
      kind: "sensor";
      check: SensorCheck;
      pokeSeconds: number;
      timeoutSeconds: number;
      /** `skip` is Airflow's soft_fail: the branch does not apply rather than failing */
      onTimeout?: "error" | "skip";
    }
  | {
      /** WORKFLOW_DAG W6 — a DAG calling a DAG; the child is a real run with its own page */
      kind: "subworkflow";
      workflowId: string;
      input?: "none" | "passthrough";
      inheritInterval?: boolean;
      timeoutSeconds?: number;
      cancelOnTimeout?: boolean;
    }
  | { kind: "action"; action: WorkflowAction }
  | {
      /**
       * A registry model asked one question. The answer IS the task output, so
       * downstream tasks read it as `tasks.<id>` in a `when` guard and as
       * `{{tasks.<id>.field}}` in any action template — which is what makes
       * "classify → branch → notify" ordinary graph wiring rather than a
       * support-specific feature.
       */
      kind: "model";
      /** registry model id; null = the workspace assistant default */
      modelId: string | null;
      system?: string;
      prompt: string;
      /** named values appended to the prompt as a JSON block — templated */
      input?: Record<string, string>;
      responseFormat?: "text" | "json";
      temperature?: number;
      maxTokens?: number;
      /** wrap the answer under this key; usually blank — the task id is the key */
      outputKey?: string;
    };

/** W6 — what a sensor waits for. Every variant collapses to "is it there yet". */
export type SensorCheck =
  | {
      type: "http";
      url: string;
      method?: "GET" | "HEAD" | "POST";
      headers?: Record<string, string>;
      expectStatus?: number;
      jsonPath?: string;
      equals?: string | number | boolean;
    }
  | { type: "query"; sourceId: string; query: WorkflowQuery; minRows?: number }
  | { type: "dataset"; uri: string }
  | {
      type: "workflow";
      workflowId: string;
      status?: "success" | "settled";
      /** `interval` matches this run's own window — the only correct mode in a backfill */
      match?: "interval" | "latest";
      withinMinutes?: number;
    };

export type SensorCheckType = SensorCheck["type"];

// ── WORKFLOW_DAG W4/W5 — fan-out, pools, executors ──────────────────────────

/** Where a task runs. Absent = inline, which is what every task did before W5. */
export type ExecutorRef =
  | { kind: "inline" }
  | { kind: "node"; nodeId?: string; roleTag?: string; cwd?: string }
  | {
      kind: "k8sJob";
      clusterId: string;
      namespace?: string;
      image?: string;
      serviceAccount?: string;
      nodeSelector?: Record<string, string>;
      keepJob?: boolean;
    }
  | { kind: "docker"; image?: string };

export type ExecutorKind = ExecutorRef["kind"];

export interface TaskResources {
  cpu?: number;
  memoryMb?: number;
  gpu?: number;
}

/** W4 — fan one task out over an upstream's items. */
export interface MapOver {
  /** upstream task id holding the items; defaults to the single upstream */
  from?: string;
  /** dotted path inside that output */
  path?: string;
  /** instances of this task running at once */
  maxConcurrent?: number;
  maxItems?: number;
}

export interface WorkflowPool {
  id: string;
  name: string;
  slots: number;
  description: string;
  createdAt: string;
  /** live occupancy — only on the list response */
  used?: number;
}

export interface ExecutorCapability {
  kind: ExecutorKind;
  available: boolean;
  reason?: string;
  targets?: Array<{ id: string; name: string; detail?: string }>;
}

/** W4 — per-index rollup of a mapped task. */
export interface InstanceSummary {
  total: number;
  success: number;
  failed: number;
  running: number;
  skipped: number;
  canceled: number;
}

/** W5 — dual control: does this graph actuate a host, and is that approved? */
export interface ExecutorApprovalState {
  required: boolean;
  approved: boolean;
  approval: { approvedBy: string; approvedAt: string; tasksHash: string } | null;
  /** an approval exists but the graph changed under it */
  stale: boolean;
  taskIds: string[];
}

export type TaskKind = TaskRun["kind"];

export interface TaskSpec {
  id: string;
  name: string;
  /** upstream task ids — the DAG edges */
  needs: string[];
  run: TaskRun;
  retries?: number;
  retryBackoffSeconds?: number;
  timeoutMs?: number;
  /** guard over upstream outputs; false ⇒ the task is skipped, not failed */
  when?: string;
  onFailure?: "fail" | "continue" | "fail-fast";
  /** W4 — fan out over an upstream's items */
  mapOver?: MapOver;
  /** W4 — how much of a mapped batch may fail before the task has failed */
  tolerate?: { maxFailedPercent: number };
  /** W4 — named concurrency pool; the task waits `scheduled` until a slot frees */
  pool?: string;
  /** W5 — where it runs */
  executor?: ExecutorRef;
  /** W5 — what it asks for */
  resources?: TaskResources;
  /**
   * W6 SLA — how long this task is expected to take. Not a timeout: a timeout
   * kills the work, this only records that it was late.
   */
  expectedDurationMs?: number;
}

export type TaskRunStatus =
  | "pending"
  | "scheduled"
  | "running"
  | "success"
  | "error"
  | "skipped"
  | "upstream_failed"
  | "canceled";

export interface WorkflowTaskRun {
  id: string;
  runId: string;
  workflowId: string;
  taskId: string;
  mapIndex: number | null;
  attempt: number;
  status: TaskRunStatus;
  executor: { kind: string } | null;
  output?: unknown;
  /** W3 — set when this attempt's output lives in object storage */
  outputRef?: DataRef | null;
  /** W3 lineage — the datasets this attempt consumed, by upstream task id */
  inputRefs?: Record<string, DataRef> | null;
  error: string | null;
  reusedFromRunId: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  createdAt: string;
}

export interface DagIssue {
  taskId?: string;
  message: string;
}

export interface ValidateResult {
  valid: boolean;
  issues: DagIssue[];
  /** topological levels — each inner array runs in parallel */
  levels: string[][];
  compiled: boolean;
  taskCount?: number;
}

export interface Workflow {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  slug: string;
  status: "active" | "paused";
  trigger: WorkflowTrigger;
  source: WorkflowSource;
  transform: WorkflowTransform | null;
  action: WorkflowAction | null;
  /** authored graph; null on pre-W1 rows */
  tasks: TaskSpec[] | null;
  /** what the engine will actually run — `tasks`, or the compiled legacy trio */
  compiledTasks: TaskSpec[] | null;
  maxParallelTasks: number;
  /** W4 — runs of this workflow in flight at once */
  maxActiveRuns: number;
  /** W5 — dual control state for tasks that run on a Fleet Agents host */
  executorApproval: ExecutorApprovalState;
  graph: Record<string, unknown> | null;
  concurrency: { policy: "allow" | "skip" | "queue"; max: 1 };
  retries: number;
  backoffSeconds: number;
  dryRunDefault: boolean;
  webhookUrl?: string;
  // ── W6: time semantics ────────────────────────────────────────────────────
  /** run the intervals a paused or late schedule missed, instead of forgetting them */
  catchup: boolean;
  /** a run past this is flagged `slaBreached`; the `workflow` alert condition counts flags */
  expectedDurationMs: number | null;
  /** the window the next run would cover; null when the trigger has no schedule */
  nextInterval: LogicalInterval | null;
  // ── W7: lifecycle ─────────────────────────────────────────────────────────
  /** definition version; a run pins the number it executed */
  version: number;
  /** when set, the repo is the source of truth and the canvas is a viewer */
  gitSource: WorkflowGitSource | null;
  createdAt: string;
  updatedAt: string;
}

/** W6 — the window of data a run is responsible for. */
export interface LogicalInterval {
  start: string;
  end: string;
}

export interface WorkflowGitSource {
  connectionId: string;
  repo: string;
  ref: string;
  path: string;
  syncedSha: string | null;
  syncedAt: string | null;
}

export interface CreateWorkflowInput {
  name: string;
  description?: string;
  trigger: WorkflowTrigger;
  source?: WorkflowSource;
  transform?: WorkflowTransform | null;
  /** required only for the legacy 3-step shape; a DAG carries its actions in `tasks` */
  action?: WorkflowAction | null;
  tasks?: TaskSpec[] | null;
  maxParallelTasks?: number;
  maxActiveRuns?: number;
  graph?: Record<string, unknown> | null;
  concurrency?: { policy?: "allow" | "skip" | "queue"; max?: 1 };
  retries?: number;
  backoffSeconds?: number;
  dryRunDefault?: boolean;
  /** W6 */
  catchup?: boolean;
  expectedDurationMs?: number | null;
  /** W7 */
  gitSource?: WorkflowGitSource | null;
}

export type UpdateWorkflowInput = Partial<CreateWorkflowInput>;

export type RunStatus = "queued" | "running" | "success" | "error" | "skipped" | "canceled";

export type WorkflowRunInput = Record<string, string | number | boolean | null>;

/** Rollup of one task in a run — `name` is the TaskSpec id. */
export interface RunStep {
  name: string;
  status: TaskRunStatus;
  startedAt?: string;
  finishedAt?: string;
  inputSummary?: { rowCount: number };
  error?: { message: string; stack?: string };
  preview?: Record<string, unknown>;
  attempts?: number;
  reusedFromRunId?: string;
  /** W4 — mapped rollup: how much of the batch made it */
  instances?: { total: number; success: number; failed: number; skipped: number };
  /** W5 — where it ran, when that was not inline */
  executor?: string;
}

export interface WorkflowRun {
  id: string;
  workflowId: string;
  status: RunStatus;
  trigger: string;
  steps: RunStep[];
  output?: unknown;
  outputRef?: string;
  error?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  durationMs?: number | null;
  createdAt: string;
  actionPreview?: unknown;
  // ── W6 ────────────────────────────────────────────────────────────────────
  /** the window of data this run covered; null on webhook/alert/manual runs */
  interval?: LogicalInterval | null;
  /** subworkflow lineage — the run and task that called this one */
  parentRunId?: string | null;
  parentTaskId?: string | null;
  backfillId?: string | null;
  /** the run finished later than its workflow's expectedDurationMs */
  slaBreached?: boolean;
  /** W7 — the definition version this run executed */
  workflowVersion?: number | null;
  /** present on the workspace-wide feed and on the by-id detail */
  workflowName?: string | null;
  workflowSlug?: string | null;
  [key: string]: unknown;
}

/** Run detail fetched by run id alone — carries the graph and every task attempt. */
export interface WorkflowRunDetail extends WorkflowRun {
  tasks: TaskSpec[] | null;
  taskRuns: WorkflowTaskRun[];
}

export interface WorkflowMetrics {
  runs24h: number;
  successRate: number;
  errorCount: number;
  avgDurationMs: number;
}

/** Workspace rollup behind the Workflows page header. */
export interface WorkspaceWorkflowMetrics extends WorkflowMetrics {
  workflows: number;
  activeWorkflows: number;
  runningCount: number;
}

export interface RunStripEntry {
  id: string;
  status: RunStatus;
  createdAt: string;
  durationMs: number | null;
}

export type LogStream = "stdout" | "stderr" | "system";

export interface RunLogLine {
  ts: string;
  stream: LogStream;
  line: string;
  taskId?: string;
}

export interface TaskLogs {
  items: RunLogLine[];
  /** `archive` is the complete log of a finished run; `stream` is what Redis still holds */
  source: "archive" | "stream" | "none";
  truncated: boolean;
}

export interface TaskHistoryEntry {
  id: string;
  runId: string;
  attempt: number;
  status: TaskRunStatus;
  durationMs: number | null;
  startedAt: string | null;
  createdAt: string;
}

// ── WORKFLOW_DAG W6 — backfill + interval coverage ──────────────────────────

export interface BackfillProgress {
  total: number;
  dispatched: number;
  /** created but not yet released by the backfill's own throttle */
  pending: number;
  running: number;
  success: number;
  error: number;
  skipped: number;
  canceled: number;
}

export interface WorkflowBackfill {
  id: string;
  workflowId: string;
  status: "running" | "done" | "canceled";
  from: string;
  to: string;
  maxParallel: number;
  totalRuns: number;
  dispatchedRuns: number;
  newestFirst: boolean;
  createdBy: string | null;
  createdAt: string;
  finishedAt: string | null;
  progress?: BackfillProgress;
  /** intervals skipped because a successful run already covers them */
  alreadyCovered?: number;
  truncated?: boolean;
}

export interface BackfillInput {
  from: string;
  to: string;
  maxParallel?: number;
  newestFirst?: boolean;
  skipExisting?: boolean;
  dryRun?: boolean;
}

/** The answer to "how many runs is this" — asked before committing to them. */
export interface BackfillPlan {
  dryRun: true;
  totalRuns: number;
  alreadyCovered: number;
  truncated: boolean;
  intervals: LogicalInterval[];
}

/** One window in the coverage grid: did this interval run, and how did it go? */
export interface IntervalCell extends LogicalInterval {
  status: RunStatus | "missing";
  runId: string | null;
  durationMs: number | null;
}

// ── WORKFLOW_DAG W7 — code tier + lifecycle ─────────────────────────────────

export interface WorkflowSourceDoc {
  source: string;
  version: number;
  format: "yaml";
  /** a git-backed definition is read from the repo — editing here is not the way in */
  readOnly: boolean;
  gitSource: WorkflowGitSource | null;
}

export interface WorkflowDefinition {
  name: string;
  description: string;
  trigger: WorkflowTrigger;
  tasks: TaskSpec[];
  maxParallelTasks: number;
  maxActiveRuns: number;
  retries: number;
  backoffSeconds: number;
  concurrency: { policy: "allow" | "skip" | "queue"; max: 1 };
  catchup: boolean;
  expectedDurationMs: number | null;
  dryRunDefault: boolean;
}

export interface WorkflowVersionSummary {
  version: number;
  note: string;
  createdBy: string | null;
  createdAt: string;
  taskCount: number;
}

export interface WorkflowVersion {
  id: string;
  workflowId: string;
  version: number;
  definition: WorkflowDefinition;
  source: string;
  note: string;
  createdBy: string | null;
  createdAt: string;
  diff?: { from: number; to: number; patch: string };
}

export interface TemplatePlaceholder {
  taskId: string;
  path: string;
  label: string;
  kind: string;
}

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  useCase: string;
  trigger: WorkflowTrigger;
  tasks: TaskSpec[];
  maxParallelTasks: number;
  catchup: boolean;
  placeholders: TemplatePlaceholder[];
}

export type ImportFormat = "yaml" | "airflow" | "prefect";

export interface WorkflowImportResult {
  definition: WorkflowDefinition;
  /** every operator that did not map cleanly says so here — never silently dropped */
  warnings: string[];
  stats: { tasks: number; stubs: number; edges: number };
  workflow?: Workflow;
}

// ── W9 Level 1 — AI-authored workflows + AI repair ─────────────────────────

/** A draft the model wrote and the engine's own validators accepted. Never saved by itself. */
export interface WorkflowGenerateResult {
  /** canonical YAML — what the Code tab shows after save */
  yaml: string;
  definition: WorkflowDefinition;
  warnings: string[];
  /** 1–3: how many tries the validate-and-retry loop needed */
  attempts: number;
  model: { id: string; name: string };
  workflow?: Workflow;
}

export interface WorkflowGenerateInput {
  request: string;
  /** revise this definition instead of starting from nothing */
  baseYaml?: string;
  modelId?: string | null;
  name?: string;
  create?: boolean;
}

/** A proposed fix for a failed run, as a diff. Applying it is `saveSource`. */
export interface WorkflowRepairResult extends WorkflowGenerateResult {
  diff: string;
  unchanged: boolean;
  failedTasks: string[];
  /** the version the diff is against */
  baseVersion: number;
  /** git-backed — the fix belongs in the repo, not here */
  readOnly: boolean;
}

export interface GitSyncResult {
  workflow?: Workflow;
  definition?: WorkflowDefinition;
  warnings: string[];
  sha: string | null;
  unchanged?: boolean;
  dryRun?: boolean;
  diff?: string | null;
}

export const workflows = {
  list: (query?: ListQuery & { status?: "active" | "paused"; sort?: "created_at" | "name" }) =>
    get<Page<Workflow>>("/workflows", { query }),
  get: (id: string) => get<Workflow>(`/workflows/${id}`),
  create: (body: CreateWorkflowInput) => post<Workflow>("/workflows", { body }),
  update: (id: string, body: UpdateWorkflowInput) => patch<Workflow>(`/workflows/${id}`, { body }),
  remove: (id: string) => del<void>(`/workflows/${id}`),
  enable: (id: string) => post<Workflow>(`/workflows/${id}/enable`),
  disable: (id: string) => post<Workflow>(`/workflows/${id}/disable`),
  run: (id: string, body?: { dryRun?: boolean; input?: WorkflowRunInput }) =>
    post<{ runId: string; status: RunStatus }>(`/workflows/${id}/run`, { body: body ?? {} }),
  runs: (id: string, query?: ListQuery & { status?: RunStatus }) =>
    get<Page<WorkflowRun>>(`/workflows/${id}/runs`, { query }),
  run_: (id: string, runId: string) => get<WorkflowRun>(`/workflows/${id}/runs/${runId}`),
  cancelRun: (id: string, runId: string) =>
    post<{ runId: string; canceling: true }>(`/workflows/${id}/runs/${runId}/cancel`),
  metrics: (id: string) => get<WorkflowMetrics>(`/workflows/${id}/metrics`),

  // ── W0: workspace-wide run visibility ────────────────────────────────────
  allRuns: (query?: ListQuery & { status?: RunStatus; trigger?: string; workflowId?: string }) =>
    get<Page<WorkflowRun>>("/workflows/runs", { query }),
  workspaceMetrics: () => get<WorkspaceWorkflowMetrics>("/workflows/metrics"),
  runStrips: (limit = 30) =>
    get<{ items: Record<string, RunStripEntry[]> }>("/workflows/run-strips", { query: { limit } }),
  /** run detail by run id alone — the run page is reached without a workflow id */
  runById: (runId: string) => get<WorkflowRunDetail>(`/workflows/runs/${runId}`),

  // ── W1: DAG validation + resume ──────────────────────────────────────────
  validate: (id: string, body?: { tasks?: TaskSpec[] | null }) =>
    post<ValidateResult>(`/workflows/${id}/validate`, { body: body ?? {} }),
  runTasks: (id: string, runId: string) =>
    get<{ tasks: TaskSpec[] | null; items: WorkflowTaskRun[] }>(`/workflows/${id}/runs/${runId}/tasks`),
  /** re-run from a task down, reusing every successful upstream output */
  retryRun: (id: string, runId: string, body?: { fromTaskId?: string; dryRun?: boolean }) =>
    post<{ runId: string; status: RunStatus; retryOfRunId: string }>(
      `/workflows/${id}/runs/${runId}/retry`,
      { body: body ?? {} },
    ),

  // ── W2: run observability + manual intervention ──────────────────────────
  /** the run log as data — archive for finished runs, resume stream for live ones */
  runLogLines: (id: string, runId: string, limit = 1000) =>
    get<TaskLogs>(`/workflows/${id}/runs/${runId}/log-lines`, { query: { limit } }),
  taskLogs: (id: string, runId: string, taskId: string, limit = 1000) =>
    get<TaskLogs>(`/workflows/${id}/runs/${runId}/tasks/${encodeURIComponent(taskId)}/logs`, {
      query: { limit },
    }),
  /** duration history of one task across runs — the sparkline source */
  taskHistory: (id: string, taskId: string, limit = 30) =>
    get<{ items: TaskHistoryEntry[] }>(`/workflows/${id}/tasks/${encodeURIComponent(taskId)}/history`, {
      query: { limit },
    }),
  retryTask: (id: string, runId: string, taskId: string) =>
    post<{ runId: string; status: RunStatus; retryOfRunId: string; fromTaskId: string }>(
      `/workflows/${id}/runs/${runId}/tasks/${encodeURIComponent(taskId)}/retry`,
    ),
  // ── W3: datasets (spilled task outputs) ──────────────────────────────────
  datasets: (query?: ListQuery & { runId?: string }) =>
    get<Page<WorkflowDataset>>("/workflows/datasets", { query }),
  dataset: (datasetId: string) => get<WorkflowDataset>(`/workflows/datasets/${datasetId}`),
  /** first N rows + inferred schema — one bounded read, never a download */
  datasetPreview: (datasetId: string, offset = 0, limit = 100) =>
    get<DatasetPreview>(`/workflows/datasets/${datasetId}/preview`, { query: { offset, limit } }),
  /** signed URL: the bytes go browser ↔ storage, never through the API */
  datasetDownload: (datasetId: string) =>
    get<{ url: string; expiresInSeconds: number }>(`/workflows/datasets/${datasetId}/download`),
  /** CSV is rendered server-side (the object is NDJSON), so it comes back as text */
  datasetCsv: (datasetId: string, limit = 10000) =>
    get<string>(`/workflows/datasets/${datasetId}/download`, {
      query: { format: "csv", limit },
      parse: "text",
    }),

  // ── W4: pools + mapped instances ─────────────────────────────────────────
  pools: () => get<{ items: WorkflowPool[] }>("/workflows/pools"),
  createPool: (body: { name: string; slots?: number; description?: string }) =>
    post<WorkflowPool>("/workflows/pools", { body }),
  updatePool: (poolId: string, body: { name?: string; slots?: number; description?: string }) =>
    patch<WorkflowPool>(`/workflows/pools/${poolId}`, { body }),
  deletePool: (poolId: string) => del<void>(`/workflows/pools/${poolId}`),
  /** every instance of one mapped task, plus the counts the collapsed node shows */
  taskInstances: (id: string, runId: string, taskId: string) =>
    get<{ items: WorkflowTaskRun[]; summary: InstanceSummary }>(
      `/workflows/${id}/runs/${runId}/tasks/${encodeURIComponent(taskId)}/instances`,
    ),

  // ── W5: executors + dual control ─────────────────────────────────────────
  /** what this workspace can actually target right now */
  executors: () => get<{ items: ExecutorCapability[] }>("/workflows/executors"),
  /** a second admin approves the graph once; editing a script revokes it */
  approveExecutors: (id: string) => post<Workflow>(`/workflows/${id}/approve-executors`),

  // ── W6: backfill, intervals, SLA ─────────────────────────────────────────
  /** `dryRun` answers "how many runs is this" without creating any of them */
  planBackfill: (id: string, body: BackfillInput) =>
    post<BackfillPlan>(`/workflows/${id}/backfill`, { body: { ...body, dryRun: true } }),
  backfill: (id: string, body: BackfillInput) =>
    post<WorkflowBackfill>(`/workflows/${id}/backfill`, { body: { ...body, dryRun: false } }),
  backfills: (id: string) => get<{ items: WorkflowBackfill[] }>(`/workflows/${id}/backfills`),
  backfillDetail: (id: string, backfillId: string) =>
    get<WorkflowBackfill>(`/workflows/${id}/backfills/${backfillId}`),
  cancelBackfill: (id: string, backfillId: string) =>
    post<WorkflowBackfill>(`/workflows/${id}/backfills/${backfillId}/cancel`),
  /** which windows ran and which never did — the view a run list cannot give */
  intervals: (id: string, from: string, to: string) =>
    get<{ items: IntervalCell[]; missing: number }>(`/workflows/${id}/intervals`, {
      query: { from, to },
    }),

  // ── W7: code tier, versions, git ─────────────────────────────────────────
  /** the workflow as YAML — same object as the canvas, different editor */
  source: (id: string) => get<WorkflowSourceDoc>(`/workflows/${id}/source`),
  saveSource: (id: string, source: string, note?: string) =>
    put<{ workflow: Workflow; warnings: string[]; source: string }>(`/workflows/${id}/source`, {
      body: { source, note: note ?? "" },
    }),
  versions: (id: string) => get<{ items: WorkflowVersionSummary[] }>(`/workflows/${id}/versions`),
  version: (id: string, version: number, diffAgainst?: number) =>
    get<WorkflowVersion>(`/workflows/${id}/versions/${version}`, {
      query: diffAgainst ? { diffAgainst } : undefined,
    }),
  rollback: (id: string, version: number) =>
    post<Workflow>(`/workflows/${id}/versions/${version}/rollback`),
  templates: () => get<{ items: WorkflowTemplate[] }>("/workflows/templates"),
  /** parses and returns a draft; only writes when `create` is true */
  import: (body: { format: ImportFormat; source: string; name?: string; create?: boolean }) =>
    post<WorkflowImportResult>("/workflows/import", { body }),
  /** W9 — a sentence in, a validated draft out; saves PAUSED only when `create` */
  generate: (body: WorkflowGenerateInput) => post<WorkflowGenerateResult>("/workflows/generate", { body }),
  /** W9 — propose a fix for a failed run; returns a diff, never saves */
  repairRun: (id: string, runId: string, body?: { modelId?: string | null }) =>
    post<WorkflowRepairResult>(`/workflows/${id}/runs/${runId}/repair`, { body: body ?? {} }),
  gitSync: (id: string, body?: { connectionId?: string; repo?: string; ref?: string; path?: string; dryRun?: boolean }) =>
    post<GitSyncResult>(`/workflows/${id}/git-sync`, { body: body ?? {} }),
  gitPreview: (body: { connectionId: string; repo: string; ref?: string; path: string }) =>
    post<{ definition: WorkflowDefinition; warnings: string[]; source: string; sha: string | null }>(
      "/workflows/git-preview",
      { body },
    ),

  /** Airflow's set_state: the override is reused by the next retry, not re-run */
  setTaskState: (
    id: string,
    runId: string,
    taskId: string,
    state: "skip" | "mark-success",
    body?: { note?: string },
  ) =>
    post<{ taskRun: WorkflowTaskRun; runStatus: RunStatus }>(
      `/workflows/${id}/runs/${runId}/tasks/${encodeURIComponent(taskId)}/${state}`,
      { body: body ?? {} },
    ),
};
