"use client";

// Create or edit a cluster blueprint (KUBERNETES.md §11).
//
// A blueprint is a declaration: charts with a PINNED version, and the values
// that must hold on every assigned cluster. Saving it installs nothing — each
// install or upgrade is still a reviewed Helm operation, one cluster at a time.
// What differs on one cluster (which servers take traffic, an entry address) is
// that cluster's override, merged over the blueprint's values, so a cluster
// states only its difference.

import { useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";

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
import { Textarea } from "@/components/ui/textarea";
import { useAddons, useClusters, useHelmCharts, useHelmRepos, useSaveBlueprint } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { Addon, Blueprint, BlueprintInput } from "@/lib/api/endpoints/k8s";

import { Notice } from "./shared";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface ItemDraft {
  id: string;
  addon?: string;
  repoId?: string;
  chart: string;
  version: string;
  releaseName: string;
  namespace: string;
  values: string;
}

interface OverrideDraft {
  skip: boolean;
  values: string;
}

type ClusterDrafts = Record<string, Record<string, OverrideDraft>>;

const NAME_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const YAML_CLASS = "min-h-20 font-mono text-xs md:text-xs";

/** Lowercase, dashes, 40 characters, and not one already taken — overrides are keyed by it. */
function itemId(base: string, taken: Set<string>): string {
  const slug =
    base
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "item";
  let id = slug;
  for (let i = 2; taken.has(id); i++) id = `${slug}-${i}`;
  return id;
}

export function BlueprintDialog({
  open,
  blueprint,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** null creates one */
  blueprint: Blueprint | null;
  onClose: () => void;
  onSaved?: (bp: Blueprint) => void;
}) {
  if (!open) return null;
  return <BlueprintForm key={blueprint?.id ?? "new"} blueprint={blueprint} onClose={onClose} onSaved={onSaved} />;
}

function BlueprintForm({
  blueprint,
  onClose,
  onSaved,
}: {
  blueprint: Blueprint | null;
  onClose: () => void;
  onSaved?: (bp: Blueprint) => void;
}) {
  const addons = useAddons();
  const clusters = useClusters();
  const save = useSaveBlueprint();

  const [name, setName] = useState(blueprint?.name ?? "");
  const [description, setDescription] = useState(blueprint?.description ?? "");
  const [items, setItems] = useState<ItemDraft[]>(
    () => blueprint?.items.map((i) => ({ ...i, values: i.values ?? "" })) ?? [],
  );
  const [assigned, setAssigned] = useState<ClusterDrafts>(() =>
    Object.fromEntries(
      (blueprint?.clusters ?? []).map((c) => [
        c.clusterId,
        Object.fromEntries(
          Object.entries(c.overrides).map(([k, o]) => [k, { skip: o.skip === true, values: o.values ?? "" }]),
        ),
      ]),
    ),
  );
  const [error, setError] = useState<string | null>(null);

  const catalog = useMemo(() => addons.data?.items ?? [], [addons.data]);
  const byAddon = useMemo(() => new Map(catalog.map((a) => [a.id, a])), [catalog]);
  const unused = catalog.filter((a) => !items.some((i) => i.addon === a.id));
  const clusterList = clusters.data?.items ?? [];

  const patch = (id: string, change: Partial<ItemDraft>) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...change } : i)));

  const addAddon = (a: Addon) =>
    setItems((prev) => [
      ...prev,
      {
        id: itemId(a.id, new Set(prev.map((i) => i.id))),
        addon: a.id,
        chart: a.chart,
        version: a.version,
        releaseName: a.releaseName,
        namespace: a.namespace,
        values: a.defaultValues,
      },
    ]);

  const addCustom = () =>
    setItems((prev) => [
      ...prev,
      {
        id: itemId("chart", new Set(prev.map((i) => i.id))),
        repoId: "",
        chart: "",
        version: "",
        releaseName: "",
        namespace: "default",
        values: "",
      },
    ]);

  const remove = (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
    // an override naming an item that is gone would be refused on save
    setAssigned((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([cid, o]) => [cid, Object.fromEntries(Object.entries(o).filter(([k]) => k !== id))]),
      ),
    );
  };

  const toggleCluster = (clusterId: string) =>
    setAssigned((prev) => {
      if (!(clusterId in prev)) return { ...prev, [clusterId]: {} };
      const next = { ...prev };
      delete next[clusterId];
      return next;
    });

  const setOverride = (clusterId: string, id: string, change: Partial<OverrideDraft>) =>
    setAssigned((prev) => ({
      ...prev,
      [clusterId]: {
        ...prev[clusterId],
        [id]: { ...(prev[clusterId]?.[id] ?? { skip: false, values: "" }), ...change },
      },
    }));

  const problem = (() => {
    if (!name.trim()) return "Give the blueprint a name";
    for (const i of items) {
      const label = i.chart || "a chart";
      if (!i.addon && !i.repoId) return `Pick the repository ${label} comes from`;
      if (!i.chart) return "Every item needs a chart";
      if (!i.version.trim()) return `Pin a version for ${label}`;
      if (!NAME_PATTERN.test(i.releaseName) || i.releaseName.length > 53)
        return `${label}: the release name must be lowercase letters, digits and dashes`;
      if (!NAME_PATTERN.test(i.namespace)) return `${label}: the namespace is not valid`;
    }
    const releases = items.map((i) => `${i.namespace}/${i.releaseName}`);
    const twice = releases.find((r, n) => releases.indexOf(r) !== n);
    if (twice) return `Two items would both be the release ${twice}`;
    return null;
  })();

  const submit = async () => {
    setError(null);
    const body: BlueprintInput = {
      name: name.trim(),
      description,
      items: items.map((i) => ({
        id: i.id,
        ...(i.addon ? { addon: i.addon } : { repoId: i.repoId }),
        chart: i.chart,
        version: i.version.trim(),
        releaseName: i.releaseName,
        namespace: i.namespace,
        values: i.values,
      })),
      clusters: Object.entries(assigned).map(([clusterId, overrides]) => ({
        clusterId,
        // only what actually differs is stored
        overrides: Object.fromEntries(
          Object.entries(overrides)
            .filter(([, o]) => o.skip || o.values.trim())
            .map(([k, o]) => [k, { ...(o.skip ? { skip: true } : {}), ...(o.values.trim() ? { values: o.values } : {}) }]),
        ),
      })),
    };
    try {
      const saved = await save.mutateAsync({ id: blueprint?.id ?? null, body });
      toast.success(blueprint ? "Blueprint saved" : "Blueprint created", saved.name);
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(isApiError(err) ? err.message : "The blueprint could not be saved");
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{blueprint ? `Edit ${blueprint.name}` : "New blueprint"}</DialogTitle>
          <DialogDescription>
            What every assigned cluster should run. Saving installs nothing: each cluster is then measured against this,
            and an install or upgrade is previewed and applied one cluster at a time.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[70vh] space-y-5 overflow-y-auto pr-1">
          <div className="grid gap-3 sm:grid-cols-[240px_1fr]">
            <div className="space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Production baseline" className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">Description</Label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Who this is for and why these add-ons"
                className="h-8 text-xs"
              />
            </div>
          </div>

          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[13px] font-medium text-foreground">Add-ons</h3>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={null}
                  onValueChange={(v) => {
                    const a = byAddon.get(v ?? "");
                    if (a) addAddon(a);
                  }}
                  disabled={unused.length === 0}
                >
                  <SelectTrigger className="w-56 text-xs" aria-label="Add from the catalog">
                    <SelectValue placeholder={unused.length ? "Add from the catalog…" : "Every catalog add-on is listed"} />
                  </SelectTrigger>
                  <SelectContent searchPlaceholder="Search add-ons…">
                    {unused.map((a) => (
                      <SelectItem key={a.id} value={a.id} className="text-xs">
                        {a.title} · {a.version}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button variant="outline" size="sm" onClick={addCustom}>
                  <Plus className="mr-1.5 size-3.5" />
                  Another chart
                </Button>
              </div>
            </div>

            {items.length === 0 && (
              <p className="rounded-lg border border-border bg-elev-2 px-3 py-4 text-xs text-fg-subtle">
                Nothing yet. Add an entry from the catalog, or any chart from a repository this workspace has registered.
              </p>
            )}

            {items.map((item) => {
              const addon = item.addon ? byAddon.get(item.addon) : undefined;
              return (
                <div key={item.id} className="space-y-3 rounded-lg border border-border bg-elev-2 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13px] text-foreground">{addon?.title ?? (item.chart || "A chart from a repository")}</p>
                      {addon && <p className="mt-0.5 text-xs text-muted-foreground">{addon.description}</p>}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="hover:bg-error/12 hover:text-error"
                      onClick={() => remove(item.id)}
                      title="Remove from the blueprint"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>

                  {!item.addon && <ChartSource item={item} onChange={(change) => patch(item.id, change)} />}

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-normal text-fg-subtle">Pinned version</Label>
                      <Input
                        value={item.version}
                        onChange={(e) => patch(item.id, { version: e.target.value })}
                        placeholder="1.2.3"
                        className="h-8 text-xs tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-normal text-fg-subtle">Release name</Label>
                      <Input
                        value={item.releaseName}
                        onChange={(e) => patch(item.id, { releaseName: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-normal text-fg-subtle">Namespace</Label>
                      <Input
                        value={item.namespace}
                        onChange={(e) => patch(item.id, { namespace: e.target.value })}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] font-normal text-fg-subtle">
                      Values that must hold on every cluster — only the keys named here are compared
                    </Label>
                    <Textarea
                      value={item.values}
                      onChange={(e) => patch(item.id, { values: e.target.value })}
                      placeholder="# YAML. Leave empty to require only the version."
                      spellCheck={false}
                      className={YAML_CLASS}
                    />
                  </div>

                  {addon?.notes.map((note) => (
                    <p key={note} className="text-xs text-fg-subtle">
                      {note}
                    </p>
                  ))}
                </div>
              );
            })}
          </section>

          <section className="space-y-2">
            <h3 className="text-[13px] font-medium text-foreground">Clusters</h3>
            {clusterList.length === 0 && !clusters.isLoading && (
              <p className="text-xs text-fg-subtle">No cluster is connected yet. The blueprint can be saved and assigned later.</p>
            )}
            {clusterList.map((cluster) => {
              const on = cluster.id in assigned;
              const overrides = assigned[cluster.id] ?? {};
              const differs = Object.values(overrides).filter((o) => o.skip || o.values.trim()).length;
              return (
                <div key={cluster.id} className="rounded-lg border border-border bg-elev-2">
                  <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-xs">
                    <input type="checkbox" checked={on} onChange={() => toggleCluster(cluster.id)} className="accent-primary" />
                    <span className="text-foreground">{cluster.name}</span>
                    <span className="text-fg-subtle">
                      {cluster.provider}
                      {cluster.version ? ` · ${cluster.version}` : ""}
                    </span>
                  </label>
                  {on && items.length > 0 && (
                    <details className="border-t border-border px-3 py-2">
                      <summary className="cursor-pointer text-xs text-muted-foreground">
                        What differs on this cluster
                        {differs > 0 && <span className="tabular-nums text-fg-subtle"> · {differs}</span>}
                      </summary>
                      <div className="mt-2 space-y-3">
                        {items.map((item) => {
                          const o = overrides[item.id] ?? { skip: false, values: "" };
                          return (
                            <div key={item.id} className="space-y-1.5">
                              <div className="flex items-center justify-between gap-3 text-xs">
                                <span className="text-foreground">{item.chart || item.id}</span>
                                <label className="flex items-center gap-2 text-muted-foreground">
                                  <input
                                    type="checkbox"
                                    checked={o.skip}
                                    onChange={(e) => setOverride(cluster.id, item.id, { skip: e.target.checked })}
                                    className="accent-primary"
                                  />
                                  Skip on this cluster
                                </label>
                              </div>
                              {!o.skip && (
                                <Textarea
                                  value={o.values}
                                  onChange={(e) => setOverride(cluster.id, item.id, { values: e.target.value })}
                                  placeholder="# YAML merged over the blueprint's values — only this cluster's difference"
                                  spellCheck={false}
                                  className={YAML_CLASS}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </section>

          {error && <Notice tone="error">{error}</Notice>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={save.isPending || problem !== null} title={problem ?? undefined}>
            {save.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
            {blueprint ? "Save" : "Create blueprint"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Repository + chart for an item that is not from the catalog. Picking a suggestion fills the newest version in. */
function ChartSource({ item, onChange }: { item: ItemDraft; onChange: (change: Partial<ItemDraft>) => void }) {
  const repos = useHelmRepos();
  const charts = useHelmCharts(item.repoId || null, item.chart);
  const list = repos.data?.items ?? [];
  const listId = `blueprint-charts-${item.id}`;

  if (!repos.isLoading && list.length === 0) {
    return (
      <Notice tone="info">
        No chart repository is registered. An admin can add one from a cluster&apos;s Helm tab → Repositories.
      </Notice>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
      <div className="space-y-1">
        <Label className="text-[11px] font-normal text-fg-subtle">Repository</Label>
        <Select
          value={item.repoId || null}
          onValueChange={(v) => onChange({ repoId: v ?? "", chart: "", version: "" })}
        >
          <SelectTrigger className="w-full text-xs" aria-label="Repository">
            <SelectValue placeholder="Pick a repository" />
          </SelectTrigger>
          <SelectContent searchPlaceholder="Search repositories…">
            {list.map((r) => (
              <SelectItem key={r.id} value={r.id} className="text-xs">
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label className="text-[11px] font-normal text-fg-subtle">Chart</Label>
        <Input
          value={item.chart}
          list={listId}
          disabled={!item.repoId}
          onChange={(e) => {
            const chart = e.target.value;
            const hit = charts.data?.items.find((c) => c.name === chart);
            onChange({
              chart,
              // a suggestion carries its newest stable version; the pin stays editable
              ...(hit && !item.version ? { version: hit.version } : {}),
              ...(hit && !item.releaseName ? { releaseName: hit.name.slice(0, 53) } : {}),
            });
          }}
          placeholder={item.repoId ? "Type to search the repository" : "Pick a repository first"}
          className="h-8 text-xs"
        />
        <datalist id={listId}>
          {(charts.data?.items ?? []).slice(0, 50).map((c) => (
            <option key={c.name} value={c.name}>
              {c.version}
            </option>
          ))}
        </datalist>
      </div>
    </div>
  );
}
