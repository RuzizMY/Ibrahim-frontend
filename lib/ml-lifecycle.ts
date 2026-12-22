import type { Dataset } from "@/lib/api/endpoints/datasets";
import type { Model } from "@/lib/api/endpoints/models";
import type { TaskRun, TaskSpec, Workflow, WorkflowRun } from "@/lib/api/endpoints/workflows";

const TRAINING_WORDS = ["train", "training", "fit", "fine-tune", "finetune"];
const EXPERIMENT_WORDS = ["experiment", "eval", "evaluation", "metric", "benchmark"];
const FEATURE_WORDS = ["feature", "materialize", "feast", "entity"];

function textIncludes(text: string, words: string[]): boolean {
  const lower = text.toLowerCase();
  return words.some((word) => lower.includes(word));
}

export function workflowTasks(workflow: Workflow): TaskSpec[] {
  return workflow.tasks ?? workflow.compiledTasks ?? [];
}

export function taskKinds(workflow: Workflow): TaskRun["kind"][] {
  return workflowTasks(workflow).map((task) => task.run.kind);
}

export function isTrainingWorkflow(workflow: Workflow): boolean {
  const text = `${workflow.name} ${workflow.description ?? ""}`;
  const kinds = taskKinds(workflow);
  return (
    textIncludes(text, TRAINING_WORDS) ||
    kinds.includes("model") ||
    kinds.includes("container") ||
    workflowTasks(workflow).some((task) => textIncludes(`${task.id} ${task.name}`, TRAINING_WORDS))
  );
}

export function isExperimentWorkflow(workflow: Workflow): boolean {
  const text = `${workflow.name} ${workflow.description ?? ""}`;
  return (
    textIncludes(text, EXPERIMENT_WORDS) ||
    workflowTasks(workflow).some((task) => textIncludes(`${task.id} ${task.name}`, EXPERIMENT_WORDS))
  );
}

export function isFeatureWorkflow(workflow: Workflow): boolean {
  const text = `${workflow.name} ${workflow.description ?? ""}`;
  return (
    textIncludes(text, FEATURE_WORDS) ||
    workflowTasks(workflow).some((task) => textIncludes(`${task.id} ${task.name}`, FEATURE_WORDS))
  );
}

export function datasetVersionLabel(dataset: Dataset): string {
  return dataset.refreshedAt ? "live v1" : "seed v1";
}

export function datasetShape(dataset: Dataset): string {
  const metrics = dataset.fields.filter((field) => field.kind === "metric").length;
  const dimensions = dataset.fields.length - metrics;
  return `${dimensions} dimensions / ${metrics} metrics`;
}

export function modelLineageScore(model: Model): { complete: number; total: number } {
  const lineage = model.registry?.lineage;
  const keys = [
    lineage?.datasetVersionId,
    lineage?.featureSetId,
    lineage?.experimentRunId,
    lineage?.trainingJobId,
    lineage?.workflowRunId,
  ];
  return { complete: keys.filter(Boolean).length, total: keys.length };
}

export function modelNeedsApproval(model: Model): boolean {
  return model.registry?.governance?.approvalRequired === true;
}

export function latestWorkflowRunFor(workflow: Workflow, runs: WorkflowRun[]): WorkflowRun | undefined {
  return runs.find((run) => run.workflowId === workflow.id);
}
