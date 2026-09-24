"use client";

// WORKFLOW_DAG W9 Level 1 — describe it, review it, save it paused, dry-run it.
//
// The model writes the same YAML the Code tab edits, and the server runs it
// through the parser, DAG validator and reference checks before this panel ever
// sees it — so what is previewed here is a graph the engine already accepted,
// wired only to connectors this workspace has.
//
// Saving goes through the YAML import (create, PAUSED) rather than asking the
// model again: the draft the operator reviewed is exactly the draft that lands.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, FlaskConical, Loader2, PencilLine, Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/api/toast";
import { Meta, Notice, Pill } from "@/components/ops";
import { isApiError } from "@/lib/api";
import { useGenerateWorkflow, useImportWorkflow, useRunWorkflow } from "@/hooks/api/useWorkflows";
import type { Workflow, WorkflowGenerateResult } from "@/lib/api/endpoints/workflows";
import { RunDag } from "./RunDag";

const EXAMPLES = [
  "Every weekday at 8am, count failed orders from yesterday in the orders database; if there are more than 10, post the count to #ops on Slack.",
  "When a support message arrives, classify it with the model and add the category as a note on the case; page on-call only for security issues.",
  "Every hour, pull new signups from Postgres and index them into Elasticsearch.",
];

const pending = () => "pending" as const;
const noAttempt = () => undefined;

export function GenerateWorkflowPanel() {
  const router = useRouter();
  const [request, setRequest] = useState("");
  const [refinement, setRefinement] = useState("");
  const [draft, setDraft] = useState<WorkflowGenerateResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<Workflow | null>(null);
  const generate = useGenerateWorkflow();
  const importM = useImportWorkflow();
  const runM = useRunWorkflow();

  const ask = async (body: { request: string; baseYaml?: string }) => {
    setProblem(null);
    try {
      const res = await generate.mutateAsync(body);
      setDraft(res);
      setSaved(null);
      setRefinement("");
    } catch (e) {
      // an unsatisfiable request and a model that never produced a valid graph
      // are answers, not crashes — they stay on screen next to the prompt
      setProblem(isApiError(e) ? e.message : "The model could not be reached");
    }
  };

  const save = async () => {
    if (!draft) return;
    try {
      const res = await importM.mutateAsync({ format: "yaml", source: draft.yaml, create: true });
      if (res.workflow) setSaved(res.workflow);
      toast.success("Saved paused — dry-run it before you resume it");
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not save the workflow");
    }
  };

  const dryRun = async () => {
    if (!saved) return;
    try {
      const res = await runM.mutateAsync({ id: saved.id, dryRun: true });
      router.push(`/workflows/runs/${res.runId}`);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not start the dry run");
    }
  };

  const busy = generate.isPending;

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <Textarea
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          rows={3}
          placeholder="Describe the automation: when it runs, what it reads, what it decides, who it tells."
          className="text-[13px]"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && request.trim().length >= 10 && !busy) {
              e.preventDefault();
              void ask({ request: request.trim() });
            }
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setRequest(ex)}
                className="max-w-[18rem] truncate rounded-full border border-border px-2.5 py-0.5 text-[11px] text-fg-subtle transition-colors hover:border-border-strong hover:text-foreground"
                title={ex}
              >
                {ex}
              </button>
            ))}
          </div>
          <Button
            size="sm"
            className="cta"
            disabled={request.trim().length < 10 || busy}
            onClick={() => ask({ request: request.trim() })}
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            {draft ? "Generate again" : "Generate"}
          </Button>
        </div>
      </div>

      {problem && (
        <Notice tone="warn" icon={<AlertTriangle />}>
          {problem}
        </Notice>
      )}

      {draft && (
        <div className="space-y-3 rounded-lg border border-border bg-card p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-[13px] font-semibold">{draft.definition.name}</h3>
              {draft.definition.description && (
                <p className="mt-0.5 text-xs text-muted-foreground">{draft.definition.description}</p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Pill className="px-2 py-0 text-[11px] tabular-nums">
                {draft.definition.tasks.length} task{draft.definition.tasks.length === 1 ? "" : "s"}
              </Pill>
              <Meta
                parts={[
                  draft.model.name,
                  draft.attempts === 1 ? "valid first try" : `valid after ${draft.attempts} tries`,
                ]}
              />
            </div>
          </div>

          <Tabs defaultValue="graph">
            <TabsList>
              <TabsTrigger value="graph">Graph</TabsTrigger>
              <TabsTrigger value="yaml">YAML</TabsTrigger>
            </TabsList>
            <TabsContent value="graph" className="pt-2">
              <RunDag
                tasks={draft.definition.tasks}
                statusOf={pending}
                attemptOf={noAttempt}
                selectedTaskId={null}
                onSelect={() => {}}
              />
            </TabsContent>
            <TabsContent value="yaml" className="pt-2">
              <pre className="max-h-[22rem] overflow-auto rounded-lg border border-border bg-elev-2 p-3 font-mono text-[11px] leading-5 text-muted-foreground">
                {draft.yaml}
              </pre>
            </TabsContent>
          </Tabs>

          {draft.warnings.length > 0 && (
            <div className="space-y-1">
              {draft.warnings.map((w) => (
                <p key={w} className="flex items-start gap-1.5 text-[11px] text-warn">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                  {w}
                </p>
              ))}
            </div>
          )}

          {!saved ? (
            <>
              <div className="flex items-center gap-2">
                <Textarea
                  value={refinement}
                  onChange={(e) => setRefinement(e.target.value)}
                  rows={1}
                  placeholder="Change something — e.g. “also email finance@acme.com”"
                  className="min-h-8 flex-1 text-xs"
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={refinement.trim().length < 10 || busy}
                  onClick={() => ask({ request: refinement.trim(), baseYaml: draft.yaml })}
                >
                  <Wand2 className="size-3.5" />
                  Revise
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <p className="text-[11px] text-fg-subtle">
                  Saved <span className="font-medium text-muted-foreground">paused</span> — it never
                  schedules until you resume it.
                </p>
                <Button size="sm" disabled={importM.isPending || busy} onClick={save}>
                  {importM.isPending && <Loader2 className="size-3.5 animate-spin" />}
                  Save paused
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <p className="text-[11px] text-fg-subtle">
                Saved as <span className="font-medium text-muted-foreground">{saved.name}</span>. A dry
                run executes the tasks but fires no actions.
              </p>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => router.push(`/workflows/${saved.id}/edit`)}>
                  <PencilLine className="size-3.5" />
                  Open in editor
                </Button>
                <Button size="sm" disabled={runM.isPending} onClick={dryRun}>
                  {runM.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <FlaskConical className="size-3.5" />
                  )}
                  Dry run
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
