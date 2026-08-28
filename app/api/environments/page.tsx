"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { cn } from "@/lib/utils";
import {
  Check,
  Eye,
  EyeOff,
  Globe,
  Layers,
  Plus,
  Trash2,
  Variable as VariableIcon,
} from "lucide-react";

// ─── Variable table ───────────────────────────────────────────────────────

function VarTable({ vars, onChange }: { vars: Variable[]; onChange: (v: Variable[]) => void }) {
  const [reveal, setReveal] = useState<Record<number, boolean>>({});
  const update = (i: number, patch: Partial<Variable>) =>
    onChange(vars.map((v, idx) => (idx === i ? { ...v, ...patch } : v)));
  const remove = (i: number) => onChange(vars.filter((_, idx) => idx !== i));
  const add = () => onChange([...vars, emptyVar()]);

  return (
    <div className="rounded-md border border-border overflow-hidden">
      <div className="flex items-center px-3 py-1.5 border-b border-border bg-muted/20 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
        <span className="w-4 shrink-0 mr-2" />
        <span className="flex-1">Key</span>
        <span className="flex-1">Value</span>
        <span className="w-16 text-center">Secret</span>
        <span className="w-6" />
      </div>
      {vars.length === 0 ? (
        <div className="px-3 py-6 text-center text-xs text-muted-foreground/50">No variables</div>
      ) : (
        vars.map((v, i) => (
          <div key={i} className={cn("flex items-center gap-2 px-3 py-1.5 border-b border-border/30 last:border-0 group text-xs", !v.enabled && "opacity-40")}>
            <input
              type="checkbox"
              checked={v.enabled}
              onChange={(e) => update(i, { enabled: e.target.checked })}
              className="h-3.5 w-3.5 rounded accent-primary shrink-0 cursor-pointer"
            />
            <Input
              value={v.key}
              onChange={(e) => update(i, { key: e.target.value })}
              placeholder="key"
              className="h-7 flex-1 font-mono text-xs border-0 bg-transparent px-1 focus-visible:ring-0"
              spellCheck={false}
            />
            <Input
              value={v.value}
              onChange={(e) => update(i, { value: e.target.value })}
              placeholder="value"
              type={v.secret && !reveal[i] ? "password" : "text"}
              className="h-7 flex-1 font-mono text-xs border-0 bg-transparent px-1 focus-visible:ring-0 text-muted-foreground"
              spellCheck={false}
            />
            <div className="w-16 flex items-center justify-center gap-1">
              <input
                type="checkbox"
                checked={!!v.secret}
                onChange={(e) => update(i, { secret: e.target.checked })}
                className="h-3.5 w-3.5 rounded accent-primary cursor-pointer"
              />
              {v.secret && (
                <button onClick={() => setReveal((r) => ({ ...r, [i]: !r[i] }))} className="text-muted-foreground hover:text-foreground">
                  {reveal[i] ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </button>
              )}
            </div>
            <button
              onClick={() => remove(i)}
              className="w-6 opacity-0 group-hover:opacity-60 hover:!opacity-100 text-muted-foreground hover:text-destructive transition-opacity"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))
      )}
      <div className="p-1.5 border-t border-border/30 bg-muted/10">
        <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5" onClick={add}>
          <Plus className="h-3 w-3" />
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

  const [newEnvName, setNewEnvName] = useState("");
  const [selectedColId, setSelectedColId] = useState<string>("");
  const colId = selectedColId || collections[0]?.id || "";

  return (
    <div className="h-full overflow-y-auto bg-background">
      <div className="p-6 space-y-6 max-w-4xl">

        {/* Header */}
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <VariableIcon className="h-3.5 w-3.5 text-primary" />
            <span>API Variables</span>
          </div>
          <h1 className="text-lg font-semibold">Environments & Variables</h1>
          <p className="text-xs text-muted-foreground">
            Reference any variable as <code className="font-mono bg-muted px-1 rounded text-[11px]">{"{{key}}"}</code> in a request.
            Precedence: <span className="text-foreground">environment</span> › <span className="text-foreground">collection</span> › <span className="text-foreground">global</span>.
          </p>
        </div>

        {/* Active environment */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm"><VariableIcon className="h-4 w-4 text-primary" />Environments</CardTitle>
            <CardDescription className="text-xs">Named sets of variables (e.g. Local, Staging, Production). One is active at a time.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2 flex-wrap">
              {environments.map((e) => (
                <button
                  key={e.id}
                  onClick={() => setActiveEnv(e.id)}
                  className={cn(
                    "text-xs px-3 py-1.5 rounded border transition-colors flex items-center gap-1.5",
                    activeEnvId === e.id ? "bg-primary/10 border-primary/30 text-primary font-medium" : "border-border text-muted-foreground hover:text-foreground"
                  )}
                >
                  {activeEnvId === e.id && <Check className="h-3 w-3" />}
                  {e.name}
                </button>
              ))}
              <button
                onClick={() => setActiveEnv(null)}
                className={cn(
                  "text-xs px-3 py-1.5 rounded border transition-colors",
                  activeEnvId === null ? "bg-primary/10 border-primary/30 text-primary font-medium" : "border-border text-muted-foreground hover:text-foreground"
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
                className="h-8 text-xs w-64"
              />
              <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" disabled={!newEnvName.trim()} onClick={() => { createEnvironment(newEnvName.trim()); setNewEnvName(""); }}>
                <Plus className="h-3.5 w-3.5" />
                Create
              </Button>
            </div>

            {environments.map((env) => (
              <div key={env.id} className="space-y-2 rounded-md border border-border/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Input
                      value={env.name}
                      onChange={(e) => renameEnvironment(env.id, e.target.value)}
                      className="h-7 text-xs font-medium w-48"
                    />
                    {activeEnvId === env.id && <Badge variant="outline" className="border-emerald-500 text-emerald-500 text-[10px] h-5">active</Badge>}
                  </div>
                  <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground hover:text-destructive gap-1.5" onClick={() => deleteEnvironment(env.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </Button>
                </div>
                <VarTable vars={env.values} onChange={(v) => setEnvValues(env.id, v)} />
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Collection variables */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm"><Layers className="h-4 w-4 text-primary" />Collection variables</CardTitle>
            <CardDescription className="text-xs">Scoped to one collection. Override globals but lose to the active environment.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Select value={colId} onValueChange={(v) => setSelectedColId(v ?? "")}>
              <SelectTrigger className="h-8 text-xs w-72"><SelectValue placeholder="Select a collection" /></SelectTrigger>
              <SelectContent>
                {collections.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="text-xs">{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {colId ? (
              <VarTable vars={collectionVars[colId] ?? []} onChange={(v) => setCollectionVars(colId, v)} />
            ) : (
              <p className="text-xs text-muted-foreground/50">No collections yet.</p>
            )}
          </CardContent>
        </Card>

        {/* Globals */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm"><Globe className="h-4 w-4 text-primary" />Global variables</CardTitle>
            <CardDescription className="text-xs">Available in every request across all collections.</CardDescription>
          </CardHeader>
          <CardContent>
            <VarTable vars={globals} onChange={setGlobals} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
