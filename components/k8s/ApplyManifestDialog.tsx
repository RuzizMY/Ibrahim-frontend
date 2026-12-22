"use client";

// Manifest apply · YAML edit · delete -f (KUBERNETES.md §4–§6).
//
// One dialog, three modes, always two steps: Preview, then the write. The
// preview is the API server's own dry run — admission webhooks, defaulting and
// strict schema validation all ran — so the diff on screen is what the cluster
// would store, not a guess made in the browser. The write sends back the
// resourceVersions the preview saw; if anything moved in between, the server
// refuses the whole batch and asks for a fresh preview rather than applying a
// change nobody reviewed.

import { useMemo, useState } from "react";
import Editor, { DiffEditor } from "@monaco-editor/react";
import { ChevronDown, ChevronRight, ExternalLink, Loader2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useK8sApply, useK8sEditable } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { ApplyMode, ApplyObjectResult, ApplyResult } from "@/lib/api/endpoints/k8s";
import { defineIbrahimTheme, IBRAHIM_MONACO_THEME } from "@/lib/monaco-theme";
import { cn } from "@/lib/utils";

import { Notice } from "./shared";

export interface OpenObjectTarget {
  kind: string;
  namespace: string;
  name: string;
}

export const EDITOR_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 12,
  fontFamily: "var(--font-mono)",
  scrollBeyondLastLine: false,
  padding: { top: 12, bottom: 12 },
  tabSize: 2,
  automaticLayout: true,
} as const;

const ACTION_TONE: Record<string, Status> = {
  create: "ok",
  update: "info",
  delete: "error",
  unchanged: "neutral",
  absent: "neutral",
};

const ACTION_LABEL: Record<string, string> = {
  create: "create",
  update: "update",
  delete: "delete",
  unchanged: "unchanged",
  absent: "not found",
};

// a deferred object (its Namespace or CRD comes from the same manifest) reads as
// the create it is; the row's warning says why the server could not preview it
function ObjectChip({ object }: { object: ApplyObjectResult }) {
  const [tone, label]: [Status, string] =
    object.status === "failed"
      ? ["error", "failed"]
      : object.status === "not_run"
          ? ["neutral", "not run"]
          : [ACTION_TONE[object.action ?? ""] ?? "neutral", ACTION_LABEL[object.action ?? ""] ?? "—"];
  return (
    <StatusPill status={tone} className="w-[74px] justify-center">
      {label}
    </StatusPill>
  );
}

export function ObjectRow({
  object,
  defaultOpen,
  onOpenObject,
}: {
  object: ApplyObjectResult;
  defaultOpen: boolean;
  onOpenObject?: (target: OpenObjectTarget) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const hasDiff = object.before !== null || object.after !== null;
  const expandable = hasDiff || object.error || object.warnings.length > 0;

  return (
    <li className="border-b border-border last:border-b-0">
      <button
        type="button"
        onClick={() => expandable && setOpen((o) => !o)}
        className={cn(
          "flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs",
          expandable && "hover:bg-elev-3",
        )}
      >
        {expandable ? (
          open ? (
            <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />
          )
        ) : (
          <span className="size-3.5 shrink-0" />
        )}
        <ObjectChip object={object} />
        <span className="min-w-0 flex-1 truncate text-foreground">
          {object.kind}/{object.name}
          {object.namespace && <span className="text-fg-subtle"> · {object.namespace}</span>}
        </span>
        {object.warnings.length > 0 && (
          <span className="shrink-0 tabular-nums text-[11px] text-warn">
            {object.warnings.length} warning{object.warnings.length === 1 ? "" : "s"}
          </span>
        )}
        <span className="shrink-0 text-[11px] text-fg-subtle">{object.apiVersion}</span>
      </button>

      {open && (
        <div className="space-y-2 px-3 pb-3">
          {object.error && (
            <div className="space-y-1 rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
              <p className="break-words">{object.error}</p>
              {object.causes.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4">
                  {object.causes.map((c, i) => (
                    <li key={i}>
                      {c.field && <code className="font-mono">{c.field}</code>}
                      {c.field ? ": " : ""}
                      {c.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {object.hint && <p className="text-xs text-muted-foreground">{object.hint}</p>}
          {object.warnings.map((w, i) => (
            <Notice key={i}>{w}</Notice>
          ))}
          {hasDiff && (
            <div className="overflow-hidden rounded-md border border-border">
              <div className="flex justify-between border-b border-border bg-elev-2 px-3 py-1 text-[11px] text-fg-subtle">
                <span>live</span>
                <span>{object.action === "delete" ? "after delete" : "after apply"}</span>
              </div>
              <DiffEditor
                height={280}
                language="yaml"
                theme={IBRAHIM_MONACO_THEME}
                beforeMount={defineIbrahimTheme}
                original={object.before ?? ""}
                modified={object.after ?? ""}
                options={{ ...EDITOR_OPTIONS, readOnly: true, renderSideBySide: true, originalEditable: false }}
              />
            </div>
          )}
          {onOpenObject && object.resource && object.status === "ok" && object.action !== "delete" && object.action !== "absent" && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                onOpenObject({ kind: object.resource!, namespace: object.namespace ?? "", name: object.name })
              }
            >
              <ExternalLink className="mr-1.5 size-3.5" />
              Open {object.kind}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

export function Summary({ result }: { result: ApplyResult }) {
  const s = result.summary;
  const parts = [
    s.create && `${s.create} to create`,
    s.update && `${s.update} to update`,
    s.delete && `${s.delete} to delete`,
    s.unchanged && `${s.unchanged} unchanged`,
    s.absent && `${s.absent} not found`,
    s.failed && `${s.failed} failed`,
  ].filter(Boolean);
  return <span className="tabular-nums">{parts.join(" · ") || "nothing to do"}</span>;
}

export const OUTCOME_COPY: Record<ApplyResult["outcome"], { tone: Status; text: string }> = {
  validated: { tone: "ok", text: "The API server accepted every object in a dry run." },
  invalid: { tone: "error", text: "The API server rejected part of this manifest. Nothing was changed." },
  stale: {
    tone: "warn",
    text: "Something changed on the cluster since the preview. Nothing was applied — preview again and review the new diff.",
  },
  applied: { tone: "ok", text: "Applied." },
  failed: {
    tone: "error",
    text: "An object failed partway through. Objects before it were applied; objects after it were not run.",
  },
};

interface Props {
  clusterId: string;
  open: boolean;
  onClose: () => void;
  mode?: ApplyMode;
  initialManifest?: string;
  /** where a namespaced object without `metadata.namespace` lands */
  defaultNamespace?: string;
  namespaces?: string[];
  title?: string;
  description?: string;
  /** open an applied object in the detail drawer */
  onOpenObject?: (target: OpenObjectTarget) => void;
  /** replace mode: the editable buffer is still loading */
  loading?: boolean;
  loadError?: string | null;
  /** a real write went through — cluster setup stores its follow-up on this */
  onApplied?: (result: ApplyResult) => void;
}

/**
 * Every open is a fresh buffer and a fresh preview: the body is keyed by what it
 * opens with, so a new manifest (or the edit buffer finishing its load) remounts
 * it instead of an effect resetting nine pieces of state after the fact.
 */
export function ApplyManifestDialog(props: Props) {
  if (!props.open) return null;
  const key = `${props.mode ?? "apply"}\u0000${props.defaultNamespace ?? ""}\u0000${props.initialManifest ?? ""}`;
  return <ApplyManifestBody key={key} {...props} />;
}

function ApplyManifestBody({
  clusterId,
  onClose,
  mode: initialMode = "apply",
  initialManifest = "",
  defaultNamespace,
  namespaces = [],
  title,
  description,
  onOpenObject,
  loading,
  loadError,
  onApplied,
}: Props) {
  const apply = useK8sApply(clusterId);
  const [mode, setMode] = useState<ApplyMode>(initialMode);
  const [text, setText] = useState(initialManifest);
  const [namespace, setNamespace] = useState(defaultNamespace ?? "default");
  const [force, setForce] = useState(false);
  const [plan, setPlan] = useState<ApplyResult | null>(null);
  const [plannedWith, setPlannedWith] = useState("");
  const [done, setDone] = useState<ApplyResult | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  const inputKey = `${mode}\u0000${namespace}\u0000${force}\u0000${text}`;
  const previewCurrent = plan !== null && plannedWith === inputKey;
  const namespaceOptions = useMemo(
    () => [...new Set(["default", ...namespaces, namespace].filter(Boolean))].sort(),
    [namespaces, namespace],
  );

  const changeCount = plan
    ? plan.summary.create + plan.summary.update + plan.summary.delete
    : 0;

  const request = async (dryRun: boolean): Promise<ApplyResult | null> => {
    setRequestError(null);
    try {
      return await apply.mutateAsync({
        manifest: text,
        mode,
        dryRun,
        ...(mode !== "replace" ? { defaultNamespace: namespace } : {}),
        ...(mode === "apply" ? { force } : {}),
        ...(!dryRun && plan
          ? {
              expected: Object.fromEntries(
                plan.objects.filter((o) => o.liveVersion !== null).map((o) => [o.key, o.liveVersion!]),
              ),
            }
          : {}),
      });
    } catch (err) {
      setRequestError(isApiError(err) ? err.message : "The request failed");
      return null;
    }
  };

  const preview = async () => {
    const result = await request(true);
    if (!result) return;
    setDone(null);
    setPlan(result);
    setPlannedWith(inputKey);
  };

  const commit = async () => {
    const result = await request(false);
    if (!result) return;
    setDone(result);
    if (result.outcome === "applied") {
      onApplied?.(result);
      toast.success(
        mode === "replace" ? "Saved" : mode === "delete" ? "Deleted" : "Applied",
        `${result.objects.length} object${result.objects.length === 1 ? "" : "s"}`,
      );
    } else {
      // a stale or invalid batch changed nothing; the preview must be re-run
      setPlan(null);
    }
  };

  const shown = done ?? (previewCurrent ? plan : null);
  const commitLabel =
    mode === "replace"
      ? "Save"
      : mode === "delete"
        ? `Delete ${changeCount} object${changeCount === 1 ? "" : "s"}`
        : `Apply ${changeCount} change${changeCount === 1 ? "" : "s"}`;

  const heading =
    title ?? (mode === "replace" ? "Edit object" : mode === "delete" ? "Delete from manifest" : "Apply manifest");
  const body =
    description ??
    (mode === "replace"
      ? "Edit the object and preview the change. Saving replaces it, and is refused if someone else changed it after you opened it."
      : mode === "delete"
        ? "Deletes every object in the manifest, in reverse dependency order."
        : "Paste YAML or JSON — one object, several separated by ---, or a List. Preview runs a server-side dry run and shows the diff.");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>

        <div className="max-h-[72vh] space-y-3 overflow-y-auto pr-1">
          {loadError ? (
            <Notice tone="error">{loadError}</Notice>
          ) : (
            <div className="h-[320px] overflow-hidden rounded-lg border border-border">
              {loading ? (
                <div className="flex h-full items-center justify-center text-xs text-fg-subtle">
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  Loading object…
                </div>
              ) : (
                <Editor
                  height="100%"
                  defaultLanguage="yaml"
                  theme={IBRAHIM_MONACO_THEME}
                  beforeMount={defineIbrahimTheme}
                  value={text}
                  onChange={(v) => setText(v ?? "")}
                  options={{ ...EDITOR_OPTIONS, readOnly: Boolean(done && done.outcome === "applied") }}
                />
              )}
            </div>
          )}

          {mode !== "replace" && (
            <div className="flex flex-wrap items-end gap-4">
              {/* same manifest, opposite verb — `kubectl apply -f` / `kubectl delete -f` */}
              <div className="space-y-1">
                <Label className="text-[11px] font-normal text-fg-subtle">Action</Label>
                <div className="flex rounded-md border border-border bg-elev-2 p-0.5">
                  {(["apply", "delete"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                      className={cn(
                        "rounded px-2.5 py-1 text-xs",
                        mode === m ? "bg-elev-3 text-foreground" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {m === "apply" ? "Apply" : "Delete"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="w-56 space-y-1">
                <Label className="text-[11px] font-normal text-fg-subtle">Namespace for objects without one</Label>
                <Select value={namespace} onValueChange={(v) => setNamespace(v ?? "default")}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {namespaceOptions.map((ns) => (
                      <SelectItem key={ns} value={ns}>
                        {ns}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {mode === "apply" && (
                <label className="flex items-start gap-2 pb-1 text-xs">
                  <input
                    type="checkbox"
                    checked={force}
                    onChange={(e) => setForce(e.target.checked)}
                    className="mt-0.5 accent-primary"
                  />
                  <span className="text-muted-foreground">
                    Take ownership of fields another tool manages (server-side apply <code className="font-mono">--force-conflicts</code>)
                  </span>
                </label>
              )}
            </div>
          )}

          {requestError && <Notice tone="error">{requestError}</Notice>}

          {plan && !previewCurrent && !done && (
            <Notice tone="info">The manifest changed since the preview. Preview again before applying.</Notice>
          )}

          {shown && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={cn(OUTCOME_COPY[shown.outcome].tone === "error" ? "text-error" : OUTCOME_COPY[shown.outcome].tone === "warn" ? "text-warn" : "text-foreground")}>
                  {OUTCOME_COPY[shown.outcome].text}
                </span>
                <span className="text-fg-subtle">
                  <Summary result={shown} />
                </span>
              </div>
              <ul className="overflow-hidden rounded-lg border border-border bg-card">
                {shown.objects.map((o) => (
                  <ObjectRow
                    key={`${o.key}-${shown.dryRun}`}
                    object={o}
                    defaultOpen={shown.objects.length === 1 || o.status === "failed"}
                    {...(onOpenObject && done ? { onOpenObject } : {})}
                  />
                ))}
              </ul>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {done?.outcome === "applied" ? "Done" : "Cancel"}
          </Button>
          {done?.outcome !== "applied" && (
            <>
              <Button
                variant="outline"
                onClick={preview}
                disabled={apply.isPending || !text.trim() || Boolean(loading) || Boolean(loadError)}
              >
                {apply.isPending && !previewCurrent && <Loader2 className="mr-2 size-4 animate-spin" />}
                Preview
              </Button>
              <Button
                variant={mode === "delete" ? "destructive" : "default"}
                onClick={commit}
                disabled={apply.isPending || !previewCurrent || plan?.outcome !== "validated" || changeCount === 0}
                title={
                  !previewCurrent
                    ? "Preview first"
                    : plan?.outcome !== "validated"
                      ? "Fix the errors in the preview first"
                      : changeCount === 0
                        ? "Nothing would change"
                        : undefined
                }
              >
                {apply.isPending && previewCurrent && <Loader2 className="mr-2 size-4 animate-spin" />}
                {commitLabel}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The detail panel's "Edit YAML": load the editable buffer, then the same preview/save flow in replace mode. */
export function EditObjectDialog({
  clusterId,
  target,
  onClose,
}: {
  clusterId: string;
  target: OpenObjectTarget | null;
  onClose: () => void;
}) {
  const editable = useK8sEditable(clusterId, target);
  if (!target) return null;
  return (
    <ApplyManifestDialog
      clusterId={clusterId}
      open
      onClose={onClose}
      mode="replace"
      title={`Edit ${target.kind.replace(/s$/, "")} · ${target.name}`}
      initialManifest={editable.data?.manifest ?? ""}
      loading={editable.isLoading}
      loadError={editable.isError ? (isApiError(editable.error) ? editable.error.message : "Could not load the object") : null}
    />
  );
}
