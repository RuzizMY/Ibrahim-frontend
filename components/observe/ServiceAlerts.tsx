"use client";

// Alerts tab of a service dashboard: the rules watching this service, their
// live evaluator state, and the alert instances they have raised.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Activity,
  AlertTriangle,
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

const severityTone: Record<Severity, string> = {
  critical: "border-destructive text-destructive",
  warning: "border-amber-500 text-amber-500",
  info: "border-primary text-primary",
};

const stateTone: Record<string, string> = {
  ok: "border-emerald-500 text-emerald-500",
  pending: "border-amber-500 text-amber-500",
  firing: "border-destructive text-destructive",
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
    <div className="space-y-6">
      {/* ── Open alerts ── */}
      {openAlerts.length > 0 && (
        <Card className="border-destructive/40">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-destructive" />
              <span className="text-sm font-semibold">
                {openAlerts.length} open alert{openAlerts.length > 1 ? "s" : ""}
              </span>
            </div>
            {openAlerts.map((alert) => (
              <div
                key={alert.id}
                className="flex items-center gap-3 rounded-lg border border-border/60 bg-muted/20 p-3"
              >
                <Badge variant="outline" className={cn("text-[10px] h-5", severityTone[alert.severity])}>
                  {alert.severity}
                </Badge>
                <span className="text-sm font-medium truncate flex-1">{ruleName(alert.ruleId)}</span>
                <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                  {alert.value} vs {alert.threshold}
                </span>
                <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {relTime(alert.triggeredAt)}
                </span>
                {alert.status === "active" && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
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
                  size="sm"
                  className="h-7 text-xs"
                  disabled={resolve.isPending}
                  onClick={async () => {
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
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* ── Rules ── */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Alert rules</h2>
          <p className="text-xs text-muted-foreground">
            Each rule watches one metric of {service.name} and notifies the integrations you choose.
          </p>
        </div>
        <Button size="sm" className="h-8 text-xs" onClick={openNew} disabled={metricCount === 0}>
          <Plus className="h-3.5 w-3.5 mr-1" />
          New rule
        </Button>
      </div>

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
              <Card key={rule.id} className={cn(!rule.enabled && "opacity-60")}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold truncate">{rule.name}</span>
                        <Badge
                          variant="outline"
                          className={cn("text-[10px] h-5", severityTone[rule.severity])}
                        >
                          {rule.severity}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={cn("text-[10px] h-5", stateTone[state] ?? "border-border/60")}
                        >
                          {state === "firing" ? "firing" : state === "pending" ? "pending" : "ok"}
                        </Badge>
                        {!rule.enabled && (
                          <Badge variant="outline" className="text-[10px] h-5 border-border/60 text-muted-foreground">
                            paused
                          </Badge>
                        )}
                        {!isMetricRule && (
                          <Badge variant="outline" className="text-[10px] h-5 border-border/60 text-muted-foreground">
                            {rule.condition.query.kind} query
                          </Badge>
                        )}
                      </div>
                      <code className="block text-xs font-mono text-muted-foreground truncate">
                        {conditionSummary(rule)}
                        {rule.condition.forDuration && rule.condition.forDuration !== "0s"
                          ? ` for ${rule.condition.forDuration}`
                          : ""}
                        {` · every ${rule.condition.evaluateEvery}`}
                      </code>
                      {rule.description && (
                        <p className="text-xs text-muted-foreground/80">{rule.description}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => runTest(rule)}
                        disabled={test.isPending}
                      >
                        {test.isPending ? (
                          <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                        ) : (
                          <Wand2 className="h-3 w-3 mr-1" />
                        )}
                        Test
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => openEdit(rule)}
                      >
                        <Pencil className="h-3 w-3 mr-1" />
                        Edit
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={<Button variant="ghost" size="icon" className="h-7 w-7" />}
                        >
                          <MoreVertical className="h-3.5 w-3.5" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem onClick={() => toggleEnabled(rule)}>
                            {rule.enabled ? (
                              <>
                                <Pause className="h-3.5 w-3.5 mr-2" />
                                Pause rule
                              </>
                            ) : (
                              <>
                                <Play className="h-3.5 w-3.5 mr-2" />
                                Resume rule
                              </>
                            )}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => setDeleting(rule)}
                            className="text-destructive data-highlighted:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5 mr-2" />
                            Delete rule
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Activity className="h-3 w-3" />
                      last value{" "}
                      <span className="font-mono text-foreground/80">
                        {rule.state?.lastValue ?? "—"}
                      </span>
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      checked {relTime(rule.state?.lastEvaluatedAt ?? null)}
                    </span>
                    {rule.channels.length > 0 ? (
                      <span className="flex items-center gap-1">
                        <Bell className="h-3 w-3" />
                        {rule.channels.map((c) => sourceName(c.sourceId)).join(", ")}
                        {rule.channels.some((c) => c.template) && " · custom message"}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-amber-500">
                        <BellOff className="h-3 w-3" />
                        no integration
                      </span>
                    )}
                    {rule.escalation && (
                      <span>escalates after {rule.escalation.afterMinutes}m</span>
                    )}
                    {rule.autoResolve && (
                      <span className="flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" />
                        auto-resolves
                      </span>
                    )}
                  </div>

                  {rule.state?.lastError && (
                    <p className="text-[11px] text-destructive break-all">
                      Last evaluation error: {rule.state.lastError}
                    </p>
                  )}
                  {testResult[rule.id] && (
                    <p className="text-[11px] text-muted-foreground">
                      Test: <span className="font-mono">{testResult[rule.id]}</span>
                    </p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </QueryState>

      {/* ── History ── */}
      {serviceAlerts.length > 0 && (
        <Card>
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Alert history</span>
              <Link href="/alerts" className="text-xs text-primary hover:underline">
                All alerts
              </Link>
            </div>
            {serviceAlerts.slice(0, 10).map((alert) => (
              <div
                key={alert.id}
                className="flex items-center gap-3 rounded-lg border border-border/60 bg-muted/20 p-2.5"
              >
                <Badge variant="outline" className={cn("text-[10px] h-5", severityTone[alert.severity])}>
                  {alert.severity}
                </Badge>
                <span className="text-xs font-medium truncate flex-1">{ruleName(alert.ruleId)}</span>
                <span className="text-[11px] text-muted-foreground">{alert.status}</span>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {relTime(alert.triggeredAt)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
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
