"use client";

// WORKFLOW_DAG W7 — the code tier.
//
// One workflow, two editors. This pane is not a second representation that has
// to be kept in step with the canvas: it is the SAME `tasks[]` rendered as YAML
// by the API and parsed back by the API, so a save here appears on the canvas
// and a save there appears here, with no conversion step in the browser that
// could drift from the engine's own idea of the graph.
//
// The YAML is deliberately produced server-side. A second serializer in the
// browser would be a second definition of what a workflow IS, and the two would
// disagree the first time a task field is added on one side only.

import { useEffect, useMemo, useState } from "react";
import Editor from "@monaco-editor/react";
import { AlertTriangle, GitBranch, Loader2, RefreshCw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useGitSync, useSaveWorkflowSource, useWorkflowSource } from "@/hooks/api/useWorkflows";
import type { Workflow } from "@/lib/api/endpoints/workflows";
import { IBRAHIM_MONACO_THEME, defineIbrahimTheme } from "@/lib/monaco-theme";
import { StatusPill, confirmAction } from "@/components/ops";

export function DslEditor({
  workflow,
  dirty,
  onSaveCanvas,
  onApplied,
}: {
  workflow: Workflow;
  /** the canvas has edits this pane cannot see — the source it reads is the SAVED one */
  dirty: boolean;
  onSaveCanvas: () => Promise<void>;
  /** the code save changed the graph — the canvas must reload from it */
  onApplied: (next: Workflow) => void;
}) {
  const source = useWorkflowSource(workflow.id);
  const save = useSaveWorkflowSource();
  const gitSync = useGitSync();
  const [draft, setDraft] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const serverSource = source.data?.source ?? "";
  // seed once per fetched document: re-seeding on every render would throw away
  // whatever the operator is in the middle of typing
  useEffect(() => {
    setDraft(null);
  }, [serverSource]);

  const value = draft ?? serverSource;
  const changed = draft !== null && draft !== serverSource;
  const readOnly = source.data?.readOnly ?? false;

  const lineCount = useMemo(() => value.split("\n").length, [value]);

  const handleSave = async () => {
    if (draft === null) return;
    try {
      const res = await save.mutateAsync({ id: workflow.id, source: draft, note: "edited as code" });
      setWarnings(res.warnings ?? []);
      setDraft(null);
      onApplied(res.workflow);
      toast.success(`Saved as v${res.workflow.version}`);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not save the definition");
    }
  };

  const handleGitSync = async () => {
    const where = `${workflow.gitSource?.repo ?? "the repository"}@${workflow.gitSource?.ref ?? "main"}`;
    if (
      !(await confirmAction({
        title: `Pull ${workflow.name} from ${where}?`,
        description: "The workflow's definition is replaced by the file in the repository.",
        confirmLabel: "Pull from repo",
      }))
    )
      return;
    try {
      const res = await gitSync.mutateAsync({ id: workflow.id });
      setWarnings(res.warnings ?? []);
      if (res.workflow) onApplied(res.workflow);
      toast.success(res.unchanged ? "Already up to date with the repo" : "Synced from the repository");
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not sync from the repository");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 tabular-nums text-[11px] text-fg-subtle">
          <span>workflow.yaml</span>
          <span className="text-fg-subtle/60">·</span>
          <span>v{source.data?.version ?? workflow.version}</span>
          <span className="text-fg-subtle/60">·</span>
          <span>{lineCount} lines</span>
          {readOnly && (
            <StatusPill status="warn" className="gap-1">
              <GitBranch className="size-3" />
              {(workflow.gitSource?.repo ?? "repo")}@{workflow.gitSource?.ref ?? "main"}
            </StatusPill>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {readOnly ? (
            <Button variant="outline" size="sm" className="h-7" onClick={handleGitSync} disabled={gitSync.isPending}>
              {gitSync.isPending ? (
                <Loader2 className="mr-2 size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 size-3.5" />
              )}
              Pull from repo
            </Button>
          ) : (
            <Button size="sm" className="h-7" onClick={handleSave} disabled={!changed || save.isPending}>
              {save.isPending ? (
                <Loader2 className="mr-2 size-3.5 animate-spin" />
              ) : (
                <Save className="mr-2 size-3.5" />
              )}
              {changed ? "Apply to workflow" : "No changes"}
            </Button>
          )}
        </div>
      </div>

      {/* The code pane reads the SAVED definition. Saying so beats silently
          showing a stale document while the canvas holds newer edits. */}
      {dirty && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-warn/12 px-3 py-2 sm:px-4">
          <p className="text-xs text-warn">
            The canvas has unsaved changes. This is the last saved definition.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="h-6 shrink-0 text-[11px]"
            onClick={() => void onSaveCanvas().then(() => source.refetch())}
          >
            Save the canvas first
          </Button>
        </div>
      )}

      {readOnly && (
        <div className="shrink-0 border-b border-border bg-elev-2 px-3 py-2 text-[11px] text-fg-subtle sm:px-4">
          This definition lives in{" "}
          <span className="text-muted-foreground">
            {workflow.gitSource?.repo}:{workflow.gitSource?.path}
          </span>
          . Change it there and pull — the repository is the source of truth, so edits here would be
          overwritten by the next sync.
        </div>
      )}

      {warnings.length > 0 && (
        <div className="shrink-0 border-b border-border bg-warn/12 px-3 py-2 sm:px-4">
          {warnings.slice(0, 4).map((w) => (
            <p key={w} className="flex items-start gap-1.5 text-[11px] text-warn">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 bg-card">
        {source.isLoading ? (
          <div className="flex h-full items-center justify-center text-xs text-fg-subtle">
            <Loader2 className="mr-2 size-4 animate-spin" />
            Loading the definition…
          </div>
        ) : (
          <Editor
            height="100%"
            defaultLanguage="yaml"
            theme={IBRAHIM_MONACO_THEME}
            beforeMount={defineIbrahimTheme}
            value={value}
            onChange={(next) => setDraft(next ?? "")}
            options={{
              readOnly,
              minimap: { enabled: false },
              fontSize: 13,
              fontFamily: "var(--font-mono)",
              scrollBeyondLastLine: false,
              padding: { top: 16, bottom: 16 },
              renderLineHighlight: "all",
              tabSize: 2,
            }}
          />
        )}
      </div>
    </div>
  );
}
