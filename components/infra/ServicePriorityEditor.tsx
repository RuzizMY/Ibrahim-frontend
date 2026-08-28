"use client";

// Service priority + load shedding, per node (PLAN_2 P5).
//
// Two things share this panel because they are one decision: the dependency graph
// (which service may be stopped) and the thresholds (when). The graph is drawn
// rather than listed because the rule that matters — "a service is not sheddable
// while a higher tier depends on it" — is an edge, not a row.

import { useCallback, useEffect, useMemo, useState } from "react";
import ReactFlow, {
  Background,
  Controls,
  MarkerType,
  type Edge,
  type Node,
} from "reactflow";
import "reactflow/dist/style.css";
import { AlertTriangle, Loader2, Play, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "@/components/api/toast";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  useCreateServicePriority,
  useDeleteServicePriority,
  useEvaluateShedding,
  useSheddingEvents,
  useSheddingPlan,
  useSheddingSettings,
  useServicePriorities,
  useSheddingState,
  useUpdateSheddingSettings,
} from "@/hooks/api/useShedding";
import { isApiError } from "@/lib/api";
import {
  SERVICE_KINDS,
  SERVICE_TIERS,
  type ServiceKind,
  type ServiceTier,
  type SheddingSettingsInput,
} from "@/lib/api/endpoints/shedding";

const TIER_COLOR: Record<ServiceTier, string> = {
  critical: "border-destructive text-destructive",
  high: "border-amber-500 text-amber-500",
  medium: "border-primary text-primary",
  low: "border-border text-muted-foreground",
};

/** Column per tier, least important on the left — the order the controller walks. */
const TIER_COLUMN: Record<ServiceTier, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export function ServicePriorityEditor({ nodeId }: { nodeId: string }) {
  const planQuery = useSheddingPlan(nodeId);
  // the plan is keyed by service name; deleting needs the row id, so both are read
  const servicesQuery = useServicePriorities(nodeId);
  const stateQuery = useSheddingState(nodeId);
  const settingsQuery = useSheddingSettings(nodeId);
  const eventsQuery = useSheddingEvents(nodeId, 20);
  const createService = useCreateServicePriority(nodeId);
  const deleteService = useDeleteServicePriority(nodeId);
  const updateSettings = useUpdateSheddingSettings(nodeId);
  const evaluate = useEvaluateShedding(nodeId);

  const plan = planQuery.data;
  const settings = settingsQuery.data;

  const [draft, setDraft] = useState<SheddingSettingsInput>({});
  useEffect(() => {
    if (settings) setDraft({});
  }, [settings]);

  const value = <K extends keyof SheddingSettingsInput>(key: K): SheddingSettingsInput[K] =>
    (draft[key] ?? settings?.[key]) as SheddingSettingsInput[K];

  const { nodes, edges } = useMemo(() => {
    const order = plan?.order ?? [];
    const perColumn: Record<number, number> = {};
    const flowNodes: Node[] = order.map((entry) => {
      const column = TIER_COLUMN[entry.tier];
      const row = (perColumn[column] = (perColumn[column] ?? 0) + 1) - 1;
      return {
        id: entry.service,
        position: { x: column * 210, y: row * 92 },
        data: {
          label: (
            <div className="space-y-1 text-left">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium">{entry.service}</span>
                {entry.shed && (
                  <Badge variant="outline" className="border-amber-500 px-1 py-0 text-[10px] text-amber-500">
                    shed
                  </Badge>
                )}
              </div>
              <div className="text-[10px] text-muted-foreground">
                {entry.tier} · {entry.kind}
              </div>
              {entry.blockedReason && (
                <div className="text-[10px] leading-tight text-muted-foreground">🔒 blocked</div>
              )}
            </div>
          ),
        },
        style: {
          width: 176,
          borderRadius: 8,
          fontSize: 12,
          padding: 8,
          background: "var(--card)",
          color: "var(--foreground)",
          border: `1px solid ${entry.shed ? "var(--color-amber-500, #f59e0b)" : "var(--border)"}`,
          opacity: entry.shed ? 0.6 : 1,
        },
      };
    });
    // edge points from the dependant to what it needs, which is the direction the
    // block travels: the arrow head sits on the service that cannot be shed
    const flowEdges: Edge[] = order.flatMap((entry) =>
      entry.dependsOn.map((dep) => ({
        id: `${entry.service}->${dep}`,
        source: entry.service,
        target: dep,
        markerEnd: { type: MarkerType.ArrowClosed },
        style: { stroke: "var(--border)" },
      })),
    );
    return { nodes: flowNodes, edges: flowEdges };
  }, [plan]);

  const [newService, setNewService] = useState("");
  const [newTier, setNewTier] = useState<ServiceTier>("low");
  const [newKind, setNewKind] = useState<ServiceKind>("systemd");
  const [newDeps, setNewDeps] = useState<string[]>([]);

  const addService = useCallback(async () => {
    if (!newService.trim()) return;
    try {
      await createService.mutateAsync({
        service: newService.trim(),
        tier: newTier,
        kind: newKind,
        dependsOn: newDeps,
      });
      setNewService("");
      setNewDeps([]);
      toast.success("Service added");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to add service");
    }
  }, [createService, newDeps, newKind, newService, newTier]);

  async function saveSettings(patch: SheddingSettingsInput) {
    try {
      await updateSettings.mutateAsync(patch);
      setDraft({});
      toast.success("Shedding settings saved");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to save settings");
    }
  }

  async function runTick() {
    try {
      const outcome = await evaluate.mutateAsync();
      toast.success(`${outcome.action}: ${outcome.reason}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Evaluation failed");
    }
  }

  const live = settings?.enabled && !settings.dryRun;

  return (
    <div className="space-y-5">
      {/* status ------------------------------------------------------------- */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant="outline"
          className={
            live
              ? "border-amber-500 text-amber-500"
              : settings?.enabled
                ? "border-primary text-primary"
                : "border-border text-muted-foreground"
          }
        >
          {live ? "live — will stop services" : settings?.enabled ? "shadow mode" : "disabled"}
        </Badge>
        {stateQuery.data?.lastValue != null && (
          <span className="text-xs text-muted-foreground">
            {settings?.metric} {stateQuery.data.lastValue.toFixed(1)}%
          </span>
        )}
        {plan?.nextShed && (
          <span className="text-xs text-muted-foreground">
            next shed: <span className="text-foreground">{plan.nextShed.service}</span>
          </span>
        )}
        {plan && !plan.nextShed && (
          <span className="text-xs text-muted-foreground">nothing is currently sheddable</span>
        )}
        <Button size="sm" variant="outline" className="ml-auto" onClick={runTick} disabled={evaluate.isPending}>
          {evaluate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          Evaluate now
        </Button>
      </div>

      {/* graph --------------------------------------------------------------- */}
      <div className="h-[280px] rounded-lg border border-border/60 bg-muted/20">
        {nodes.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
            <AlertTriangle className="h-5 w-5 text-muted-foreground" />
            <p className="text-sm font-medium">No priority rows</p>
            <p className="text-xs text-muted-foreground">
              Shedding does nothing until services are tiered — add one below.
            </p>
          </div>
        ) : (
          <ReactFlow nodes={nodes} edges={edges} fitView proOptions={{ hideAttribution: true }}>
            <Background gap={16} className="text-border" />
            <Controls showInteractive={false} />
          </ReactFlow>
        )}
      </div>

      {/* blocked reasons: the arrow says there is an edge, not why it matters -- */}
      {plan?.order.some((e) => e.blockedReason && !e.shed) && (
        <div className="space-y-1 rounded-lg border border-border/60 bg-muted/30 p-3 text-xs">
          {plan.order
            .filter((e) => e.blockedReason && !e.shed)
            .map((e) => (
              <div key={e.service} className="text-muted-foreground">
                <span className="text-foreground">{e.service}</span> is not sheddable — {e.blockedReason}
              </div>
            ))}
        </div>
      )}

      {/* services ------------------------------------------------------------ */}
      <div className="space-y-2">
        <Label className="text-xs">Services</Label>
        <div className="space-y-1">
          {(plan?.order ?? []).map((entry) => (
            <div
              key={entry.service}
              className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1.5 text-xs"
            >
              <Badge variant="outline" className={`${TIER_COLOR[entry.tier]} px-1.5 py-0 text-[10px]`}>
                {entry.tier}
              </Badge>
              <span className="font-medium">{entry.service}</span>
              <span className="text-muted-foreground">{entry.kind}</span>
              {entry.dependsOn.length > 0 && (
                <span className="text-muted-foreground">needs {entry.dependsOn.join(", ")}</span>
              )}
              <Button
                size="icon"
                variant="ghost"
                className="ml-auto h-6 w-6"
                onClick={async () => {
                  const match = servicesQuery.data?.items.find((s) => s.service === entry.service);
                  if (!match) return;
                  try {
                    await deleteService.mutateAsync(match.id);
                    toast.success("Service removed");
                  } catch (err) {
                    toast.error(isApiError(err) ? err.message : "Failed to remove service");
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-40 flex-1">
            <Label className="text-xs">Service</Label>
            <Input
              value={newService}
              onChange={(e) => setNewService(e.target.value)}
              placeholder="nginx / container / pm2 process"
              className="h-8"
            />
          </div>
          <div>
            <Label className="text-xs">Tier</Label>
            <Select value={newTier} onValueChange={(v) => setNewTier((v ?? "low") as ServiceTier)}>
              <SelectTrigger className="h-8 w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SERVICE_TIERS.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Kind</Label>
            <Select value={newKind} onValueChange={(v) => setNewKind((v ?? "systemd") as ServiceKind)}>
              <SelectTrigger className="h-8 w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SERVICE_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Depends on</Label>
            <Select
              value={newDeps[0] ?? ""}
              onValueChange={(v) => setNewDeps(v ? [v] : [])}
            >
              <SelectTrigger className="h-8 w-36">
                <SelectValue placeholder="none" />
              </SelectTrigger>
              <SelectContent>
                {(plan?.order ?? []).map((e) => (
                  <SelectItem key={e.service} value={e.service}>
                    {e.service}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button size="sm" onClick={addService} disabled={createService.isPending || !newService.trim()}>
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </div>
      </div>

      <Separator />

      {/* thresholds ---------------------------------------------------------- */}
      <div className="space-y-3">
        <Label className="text-xs">Controller</Label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <NumberField
            label="Shed above %"
            value={Number(value("shedThreshold") ?? 85)}
            onChange={(v) => setDraft((d) => ({ ...d, shedThreshold: v }))}
          />
          <NumberField
            label="Restore below %"
            value={Number(value("restoreThreshold") ?? 65)}
            onChange={(v) => setDraft((d) => ({ ...d, restoreThreshold: v }))}
          />
          <div>
            <Label className="text-xs">Metric</Label>
            <Select
              value={String(value("metric") ?? "memory")}
              onValueChange={(v) => setDraft((d) => ({ ...d, metric: (v ?? "memory") as "cpu" | "memory" | "disk" }))}
            >
              <SelectTrigger className="h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["memory", "cpu", "disk"].map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <NumberField
            label="Sustain (s)"
            value={Number(value("sustainSeconds") ?? 300)}
            onChange={(v) => setDraft((d) => ({ ...d, sustainSeconds: v }))}
          />
          <NumberField
            label="Settle (s)"
            value={Number(value("settleSeconds") ?? 600)}
            onChange={(v) => setDraft((d) => ({ ...d, settleSeconds: v }))}
          />
          <NumberField
            label="Min dwell (s)"
            value={Number(value("minDwellSeconds") ?? 120)}
            onChange={(v) => setDraft((d) => ({ ...d, minDwellSeconds: v }))}
          />
        </div>

        <p className="text-xs text-muted-foreground">
          Restore threshold sits below the shed threshold on purpose — a single number flaps a service on
          and off around the boundary.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => saveSettings(draft)} disabled={updateSettings.isPending}>
            {updateSettings.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Save
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => saveSettings({ enabled: !settings?.enabled })}
            disabled={updateSettings.isPending}
          >
            {settings?.enabled ? "Disable controller" : "Enable controller"}
          </Button>
          {/* leaving shadow mode is the moment this can stop a service — it costs a
              second confirmation, the same way a remediation policy going live does */}
          <Button
            size="sm"
            variant={settings?.dryRun ? "outline" : "ghost"}
            disabled={updateSettings.isPending}
            onClick={() => {
              if (
                settings?.dryRun &&
                !window.confirm(
                  "Leave shadow mode? The controller will start stopping services on this host when it is under pressure.",
                )
              ) {
                return;
              }
              void saveSettings({ dryRun: !settings?.dryRun });
            }}
          >
            {settings?.dryRun ? "Go live" : "Back to shadow mode"}
          </Button>
        </div>
      </div>

      <Separator />

      {/* event log ------------------------------------------------------------ */}
      <div className="space-y-2">
        <Label className="text-xs">Recent actions</Label>
        {(eventsQuery.data?.items ?? []).length === 0 ? (
          <p className="text-xs text-muted-foreground">The controller has not acted on this node yet.</p>
        ) : (
          <div className="space-y-1">
            {(eventsQuery.data?.items ?? []).map((event) => (
              <div key={event.id} className="rounded-md border border-border/60 px-2 py-1.5 text-xs">
                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className={
                      event.action === "shed"
                        ? "border-amber-500 px-1.5 py-0 text-[10px] text-amber-500"
                        : event.action === "restore"
                          ? "border-emerald-500 px-1.5 py-0 text-[10px] text-emerald-500"
                          : "border-border px-1.5 py-0 text-[10px] text-muted-foreground"
                    }
                  >
                    {event.action}
                  </Badge>
                  {event.service && <span className="font-medium">{event.service}</span>}
                  {event.dryRun && <span className="text-muted-foreground">(shadow)</span>}
                  <span className="ml-auto text-muted-foreground">
                    {new Date(event.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <p className="mt-0.5 text-muted-foreground">{event.reason}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <Label className="text-xs">{label}</Label>
      <Input
        type="number"
        className="h-8"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}
