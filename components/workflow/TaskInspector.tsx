"use client";

// WORKFLOW_DAG W1 — per-task config panel. Every control here writes a field of
// the TaskSpec that the engine actually executes; nothing is derived, nothing is
// guessed. That is the whole difference from the old designer, whose canvas was
// mapped lossily onto three API fields at save time.

import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScriptPathPicker } from "./ScriptPathPicker";
import { useDataSources } from "@/hooks/api/useDataSources";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useDashboards } from "@/hooks/api/useDashboards";
import Link from "next/link";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useLoadTests } from "@/hooks/api/useLoadTests";
import { useModelProviders, useModels } from "@/hooks/api/useModels";
import { useSavedSearches } from "@/hooks/api/useSavedSearches";
import { DUAL_CONTROL_ACTIONS } from "@/lib/api/endpoints/infra";
import {
  SUPPORT_ACTION_OPS,
  SUPPORT_AI_ACTION_OPS,
  TRACKER_ACTION_OPS,
  type TrackerActionOp,
  WORKFLOW_NODE_COMMAND_ACTIONS,
} from "@/lib/api/endpoints/workflows";
import { cn } from "@/lib/utils";
import { PanelHeader, Pill } from "@/components/ops";
import type { HttpMethod } from "@/lib/api/types";
import { useExecutors, useWorkflowPools, useWorkflows } from "@/hooks/api/useWorkflows";
import type {
  ExecutorKind,
  ExecutorRef,
  SensorCheck,
  SensorCheckType,
  SqlMaterialize,
  SupportActionOp,
  SupportAiActionOp,
  DatasetValidationRule,
  DatasetVersionFormat,
  SparkOutputFormat,
  SparkProviderKind,
  SparkInputFormat,
  SparkStagingFormat,
  TaskKind,
  TaskRun,
  TaskSpec,
  WorkflowAction,
  WorkflowQuery,
} from "@/lib/api/endpoints/workflows";
import { SQL_SOURCE_TYPES } from "@/lib/sql-introspect";

export const TASK_KIND_LABEL: Record<TaskKind, string> = {
  dataset_read: "Read dataset",
  validation: "Validate data",
  dataset_write: "Write dataset",
  script: "Script",
  query: "Query",
  "saved-search": "Saved search",
  sql_transform: "SQL transform",
  sql_exec: "SQL write",
  spark: "Spark job",
  container: "Container",
  // W6 — wait for something outside the graph, and call another graph
  sensor: "Sensor",
  subworkflow: "Subworkflow",
  action: "Action",
  // the general model tier — `support_ai` stays the case-shaped one
  model: "Model",
};

const ACTION_TYPES: WorkflowAction["type"][] = [
  "slack",
  "email",
  "telegram",
  "webhook",
  "index",
  "k8s",
  "node-command",
  // PLAN_10 Phase 5 — act on a support case
  "support",
  // PLAN_10 — ask the case AI (analysis only)
  "support_ai",
  // TRACKER_SYNC §6.4 — open, link, comment on or move a case's tracker records
  "tracker",
  // PLAN_12 D6 — mail a dashboard's numbers on a schedule
  "report",
  // K6_TESTING L3 — run a saved performance test (a scheduled test is this + a cron trigger)
  "loadtest",
];

const TRACKER_SOURCE_TYPES = ["jira", "notion", "clickup"];
const TRACKER_OP_LABEL: Record<TrackerActionOp, string> = {
  create: "Open a record",
  comment: "Comment on linked records",
  set_status: "Set the record's status",
  link: "Link an existing record",
  publish_postmortem: "Publish the postmortem (Notion)",
};
const TRACKER_OP_NOTE: Record<TrackerActionOp, string> = {
  create:
    "Opens one record in the connector's default target and links it to the case. Running again for the same case finds that record instead of opening a second.",
  comment: "Posted as the connector's account, marked as coming from this workflow. It is not pulled back as a note.",
  set_status: "Sets the tracker's status directly. To mirror the case's own status instead, map it on the connector — no workflow needed.",
  link: "Attaches a record that already exists. Nothing in the tracker is changed.",
  publish_postmortem: "Writes the case up as a Notion page, or updates the page it already published. The connector needs a postmortem destination.",
};

/** Deprecated in favour of the `support_ai` action; hidden unless already set. */
const LEGACY_SUPPORT_OPS: SupportActionOp[] = ["ai_triage", "ai_summarize"];

const SUPPORT_AI_OP_LABEL: Record<SupportAiActionOp, string> = {
  triage: "Triage — type, priority, severity",
  summarize: "Summarize — FACT / INFERENCE / RECOMMENDATION",
  correlate: "Correlate — find related cases",
  investigate: "Investigate — full assistant turn with tool reads",
  propose_knowledge: "Propose knowledge article",
};

const SUPPORT_AI_OP_NOTE: Record<SupportAiActionOp, string> = {
  triage: "Stamps a suggested classification on the case. Applying it stays a human PATCH.",
  summarize: "Writes a summary onto the case's AI panel. Nothing on the case changes.",
  correlate: "Deterministic candidates first, then the model ranks them. Linking stays a human act.",
  investigate:
    "A real turn in the case's assistant session — reads logs, traces, deployments and past cases as the workflow's author, with their role. Costs the most of the five.",
  propose_knowledge: "Only runs on a resolved or closed case. A draft — publishing is a human act.",
};

/** PLAN_10 Phase 5 — which extra field each support op needs. */
const SUPPORT_OP_LABEL: Record<SupportActionOp, string> = {
  assign: "Assign case",
  set_status: "Set status",
  set_priority: "Set priority",
  add_note: "Add internal note",
  create_task: "Create task",
  reply: "Reply to customer",
  ai_triage: "AI triage",
  ai_summarize: "AI summarize",
};

/** Connector types a given query kind is allowed to point at (mirrors the API rule). */
const QUERY_SOURCE_TYPES: Record<WorkflowQuery["kind"], string[]> = {
  es: ["elasticsearch"],
  sql: [...SQL_SOURCE_TYPES],
  mongo: ["mongodb"],
  http: ["bearer"],
};

const ACTION_SOURCE_TYPES: Partial<Record<WorkflowAction["type"], string[]>> = {
  slack: ["slack"],
  email: ["email_smtp", "resend"],
  telegram: ["telegram"],
  index: ["elasticsearch"],
  // `report` is deliberately absent: it fans out to SEVERAL connections, so it
  // has no single `sourceId` for the generic Connection field to write.
};

/** The six shipped notification senders — a digest goes out the same doors an alert does. */
const NOTIFICATION_SOURCE_TYPES = ["email_smtp", "resend", "telegram", "slack", "whatsapp", "teams"];

export function defaultRunFor(kind: TaskKind): TaskRun {
  switch (kind) {
    case "dataset_read":
      return { kind: "dataset_read", datasetId: "", output: "rows", limit: 5000 };
    case "validation":
      return { kind: "validation", rules: [{ type: "row_count", min: 1 }], onFail: "fail" };
    case "dataset_write":
      return { kind: "dataset_write", label: "Processed dataset", format: "parquet" };
    case "script":
      return { kind: "script", language: "nodejs", code: "return rows;", memoryMb: 256 };
    case "query":
      return { kind: "query", sourceId: "", query: { kind: "sql", text: "SELECT 1" } };
    case "saved-search":
      return { kind: "saved-search", savedSearchId: "" };
    case "sql_transform":
      return {
        kind: "sql_transform",
        sourceId: "",
        sql: "SELECT * FROM ",
        materialize: { type: "dataset", batchRows: 5000 },
      };
    case "sql_exec":
      return {
        kind: "sql_exec",
        sourceId: "",
        sql: "UPDATE my_table\nSET name = {{ctx.input.name}}\nWHERE id = {{ctx.input.id}}",
      };
    case "spark":
      return {
        kind: "spark",
        provider: "livy",
        application: "python",
        mainFile: "",
        args: [],
        input: { type: "object_uri", uri: "s3://bucket/datasets/input/", format: "parquet" },
        output: { type: "dataset_version", label: "Spark output", format: "parquet", uri: "s3://bucket/datasets/output/" },
        conf: {},
        env: {},
      };
    case "container":
      return { kind: "container", image: "alpine:3", command: [], args: [], env: {}, input: "none" };
    case "sensor":
      return {
        kind: "sensor",
        check: { type: "dataset", uri: "" },
        pokeSeconds: 60,
        timeoutSeconds: 3600,
        onTimeout: "error",
      };
    case "subworkflow":
      return {
        kind: "subworkflow",
        workflowId: "",
        input: "passthrough",
        inheritInterval: true,
        timeoutSeconds: 3600,
        cancelOnTimeout: true,
      };
    case "action":
      return { kind: "action", action: { type: "webhook", url: "", method: "POST", bodyTemplate: "" } };
    case "model":
      return {
        kind: "model",
        modelId: null,
        system: "",
        prompt: "",
        input: {},
        responseFormat: "text",
      };
  }
}

export function taskSummary(task: TaskSpec): string {
  const run = task.run;
  switch (run.kind) {
    case "dataset_read":
      return run.versionId ? `dataset ${run.versionId}` : "dataset current";
    case "validation":
      return `${run.rules.length} quality rule${run.rules.length === 1 ? "" : "s"}`;
    case "dataset_write":
      return `write ${run.label || "dataset version"}`;
    case "script":
      return run.source?.type === "file"
        ? run.source.path.split("/").pop() || run.source.path
        : `${run.language} script`;
    case "query":
      return `${run.query.kind} query`;
    case "saved-search":
      return "saved search";
    case "sql_transform":
      return run.materialize.type === "table"
        ? `SQL → ${run.materialize.table}`
        : "SQL → dataset";
    case "sql_exec":
      return `SQL ${run.sql.trim().split(/\s+/)[0]?.toLowerCase() || "write"}`;
    case "spark":
      return `${run.provider ?? "spark"} → ${run.output.type}`;
    case "container":
      return run.image;
    case "sensor":
      return `waits for ${sensorSummary(run.check)}`;
    case "subworkflow":
      return "calls another workflow";
    case "action":
      return `${run.action.type} action`;
    case "model":
      return run.responseFormat === "json" ? "model → JSON" : "model → text";
  }
}

function sensorSummary(check: SensorCheck): string {
  switch (check.type) {
    case "http":
      return `${check.method ?? "GET"} ${check.url || "an endpoint"}`;
    case "query":
      return `${check.minRows ?? 1}+ rows`;
    case "dataset":
      return check.uri || "an object";
    case "workflow":
      return check.match === "latest" ? "a recent upstream run" : "the upstream run for this interval";
  }
}

export function TaskInspector({
  task,
  allTasks,
  onPatch,
  onRun,
  onRename,
  onDelete,
}: {
  task: TaskSpec;
  allTasks: TaskSpec[];
  onPatch: (patch: Partial<TaskSpec>) => void;
  onRun: (run: TaskRun) => void;
  onRename: (nextId: string) => void;
  onDelete: () => void;
}) {
  const sources = useDataSources().data?.items ?? [];
  const datasets = useDatasets({ limit: 100 }).data?.items ?? [];
  const savedSearches = useSavedSearches().data?.items ?? [];

  const toggleNeed = (id: string) => {
    const has = task.needs.includes(id);
    onPatch({ needs: has ? task.needs.filter((n) => n !== id) : [...task.needs, id] });
  };

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-[13px] font-medium text-foreground">{TASK_KIND_LABEL[task.run.kind]}</h2>
          <Pill className="max-w-[140px] truncate px-2 py-0 text-[11px] tabular-nums">{task.id}</Pill>
        </div>
        <Button variant="ghost" size="icon" className="size-7 shrink-0 text-error" onClick={onDelete}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>

      <Field label="Task name" value={task.name} onChange={(v) => onPatch({ name: v })} />
      <Field
        label="Task id"
        value={task.id}
        onChange={onRename}
        hint="Referenced by needs[] and by every task run. Renaming rewires the graph."
      />

      <SelectField
        label="Kind"
        value={task.run.kind}
        options={(Object.keys(TASK_KIND_LABEL) as TaskKind[]).map((k) => ({
          value: k,
          label: TASK_KIND_LABEL[k],
        }))}
        onChange={(v) => onRun(defaultRunFor(v as TaskKind))}
      />

      <InspectorSection title="Runs after" meta={task.needs.length > 0 ? `${task.needs.length} upstream` : undefined} />

      {/* ── dependencies: these are the DAG edges ── */}
      <div className="space-y-2">
        {allTasks.filter((t) => t.id !== task.id).length === 0 ? (
          <p className="text-[11px] text-fg-subtle">No other tasks yet.</p>
        ) : (
          <div className="space-y-1">
            {allTasks
              .filter((t) => t.id !== task.id)
              .map((t) => (
                <button
                  key={t.id}
                  onClick={() => toggleNeed(t.id)}
                  className={cn(
                    "flex h-8 w-full items-center gap-2 rounded-md border px-2 text-left text-xs transition-colors duration-200",
                    task.needs.includes(t.id)
                      ? "border-primary bg-elev-3 text-foreground"
                      : "border-border bg-elev-2 text-muted-foreground hover:border-border-strong hover:bg-elev-3",
                  )}
                >
                  <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">{t.id}</span>
                  <span className="truncate">{t.name}</span>
                </button>
              ))}
          </div>
        )}
        <p className="text-[11px] text-fg-subtle">
          A task starts once every upstream finished. Tasks with no shared ancestor run in parallel.
        </p>
      </div>

      <InspectorSection title="Configuration" meta={TASK_KIND_LABEL[task.run.kind]} />

      {/* ── kind-specific config ── */}
      {task.run.kind === "dataset_read" && (
        <DatasetReadConfig run={task.run} datasets={datasets} onRun={onRun} />
      )}

      {task.run.kind === "validation" && (
        <ValidationConfig run={task.run} allTasks={allTasks} onRun={onRun} />
      )}

      {task.run.kind === "dataset_write" && (
        <DatasetWriteConfig run={task.run} datasets={datasets} allTasks={allTasks} onRun={onRun} />
      )}

      {task.run.kind === "script" && (
        <ScriptConfig
          run={task.run}
          executor={task.executor}
          onRun={onRun}
          onExecutor={(executor) => onPatch({ executor })}
        />
      )}

      {task.run.kind === "query" && (
        <QueryConfig
          run={task.run}
          sources={sources.map((s) => ({ id: s.id, name: s.name, type: s.type }))}
          onRun={onRun}
        />
      )}

      {task.run.kind === "saved-search" && (
        <SelectField
          label="Saved search"
          value={task.run.savedSearchId}
          options={savedSearches.map((s) => ({ value: s.id, label: s.name }))}
          placeholder={savedSearches.length ? "Select a saved search" : "No saved searches yet"}
          onChange={(v) => onRun({ kind: "saved-search", savedSearchId: v })}
        />
      )}

      {task.run.kind === "sql_transform" && (
        <SqlTransformConfig
          run={task.run}
          sources={sources.map((s) => ({ id: s.id, name: s.name, type: s.type }))}
          onRun={onRun}
        />
      )}

      {task.run.kind === "sql_exec" && (
        <SqlExecConfig
          run={task.run}
          sources={sources.map((s) => ({ id: s.id, name: s.name, type: s.type }))}
          onRun={onRun}
        />
      )}

      {task.run.kind === "spark" && (
        <SparkConfig
          run={task.run}
          datasets={datasets}
          allTasks={allTasks}
          sources={sources.map((s) => ({ id: s.id, name: s.name, type: s.type }))}
          onRun={onRun}
        />
      )}

      {task.run.kind === "container" && <ContainerConfig run={task.run} onRun={onRun} />}

      {task.run.kind === "sensor" && (
        <SensorConfig
          run={task.run}
          sources={sources.map((s) => ({ id: s.id, name: s.name, type: s.type }))}
          onRun={onRun}
        />
      )}

      {task.run.kind === "subworkflow" && <SubworkflowConfig run={task.run} onRun={onRun} />}

      {task.run.kind === "model" && <ModelConfig taskId={task.id} run={task.run} onRun={onRun} />}

      {task.run.kind === "action" && (
        <ActionConfig
          action={task.run.action}
          sources={sources.map((s) => ({ id: s.id, name: s.name, type: s.type }))}
          onAction={(action) => onRun({ kind: "action", action })}
        />
      )}

      <InspectorSection title="Execution" />

      {/* ── execution policy ── */}
      <Field
        label="Run only if"
        mono
        value={task.when ?? ""}
        onChange={(v) => onPatch({ when: v || undefined })}
        hint='Guard over upstream outputs, e.g. tasks.fetch.rows.length > 0. False ⇒ skipped, not failed.'
      />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Retries"
          numeric
          value={task.retries === undefined ? "" : String(task.retries)}
          onChange={(v) => onPatch({ retries: v === "" ? undefined : Math.max(0, Number(v) || 0) })}
          hint="Blank = workflow default"
        />
        <Field
          label="Backoff (s)"
          numeric
          value={task.retryBackoffSeconds === undefined ? "" : String(task.retryBackoffSeconds)}
          onChange={(v) =>
            onPatch({ retryBackoffSeconds: v === "" ? undefined : Math.max(0, Number(v) || 0) })
          }
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Timeout (ms)"
          numeric
          value={task.timeoutMs === undefined ? "" : String(task.timeoutMs)}
          onChange={(v) => onPatch({ timeoutMs: v === "" ? undefined : Math.max(100, Number(v) || 0) })}
          hint="Blank = 30s for scripts, 60s otherwise"
        />
        {/* W6 — an SLA is not a timeout: it records that the task was late, it
            does not kill work that is still producing the right answer */}
        <Field
          label="Expected (ms)"
          numeric
          value={task.expectedDurationMs === undefined ? "" : String(task.expectedDurationMs)}
          onChange={(v) =>
            onPatch({ expectedDurationMs: v === "" ? undefined : Math.max(100, Number(v) || 0) })
          }
          hint="SLA — flags a slow task, never kills it"
        />
      </div>
      <SelectField
        label="On failure"
        value={task.onFailure ?? "fail"}
        options={[
          { value: "fail", label: "Block downstream tasks" },
          { value: "continue", label: "Let downstream tasks run" },
          { value: "fail-fast", label: "Abort the whole run" },
        ]}
        onChange={(v) => onPatch({ onFailure: (v as TaskSpec["onFailure"]) ?? "fail" })}
      />

      <InspectorSection title="Fan-out" />

      <FanOutConfig task={task} allTasks={allTasks} onPatch={onPatch} />

      <InspectorSection title="Placement" />

      <PlacementConfig task={task} onPatch={onPatch} />
    </div>
  );
}

function DatasetReadConfig({
  run,
  datasets,
  onRun,
}: {
  run: Extract<TaskRun, { kind: "dataset_read" }>;
  datasets: Array<{ id: string; label: string; refreshedAt?: string | null; fields?: unknown[] }>;
  onRun: (run: TaskRun) => void;
}) {
  const patch = (next: Partial<Extract<TaskRun, { kind: "dataset_read" }>>) => onRun({ ...run, ...next });
  return (
    <div className="space-y-3">
      <SelectField
        label="Dataset"
        value={run.datasetId}
        options={datasets.map((d) => ({
          value: d.id,
          label: `${d.label} · ${d.fields?.length ?? 0} fields`,
        }))}
        placeholder={datasets.length ? "Select a dataset" : "No datasets yet"}
        onChange={(v) => patch({ datasetId: v ?? "" })}
      />
      <Field
        label="Version ID"
        value={run.versionId ?? ""}
        onChange={(v) => patch({ versionId: v || undefined })}
        hint="Blank reads the current dataset version; fill this to pin training/evaluation."
      />
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Output"
          value={run.output ?? "rows"}
          options={[
            { value: "rows", label: "Rows for downstream tasks" },
            { value: "ref", label: "Storage ref only" },
          ]}
          onChange={(v) => patch({ output: (v as "rows" | "ref") ?? "rows" })}
        />
        <Field
          label="Limit"
          numeric
          value={run.limit === undefined ? "" : String(run.limit)}
          onChange={(v) => patch({ limit: v === "" ? undefined : Math.max(1, Number(v) || 1) })}
          hint="Blank lets the backend use its configured cap."
        />
      </div>
      <p className="text-[11px] text-fg-subtle">
        Reads a registered dataset version into the workflow. Use this as the first task in
        training, evaluation, batch inference or feature materialization.
      </p>
    </div>
  );
}

const VALIDATION_RULE_LABEL: Record<DatasetValidationRule["type"], string> = {
  not_null: "Field is not null",
  unique: "Field is unique",
  range: "Number in range",
  regex: "Text matches regex",
  freshness: "Date is fresh",
  row_count: "Row count",
};

function defaultValidationRule(type: DatasetValidationRule["type"]): DatasetValidationRule {
  switch (type) {
    case "not_null":
      return { type, field: "" };
    case "unique":
      return { type, field: "" };
    case "range":
      return { type, field: "", min: 0 };
    case "regex":
      return { type, field: "", pattern: "" };
    case "freshness":
      return { type, field: "", maxAgeSeconds: 7200 };
    case "row_count":
      return { type, min: 1 };
  }
}

function ValidationConfig({
  run,
  allTasks,
  onRun,
}: {
  run: Extract<TaskRun, { kind: "validation" }>;
  allTasks: TaskSpec[];
  onRun: (run: TaskRun) => void;
}) {
  const patch = (next: Partial<Extract<TaskRun, { kind: "validation" }>>) => onRun({ ...run, ...next });
  const updateRule = (index: number, rule: DatasetValidationRule) =>
    patch({ rules: run.rules.map((current, i) => (i === index ? rule : current)) });
  const taskOptions = allTasks
    .filter((t) => t.run.kind !== "validation")
    .map((t) => ({ value: t.id, label: `${t.name} · ${t.id}` }));

  return (
    <div className="space-y-3">
      <SelectField
        label="Validate output from"
        value={run.inputTaskId ?? ""}
        options={[{ value: "", label: "Single upstream task" }, ...taskOptions]}
        onChange={(v) => patch({ inputTaskId: v || undefined })}
      />
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className={lblCls}>Rules</Label>
          <Button
            variant="outline"
            size="xs"
            onClick={() => patch({ rules: [...run.rules, defaultValidationRule("not_null")] })}
          >
            Add rule
          </Button>
        </div>
        {run.rules.map((rule, index) => (
          <div key={index} className="space-y-2 rounded-lg border border-border bg-elev-2 p-2.5">
            <div className="flex gap-2">
              <SelectField
                label="Type"
                value={rule.type}
                options={(Object.keys(VALIDATION_RULE_LABEL) as DatasetValidationRule["type"][]).map((type) => ({
                  value: type,
                  label: VALIDATION_RULE_LABEL[type],
                }))}
                onChange={(v) => updateRule(index, defaultValidationRule((v as DatasetValidationRule["type"]) ?? "not_null"))}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                className="mt-5 text-error"
                onClick={() => patch({ rules: run.rules.filter((_, i) => i !== index) })}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
            {rule.type !== "row_count" && (
              <Field
                label="Field"
                value={rule.field}
                onChange={(v) => updateRule(index, { ...rule, field: v } as DatasetValidationRule)}
              />
            )}
            {rule.type === "range" && (
              <div className="grid grid-cols-2 gap-2">
                <Field
                  label="Min"
                  numeric
                  value={rule.min === undefined ? "" : String(rule.min)}
                  onChange={(v) => updateRule(index, { ...rule, min: v === "" ? undefined : Number(v) })}
                />
                <Field
                  label="Max"
                  numeric
                  value={rule.max === undefined ? "" : String(rule.max)}
                  onChange={(v) => updateRule(index, { ...rule, max: v === "" ? undefined : Number(v) })}
                />
              </div>
            )}
            {rule.type === "regex" && (
              <Field
                label="Pattern"
                mono
                value={rule.pattern}
                onChange={(v) => updateRule(index, { ...rule, pattern: v })}
              />
            )}
            {rule.type === "freshness" && (
              <Field
                label="Max age seconds"
                numeric
                value={String(rule.maxAgeSeconds)}
                onChange={(v) => updateRule(index, { ...rule, maxAgeSeconds: Math.max(1, Number(v) || 1) })}
              />
            )}
            {rule.type === "row_count" && (
              <div className="grid grid-cols-2 gap-2">
                <Field
                  label="Min rows"
                  numeric
                  value={rule.min === undefined ? "" : String(rule.min)}
                  onChange={(v) => updateRule(index, { ...rule, min: v === "" ? undefined : Number(v) })}
                />
                <Field
                  label="Max rows"
                  numeric
                  value={rule.max === undefined ? "" : String(rule.max)}
                  onChange={(v) => updateRule(index, { ...rule, max: v === "" ? undefined : Number(v) })}
                />
              </div>
            )}
          </div>
        ))}
      </div>
      <SelectField
        label="When validation fails"
        value={run.onFail ?? "fail"}
        options={[
          { value: "fail", label: "Stop downstream tasks" },
          { value: "continue", label: "Record report and continue" },
        ]}
        onChange={(v) => patch({ onFail: (v as "fail" | "continue") ?? "fail" })}
      />
    </div>
  );
}

function DatasetWriteConfig({
  run,
  datasets,
  allTasks,
  onRun,
}: {
  run: Extract<TaskRun, { kind: "dataset_write" }>;
  datasets: Array<{ id: string; label: string }>;
  allTasks: TaskSpec[];
  onRun: (run: TaskRun) => void;
}) {
  const patch = (next: Partial<Extract<TaskRun, { kind: "dataset_write" }>>) => onRun({ ...run, ...next });
  const upstreamOptions = allTasks
    .filter((t) => t.id !== run.inputTaskId)
    .map((t) => ({ value: t.id, label: `${t.name} · ${t.id}` }));

  return (
    <div className="space-y-3">
      <Field
        label="Dataset label"
        value={run.label}
        onChange={(v) => patch({ label: v })}
        hint="New asset name, or the display label for the next version of an existing dataset."
      />
      <SelectField
        label="Write output from"
        value={run.inputTaskId ?? ""}
        options={[{ value: "", label: "Single upstream task" }, ...upstreamOptions]}
        onChange={(v) => patch({ inputTaskId: v || undefined })}
      />
      <SelectField
        label="Parent dataset"
        value={run.parentDatasetId ?? ""}
        options={[{ value: "", label: "Create a new dataset asset" }, ...datasets.map((d) => ({ value: d.id, label: d.label }))]}
        onChange={(v) => patch({ parentDatasetId: v || undefined })}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Parent version"
          value={run.parentVersionId ?? ""}
          onChange={(v) => patch({ parentVersionId: v || undefined })}
          hint="Optional: records exactly which version this one derived from."
        />
        <SelectField
          label="Format"
          value={run.format ?? "parquet"}
          options={(["parquet", "ndjson", "csv", "arrow"] as DatasetVersionFormat[]).map((format) => ({
            value: format,
            label: format,
          }))}
          onChange={(v) => patch({ format: (v as DatasetVersionFormat) ?? "parquet" })}
        />
      </div>
      <Field
        label="Storage URI"
        value={run.storageUri ?? ""}
        onChange={(v) => patch({ storageUri: v || undefined })}
        hint="Optional destination hint. Blank lets the backend choose object storage."
      />
      <p className="text-[11px] text-fg-subtle">
        Writes a new immutable dataset version. Put a validation task immediately before this to make
        quality gates part of the handoff.
      </p>
    </div>
  );
}

function SparkConfig({
  run,
  datasets,
  allTasks,
  sources,
  onRun,
}: {
  run: Extract<TaskRun, { kind: "spark" }>;
  datasets: Array<{ id: string; label: string }>;
  allTasks: TaskSpec[];
  sources: SourceOption[];
  onRun: (run: TaskRun) => void;
}) {
  const patch = (next: Partial<Extract<TaskRun, { kind: "spark" }>>) => onRun({ ...run, ...next });
  const list = (v: string): string[] => v.split("\n").map((s) => s.trim()).filter(Boolean);
  const input = run.input;
  const output = run.output;
  const sqlSources = sources.filter((s) => QUERY_SOURCE_TYPES.sql.includes(s.type));
  const apiSources = sources.filter((s) => QUERY_SOURCE_TYPES.http.includes(s.type));
  const upstreamTasks = allTasks.map((t) => ({ value: t.id, label: `${t.name} · ${t.id}` }));

  const setInputType = (type: Extract<TaskRun, { kind: "spark" }>["input"]["type"]) => {
    if (type === "dataset") return patch({ input: { type, datasetId: "" } });
    if (type === "upstream_ref") return patch({ input: { type, taskId: allTasks[0]?.id ?? "" } });
    if (type === "sql_query") return patch({ input: { type, sourceId: "", query: "SELECT * FROM ", stagingFormat: "parquet" } });
    if (type === "api_export") return patch({ input: { type, sourceId: "", path: "/", method: "GET", stagingFormat: "ndjson" } });
    return patch({ input: { type, uri: "", format: "parquet" } });
  };

  const setOutputType = (type: Extract<TaskRun, { kind: "spark" }>["output"]["type"]) => {
    if (type === "dataset_version") return patch({ output: { type, label: "Spark output", format: "parquet", uri: "" } });
    if (type === "sql_table") return patch({ output: { type, sourceId: "", table: "", mode: "replace" } });
    if (type === "model_feature_set") return patch({ output: { type, name: "features", format: "parquet" } });
    if (type === "batch_prediction") return patch({ output: { type, modelId: "", format: "parquet", uri: "" } });
    return patch({ output: { type, uri: "", format: "parquet" } });
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Provider"
          value={run.provider ?? "livy"}
          options={[
            { value: "livy", label: "Apache Livy" },
            { value: "spark-submit", label: "spark-submit worker" },
            { value: "kubernetes", label: "Kubernetes Spark Operator" },
            { value: "emr", label: "AWS EMR" },
            { value: "dataproc", label: "Google Dataproc" },
          ]}
          onChange={(v) => patch({ provider: (v as SparkProviderKind) ?? "livy" })}
        />
        <SelectField
          label="Application"
          value={run.application}
          options={[
            { value: "python", label: "PySpark file" },
            { value: "jar", label: "JAR / Scala" },
            { value: "sql", label: "Spark SQL" },
          ]}
          onChange={(v) => patch({ application: (v as "python" | "jar" | "sql") ?? "python" })}
        />
      </div>

      {run.application === "sql" ? (
        <TextField
          label="Spark SQL"
          mono
          rows="min-h-32"
          value={run.code ?? ""}
          onChange={(v) => patch({ code: v || undefined })}
          hint="Runs in Spark, not in the OLTP database. Use this for large Parquet/Iceberg transformations."
        />
      ) : (
        <>
          <Field
            label={run.application === "jar" ? "JAR URI" : "PySpark file URI"}
            value={run.mainFile ?? ""}
            onChange={(v) => patch({ mainFile: v || undefined })}
            hint="s3://, r2://, minio:// or a path visible to the configured provider."
          />
          {run.application === "jar" && (
            <Field
              label="Main class"
              value={run.mainClass ?? ""}
              onChange={(v) => patch({ mainClass: v || undefined })}
            />
          )}
        </>
      )}

      <InspectorSection title="Input" />

      <SelectField
        label="Input type"
        value={input.type}
        options={[
          { value: "dataset", label: "Ibrahim dataset version" },
          { value: "object_uri", label: "Object storage URI" },
          { value: "upstream_ref", label: "Upstream workflow output" },
          { value: "sql_query", label: "SQL query staged to storage" },
          { value: "api_export", label: "API export staged to storage" },
        ]}
        onChange={(v) => setInputType((v as Extract<TaskRun, { kind: "spark" }>["input"]["type"]) ?? "object_uri")}
      />

      {input.type === "dataset" && (
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label="Dataset"
            value={input.datasetId}
            options={datasets.map((d) => ({ value: d.id, label: d.label }))}
            placeholder={datasets.length ? "Select a dataset" : "No datasets yet"}
            onChange={(v) => patch({ input: { ...input, datasetId: v } })}
          />
          <Field
            label="Version ID"
            value={input.versionId ?? ""}
            onChange={(v) => patch({ input: { ...input, versionId: v || undefined } })}
            hint="Blank reads the current published version."
          />
        </div>
      )}

      {input.type === "object_uri" && (
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Input URI"
            value={input.uri}
            onChange={(v) => patch({ input: { ...input, uri: v } })}
            hint="s3://, r2:// or minio:// path, or an Iceberg table URI."
          />
          <SelectField
            label="Format"
            value={input.format ?? "parquet"}
            options={(["parquet", "iceberg", "arrow", "ndjson", "csv", "json"] as SparkInputFormat[]).map((format) => ({
              value: format,
              label: format,
            }))}
            onChange={(v) => patch({ input: { ...input, format: (v as SparkInputFormat) ?? "parquet" } })}
          />
        </div>
      )}

      {input.type === "upstream_ref" && (
        <SelectField
          label="Task output"
          value={input.taskId}
          options={upstreamTasks}
          placeholder={upstreamTasks.length ? "Select an upstream task" : "No other tasks yet"}
          onChange={(v) => patch({ input: { ...input, taskId: v } })}
        />
      )}

      {input.type === "sql_query" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label="Connection"
              value={input.sourceId}
              options={sqlSources.map((s) => ({ value: s.id, label: s.name }))}
              placeholder={sqlSources.length ? "Select SQL connection" : "No SQL connections yet"}
              onChange={(v) => patch({ input: { ...input, sourceId: v } })}
            />
            <SelectField
              label="Staging format"
              value={input.stagingFormat ?? "parquet"}
              options={(["parquet", "ndjson", "csv"] as SparkStagingFormat[]).map((format) => ({ value: format, label: format }))}
              onChange={(v) => patch({ input: { ...input, stagingFormat: (v as SparkStagingFormat) ?? "parquet" } })}
            />
          </div>
          <TextField
            label="SQL"
            mono
            rows="min-h-28"
            value={input.query}
            onChange={(v) => patch({ input: { ...input, query: v } })}
            hint="The backend exports this query to object storage first, then passes the staged ref to Spark."
          />
        </>
      )}

      {input.type === "api_export" && (
        <>
          <div className="grid grid-cols-3 gap-3">
            <SelectField
              label="Connection"
              value={input.sourceId}
              options={apiSources.map((s) => ({ value: s.id, label: s.name }))}
              placeholder={apiSources.length ? "Select API connection" : "No bearer/API connections yet"}
              onChange={(v) => patch({ input: { ...input, sourceId: v } })}
            />
            <SelectField
              label="Method"
              value={input.method ?? "GET"}
              options={["GET", "POST"]}
              onChange={(v) => patch({ input: { ...input, method: (v as HttpMethod) ?? "GET" } })}
            />
            <SelectField
              label="Staging"
              value={input.stagingFormat ?? "ndjson"}
              options={(["ndjson", "parquet", "csv"] as SparkStagingFormat[]).map((format) => ({ value: format, label: format }))}
              onChange={(v) => patch({ input: { ...input, stagingFormat: (v as SparkStagingFormat) ?? "ndjson" } })}
            />
          </div>
          <Field
            label="Path"
            value={input.path}
            onChange={(v) => patch({ input: { ...input, path: v } })}
            hint="The backend paginates/exports the response before Spark reads it."
          />
        </>
      )}

      <InspectorSection title="Output" />

      <SelectField
        label="Output type"
        value={output.type}
        options={[
          { value: "dataset_version", label: "Register dataset version" },
          { value: "object_uri", label: "Object storage URI" },
          { value: "sql_table", label: "Write SQL table" },
          { value: "model_feature_set", label: "AI feature set" },
          { value: "batch_prediction", label: "Batch prediction result" },
        ]}
        onChange={(v) => setOutputType((v as Extract<TaskRun, { kind: "spark" }>["output"]["type"]) ?? "dataset_version")}
      />

      <div className="grid grid-cols-2 gap-3">
        {output.type === "dataset_version" && (
          <>
            <SelectField
              label="Parent dataset"
              value={output.datasetId ?? ""}
              options={[{ value: "", label: "Create a new dataset" }, ...datasets.map((d) => ({ value: d.id, label: d.label }))]}
              onChange={(v) => patch({ output: { ...output, datasetId: v || undefined } })}
            />
            <SelectField
              label="Format"
              value={output.format}
              options={(["parquet", "iceberg", "arrow", "ndjson", "csv"] as SparkOutputFormat[]).map((format) => ({
                value: format,
                label: format,
              }))}
              onChange={(v) => patch({ output: { ...output, format: (v as SparkOutputFormat) ?? "parquet" } })}
            />
          </>
        )}
        {output.type === "object_uri" && (
          <>
            <Field
              label="Output URI"
              value={output.uri}
              onChange={(v) => patch({ output: { ...output, uri: v } })}
            />
            <SelectField
              label="Format"
              value={output.format}
              options={(["parquet", "iceberg", "arrow", "ndjson", "csv"] as SparkOutputFormat[]).map((format) => ({
                value: format,
                label: format,
              }))}
              onChange={(v) => patch({ output: { ...output, format: (v as SparkOutputFormat) ?? "parquet" } })}
            />
          </>
        )}
      </div>

      {output.type === "dataset_version" && (
        <>
          <Field
            label="Dataset label"
            value={output.label ?? ""}
            onChange={(v) => patch({ output: { ...output, label: v || undefined } })}
          />
          <Field
            label="Storage URI"
            value={output.uri ?? ""}
            onChange={(v) => patch({ output: { ...output, uri: v || undefined } })}
            hint="Blank lets the backend choose object storage."
          />
        </>
      )}

      {output.type === "sql_table" && (
        <>
          <SelectField
            label="Connection"
            value={output.sourceId}
            options={sqlSources.map((s) => ({ value: s.id, label: s.name }))}
            placeholder={sqlSources.length ? "Select SQL connection" : "No SQL connections yet"}
            onChange={(v) => patch({ output: { ...output, sourceId: v } })}
          />
          <div className="grid grid-cols-3 gap-3">
            <Field
              label="Schema"
              value={output.schema ?? ""}
              onChange={(v) => patch({ output: { ...output, schema: v || undefined } })}
            />
            <Field
              label="Table"
              value={output.table}
              onChange={(v) => patch({ output: { ...output, table: v } })}
            />
            <SelectField
              label="Mode"
              value={output.mode}
              options={[
                { value: "replace", label: "Replace" },
                { value: "append", label: "Append" },
              ]}
              onChange={(v) => patch({ output: { ...output, mode: (v as "replace" | "append") ?? "replace" } })}
            />
          </div>
        </>
      )}

      {output.type === "model_feature_set" && (
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Feature set"
            value={output.name}
            onChange={(v) => patch({ output: { ...output, name: v } })}
          />
          <SelectField
            label="Format"
            value={output.format ?? "parquet"}
            options={(["parquet", "iceberg", "arrow", "ndjson", "csv"] as SparkOutputFormat[]).map((format) => ({
              value: format,
              label: format,
            }))}
            onChange={(v) => patch({ output: { ...output, format: (v as SparkOutputFormat) ?? "parquet" } })}
          />
        </div>
      )}

      {output.type === "batch_prediction" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Model ID"
              value={output.modelId}
              onChange={(v) => patch({ output: { ...output, modelId: v } })}
            />
            <SelectField
              label="Format"
              value={output.format ?? "parquet"}
              options={(["parquet", "iceberg", "arrow", "ndjson", "csv"] as SparkOutputFormat[]).map((format) => ({
                value: format,
                label: format,
              }))}
              onChange={(v) => patch({ output: { ...output, format: (v as SparkOutputFormat) ?? "parquet" } })}
            />
          </div>
          <Field
            label="Output URI"
            value={output.uri ?? ""}
            onChange={(v) => patch({ output: { ...output, uri: v || undefined } })}
            hint="Where prediction rows are stored; blank lets the backend choose."
          />
        </>
      )}

      <TextField
        label="Arguments"
        mono
        rows="min-h-16"
        value={(run.args ?? []).join("\n")}
        onChange={(v) => patch({ args: list(v) })}
        hint="One argument per line. Template with dataset/output URIs in the backend."
      />
      <JsonField
        label="Spark conf"
        value={run.conf ?? {}}
        onChange={(conf) => patch({ conf: conf as Record<string, string> })}
      />
      <JsonField
        label="Environment"
        value={run.env ?? {}}
        onChange={(env) => patch({ env: env as Record<string, string> })}
      />
      <p className="text-[11px] text-fg-subtle">
        Ibrahim submits, monitors and cancels this job; Spark runs the distributed work. Use it for large
        ETL, feature engineering, batch inference, drift calculation and Parquet/Iceberg materialization.
      </p>
    </div>
  );
}

/**
 * WORKFLOW_DAG W6 — the sensor editor.
 *
 * Two numbers do most of the work here and they are easy to get wrong together,
 * so they sit side by side: poking every 10 minutes with a 5-minute budget means
 * the sensor checks once and gives up, which is a config bug that only ever
 * shows up at 3am. The API rejects that combination; this puts both in view.
 */
function SensorConfig({
  run,
  sources,
  onRun,
}: {
  run: Extract<TaskRun, { kind: "sensor" }>;
  sources: Array<{ id: string; name: string; type: string }>;
  onRun: (run: TaskRun) => void;
}) {
  const workflows = useWorkflows().data?.items ?? [];
  const patch = (next: Partial<Extract<TaskRun, { kind: "sensor" }>>) => onRun({ ...run, ...next });
  const check = run.check;

  const setType = (type: SensorCheckType) => {
    const fresh: Record<SensorCheckType, SensorCheck> = {
      dataset: { type: "dataset", uri: "" },
      http: { type: "http", url: "", method: "GET", expectStatus: 200 },
      query: { type: "query", sourceId: "", query: { kind: "sql", text: "SELECT 1" }, minRows: 1 },
      workflow: { type: "workflow", workflowId: "", status: "success", match: "interval" },
    };
    patch({ check: fresh[type] });
  };

  return (
    <div className="space-y-3">
      <SelectField
        label="Wait for"
        value={check.type}
        options={[
          { value: "dataset", label: "A file or object to appear" },
          { value: "http", label: "An endpoint to answer" },
          { value: "query", label: "A query to return rows" },
          { value: "workflow", label: "Another workflow's run" },
        ]}
        onChange={(v) => setType((v as SensorCheckType) ?? "dataset")}
      />

      {check.type === "dataset" && (
        <Field
          label="Object URI"
          value={check.uri}
          onChange={(v) => patch({ check: { ...check, uri: v } })}
          hint="s3://bucket/key, or a bare key in the configured bucket"
        />
      )}

      {check.type === "http" && (
        <>
          <Field label="URL" value={check.url} onChange={(v) => patch({ check: { ...check, url: v } })} />
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label="Method"
              value={check.method ?? "GET"}
              options={["GET", "HEAD", "POST"].map((m) => ({ value: m, label: m }))}
              onChange={(v) => patch({ check: { ...check, method: (v as "GET") ?? "GET" } })}
            />
            <Field
              label="Expect status"
              numeric
              value={String(check.expectStatus ?? 200)}
              onChange={(v) => patch({ check: { ...check, expectStatus: Number(v) || 200 } })}
            />
          </div>
          <Field
            label="JSON path (optional)"
            mono
            value={check.jsonPath ?? ""}
            onChange={(v) => patch({ check: { ...check, jsonPath: v || undefined } })}
            hint="Blank ⇒ the status alone decides"
          />
          {check.jsonPath && (
            <Field
              label="Equals"
              value={check.equals === undefined ? "" : String(check.equals)}
              onChange={(v) => patch({ check: { ...check, equals: v || undefined } })}
              hint="Blank ⇒ any truthy value"
            />
          )}
        </>
      )}

      {check.type === "query" && (
        <>
          <SelectField
            label="Connection"
            value={check.sourceId}
            options={sources
              .filter((s) => (QUERY_SOURCE_TYPES[check.query.kind] ?? []).includes(s.type))
              .map((s) => ({ value: s.id, label: s.name }))}
            placeholder="Select a connection"
            onChange={(v) => patch({ check: { ...check, sourceId: v ?? "" } })}
          />
          {check.query.kind === "sql" && (
            <TextField
              label="Query"
              mono
              value={check.query.text}
              onChange={(v) => patch({ check: { ...check, query: { kind: "sql", text: v } } })}
            />
          )}
          <Field
            label="Rows needed"
            numeric
            value={String(check.minRows ?? 1)}
            onChange={(v) => patch({ check: { ...check, minRows: Math.max(1, Number(v) || 1) } })}
            hint="The rows are handed downstream when it fires"
          />
        </>
      )}

      {check.type === "workflow" && (
        <>
          <SelectField
            label="Upstream workflow"
            value={check.workflowId}
            options={workflows.map((w) => ({ value: w.id, label: w.name }))}
            placeholder="Select a workflow"
            onChange={(v) => patch({ check: { ...check, workflowId: v ?? "" } })}
          />
          <SelectField
            label="Match"
            value={check.match ?? "interval"}
            options={[
              { value: "interval", label: "The run for this run's interval" },
              { value: "latest", label: "The most recent run" },
            ]}
            onChange={(v) => patch({ check: { ...check, match: (v as "interval") ?? "interval" } })}
          />
          <p className="text-[11px] text-fg-subtle">
            Matching on the interval is the mode that stays correct during a backfill — “the most recent
            run” would match today’s run while this one is repairing last March.
          </p>
        </>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Poke every (s)"
          numeric
          value={String(run.pokeSeconds)}
          onChange={(v) => patch({ pokeSeconds: Math.max(5, Number(v) || 60) })}
        />
        <Field
          label="Give up after (s)"
          numeric
          value={String(run.timeoutSeconds)}
          onChange={(v) => patch({ timeoutSeconds: Math.max(10, Number(v) || 3600) })}
        />
      </div>
      {run.timeoutSeconds < run.pokeSeconds && (
        <p className="text-[11px] text-warn">
          The budget is shorter than one poke — this sensor would only ever check once.
        </p>
      )}
      <SelectField
        label="On timeout"
        value={run.onTimeout ?? "error"}
        options={[
          { value: "error", label: "Fail the task" },
          { value: "skip", label: "Skip this branch" },
        ]}
        onChange={(v) => patch({ onTimeout: (v as "error") ?? "error" })}
      />
      <p className="text-[11px] text-fg-subtle">
        A sensor holds no pool slot between pokes and does not count against the workflow’s parallelism.
      </p>
    </div>
  );
}

/** WORKFLOW_DAG W6 — a DAG calling a DAG. The child is a real run with its own page. */
function SubworkflowConfig({
  run,
  onRun,
}: {
  run: Extract<TaskRun, { kind: "subworkflow" }>;
  onRun: (run: TaskRun) => void;
}) {
  const workflows = useWorkflows().data?.items ?? [];
  const patch = (next: Partial<Extract<TaskRun, { kind: "subworkflow" }>>) => onRun({ ...run, ...next });

  return (
    <div className="space-y-3">
      <SelectField
        label="Workflow to call"
        value={run.workflowId}
        options={workflows.map((w) => ({ value: w.id, label: w.name }))}
        placeholder="Select a workflow"
        onChange={(v) => patch({ workflowId: v ?? "" })}
      />
      <SelectField
        label="Input"
        value={run.input ?? "passthrough"}
        options={[
          { value: "passthrough", label: "Hand this task's input to the child" },
          { value: "none", label: "Start it with nothing" },
        ]}
        onChange={(v) => patch({ input: (v as "passthrough") ?? "passthrough" })}
      />
      <ToggleRow
        label="Child covers the same interval"
        hint="What makes a backfill of this workflow a backfill of everything it calls"
        on={run.inheritInterval !== false}
        onToggle={() => patch({ inheritInterval: run.inheritInterval === false })}
      />
      <Field
        label="Wait up to (s)"
        numeric
        value={String(run.timeoutSeconds ?? 3600)}
        onChange={(v) => patch({ timeoutSeconds: Math.max(10, Number(v) || 3600) })}
      />
      <ToggleRow
        label="Cancel the child on timeout"
        hint="Off leaves it running with nobody watching"
        on={run.cancelOnTimeout !== false}
        onToggle={() => patch({ cancelOnTimeout: run.cancelOnTimeout === false })}
      />
    </div>
  );
}

/**
 * The general model task. Deliberately the same shape for every graph — support
 * reaches it by putting a `support` action AFTER one of these, rather than by
 * growing a sixth case-specific AI op.
 *
 * Every field here is a template, so the prompt reads run data (`{{ctx.message}}`)
 * and upstream task output (`{{tasks.fetch.0.body}}`) the same way an action
 * template does. The answer comes back OUT the same way: as this task's output,
 * addressed by the task id.
 */
function ModelConfig({
  taskId,
  run,
  onRun,
}: {
  taskId: string;
  run: Extract<TaskRun, { kind: "model" }>;
  onRun: (run: TaskRun) => void;
}) {
  const patch = (next: Partial<Extract<TaskRun, { kind: "model" }>>) => onRun({ ...run, ...next });
  // the assistant's own eligibility rule — provider-backed with a chat API
  const providerMeta = new Map((useModelProviders().data?.items ?? []).map((p) => [p.kind, p]));
  const chatModels = (useModels().data?.items ?? []).filter(
    (m) => m.source.kind === "provider" && (providerMeta.get(m.source.provider)?.supportsChat ?? false),
  );
  const json = run.responseFormat === "json";
  const path = `tasks.${taskId}${run.outputKey ? `.${run.outputKey}` : ""}${json ? ".field" : ""}`;

  return (
    <div className="space-y-3">
      <SelectField
        label="Model"
        value={run.modelId ?? ""}
        options={[
          { value: "", label: "Use the workspace assistant model" },
          ...chatModels.map((m) => ({ value: m.id, label: m.name })),
        ]}
        onChange={(v) => patch({ modelId: v || null })}
      />
      <TextField
        label="System prompt"
        value={run.system ?? ""}
        onChange={(v) => patch({ system: v })}
        hint="Optional — the persona and the rules. Leave empty for a plain question."
      />
      <TextField
        label="Prompt"
        value={run.prompt}
        onChange={(v) => patch({ prompt: v })}
        hint="Templates: {{ctx.message}}, {{rows.length}}, {{tasks.fetch.0.body}}, {{workflow.name}}"
      />
      <JsonField
        label="Input"
        value={run.input ?? {}}
        onChange={(v) =>
          patch({ input: Object.fromEntries(Object.entries(v).map(([k, val]) => [k, String(val)])) })
        }
        hint='Named values appended as a JSON block, e.g. {"message": "{{ctx.message}}"}. Data under a name is read as data — text spliced into a sentence can be read as an instruction.'
      />
      <SelectField
        label="Response format"
        value={run.responseFormat ?? "text"}
        options={[
          { value: "text", label: "Text — the reply as written" },
          { value: "json", label: "JSON — parsed into fields" },
        ]}
        onChange={(v) => patch({ responseFormat: (v as "text" | "json") ?? "text" })}
      />
      {json && (
        <p className="text-[11px] text-fg-subtle">
          Say in the prompt exactly which fields you want. A reply that is not JSON is asked for
          again once; a second miss fails the task rather than passing prose downstream.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Temperature"
          numeric
          value={run.temperature === undefined ? "" : String(run.temperature)}
          onChange={(v) => patch({ temperature: v === "" ? undefined : Math.min(2, Math.max(0, Number(v) || 0)) })}
          hint="Blank = the provider default"
        />
        <Field
          label="Max tokens"
          numeric
          value={run.maxTokens === undefined ? "" : String(run.maxTokens)}
          onChange={(v) => patch({ maxTokens: v === "" ? undefined : Math.max(1, Number(v) || 0) })}
          hint="Blank = the provider default"
        />
      </div>
      <Field
        label="Output key"
        value={run.outputKey ?? ""}
        onChange={(v) => patch({ outputKey: v || undefined })}
        hint="Usually blank — the task id is already the key."
      />
      <p className="text-[11px] text-fg-subtle">
        Downstream tasks read the answer as <code className="font-mono text-muted-foreground">{path}</code> — in a
        &quot;Run only if&quot; guard, in any action template, and as{" "}
        <code className="font-mono text-muted-foreground">ctx.tasks.{taskId}</code> inside a script.
      </p>
      <p className="text-[11px] text-fg-subtle">
        Runs on the platform (it holds the provider credential), and a dry run renders the prompt
        without spending a call.
      </p>
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  on,
  onToggle,
}: {
  label: string;
  hint?: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <Label className={lblCls}>{label}</Label>
        {hint && <p className={cn(hintCls, "mt-0.5")}>{hint}</p>}
      </div>
      <OnOffButton on={on} onClick={onToggle} />
    </div>
  );
}

/**
 * WORKFLOW_DAG W4 — fan-out and blast radius. Everything here is about HOW MANY
 * times a task runs and what a partial failure means, which is independent of
 * what the task does — hence its own block rather than a field per kind.
 */
function FanOutConfig({
  task,
  allTasks,
  onPatch,
}: {
  task: TaskSpec;
  allTasks: TaskSpec[];
  onPatch: (patch: Partial<TaskSpec>) => void;
}) {
  const pools = useWorkflowPools().data?.items ?? [];
  const mapped = Boolean(task.mapOver);
  const upstreams = allTasks.filter((t) => task.needs.includes(t.id));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label className={lblCls}>Fan out over an upstream</Label>
        <OnOffButton on={mapped} onClick={() => onPatch({ mapOver: mapped ? undefined : { maxItems: 1000 } })} />
      </div>

      {mapped && (
        <>
          <SelectField
            label="Items come from"
            value={task.mapOver?.from ?? (upstreams.length === 1 ? upstreams[0]!.id : "")}
            options={upstreams.map((t) => ({ value: t.id, label: `${t.id} — ${t.name}` }))}
            placeholder={upstreams.length ? "Select an upstream task" : "Add an upstream task first"}
            onChange={(v) => onPatch({ mapOver: { ...task.mapOver, from: v || undefined } })}
          />
          <Field
            label="Path inside that output"
            value={task.mapOver?.path ?? ""}
            onChange={(v) => onPatch({ mapOver: { ...task.mapOver, path: v || undefined } })}
            hint="Blank = the output itself. An array, or the rows of a dataset."
          />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="At a time"
              numeric
              value={task.mapOver?.maxConcurrent === undefined ? "" : String(task.mapOver.maxConcurrent)}
              onChange={(v) =>
                onPatch({
                  mapOver: {
                    ...task.mapOver,
                    maxConcurrent: v === "" ? undefined : Math.max(1, Number(v) || 1),
                  },
                })
              }
              hint="Blank = workflow parallelism"
            />
            <Field
              label="Max items"
              numeric
              value={String(task.mapOver?.maxItems ?? 1000)}
              onChange={(v) =>
                onPatch({ mapOver: { ...task.mapOver, maxItems: Math.max(1, Number(v) || 1000) } })
              }
              hint="Hard cap: 1000"
            />
          </div>
          <Field
            label="Tolerate failed %"
            numeric
            value={task.tolerate === undefined ? "" : String(task.tolerate.maxFailedPercent)}
            onChange={(v) =>
              onPatch({ tolerate: v === "" ? undefined : { maxFailedPercent: Math.min(100, Math.max(0, Number(v) || 0)) } })
            }
            hint="Blank = any failed instance fails the task. 5 = the batch passes while ≤5% failed."
          />
        </>
      )}

      <SelectField
        label="Concurrency pool"
        value={task.pool ?? ""}
        options={[{ value: "", label: "None" }, ...pools.map((p) => ({ value: p.name, label: `${p.name} (${p.slots} slots)` }))]}
        placeholder={pools.length ? "None" : "No pools defined yet"}
        onChange={(v) => onPatch({ pool: v || undefined })}
      />
      <p className="text-[11px] text-fg-subtle">
        A pool throttles everything that names it, across workflows — the connector, API or box being
        protected is shared, so the limit is too.
      </p>
    </div>
  );
}

/**
 * WORKFLOW_DAG W5 — placement. The targets are read from the API rather than
 * typed, so an operator picks a host or cluster that exists instead of finding
 * out at 3am that nothing carries the tag.
 */
function PlacementConfig({ task, onPatch }: { task: TaskSpec; onPatch: (patch: Partial<TaskSpec>) => void }) {
  const capabilities = useExecutors().data?.items ?? [];
  const kind: ExecutorKind = task.executor?.kind ?? (task.run.kind === "container" ? "docker" : "inline");
  const capability = capabilities.find((c) => c.kind === kind);
  const nodeTargets = (capabilities.find((c) => c.kind === "node")?.targets ?? []).filter(
    (t) => t.detail === "node",
  );
  const roleTags = (capabilities.find((c) => c.kind === "node")?.targets ?? []).filter(
    (t) => t.detail === "roleTag",
  );
  const clusters = capabilities.find((c) => c.kind === "k8sJob")?.targets ?? [];

  const setExecutor = (next: ExecutorRef | undefined) => onPatch({ executor: next });

  return (
    <div className="space-y-3">
      <SelectField
        label="Runs on"
        value={kind}
        options={[
          { value: "inline", label: "Inline (the workflow worker)" },
          { value: "docker", label: "Container on the worker's docker" },
          { value: "k8sJob", label: "Kubernetes Job" },
          { value: "node", label: "Fleet Agents host" },
        ]}
        onChange={(v) => {
          const next = v as ExecutorKind;
          if (next === "inline") return setExecutor(undefined);
          if (next === "docker") return setExecutor({ kind: "docker" });
          if (next === "node") return setExecutor({ kind: "node", roleTag: roleTags[0]?.id ?? "" });
          setExecutor({ kind: "k8sJob", clusterId: clusters[0]?.id ?? "", namespace: "default" });
        }}
      />
      {capability && !capability.available && (
        <p className="text-[11px] text-warn">{capability.reason ?? "Not available in this workspace yet."}</p>
      )}

      {task.executor?.kind === "node" && (
        <>
          <SelectField
            label="Target"
            value={task.executor.roleTag ? `tag:${task.executor.roleTag}` : `node:${task.executor.nodeId ?? ""}`}
            options={[
              ...roleTags.map((t) => ({ value: `tag:${t.id}`, label: `role tag — ${t.name}` })),
              ...nodeTargets.map((t) => ({ value: `node:${t.id}`, label: `host — ${t.name}` })),
            ]}
            placeholder={roleTags.length + nodeTargets.length ? "Select a host or role tag" : "No agent is online"}
            onChange={(v) =>
              setExecutor(
                v.startsWith("tag:")
                  ? { kind: "node", roleTag: v.slice(4) }
                  : { kind: "node", nodeId: v.slice(5) },
              )
            }
          />
          <Field
            label="Working directory"
            value={task.executor.cwd ?? ""}
            hint="Where the command starts on the host. A relative script path resolves against it."
            onChange={(v) =>
              setExecutor({ ...task.executor, kind: "node", cwd: v.trim() || undefined } as ExecutorRef)
            }
          />
          <p className="text-[11px] text-warn">
            Running on a host issues `run-script`, so the workflow needs a second admin&apos;s approval before
            it can run — and editing this script revokes it.
          </p>
        </>
      )}

      {task.executor?.kind === "k8sJob" && (
        <>
          <SelectField
            label="Cluster"
            value={task.executor.clusterId}
            options={clusters.map((c) => ({ value: c.id, label: c.name }))}
            placeholder={clusters.length ? "Select a cluster" : "No cluster registered"}
            onChange={(v) => setExecutor({ ...task.executor, kind: "k8sJob", clusterId: v } as ExecutorRef)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Namespace"
              value={task.executor.namespace ?? "default"}
              onChange={(v) => setExecutor({ ...task.executor, kind: "k8sJob", namespace: v } as ExecutorRef)}
            />
            <Field
              label="Image"
              value={task.executor.image ?? ""}
              onChange={(v) =>
                setExecutor({ ...task.executor, kind: "k8sJob", image: v || undefined } as ExecutorRef)
              }
              hint="Blank = language default"
            />
          </div>
        </>
      )}

      {task.executor?.kind === "docker" && (
        <Field
          label="Image"
          value={task.executor.image ?? ""}
          onChange={(v) => setExecutor({ kind: "docker", image: v || undefined })}
          hint="Blank = node:20-slim / python:3.12-slim for a script task"
        />
      )}

      {kind !== "inline" && (
        <div className="grid grid-cols-3 gap-2">
          <Field
            label="CPU"
            numeric
            value={task.resources?.cpu === undefined ? "" : String(task.resources.cpu)}
            onChange={(v) =>
              onPatch({ resources: { ...task.resources, cpu: v === "" ? undefined : Number(v) || undefined } })
            }
          />
          <Field
            label="Memory MB"
            numeric
            value={task.resources?.memoryMb === undefined ? "" : String(task.resources.memoryMb)}
            onChange={(v) =>
              onPatch({
                resources: { ...task.resources, memoryMb: v === "" ? undefined : Number(v) || undefined },
              })
            }
          />
          <Field
            label="GPU"
            numeric
            value={task.resources?.gpu === undefined ? "" : String(task.resources.gpu)}
            onChange={(v) =>
              onPatch({ resources: { ...task.resources, gpu: v === "" ? undefined : Number(v) || undefined } })
            }
          />
        </div>
      )}
    </div>
  );
}

/** W5 — an image and argv. No shell string: the task is a process. */
function ContainerConfig({
  run,
  onRun,
}: {
  run: Extract<TaskRun, { kind: "container" }>;
  onRun: (run: TaskRun) => void;
}) {
  const list = (v: string): string[] => v.split("\n").map((s) => s.trim()).filter(Boolean);
  return (
    <>
      <Field label="Image" value={run.image} onChange={(v) => onRun({ ...run, image: v })} />
      <TextField
        label="Command"
        mono
        rows="min-h-16"
        value={(run.command ?? []).join("\n")}
        onChange={(v) => onRun({ ...run, command: list(v) })}
        hint="One argument per line. Blank = the image's own entrypoint."
      />
      <TextField
        label="Args"
        mono
        rows="min-h-16"
        value={(run.args ?? []).join("\n")}
        onChange={(v) => onRun({ ...run, args: list(v) })}
        hint="One argument per line"
      />
      <JsonField
        label="Environment"
        value={run.env ?? {}}
        onChange={(env) => onRun({ ...run, env: env as Record<string, string> })}
      />
      <Field
        label="Working directory"
        value={run.workdir ?? ""}
        onChange={(v) => onRun({ ...run, workdir: v || undefined })}
      />
      <SelectField
        label="Stdin"
        value={run.input ?? "none"}
        options={[
          { value: "none", label: "Nothing" },
          { value: "rows-json", label: "Upstream rows as JSON" },
          { value: "rows-ndjson", label: "Upstream rows as NDJSON" },
        ]}
        onChange={(v) => onRun({ ...run, input: (v as "none" | "rows-json" | "rows-ndjson") ?? "none" })}
      />
      <p className="text-[11px] text-fg-subtle">
        Print <code className="font-mono text-muted-foreground">IBRAHIM_RESULT &lt;json&gt;</code> on stdout to set this task&apos;s
        output; otherwise it is the exit code and the log tail.
      </p>
    </>
  );
}

// ── kind editors ────────────────────────────────────────────────────────────

type SourceOption = { id: string; name: string; type: string };

function QueryConfig({
  run,
  sources,
  onRun,
}: {
  run: Extract<TaskRun, { kind: "query" }>;
  sources: SourceOption[];
  onRun: (run: TaskRun) => void;
}) {
  const kind = run.query.kind;
  const allowed = QUERY_SOURCE_TYPES[kind];
  const options = sources.filter((s) => allowed.includes(s.type)).map((s) => ({ value: s.id, label: s.name }));

  const setQuery = (query: WorkflowQuery) => onRun({ ...run, query });

  return (
    <>
      <SelectField
        label="Query kind"
        value={kind}
        options={[
          { value: "sql", label: "SQL" },
          { value: "es", label: "Elasticsearch" },
          { value: "mongo", label: "MongoDB" },
          { value: "http", label: "HTTP" },
        ]}
        onChange={(v) => {
          // switching kind also invalidates the connection: a Mongo source cannot
          // serve a SQL query, so clearing it is the honest default
          const next = v as WorkflowQuery["kind"];
          const query: WorkflowQuery =
            next === "sql"
              ? { kind: "sql", text: "SELECT 1" }
              : next === "es"
                ? { kind: "es", index: "", dsl: { match_all: {} } }
                : next === "mongo"
                  ? { kind: "mongo", collection: "", filter: {} }
                  : { kind: "http", method: "GET", path: "/" };
          onRun({ kind: "query", sourceId: "", query });
        }}
      />
      <SelectField
        label="Connection"
        value={run.sourceId}
        options={options}
        placeholder={options.length ? "Select a connection" : `No ${allowed.join(" / ")} connections yet`}
        onChange={(v) => onRun({ ...run, sourceId: v })}
      />
      {run.query.kind === "sql" && (
        <TextField
          label="SQL"
          mono
          rows="min-h-28"
          value={run.query.text}
          onChange={(v) => setQuery({ kind: "sql", text: v })}
        />
      )}
      {run.query.kind === "es" && (
        <>
          <Field
            label="Index"
            value={run.query.index}
            onChange={(v) => setQuery({ kind: "es", index: v, dsl: (run.query as { dsl?: Record<string, unknown> }).dsl })}
          />
          <JsonField
            label="Query DSL"
            value={(run.query as { dsl?: Record<string, unknown> }).dsl ?? { match_all: {} }}
            onChange={(dsl) => setQuery({ kind: "es", index: (run.query as { index: string }).index, dsl })}
          />
        </>
      )}
      {run.query.kind === "mongo" && (
        <>
          <Field
            label="Collection"
            value={run.query.collection}
            onChange={(v) =>
              setQuery({ kind: "mongo", collection: v, filter: (run.query as { filter?: Record<string, unknown> }).filter })
            }
          />
          <JsonField
            label="Filter"
            value={(run.query as { filter?: Record<string, unknown> }).filter ?? {}}
            onChange={(filter) =>
              setQuery({ kind: "mongo", collection: (run.query as { collection: string }).collection, filter })
            }
          />
        </>
      )}
      {run.query.kind === "http" && (
        <>
          <SelectField
            label="Method"
            mono
            value={run.query.method ?? "GET"}
            options={["GET", "POST", "PUT", "PATCH", "DELETE"]}
            onChange={(v) =>
              setQuery({ kind: "http", method: v as HttpMethod, path: (run.query as { path?: string }).path ?? "/" })
            }
          />
          <Field
            label="Path"
            value={run.query.path ?? "/"}
            onChange={(v) =>
              setQuery({ kind: "http", method: (run.query as { method?: HttpMethod }).method ?? "GET", path: v })
            }
          />
        </>
      )}
    </>
  );
}

/**
 * The host half of "a script on the target", surfaced next to the path instead
 * of only under Placement. It writes `task.executor` — the one field — so a host
 * chosen here and a host chosen there are the same choice, never two.
 *
 * A role tag stays selectable because it is a legitimate target, but it names a
 * SET of hosts: the path picker below can browse an exact host only.
 */
function ScriptHostPicker({
  executor,
  onExecutor,
}: {
  executor: Extract<ExecutorRef, { kind: "node" }> | null;
  onExecutor: (executor: ExecutorRef | undefined) => void;
}) {
  const targets = useExecutors().data?.items.find((c) => c.kind === "node")?.targets ?? [];
  const nodes = targets.filter((t) => t.detail === "node");
  const roleTags = targets.filter((t) => t.detail === "roleTag");

  const value = executor?.roleTag
    ? `tag:${executor.roleTag}`
    : executor?.nodeId
      ? `node:${executor.nodeId}`
      : "";

  return (
    <>
      <SelectField
        label="Fleet Agents host"
        value={value}
        options={[
          ...nodes.map((t) => ({ value: `node:${t.id}`, label: `host — ${t.name}` })),
          ...roleTags.map((t) => ({ value: `tag:${t.id}`, label: `role tag — ${t.name}` })),
        ]}
        placeholder={nodes.length + roleTags.length ? "Select a host" : "No agent is online"}
        onChange={(v) => {
          if (!v) return onExecutor(undefined);
          // cwd survives a host change: it describes the layout, not the box
          const cwd = executor?.cwd;
          onExecutor(
            v.startsWith("tag:")
              ? { kind: "node", roleTag: v.slice(4), cwd }
              : { kind: "node", nodeId: v.slice(5), cwd },
          );
        }}
      />
      {executor && (
        <Field
          label="Working directory"
          value={executor.cwd ?? ""}
          hint="Where the command starts on the host — a relative script path resolves against it."
          onChange={(v) => onExecutor({ ...executor, cwd: v.trim() || undefined })}
        />
      )}
      {executor?.roleTag && (
        <p className="text-[11px] text-fg-subtle">
          A role tag is a set of hosts, so the path cannot be browsed or checked — it must exist on every
          host carrying the tag.
        </p>
      )}
      {executor && (
        <p className="text-[11px] text-warn">
          Running on a host issues `run-script`: a second admin must approve this workflow before it runs,
          and changing the host, path, arguments or prologue revokes that approval.
        </p>
      )}
    </>
  );
}

/**
 * A script task is either code typed here, or a script that already exists on
 * the target. The second is the interesting one: a team with a `jobs/` directory
 * and a virtualenv does not want to paste it into a textarea, and pasting it
 * would fork the copy that their repo still owns.
 */
function ScriptConfig({
  run,
  executor,
  onRun,
  onExecutor,
}: {
  run: Extract<TaskRun, { kind: "script" }>;
  executor: ExecutorRef | undefined;
  onRun: (run: TaskRun) => void;
  /** the same field "Runs on" writes — a host cannot be picked here and there separately */
  onExecutor: (executor: ExecutorRef | undefined) => void;
}) {
  const source = run.source ?? { type: "inline" };
  const prepare = run.prepare ?? { type: "none" };
  const python = run.language === "python";
  const executorKind: ExecutorKind = executor?.kind ?? "inline";
  // only an exact host can be browsed; a role tag is a set, and a container's
  // filesystem does not exist until the task runs
  const node = executor?.kind === "node" ? executor : null;

  return (
    <>
      <SelectField
        label="Language"
        value={run.language}
        options={[
          { value: "nodejs", label: "Node.js" },
          { value: "python", label: "Python" },
        ]}
        onChange={(v) => onRun({ ...run, language: (v as "python" | "nodejs") ?? "nodejs" })}
      />

      <SelectField
        label="Program"
        value={source.type}
        options={[
          { value: "inline", label: "Code written here" },
          { value: "file", label: "A script on the target" },
        ]}
        onChange={(v) =>
          onRun({
            ...run,
            source: v === "file" ? { type: "file", path: "", args: [] } : { type: "inline" },
          })
        }
      />

      {source.type === "inline" ? (
        <TextField
          label="Code"
          mono
          rows="min-h-48"
          value={run.code}
          onChange={(v) => onRun({ ...run, code: v })}
          hint="Reads `rows` (upstream outputs flattened) and `ctx.tasks.<id>` for a specific upstream. For a large upstream use `data.read(ctx.refs.<id>)` / `data.chunks(...)`, and `data.write(rows)` to stream this task's own output out."
        />
      ) : (
        <>
          {/* Placement is filed under "Runs on", but a script that lives ON a host
              cannot be chosen before the host is: the browser has nothing to read
              and the path has nothing to resolve against. So the same executor
              field is offered here, where the decision actually starts. */}
          {(executorKind === "inline" || executorKind === "node") && (
            <ScriptHostPicker executor={node} onExecutor={onExecutor} />
          )}
          {executorKind === "inline" && (
            <p className="text-[11px] text-warn">
              This task still runs inline, where that path does not exist. Pick a host above — or docker or a
              Kubernetes Job under &ldquo;Runs on&rdquo; below.
            </p>
          )}
          <ScriptPathPicker
            nodeId={node?.nodeId}
            cwd={node?.cwd}
            value={source.path}
            onChange={(v) => onRun({ ...run, source: { ...source, path: v } })}
          />
          <Field
            label="Arguments"
            mono
            value={(source.args ?? []).join(" ")}
            hint="Space-separated, quoted individually before the shell sees them."
            onChange={(v) =>
              onRun({ ...run, source: { ...source, args: v.split(" ").filter(Boolean) } })
            }
          />
          <p className="text-[11px] text-fg-subtle">
            The task&apos;s input is written next to the script and its path exported as{" "}
            <code className="font-mono text-muted-foreground">IBRAHIM_INPUT</code> (JSON: <code className="font-mono text-muted-foreground">rows</code>,{" "}
            <code className="font-mono text-muted-foreground">ctx</code>). To hand a value downstream, print{" "}
            <code className="font-mono text-muted-foreground">IBRAHIM_RESULT {"<json>"}</code> on a line of its own — without it the
            task output is null and stdout is just logs.
          </p>
        </>
      )}

      <SelectField
        label="Before running"
        value={prepare.type}
        options={[
          { value: "none", label: "Nothing" },
          { value: "venv", label: "Activate a virtualenv" },
          { value: "command", label: "Run a command" },
        ]}
        onChange={(v) =>
          onRun({
            ...run,
            prepare:
              v === "venv"
                ? { type: "venv", path: "" }
                : v === "command"
                  ? { type: "command", run: "" }
                  : { type: "none" },
          })
        }
      />
      {prepare.type === "venv" && (
        <Field
          label="Virtualenv path"
          value={prepare.path}
          hint={
            python
              ? "The directory holding bin/activate. Sourced first, so python3 and the packages are the venv's."
              : "A virtualenv only puts python on PATH — for a Node task you probably want a command instead."
          }
          onChange={(v) => onRun({ ...run, prepare: { type: "venv", path: v } })}
        />
      )}
      {prepare.type === "command" && (
        <Field
          label="Command"
          mono
          value={prepare.run}
          hint="Raw shell, run in the same shell as the script, so its exports carry over. e.g. `. /etc/profile.d/nvm.sh && nvm use 20`"
          onChange={(v) => onRun({ ...run, prepare: { type: "command", run: v } })}
        />
      )}
    </>
  );
}

/**
 * WORKFLOW_DAG W3 — the large-data escape hatch. Running the SQL inside the
 * source and keeping the result there moves zero bytes through Ibrahim; the
 * dataset mode streams it to object storage instead. Both beat pulling a large
 * join through a worker, which is what a `query` task would do.
 */
function SqlExecConfig({
  run,
  sources,
  onRun,
}: {
  run: Extract<TaskRun, { kind: "sql_exec" }>;
  sources: SourceOption[];
  onRun: (run: TaskRun) => void;
}) {
  const allowed = QUERY_SOURCE_TYPES.sql;
  const options = sources.filter((s) => allowed.includes(s.type)).map((s) => ({ value: s.id, label: s.name }));
  const quoted = /'[^']*\{\{[^}]*\}\}[^']*'/.test(run.sql);

  return (
    <>
      <SelectField
        label="Connection"
        value={run.sourceId}
        options={options}
        placeholder={options.length ? "Select a connection" : "No postgresql / mysql connections yet"}
        onChange={(v) => onRun({ ...run, sourceId: v })}
      />
      <TextField
        label="SQL"
        mono
        rows="min-h-32"
        value={run.sql}
        onChange={(v) => onRun({ ...run, sql: v })}
        hint="One INSERT, UPDATE or DELETE. Write each {{ctx.input.name}} without quotes — the value is bound as a parameter, never pasted into the statement."
      />
      {quoted && (
        <p className="text-[11px] text-warn">
          A reference is inside quotes. Remove the quotes around it, or saving is rejected.
        </p>
      )}
      <p className="text-[11px] text-warn">
        Changing rows in a data source needs the admin role — saving this workflow as an editor is rejected.
      </p>
    </>
  );
}

function SqlTransformConfig({
  run,
  sources,
  onRun,
}: {
  run: Extract<TaskRun, { kind: "sql_transform" }>;
  sources: SourceOption[];
  onRun: (run: TaskRun) => void;
}) {
  const allowed = QUERY_SOURCE_TYPES.sql;
  const options = sources.filter((s) => allowed.includes(s.type)).map((s) => ({ value: s.id, label: s.name }));
  const materialize = run.materialize;
  const setMaterialize = (next: SqlMaterialize) => onRun({ ...run, materialize: next });

  return (
    <>
      <SelectField
        label="Connection"
        value={run.sourceId}
        options={options}
        placeholder={options.length ? "Select a connection" : "No postgresql / mysql connections yet"}
        onChange={(v) => onRun({ ...run, sourceId: v })}
      />
      <TextField
        label="SQL"
        mono
        rows="min-h-32"
        value={run.sql}
        onChange={(v) => onRun({ ...run, sql: v })}
        hint="A single SELECT (or WITH …). The destination below is the only write."
      />
      <SelectField
        label="Result goes to"
        value={materialize.type}
        options={[
          { value: "dataset", label: "A dataset in object storage" },
          { value: "table", label: "A table in the source database" },
        ]}
        onChange={(v) =>
          setMaterialize(
            v === "table"
              ? { type: "table", table: "", mode: "replace" }
              : { type: "dataset", batchRows: 5000 },
          )
        }
      />
      {materialize.type === "table" ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Schema"
              value={materialize.schema ?? ""}
              onChange={(v) => setMaterialize({ ...materialize, schema: v || undefined })}
              hint="Blank = the connection's own"
            />
            <Field
              label="Table"
              value={materialize.table}
              onChange={(v) => setMaterialize({ ...materialize, table: v })}
            />
          </div>
          <SelectField
            label="Write mode"
            value={materialize.mode}
            options={[
              { value: "replace", label: "Replace (drop + create)" },
              { value: "append", label: "Append (insert into)" },
            ]}
            onChange={(v) =>
              setMaterialize({ ...materialize, mode: (v as "replace" | "append") ?? "replace" })
            }
          />
          <p className="text-[11px] text-warn">
            Writing back to a data source needs the admin role — saving this workflow as an editor is
            rejected.
          </p>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Batch rows"
            numeric
            value={String(materialize.batchRows ?? 5000)}
            onChange={(v) =>
              setMaterialize({ ...materialize, batchRows: Math.max(100, Number(v) || 5000) })
            }
            hint="Rows per write — the memory ceiling"
          />
          <Field
            label="Max rows"
            numeric
            value={materialize.maxRows === undefined ? "" : String(materialize.maxRows)}
            onChange={(v) =>
              setMaterialize({ ...materialize, maxRows: v === "" ? undefined : Math.max(1, Number(v) || 0) })
            }
            hint="Blank = no cap"
          />
        </div>
      )}
    </>
  );
}

function ActionConfig({
  action,
  sources,
  onAction,
}: {
  action: WorkflowAction;
  sources: SourceOption[];
  onAction: (action: WorkflowAction) => void;
}) {
  const allowed = ACTION_SOURCE_TYPES[action.type];
  const options = (allowed ? sources.filter((s) => allowed.includes(s.type)) : []).map((s) => ({
    value: s.id,
    label: s.name,
  }));
  const nodes = useInfraNodes().data?.items ?? [];
  // same eligibility the assistant applies — provider-backed with a chat API
  const providerMeta = new Map((useModelProviders().data?.items ?? []).map((p) => [p.kind, p]));
  const chatModels = (useModels().data?.items ?? []).filter(
    (m) => m.source.kind === "provider" && (providerMeta.get(m.source.provider)?.supportsChat ?? false),
  );
  // PLAN_12 D6 — the digest names a dashboard, so the picker lists them
  const dashboards = useDashboards().data?.items ?? [];

  return (
    <>
      <SelectField
        label="Action type"
        value={action.type}
        options={ACTION_TYPES.map((t) => ({ value: t, label: t }))}
        onChange={(v) => onAction(blankAction(v as WorkflowAction["type"]))}
      />

      {allowed && (
        <SelectField
          label="Connection"
          value={"sourceId" in action ? action.sourceId : ""}
          options={options}
          placeholder={options.length ? "Select a connection" : `No ${allowed.join(" / ")} connections yet`}
          onChange={(v) => onAction({ ...action, sourceId: v } as WorkflowAction)}
        />
      )}

      {action.type === "slack" && (
        <>
          <Field label="Channel" value={action.channel} onChange={(v) => onAction({ ...action, channel: v })} />
          <TextField
            label="Message"
            value={action.template}
            onChange={(v) => onAction({ ...action, template: v })}
            hint="Templates: {{rows.length}}, {{output}}, {{workflow.name}}"
          />
        </>
      )}

      {action.type === "email" && (
        <>
          <Field
            label="To"
            value={action.to.join(", ")}
            onChange={(v) => onAction({ ...action, to: v.split(",").map((s) => s.trim()).filter(Boolean) })}
          />
          <Field label="Subject" value={action.subject} onChange={(v) => onAction({ ...action, subject: v })} />
          <TextField label="Body" value={action.template} onChange={(v) => onAction({ ...action, template: v })} />
        </>
      )}

      {action.type === "telegram" && (
        <TextField label="Message" value={action.template} onChange={(v) => onAction({ ...action, template: v })} />
      )}

      {action.type === "webhook" && (
        <>
          <SelectField
            label="Method"
            mono
            value={action.method ?? "POST"}
            options={["GET", "POST", "PUT", "PATCH", "DELETE"]}
            onChange={(v) => onAction({ ...action, method: v as HttpMethod })}
          />
          <Field label="URL" value={action.url} onChange={(v) => onAction({ ...action, url: v })} />
          <JsonField
            label="Headers"
            hint="Stored with the workflow in plain text — anyone who can read this workflow can read them."
            value={action.headers ?? {}}
            onChange={(h) =>
              onAction({
                ...action,
                headers: Object.fromEntries(Object.entries(h).map(([k, v]) => [k, String(v)])),
              })
            }
          />
          <TextField
            label="Body template"
            mono
            value={action.bodyTemplate ?? ""}
            onChange={(v) => onAction({ ...action, bodyTemplate: v })}
          />
        </>
      )}

      {action.type === "index" && (
        <Field label="Index" value={action.index} onChange={(v) => onAction({ ...action, index: v })} />
      )}

      {action.type === "node-command" && (
        <>
          <SelectField
            label="Node"
            value={action.nodeId}
            options={nodes.map((n) => ({ value: n.id, label: n.name || n.id }))}
            placeholder={nodes.length ? "Select a node" : "No enrolled nodes yet"}
            onChange={(v) => onAction({ ...action, nodeId: v })}
          />
          <SelectField
            label="Command"
            mono
            value={action.action}
            options={WORKFLOW_NODE_COMMAND_ACTIONS.map((a) => ({ value: a, label: a }))}
            onChange={(v) => onAction({ ...action, action: v as typeof action.action })}
          />
          {DUAL_CONTROL_ACTIONS.includes(action.action) && (
            <p className="text-[11px] text-warn">
              Dual control: this command needs a per-node opt-in and a second approver, so the run
              queues it and waits rather than executing.
            </p>
          )}
          <JsonField
            label="Params"
            value={action.params ?? {}}
            onChange={(params) => onAction({ ...action, params })}
          />
          <Field
            label="Timeout (ms)"
            numeric
            value={action.timeoutMs === undefined ? "" : String(action.timeoutMs)}
            hint="Blank uses the node default. 1000–600000."
            onChange={(v) =>
              onAction({ ...action, timeoutMs: v.trim() ? Number(v) || undefined : undefined })
            }
          />
          <p className="text-[11px] text-fg-subtle">
            Delivery is queued and signed, not ran — the agent&apos;s result lands on the command row.
            The per-node allowlist and the workspace kill-switch still apply at issue time.
          </p>
        </>
      )}

      {action.type === "k8s" && (
        <>
          <Field label="Cluster id" value={action.targetId} onChange={(v) => onAction({ ...action, targetId: v })} />
          <Field
            label="Operation"
            value={action.operation}
            onChange={(v) => onAction({ ...action, operation: v })}
          />
          <JsonField
            label="Payload"
            value={action.payload ?? {}}
            onChange={(payload) => onAction({ ...action, payload })}
          />
        </>
      )}

      {action.type === "support" && (
        <>
          <SelectField
            label="Operation"
            value={action.op}
            options={SUPPORT_ACTION_OPS.filter(
              (op) => !LEGACY_SUPPORT_OPS.includes(op) || action.op === op,
            ).map((op) => ({ value: op, label: SUPPORT_OP_LABEL[op] }))}
            onChange={(v) => onAction({ ...action, op: (v as SupportActionOp) ?? "add_note" })}
          />
          <Field
            label="Case"
            value={action.caseId}
            hint="A case id or SUP-n key. On a support trigger, {{ctx.caseId}} is the case that fired the run."
            onChange={(v) => onAction({ ...action, caseId: v })}
          />
          {action.op === "assign" && (
            <Field
              label="Assignee id"
              value={action.assigneeId ?? ""}
              hint="Workspace member id to assign the case to."
              onChange={(v) => onAction({ ...action, assigneeId: v || undefined })}
            />
          )}
          {action.op === "set_status" && (
            <SelectField
              label="Status"
              value={action.status ?? "investigating"}
              options={[
                "new",
                "triaged",
                "assigned",
                "investigating",
                "waiting_customer",
                "waiting_engineering",
                "waiting_approval",
                "resolved",
                "closed",
                "cancelled",
              ]}
              onChange={(v) => onAction({ ...action, status: v ?? "investigating" })}
            />
          )}
          {(action.op === "set_priority" || action.op === "create_task") && (
            <SelectField
              label="Priority"
              value={action.priority ?? "P3"}
              options={["P1", "P2", "P3", "P4"]}
              onChange={(v) => onAction({ ...action, priority: v ?? "P3" })}
            />
          )}
          {(action.op === "add_note" || action.op === "reply" || action.op === "create_task") && (
            <TextField
              label={action.op === "create_task" ? "Task title" : action.op === "reply" ? "Reply" : "Note"}
              value={action.template ?? ""}
              onChange={(v) => onAction({ ...action, template: v })}
              hint="Templates: {{ctx.title}}, {{ctx.priority}}, {{ctx.caseKey}}, {{workflow.name}}"
            />
          )}
          {action.op === "reply" && (
            <p className="text-[11px] text-fg-subtle">
              Delivered through the case&apos;s most recent channel conversation — the same door the
              customer used. Fails cleanly when the case has none.
            </p>
          )}
          {(action.op === "ai_triage" || action.op === "ai_summarize") && (
            <p className="text-[11px] text-warn">
              Deprecated — the same analysis, without a model choice. Switch this task to the
              &quot;support_ai&quot; action type.
            </p>
          )}
        </>
      )}

      {action.type === "loadtest" && <LoadTestActionFields action={action} onAction={onAction} />}

      {action.type === "report" && (
        <>
          <SelectField
            label="Dashboard"
            value={action.dashboardId}
            options={dashboards.map((d) => ({ value: d.id, label: d.name }))}
            placeholder={dashboards.length ? "Select a dashboard" : "No dashboards yet"}
            onChange={(v) => onAction({ ...action, dashboardId: v ?? "" })}
          />
          <div className="space-y-1.5">
            <p className={lblCls}>Send to</p>
            <div className="flex flex-wrap gap-1.5">
              {sources
                .filter((s) => NOTIFICATION_SOURCE_TYPES.includes(s.type))
                .map((s) => {
                  const on = action.channels.some((c) => c.sourceId === s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        onAction({
                          ...action,
                          channels: on
                            ? action.channels.filter((c) => c.sourceId !== s.id)
                            : [...action.channels, { sourceId: s.id }],
                        })
                      }
                      aria-pressed={on}
                      className={cn(
                        "rounded-md border px-2 py-1 text-xs transition-colors duration-200",
                        on
                          ? "border-primary bg-elev-3 text-foreground"
                          : "border-border bg-elev-2 text-muted-foreground hover:border-border-strong hover:text-foreground",
                      )}
                    >
                      {s.name}
                    </button>
                  );
                })}
            </div>
          </div>
          <Field
            label="Subject"
            value={action.subject}
            onChange={(v) => onAction({ ...action, subject: v })}
          />
          <TextField
            label="Intro"
            value={action.template}
            hint="Prepended to the numbers. The panel values and a link to the dashboard follow."
            onChange={(v) => onAction({ ...action, template: v })}
          />
          <p className="text-[11px] text-fg-subtle">
            The dashboard&apos;s KPI and gauge panels are run when this fires and their values are sent
            inline — there is no attachment, because nothing renders a document server-side. It runs as the
            workflow&apos;s author with the dataset policies they hold today, so a digest can never mail
            somebody rows its author could not open.
          </p>
        </>
      )}

      {action.type === "tracker" && (
        <>
          <SelectField
            label="Operation"
            value={action.op}
            options={TRACKER_ACTION_OPS.map((op) => ({ value: op, label: TRACKER_OP_LABEL[op] }))}
            onChange={(v) => onAction({ ...action, op: (v as TrackerActionOp) ?? "create" })}
          />
          <Field
            label="Case"
            value={action.caseId}
            hint="A case id or SUP-n key. On a support trigger, {{ctx.caseId}} is the case that fired the run."
            onChange={(v) => onAction({ ...action, caseId: v })}
          />
          <SelectField
            label="Tracker"
            value={action.sourceId}
            options={[
              // comment and set_status may act on whatever is linked; the others need to know where
              ...(action.op === "comment" || action.op === "set_status" ? [{ value: "", label: "Every record linked to the case" }] : []),
              ...sources
                .filter((s) => (action.op === "publish_postmortem" ? s.type === "notion" : TRACKER_SOURCE_TYPES.includes(s.type)))
                .map((s) => ({ value: s.id, label: s.name })),
            ]}
            placeholder={action.op === "publish_postmortem" ? "Select a Notion connection" : "Select a tracker"}
            onChange={(v) => onAction({ ...action, sourceId: v ?? "" })}
          />
          {action.op === "set_status" && (
            <Field
              label="Status in the tracker"
              value={action.status ?? ""}
              hint="The tracker's own status, by name — e.g. In Progress. A record that has no such status is skipped and the case timeline says so."
              onChange={(v) => onAction({ ...action, status: v || undefined })}
            />
          )}
          {action.op !== "set_status" && action.op !== "publish_postmortem" && (
            <TextField
              label={action.op === "comment" ? "Comment" : action.op === "link" ? "Record to link" : "Title"}
              value={action.template ?? ""}
              onChange={(v) => onAction({ ...action, template: v })}
              hint={
                action.op === "link"
                  ? "A key, id or link — or a template that renders one."
                  : action.op === "create"
                    ? "Blank uses the case title. Templates: {{ctx.title}}, {{ctx.caseKey}}"
                    : "Templates: {{ctx.title}}, {{ctx.priority}}, {{ctx.caseKey}}, {{workflow.name}}"
              }
            />
          )}
          <p className="text-[11px] text-fg-subtle">{TRACKER_OP_NOTE[action.op]}</p>
        </>
      )}

      {action.type === "support_ai" && (
        <>
          <SelectField
            label="Analysis"
            value={action.op}
            options={SUPPORT_AI_ACTION_OPS.map((op) => ({ value: op, label: SUPPORT_AI_OP_LABEL[op] }))}
            onChange={(v) => onAction({ ...action, op: (v as SupportAiActionOp) ?? "triage" })}
          />
          <Field
            label="Case"
            value={action.caseId}
            hint="A case id or SUP-n key. On a support trigger, {{ctx.caseId}} is the case that fired the run."
            onChange={(v) => onAction({ ...action, caseId: v })}
          />
          <SelectField
            label="Model"
            value={action.modelId ?? ""}
            options={[
              { value: "", label: "Use the support default" },
              ...chatModels.map((m) => ({ value: m.id, label: m.name })),
            ]}
            onChange={(v) => onAction({ ...action, modelId: v || undefined })}
          />
          <p className="text-[11px] text-fg-subtle">
            {SUPPORT_AI_OP_NOTE[action.op]} Leave the model on the default and it follows{" "}
            <Link href="/settings?tab=support" className="text-primary hover:underline">
              Support settings
            </Link>
            , which falls back to the assistant default.
          </p>
        </>
      )}
    </>
  );
}

/**
 * K6_TESTING L3 — the test to run and whether the task waits for its verdict.
 * A component of its own so the test list is only fetched when this action is
 * the one being edited.
 */
function LoadTestActionFields({
  action,
  onAction,
}: {
  action: Extract<WorkflowAction, { type: "loadtest" }>;
  onAction: (action: WorkflowAction) => void;
}) {
  const tests = useLoadTests({ limit: 100 }).data?.items ?? [];
  const picked = tests.find((t) => t.id === action.testId);
  const production = picked?.definition.environment === "production";
  const wait = action.wait !== false;
  const check = (label: string, checked: boolean, onChange: (next: boolean) => void) => (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <input type="checkbox" className="size-3.5 cursor-pointer rounded accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
  return (
    <>
      <SelectField
        label="Performance test"
        value={action.testId}
        options={tests.map((t) => ({ value: t.id, label: t.name }))}
        placeholder={tests.length ? "Select a test" : "No performance tests yet"}
        onChange={(v) => onAction({ ...action, testId: v ?? "" })}
      />
      {check("Wait for the result, and fail this task when a threshold is crossed", wait, (next) =>
        onAction({ ...action, wait: next, failOnRegression: next ? action.failOnRegression : false }),
      )}
      {wait &&
        check("Also fail when it is slower than the test's baseline", action.failOnRegression === true, (next) =>
          onAction({ ...action, failOnRegression: next }),
        )}
      {production &&
        check("This test targets production — generate real traffic there", action.confirmProduction === true, (next) =>
          onAction({ ...action, confirmProduction: next }),
        )}
      <p className="text-[11px] text-fg-subtle">
        Runs as this workflow&apos;s author, under the same limits and approved-target rule as the Run button. With a schedule
        trigger this is a scheduled test. {wait ? "The task holds a worker for as long as the test runs." : "The task ends as soon as the run is queued; its result is on the run page."}{" "}
        A dry run starts nothing.
      </p>
    </>
  );
}

function blankAction(type: WorkflowAction["type"]): WorkflowAction {
  switch (type) {
    case "slack":
      return { type: "slack", sourceId: "", channel: "", template: "" };
    case "email":
      return { type: "email", sourceId: "", to: [], subject: "", template: "" };
    case "telegram":
      return { type: "telegram", sourceId: "", template: "" };
    case "index":
      return { type: "index", sourceId: "", index: "" };
    case "k8s":
      return { type: "k8s", targetId: "", operation: "", payload: {} };
    case "node-command":
      // service-status is the one read-only default: allowed on every enrolled
      // node without a policy row, so a blank action cannot be an armed one
      return { type: "node-command", nodeId: "", action: "service-status", params: {} };
    case "support":
      return { type: "support", op: "add_note", caseId: "{{ctx.caseId}}", template: "" };
    case "support_ai":
      return { type: "support_ai", op: "triage", caseId: "{{ctx.caseId}}" };
    case "tracker":
      return { type: "tracker", op: "create", caseId: "{{ctx.caseId}}", sourceId: "", template: "" };
    case "report":
      return { type: "report", dashboardId: "", channels: [], subject: "{{workflow.name}}", template: "" };
    case "loadtest":
      return { type: "loadtest", testId: "", wait: true, failOnRegression: false, confirmProduction: false };
    case "webhook":
    default:
      return { type: "webhook", url: "", method: "POST", bodyTemplate: "" };
  }
}

// ── field helpers ───────────────────────────────────────────────────────────

const lblCls = "text-xs font-normal text-muted-foreground";
const hintCls = "text-[11px] text-fg-subtle";

/** Section break inside the inspector: hairline, then title left / meta right. */
function InspectorSection({ title, meta }: { title: ReactNode; meta?: ReactNode }) {
  return <PanelHeader title={title} meta={meta} className="border-t border-border pt-4" />;
}

/** On/off switch as a small segmented button — on = elev-3 fill, off = subtle. */
function OnOffButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-pressed={on}
      className={cn(
        "h-6 shrink-0 px-2 text-[11px]",
        on ? "border-border-strong bg-elev-3 text-foreground" : "text-fg-subtle",
      )}
      onClick={onClick}
    >
      {on ? "On" : "Off"}
    </Button>
  );
}

function Field({
  label,
  value,
  onChange,
  hint,
  mono,
  numeric,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  /** code-shaped value (ids, paths, expressions) — set in the code face */
  mono?: boolean;
  /** a number — tabular figures, not the code face */
  numeric?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label className={lblCls}>{label}</Label>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("h-8 text-xs", mono && "font-mono", numeric && "tabular-nums")}
      />
      {hint && <p className={hintCls}>{hint}</p>}
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
  hint,
  mono,
  rows,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  mono?: boolean;
  rows?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className={lblCls}>{label}</Label>
      <Textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("text-xs", mono && "font-mono leading-5", rows ?? "min-h-20")}
      />
      {hint && <p className={hintCls}>{hint}</p>}
    </div>
  );
}

/** JSON editor that keeps the last parseable value — typing must not wipe the field. */
function JsonField({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className={lblCls}>{label}</Label>
      <Textarea
        defaultValue={JSON.stringify(value, null, 2)}
        onChange={(e) => {
          try {
            const parsed = JSON.parse(e.target.value);
            if (parsed && typeof parsed === "object") onChange(parsed as Record<string, unknown>);
          } catch {
            // mid-typing JSON is invalid most of the time; keep the last good value
          }
        }}
        className="min-h-24 font-mono text-xs leading-5"
      />
      {hint && <p className={hintCls}>{hint}</p>}
    </div>
  );
}

type SelectOption = string | { value: string; label: string };

function SelectField({
  label,
  value,
  options,
  onChange,
  mono,
  placeholder,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (v: string) => void;
  mono?: boolean;
  placeholder?: string;
}) {
  const opts = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  return (
    <div className="space-y-1.5">
      <Label className={lblCls}>{label}</Label>
      {/* @base-ui Select passes null when cleared — never forward it as a value */}
      <Select value={value} onValueChange={(v) => onChange(v ?? "")}>
        <SelectTrigger className={cn("h-8 w-full text-xs", mono && "tabular-nums")}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {opts.map((o) => (
            <SelectItem key={o.value} value={o.value} className={cn("text-xs", mono && "tabular-nums")}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
