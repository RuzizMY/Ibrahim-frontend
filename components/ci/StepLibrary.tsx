"use client";

// docs/CI_GAPS.md G8 — the workspace step library: private, versioned steps
// (`uses: ws/lint-node@2`) and job templates (`jobs.test.uses: ws/node-ci@1`).
// Versions are immutable — editing publishes the next one — and a pipeline
// pins one, so this page says which pipelines are behind and what changed.

import { useMemo, useState } from "react";
import Editor from "@monaco-editor/react";
import { BookCopy, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { EmptyState, Notice, Panel, StatusPill, confirmAction } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  useCreateLibraryItem,
  useDeleteLibraryItem,
  usePipelineLibrary,
  usePipelineLibraryDiff,
  usePipelineLibraryItem,
  usePipelineLibraryUsage,
  usePublishLibraryVersion,
  useUpgradeLibraryPins,
} from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";
import type { LibraryItem, LibraryKind } from "@/lib/api/endpoints/pipelines";
import { LibraryStarters, StartersHeading } from "@/components/ci/LibraryStarters";
import { LibraryDuplicates } from "@/components/ci/LibraryDuplicates";
import { IBRAHIM_MONACO_THEME, defineIbrahimTheme } from "@/lib/monaco-theme";
import { cn } from "@/lib/utils";

const EXAMPLE: Record<LibraryKind, string> = {
  step: `# A library step: expands in place of \`uses: ws/<name>@<version>\`
inputs:
  - name: dir
    type: string
    required: true
    description: folder to lint
steps:
  - name: Install
    run: cd \${{ inputs.dir }} && npm ci
  - name: Lint
    run: cd \${{ inputs.dir }} && npx eslint .
`,
  job: `# A job template: a job that says \`uses: ws/<name>@<version>\` gets this body
inputs:
  - name: node
    type: number
    default: 20
job:
  runsOn: node-\${{ inputs.node }}
  steps:
    - uses: checkout
    - uses: install
    - run: npm test
`,
};

function YamlEditor({ value, onChange, readOnly }: { value: string; onChange?: (v: string) => void; readOnly?: boolean }) {
  return (
    <div className="h-72 overflow-hidden rounded-lg border border-border">
      <Editor
        height="100%"
        defaultLanguage="yaml"
        theme={IBRAHIM_MONACO_THEME}
        beforeMount={defineIbrahimTheme}
        value={value}
        onChange={(next) => onChange?.(next ?? "")}
        options={{
          readOnly,
          minimap: { enabled: false },
          fontSize: 13,
          fontFamily: "var(--font-mono)",
          scrollBeyondLastLine: false,
          padding: { top: 12, bottom: 12 },
          tabSize: 2,
        }}
      />
    </div>
  );
}

export function StepLibrary({ canWrite }: { canWrite: boolean }) {
  const listQ = usePipelineLibrary();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const items = listQ.data?.data ?? [];

  return (
    <Panel
      title="Step library"
      description="Private, versioned steps and job templates. A pipeline pins a version, so publishing never changes a build that did not ask for it."
      icon={<BookCopy />}
      meta={
        canWrite ? (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" /> New item
          </Button>
        ) : null
      }
    >
      <QueryState isLoading={listQ.isLoading} isError={listQ.isError} error={listQ.error} onRetry={() => void listQ.refetch()}>
        {items.length === 0 ? (
          <EmptyState
            icon={<BookCopy />}
            title="Nothing in the library yet"
            description="Add a starter below, or write a step once — install, lint, test — and use it in every pipeline as ws/<name>@1."
            action={
              canWrite ? (
                <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
                  <Plus className="size-3.5" /> New item
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Reference</TableHead>
                <TableHead className="w-[90px]">Kind</TableHead>
                <TableHead className="w-[90px]">Latest</TableHead>
                <TableHead>Inputs</TableHead>
                <TableHead>Description</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id} className="cursor-pointer hover:bg-muted/40" onClick={() => setOpenId(item.id)}>
                  <TableCell className="font-mono text-xs text-foreground">
                    {item.ref}@{item.latestVersion}
                  </TableCell>
                  <TableCell>
                    <StatusPill status="neutral" className="w-[74px] justify-center">
                      {item.kind}
                    </StatusPill>
                  </TableCell>
                  <TableCell className="tabular-nums text-xs">v{item.latestVersion}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {item.inputs.length === 0 ? "—" : item.inputs.map((i) => (i.required ? `${i.name}*` : i.name)).join(", ")}
                  </TableCell>
                  <TableCell className="max-w-[320px] truncate text-xs text-muted-foreground">{item.description || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryState>

      <div className="mt-5 border-t border-border pt-4 empty:hidden">
        <LibraryDuplicates canWrite={canWrite} onCreated={(item) => setOpenId(item.id)} />
      </div>

      <div className="mt-5 space-y-3 border-t border-border pt-4">
        <StartersHeading />
        <LibraryStarters canWrite={canWrite} onAdded={(item) => setOpenId(item.id)} />
      </div>

      <CreateItemDialog open={creating} onOpenChange={setCreating} onCreated={(id) => setOpenId(id)} />
      <ItemDialog id={openId} item={items.find((i) => i.id === openId) ?? null} canWrite={canWrite} onClose={() => setOpenId(null)} />
    </Panel>
  );
}

function CreateItemDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const create = useCreateLibraryItem();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<LibraryKind>("step");
  const [description, setDescription] = useState("");
  const [source, setSource] = useState(EXAMPLE.step);
  const [touched, setTouched] = useState(false);

  async function submit() {
    try {
      const item = await create.mutateAsync({ name, kind, description, source });
      toast.success(`Published ${item.ref}@1`);
      onOpenChange(false);
      setName("");
      setDescription("");
      setTouched(false);
      onCreated(item.id);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not create the item");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New library item</DialogTitle>
          <DialogDescription>
            Shell and built-in steps only. A library item cannot use another one, and it is checked as a pipeline would be.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-[1fr_140px] gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="lint-node" className="font-mono text-xs" />
            <p className="text-[11px] text-muted-foreground">Used as ws/{name || "<name>"}@1 — it cannot be renamed.</p>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Kind</Label>
            <Select
              value={kind}
              onValueChange={(v) => {
                const next = (v ?? "step") as LibraryKind;
                setKind(next);
                if (!touched) setSource(EXAMPLE[next]);
              }}
            >
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="step">Step</SelectItem>
                <SelectItem value="job">Job template</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Description</Label>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} className="text-xs" />
        </div>
        <YamlEditor
          value={source}
          onChange={(v) => {
            setSource(v);
            setTouched(true);
          }}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button className="cta" onClick={submit} disabled={!name || create.isPending}>
            {create.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            Publish v1
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ItemDialog({
  id,
  item,
  canWrite,
  onClose,
}: {
  id: string | null;
  item: LibraryItem | null;
  canWrite: boolean;
  onClose: () => void;
}) {
  const detailQ = usePipelineLibraryItem(id);
  const usageQ = usePipelineLibraryUsage(id);
  const publish = usePublishLibraryVersion(id ?? "");
  const upgrade = useUpgradeLibraryPins(id ?? "");
  const remove = useDeleteLibraryItem();
  const versions = detailQ.data?.versions ?? [];
  const latest = versions[0]?.version ?? 0;
  const [draft, setDraft] = useState<string | null>(null);
  const [changelog, setChangelog] = useState("");
  const [compare, setCompare] = useState<{ from: number; to: number } | null>(null);
  const pair = compare ?? (latest > 1 ? { from: latest - 1, to: latest } : null);
  const diffQ = usePipelineLibraryDiff(id, pair?.from ?? null, pair?.to ?? null);
  const behindIds = useMemo(
    () => [...new Set((usageQ.data?.data ?? []).filter((u) => u.behind > 0).map((u) => u.projectId))],
    [usageQ.data],
  );

  // a pin moves only when a person says so — this is that, for several pipelines at once
  async function upgradePins(projectIds: string[]) {
    const ref = detailQ.data?.ref ?? item?.ref ?? "this item";
    const one = projectIds.length === 1;
    const projectName = one ? usageQ.data?.data.find((u) => u.projectId === projectIds[0])?.projectName : undefined;
    if (
      !(await confirmAction({
        title: one
          ? `Upgrade ${projectName ?? "this pipeline"} to ${ref}@${latest}?`
          : `Upgrade ${projectIds.length} pipelines to ${ref}@${latest}?`,
        description: `${one ? "The pipeline is" : `Each of the ${projectIds.length} pipelines is`} saved with the new version straight away; its next build runs it. One that no longer fits is left as it is.`,
        confirmLabel: one ? "Upgrade" : `Upgrade ${projectIds.length}`,
      }))
    )
      return;
    try {
      const res = await upgrade.mutateAsync({ projectIds });
      const moved = res.results.filter((r) => r.status === "updated");
      const refused = res.results.filter((r) => r.status === "refused");
      if (moved.length) toast.success(`${moved.map((r) => r.projectName).join(", ")} now on v${res.to}`);
      for (const r of refused) toast.error(`${r.projectName}: ${r.reason ?? "refused"}`);
      await usageQ.refetch();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not upgrade");
    }
  }

  const close = () => {
    setDraft(null);
    setChangelog("");
    setCompare(null);
    onClose();
  };

  async function submitVersion() {
    if (draft === null) return;
    try {
      const v = await publish.mutateAsync({ source: draft, changelog });
      toast.success(`Published ${item?.ref ?? "item"}@${v.version}`);
      setDraft(null);
      setChangelog("");
      setCompare(null);
      await Promise.all([detailQ.refetch(), usageQ.refetch()]);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not publish");
    }
  }

  return (
    <Dialog open={!!id} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="font-mono">{detailQ.data?.ref ?? item?.ref ?? "…"}</DialogTitle>
          <DialogDescription>{detailQ.data?.description || "No description."}</DialogDescription>
        </DialogHeader>

        <QueryState isLoading={detailQ.isLoading} isError={detailQ.isError} error={detailQ.error} onRetry={() => void detailQ.refetch()}>
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
            <section className="space-y-1.5">
              <h3 className="text-xs font-medium text-foreground">Used by</h3>
              <QueryState isLoading={usageQ.isLoading} isError={usageQ.isError} error={usageQ.error} onRetry={() => void usageQ.refetch()}>
                {(usageQ.data?.data ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground">No stored pipeline pins this item.</p>
                ) : (
                  <div className="space-y-1">
                    {usageQ.data!.data.map((u) => (
                      <div key={`${u.projectId}:${u.version}`} className="flex items-center gap-2 text-xs">
                        <span className="text-foreground">{u.projectName}</span>
                        <span className="tabular-nums text-muted-foreground">@{u.version}</span>
                        {u.behind > 0 ? (
                          <StatusPill status="warn">{u.behind} behind</StatusPill>
                        ) : (
                          <StatusPill status="ok">latest</StatusPill>
                        )}
                        <span className="truncate text-[11px] text-muted-foreground">{u.where.join(" · ")}</span>
                        {canWrite && u.behind > 0 && (
                          <Button
                            size="xs"
                            variant="ghost"
                            className="ml-auto shrink-0"
                            disabled={upgrade.isPending}
                            onClick={() => void upgradePins([u.projectId])}
                          >
                            Upgrade to v{latest}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {(usageQ.data?.unscanned ?? 0) > 0 && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {usageQ.data!.unscanned} pipeline(s) read their definition from the repository and are not listed.
                  </p>
                )}
              </QueryState>
              {behindIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/15 bg-warn/10 px-3 py-2">
                  <p className="text-[11px] text-warn">
                    {behindIds.length === 1 ? "1 pipeline is" : `${behindIds.length} pipelines are`} on an older version. Read
                    what changed below, then move them — each is re-checked against v{latest} and one that no longer fits is
                    left as it is.
                  </p>
                  {canWrite && behindIds.length > 1 && (
                    <Button size="xs" variant="outline" disabled={upgrade.isPending} onClick={() => void upgradePins(behindIds)}>
                      {upgrade.isPending && <Loader2 className="size-3 animate-spin" />}
                      Upgrade all to v{latest}
                    </Button>
                  )}
                </div>
              )}
            </section>

            {pair && (
              <section className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-medium text-foreground">What changed</h3>
                  <Select
                    value={String(pair.from)}
                    onValueChange={(v) => setCompare({ from: Number(v ?? pair.from), to: pair.to })}
                  >
                    <SelectTrigger size="sm" className="h-7 w-[90px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {versions.map((v) => (
                        <SelectItem key={v.version} value={String(v.version)}>
                          v{v.version}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="text-xs text-muted-foreground">→</span>
                  <Select value={String(pair.to)} onValueChange={(v) => setCompare({ from: pair.from, to: Number(v ?? pair.to) })}>
                    <SelectTrigger size="sm" className="h-7 w-[90px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {versions.map((v) => (
                        <SelectItem key={v.version} value={String(v.version)}>
                          v{v.version}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {pair.from === pair.to ? (
                  <p className="text-xs text-muted-foreground">Pick two different versions.</p>
                ) : (
                  <QueryState isLoading={diffQ.isLoading} isError={diffQ.isError} error={diffQ.error} onRetry={() => void diffQ.refetch()}>
                    <pre className="max-h-64 overflow-auto rounded-lg border border-border bg-card p-2 font-mono text-[11px] leading-5">
                      {(diffQ.data?.lines ?? []).map((l, i) => (
                        <div
                          key={i}
                          className={cn(
                            "whitespace-pre-wrap",
                            l.op === "+" && "bg-ok/10 text-ok",
                            l.op === "-" && "bg-error/10 text-error",
                            l.op === " " && "text-muted-foreground",
                          )}
                        >
                          {l.op} {l.text}
                        </div>
                      ))}
                    </pre>
                  </QueryState>
                )}
              </section>
            )}

            <section className="space-y-1.5">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-medium text-foreground">{draft === null ? `v${latest}` : `New version — v${latest + 1}`}</h3>
                {canWrite && draft === null && (
                  <Button size="sm" variant="outline" className="ml-auto" onClick={() => setDraft(versions[0]?.source ?? "")}>
                    Edit as v{latest + 1}
                  </Button>
                )}
              </div>
              {draft === null ? (
                <>
                  <YamlEditor value={versions[0]?.source ?? ""} readOnly />
                  {versions[0]?.changelog && <p className="text-xs text-muted-foreground">{versions[0].changelog}</p>}
                </>
              ) : (
                <>
                  <YamlEditor value={draft} onChange={setDraft} />
                  <Input
                    value={changelog}
                    onChange={(e) => setChangelog(e.target.value)}
                    placeholder="What changed, for the people pinned to an older version"
                    className="text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setDraft(null)}>
                      Cancel
                    </Button>
                    <Button size="sm" className="cta" onClick={submitVersion} disabled={publish.isPending}>
                      {publish.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                      Publish v{latest + 1}
                    </Button>
                  </div>
                </>
              )}
            </section>

            {canWrite && (
              <section className="border-t border-border pt-3">
                {(usageQ.data?.data ?? []).length > 0 ? (
                  <Notice tone="neutral">Pinned by a pipeline, so it cannot be deleted — remove it from those first.</Notice>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={remove.isPending}
                    onClick={async () => {
                      try {
                        await remove.mutateAsync(id!);
                        toast.success("Deleted");
                        close();
                      } catch (err) {
                        toast.error(isApiError(err) ? err.message : "Could not delete");
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                )}
              </section>
            )}
          </div>
        </QueryState>
      </DialogContent>
    </Dialog>
  );
}
