"use client";

// Install · upgrade · roll back · uninstall a Helm release (KUBERNETES.md §9).
//
// Same two steps as the manifest dialog, for the same reason: Preview is the API
// server's own dry run over the rendered chart, so the diff on screen is what the
// cluster would store, and the write sends back the resourceVersions the preview
// saw. Helm only renders here — the objects go through the §4 apply engine — so
// one release operation is one reviewed, drift-checked, recorded batch.

import { useMemo, useState } from "react";
import Editor from "@monaco-editor/react";
import { Loader2, Search } from "lucide-react";

import { toast } from "@/components/api/toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useHelmChart, useHelmCharts, useHelmReleaseRun, useHelmRepos } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type {
  ApplyResult,
  HelmChartSource,
  HelmReleaseInput,
  HelmReleaseOutcome,
} from "@/lib/api/endpoints/k8s";
import { defineIbrahimTheme, IBRAHIM_MONACO_THEME } from "@/lib/monaco-theme";
import { cn } from "@/lib/utils";

import { EDITOR_OPTIONS, ObjectRow, OUTCOME_COPY, Summary, type OpenObjectTarget } from "./ApplyManifestDialog";
import { Notice } from "./shared";

/** A curated install (cluster setup): the chart is chosen, the values are prefilled, the preview is unchanged. */
export interface HelmInstallPreset {
  title: string;
  repoId: string;
  chart: string;
  version: string;
  releaseName: string;
  namespace: string;
  createNamespace: boolean;
  values: string;
}

export type HelmDialogTarget =
  | { op: "install"; preset?: HelmInstallPreset }
  | { op: "upgrade"; name: string; namespace: string; source: HelmChartSource | null; values: string }
  | { op: "rollback"; name: string; namespace: string; revision: number }
  | { op: "uninstall"; name: string; namespace: string };

interface Props {
  clusterId: string;
  target: HelmDialogTarget | null;
  namespaces: string[];
  onClose: () => void;
  onOpenObject?: (target: OpenObjectTarget) => void;
  /** a real write went through */
  onApplied?: (outcome: HelmReleaseOutcome) => void;
  /** things the reviewer should know before installing (a curated install's warnings) */
  notes?: string[];
}

const NAME_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

export function HelmReleaseDialog(props: Props) {
  if (!props.target) return null;
  const t = props.target;
  const preset = t.op === "install" ? t.preset : undefined;
  const key = `${t.op}\u0000${"name" in t ? t.name : ""}\u0000${"revision" in t ? t.revision : ""}\u0000${preset ? `${preset.chart}\u0000${preset.values}` : ""}`;
  return <HelmReleaseBody key={key} {...props} target={t} />;
}

function HelmReleaseBody({
  clusterId,
  target,
  namespaces,
  onClose,
  onOpenObject,
  onApplied,
  notes,
}: Props & { target: HelmDialogTarget }) {
  const run = useHelmReleaseRun(clusterId);
  const repos = useHelmRepos();

  const op = target.op;
  const fixedName = "name" in target ? target.name : "";
  const fixedNamespace = "namespace" in target ? target.namespace : "";
  const upgradeSource = target.op === "upgrade" ? target.source : null;
  const preset = target.op === "install" ? target.preset : undefined;
  const picksChart = (op === "install" && !preset) || (op === "upgrade" && !upgradeSource);

  const [releaseName, setReleaseName] = useState(preset?.releaseName ?? fixedName);
  const [namespace, setNamespace] = useState(preset?.namespace ?? (fixedNamespace || "default"));
  const [createNamespace, setCreateNamespace] = useState(preset?.createNamespace ?? false);
  const [force, setForce] = useState(false);

  const [repoId, setRepoId] = useState<string | null>(preset?.repoId ?? upgradeSource?.repoId ?? null);
  const [search, setSearch] = useState("");
  const [chart, setChart] = useState<string | null>(preset?.chart ?? upgradeSource?.chart ?? null);
  const [version, setVersion] = useState<string | undefined>(preset?.version ?? upgradeSource?.version);
  // null until the user types: the chart's own defaults (or the release's values) show through.
  // A preset's values ARE the edit — the chart's defaults must not replace them.
  const [edited, setEdited] = useState<string | null>(preset?.values ?? null);

  const [plan, setPlan] = useState<HelmReleaseOutcome | null>(null);
  const [plannedWith, setPlannedWith] = useState("");
  const [done, setDone] = useState<HelmReleaseOutcome | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  const effectiveRepo = repoId ?? repos.data?.items[0]?.id ?? null;
  const charts = useHelmCharts(picksChart ? effectiveRepo : null, search);
  const detail = useHelmChart(effectiveRepo, chart, version);

  const hasValues = op === "install" || op === "upgrade";
  const seeded = target.op === "upgrade" && edited === null && detail.data?.version === upgradeSource?.version ? target.values : null;
  const values = edited ?? seeded ?? detail.data?.values ?? "";

  const namespaceOptions = useMemo(
    () => [...new Set(["default", ...namespaces, namespace].filter(Boolean))].sort(),
    [namespaces, namespace],
  );

  const nameOk = NAME_PATTERN.test(releaseName) && releaseName.length <= 53;
  const ready = op === "rollback" || op === "uninstall" ? true : nameOk && !!effectiveRepo && !!chart && !detail.isLoading && !detail.isError;

  const inputKey = `${releaseName}\u0000${namespace}\u0000${createNamespace}\u0000${force}\u0000${effectiveRepo}\u0000${chart}\u0000${version}\u0000${values}`;
  const previewCurrent = plan !== null && plannedWith === inputKey;

  const build = (dryRun: boolean): HelmReleaseInput => {
    const base = {
      releaseName,
      namespace,
      dryRun,
      ...(force ? { force } : {}),
      ...(!dryRun && plan
        ? {
            expected: Object.fromEntries(
              [...plan.apply.objects, ...(plan.prune?.objects ?? [])]
                .filter((o) => o.liveVersion !== null)
                .map((o) => [o.key, o.liveVersion!]),
            ),
          }
        : {}),
    };
    if (target.op === "rollback") return { op: "rollback", ...base, revision: target.revision };
    if (target.op === "uninstall") return { op: "uninstall", ...base };
    const chartFields = {
      repoId: effectiveRepo!,
      chart: chart!,
      ...(version ? { version } : {}),
      values,
    };
    return target.op === "install"
      ? { op: "install", ...base, ...chartFields, createNamespace }
      : { op: "upgrade", ...base, ...chartFields };
  };

  const request = async (dryRun: boolean): Promise<HelmReleaseOutcome | null> => {
    setRequestError(null);
    try {
      return await run.mutateAsync(build(dryRun));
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
    if (result.apply.outcome === "applied") {
      onApplied?.(result);
      toast.success(
        op === "uninstall" ? "Uninstalled" : op === "rollback" ? "Rolled back" : op === "upgrade" ? "Upgraded" : "Installed",
        releaseName,
      );
    } else {
      setPlan(null);
    }
  };

  const shown = done ?? (previewCurrent ? plan : null);
  const changes = plan ? plan.apply.summary.create + plan.apply.summary.update + plan.apply.summary.delete : 0;
  const pruned = plan?.prune ? plan.prune.summary.delete : 0;

  const heading =
    op === "install"
      ? (preset?.title ?? "Install a Helm chart")
      : op === "upgrade"
        ? `Upgrade ${fixedName}`
        : op === "rollback"
          ? `Roll ${fixedName} back to revision ${"revision" in target ? target.revision : ""}`
          : `Uninstall ${fixedName}`;
  const body =
    op === "install"
      ? "Pick a chart, set its values, and preview. Helm renders the chart here; the objects are checked by a server-side dry run before anything is written."
      : op === "upgrade"
        ? "Change the version or the values. The preview shows what the new revision would change, including objects it would remove."
        : op === "rollback"
          ? "Re-applies that revision's manifest and values as a new revision. Objects the current revision added are removed."
          : "Deletes every object the release owns, then its history.";
  const commitLabel =
    op === "install"
      ? "Install"
      : op === "upgrade"
        ? "Upgrade"
        : op === "rollback"
          ? "Roll back"
          : `Uninstall${changes ? ` (${changes} object${changes === 1 ? "" : "s"})` : ""}`;

  const outcome = shown?.apply.outcome;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>

        <div className="max-h-[72vh] space-y-3 overflow-y-auto pr-1">
          {notes?.map((note) => (
            <Notice key={note} tone="warn">
              {note}
            </Notice>
          ))}
          {picksChart && (
            <div className="space-y-3">
              {(repos.data?.items.length ?? 0) === 0 && !repos.isLoading ? (
                <Notice tone="info">
                  No chart repository yet. Add one from Repositories first (an admin can).
                </Notice>
              ) : (
                <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-normal text-fg-subtle">Repository</Label>
                    <Select
                      value={effectiveRepo ?? ""}
                      onValueChange={(v) => {
                        setRepoId(v ?? null);
                        setChart(null);
                        setVersion(undefined);
                        setEdited(null);
                      }}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue placeholder="Pick a repository" />
                      </SelectTrigger>
                      <SelectContent>
                        {(repos.data?.items ?? []).map((r) => (
                          <SelectItem key={r.id} value={r.id}>
                            {r.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-normal text-fg-subtle">Chart</Label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-fg-subtle" />
                      <Input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search charts"
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                    <ul className="max-h-40 overflow-y-auto rounded-md border border-border bg-elev-2">
                      {charts.isLoading && <li className="px-3 py-2 text-xs text-fg-subtle">Reading the repository index…</li>}
                      {charts.isError && (
                        <li className="px-3 py-2 text-xs text-error">
                          {isApiError(charts.error) ? charts.error.message : "Could not read the repository"}
                        </li>
                      )}
                      {(charts.data?.items ?? []).map((c) => (
                        <li key={c.name}>
                          <button
                            type="button"
                            onClick={() => {
                              setChart(c.name);
                              setVersion(undefined);
                              setEdited(null);
                              if (!releaseName) setReleaseName(c.name.slice(0, 53));
                            }}
                            className={cn(
                              "flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-xs hover:bg-elev-3",
                              chart === c.name && "bg-elev-3",
                            )}
                          >
                            <span className="text-foreground">{c.name}</span>
                            <span className="tabular-nums text-fg-subtle">{c.version}</span>
                            <span className="min-w-0 flex-1 truncate text-fg-subtle">{c.description}</span>
                            {c.deprecated && <span className="text-warn">deprecated</span>}
                          </button>
                        </li>
                      ))}
                      {charts.data && charts.data.items.length === 0 && (
                        <li className="px-3 py-2 text-xs text-fg-subtle">No chart matches “{search}”.</li>
                      )}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}

          {hasValues && (
            <div className="flex flex-wrap items-end gap-4">
              <div className="w-56 space-y-1">
                <Label className="text-[11px] font-normal text-fg-subtle">Release name</Label>
                <Input
                  value={releaseName}
                  onChange={(e) => setReleaseName(e.target.value)}
                  disabled={op === "upgrade"}
                  placeholder="my-release"
                  className="h-8 text-xs"
                  aria-invalid={releaseName.length > 0 && !nameOk}
                />
              </div>
              <div className="w-56 space-y-1">
                <Label className="text-[11px] font-normal text-fg-subtle">Namespace</Label>
                {op === "install" ? (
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
                ) : (
                  <Input value={namespace} disabled className="h-8 text-xs" />
                )}
              </div>
              {chart && (detail.data?.versions.length ?? 0) > 0 && (
                <div className="w-44 space-y-1">
                  <Label className="text-[11px] font-normal text-fg-subtle">Version</Label>
                  <Select
                    value={version ?? detail.data?.version ?? ""}
                    onValueChange={(v) => {
                      setVersion(v ?? undefined);
                      setEdited(null);
                    }}
                  >
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {detail.data!.versions.slice(0, 60).map((v) => (
                        <SelectItem key={v.version} value={v.version}>
                          {v.version}
                          {v.appVersion ? ` · app ${v.appVersion}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {op === "install" && (
                <label className="flex items-center gap-2 pb-1 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={createNamespace}
                    onChange={(e) => setCreateNamespace(e.target.checked)}
                    className="accent-primary"
                  />
                  Create the namespace if it is missing
                </label>
              )}
              <label className="flex items-start gap-2 pb-1 text-xs">
                <input
                  type="checkbox"
                  checked={force}
                  onChange={(e) => setForce(e.target.checked)}
                  className="mt-0.5 accent-primary"
                />
                <span className="text-muted-foreground">
                  Take ownership of fields another tool manages (<code className="font-mono">--force-conflicts</code>)
                </span>
              </label>
            </div>
          )}

          {hasValues && chart && (
            <div className="space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">
                Values — the whole configuration for this revision
                {op === "upgrade" ? "; changing the version reloads the chart's defaults" : ""}
              </Label>
              <div className="h-[260px] overflow-hidden rounded-lg border border-border">
                {detail.isLoading ? (
                  <div className="flex h-full items-center justify-center text-xs text-fg-subtle">
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    Downloading the chart…
                  </div>
                ) : detail.isError ? (
                  <div className="p-3 text-xs text-error">
                    {isApiError(detail.error) ? detail.error.message : "Could not load the chart"}
                  </div>
                ) : (
                  <Editor
                    height="100%"
                    defaultLanguage="yaml"
                    theme={IBRAHIM_MONACO_THEME}
                    beforeMount={defineIbrahimTheme}
                    value={values}
                    onChange={(v) => setEdited(v ?? "")}
                    options={{ ...EDITOR_OPTIONS, readOnly: outcome === "applied" }}
                  />
                )}
              </div>
            </div>
          )}

          {target.op === "upgrade" && !upgradeSource && (
            <Notice tone="info">
              This release was not installed from a repository Ibrahim knows, so pick the chart to upgrade to. Its current
              values are not carried over — copy them across if you need them.
            </Notice>
          )}

          {requestError && <Notice tone="error">{requestError}</Notice>}
          {plan && !previewCurrent && !done && (
            <Notice tone="info">The inputs changed since the preview. Preview again before applying.</Notice>
          )}

          {shown && (
            <div className="space-y-2">
              {shown.warnings.map((w, i) => (
                <Notice key={i}>{w}</Notice>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={cn(OUTCOME_COPY[outcome!].tone === "error" ? "text-error" : OUTCOME_COPY[outcome!].tone === "warn" ? "text-warn" : "text-foreground")}>
                  {OUTCOME_COPY[outcome!].text}
                </span>
                <span className="text-fg-subtle">
                  <Summary result={shown.apply} />
                </span>
              </div>
              <ObjectList result={shown.apply} done={!!done} onOpenObject={onOpenObject} />
              {shown.prune && shown.prune.objects.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs text-muted-foreground">
                    The previous revision owned these and this one does not — they are deleted after the apply.
                  </p>
                  <ObjectList result={shown.prune} done={!!done} onOpenObject={onOpenObject} />
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {outcome === "applied" ? "Done" : "Cancel"}
          </Button>
          {outcome !== "applied" && (
            <>
              <Button variant="outline" onClick={preview} disabled={run.isPending || !ready}>
                {run.isPending && !previewCurrent && <Loader2 className="mr-2 size-4 animate-spin" />}
                Preview
              </Button>
              <Button
                variant={op === "uninstall" ? "destructive" : "default"}
                onClick={commit}
                disabled={run.isPending || !previewCurrent || plan?.apply.outcome !== "validated"}
                title={
                  !previewCurrent
                    ? "Preview first"
                    : plan?.apply.outcome !== "validated"
                      ? "Fix the errors in the preview first"
                      : changes + pruned === 0 && op !== "uninstall"
                        ? "Nothing would change — this records a new revision"
                        : undefined
                }
              >
                {run.isPending && previewCurrent && <Loader2 className="mr-2 size-4 animate-spin" />}
                {commitLabel}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ObjectList({
  result,
  done,
  onOpenObject,
}: {
  result: ApplyResult;
  done: boolean;
  onOpenObject?: (target: OpenObjectTarget) => void;
}) {
  return (
    <ul className="overflow-hidden rounded-lg border border-border bg-card">
      {result.objects.map((o) => (
        <ObjectRow
          key={`${o.key}-${result.dryRun}`}
          object={o}
          defaultOpen={result.objects.length === 1 || o.status === "failed"}
          {...(onOpenObject && done ? { onOpenObject } : {})}
        />
      ))}
    </ul>
  );
}
