"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  FilterChips,
  KpiRow,
  KpiTile,
  LiveIndicator,
  Meta,
  Pill,
  StatusDot,
  StatusPill,
  confirmAction,
  type Status,
  ValueSkeleton,
} from "@/components/ops";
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
  Bell,
  Copy,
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
import { OPERATOR_WORDS, type Alert, type AlertCondition, type AlertRule } from "@/lib/api/endpoints/alerts";
import { CopyRuleDialog, metricRuleSubject } from "@/components/alerts/CopyRuleDialog";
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
import type { MonitoredService } from "@/lib/api/endpoints/observe";
import { describeMetric, thresholdScale, toShown } from "@/components/observe/metric-guide";
import {
  AlertRuleSheetHost,
  NewAlertRuleButton,
  type AlertTarget,
} from "@/components/alerts/AlertRuleLauncher";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";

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

/** How a threshold reads in the list — the same scale the editor types it in. */
interface ListScale {
  factor: number;
  suffix: string;
}
const PLAIN: ListScale = { factor: 1, suffix: "" };

/** `80 %`, `250 ms`, `0.5` — a stored threshold in the unit a person thinks in. */
function fmtThreshold(v: number, scale: ListScale): string {
  const shown = toShown(String(v), { ...scale, hint: "", shownRange: null });
  if (!scale.suffix) return shown;
  return scale.suffix === "%" ? `${shown}%` : `${shown} ${scale.suffix}`;
}

/**
 * The unit a condition's threshold is in. Metric rules read the service's own
 * metric definition — exactly what the editor uses — so a 0–1 error rate stored
 * as 0.05 is listed as 5%, never as a bare 0.05.
 */
function conditionScale(c: AlertCondition, services: MonitoredService[]): ListScale {
  const q = c.query;
  if (q.kind === "metric") {
    const service = services.find((s) => s.id === q.serviceId);
    if (!service) return PLAIN;
    const mapping = service.scrape?.mapping ?? {};
    const guide = describeMetric(q.metric, mapping[q.metric], service);
    const scale = thresholdScale(guide, q.agg ?? "avg");
    return { factor: scale.factor, suffix: scale.suffix };
  }
  if (q.kind === "traces") {
    if (q.check === "error-rate") return { factor: 1, suffix: "%" };
    if (q.check.startsWith("latency")) return { factor: 1, suffix: "ms" };
    if (q.check === "trace-count") return { factor: 1, suffix: "traces" };
    return { factor: 1, suffix: "spans" };
  }
  if (q.kind === "logs") return { factor: 1, suffix: q.agg === "distinct" ? "values" : "lines" };
  return PLAIN;
}

function conditionLabel(c: AlertCondition | undefined, services: MonitoredService[] = []): string {
  if (!c) return "—";
  // O4 — a composite counts rules; a warning is an earlier threshold on the same comparison
  if (c.query.kind === "composite") {
    return `${c.query.op === "and" ? "all" : "any"} of ${c.query.ruleIds.length} rules firing`;
  }
  if (c.query.kind === "loadtest") {
    const q = c.query;
    if (q.check === "run-failure") return `failed performance test runs in ${q.window ?? "24h"} ${OPERATOR_WORDS[c.operator]} ${c.threshold}`;
    const what = q.check === "p95" ? "p95 (ms)" : q.check === "error-rate" ? "error rate (%)" : "p95 vs baseline (%)";
    return `latest performance test run: ${what} ${OPERATOR_WORDS[c.operator]} ${c.threshold}`;
  }
  if (c.query.kind === "backup") {
    const q = c.query;
    return q.check === "hours-since-success"
      ? `hours since last good backup ${OPERATOR_WORDS[c.operator]} ${c.threshold}`
      : `failed backup runs over ${q.window ?? "24h"} ${OPERATOR_WORDS[c.operator]} ${c.threshold}`;
  }
  if (c.query.kind === "deploy") {
    const q = c.query;
    const scope = [q.environment, c.query.appId ? "one app" : null].filter(Boolean).join(" · ");
    const what =
      q.check === "stuck"
        ? `deployments running > ${q.stuckMinutes ?? 30} min`
        : `${q.check === "failed" ? "failed" : "rolled-back"} deployments over ${q.window ?? "1h"}`;
    return `${what}${scope ? ` (${scope})` : ""} ${OPERATOR_WORDS[c.operator]} ${c.threshold}`;
  }
  if (c.query.kind === "rum") {
    const q = c.query;
    const what: Record<string, string> = {
      "error-rate": "% of real-user sessions with an error",
      errors: "real-user errors",
      "vital-p75": `real-user ${q.vital ?? "LCP"} p75`,
      "sessions-drop": "% drop in real-user sessions",
    };
    return `${what[q.check] ?? q.check} over ${q.window ?? "15m"}${q.env ? ` (${q.env})` : ""} ${OPERATOR_WORDS[c.operator]} ${c.threshold}`;
  }
  if (c.query.kind === "k8s") {
    const q = c.query;
    return `k8s ${q.check}${q.namespace ? ` in ${q.namespace}` : ""} ${OPERATOR_WORDS[c.operator]} ${c.threshold}`;
  }
  if (c.query.kind === "ci") {
    const q = c.query;
    const what: Record<string, string> = {
      "success-rate": "CI success rate (%)",
      failures: "failed CI executions",
      "unhealthy-jobs": `CI jobs ${(q.health ?? ["broken", "flaky"]).join("/")}`,
      "p95-queue": "CI p95 queue (s)",
      "duration-regression": "CI median duration vs previous (%)",
    };
    return `${what[q.check] ?? q.check} over ${q.window ?? "24h"} ${OPERATOR_WORDS[c.operator]} ${c.threshold}`;
  }
  const scale = conditionScale(c, services);
  const base = baseConditionLabel(c, scale);
  return c.warning
    ? `${base} · warn when it ${OPERATOR_WORDS[c.operator]} ${fmtThreshold(c.warning.threshold, scale)}`
    : base;
}

function baseConditionLabel(c: AlertCondition, scale: ListScale): string {
  const q = c.query;
  const t = fmtThreshold(c.threshold, scale);
  if (q.kind === "metric") {
    return `${q.metric} ${OPERATOR_WORDS[c.operator]} ${t} (${q.agg ?? "avg"} over ${q.window ?? "5m"})`;
  }
  // PLAN_7 × alerts — say what was counted and over what search, not just "logs"
  if (q.kind === "logs") {
    const what = q.agg === "distinct" ? `distinct ${q.field ?? "?"}` : "lines";
    const scope = [q.q, ...(q.filters ?? []).map((f) => `${f.field} ${f.op} ${f.value ?? ""}`.trim())]
      .filter(Boolean)
      .join(" · ");
    return `${what}${scope ? ` matching ${scope}` : ""} over ${q.window ?? "5m"} ${OPERATOR_WORDS[c.operator]} ${t}`;
  }
  if (q.kind === "traces") {
    const scope = [q.service, q.operation, q.spanKind].filter(Boolean).join(" · ");
    return `${q.check}${scope ? ` on ${scope}` : ""} over ${q.window ?? "15m"} ${OPERATOR_WORDS[c.operator]} ${t}`;
  }
  return `${q.kind} ${OPERATOR_WORDS[c.operator]} ${t}`;
}

/** The monitored service a rule is attached to, if any. */
function ruleServiceId(rule: AlertRule): string | null {
  if (rule.condition?.query?.kind === "metric") return rule.condition.query.serviceId || null;
  return rule.labels?.serviceId || null;
}

/** K6_TESTING L3 — a performance test rule is edited by its own sheet. */
function ruleIsLoadTest(rule: AlertRule): boolean {
  return rule.condition?.query?.kind === "loadtest";
}

/** docs/CI.md — a CI health rule is edited by its own sheet. */
function ruleIsCi(rule: AlertRule): boolean {
  return rule.condition?.query?.kind === "ci";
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

/** Severity, rule state and alert status → frame status tone (STYLING.md §2.2). */
const SEVERITY: Record<string, Status> = { critical: "error", warning: "warn", info: "info" };
const RULE_STATE: Record<string, Status> = { ok: "ok", warning: "warn", pending: "info", firing: "error" };
const ALERT_STATUS: Record<string, Status> = {
  active: "error",
  acknowledged: "warn",
  silenced: "neutral",
  resolved: "ok",
};

type AlertFilter = "open" | "active" | "acknowledged" | "resolved" | "all";

export default function AlertsPage() {
  const alertsQuery = useAlerts();
  const rulesQuery = useAlertRules();
  const servicesQuery = useServices({ limit: 200 });
  /** every rule's threshold is listed in its metric's own unit, read off the service */
  const services = useMemo(() => servicesQuery.data?.items ?? [], [servicesQuery.data]);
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
  const [copying, setCopying] = useState<AlertRule | null>(null);
  const [alertFilter, setAlertFilter] = useState<AlertFilter>("open");
  /** the SSE stream is up — the header's live dot says so rather than implying it */
  const [streamLive, setStreamLive] = useState(false);
  /** `?alert=<id>` — the link a notification carries; that row is shown and highlighted */
  const [focusedAlertId, setFocusedAlertId] = useState<string | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("alert");
    if (id) {
      setFocusedAlertId(id);
      setAlertFilter("all");
    }
  }, []);
  useEffect(() => {
    if (!focusedAlertId || !alertsQuery.data) return;
    document.getElementById(`alert-${focusedAlertId}`)?.scrollIntoView({ block: "center" });
  }, [focusedAlertId, alertsQuery.data]);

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
        else {
          handle = h;
          setStreamLive(true);
        }
      })
      .catch(() => {
        /* stream unavailable — fall back to manual refresh */
        setStreamLive(false);
      });
    return () => {
      closed = true;
      handle?.close();
      setStreamLive(false);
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
    const name = ruleMap.get(a.ruleId)?.name ?? "this alert";
    if (
      !(await confirmAction({
        title: `Resolve ${name}?`,
        description: "The alert is closed and moves to Resolved; its notifications and escalation stop.",
        confirmLabel: "Resolve",
      }))
    )
      return;
    try {
      await resolve.mutateAsync({ id: a.id });
      toast.success("Alert resolved.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Resolve failed.");
    }
  };

  const handleSilence = async (a: Alert) => {
    const name = ruleMap.get(a.ruleId)?.name ?? "this alert";
    if (
      !(await confirmAction({
        title: `Silence ${name} for 1 hour?`,
        description: "No notifications for this alert for the next hour. It still shows as open.",
        confirmLabel: "Silence",
      }))
    )
      return;
    const until = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1h from confirming
    try {
      await silence.mutateAsync({ id: a.id, until });
      toast.success("Alert silenced for 1 hour.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Silence failed.");
    }
  };

  const handleToggle = async (rule: AlertRule) => {
    if (
      !(await confirmAction(
        rule.enabled
          ? {
              title: `Pause the rule ${rule.name}?`,
              description: "It stops evaluating, so it cannot fire or notify anyone until it is resumed.",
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
    if (ruleIsLoadTest(rule)) {
      setEditing({ target: { loadTest: true }, rule });
      return;
    }
    if (rule.condition?.query?.kind === "backup") {
      setEditing({ target: { backup: true }, rule });
      return;
    }
    if (ruleIsCi(rule)) {
      setEditing({ target: { ci: true }, rule });
      return;
    }
    if (rule.condition?.query?.kind === "deploy") {
      setEditing({ target: { deploy: true }, rule });
      return;
    }
    if (rule.condition?.query?.kind === "rum") {
      setEditing({ target: { rum: true }, rule });
      return;
    }
    if (rule.condition?.query?.kind === "k8s") {
      setEditing({ target: { k8s: true }, rule });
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

  const count = (st: string) => alerts.filter((a) => a.status === st).length;
  const counts = {
    active: count("active"),
    acknowledged: count("acknowledged"),
    resolved: count("resolved"),
  };
  const criticalActive = alerts.filter((a) => a.status === "active" && a.severity === "critical").length;
  const rulesFiring = rules.filter((r) => r.state?.status === "firing").length;
  const rulesPaused = rules.filter((r) => !r.enabled).length;
  const visibleAlerts =
    alertFilter === "all"
      ? alerts
      : alertFilter === "open"
        ? alerts.filter((a) => a.status !== "resolved")
        : alerts.filter((a) => a.status === alertFilter);

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Alerts</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            What is firing now, and the rules that decide it.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {streamLive ? (
            <LiveIndicator />
          ) : (
            <span className="tabular-nums text-[11px] text-fg-subtle">manual refresh</span>
          )}
          {/* the one brand CTA on this screen */}
          <NewAlertRuleButton className="cta" onSaved={() => rulesQuery.refetch()} />
        </div>
      </div>

      <KpiRow>
        <KpiTile
          label="Firing now"
          status={counts.active > 0 ? "error" : "ok"}
          value={alertsQuery.isLoading ? <ValueSkeleton /> : counts.active}
          hint={criticalActive > 0 ? `${criticalActive} critical` : "no critical alerts"}
        />
        <KpiTile
          label="Acknowledged"
          status={counts.acknowledged > 0 ? "warn" : "neutral"}
          value={alertsQuery.isLoading ? <ValueSkeleton /> : counts.acknowledged}
          hint="someone is on it"
        />
        <KpiTile
          label="Rules firing"
          status={rulesFiring > 0 ? "error" : rules.length > 0 ? "ok" : "neutral"}
          value={rulesQuery.isLoading ? <ValueSkeleton /> : rulesFiring}
          unit={`/ ${rules.length}`}
          hint={`${rules.length - rulesPaused} evaluating`}
        />
        <KpiTile
          label="Paused rules"
          status={rulesPaused > 0 ? "warn" : "neutral"}
          value={rulesQuery.isLoading ? <ValueSkeleton /> : rulesPaused}
          hint={rulesPaused > 0 ? "not evaluating" : "every rule is live"}
        />
      </KpiRow>

      {/* Alerts first — an operator opens this page to see what is firing. */}
      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between gap-3 px-3 pt-3 text-[13px] sm:px-4">
          <span className="flex items-center gap-2 font-medium text-foreground">
            <Siren className="size-4 text-fg-subtle" /> Recent alerts
          </span>
          <span className="tabular-nums text-[11px] text-fg-subtle">newest first</span>
        </div>
        <FilterChips<AlertFilter>
          className="mt-2 flex-wrap"
          value={alertFilter}
          onChange={setAlertFilter}
          options={[
            { value: "open", label: "Open", count: counts.active + counts.acknowledged },
            { value: "active", label: "Firing", count: counts.active },
            { value: "acknowledged", label: "Acknowledged", count: counts.acknowledged },
            { value: "resolved", label: "Resolved", count: counts.resolved },
            { value: "all", label: "All", count: alerts.length },
          ]}
        />
        <div className="px-1.5 py-1.5 sm:px-2.5">
          <QueryState
            isLoading={alertsQuery.isLoading}
            isError={alertsQuery.isError}
            error={alertsQuery.error}
            isEmpty={visibleAlerts.length === 0}
            emptyIcon={CheckCircle2}
            emptyTitle={alerts.length === 0 ? "No alerts" : "Nothing here"}
            emptyText={
              alerts.length === 0
                ? "No alerts have fired. All systems nominal."
                : "No alert matches this filter."
            }
            onRetry={() => alertsQuery.refetch()}
          >
            <ul>
              {visibleAlerts.map((alert) => {
                const rule = ruleMap.get(alert.ruleId);
                const isActive = alert.status === "active";
                const isAcknowledged = alert.status === "acknowledged";
                const busy = ack.isPending || resolve.isPending || silence.isPending;
                return (
                  <li
                    key={alert.id}
                    id={`alert-${alert.id}`}
                    className={cn(
                      "flex min-h-[52px] animate-feed-in flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-2.5 py-2 text-[13px] last:border-b-0",
                      alert.id === focusedAlertId && "bg-elev-3",
                    )}
                  >
                    <StatusPill
                      status={ALERT_STATUS[alert.status] ?? "neutral"}
                      className="w-[92px] shrink-0 justify-center"
                    >
                      {alert.status === "active" ? "firing" : alert.status}
                    </StatusPill>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate text-foreground">
                        <StatusDot status={SEVERITY[alert.severity] ?? "neutral"} />
                        <span className="truncate">{rule?.name ?? alert.ruleId}</span>
                      </p>
                      <Meta
                        className="block truncate"
                        parts={[alert.severity, conditionLabel(rule?.condition, services)]}
                      />
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                      {relTime(alert.triggeredAt)}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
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
                          size="xs"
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
                            size="icon-sm"
                            title="Silence 1h"
                            disabled={busy}
                            onClick={() => handleSilence(alert)}
                          >
                            <BellOff className="size-3.5" />
                          </Button>
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={busy}
                            onClick={() => handleResolve(alert)}
                          >
                            Resolve
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </QueryState>
        </div>
      </div>

      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between gap-3 px-3 py-3 text-[13px] sm:px-4">
          <span className="flex items-center gap-2 font-medium text-foreground">
            <Bell className="size-4 text-fg-subtle" /> Alert rules
          </span>
          <Meta parts={[`${rules.length} rules`, rulesPaused > 0 ? `${rulesPaused} paused` : null]} />
        </div>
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
          <div className="border-t border-border">
            <Table className="table-roomy">
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">rule</TableHead>
                  <TableHead>attached to</TableHead>
                  <TableHead>condition</TableHead>
                  <TableHead>severity</TableHead>
                  <TableHead>state</TableHead>
                  <TableHead className="pr-4 text-right">actions</TableHead>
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
                    (ruleIsLoadTest(rule) ? rule.labels?.test || "performance tests" : "") ||
                    (ruleIsCi(rule) ? rule.labels?.job || rule.labels?.pipeline || "CI health" : "") ||
                    (serviceId ? "service" : "—");
                  const busy = updateRule.isPending || deleteRule.isPending;
                  const state = rule.state?.status;
                  return (
                    <TableRow key={rule.id} className={cn(!rule.enabled && "opacity-60")}>
                      <TableCell className="pl-4">
                        <div className="flex items-center gap-2">
                          <StatusDot status={rule.enabled ? (RULE_STATE[state] ?? "neutral") : "neutral"} />
                          <span className="text-sm font-medium text-foreground">{rule.name}</span>
                          {!rule.enabled && <StatusPill status="neutral">paused</StatusPill>}
                          {rule.state?.incidentCaseId && (
                            <Link
                              href={`/support/cases/${rule.state.incidentCaseId}`}
                              title="The open incident this rule's firings are added to"
                            >
                              <StatusPill status="error" className="gap-1">
                                <Siren className="size-3" />
                                incident
                              </StatusPill>
                            </Link>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums text-xs text-muted-foreground">{target}</span>
                          {rule.labels?.appId && (
                            <Pill className="px-2 py-0 tabular-nums text-[11px]">app</Pill>
                          )}
                          {telemetry && (
                            <Pill className="px-2 py-0 tabular-nums text-[11px]">{telemetry}</Pill>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[28rem] truncate tabular-nums text-[11px] text-fg-subtle">
                        {conditionLabel(rule.condition, services)}
                      </TableCell>
                      <TableCell>
                        <StatusPill status={SEVERITY[rule.severity] ?? "neutral"}>{rule.severity}</StatusPill>
                      </TableCell>
                      <TableCell>
                        <StatusPill
                          status={RULE_STATE[state] ?? "neutral"}
                          className="w-[74px] justify-center"
                        >
                          {state ?? "unknown"}
                        </StatusPill>
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        <div className="flex items-center justify-end gap-0.5">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title={rule.enabled ? "Pause" : "Resume"}
                            disabled={busy}
                            onClick={() => handleToggle(rule)}
                          >
                            {rule.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Edit"
                            disabled={busy || (!serviceId && !telemetry && !ruleIsComposite(rule) && !ruleIsLoadTest(rule) && !ruleIsCi(rule))}
                            onClick={() => startEdit(rule)}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          {metricRuleSubject(rule) && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title="Copy to other services"
                              disabled={busy}
                              onClick={() => setCopying(rule)}
                            >
                              <Copy className="size-3.5" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Delete"
                            disabled={busy}
                            className="hover:bg-error/12 hover:text-error"
                            onClick={() => setPendingDelete(rule)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </QueryState>
      </div>

      <AlertRuleSheetHost
        target={editing?.target ?? null}
        rule={editing?.rule ?? null}
        open={!!editing}
        onOpenChange={(o) => {
          if (!o) setEditing(null);
        }}
      />

      {copying && (
        <CopyRuleDialog rule={copying} open={!!copying} onOpenChange={(o) => !o && setCopying(null)} />
      )}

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
