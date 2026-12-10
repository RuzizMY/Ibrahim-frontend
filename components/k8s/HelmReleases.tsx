"use client";

// Helm releases on one cluster (KUBERNETES.md §9).
//
// The list is read straight off the cluster's own `helm.sh/release.v1` Secrets,
// so a release made with the helm CLI shows up here and one made here shows up in
// `helm list` — there is no second record to drift. Hooks are listed and never
// run, and the detail view says so rather than leaving a silent gap.

import { useState } from "react";
import Editor from "@monaco-editor/react";
import { Download, Loader2, Package, Plus, RotateCcw, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { Frame, Meta, StatusPill, confirmAction, type Status } from "@/components/ops";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useAddHelmRepo,
  useHelmRelease,
  useHelmReleases,
  useHelmRepos,
  useRemoveHelmRepo,
} from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { HelmReleaseStatus } from "@/lib/api/endpoints/k8s";
import { defineIbrahimTheme, IBRAHIM_MONACO_THEME } from "@/lib/monaco-theme";
import { cn } from "@/lib/utils";

import { EDITOR_OPTIONS, type OpenObjectTarget } from "./ApplyManifestDialog";
import { HelmReleaseDialog, type HelmDialogTarget } from "./HelmReleaseDialog";
import { FrameTable, Notice, relTime } from "./shared";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const STATUS_TONE: Record<HelmReleaseStatus, Status> = {
  deployed: "ok",
  superseded: "neutral",
  failed: "error",
  uninstalled: "neutral",
  "pending-install": "warn",
  "pending-upgrade": "warn",
};

const SUGGESTED_REPOS = [
  { name: "ingress-nginx", url: "https://kubernetes.github.io/ingress-nginx" },
  { name: "jetstack", url: "https://charts.jetstack.io" },
  { name: "prometheus-community", url: "https://prometheus-community.github.io/helm-charts" },
  { name: "grafana", url: "https://grafana.github.io/helm-charts" },
  { name: "argo", url: "https://argoproj.github.io/argo-helm" },
];

export function HelmReleases({
  clusterId,
  namespaces,
  crumbs,
  onOpenObject,
}: {
  clusterId: string;
  namespaces: string[];
  crumbs: string[];
  onOpenObject?: (target: OpenObjectTarget) => void;
}) {
  const [namespace, setNamespace] = useState("");
  const releases = useHelmReleases(clusterId, namespace || undefined);
  const [dialog, setDialog] = useState<HelmDialogTarget | null>(null);
  const [reposOpen, setReposOpen] = useState(false);
  const [selected, setSelected] = useState<{ namespace: string; name: string } | null>(null);

  const items = releases.data?.items ?? [];

  return (
    <>
      <Frame
        crumbs={[...crumbs, "Helm"]}
        right={
          <span className="flex items-center gap-2">
            <Meta parts={[`${items.length} release${items.length === 1 ? "" : "s"}`, "read from the cluster"]} />
            <Button variant="ghost" size="sm" onClick={() => setReposOpen(true)}>
              <Package className="mr-1.5 size-3.5" />
              Repositories
            </Button>
            <Button size="sm" onClick={() => setDialog({ op: "install" })}>
              <Plus className="mr-1.5 size-3.5" />
              Install chart
            </Button>
          </span>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-muted-foreground">
            Releases are the <code className="font-mono">helm.sh/release.v1</code> Secrets on the cluster, so the helm CLI
            and this screen always agree. Hooks are listed but not run.
          </p>
          <div className="w-52">
            <Label className="sr-only">Namespace</Label>
            <Select value={namespace} onValueChange={(v) => setNamespace(v ?? "")}>
              <SelectTrigger className="w-full text-xs" aria-label="Namespace"><SelectValue /></SelectTrigger>
              <SelectContent searchPlaceholder="Search namespaces…">
                <SelectItem value="" className="text-xs">All namespaces</SelectItem>
                {namespaces.map((ns) => (
                  <SelectItem key={ns} value={ns} className="text-xs">
                    {ns}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <QueryState
          isLoading={releases.isLoading}
          isError={releases.isError}
          error={releases.error}
          isEmpty={items.length === 0}
          emptyIcon={Package}
          emptyTitle="No Helm releases"
          emptyText="Install a chart from a repository, or point at a cluster where helm has already been used."
          emptyAction={
            <Button size="sm" onClick={() => setDialog({ op: "install" })}>
              Install chart
            </Button>
          }
        >
          <FrameTable>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">release</TableHead>
                  <TableHead>namespace</TableHead>
                  <TableHead>chart</TableHead>
                  <TableHead>app version</TableHead>
                  <TableHead className="text-right">revision</TableHead>
                  <TableHead>status</TableHead>
                  <TableHead className="pr-4">updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((r) => (
                  <TableRow
                    key={`${r.namespace}/${r.name}`}
                    className="cursor-pointer"
                    onClick={() => setSelected({ namespace: r.namespace, name: r.name })}
                  >
                    <TableCell className="pl-4 text-xs text-foreground">{r.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{r.namespace}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {r.chart}-{r.chartVersion}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums text-muted-foreground">{r.appVersion || "—"}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums text-muted-foreground">{r.revision}</TableCell>
                    <TableCell>
                      <StatusPill status={STATUS_TONE[r.status] ?? "neutral"} className="w-[74px] justify-center">
                        {r.status}
                      </StatusPill>
                    </TableCell>
                    <TableCell className="pr-4 text-xs text-fg-subtle">{relTime(r.updated)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </FrameTable>
        </QueryState>
      </Frame>

      <ReleaseDetailDialog
        clusterId={clusterId}
        selected={selected}
        onClose={() => setSelected(null)}
        onAction={(t) => {
          setSelected(null);
          setDialog(t);
        }}
      />
      <HelmReleaseDialog
        clusterId={clusterId}
        target={dialog}
        namespaces={namespaces}
        onClose={() => setDialog(null)}
        {...(onOpenObject ? { onOpenObject } : {})}
      />
      <ReposDialog open={reposOpen} onClose={() => setReposOpen(false)} />
    </>
  );
}

// ---- release detail --------------------------------------------------------------

function ReleaseDetailDialog({
  clusterId,
  selected,
  onClose,
  onAction,
}: {
  clusterId: string;
  selected: { namespace: string; name: string } | null;
  onClose: () => void;
  onAction: (target: HelmDialogTarget) => void;
}) {
  if (!selected) return null;
  return <ReleaseDetailBody key={`${selected.namespace}/${selected.name}`} clusterId={clusterId} selected={selected} onClose={onClose} onAction={onAction} />;
}

function ReleaseDetailBody({
  clusterId,
  selected,
  onClose,
  onAction,
}: {
  clusterId: string;
  selected: { namespace: string; name: string };
  onClose: () => void;
  onAction: (target: HelmDialogTarget) => void;
}) {
  const [revision, setRevision] = useState<number | undefined>();
  const [view, setView] = useState<"values" | "manifest" | "objects">("values");
  const detail = useHelmRelease(clusterId, selected.namespace, selected.name, revision);
  const d = detail.data;
  const latest = d?.history[0]?.revision;
  const viewing = d?.release.revision;
  const isLatest = viewing !== undefined && viewing === latest;
  const live = d?.history[0]?.status === "deployed" || d?.history[0]?.status === "failed";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>
            {selected.name} <span className="text-fg-subtle">· {selected.namespace}</span>
          </DialogTitle>
          <DialogDescription>
            {d
              ? `${d.release.chart}-${d.release.chartVersion}${d.release.appVersion ? ` · app ${d.release.appVersion}` : ""} · revision ${d.release.revision}`
              : "Loading the release…"}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[72vh] space-y-3 overflow-y-auto pr-1">
          {detail.isLoading && (
            <div className="flex items-center justify-center py-10 text-xs text-fg-subtle">
              <Loader2 className="mr-2 size-4 animate-spin" />
              Loading…
            </div>
          )}
          {detail.isError && (
            <Notice tone="error">{isApiError(detail.error) ? detail.error.message : "Could not load the release"}</Notice>
          )}
          {d && (
            <>
              {d.hooks.length > 0 && (
                <Notice>
                  {d.hooks.length} hook{d.hooks.length === 1 ? "" : "s"} ({d.hooks.map((h) => `${h.kind}/${h.name}`).join(", ")})
                  — not run by Ibrahim.
                </Notice>
              )}

              <div>
                <p className="mb-1 text-[11px] text-fg-subtle">History</p>
                <ul className="overflow-hidden rounded-lg border border-border bg-card">
                  {d.history.map((h) => (
                    <li
                      key={h.revision}
                      className={cn(
                        "flex items-center gap-2.5 border-b border-border px-3 py-1.5 text-xs last:border-b-0",
                        viewing === h.revision && "bg-elev-3",
                      )}
                    >
                      <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => setRevision(h.revision)}>
                        <span className="w-8 tabular-nums text-foreground">#{h.revision}</span>
                        <StatusPill status={STATUS_TONE[h.status] ?? "neutral"} className="w-[74px] justify-center">
                          {h.status}
                        </StatusPill>
                        <span className="text-muted-foreground">
                          {h.chart}-{h.chartVersion}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-fg-subtle">{h.description}</span>
                        <span className="shrink-0 text-fg-subtle">{relTime(h.updated)}</span>
                      </button>
                      {h.revision !== latest && live && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onAction({ op: "rollback", name: selected.name, namespace: selected.namespace, revision: h.revision })}
                        >
                          <RotateCcw className="mr-1.5 size-3.5" />
                          Roll back
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex rounded-md border border-border bg-elev-2 p-0.5 text-xs w-fit">
                {(["values", "manifest", "objects"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={view === v}
                    onClick={() => setView(v)}
                    className={cn("rounded px-2.5 py-1", view === v ? "bg-elev-3 text-foreground" : "text-muted-foreground hover:text-foreground")}
                  >
                    {v}
                  </button>
                ))}
              </div>

              {view === "objects" ? (
                <ul className="overflow-hidden rounded-lg border border-border bg-card">
                  {d.objects.map((o) => (
                    <li key={`${o.kind}/${o.namespace}/${o.name}`} className="flex gap-2 border-b border-border px-3 py-1.5 text-xs last:border-b-0">
                      <span className="text-foreground">
                        {o.kind}/{o.name}
                      </span>
                      {o.namespace && <span className="text-fg-subtle">· {o.namespace}</span>}
                      <span className="ml-auto text-fg-subtle">{o.apiVersion}</span>
                    </li>
                  ))}
                </ul>
              ) : view === "values" && d.valuesHidden ? (
                <Notice tone="info">Values often hold credentials, so they are shown to editors and above.</Notice>
              ) : (
                <div className="h-[300px] overflow-hidden rounded-lg border border-border">
                  <Editor
                    height="100%"
                    defaultLanguage="yaml"
                    theme={IBRAHIM_MONACO_THEME}
                    beforeMount={defineIbrahimTheme}
                    path={`${selected.name}-${viewing}-${view}`}
                    value={view === "values" ? (d.values?.trim() ? d.values : "# no values were set — the chart's defaults apply\n") : d.manifest}
                    options={{ ...EDITOR_OPTIONS, readOnly: true }}
                  />
                </div>
              )}
              {!isLatest && <p className="text-[11px] text-fg-subtle">Showing revision {viewing}, not the current one.</p>}
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {d && live && (
            <>
              <Button
                variant="outline"
                className="hover:text-error"
                onClick={() => onAction({ op: "uninstall", name: selected.name, namespace: selected.namespace })}
              >
                <Trash2 className="mr-1.5 size-3.5" />
                Uninstall
              </Button>
              <Button
                onClick={() =>
                  onAction({
                    op: "upgrade",
                    name: selected.name,
                    namespace: selected.namespace,
                    source: d.source,
                    values: d.values ?? "",
                  })
                }
              >
                <Download className="mr-1.5 size-3.5" />
                Upgrade
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- repositories ----------------------------------------------------------------

function ReposDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const repos = useHelmRepos();
  const add = useAddHelmRepo();
  const remove = useRemoveHelmRepo();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");

  const submit = async () => {
    try {
      await add.mutateAsync({ name: name.trim(), url: url.trim() });
      toast.success("Repository added", name);
      setName("");
      setUrl("");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not add the repository");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Chart repositories</DialogTitle>
          <DialogDescription>
            Shared by every cluster in this workspace. The server reads each repository&apos;s index.yaml, so adding one is an
            admin action. Public HTTP(S) repositories only — OCI registries and credentials are not supported yet.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-40 space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="jetstack" className="h-8 text-xs" />
            </div>
            <div className="min-w-56 flex-1 space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">URL</Label>
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://charts.example.com" className="h-8 text-xs" />
            </div>
            <Button size="sm" onClick={submit} disabled={!name.trim() || !url.trim() || add.isPending}>
              {add.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Plus className="mr-1.5 size-3.5" />}
              Add
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_REPOS.filter((s) => !(repos.data?.items ?? []).some((r) => r.name === s.name)).map((s) => (
              <button
                key={s.name}
                type="button"
                onClick={() => {
                  setName(s.name);
                  setUrl(s.url);
                }}
                className="rounded-md px-2 py-1 text-xs text-fg-subtle hover:bg-elev-3 hover:text-foreground"
              >
                {s.name}
              </button>
            ))}
          </div>

          <QueryState
            isLoading={repos.isLoading}
            isError={repos.isError}
            error={repos.error}
            isEmpty={(repos.data?.items.length ?? 0) === 0}
            emptyIcon={Package}
            emptyTitle="No repositories"
            emptyText="Add one above, or pick a suggestion."
          >
            <ul className="overflow-hidden rounded-lg border border-border bg-card">
              {(repos.data?.items ?? []).map((r) => (
                <li key={r.id} className="flex items-center gap-3 border-b border-border px-3 py-2 text-xs last:border-b-0">
                  <span className="w-36 shrink-0 truncate text-foreground">{r.name}</span>
                  <span className="min-w-0 flex-1 truncate text-fg-subtle">{r.url}</span>
                  {r.lastError ? (
                    <span className="max-w-48 truncate text-error" title={r.lastError}>
                      {r.lastError}
                    </span>
                  ) : (
                    <span className="text-fg-subtle">{r.lastSyncedAt ? `synced ${relTime(r.lastSyncedAt)}` : ""}</span>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="hover:bg-error/12 hover:text-error"
                    title="Remove"
                    onClick={async () => {
                      if (
                        !(await confirmAction({
                          title: `Remove the Helm repository ${r.name}?`,
                          description:
                            "Its charts are no longer offered for new installs. Releases already installed from it stay on their clusters.",
                          confirmLabel: "Remove repository",
                          tone: "danger",
                        }))
                      )
                        return;
                      try {
                        await remove.mutateAsync(r.id);
                      } catch (err) {
                        toast.error(isApiError(err) ? err.message : "Could not remove the repository");
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          </QueryState>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
