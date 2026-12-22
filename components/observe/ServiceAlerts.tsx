"use client";

// Alerts tab of a service dashboard: the rules watching this service, their
// live evaluator state, and the alert instances they have raised.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Frame, Meta, Pill, StatusPill, confirmAction, statusTone, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Activity,
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Loader2,
  MoreVertical,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  Wand2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { isApiError } from "@/lib/api";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useAcknowledgeAlert,
  useAlerts,
  useDeleteAlertRule,
  useResolveAlert,
  useServiceAlertRules,
  useTestAlertRule,
  useUpdateAlertRule,
} from "@/hooks/api/useAlerts";
import { useDataSources } from "@/hooks/api/useDataSources";
import type { AlertRule } from "@/lib/api/endpoints/alerts";
import type { MonitoredService } from "@/lib/api/endpoints/observe";
import type { Severity } from "@/lib/api/types";
import { AlertRuleSheet } from "./AlertRuleSheet";

const severityTone: Record<Severity, Status> = {
  critical: "error",
  warning: "warn",
  info: "info",
};

const stateTone: Record<string, Status> = {
  ok: "ok",
  warning: "warn",
  pending: "warn",
  firing: "error",
};

function relTime(iso: string | null): string {
  if (!iso) return "never";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

/** Human summary of a rule's condition — metric rules read like a sentence. */
export function conditionSummary(rule: AlertRule): string {
  const c = rule.condition;
  if (c.query.kind === "metric") {
    const q = c.query;
    return `${q.agg ?? "avg"}(${q.metric}) over ${q.window ?? "5m"} ${c.operator} ${c.threshold}`;
  }
  return `${c.query.kind} ${c.operator} ${c.threshold}`;
}

function DeleteRuleDialog({
  rule,
  onOpenChange,
  onDeleted,
}: {
  rule: AlertRule | null;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const remove = useDeleteAlertRule();

  async function run() {
    if (!rule) return;
    try {
      await remove.mutateAsync(rule.id);
      toast.success(`Deleted "${rule.name}"`);
      onOpenChange(false);
      onDeleted();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete the rule");
    }
  }

  return (
    <Dialog open={!!rule} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this alert rule?</DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{rule?.name}</span> stops being evaluated
            and its alert history is removed. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={run} disabled={remove.isPending}>
            {remove.isPending ? "Deleting…" : "Delete rule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ServiceAlerts({ service }: { service: MonitoredService }) {
  const rulesQuery = useServiceAlertRules(service.id, { limit: 100 });
  const alertsQuery = useAlerts({ limit: 100 });
  const sourcesQuery = useDataSources({ limit: 100 });
  const update = useUpdateAlertRule();
  const test = useTestAlertRule();
  const ack = useAcknowledgeAlert();
  const resolve = useResolveAlert();

  const [editing, setEditing] = useState<AlertRule | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [deleting, setDeleting] = useState<AlertRule | null>(null);
  const [testResult, setTestResult] = useState<Record<string, string>>({});

  const rules = useMemo(() => rulesQuery.data?.items ?? [], [rulesQuery.data]);
  const ruleIds = useMemo(() => new Set(rules.map((r) => r.id)), [rules]);
  // one alerts read for the page, narrowed to this service's rules client-side
  const serviceAlerts = useMemo(
    () => (alertsQuery.data?.items ?? []).filter((a) => ruleIds.has(a.ruleId)),
    [alertsQuery.data, ruleIds],
  );
  const openAlerts = serviceAlerts.filter((a) => a.status !== "resolved");
  const ruleName = (id: string) => rules.find((r) => r.id === id)?.name ?? id;
  const sourceName = (id: string) =>
    sourcesQuery.data?.items.find((s) => s.id === id)?.name ?? "connector";

  const metricCount = Object.keys(service.scrape?.mapping ?? {}).length;

  function openNew() {
    setEditing(null);
    setSheetOpen(true);
  }

  function openEdit(rule: AlertRule) {
    setEditing(rule);
    setSheetOpen(true);
  }

  async function toggleEnabled(rule: AlertRule) {
    if (
      !(await confirmAction(
        rule.enabled
          ? {
              title: `Pause the rule ${rule.name}?`,
              description: `It stops evaluating, so it cannot fire or notify anyone about ${service.name} until it is resumed.`,
              confirmLabel: "Pause rule",
            }
          : {
              title: `Resume the rule ${rule.name}?`,
              description: "It starts evaluating again and can fire and notify on its next check.",
              confirmLabel: "Resume rule",
            },
      ))
    )
      return;
    try {
      await update.mutateAsync({ id: rule.id, body: { enabled: !rule.enabled } });
      toast.success(rule.enabled ? "Rule paused" : "Rule resumed");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to update the rule");
    }
  }

  async function runTest(rule: AlertRule) {
    try {
      const res = await test.mutateAsync(rule.id);
      setTestResult((m) => ({
        ...m,
        [rule.id]: `${res.value} — ${res.wouldFire ? "would fire now" : "within threshold"}`,
      }));
    } catch (err) {
      setTestResult((m) => ({
        ...m,
        [rule.id]: isApiError(err) ? err.message : "evaluation failed",
      }));
    }
  }

  return (
    <div className="space-y-3">
      {/* ── Open alerts ── */}
      {openAlerts.length > 0 && (
        <Frame
          crumbs={[service.name, "alerts", "Open alerts"]}
          right={<StatusPill status="error">{openAlerts.length} open</StatusPill>}
        >
          <ul className="-mx-1">
            {openAlerts.map((alert) => (
              <li
                key={alert.id}
                className="flex min-h-[52px] flex-wrap items-center gap-3 border-b border-border px-1 py-2 last:border-b-0"
              >
                <StatusPill status={severityTone[alert.severity]} className="w-[74px] justify-center">
                  {alert.severity}
                </StatusPill>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-foreground">{ruleName(alert.ruleId)}</p>
                  <Meta parts={[`${alert.value} vs ${alert.threshold}`, relTime(alert.triggeredAt)]} />
                </div>
                {alert.status === "active" && (
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={ack.isPending}
                    onClick={async () => {
                      try {
                        await ack.mutateAsync(alert.id);
                        toast.success("Alert acknowledged");
                      } catch (err) {
                        toast.error(isApiError(err) ? err.message : "Acknowledge failed");
                      }
                    }}
                  >
                    Acknowledge
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={resolve.isPending}
                  onClick={async () => {
                    if (
                      !(await confirmAction({
                        title: `Resolve ${ruleName(alert.ruleId)}?`,
                        description: "The alert is closed and moves to Resolved; its notifications and escalation stop.",
                        confirmLabel: "Resolve",
                      }))
                    )
                      return;
                    try {
                      await resolve.mutateAsync({ id: alert.id });
                      toast.success("Alert resolved");
                    } catch (err) {
                      toast.error(isApiError(err) ? err.message : "Resolve failed");
                    }
                  }}
                >
                  Resolve
                </Button>
              </li>
            ))}
          </ul>
        </Frame>
      )}

      {/* ── Rules ── */}
      <Frame
        crumbs={[service.name, "Alert rules"]}
        right={
          <>
            <Meta parts={[`${rules.length} rule${rules.length === 1 ? "" : "s"}`]} />
            <Button size="xs" onClick={openNew} disabled={metricCount === 0}>
              <Plus className="size-3" />
              New rule
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted-foreground">
          Each rule watches one metric of {service.name} and notifies the integrations you choose.
        </p>

        <QueryState
          isLoading={rulesQuery.isLoading}
          isError={rulesQuery.isError}
          error={rulesQuery.error}
          isEmpty={rules.length === 0}
          onRetry={() => rulesQuery.refetch()}
          emptyIcon={Bell}
          emptyTitle="No alert rules yet"
          emptyText={
            metricCount === 0
              ? "Map a metric on this service first — a rule needs something to watch."
              : "Add a rule to be told when a metric crosses a threshold."
          }
        >
          <div className="space-y-3">
            {rules.map((rule) => {
              const state = rule.state?.status ?? "ok";
              const isMetricRule = rule.condition.query.kind === "metric";
              return (
                <div
                  key={rule.id}
                  className={cn(
                    "space-y-3 rounded-lg border border-border bg-elev-2 p-3.5",
                    !rule.enabled && "opacity-60",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-xs font-medium text-foreground">{rule.name}</span>
                        <StatusPill status={severityTone[rule.severity]}>{rule.severity}</StatusPill>
                        <StatusPill status={stateTone[state] ?? "neutral"}>
                          {state === "firing" ? "firing" : state === "pending" ? "pending" : "ok"}
                        </StatusPill>
                        {!rule.enabled && <StatusPill status="neutral">paused</StatusPill>}
                        {!isMetricRule && (
                          <Pill className="px-2 py-0 text-[11px]">{rule.condition.query.kind} query</Pill>
                        )}
                      </div>
                      <code className="block truncate font-mono text-xs text-muted-foreground">
                        {conditionSummary(rule)}
                        {rule.condition.forDuration && rule.condition.forDuration !== "0s"
                          ? ` for ${rule.condition.forDuration}`
                          : ""}
                        {` · every ${rule.condition.evaluateEvery}`}
                      </code>
                      {rule.description && (
                        <p className="text-[13px] text-muted-foreground">{rule.description}</p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => runTest(rule)}
                        disabled={test.isPending}
                      >
                        {test.isPending ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Wand2 className="size-3" />
                        )}
                        Test
                      </Button>
                      <Button variant="outline" size="xs" onClick={() => openEdit(rule)}>
                        <Pencil className="size-3" />
                        Edit
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" />}>
                          <MoreVertical className="size-3.5" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem onClick={() => toggleEnabled(rule)}>
                            {rule.enabled ? (
                              <>
                                <Pause className="mr-2 size-3.5" />
                                Pause rule
                              </>
                            ) : (
                              <>
                                <Play className="mr-2 size-3.5" />
                                Resume rule
                              </>
                            )}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => setDeleting(rule)}
                            className="text-error data-highlighted:text-error"
                          >
                            <Trash2 className="mr-2 size-3.5" />
                            Delete rule
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-fg-subtle">
                    <span className="flex items-center gap-1">
                      <Activity className="size-3" />
                      last value{" "}
                      <span className="tabular-nums text-foreground">{rule.state?.lastValue ?? "—"}</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="size-3" />
                      checked {relTime(rule.state?.lastEvaluatedAt ?? null)}
                    </span>
                    {rule.channels.length > 0 ? (
                      <span className="flex items-center gap-1">
                        <Bell className="size-3" />
                        {rule.channels.map((c) => sourceName(c.sourceId)).join(", ")}
                        {rule.channels.some((c) => c.template) && " · custom message"}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-warn">
                        <BellOff className="size-3" />
                        no integration
                      </span>
                    )}
                    {rule.escalation && <span>escalates after {rule.escalation.afterMinutes}m</span>}
                    {rule.autoResolve && (
                      <span className="flex items-center gap-1">
                        <CheckCircle2 className="size-3" />
                        auto-resolves
                      </span>
                    )}
                  </div>

                  {rule.state?.lastError && (
                    <p className="break-all rounded-md bg-error/12 px-2.5 py-2 text-[11px] text-error">
                      Last evaluation error: {rule.state.lastError}
                    </p>
                  )}
                  {testResult[rule.id] && (
                    <p className="text-[11px] text-fg-subtle">
                      Test: <span className="tabular-nums text-muted-foreground">{testResult[rule.id]}</span>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </QueryState>
      </Frame>

      {/* ── History ── */}
      {serviceAlerts.length > 0 && (
        <Frame
          crumbs={[service.name, "Alert history"]}
          right={
            <Link href="/alerts" className="text-[11px] text-primary hover:underline">
              All alerts
            </Link>
          }
        >
          <ul className="-mx-1">
            {serviceAlerts.slice(0, 10).map((alert) => (
              <li
                key={alert.id}
                className="flex h-9 items-center gap-3 border-b border-border px-1 text-xs last:border-b-0"
              >
                <StatusPill status={severityTone[alert.severity]} className="w-[74px] justify-center">
                  {alert.severity}
                </StatusPill>
                <span className="flex-1 truncate text-foreground">{ruleName(alert.ruleId)}</span>
                <StatusPill
                  status={alert.status === "active" ? "error" : statusTone(alert.status)}
                  className="hidden w-[74px] justify-center sm:inline-flex"
                >
                  {alert.status}
                </StatusPill>
                <span className="w-16 text-right tabular-nums text-[11px] text-fg-subtle">
                  {relTime(alert.triggeredAt)}
                </span>
              </li>
            ))}
          </ul>
        </Frame>
      )}

      <AlertRuleSheet
        open={sheetOpen}
        onOpenChange={(v) => {
          setSheetOpen(v);
          if (!v) setEditing(null);
        }}
        service={service}
        rule={editing}
        onSaved={() => rulesQuery.refetch()}
      />
      <DeleteRuleDialog
        rule={deleting}
        onOpenChange={(v) => !v && setDeleting(null)}
        onDeleted={() => rulesQuery.refetch()}
      />
    </div>
  );
}
