// WORKFLOW_DAG W1 — graph maths shared by the builder, the canvas layout and the
// run view. The backend runs the authoritative version of these checks; this copy
// exists so the builder can answer "is this a valid graph, and what runs together"
// without a round trip on every keystroke.

import type { TaskSpec } from "@/lib/api/endpoints/workflows";

/**
 * Topological levels: level N runs once level N-1 finished, and everything inside
 * one level runs in parallel. Tasks stuck in a cycle are appended as a final
 * level rather than dropped — a broken graph must still be visible.
 */
export function levelsOf(tasks: TaskSpec[]): string[][] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const remaining = new Map(
    tasks.map((t) => [t.id, t.needs.filter((n) => byId.has(n) && n !== t.id).length]),
  );
  const dependents = new Map<string, string[]>();
  for (const t of tasks) {
    for (const need of t.needs) {
      if (!byId.has(need) || need === t.id) continue;
      dependents.set(need, [...(dependents.get(need) ?? []), t.id]);
    }
  }

  const levels: string[][] = [];
  const done = new Set<string>();
  let frontier = tasks.filter((t) => (remaining.get(t.id) ?? 0) === 0).map((t) => t.id);
  while (frontier.length > 0) {
    levels.push(frontier);
    const next: string[] = [];
    for (const id of frontier) {
      done.add(id);
      for (const dep of dependents.get(id) ?? []) {
        const left = (remaining.get(dep) ?? 0) - 1;
        remaining.set(dep, left);
        if (left === 0 && !done.has(dep)) next.push(dep);
      }
    }
    frontier = [...new Set(next)];
  }

  const stranded = tasks.filter((t) => !done.has(t.id)).map((t) => t.id);
  if (stranded.length > 0) levels.push(stranded);
  return levels;
}

/** True when every task settled — i.e. the graph is acyclic. */
export function hasCycle(tasks: TaskSpec[]): boolean {
  const settled = levelsOf(tasks).flat();
  return settled.length !== new Set(tasks.map((t) => t.id)).size;
}

/** Client-side mirror of the API's structural rules. Returns human-readable issues. */
export function validateTasks(tasks: TaskSpec[]): string[] {
  const issues: string[] = [];
  if (tasks.length === 0) return ["Add at least one task."];

  const ids = new Set<string>();
  for (const t of tasks) {
    if (ids.has(t.id)) issues.push(`Duplicate task id "${t.id}".`);
    ids.add(t.id);
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(t.id)) {
      issues.push(`Task id "${t.id}" must be 1-64 characters of letters, digits, "-" or "_".`);
    }
    if (!t.name.trim()) issues.push(`Task "${t.id}" needs a name.`);
  }
  for (const t of tasks) {
    for (const need of t.needs) {
      if (need === t.id) issues.push(`Task "${t.id}" depends on itself.`);
      else if (!ids.has(need)) issues.push(`Task "${t.id}" depends on unknown task "${need}".`);
    }
    // reference checks the API would reject anyway — caught here with a clearer message
    if (t.run.kind === "dataset_read" && !t.run.datasetId) {
      issues.push(`Task "${t.id}" needs a dataset.`);
    }
    if (t.run.kind === "validation") {
      if (t.needs.length === 0 && !t.run.inputTaskId) {
        issues.push(`Validation task "${t.id}" needs an upstream task or explicit input.`);
      }
      if (t.run.inputTaskId && !ids.has(t.run.inputTaskId)) {
        issues.push(`Validation task "${t.id}" reads unknown task "${t.run.inputTaskId}".`);
      }
      if (t.run.rules.length === 0) issues.push(`Validation task "${t.id}" needs at least one rule.`);
      for (const rule of t.run.rules) {
        if ("field" in rule && !rule.field.trim()) {
          issues.push(`Validation task "${t.id}" has a ${rule.type} rule with no field.`);
        }
        if (rule.type === "regex" && !rule.pattern.trim()) {
          issues.push(`Validation task "${t.id}" has a regex rule with no pattern.`);
        }
      }
    }
    if (t.run.kind === "dataset_write") {
      if (!t.run.label.trim()) issues.push(`Task "${t.id}" needs a dataset label.`);
      if (t.needs.length === 0 && !t.run.inputTaskId) {
        issues.push(`Task "${t.id}" needs an upstream task to write.`);
      }
      if (t.run.inputTaskId && !ids.has(t.run.inputTaskId)) {
        issues.push(`Task "${t.id}" writes unknown task "${t.run.inputTaskId}".`);
      }
    }
    if (t.run.kind === "query" && !t.run.sourceId) issues.push(`Task "${t.id}" needs a connection.`);
    if (t.run.kind === "saved-search" && !t.run.savedSearchId) {
      issues.push(`Task "${t.id}" needs a saved search.`);
    }
    if (t.run.kind === "script") {
      const source = t.run.source ?? { type: "inline" };
      if (source.type === "file") {
        if (!source.path.trim()) issues.push(`Task "${t.id}" needs a script path.`);
        // there is no filesystem inline, so a path there would never be found
        if ((t.executor?.kind ?? "inline") === "inline") {
          issues.push(`Task "${t.id}" runs a script from a path — set "Runs on" to a host, docker or a k8s Job.`);
        }
      } else if (!t.run.code.trim()) {
        issues.push(`Task "${t.id}" has no code.`);
      }
      const prepare = t.run.prepare;
      if (prepare?.type === "venv" && !prepare.path.trim()) {
        issues.push(`Task "${t.id}" needs a virtualenv path.`);
      }
      if (prepare?.type === "command" && !prepare.run.trim()) {
        issues.push(`Task "${t.id}" needs a command to run first.`);
      }
    }
    if (t.run.kind === "sql_exec") {
      if (!t.run.sourceId) issues.push(`Task "${t.id}" needs a connection.`);
      if (!t.run.sql.trim()) issues.push(`Task "${t.id}" needs a statement.`);
    }
    if (t.run.kind === "sql_transform") {
      if (!t.run.sourceId) issues.push(`Task "${t.id}" needs a connection.`);
      if (t.run.materialize.type === "table" && !t.run.materialize.table.trim()) {
        issues.push(`Task "${t.id}" needs a destination table.`);
      }
    }
    if (t.run.kind === "spark") {
      if (!t.run.provider) issues.push(`Spark task "${t.id}" needs a provider.`);
      const input = t.run.input;
      if (input.type === "dataset" && !input.datasetId) {
        issues.push(`Spark task "${t.id}" needs an input dataset.`);
      }
      if (input.type === "object_uri" && !input.uri.trim()) {
        issues.push(`Spark task "${t.id}" needs an input URI.`);
      }
      if (input.type === "upstream_ref") {
        if (!input.taskId) issues.push(`Spark task "${t.id}" needs an upstream task output.`);
        else if (!ids.has(input.taskId)) issues.push(`Spark task "${t.id}" reads unknown task "${input.taskId}".`);
        else if (!t.needs.includes(input.taskId)) {
          issues.push(`Spark task "${t.id}" reads "${input.taskId}" but does not depend on it.`);
        }
      }
      if (input.type === "sql_query") {
        if (!input.sourceId) issues.push(`Spark task "${t.id}" needs a SQL connection.`);
        if (!input.query.trim()) issues.push(`Spark task "${t.id}" needs an input SQL query.`);
      }
      if (input.type === "api_export") {
        if (!input.sourceId) issues.push(`Spark task "${t.id}" needs an API connection.`);
        if (!input.path.trim()) issues.push(`Spark task "${t.id}" needs an API path.`);
      }
      if (t.run.application === "sql") {
        if (!(t.run.code ?? "").trim()) issues.push(`Spark task "${t.id}" needs SQL.`);
      } else {
        if (!(t.run.mainFile ?? "").trim()) issues.push(`Spark task "${t.id}" needs an application file URI.`);
        if (t.run.application === "jar" && !(t.run.mainClass ?? "").trim()) {
          issues.push(`Spark task "${t.id}" needs a main class.`);
        }
      }
      if (t.executor && t.executor.kind !== "inline") {
        issues.push(`Spark task "${t.id}" is submitted by the platform — clear its placement.`);
      }
      const output = t.run.output;
      if (output.type === "dataset_version" && !output.datasetId && !(output.label ?? "").trim()) {
        issues.push(`Spark task "${t.id}" needs a dataset label or parent dataset.`);
      }
      if (output.type === "object_uri" && !output.uri.trim()) {
        issues.push(`Spark task "${t.id}" needs an output URI.`);
      }
      if (output.type === "sql_table") {
        if (!output.sourceId) issues.push(`Spark task "${t.id}" needs an output SQL connection.`);
        if (!output.table.trim()) issues.push(`Spark task "${t.id}" needs an output table.`);
      }
      if (output.type === "model_feature_set" && !output.name.trim()) {
        issues.push(`Spark task "${t.id}" needs a feature set name.`);
      }
      if (output.type === "batch_prediction" && !output.modelId.trim()) {
        issues.push(`Spark task "${t.id}" needs a model id for batch prediction output.`);
      }
    }
    if (t.run.kind === "container" && !t.run.image.trim()) issues.push(`Task "${t.id}" needs an image.`);
    // W6 — a sensor whose budget is shorter than one poke checks exactly once,
    // which is a config bug that otherwise only surfaces as a mysterious failure
    if (t.run.kind === "sensor") {
      if (t.run.timeoutSeconds < t.run.pokeSeconds) {
        issues.push(`Sensor "${t.id}" gives up before its second poke — raise the budget or poke sooner.`);
      }
      const check = t.run.check;
      if (check.type === "dataset" && !check.uri.trim()) issues.push(`Sensor "${t.id}" needs an object URI.`);
      if (check.type === "http" && !check.url.trim()) issues.push(`Sensor "${t.id}" needs a URL.`);
      if (check.type === "query" && !check.sourceId) issues.push(`Sensor "${t.id}" needs a connection.`);
      if (check.type === "workflow" && !check.workflowId) issues.push(`Sensor "${t.id}" needs an upstream workflow.`);
    }
    if (t.run.kind === "model") {
      if (!t.run.prompt.trim()) issues.push(`Task "${t.id}" needs a prompt.`);
      // it holds the provider credential, so it stays on the platform
      if (t.executor && t.executor.kind !== "inline") {
        issues.push(`Task "${t.id}" calls a model and always runs on the platform — clear its placement.`);
      }
    }
    if (t.run.kind === "subworkflow" && !t.run.workflowId) {
      issues.push(`Task "${t.id}" needs a workflow to call.`);
    }
    // a sensor or subworkflow reads platform state — shipping one to a host would
    // mean shipping platform credentials with it
    if ((t.run.kind === "sensor" || t.run.kind === "subworkflow") && t.executor && t.executor.kind !== "inline") {
      issues.push(`Task "${t.id}" is a ${t.run.kind} and always runs inline — clear its placement.`);
    }
    // W4 — a mapped task fans out over an UPSTREAM: mapping over a task it does
    // not wait for reads whatever happened to be there, which is a race
    if (t.mapOver) {
      const from = t.mapOver.from ?? (t.needs.length === 1 ? t.needs[0] : undefined);
      if (!from) issues.push(`Task "${t.id}" fans out but has no single upstream — pick where the items come from.`);
      else if (!t.needs.includes(from)) issues.push(`Task "${t.id}" fans out over "${from}" but does not depend on it.`);
    }
    // W5 — placement the API would reject anyway, caught here with a clearer message
    if (t.executor?.kind === "node") {
      if (!t.executor.nodeId && !t.executor.roleTag) issues.push(`Task "${t.id}" needs a host or role tag.`);
      if (t.run.kind !== "script") issues.push(`Task "${t.id}" targets a host but is not a script task.`);
    }
    if (t.executor?.kind === "k8sJob" && !t.executor.clusterId) {
      issues.push(`Task "${t.id}" needs a cluster.`);
    }
    if (t.run.kind === "container" && t.executor?.kind === "inline") {
      issues.push(`Task "${t.id}" runs a container — give it a docker or k8sJob executor.`);
    }
    if (t.run.kind === "action") {
      const a = t.run.action;
      if ("sourceId" in a && !a.sourceId) issues.push(`Task "${t.id}" needs a connection.`);
      if (a.type === "webhook") {
        try {
          new URL(a.url);
        } catch {
          issues.push(`Task "${t.id}" needs a valid webhook URL.`);
        }
      }
      if (a.type === "slack" && !a.channel.trim()) issues.push(`Task "${t.id}" needs a Slack channel.`);
      if (a.type === "email" && a.to.length === 0) issues.push(`Task "${t.id}" needs a recipient.`);
      if (a.type === "index" && !a.index.trim()) issues.push(`Task "${t.id}" needs a target index.`);
      // PLAN_10 Phase 5 — per-op required fields, mirrored from the backend's render checks
      if (a.type === "support") {
        if (!a.caseId.trim()) issues.push(`Task "${t.id}" needs a case ({{ctx.caseId}} on a support trigger).`);
        if (a.op === "assign" && !a.assigneeId) issues.push(`Task "${t.id}" needs an assignee.`);
        if (a.op === "set_status" && !a.status) issues.push(`Task "${t.id}" needs a status.`);
        if (a.op === "set_priority" && !a.priority) issues.push(`Task "${t.id}" needs a priority.`);
        if (["add_note", "reply", "create_task"].includes(a.op) && !(a.template ?? "").trim()) {
          issues.push(`Task "${t.id}" needs ${a.op === "create_task" ? "a task title" : "a message body"}.`);
        }
      }
    }
  }
  if (hasCycle(tasks)) issues.push("The graph has a cycle — some tasks can never become ready.");
  return issues;
}
