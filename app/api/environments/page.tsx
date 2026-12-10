"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Eyebrow, Frame, Panel, StatusPill } from "@/components/ops";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useApiCollections } from "@/hooks/api/useApiBuilder";
import { apiCollectionsToUi } from "@/lib/api-collections-map";
import {
  useVarStore,
  emptyVar,
  type Variable,
} from "@/lib/api-variables";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import {
  Check,
  Eye,
  EyeOff,
  Plus,
  Trash2,
} from "lucide-react";

// ─── Variable table ───────────────────────────────────────────────────────

function VarTable({ vars, onChange }: { vars: Variable[]; onChange: (v: Variable[]) => void }) {
  const [reveal, setReveal] = useState<Record<number, boolean>>({});
  const update = (i: number, patch: Partial<Variable>) =>
    onChange(vars.map((v, idx) => (idx === i ? { ...v, ...patch } : v)));
  const remove = (i: number) => onChange(vars.filter((_, idx) => idx !== i));
  const add = () => onChange([...vars, emptyVar()]);

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-elev-2">
      <div className="flex items-center border-b border-border px-3 py-2 text-[11px] text-fg-subtle">
        <span className="mr-2 w-4 shrink-0" />
        <span className="flex-1">key</span>
        <span className="flex-1">value</span>
        <span className="w-16 text-center">secret</span>
        <span className="w-6" />
      </div>
      {vars.length === 0 ? (
        <div className="px-3 py-6 text-center text-xs text-fg-subtle">No variables</div>
      ) : (
        vars.map((v, i) => (
          <div key={i} className={cn("group flex items-center gap-2 border-b border-border px-3 py-1 text-xs last:border-0", !v.enabled && "opacity-40")}>
            <input
              type="checkbox"
              checked={v.enabled}
              onChange={(e) => update(i, { enabled: e.target.checked })}
              className="size-3.5 shrink-0 cursor-pointer rounded accent-primary"
            />
            <Input
              value={v.key}
              onChange={(e) => update(i, { key: e.target.value })}
              placeholder="key"
              className="h-7 flex-1 border-0 bg-transparent px-1 text-xs text-foreground focus-visible:ring-0"
              spellCheck={false}
            />
            <Input
              value={v.value}
              onChange={(e) => update(i, { value: e.target.value })}
              placeholder="value"
              type={v.secret && !reveal[i] ? "password" : "text"}
              className="h-7 flex-1 border-0 bg-transparent px-1 text-xs text-muted-foreground focus-visible:ring-0"
              spellCheck={false}
            />
            <div className="flex w-16 items-center justify-center gap-1">
              <input
                type="checkbox"
                checked={!!v.secret}
                onChange={(e) => update(i, { secret: e.target.checked })}
                className="size-3.5 cursor-pointer rounded accent-primary"
              />
              {v.secret && (
                <button onClick={() => setReveal((r) => ({ ...r, [i]: !r[i] }))} className="text-fg-subtle transition-colors hover:text-foreground">
                  {reveal[i] ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                </button>
              )}
            </div>
            <button
              onClick={() => remove(i)}
              className="w-6 text-fg-subtle opacity-0 transition-opacity hover:text-error hover:!opacity-100 group-hover:opacity-60"
            >
              <Trash2 className="size-3" />
            </button>
          </div>
        ))
      )}
      <div className="border-t border-border p-1.5">
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={add}>
          <Plus className="size-3" />
          Add variable
        </Button>
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────

export default function ApiEnvironmentsPage() {
  const {
    globals, environments, activeEnvId, collectionVars,
    setGlobals, setEnvValues, setCollectionVars, setActiveEnv,
    createEnvironment, renameEnvironment, deleteEnvironment,
  } = useVarStore();

  const { data: collectionsPage } = useApiCollections();
  const collections = useMemo(() => apiCollectionsToUi(collectionsPage?.items ?? []), [collectionsPage]);
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const ws = workspace?.slug ?? "workspace";

  const [newEnvName, setNewEnvName] = useState("");
  const [selectedColId, setSelectedColId] = useState<string>("");
  const colId = selectedColId || collections[0]?.id || "";

  return (
    <div className="h-full overflow-y-auto">
      <div className="@container w-full space-y-4 p-3 sm:p-4">

        {/* Header */}
        <div>
          <Eyebrow>api · variables</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Environments & Variables</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Reference any variable as <code className="rounded bg-elev-3 px-1 font-mono text-[11px] text-foreground">{"{{key}}"}</code> in a request.
            Precedence: <span className="text-foreground">environment</span> › <span className="text-foreground">collection</span> › <span className="text-foreground">global</span>.
          </p>
        </div>

        {/* Active environment */}
        <Frame
          crumbs={[ws, "api", "environments"]}
          right={<span className="text-[11px] text-fg-subtle">One is active at a time</span>}
        >
          <p className="text-[13px] text-muted-foreground">Named sets of variables (e.g. Local, Staging, Production).</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {environments.map((e) => (
              <button
                key={e.id}
                onClick={() => setActiveEnv(e.id)}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors duration-200",
                  activeEnvId === e.id ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground"
                )}
              >
                {activeEnvId === e.id && <Check className="size-3" />}
                {e.name}
              </button>
            ))}
            <button
              onClick={() => setActiveEnv(null)}
              className={cn(
                "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                activeEnvId === null ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground"
              )}
            >
              None
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Input
              value={newEnvName}
              onChange={(e) => setNewEnvName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && newEnvName.trim()) { createEnvironment(newEnvName.trim()); setNewEnvName(""); } }}
              placeholder="New environment name…"
              className="h-8 w-full text-xs sm:w-64"
            />
            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" disabled={!newEnvName.trim()} onClick={() => { createEnvironment(newEnvName.trim()); setNewEnvName(""); }}>
              <Plus className="size-3.5" />
              Create
            </Button>
          </div>

          {environments.map((env) => (
            <Panel key={env.id} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Input
                    value={env.name}
                    onChange={(e) => renameEnvironment(env.id, e.target.value)}
                    className="h-7 w-36 text-xs font-medium sm:w-48"
                  />
                  {activeEnvId === env.id && <StatusPill status="ok">active</StatusPill>}
                </div>
                <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-error" onClick={() => deleteEnvironment(env.id)}>
                  <Trash2 className="size-3.5" />
                  Delete
                </Button>
              </div>
              <VarTable vars={env.values} onChange={(v) => setEnvValues(env.id, v)} />
            </Panel>
          ))}
        </Frame>

        {/* Collection variables */}
        <Frame
          crumbs={[ws, "api", "collection variables"]}
          right={<span className="hidden text-[11px] text-fg-subtle sm:inline">Override globals · lose to the active environment</span>}
        >
          <p className="text-[13px] text-muted-foreground">Scoped to one collection.</p>
          <Select value={colId} onValueChange={(v) => setSelectedColId(v ?? "")}>
            <SelectTrigger className="h-8 w-full text-xs sm:w-72"><SelectValue placeholder="Select a collection" /></SelectTrigger>
            <SelectContent>
              {collections.map((c) => (
                <SelectItem key={c.id} value={c.id} className="text-xs">{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {colId ? (
            <VarTable vars={collectionVars[colId] ?? []} onChange={(v) => setCollectionVars(colId, v)} />
          ) : (
            <p className="text-xs text-fg-subtle">No collections yet.</p>
          )}
        </Frame>

        {/* Globals */}
        <Frame crumbs={[ws, "api", "global variables"]}>
          <p className="text-[13px] text-muted-foreground">Available in every request across all collections.</p>
          <VarTable vars={globals} onChange={setGlobals} />
        </Frame>
      </div>
    </div>
  );
}
