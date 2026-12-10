"use client";

// Edit one index's dynamic settings, its ILM binding and its write blocks, plus
// run the index-level maintenance actions.
//
// The split matters: shard count is static, so it lives in the Actions tab as
// _split / _shrink (both of which build a NEW index) rather than as a field that
// looks editable and then 400s. Everything on the Settings tab is a setting ES
// accepts on a live index.

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Layers,
  Loader2,
  RefreshCw,
  Save,
  Settings2,
  Trash2,
  Zap,
} from "lucide-react";

import { toast } from "@/components/api/toast";
import { DataStreamRetention } from "@/components/elasticsearch/DataStreamRetention";
import { confirmAction, Pill } from "@/components/ops";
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
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useEsIlmPolicies,
  useEsIndexAction,
  useEsIndexSettings,
  useUpdateEsIndexSettings,
} from "@/hooks/api/useEsIndexAdmin";
import { isApiError } from "@/lib/api";
import type {
  EsIndexActionKind,
  EsIndexSettings,
  EsIndexSettingsPatch,
} from "@/lib/api/endpoints/query";

interface FormState {
  numberOfReplicas: string;
  autoExpandReplicas: string;
  refreshInterval: string;
  maxResultWindow: string;
  totalFieldsLimit: string;
  totalShardsPerNode: string;
  translogDurability: string;
  translogSyncInterval: string;
  defaultPipeline: string;
  priority: string;
  delayedTimeout: string;
  searchSlowlogQueryWarn: string;
  indexingSlowlogWarn: string;
  lifecycleName: string;
  lifecycleRolloverAlias: string;
  blocksRead: boolean;
  blocksWrite: boolean;
  blocksReadOnly: boolean;
  blocksMetadata: boolean;
}

const NONE = "__none__";

function text(v: string | null | undefined): string {
  return v ?? "";
}

function numText(v: number | null | undefined): string {
  return v === null || v === undefined ? "" : String(v);
}

function toForm(s: EsIndexSettings): FormState {
  return {
    numberOfReplicas: numText(s.numberOfReplicas),
    autoExpandReplicas: text(s.autoExpandReplicas) || "false",
    refreshInterval: s.refreshInterval,
    maxResultWindow: numText(s.maxResultWindow),
    totalFieldsLimit: numText(s.totalFieldsLimit),
    // ES stores "unbounded" as -1; an empty box reads better than a magic number
    totalShardsPerNode: s.totalShardsPerNode === -1 ? "" : numText(s.totalShardsPerNode),
    translogDurability: text(s.translogDurability) || "request",
    translogSyncInterval: text(s.translogSyncInterval) || "5s",
    defaultPipeline: text(s.defaultPipeline),
    priority: numText(s.priority),
    delayedTimeout: text(s.delayedTimeout) || "1m",
    searchSlowlogQueryWarn: text(s.searchSlowlogQueryWarn),
    indexingSlowlogWarn: text(s.indexingSlowlogWarn),
    lifecycleName: text(s.lifecycleName),
    lifecycleRolloverAlias: text(s.lifecycleRolloverAlias),
    blocksRead: s.blocksRead,
    blocksWrite: s.blocksWrite,
    blocksReadOnly: s.blocksReadOnly,
    blocksMetadata: s.blocksMetadata,
  };
}

/** Only changed fields go over the wire — a settings PUT is not a full replace. */
function buildPatch(base: FormState, form: FormState): EsIndexSettingsPatch {
  const patch: EsIndexSettingsPatch = {};
  const changed = (k: keyof FormState) => base[k] !== form[k];

  if (changed("numberOfReplicas") && form.numberOfReplicas !== "") {
    patch.numberOfReplicas = Number(form.numberOfReplicas);
  }
  if (changed("autoExpandReplicas")) patch.autoExpandReplicas = form.autoExpandReplicas;
  if (changed("refreshInterval") && form.refreshInterval !== "") {
    patch.refreshInterval = form.refreshInterval;
  }
  if (changed("maxResultWindow") && form.maxResultWindow !== "") {
    patch.maxResultWindow = Number(form.maxResultWindow);
  }
  if (changed("totalFieldsLimit") && form.totalFieldsLimit !== "") {
    patch.totalFieldsLimit = Number(form.totalFieldsLimit);
  }
  if (changed("totalShardsPerNode")) {
    patch.totalShardsPerNode = form.totalShardsPerNode === "" ? null : Number(form.totalShardsPerNode);
  }
  if (changed("translogDurability")) {
    patch.translogDurability = form.translogDurability as "request" | "async";
  }
  if (changed("translogSyncInterval") && form.translogSyncInterval !== "") {
    patch.translogSyncInterval = form.translogSyncInterval;
  }
  if (changed("defaultPipeline")) patch.defaultPipeline = form.defaultPipeline || null;
  if (changed("priority")) patch.priority = form.priority === "" ? null : Number(form.priority);
  if (changed("delayedTimeout") && form.delayedTimeout !== "") {
    patch.delayedTimeout = form.delayedTimeout;
  }
  if (changed("searchSlowlogQueryWarn")) {
    patch.searchSlowlogQueryWarn = form.searchSlowlogQueryWarn || null;
  }
  if (changed("indexingSlowlogWarn")) patch.indexingSlowlogWarn = form.indexingSlowlogWarn || null;
  if (changed("lifecycleName")) patch.lifecycleName = form.lifecycleName || null;
  if (changed("lifecycleRolloverAlias")) {
    patch.lifecycleRolloverAlias = form.lifecycleRolloverAlias || null;
  }
  if (base.blocksRead !== form.blocksRead) patch.blocksRead = form.blocksRead;
  if (base.blocksWrite !== form.blocksWrite) patch.blocksWrite = form.blocksWrite;
  if (base.blocksReadOnly !== form.blocksReadOnly) patch.blocksReadOnly = form.blocksReadOnly;
  if (base.blocksMetadata !== form.blocksMetadata) patch.blocksMetadata = form.blocksMetadata;
  return patch;
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
      {hint && <p className="text-[11px] leading-snug text-fg-subtle">{hint}</p>}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="flex items-start gap-3 rounded-lg border border-border bg-elev-2 p-3.5 transition-colors hover:border-border-strong">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5"
      />
      <span className="space-y-0.5">
        <span className="block text-[13px] font-medium text-foreground">{label}</span>
        <span className="block text-[11px] leading-snug text-fg-subtle">{hint}</span>
      </span>
    </label>
  );
}

export function IndexSettingsDialog({
  sourceId,
  index,
  open,
  onClose,
}: {
  sourceId: string;
  index: string;
  open: boolean;
  onClose: () => void;
}) {
  const settingsQuery = useEsIndexSettings(open ? sourceId : null, index);
  const policiesQuery = useEsIlmPolicies(open ? sourceId : null);

  const items = useMemo(() => settingsQuery.data?.items ?? [], [settingsQuery.data]);
  // A pattern (or "*") resolves to many indices; settings are written per index,
  // so the user picks which concrete one this dialog is editing.
  const [target, setTarget] = useState<string>("");
  const current = items.find((i) => i.index === target) ?? items[0] ?? null;

  const [base, setBase] = useState<FormState | null>(null);
  const [form, setForm] = useState<FormState | null>(null);

  useEffect(() => {
    if (!current) return;
    if (target !== current.index) setTarget(current.index);
    const next = toForm(current);
    setBase(next);
    setForm(next);
    // reload the editor whenever the concrete index behind it changes
  }, [current, target]);

  const save = useUpdateEsIndexSettings(sourceId, index);
  const runAction = useEsIndexAction(sourceId, index);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  const patch = base && form ? buildPatch(base, form) : {};
  const dirtyCount = Object.keys(patch).length;

  const submit = async () => {
    if (!current || dirtyCount === 0) return;
    try {
      await save.mutateAsync(patch);
      toast.success(current.index, `${dirtyCount} setting${dirtyCount > 1 ? "s" : ""} applied`);
      setBase(form);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to update index settings");
    }
  };

  const policyPhases = policiesQuery.data?.items.find((p) => p.name === form?.lifecycleName)?.phases ?? [];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] w-full max-w-3xl overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="size-4 text-fg-subtle" />
            Index settings
          </DialogTitle>
          <DialogDescription>
            Dynamic settings are applied live. Shard count is fixed at creation — change it with
            Split or Shrink in the Actions tab.
          </DialogDescription>
        </DialogHeader>

        {settingsQuery.isLoading ? (
          <div className="flex items-center gap-2 p-6 text-[13px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Loading settings…
          </div>
        ) : settingsQuery.isError ? (
          <div className="flex items-start gap-2 rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {isApiError(settingsQuery.error)
                ? settingsQuery.error.message
                : "Could not read index settings"}
            </span>
          </div>
        ) : !current || !form ? (
          <div className="p-6 text-[13px] text-muted-foreground">
            No index matched <span className="text-foreground">{index}</span>.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {items.length > 1 ? (
                <Select value={target} onValueChange={(v) => setTarget(v ?? target)}>
                  <SelectTrigger className="w-full text-xs sm:w-[320px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {items.map((i) => (
                      <SelectItem key={i.index} value={i.index}>
                        {i.index}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <span className="text-xs text-foreground">{current.index}</span>
              )}
              <Pill className="tabular-nums">{current.numberOfShards ?? "?"} shards</Pill>
              <Pill className="tabular-nums">{current.numberOfReplicas ?? 0} replicas</Pill>
              {current.aliases.map((a) => (
                <Pill key={a} className="text-primary">
                  {a}
                </Pill>
              ))}
            </div>

            {current.isDataStreamBacking && (
              <div className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  This is a data-stream backing index. Per-index edits are lost at the next
                  rollover — set retention for the whole stream on the Lifecycle tab.
                </span>
              </div>
            )}

            <Tabs defaultValue="settings">
              <TabsList>
                <TabsTrigger value="settings">Settings</TabsTrigger>
                <TabsTrigger value="lifecycle">Lifecycle</TabsTrigger>
                <TabsTrigger value="blocks">Blocks</TabsTrigger>
                <TabsTrigger value="actions">Actions</TabsTrigger>
              </TabsList>

              {/* --- dynamic settings ------------------------------------- */}
              <TabsContent value="settings" className="space-y-4 pt-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field
                    label="Number of shards (static)"
                    hint="Set at creation. Use Split or Shrink to change it."
                  >
                    <Input value={current.numberOfShards ?? ""} readOnly disabled className="text-sm" />
                  </Field>

                  <Field
                    label="Number of replicas"
                    hint="0 on a single-node cluster keeps health green; 1+ buys redundancy at 2× storage."
                  >
                    <Input
                      type="number"
                      min={0}
                      value={form.numberOfReplicas}
                      onChange={(e) => set("numberOfReplicas", e.target.value)}
                      className="text-sm"
                    />
                  </Field>

                  <Field label="Refresh interval" hint='How soon writes become searchable. "-1" disables refresh for bulk loads.'>
                    <div className="flex gap-2">
                      <Input
                        value={form.refreshInterval}
                        onChange={(e) => set("refreshInterval", e.target.value)}
                        placeholder="1s"
                        className="min-w-0 text-sm"
                      />
                      {["1s", "30s", "-1"].map((v) => (
                        <Button
                          key={v}
                          variant="outline"
                          size="sm"
                          onClick={() => set("refreshInterval", v)}
                        >
                          {v}
                        </Button>
                      ))}
                    </div>
                  </Field>

                  <Field label="Auto-expand replicas" hint="Let ES track the node count instead of pinning a number.">
                    <Select
                      value={form.autoExpandReplicas}
                      onValueChange={(v) => set("autoExpandReplicas", v ?? "false")}
                    >
                      <SelectTrigger className="text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="false">Off</SelectItem>
                        <SelectItem value="0-1">0-1</SelectItem>
                        <SelectItem value="0-all">0-all</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>

                  <Field label="Max result window" hint="Deepest from + size a search may ask for. Default 10000.">
                    <Input
                      type="number"
                      min={1}
                      value={form.maxResultWindow}
                      onChange={(e) => set("maxResultWindow", e.target.value)}
                      className="text-sm"
                    />
                  </Field>

                  <Field label="Mapping field limit" hint="Guard against mapping explosion from dynamic fields. Default 1000.">
                    <Input
                      type="number"
                      min={1}
                      value={form.totalFieldsLimit}
                      onChange={(e) => set("totalFieldsLimit", e.target.value)}
                      className="text-sm"
                    />
                  </Field>

                  <Field label="Shards per node" hint="Caps how many of this index's shards land on one node. Empty = unbounded.">
                    <Input
                      type="number"
                      min={1}
                      value={form.totalShardsPerNode}
                      onChange={(e) => set("totalShardsPerNode", e.target.value)}
                      className="text-sm"
                    />
                  </Field>

                  <Field label="Translog durability" hint="async trades a window of un-fsynced writes for throughput.">
                    <Select
                      value={form.translogDurability}
                      onValueChange={(v) => set("translogDurability", v ?? "request")}
                    >
                      <SelectTrigger className="text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="request">request (fsync per write)</SelectItem>
                        <SelectItem value="async">async (fsync on interval)</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>

                  <Field label="Translog sync interval" hint="Only applies when durability is async.">
                    <Input
                      value={form.translogSyncInterval}
                      onChange={(e) => set("translogSyncInterval", e.target.value)}
                      placeholder="5s"
                      className="text-sm"
                    />
                  </Field>

                  <Field label="Default ingest pipeline" hint="Pipeline applied to every document indexed here. Empty = none.">
                    <Input
                      value={form.defaultPipeline}
                      onChange={(e) => set("defaultPipeline", e.target.value)}
                      placeholder="none"
                      className="text-sm"
                    />
                  </Field>

                  <Field label="Recovery priority" hint="Higher recovers first after a restart. Empty = default.">
                    <Input
                      type="number"
                      min={0}
                      value={form.priority}
                      onChange={(e) => set("priority", e.target.value)}
                      className="text-sm"
                    />
                  </Field>

                  <Field label="Delayed allocation timeout" hint="How long ES waits before reallocating shards of a node that left.">
                    <Input
                      value={form.delayedTimeout}
                      onChange={(e) => set("delayedTimeout", e.target.value)}
                      placeholder="1m"
                      className="text-sm"
                    />
                  </Field>

                  <Field label="Slow search threshold (warn)" hint='Logs queries slower than this, e.g. "2s". Empty = off.'>
                    <Input
                      value={form.searchSlowlogQueryWarn}
                      onChange={(e) => set("searchSlowlogQueryWarn", e.target.value)}
                      placeholder="off"
                      className="text-sm"
                    />
                  </Field>

                  <Field label="Slow indexing threshold (warn)" hint='Logs indexing slower than this, e.g. "5s". Empty = off.'>
                    <Input
                      value={form.indexingSlowlogWarn}
                      onChange={(e) => set("indexingSlowlogWarn", e.target.value)}
                      placeholder="off"
                      className="text-sm"
                    />
                  </Field>
                </div>
              </TabsContent>

              {/* --- ILM --------------------------------------------------- */}
              <TabsContent value="lifecycle" className="space-y-4 pt-4">
                {current.isDataStreamBacking && (
                  <DataStreamRetention sourceId={sourceId} index={current.index} />
                )}
                <Field
                  label="Lifecycle policy"
                  hint={
                    policiesQuery.data && policiesQuery.data.items.length === 0
                      ? "No ILM policies on this cluster — create one in Console (PUT _ilm/policy/<name>)."
                      : "Attaching a policy hands rollover, shrink, freeze and delete to ILM."
                  }
                >
                  <Select
                    value={form.lifecycleName || NONE}
                    onValueChange={(v) => set("lifecycleName", v === NONE ? "" : (v ?? ""))}
                  >
                    <SelectTrigger className="text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>None</SelectItem>
                      {(policiesQuery.data?.items ?? []).map((p) => (
                        <SelectItem key={p.name} value={p.name}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                {policyPhases.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {policyPhases.map((phase) => (
                      <Pill key={phase}>
                        {phase}
                      </Pill>
                    ))}
                  </div>
                )}

                <Field
                  label="Rollover alias"
                  hint="Required by ILM rollover on a classic (non data-stream) index. Empty = none."
                >
                  <Input
                    value={form.lifecycleRolloverAlias}
                    onChange={(e) => set("lifecycleRolloverAlias", e.target.value)}
                    placeholder="logs-write"
                    className="text-sm"
                  />
                </Field>

                <div className="rounded-lg border border-border bg-elev-2 p-3 tabular-nums text-[11px] text-fg-subtle">
                  Created {current.createdAt ? new Date(current.createdAt).toLocaleString() : "—"} ·
                  UUID <span className="text-muted-foreground">{current.uuid ?? "—"}</span>
                </div>
              </TabsContent>

              {/* --- blocks ------------------------------------------------ */}
              <TabsContent value="blocks" className="space-y-3 pt-4">
                <Toggle
                  checked={form.blocksWrite}
                  onChange={(v) => set("blocksWrite", v)}
                  label="Block writes"
                  hint="Rejects indexing but still allows metadata changes. Required before Split or Shrink."
                />
                <Toggle
                  checked={form.blocksReadOnly}
                  onChange={(v) => set("blocksReadOnly", v)}
                  label="Read-only"
                  hint="Blocks writes and metadata changes — including turning this back off through some paths. Use with care."
                />
                <Toggle
                  checked={form.blocksRead}
                  onChange={(v) => set("blocksRead", v)}
                  label="Block reads"
                  hint="Searches and gets are rejected. The index stays allocated."
                />
                <Toggle
                  checked={form.blocksMetadata}
                  onChange={(v) => set("blocksMetadata", v)}
                  label="Block metadata"
                  hint="Blocks settings and mapping changes. Turning it back on requires a cluster-level unblock."
                />
              </TabsContent>

              {/* --- actions ------------------------------------------------ */}
              <TabsContent value="actions" className="pt-4">
                <IndexActions
                  index={current.index}
                  shards={current.numberOfShards ?? 1}
                  writeBlocked={current.blocksWrite}
                  aliases={current.aliases}
                  run={async (body) => {
                    try {
                      await runAction.mutateAsync(body);
                      toast.success(current.index, `${body.action} completed`);
                    } catch (err) {
                      toast.error(isApiError(err) ? err.message : `${body.action} failed`);
                    }
                  }}
                  pending={runAction.isPending}
                />
              </TabsContent>
            </Tabs>
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={submit} disabled={dirtyCount === 0 || save.isPending}>
            {save.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5" />
            )}
            Apply{dirtyCount > 0 ? ` ${dirtyCount}` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- actions tab -------------------------------------------------------------

function IndexActions({
  index,
  shards,
  writeBlocked,
  aliases,
  run,
  pending,
}: {
  index: string;
  shards: number;
  writeBlocked: boolean;
  aliases: string[];
  run: (body: {
    action: EsIndexActionKind;
    index: string;
    maxNumSegments?: number;
    alias?: string;
    target?: string;
    shards?: number;
  }) => Promise<void>;
  pending: boolean;
}) {
  const [segments, setSegments] = useState("1");
  const [alias, setAlias] = useState(aliases[0] ?? "");
  const [resizeTarget, setResizeTarget] = useState(`${index}-resized`);
  const [resizeShards, setResizeShards] = useState(String(shards * 2));

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="text-xs font-medium text-foreground">Maintenance</div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={pending} onClick={() => run({ action: "refresh", index })}>
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
          <Button variant="outline" size="sm" disabled={pending} onClick={() => run({ action: "flush", index })}>
            <Zap className="size-3.5" /> Flush
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => run({ action: "clear_cache", index })}
          >
            <Trash2 className="size-3.5" /> Clear cache
          </Button>
        </div>
        <p className="text-[11px] text-fg-subtle">
          Refresh makes recent writes searchable now; flush commits the translog; clear cache drops
          query and field-data caches.
        </p>
      </div>

      <Separator />

      <div className="space-y-2">
        <div className="text-xs font-medium text-foreground">Force merge (admin)</div>
        <div className="flex items-end gap-2">
          <div className="w-32">
            <Label className="text-xs">Max segments</Label>
            <Input
              type="number"
              min={1}
              value={segments}
              onChange={(e) => setSegments(e.target.value)}
              className="text-sm"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={async () => {
              const n = Number(segments) || 1;
              const ok = await confirmAction({
                title: `Force merge ${index} down to ${n} segment${n === 1 ? "" : "s"}?`,
                description:
                  "Expensive and I/O-heavy while it runs, and it cannot be stopped once started. Only merge an index that is done being written.",
                confirmLabel: "Force merge",
              });
              if (ok) run({ action: "forcemerge", index, maxNumSegments: n });
            }}
          >
            <Layers className="size-3.5" /> Force merge
          </Button>
        </div>
        <p className="text-[11px] text-fg-subtle">
          Expensive and I/O-heavy. Merge to 1 segment only on indices that are done being written.
        </p>
      </div>

      <Separator />

      <div className="space-y-2">
        <div className="text-xs font-medium text-foreground">Availability (admin)</div>
        <div className="flex flex-wrap items-end gap-2">
          <Button variant="outline" size="sm" disabled={pending} onClick={() => run({ action: "open", index })}>
            Open
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={async () => {
              const ok = await confirmAction({
                title: `Close the index ${index}?`,
                description:
                  "A closed index cannot be searched or written to — searches skip it and writes to it fail — until it is opened again.",
                confirmLabel: "Close index",
                tone: "danger",
                typed: index,
              });
              if (ok) run({ action: "close", index });
            }}
          >
            <Ban className="size-3.5" /> Close
          </Button>
          <div className="w-56">
            <Label className="text-xs">Rollover alias</Label>
            <Input
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder="logs-write"
              className="text-sm"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={pending || !alias}
            onClick={async () => {
              const ok = await confirmAction({
                title: `Roll over the alias ${alias}?`,
                description: `A new index is created and ${alias} starts writing to it; ${index} stops receiving new writes through the alias.`,
                confirmLabel: "Roll over",
              });
              if (ok) run({ action: "rollover", index, alias });
            }}
          >
            Roll over
          </Button>
        </div>
        <p className="text-[11px] text-fg-subtle">
          A closed index keeps its data but serves no reads or writes until reopened.
        </p>
      </div>

      <Separator />

      <div className="space-y-2">
        <div className="text-xs font-medium text-foreground">Change shard count (admin)</div>
        {!writeBlocked && (
          <div className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Split and shrink need writes blocked first — turn on &ldquo;Block writes&rdquo; in the
              Blocks tab and apply, then come back. Shrink additionally needs every shard copy on one
              node.
            </span>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-64">
            <Label className="text-xs">Target index</Label>
            <Input
              value={resizeTarget}
              onChange={(e) => setResizeTarget(e.target.value)}
              className="text-sm"
            />
          </div>
          <div className="w-32">
            <Label className="text-xs">Target shards</Label>
            <Input
              type="number"
              min={1}
              value={resizeShards}
              onChange={(e) => setResizeShards(e.target.value)}
              className="text-sm"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={pending || !resizeTarget}
            onClick={async () => {
              const n = Number(resizeShards) || shards;
              const ok = await confirmAction({
                title: `Split ${index} into ${resizeTarget} with ${n} shards?`,
                description: `Builds a new index ${resizeTarget} and recovers its shards; the source is untouched.`,
                confirmLabel: "Split",
              });
              if (ok) run({ action: "split", index, target: resizeTarget, shards: n });
            }}
          >
            Split up
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pending || !resizeTarget}
            onClick={async () => {
              const n = Number(resizeShards) || 1;
              const ok = await confirmAction({
                title: `Shrink ${index} into ${resizeTarget} with ${n} shard${n === 1 ? "" : "s"}?`,
                description: `Builds a new index ${resizeTarget} and recovers its shards; the source is untouched.`,
                confirmLabel: "Shrink",
              });
              if (ok) run({ action: "shrink", index, target: resizeTarget, shards: n });
            }}
          >
            Shrink down
          </Button>
        </div>
        <p className="text-[11px] text-fg-subtle">
          Both build a new index — the source is untouched. Split needs a shard count that is a
          multiple of the current {shards}; shrink needs one that divides it.
        </p>
      </div>
    </div>
  );
}
