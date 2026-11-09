"use client";

// The pipeline builder's YAML tier — the WORKFLOW_DAG W7 shape (DslEditor)
// applied to an application's pipeline.
//
// One pipeline, two editors. This pane edits the SAME stored definition the
// canvas does; the server renders it as YAML and parses it back with the
// runner's own normalizer, so there is no browser-side serializer that could
// disagree with what executes. The text you save is kept, comments included,
// and shown again for as long as it still describes the stored pipeline — once
// the canvas (or an environment's branch) changes it, the server renders a
// fresh copy and says your text was set aside.
//
// Checking is a dry run against the server on a debounce, so the markers are
// the runner's refusals, not a lookalike linter's.

import { useEffect, useMemo, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import { AlertTriangle, FileCode2, GitBranch, Loader2, RefreshCw, Save, Undo2 } from "lucide-react";
import { Notice, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/api/toast";
import { useAppPipelineSource, useSaveAppPipelineSource } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { PipelineSourceIssue } from "@/lib/api/endpoints/applications";
import { IBRAHIM_MONACO_THEME, defineIbrahimTheme } from "@/lib/monaco-theme";

type Monaco = Parameters<OnMount>[1];
type CodeEditor = Parameters<OnMount>[0];

const CHECK_DEBOUNCE_MS = 600;

const issuesOf = (err: unknown): PipelineSourceIssue[] => {
  if (!isApiError(err)) return [];
  const issues = (err.details as { issues?: PipelineSourceIssue[] } | undefined)?.issues;
  return Array.isArray(issues) && issues.length > 0 ? issues : [{ message: err.message, path: null, line: null, col: null }];
};

export function PipelineYamlEditor({
  appId,
  canvasDirty,
  onSaveCanvas,
  onDirtyChange,
  onManage,
  onReturnToRepository,
}: {
  appId: string;
  /** the canvas holds edits this pane cannot see — it reads the SAVED pipeline */
  canvasDirty: boolean;
  onSaveCanvas: () => void;
  onDirtyChange: (dirty: boolean) => void;
  /** a repository file: open the "Manage in Ibrahim" preview */
  onManage: () => void;
  /** a taken-over pipeline: offer the way back */
  onReturnToRepository: () => void;
}) {
  const query = useAppPipelineSource(appId);
  const saveM = useSaveAppPipelineSource();
  const check = useSaveAppPipelineSource();
  const view = query.data;

  const [draft, setDraft] = useState<string | null>(null);
  const [errors, setErrors] = useState<PipelineSourceIssue[]>([]);
  const [warnings, setWarnings] = useState<PipelineSourceIssue[]>([]);
  // GitHub Actions spellings understood — from the loaded text, then from each check
  const [checkedSpellings, setCheckedSpellings] = useState<PipelineSourceIssue[] | null>(null);
  const [stale, setStale] = useState(false);

  const serverSource = view?.source ?? "";
  const editable = view?.editable ?? false;
  // reseed once per fetched document — re-seeding on every render would throw
  // away what is being typed
  useEffect(() => {
    setDraft(null);
    setErrors([]);
    setWarnings([]);
    setCheckedSpellings(null);
    setStale(false);
  }, [serverSource, view?.hash]);
  const spellings = useMemo(() => checkedSpellings ?? view?.spellings ?? [], [checkedSpellings, view?.spellings]);

  const value = draft ?? serverSource;
  const changed = draft !== null && draft !== serverSource;
  const lineCount = useMemo(() => value.split("\n").length, [value]);

  useEffect(() => onDirtyChange(changed), [changed, onDirtyChange]);

  // dry run on a debounce: the markers are the server's refusals
  useEffect(() => {
    if (!editable || !changed || draft === null) return;
    const handle = window.setTimeout(() => {
      check.mutate(
        { id: appId, body: { source: draft, dryRun: true } },
        {
          onSuccess: (res) => {
            setErrors([]);
            setWarnings(res.warnings);
            setCheckedSpellings(res.spellings ?? []);
          },
          onError: (err) => {
            setErrors(issuesOf(err));
            setWarnings([]);
          },
        },
      );
    }, CHECK_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
    // `check` is a fresh object each render; the draft is what matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, editable, changed, appId]);

  // markers on the model, from the latest check
  const monacoRef = useRef<{ editor: CodeEditor; monaco: Monaco } | null>(null);
  useEffect(() => {
    const ref = monacoRef.current;
    const model = ref?.editor.getModel();
    if (!ref || !model) return;
    const toMarker = (issue: PipelineSourceIssue, severity: number) => {
      const line = Math.min(Math.max(issue.line ?? 1, 1), model.getLineCount());
      return {
        severity,
        message: issue.path ? `${issue.message} (${issue.path})` : issue.message,
        startLineNumber: line,
        startColumn: issue.col ?? 1,
        endLineNumber: line,
        endColumn: model.getLineMaxColumn(line),
      };
    };
    ref.monaco.editor.setModelMarkers(model, "pipeline", [
      ...errors.filter((i) => i.line !== null).map((i) => toMarker(i, ref.monaco.MarkerSeverity.Error)),
      ...warnings.filter((i) => i.line !== null).map((i) => toMarker(i, ref.monaco.MarkerSeverity.Warning)),
      ...spellings.filter((i) => i.line !== null).map((i) => toMarker(i, ref.monaco.MarkerSeverity.Info)),
    ]);
  }, [errors, warnings, spellings]);

  const save = () => {
    if (!view || !editable || !changed || draft === null) return;
    saveM.mutate(
      { id: appId, body: { source: draft, hash: view.hash } },
      {
        onSuccess: (res) => {
          setWarnings(res.warnings);
          toast.success("Pipeline saved — the canvas shows it too");
        },
        onError: (err) => {
          if (isApiError(err) && err.code === "pipeline_changed") {
            setStale(true);
            return;
          }
          setErrors(issuesOf(err));
          toast.error(isApiError(err) ? err.message : "Could not save the pipeline");
        },
      },
    );
  };
  // ⌘S is bound once at mount; the ref keeps it pointed at the current closure
  const saveRef = useRef(save);
  saveRef.current = save;

  const onMount: OnMount = (editor, monaco) => {
    monacoRef.current = { editor, monaco };
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current());
  };

  const fileName = view?.repository?.path ?? "pipeline.yml";
  const unlocated = errors.filter((i) => i.line === null);

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card surface-highlight">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-2 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2 tabular-nums text-[11px] text-fg-subtle">
          <FileCode2 className="size-3.5" />
          <span className="text-muted-foreground">{fileName}</span>
          <span className="text-fg-subtle/60">·</span>
          <span>{lineCount} lines</span>
          {view?.repository && (
            <StatusPill status="info" className="gap-1">
              <GitBranch className="size-3" />
              {view.repository.branch}
            </StatusPill>
          )}
          {editable && check.isPending && <Loader2 className="size-3 animate-spin" />}
          {editable && changed && !check.isPending && (
            errors.length > 0 ? (
              <StatusPill status="error">{errors.length === 1 ? "1 problem" : `${errors.length} problems`}</StatusPill>
            ) : (
              <StatusPill status="ok">valid</StatusPill>
            )
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {view?.adoptedFrom && (
            <Button variant="ghost" size="xs" onClick={onReturnToRepository}>
              <Undo2 className="size-3" />
              Use the repository file again
            </Button>
          )}
          {view?.repository ? (
            <Button size="xs" onClick={onManage}>
              Manage in Ibrahim
            </Button>
          ) : (
            <Button size="xs" disabled={!changed || errors.length > 0 || saveM.isPending} onClick={save}>
              {saveM.isPending ? <Loader2 className="size-3 animate-spin" /> : <Save className="size-3" />}
              {changed ? "Save" : "No changes"}
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-2 border-b border-border px-3 py-2 empty:hidden sm:px-4">
        {canvasDirty && (
          <Notice tone="warn" className="items-center">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>The canvas has unsaved changes. This is the last saved pipeline.</span>
              <Button variant="outline" size="xs" onClick={onSaveCanvas}>
                Save the canvas first
              </Button>
            </div>
          </Notice>
        )}
        {stale && (
          <Notice tone="warn" className="items-center">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>The pipeline was saved somewhere else since this was loaded. Reload it to see that version — your text here is replaced.</span>
              <Button variant="outline" size="xs" onClick={() => void query.refetch()}>
                <RefreshCw className="size-3" />
                Reload
              </Button>
            </div>
          </Notice>
        )}
        {view?.setAside && !changed && (
          <Notice tone="info">
            The pipeline was changed outside this editor since your last YAML save, so that text (and its comments)
            is not shown — this is the current pipeline. Saving here keeps your new text.
          </Notice>
        )}
        {view?.repository && (
          <Notice tone="info">
            {view.repository.error ? (
              view.repository.error
            ) : (
              <>
                Builds read this file from the repository, on each branch they build. Edit it there, or{" "}
                <span className="text-foreground">Manage in Ibrahim</span> to edit it here and on the canvas.
              </>
            )}
          </Notice>
        )}
        {view?.adoptedFrom && !view.repository && (
          <p className="text-[11px] text-fg-subtle">
            Taken over from {view.adoptedFrom.path} on {view.adoptedFrom.branch} — that file is no longer read.
          </p>
        )}
        {unlocated.map((issue) => (
          <p key={issue.message} className="flex items-start gap-1.5 text-[11px] text-error">
            <AlertTriangle className="mt-0.5 size-3 shrink-0" />
            {issue.message}
          </p>
        ))}
        {spellings.length > 0 && (
          <details className="text-[11px] text-muted-foreground">
            <summary className="cursor-pointer text-fg-subtle transition-colors hover:text-foreground">
              {spellings.length} GitHub Actions {spellings.length === 1 ? "spelling" : "spellings"} understood — see what each is
              read as
            </summary>
            <ul className="mt-1 space-y-0.5 pl-3">
              {spellings.map((issue) => (
                <li key={`${issue.line}:${issue.message}`}>
                  {issue.line !== null && <span className="tabular-nums text-fg-subtle">Line {issue.line}: </span>}
                  {issue.message}
                </li>
              ))}
            </ul>
          </details>
        )}
        {errors.length === 0 &&
          warnings.slice(0, 4).map((issue) => (
            <p key={`${issue.line}:${issue.message}`} className="flex items-start gap-1.5 text-[11px] text-warn">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
              {issue.line !== null && <span className="tabular-nums">Line {issue.line}:</span>}
              {issue.message}
            </p>
          ))}
      </div>

      <div className="h-[560px] bg-card">
        {query.isLoading ? (
          <div className="flex h-full items-center justify-center text-xs text-fg-subtle">
            <Loader2 className="mr-2 size-4 animate-spin" />
            Loading the pipeline…
          </div>
        ) : query.isError ? (
          <div className="flex h-full items-center justify-center text-xs text-error">
            {isApiError(query.error) ? query.error.message : "Could not load the pipeline"}
          </div>
        ) : (
          <Editor
            height="100%"
            defaultLanguage="yaml"
            theme={IBRAHIM_MONACO_THEME}
            beforeMount={defineIbrahimTheme}
            onMount={onMount}
            value={value}
            onChange={(next) => editable && setDraft(next ?? "")}
            options={{
              readOnly: !editable,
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
