// A pipeline in plain words — the sentence view a non-technical reader opens
// before the canvas. Pure: every phrase is derived from the stored definition,
// so the sentence cannot drift from what runs.
//
// The canvas and YAML say *how* (`uses: docker-push`); this says *what for*
// ("Upload the packaged app"). Anything we cannot describe honestly — a shell
// command somebody typed — is shown as the command's own name, never guessed.

import type { PipelineDefinition, PipelineJobDef, PipelineStepDef } from "@/lib/api/endpoints/applications";

/** What each built-in step is for, in the words someone new would use. */
const BUILTIN_WORDS: Record<string, string> = {
  checkout: "Get the latest code",
  "setup-node": "Prepare Node.js",
  "setup-python": "Prepare Python",
  "setup-java": "Prepare Java",
  install: "Install what the app needs",
  test: "Run the tests",
  build: "Build the app",
  "docker-build": "Package the app",
  "docker-push": "Upload the packaged app",
  "upload-artifact": "Save the build output",
  deploy: "Put it live",
  "test-report": "Collect the test results",
  "http-test": "Check the live site answers",
  scan: "Check for security problems",
  "publish-static": "Publish the static files",
  "load-test": "Run a performance test",
  "security-gate": "Run a security test",
  "test-split": "Share the tests between machines",
};

/** A workspace library reference, `ws/<name>@<version>`, split; null for anything else. */
export function parseLibraryRef(uses: string | undefined): { name: string; version: number } | null {
  const m = /^ws\/([a-z0-9][a-z0-9-]*)@(\d+)$/.exec(uses ?? "");
  return m ? { name: m[1]!, version: Number(m[2]) } : null;
}

export const isLibraryRef = (uses: string | undefined) => (uses ?? "").startsWith("ws/");

/** The first word of a shell command (`npm run lint` → `npm run lint`, a script → its first line). */
function commandLabel(run: string): string {
  const first = run.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#")) ?? run.trim();
  return first.length > 48 ? `${first.slice(0, 47)}…` : first;
}

export interface StepWords {
  /** the sentence — "Run the tests" */
  text: string;
  /** what kind of thing it is, for the small grey label beside it */
  kind: "built-in" | "library" | "command";
  /** extra detail worth saying: "from your library, version 2", "tries 3 times" */
  notes: string[];
}

export function describeStep(step: PipelineStepDef, environmentName?: string): StepWords {
  const notes: string[] = [];
  if (step.retry?.attempts && step.retry.attempts > 1) notes.push(`tries up to ${step.retry.attempts} times`);
  if (step.timeoutSeconds) notes.push(`stops after ${duration(step.timeoutSeconds)}`);
  if (step.continueOnError) notes.push("a failure here does not stop the build");
  if (step.always) notes.push("runs even when something before it failed");
  if (step.if) notes.push(`only when ${step.if}`);

  const lib = parseLibraryRef(step.uses);
  if (lib) {
    notes.unshift(`from your library, version ${lib.version}`);
    return { text: step.name?.trim() || humanize(lib.name), kind: "library", notes };
  }
  if (step.uses) {
    let text = BUILTIN_WORDS[step.uses] ?? step.name ?? step.uses;
    if (step.uses === "deploy" && environmentName) text = `Put it live on ${environmentName}`;
    if (step.uses === "scan" && step.with?.failOn === "none") notes.push("reports only, never stops the build");
    return { text, kind: "built-in", notes };
  }
  // a hand-written command: its own name if it has one, else the command itself
  return { text: step.name?.trim() || commandLabel(step.run ?? ""), kind: "command", notes };
}

/** "lint-node" → "Lint node" */
export function humanize(name: string): string {
  const s = name.replace(/[-_]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function duration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 360) / 10} h`;
}

/** When the pipeline starts, as one sentence. */
export function describeTriggers(def: PipelineDefinition): string {
  const parts: string[] = [];
  const push = def.triggers.push;
  if (push) {
    const branches = push.branches.length ? push.branches.map((b) => `“${b}”`).join(" or ") : "any branch";
    parts.push(`someone pushes to ${branches}`);
  }
  if (def.triggers.pullRequest) parts.push("a pull request is opened or updated");
  if (def.triggers.manual) parts.push("you press Run build");
  if (parts.length === 0) return "This pipeline never starts by itself.";
  const last = parts.pop()!;
  return `It runs when ${parts.length ? `${parts.join(", ")} or ${last}` : last}.`;
}

/** Jobs grouped into waves: everything in a wave starts once the waves before it are done. */
export function waves(jobs: PipelineJobDef[]): PipelineJobDef[][] {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const depth = new Map<string, number>();
  const visit = (job: PipelineJobDef, seen: Set<string>): number => {
    const known = depth.get(job.id);
    if (known !== undefined) return known;
    if (seen.has(job.id)) return 0; // a cycle — the server refuses it; just don't loop here
    seen.add(job.id);
    const d = Math.max(-1, ...job.needs.map((n) => (byId.has(n) ? visit(byId.get(n)!, seen) : -1))) + 1;
    depth.set(job.id, d);
    return d;
  };
  jobs.forEach((j) => visit(j, new Set()));
  const out: PipelineJobDef[][] = [];
  for (const job of jobs) (out[depth.get(job.id) ?? 0] ??= []).push(job);
  return out.filter(Boolean);
}

/** Extra facts about a job worth a sentence: copies, conditions, a library template. */
export function describeJob(job: PipelineJobDef): string[] {
  const notes: string[] = [];
  const lib = parseLibraryRef(job.uses);
  if (lib) notes.push(`uses the “${humanize(lib.name)}” stage from your library, version ${lib.version}`);
  if (job.matrix) {
    const axes = Object.entries(job.matrix).filter(([k]) => k !== "exclude");
    const count = axes.reduce((n, [, v]) => n * v.length, 1);
    if (count > 1) notes.push(`runs ${count} times, once for each ${axes.map(([k]) => k).join(" × ")}`);
  }
  if (job.parallelism && job.parallelism > 1) notes.push(`split across ${job.parallelism} machines`);
  if (job.if) notes.push(`only when ${job.if}`);
  if (job.placement) notes.push(`runs on your own server${job.placement.label ? ` tagged “${job.placement.label}”` : ""}`);
  return notes;
}

/**
 * A library step's own steps with its inputs filled in — the "what will this
 * do" preview. Mirrors the server's `${{ inputs.x }}` substitution; the server
 * still expands and checks the real thing on save.
 */
export function expandLibrarySteps(
  definition: Record<string, unknown>,
  values: Record<string, unknown>,
): PipelineStepDef[] {
  // a step item is `{ steps }`, a job template `{ job: { steps } }`
  const steps =
    (definition.steps as PipelineStepDef[] | undefined) ??
    ((definition.job as { steps?: PipelineStepDef[] } | undefined)?.steps ?? []);
  const fill = (s: string) =>
    s.replace(/\$\{\{\s*inputs\.([A-Za-z_][\w-]*)\s*\}\}/g, (_, k: string) =>
      values[k] === undefined || values[k] === "" ? `‹${k}›` : String(values[k]),
    );
  return steps.map((step) => ({
    ...step,
    name: step.name ? fill(step.name) : step.name,
    run: step.run ? fill(step.run) : step.run,
  }));
}
