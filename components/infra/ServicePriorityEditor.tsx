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
import { AlertTriangle, Loader2, Lock, Play, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "@/components/api/toast";

import { EmptyState, Meta, Panel, StatusDot, StatusPill, confirmAction, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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

const TIER_STATUS: Record<ServiceTier, Status> = {
  critical: "error",
  high: "warn",
  medium: "info",
  low: "neutral",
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
                <StatusDot status={TIER_STATUS[entry.tier]} />
                <span className="truncate tabular-nums text-xs text-foreground">{entry.service}</span>
                {entry.shed && (
                  <StatusPill status="warn" className="ml-auto">
                    shed
                  </StatusPill>
                )}
              </div>
              <div className="tabular-nums text-[11px] text-fg-subtle">
                {entry.tier} · {entry.kind}
              </div>
              {entry.blockedReason && (
                <div className="flex items-center gap-1 tabular-nums text-[11px] leading-tight text-fg-subtle">
                  <Lock className="h-3 w-3" /> blocked
                </div>
              )}
            </div>
          ),
        },
        style: {
          width: 176,
          borderRadius: 8,
          fontSize: 12,
          padding: 8,
          background: "var(--elev-2)",
          color: "var(--foreground)",
          border: `1px solid ${entry.shed ? "var(--warn)" : "var(--border)"}`,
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
    const liveNow = settings?.enabled && !settings.dryRun;
    if (
      !(await confirmAction(
        liveNow
          ? {
              title: "Evaluate load shedding on this host now?",
              description:
                "The controller is live: if the host is under pressure, this evaluation can stop services right away.",
              confirmLabel: "Evaluate now",
              tone: "danger",
            }
          : {
              title: "Evaluate load shedding on this host now?",
              description: settings?.enabled
                ? "The controller is in shadow mode, so it only records what it would shed — no service is stopped."
                : "The controller is disabled, so this only reports what it would do — no service is stopped.",
              confirmLabel: "Evaluate now",
            },
      ))
    )
      return;
    try {
      const outcome = await evaluate.mutateAsync();
      toast.success(`${outcome.action}: ${outcome.reason}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Evaluation failed");
    }
  }

  const live = settings?.enabled && !settings.dryRun;
  const events = eventsQuery.data?.items ?? [];
  const blocked = (plan?.order ?? []).filter((e) => e.blockedReason && !e.shed);

  return (
    <div className="space-y-4">
      {/* status ------------------------------------------------------------- */}
      <div className="flex flex-wrap items-center gap-3">
        <StatusPill status={live ? "warn" : settings?.enabled ? "info" : "neutral"}>
          {live ? "live — will stop services" : settings?.enabled ? "shadow mode" : "disabled"}
        </StatusPill>
        <Meta
          parts={[
            stateQuery.data?.lastValue != null && (
              <span className="tabular-nums">
                {settings?.metric} {stateQuery.data.lastValue.toFixed(1)}%
              </span>
            ),
            plan?.nextShed && (
              <span>
                next shed: <span className="text-foreground">{plan.nextShed.service}</span>
              </span>
            ),
            plan && !plan.nextShed && "nothing is currently sheddable",
          ]}
        />
        <Button size="sm" variant="outline" className="ml-auto" onClick={runTick} disabled={evaluate.isPending}>
          {evaluate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          Evaluate now
        </Button>
      </div>

      {/* graph --------------------------------------------------------------- */}
      <div className="h-[280px] overflow-hidden rounded-lg border border-border bg-elev-2">
        {nodes.length === 0 ? (
          <EmptyState
            className="h-full py-0"
            icon={<AlertTriangle />}
            title="No priority rows"
            description="Shedding does nothing until services are tiered — add one below."
          />
        ) : (
          <ReactFlow nodes={nodes} edges={edges} fitView proOptions={{ hideAttribution: true }}>
            <Background gap={16} className="text-border" />
            <Controls showInteractive={false} />
          </ReactFlow>
        )}
      </div>

      {/* blocked reasons: the arrow says there is an edge, not why it matters -- */}
      {blocked.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-border bg-warn/12 p-3 text-xs">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
          <div className="space-y-1">
            {blocked.map((e) => (
              <div key={e.service} className="text-muted-foreground">
                <span className="tabular-nums text-foreground">{e.service}</span> is not sheddable — {e.blockedReason}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* services ------------------------------------------------------------ */}
      <Panel
        title="Services"
        meta={<span className="tabular-nums">{plan?.order.length ?? 0} tiered · shed order</span>}
      >
        {(plan?.order ?? []).length > 0 && (
          <ul className="-mx-1 mb-3 divide-y divide-border">
            {(plan?.order ?? []).map((entry) => (
              <li
                key={entry.service}
                className="flex h-9 items-center gap-3 rounded-md px-2 text-xs transition-colors hover:bg-elev-3"
              >
                <StatusDot status={entry.shed ? "warn" : TIER_STATUS[entry.tier]} />
                <span className="truncate tabular-nums text-foreground">{entry.service}</span>
                <span className="hidden whitespace-nowrap tabular-nums text-[11px] text-fg-subtle sm:inline">
                  {entry.kind}
                </span>
                {entry.dependsOn.length > 0 && (
                  <span className="hidden truncate tabular-nums text-[11px] text-fg-subtle sm:inline">
                    needs {entry.dependsOn.join(", ")}
                  </span>
                )}
                <StatusPill status={TIER_STATUS[entry.tier]} className="ml-auto w-[74px] justify-center">
                  {entry.tier}
                </StatusPill>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-6 w-6 text-fg-subtle hover:text-error"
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
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-40 flex-1 space-y-1">
            <Label className="text-[11px] text-fg-subtle">Service</Label>
            <Input
              value={newService}
              onChange={(e) => setNewService(e.target.value)}
              placeholder="nginx / container / pm2 process"
              className="h-8 tabular-nums text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] text-fg-subtle">Tier</Label>
            <Select value={newTier} onValueChange={(v) => setNewTier((v ?? "low") as ServiceTier)}>
              <SelectTrigger className="h-8 w-28 tabular-nums text-xs">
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
          <div className="space-y-1">
            <Label className="text-[11px] text-fg-subtle">Kind</Label>
            <Select value={newKind} onValueChange={(v) => setNewKind((v ?? "systemd") as ServiceKind)}>
              <SelectTrigger className="h-8 w-28 tabular-nums text-xs">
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
          <div className="space-y-1">
            <Label className="text-[11px] text-fg-subtle">Depends on</Label>
            <Select
              value={newDeps[0] ?? ""}
              onValueChange={(v) => setNewDeps(v ? [v] : [])}
            >
              <SelectTrigger className="h-8 w-36 tabular-nums text-xs">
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
      </Panel>

      {/* thresholds ---------------------------------------------------------- */}
      <Panel
        title="Controller"
        meta={
          <span className="tabular-nums">
            shed &gt;{Number(value("shedThreshold") ?? 85)}% · restore &lt;{Number(value("restoreThreshold") ?? 65)}%
          </span>
        }
      >
        <div className="space-y-3">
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
            <div className="space-y-1">
              <Label className="text-[11px] text-fg-subtle">Metric</Label>
              <Select
                value={String(value("metric") ?? "memory")}
                onValueChange={(v) => setDraft((d) => ({ ...d, metric: (v ?? "memory") as "cpu" | "memory" | "disk" }))}
              >
                <SelectTrigger className="h-8 tabular-nums text-xs">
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

          <p className="text-[11px] text-fg-subtle">
            Restore threshold sits below the shed threshold on purpose — a single number flaps a service on
            and off around the boundary.
          </p>

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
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
              onClick={async () => {
                const enabling = !settings?.enabled;
                if (
                  !(await confirmAction(
                    enabling
                      ? {
                          title: "Enable the load-shedding controller on this host?",
                          description: settings?.dryRun
                            ? "It starts evaluating host pressure in shadow mode — it records what it would shed but stops nothing."
                            : "It starts evaluating host pressure and is live: it will stop services on this host when it is under pressure.",
                          confirmLabel: "Enable controller",
                          tone: settings?.dryRun ? "default" : "danger",
                        }
                      : {
                          title: "Disable the load-shedding controller on this host?",
                          description:
                            "It stops evaluating host pressure, so nothing is shed or restored automatically until it is enabled again.",
                          confirmLabel: "Disable controller",
                        },
                  ))
                )
                  return;
                void saveSettings({ enabled: enabling });
              }}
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
              onClick={async () => {
                if (
                  settings?.dryRun &&
                  !(await confirmAction({
                    title: "Leave shadow mode on this host?",
                    description:
                      "The controller will start stopping services on this host when it is under pressure.",
                    confirmLabel: "Go live",
                    tone: "danger",
                  }))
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
      </Panel>

      {/* event log ------------------------------------------------------------ */}
      <Panel title="Recent actions" meta={<span className="tabular-nums">last {events.length}</span>}>
        {events.length === 0 ? (
          <p className="text-xs text-fg-subtle">The controller has not acted on this node yet.</p>
        ) : (
          <ul className="-mx-1">
            {events.map((event) => (
              <li
                key={event.id}
                className="flex min-h-[52px] items-center gap-3 rounded-md border-b border-border px-2.5 py-1.5 text-[13px] transition-colors last:border-b-0 hover:bg-elev-3"
              >
                <StatusPill
                  status={event.action === "shed" ? "warn" : event.action === "restore" ? "ok" : "neutral"}
                  className="w-[74px] justify-center"
                >
                  {event.action}
                </StatusPill>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-foreground">
                    {event.service && <span className="tabular-nums">{event.service}</span>}
                    {event.dryRun && <span className="ml-2 tabular-nums text-[11px] text-fg-subtle">(shadow)</span>}
                  </p>
                  <p className="truncate text-[11px] text-fg-subtle" title={event.reason}>
                    {event.reason}
                  </p>
                </div>
                <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                  {new Date(event.createdAt).toLocaleTimeString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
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
    <div className="space-y-1">
      <Label className="text-[11px] text-fg-subtle">{label}</Label>
      <Input
        type="number"
        className="h-8 text-xs tabular-nums"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}
