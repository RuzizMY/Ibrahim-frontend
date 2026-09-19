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
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useGitSync, useSaveWorkflowSource, useWorkflowSource } from "@/hooks/api/useWorkflows";
import type { Workflow } from "@/lib/api/endpoints/workflows";
import { IBRAHIM_MONACO_THEME, defineIbrahimTheme } from "@/lib/monaco-theme";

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
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Badge variant="outline" className="text-[10px]">
            YAML · v{source.data?.version ?? workflow.version}
          </Badge>
          <span className="text-[11px] text-muted-foreground">{lineCount} lines</span>
          {readOnly && (
            <Badge variant="outline" className="border-warn text-warn text-[10px]">
              <GitBranch className="mr-1 h-3 w-3" />
              {(workflow.gitSource?.repo ?? "repo")}@{workflow.gitSource?.ref ?? "main"}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {readOnly ? (
            <Button variant="outline" size="sm" className="h-7" onClick={handleGitSync} disabled={gitSync.isPending}>
              {gitSync.isPending ? (
                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-3.5 w-3.5" />
              )}
              Pull from repo
            </Button>
          ) : (
            <Button size="sm" className="h-7" onClick={handleSave} disabled={!changed || save.isPending}>
              {save.isPending ? (
                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="mr-2 h-3.5 w-3.5" />
              )}
              {changed ? "Apply to workflow" : "No changes"}
            </Button>
          )}
        </div>
      </div>

      {/* The code pane reads the SAVED definition. Saying so beats silently
          showing a stale document while the canvas holds newer edits. */}
      {dirty && (
        <div className="flex items-center justify-between gap-3 border-b border-warn/40 bg-warn/5 px-4 py-2 shrink-0">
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
        <div className="border-b border-border/60 bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground shrink-0">
          This definition lives in{" "}
          <span className="font-mono">
            {workflow.gitSource?.repo}:{workflow.gitSource?.path}
          </span>
          . Change it there and pull — the repository is the source of truth, so edits here would be
          overwritten by the next sync.
        </div>
      )}

      {warnings.length > 0 && (
        <div className="border-b border-warn/40 bg-warn/5 px-4 py-2 shrink-0">
          {warnings.slice(0, 4).map((w) => (
            <p key={w} className="text-[11px] text-warn flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      )}

      <div className="flex-1 min-h-0">
        {source.isLoading ? (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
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
