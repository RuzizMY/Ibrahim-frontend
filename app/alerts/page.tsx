"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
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
  CheckCircle2,
  AlertCircle,
  Bell,
  Clock,
  BellOff,
  Pause,
  Pencil,
  Play,
  Siren,
  Trash2,
} from "lucide-react";
import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { toast } from "@/components/api/toast";
import { isApiError, alertsStream } from "@/lib/api";
import type { Alert, AlertCondition, AlertRule } from "@/lib/api/endpoints/alerts";
import {
  useAlerts,
  useAlertRules,
  useAcknowledgeAlert,
  useDeleteAlertRule,
  useResolveAlert,
  useSilenceAlert,
  useUpdateAlertRule,
} from "@/hooks/api/useAlerts";
import { useServices } from "@/hooks/api/useObserve";
import {
  AlertRuleSheetHost,
  NewAlertRuleButton,
  type AlertTarget,
} from "@/components/alerts/AlertRuleLauncher";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/auth-store";

function relTime(iso: string | null): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Date.now() - then;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function conditionLabel(c: AlertCondition | undefined): string {
  if (!c) return "—";
  // O4 — a composite counts rules; a warning is an earlier threshold on the same comparison
  if (c.query.kind === "composite") {
    return `${c.query.op === "and" ? "all" : "any"} of ${c.query.ruleIds.length} rules firing`;
  }
  const base = baseConditionLabel(c);
  return c.warning ? `${base} · warn ${c.operator} ${c.warning.threshold}` : base;
}

function baseConditionLabel(c: AlertCondition): string {
  const q = c.query;
  if (q.kind === "metric") {
    return `${q.agg ?? "avg"}(${q.metric}) over ${q.window ?? "5m"} ${c.operator} ${c.threshold}`;
  }
  // PLAN_7 × alerts — say what was counted and over what search, not just "logs"
  if (q.kind === "logs") {
    const what = q.agg === "distinct" ? `distinct ${q.field ?? "?"}` : "lines";
    const scope = [q.q, ...(q.filters ?? []).map((f) => `${f.field} ${f.op} ${f.value ?? ""}`.trim())]
      .filter(Boolean)
      .join(" · ");
    return `${what}${scope ? ` matching ${scope}` : ""} over ${q.window ?? "5m"} ${c.operator} ${c.threshold}`;
  }
  if (q.kind === "traces") {
    const scope = [q.service, q.operation, q.spanKind].filter(Boolean).join(" · ");
    return `${q.check}${scope ? ` on ${scope}` : ""} over ${q.window ?? "15m"} ${c.operator} ${c.threshold}`;
  }
  return `${q.kind} ${c.operator} ${c.threshold}`;
}

/** The monitored service a rule is attached to, if any. */
function ruleServiceId(rule: AlertRule): string | null {
  if (rule.condition?.query?.kind === "metric") return rule.condition.query.serviceId || null;
  return rule.labels?.serviceId || null;
}

/** O4 — a composite rule is edited by its own sheet. */
function ruleIsComposite(rule: AlertRule): boolean {
  return rule.condition?.query?.kind === "composite";
}

/** Logs and traces rules are edited by their own sheet, with no service to load. */
function ruleTelemetryKind(rule: AlertRule): "logs" | "traces" | null {
  const kind = rule.condition?.query?.kind;
  return kind === "logs" || kind === "traces" ? kind : null;
}

const severityClass: Record<string, string> = {
  critical: "border-destructive text-destructive",
  warning: "border-amber-500 text-amber-500",
  info: "border-primary text-primary",
};

const stateClass: Record<string, string> = {
  ok: "border-emerald-500 text-emerald-500",
  warning: "border-amber-500 text-amber-500",
  pending: "border-amber-500 text-amber-500",
  firing: "border-destructive text-destructive",
};

export default function AlertsPage() {
  const alertsQuery = useAlerts();
  const rulesQuery = useAlertRules();
  const servicesQuery = useServices({ limit: 100 });
  const ack = useAcknowledgeAlert();
  const resolve = useResolveAlert();
  const silence = useSilenceAlert();
  const updateRule = useUpdateAlertRule();
  const deleteRule = useDeleteAlertRule();
  const qc = useQueryClient();
  const activeWorkspaceId = useAuthStore((s) => s.activeWorkspaceId);

  /** rule being edited, with the target its editor needs */
  const [editing, setEditing] = useState<{ target: AlertTarget; rule: AlertRule } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AlertRule | null>(null);

  const alerts = useMemo(() => alertsQuery.data?.items ?? [], [alertsQuery.data]);
  const rules = useMemo(() => rulesQuery.data?.items ?? [], [rulesQuery.data]);
  const ruleMap = useMemo(() => {
    const m = new Map<string, AlertRule>();
    for (const r of rules) m.set(r.id, r);
    return m;
  }, [rules]);
  const serviceNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of servicesQuery.data?.items ?? []) m.set(s.id, s.name);
    return m;
  }, [servicesQuery.data]);

  // Live-update the instances list from the SSE stream.
  useEffect(() => {
    if (!activeWorkspaceId) return;
    let handle: { close: () => void } | undefined;
    let closed = false;
    alertsStream(activeWorkspaceId, {
      onEvent: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
    })
      .then((h) => {
        if (closed) h.close();
        else handle = h;
      })
      .catch(() => {
        /* stream unavailable — fall back to manual refresh */
      });
    return () => {
      closed = true;
      handle?.close();
    };
  }, [activeWorkspaceId, qc]);

  const handleAcknowledge = async (a: Alert) => {
    try {
      await ack.mutateAsync(a.id);
      toast.success("Alert acknowledged.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Acknowledge failed.");
    }
  };

  const handleResolve = async (a: Alert) => {
    try {
      await resolve.mutateAsync({ id: a.id });
      toast.success("Alert resolved.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Resolve failed.");
    }
  };

  const handleSilence = async (a: Alert) => {
    const until = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1h
    try {
      await silence.mutateAsync({ id: a.id, until });
      toast.success("Alert silenced for 1 hour.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Silence failed.");
    }
  };

  const handleToggle = async (rule: AlertRule) => {
    try {
      await updateRule.mutateAsync({ id: rule.id, body: { enabled: !rule.enabled } });
      toast.success(rule.enabled ? `Paused "${rule.name}"` : `Resumed "${rule.name}"`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to update the rule.");
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteRule.mutateAsync(pendingDelete.id);
      toast.success(`Deleted "${pendingDelete.name}"`);
      setPendingDelete(null);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete the rule.");
    }
  };

  const startEdit = (rule: AlertRule) => {
    if (ruleIsComposite(rule)) {
      setEditing({ target: { composite: true }, rule });
      return;
    }
    const telemetry = ruleTelemetryKind(rule);
    if (telemetry) {
      setEditing({ target: { telemetry }, rule });
      return;
    }
    const serviceId = ruleServiceId(rule);
    if (!serviceId) {
      toast.error("This rule is not attached to a monitored service — edit it where it was created.");
      return;
    }
    setEditing({ target: { serviceId }, rule });
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight">Alerts</h1>
          <p className="text-muted-foreground">Monitor and manage system alerts.</p>
        </div>
        <NewAlertRuleButton onSaved={() => rulesQuery.refetch()} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Alert Rules</CardTitle>
          <CardDescription>
            What each rule watches, and whether it is evaluating right now.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={rulesQuery.isLoading}
            isError={rulesQuery.isError}
            error={rulesQuery.error}
            isEmpty={rules.length === 0}
            emptyIcon={Bell}
            emptyTitle="No alert rules"
            emptyText="Create one over a service, an application, a log search or collected traces."
            onRetry={() => rulesQuery.refetch()}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Rule</TableHead>
                  <TableHead>Attached to</TableHead>
                  <TableHead>Condition</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rules.map((rule) => {
                  const serviceId = ruleServiceId(rule);
                  const telemetry = ruleTelemetryKind(rule);
                  const target =
                    (serviceId && serviceNames.get(serviceId)) ||
                    rule.labels?.app ||
                    rule.labels?.service ||
                    (telemetry === "logs" ? "log search" : telemetry === "traces" ? "spans" : "") ||
                    (ruleIsComposite(rule) ? "other rules" : "") ||
                    (serviceId ? "service" : "—");
                  const busy = updateRule.isPending || deleteRule.isPending;
                  return (
                    <TableRow key={rule.id}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          {rule.name}
                          {!rule.enabled && (
                            <Badge variant="secondary" className="text-[10px]">
                              paused
                            </Badge>
                          )}
                          {rule.state?.incidentCaseId && (
                            <Link
                              href={`/support/cases/${rule.state.incidentCaseId}`}
                              title="The open incident this rule's firings are added to"
                            >
                              <Badge variant="outline" className="gap-1 border-destructive/60 text-[10px] text-destructive">
                                <Siren className="h-3 w-3" />
                                incident
                              </Badge>
                            </Link>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        <div className="flex items-center gap-2">
                          {target}
                          {rule.labels?.appId && (
                            <Badge variant="outline" className="border-border/60 text-[10px]">
                              app
                            </Badge>
                          )}
                          {telemetry && (
                            <Badge variant="outline" className="border-border/60 text-[10px]">
                              {telemetry}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {conditionLabel(rule.condition)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={severityClass[rule.severity] ?? "border-border text-foreground"}
                        >
                          {rule.severity}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            stateClass[rule.state?.status] ?? "border-border text-muted-foreground"
                          }
                        >
                          {rule.state?.status ?? "unknown"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            title={rule.enabled ? "Pause" : "Resume"}
                            disabled={busy}
                            onClick={() => handleToggle(rule)}
                          >
                            {rule.enabled ? (
                              <Pause className="h-4 w-4" />
                            ) : (
                              <Play className="h-4 w-4" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Edit"
                            disabled={busy || (!serviceId && !telemetry && !ruleIsComposite(rule))}
                            onClick={() => startEdit(rule)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Delete"
                            disabled={busy}
                            onClick={() => setPendingDelete(rule)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </QueryState>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent Alerts</CardTitle>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={alertsQuery.isLoading}
            isError={alertsQuery.isError}
            error={alertsQuery.error}
            isEmpty={alerts.length === 0}
            emptyIcon={CheckCircle2}
            emptyTitle="No alerts"
            emptyText="No alerts have fired. All systems nominal."
            onRetry={() => alertsQuery.refetch()}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Alert Name</TableHead>
                  <TableHead>Condition</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Triggered</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {alerts.map((alert) => {
                  const rule = ruleMap.get(alert.ruleId);
                  const isActive = alert.status === "active";
                  const isAcknowledged = alert.status === "acknowledged";
                  const busy = ack.isPending || resolve.isPending || silence.isPending;
                  return (
                    <TableRow key={alert.id}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          {alert.status !== "resolved" ? (
                            <AlertCircle
                              className={`h-4 w-4 ${
                                alert.severity === "critical" ? "text-destructive" : "text-amber-500"
                              }`}
                            />
                          ) : (
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                          )}
                          {rule?.name ?? alert.ruleId}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {conditionLabel(rule?.condition)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={severityClass[alert.severity] ?? "border-border text-foreground"}
                        >
                          {alert.severity}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={isActive ? "default" : "secondary"}
                          className={
                            isActive
                              ? "bg-destructive/10 text-destructive hover:bg-destructive/20 shadow-none"
                              : ""
                          }
                        >
                          {alert.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {relTime(alert.triggeredAt)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          {/* PLAN_9 N7 — triage this alert: the drawer reads the alert
                              and its rule before it says anything about the cause */}
                          <ExplainWithAssistant
                            iconOnly
                            variant="ghost"
                            label="Explain this alert"
                            scope={{ kind: "alert", id: alert.id, label: rule?.name ?? "Alert" }}
                            seed="Why is this alert firing?"
                          />
                          {isActive && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() => handleAcknowledge(alert)}
                            >
                              Acknowledge
                            </Button>
                          )}
                          {(isActive || isAcknowledged) && (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                title="Silence 1h"
                                disabled={busy}
                                onClick={() => handleSilence(alert)}
                              >
                                <BellOff className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() => handleResolve(alert)}
                              >
                                Resolve
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </QueryState>
        </CardContent>
      </Card>

      <AlertRuleSheetHost
        target={editing?.target ?? null}
        rule={editing?.rule ?? null}
        open={!!editing}
        onOpenChange={(o) => {
          if (!o) setEditing(null);
        }}
      />

      <Dialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this alert rule?</DialogTitle>
            <DialogDescription>
              &ldquo;{pendingDelete?.name}&rdquo; stops evaluating immediately. Alerts it already
              raised stay in the history.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteRule.isPending}
              onClick={handleDelete}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
