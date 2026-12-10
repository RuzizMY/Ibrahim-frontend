"use client";

// Saved Cloud views (docs/CLOUD.md Phase 2) — a tab plus a filter, by account,
// region, resource type and TAG. Environment, application and owner are tag
// filters: the platform never invents an owner model the cloud account did not
// state. The bar sits above every tab, so a view chosen on Overview still holds
// on Architecture and Resources.

import { useState } from "react";
import { Bookmark, Filter, Loader2, Plus, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Notice } from "@/components/ops";
import { useInfraCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { useCloudOverview, useCloudViews, useDeleteCloudView, useSaveCloudView } from "@/hooks/api/useCloud";
import type { CloudFilter, CloudSavedView, CloudTab } from "@/lib/api/endpoints/cloud";
import { isApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

const RESOURCE_TYPES = ["compute", "database", "storage", "loadbalancer", "network", "cdn", "serverless", "other"];

/** Tag keys most teams use for the three questions the doc names. */
const TAG_HINTS: Array<{ label: string; keys: string[] }> = [
  { label: "Environment", keys: ["environment", "env", "stage"] },
  { label: "Application", keys: ["application", "app", "service", "project"] },
  { label: "Owner", keys: ["owner", "team", "squad"] },
];

export function isEmptyFilter(f: CloudFilter): boolean {
  return !f.accountIds?.length && !f.regions?.length && !f.types?.length && !f.tags?.length && !f.problemsOnly;
}

export function CloudViewBar({
  tab,
  filter,
  onFilter,
  activeViewId,
  onApplyView,
}: {
  tab: CloudTab;
  filter: CloudFilter;
  onFilter: (f: CloudFilter) => void;
  activeViewId: string | null;
  onApplyView: (view: CloudSavedView | null) => void;
}) {
  const views = useCloudViews();
  const [editing, setEditing] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const active = views.data?.items.find((v) => v.id === activeViewId) ?? null;
  const items = views.data?.items ?? [];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Bookmark className="size-3.5 text-muted-foreground" />
        <button
          type="button"
          aria-pressed={!activeViewId}
          onClick={() => onApplyView(null)}
          className={cn(
            "h-7 rounded-md border px-2 text-xs",
            !activeViewId ? "border-border bg-background font-medium text-foreground shadow-xs" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          Everything
        </button>
        {items.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={v.id === activeViewId}
            title={v.description || undefined}
            onClick={() => onApplyView(v)}
            className={cn(
              "h-7 max-w-[200px] truncate rounded-md border px-2 text-xs",
              v.id === activeViewId ? "border-border bg-background font-medium text-foreground shadow-xs" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {v.name}
            {!v.shared && <span className="ml-1 text-[11px] text-fg-subtle">private</span>}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-1.5">
          <Button variant={editing ? "secondary" : "outline"} size="sm" className="h-7 text-xs" onClick={() => setEditing((e) => !e)}>
            <Filter className="size-3.5" />
            Filter
            {!isEmptyFilter(filter) && <span className="tabular-nums text-[11px] text-fg-subtle">{countFilter(filter)}</span>}
          </Button>
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setSaveOpen(true)} disabled={isEmptyFilter(filter) && !active}>
            <Save className="size-3.5" />
            {active ? "Save view…" : "Save as view…"}
          </Button>
        </div>
      </div>

      <ActiveChips filter={filter} onFilter={onFilter} />
      {editing && <FilterEditor filter={filter} onFilter={onFilter} />}

      {saveOpen && (
        <SaveViewDialog
          tab={tab}
          filter={filter}
          view={active}
          onClose={() => setSaveOpen(false)}
          onSaved={(v) => {
            setSaveOpen(false);
            onApplyView(v);
          }}
          onDeleted={() => {
            setSaveOpen(false);
            onApplyView(null);
          }}
        />
      )}
    </div>
  );
}

function countFilter(f: CloudFilter): number {
  return (f.accountIds?.length ?? 0) + (f.regions?.length ?? 0) + (f.types?.length ?? 0) + (f.tags?.length ?? 0) + (f.problemsOnly ? 1 : 0);
}

function ActiveChips({ filter, onFilter }: { filter: CloudFilter; onFilter: (f: CloudFilter) => void }) {
  const accounts = useInfraCloudAccounts().data?.items ?? [];
  if (isEmptyFilter(filter)) return null;
  const chip = (key: string, label: string, remove: () => void) => (
    <span key={key} className="inline-flex h-6 items-center gap-1 rounded-sm bg-elev-2 px-1.5 text-xs text-foreground">
      {label}
      <button type="button" aria-label={`Remove ${label}`} onClick={remove} className="text-muted-foreground hover:text-foreground">
        <X className="size-3" />
      </button>
    </span>
  );
  const without = <K extends keyof CloudFilter>(k: K, next: CloudFilter[K]) => onFilter({ ...filter, [k]: next });
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {filter.accountIds?.map((id) =>
        chip(`a-${id}`, accounts.find((a) => a.id === id)?.name ?? "account", () => without("accountIds", filter.accountIds!.filter((x) => x !== id))),
      )}
      {filter.regions?.map((r) => chip(`r-${r}`, r, () => without("regions", filter.regions!.filter((x) => x !== r))))}
      {filter.types?.map((t) => chip(`t-${t}`, t, () => without("types", filter.types!.filter((x) => x !== t))))}
      {filter.tags?.map((t, i) =>
        chip(`g-${i}`, t.value ? `${t.key} = ${t.value}` : `has ${t.key}`, () => without("tags", filter.tags!.filter((_, j) => j !== i))),
      )}
      {filter.problemsOnly && chip("p", "only problems", () => without("problemsOnly", undefined))}
      <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => onFilter({})}>
        Clear all
      </button>
    </div>
  );
}

function FilterEditor({ filter, onFilter }: { filter: CloudFilter; onFilter: (f: CloudFilter) => void }) {
  const accounts = useInfraCloudAccounts().data?.items ?? [];
  // tag keys come from the unfiltered inventory the overview already read
  const tagKeys = useCloudOverview(filter).data?.tagKeys ?? [];
  const [region, setRegion] = useState("");
  const [tagKey, setTagKey] = useState("");
  const [tagValue, setTagValue] = useState("");
  const values = tagKeys.find((t) => t.key === tagKey)?.values ?? [];
  const toggle = (list: string[] | undefined, v: string) => (list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v]);
  const hinted = (hint: (typeof TAG_HINTS)[number]) => tagKeys.find((t) => hint.keys.includes(t.key.toLowerCase()));

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-3 text-xs">
      <Row label="Accounts">
        {accounts.map((a) => (
          <Toggle key={a.id} on={!!filter.accountIds?.includes(a.id)} onClick={() => onFilter({ ...filter, accountIds: toggle(filter.accountIds, a.id) })}>
            {a.name}
          </Toggle>
        ))}
      </Row>
      <Row label="Resource types">
        {RESOURCE_TYPES.map((t) => (
          <Toggle key={t} on={!!filter.types?.includes(t)} onClick={() => onFilter({ ...filter, types: toggle(filter.types, t) })}>
            {t}
          </Toggle>
        ))}
      </Row>
      <Row label="Region">
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const r = region.trim().toLowerCase();
            if (r && !filter.regions?.includes(r)) onFilter({ ...filter, regions: [...(filter.regions ?? []), r] });
            setRegion("");
          }}
        >
          <Input className="h-7 w-44 text-xs" placeholder="ap-southeast-1, eastus…" value={region} onChange={(e) => setRegion(e.target.value)} />
          <Button type="submit" variant="outline" size="sm" className="h-7 text-xs" disabled={!region.trim()}>
            <Plus className="size-3.5" /> Add
          </Button>
        </form>
      </Row>
      <Row label="Tag">
        <div className="flex flex-wrap items-center gap-1.5">
          {TAG_HINTS.map((h) => {
            const k = hinted(h);
            return (
              <Toggle key={h.label} on={tagKey === k?.key} disabled={!k} onClick={() => {
                  if (!k) return;
                  setTagKey(k.key);
                  setTagValue("");
                }} title={k ? `tag "${k.key}"` : `no ${h.keys.join("/")} tag found in the inventory`}>
                {h.label}
              </Toggle>
            )
          })}
          <Select value={tagKey || null} onValueChange={(v) => {
              setTagKey(v ?? "");
              setTagValue("");
            }}>
            <SelectTrigger className="h-7 w-40 text-xs">
              <SelectValue placeholder={tagKeys.length ? "Any tag key" : "No tags seen"} />
            </SelectTrigger>
            <SelectContent>
              {tagKeys.map((t) => (
                <SelectItem key={t.key} value={t.key}>
                  {t.key}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={tagValue || null} onValueChange={(v) => setTagValue(v ?? "")}>
            <SelectTrigger className="h-7 w-40 text-xs" disabled={!tagKey}>
              <SelectValue placeholder="Any value" />
            </SelectTrigger>
            <SelectContent>
              {values.map((v) => (
                <SelectItem key={v} value={v}>
                  {v || "(empty)"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={!tagKey}
            onClick={() => {
              onFilter({ ...filter, tags: [...(filter.tags ?? []), tagValue ? { key: tagKey, value: tagValue } : { key: tagKey }] });
              setTagKey("");
              setTagValue("");
            }}
          >
            <Plus className="size-3.5" /> Add
          </Button>
        </div>
      </Row>
      <p className="text-muted-foreground">
        A region, type or tag filter narrows resources and findings. Spend stays account-wide — a bill is not split by tag here.
      </p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start">
      <span className="w-28 shrink-0 pt-1 text-muted-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

function Toggle({ on, children, ...props }: { on: boolean } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-pressed={on}
      {...props}
      className={cn(
        "h-7 rounded-md border px-2 disabled:opacity-40",
        on ? "border-foreground/30 bg-elev-3 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function SaveViewDialog({
  tab,
  filter,
  view,
  onClose,
  onSaved,
  onDeleted,
}: {
  tab: CloudTab;
  filter: CloudFilter;
  view: CloudSavedView | null;
  onClose: () => void;
  onSaved: (v: CloudSavedView) => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(view?.name ?? "");
  const [description, setDescription] = useState(view?.description ?? "");
  const [shared, setShared] = useState(view?.shared ?? true);
  const [asNew, setAsNew] = useState(!view);
  const save = useSaveCloudView();
  const remove = useDeleteCloudView();
  const err = save.error ?? remove.error;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{view && !asNew ? `Update "${view.name}"` : "Save as a view"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          {view && (
            <div className="flex gap-1.5 text-xs">
              <Toggle on={!asNew} onClick={() => setAsNew(false)}>Update this view</Toggle>
              <Toggle on={asNew} onClick={() => {
                setAsNew(true);
                setName("");
              }}>Save as a new one</Toggle>
            </div>
          )}
          <label className="block space-y-1">
            <span className="text-xs text-muted-foreground">Name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Production · Singapore" autoFocus />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-muted-foreground">Description (optional)</span>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
            Visible to everyone in the workspace
          </label>
          <p className="text-xs text-muted-foreground">Opens on the {tab} tab with the current filter.</p>
          {err && (
            <Notice tone="error">
              {isApiError(err) && err.code === "view_name_taken" ? "A view with that name already exists." : (err as Error).message}
            </Notice>
          )}
        </div>
        <DialogFooter className="flex items-center justify-between gap-2 sm:justify-between">
          {view && !asNew && view.mine ? (
            <Button variant="ghost" size="sm" className="text-error" disabled={remove.isPending} onClick={() => remove.mutate(view.id, { onSuccess: onDeleted })}>
              <Trash2 className="size-3.5" /> Delete view
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button
              size="sm"
              disabled={!name.trim() || save.isPending}
              onClick={() =>
                save.mutate(
                  { id: view && !asNew ? view.id : undefined, body: { name: name.trim(), description, shared, tab, filters: filter } },
                  { onSuccess: onSaved },
                )
              }
            >
              {save.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Save
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
