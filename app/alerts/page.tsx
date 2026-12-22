"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DayBars,
  FilterChips,
  Legend,
  LiveIndicator,
  Meta,
  PageHeader,
  SegmentBar,
  StatCard,
  StatDetail,
  StatusDot,
  StatusPill,
  TickStrip,
  confirmAction,
  type Status,
  ValueSkeleton,
} from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import {
  OPERATOR_WORDS,
  type Alert,
  type AlertCondition,
  type AlertRule,
} from "@/lib/api/endpoints/alerts";
import {
  CopyRuleDialog,
  metricRuleSubject,
} from "@/components/alerts/CopyRuleDialog";
import {
  useAlerts,
  useAlertRules,
  useDeleteAlertRule,
  useUpdateAlertRule,
} from "@/hooks/api/useAlerts";
import { useServices } from "@/hooks/api/useObserve";
import { useApplications } from "@/hooks/api/useApplications";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  RULE_SOURCES,
  RULE_SOURCE_ORDER,
  ruleSource,
  ruleSourceKey,
  ruleSubject,
  type RuleSourceKey,
  type SubjectLookups,
} from "@/components/alerts/rule-source";
import type { MonitoredService } from "@/lib/api/endpoints/observe";
import {
  Evidence,
  conditionLabel,
  relTime,
  ruleServiceId,
} from "@/components/alerts/alert-format";
import {
  AlertRuleSheetHost,
  NewAlertRuleButton,
  type AlertTarget,
} from "@/components/alerts/AlertRuleLauncher";
import { useQueryClient } from "@tanstack/react-query";
import { useAlertActions } from "@/components/alerts/useAlertActions";
import { AlertDetailPanel } from "@/components/alerts/AlertDetailPanel";
import { useLayoutStore } from "@/lib/store";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";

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

/** Kinds edited by a sheet of their own — no monitored service to resolve first. */
const SHEET_KINDS = new Set([
  "composite",
  "loadtest",
  "backup",
  "ci",
  "deploy",
  "rum",
  "k8s",
  "analytics",
  "logs",
  "traces",
]);

function canEdit(rule: AlertRule): boolean {
  return (
    SHEET_KINDS.has(rule.condition?.query?.kind ?? "") || !!ruleServiceId(rule)
  );
}

/** Firing first, then warning, pending, ok; paused rules last. */
const STATE_RANK: Record<string, number> = {
  firing: 0,
  warning: 1,
  pending: 2,
  ok: 3,
};
function ruleRank(rule: AlertRule): number {
  if (!rule.enabled) return 9;
  return STATE_RANK[rule.state?.status ?? ""] ?? 4;
}

/** Severity, rule state and alert status → frame status tone (STYLING.md §2.2). */
const SEVERITY: Record<string, Status> = {
  critical: "error",
  warning: "warn",
  info: "info",
};
const RULE_STATE: Record<string, Status> = {
  ok: "ok",
  warning: "warn",
  pending: "info",
  firing: "error",
};
const ALERT_STATUS: Record<string, Status> = {
  active: "error",
  acknowledged: "warn",
  silenced: "neutral",
  resolved: "ok",
};

type AlertFilter = "open" | "active" | "acknowledged" | "resolved" | "all";
type PageTab = "alerts" | "rules";
const DAY_MS = 24 * 60 * 60 * 1000;

export default function AlertsPage() {
  const alertsQuery = useAlerts();
  const rulesQuery = useAlertRules();
  const servicesQuery = useServices({ limit: 200 });
  /** every rule's threshold is listed in its metric's own unit, read off the service */
  const services = useMemo(
    () => servicesQuery.data?.items ?? [],
    [servicesQuery.data],
  );
  const updateRule = useUpdateAlertRule();
  const deleteRule = useDeleteAlertRule();
  const qc = useQueryClient();
  const activeWorkspaceId = useAuthStore((s) => s.activeWorkspaceId);

  /** rule being edited, with the target its editor needs */
  const [editing, setEditing] = useState<{
    target: AlertTarget;
    rule: AlertRule;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AlertRule | null>(null);
  const [copying, setCopying] = useState<AlertRule | null>(null);
  const [alertFilter, setAlertFilter] = useState<AlertFilter>("open");
  /** narrow the feed to one source — "everything Kubernetes is complaining about" */
  const [sourceFilter, setSourceFilter] = useState<RuleSourceKey | "all">(
    "all",
  );
  /** the SSE stream is up — the header's live dot says so rather than implying it */
  const [streamLive, setStreamLive] = useState(false);
  /** the clock the "this week" bars are drawn against — read once, not per render */
  const [now] = useState(() => Date.now());
  /** `?alert=<id>` — the link a notification carries; that row is shown and highlighted */
  const [focusedAlertId, setFocusedAlertId] = useState<string | null>(null);
  /** `?tab=rules` deep-links the rule list; the alerts tab is the default */
  const [tab, setTab] = useState<PageTab>("alerts");
  const changeTab = (next: PageTab) => {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "alerts") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  };
  /** the alert a notification link named — its rule's group opens on arrival */
  const [linkedAlertId, setLinkedAlertId] = useState<string | null>(null);
  /** rules whose earlier firings are shown under their row */
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "rules") setTab("rules");
    const id = params.get("alert");
    if (id) {
      setFocusedAlertId(id);
      setLinkedAlertId(id);
      setAlertFilter("all");
    }
  }, []);
  useEffect(() => {
    if (!focusedAlertId || !alertsQuery.data) return;
    document
      .getElementById(`alert-${focusedAlertId}`)
      ?.scrollIntoView({ block: "center" });
  }, [focusedAlertId, alertsQuery.data]);

  const alerts = useMemo(
    () => alertsQuery.data?.items ?? [],
    [alertsQuery.data],
  );
  const alertById = useMemo(
    () => new Map(alerts.map((a) => [a.id, a])),
    [alerts],
  );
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
  const appsQuery = useApplications({ limit: 200 });
  const lookups = useMemo<SubjectLookups>(() => {
    const apps = new Map<string, string>();
    for (const a of appsQuery.data?.items ?? []) apps.set(a.id, a.name);
    return { services: serviceNames, apps };
  }, [appsQuery.data, serviceNames]);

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

  const actions = useAlertActions();
  const ruleName = (a: Alert) => ruleMap.get(a.ruleId)?.name ?? "this alert";

  const handleToggle = async (rule: AlertRule) => {
    if (
      !(await confirmAction(
        rule.enabled
          ? {
              title: `Pause the rule ${rule.name}?`,
              description:
                "It stops evaluating, so it cannot fire or notify anyone until it is resumed.",
              confirmLabel: "Pause rule",
            }
          : {
              title: `Resume the rule ${rule.name}?`,
              description:
                "It starts evaluating again and can fire and notify on its next check.",
              confirmLabel: "Resume rule",
            },
      ))
    )
      return;
    try {
      await updateRule.mutateAsync({
        id: rule.id,
        body: { enabled: !rule.enabled },
      });
      toast.success(
        rule.enabled ? `Paused "${rule.name}"` : `Resumed "${rule.name}"`,
      );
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
    if (rule.condition?.query?.kind === "analytics") {
      setEditing({ target: { analytics: true }, rule });
      return;
    }
    const telemetry = ruleTelemetryKind(rule);
    if (telemetry) {
      setEditing({ target: { telemetry }, rule });
      return;
    }
    const serviceId = ruleServiceId(rule);
    if (!serviceId) {
      toast.error(
        "This rule is not attached to a monitored service — edit it where it was created.",
      );
      return;
    }
    setEditing({ target: { serviceId }, rule });
  };

  /**
   * One row per RULE, not per firing: a flapping rule would otherwise bury every
   * other alert. The row stands for the rule's most urgent firing (open before
   * resolved, newest first); the rest are behind its "×N".
   */
  const URGENCY: Record<string, number> = {
    active: 0,
    acknowledged: 1,
    silenced: 2,
    resolved: 3,
  };
  const groupByRule = (list: Alert[]) => {
    const byRule = new Map<string, Alert[]>();
    for (const a of list)
      byRule.set(a.ruleId, [...(byRule.get(a.ruleId) ?? []), a]);
    return [...byRule.values()]
      .map((items) => {
        const sorted = [...items].sort(
          (x, y) =>
            (URGENCY[x.status] ?? 4) - (URGENCY[y.status] ?? 4) ||
            new Date(y.triggeredAt).getTime() -
              new Date(x.triggeredAt).getTime(),
        );
        return { lead: sorted[0]!, rest: sorted.slice(1) };
      })
      .sort(
        (x, y) =>
          new Date(y.lead.triggeredAt).getTime() -
          new Date(x.lead.triggeredAt).getTime(),
      );
  };
  const filterStatus = (f: AlertFilter) =>
    f === "all"
      ? alerts
      : f === "open"
        ? alerts.filter((a) => a.status !== "resolved")
        : alerts.filter((a) => a.status === f);
  /** chip counts are RULES, matching the rows the chip shows */
  const rulesIn = (f: AlertFilter) =>
    new Set(filterStatus(f).map((a) => a.ruleId)).size;
  const counts = {
    active: rulesIn("active"),
    acknowledged: rulesIn("acknowledged"),
    resolved: rulesIn("resolved"),
  };
  const criticalActive = new Set(
    alerts
      .filter((a) => a.status === "active" && a.severity === "critical")
      .map((a) => a.ruleId),
  ).size;
  const rulesPaused = rules.filter((r) => !r.enabled).length;
  const rulesFailing = rules.filter(
    (r) => r.enabled && r.state?.lastError,
  ).length;
  const newestFirst = (list: Alert[]) =>
    [...list].sort(
      (x, y) =>
        new Date(y.triggeredAt).getTime() - new Date(x.triggeredAt).getTime(),
    );
  const latestActive =
    newestFirst(alerts.filter((a) => a.status === "active"))[0] ?? null;
  const oldestAcked =
    alerts
      .filter((a) => a.status === "acknowledged" && a.acknowledgedAt)
      .sort(
        (x, y) =>
          new Date(x.acknowledgedAt!).getTime() -
          new Date(y.acknowledgedAt!).getTime(),
      )[0] ?? null;
  const failingRule = rules.find((r) => r.enabled && r.state?.lastError) ?? null;
  const pausedRule = rules.find((r) => !r.enabled) ?? null;
  /** one tick per rule: is it being checked? */
  const ruleTicks: Status[] = rules.map((r) =>
    !r.enabled ? "neutral" : r.state?.lastError ? "warn" : "ok",
  );
  /** alerts that fired on each of the last 7 days, stacked by severity */
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const severityStatus = { critical: "error", warning: "warn", info: "info" } as const;
  const weekStart = startOfToday - 6 * DAY_MS;
  const firedWeek = { critical: 0, warning: 0, info: 0 };
  for (const a of alerts) {
    if (new Date(a.triggeredAt).getTime() >= weekStart) firedWeek[a.severity] += 1;
  }
  const firedDays = Array.from({ length: 7 }, (_, i) => {
    const start = weekStart + i * DAY_MS;
    const inDay = alerts.filter((a) => {
      const t = new Date(a.triggeredAt).getTime();
      return t >= start && t < start + DAY_MS;
    });
    return {
      label:
        i === 6
          ? "Today"
          : new Date(start).toLocaleDateString(undefined, { weekday: "short" }),
      parts: (["critical", "warning", "info"] as const).map((sev) => ({
        status: severityStatus[sev] as Status,
        value: inDay.filter((a) => a.severity === sev).length,
      })),
    };
  });
  const byStatus = filterStatus(alertFilter);
  /** the sources present under the status filter, with how many rules each */
  const sourceCounts = new Map<RuleSourceKey, number>();
  for (const g of groupByRule(byStatus)) {
    const k = ruleSourceKey(ruleMap.get(g.lead.ruleId));
    sourceCounts.set(k, (sourceCounts.get(k) ?? 0) + 1);
  }
  const visibleGroups = groupByRule(
    sourceFilter === "all"
      ? byStatus
      : byStatus.filter(
          (a) => ruleSourceKey(ruleMap.get(a.ruleId)) === sourceFilter,
        ),
  );
  const toggleExpanded = (ruleId: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(ruleId)) next.delete(ruleId);
      else next.add(ruleId);
      return next;
    });

  const setRightPanel = useLayoutStore((st) => st.setRightPanel);
  const openAlert = (a: Alert) => {
    setFocusedAlertId(a.id);
    setRightPanel(
      ruleName(a),
      <AlertDetailPanel
        alertId={a.id}
        services={services}
        lookups={lookups}
        onEditRule={startEdit}
      />,
    );
  };

  /** rules grouped by where their signal comes from; a group with trouble sorts first */
  const ruleGroups = useMemo(() => {
    const groups = new Map<RuleSourceKey, AlertRule[]>();
    for (const r of rules) {
      const k = ruleSourceKey(r);
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    return RULE_SOURCE_ORDER.filter((k) => groups.has(k))
      .map((k) => {
        const items = [...groups.get(k)!].sort(
          (a, b) => ruleRank(a) - ruleRank(b) || a.name.localeCompare(b.name),
        );
        return {
          source: RULE_SOURCES[k],
          items,
          firing: items.filter((r) => r.enabled && r.state?.status === "firing")
            .length,
          warning: items.filter(
            (r) => r.enabled && r.state?.status === "warning",
          ).length,
        };
      })
      .sort(
        (a, b) =>
          Number(b.firing > 0) - Number(a.firing > 0) ||
          Number(b.warning > 0) - Number(a.warning > 0),
      );
  }, [rules]);

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        className="pb-3"
        title="Alerts"
        description="Alerts are what fired. Rules decide when something fires."
        empty={
          !alertsQuery.isLoading &&
          !rulesQuery.isLoading &&
          !alertsQuery.isError &&
          !rulesQuery.isError &&
          alerts.length === 0 &&
          rules.length === 0
        }
        actions={
          <div className="flex items-center gap-3">
            {streamLive ? (
              <LiveIndicator />
            ) : (
              <span className="tabular-nums text-[11px] text-fg-subtle">
                manual refresh
              </span>
            )}
            {/* the one brand CTA on this screen */}
            <NewAlertRuleButton
              className="cta"
              onSaved={() => rulesQuery.refetch()}
            />
          </div>
        }
      />

      {/* Each card: the number, the one rule worth opening, the shape behind
          it. Firing and acknowledged narrow the feed below; the third opens the rules. */}
      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3">
        <StatCard
          icon={<Siren />}
          title="Firing now"
          subtitle={
            criticalActive > 0
              ? `${criticalActive} critical`
              : "no critical alerts"
          }
          value={alertsQuery.isLoading ? <ValueSkeleton /> : alertsQuery.isError ? "—" : counts.active}
          context={
            alertsQuery.isError
              ? "not loaded"
              : `${counts.active === 1 ? "rule" : "rules"} of ${rules.filter((r) => r.enabled).length} live`
          }
          badge={
            alertsQuery.isLoading || alertsQuery.isError
              ? null
              : criticalActive > 0
                ? { status: "error", label: "critical" }
                : counts.active > 0
                  ? { status: "error", label: "firing" }
                  : { status: "ok", label: "quiet" }
          }
          detail={
            latestActive ? (
              <StatDetail label="Latest" aside={relTime(latestActive.triggeredAt)}>
                {ruleName(latestActive)}
              </StatDetail>
            ) : (
              <StatDetail label="Latest">nothing firing</StatDetail>
            )
          }
          chart={<DayBars days={firedDays} />}
          footer={
            <>
              <Legend
                keepZero
                items={[
                  { status: "error", label: "critical", value: firedWeek.critical },
                  { status: "warn", label: "warning", value: firedWeek.warning },
                  { status: "info", label: "info", value: firedWeek.info },
                ]}
              />
              <span className="ml-auto">
                fired this week{alertsQuery.data?.nextCursor ? ", newest loaded" : ""}
              </span>
            </>
          }
          onClick={() => {
            changeTab("alerts");
            setAlertFilter("active");
          }}
          pressed={tab === "alerts" && alertFilter === "active"}
        />
        <StatCard
          icon={<BellOff />}
          title="Acknowledged"
          subtitle="someone is on it"
          value={
            alertsQuery.isLoading ? <ValueSkeleton /> : alertsQuery.isError ? "—" : counts.acknowledged
          }
          context={
            alertsQuery.isError
              ? "not loaded"
              : `${counts.acknowledged === 1 ? "rule" : "rules"} of ${counts.active + counts.acknowledged} open`
          }
          badge={
            alertsQuery.isLoading || alertsQuery.isError
              ? null
              : counts.acknowledged > 0
                ? { status: "warn", label: "being handled" }
                : { status: "neutral", label: "none" }
          }
          detail={
            oldestAcked ? (
              <StatDetail
                label="Longest"
                aside={`acked ${relTime(oldestAcked.acknowledgedAt)}`}
              >
                {ruleName(oldestAcked)}
              </StatDetail>
            ) : undefined
          }
          chart={
            <SegmentBar
              parts={[
                { status: "error", value: counts.active },
                { status: "warn", value: counts.acknowledged },
                { status: "ok", value: counts.resolved },
              ]}
            />
          }
          footer={
            <Legend
              items={[
                { status: "error", label: "firing", value: counts.active },
                { status: "warn", label: "acknowledged", value: counts.acknowledged },
                { status: "ok", label: "resolved", value: counts.resolved },
              ]}
            />
          }
          onClick={() => {
            changeTab("alerts");
            setAlertFilter("acknowledged");
          }}
          pressed={tab === "alerts" && alertFilter === "acknowledged"}
        />
        <StatCard
          icon={<Pause />}
          title="Rules not checking"
          subtitle={
            rulesPaused + rulesFailing > 0
              ? [
                  rulesPaused ? `${rulesPaused} paused` : null,
                  rulesFailing ? `${rulesFailing} can't evaluate` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : `all ${rules.length} rules are live`
          }
          value={
            rulesQuery.isLoading ? (
              <ValueSkeleton />
            ) : rulesQuery.isError ? (
              "—"
            ) : (
              rulesPaused + rulesFailing
            )
          }
          context={rulesQuery.isError ? "not loaded" : `of ${rules.length} rules`}
          badge={
            rulesQuery.isLoading || rulesQuery.isError
              ? null
              : rulesFailing > 0
                ? { status: "warn", label: "can't evaluate" }
                : rulesPaused > 0
                  ? { status: "neutral", label: "paused" }
                  : { status: "ok", label: "all live" }
          }
          detail={
            failingRule ? (
              <StatDetail
                label="Failing"
                aside={failingRule.state.lastEvaluatedAt ? relTime(failingRule.state.lastEvaluatedAt) : undefined}
              >
                {failingRule.name}
              </StatDetail>
            ) : pausedRule ? (
              <StatDetail label="Paused" aside={relTime(pausedRule.updatedAt)}>
                {pausedRule.name}
              </StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={ruleTicks} />}
          footer={
            rules.length ? (
              <Legend
                keepZero
                items={[
                  { status: "warn", label: "can't evaluate", value: rulesFailing },
                  { status: "ok", label: "live", value: rules.length - rulesPaused - rulesFailing },
                  { status: "neutral", label: "paused", value: rulesPaused },
                ]}
              />
            ) : (
              <span>No rules yet</span>
            )
          }
          onClick={() => changeTab("rules")}
          pressed={tab === "rules"}
        />
      </div>

      {/*
        Two nouns, two tabs: ALERTS are things that happened (act on them), RULES are
        configuration (edit them). Mixing them on one scroll read as one list.
      */}
      <Tabs
        value={tab}
        onValueChange={(v) => changeTab((v ?? "alerts") as PageTab)}
      >
        <TabsList>
          <TabsTrigger value="alerts">
            <Siren className="size-3.5" /> Alerts
            {counts.active + counts.acknowledged > 0 && (
              <span className="tabular-nums text-muted-foreground">
                {counts.active + counts.acknowledged}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="rules">
            <Bell className="size-3.5" /> Rules
            <span className="tabular-nums text-muted-foreground">
              {rules.length}
            </span>
            {rulesPaused + rulesFailing > 0 && <StatusDot status="warn" />}
          </TabsTrigger>
        </TabsList>

        {/* Alerts first — an operator opens this page to see what is firing. */}
        <TabsContent value="alerts" className="mt-3">
          <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
            <div className="flex items-center justify-between gap-3 px-3 pt-3 text-[13px] sm:px-4">
              <span className="text-muted-foreground">
                What fired, what it measured, and what to do about it.
              </span>
              <span className="tabular-nums text-[11px] text-muted-foreground">
                one row per rule · newest first
              </span>
            </div>
            <FilterChips<AlertFilter>
              className="mt-2"
              value={alertFilter}
              onChange={setAlertFilter}
              options={[
                {
                  value: "open",
                  label: "Open",
                  count: counts.active + counts.acknowledged,
                },
                { value: "active", label: "Firing", count: counts.active },
                {
                  value: "acknowledged",
                  label: "Acknowledged",
                  count: counts.acknowledged,
                },
                {
                  value: "resolved",
                  label: "Resolved",
                  count: counts.resolved,
                },
                { value: "all", label: "All", count: rulesIn("all") },
              ]}
              right={
                sourceCounts.size > 1 || sourceFilter !== "all" ? (
                  <Select
                    value={sourceFilter}
                    onValueChange={(v) =>
                      setSourceFilter((v ?? "all") as RuleSourceKey | "all")
                    }
                  >
                    <SelectTrigger size="sm" className="w-44">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">
                        Every source · {rulesIn(alertFilter)}
                      </SelectItem>
                      {RULE_SOURCE_ORDER.filter(
                        (k) => sourceCounts.has(k) || k === sourceFilter,
                      ).map((k) => (
                        <SelectItem key={k} value={k}>
                          {RULE_SOURCES[k].label} · {sourceCounts.get(k) ?? 0}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null
              }
            />
            <div className="px-1.5 py-1.5 sm:px-2.5">
              <QueryState
                isLoading={alertsQuery.isLoading}
                isError={alertsQuery.isError}
                error={alertsQuery.error}
                isEmpty={visibleGroups.length === 0}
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
                  {visibleGroups.map(({ lead: alert, rest }) => {
                    const rule = ruleMap.get(alert.ruleId);
                    const source = ruleSource(rule);
                    const subject = ruleSubject(rule, lookups);
                    const isActive = alert.status === "active";
                    const isAcknowledged = alert.status === "acknowledged";
                    const busy = actions.busy;
                    const name = rule?.name ?? alert.ruleId;
                    // a notification link to an older firing opens its rule's group
                    const isOpen =
                      expanded.has(alert.ruleId) !==
                      rest.some((a) => a.id === linkedAlertId);
                    return (
                      <li
                        key={alert.ruleId}
                        className="border-b border-border last:border-b-0"
                      >
                        <div
                          id={`alert-${alert.id}`}
                          onClick={() => openAlert(alert)}
                          className={cn(
                            "grid min-h-[60px] animate-feed-in cursor-pointer grid-cols-[92px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-md px-2.5 py-2.5 text-[13px] transition-colors hover:bg-muted/40 @3xl:grid-cols-[92px_minmax(0,1fr)_160px_84px_auto]",
                            alert.id === focusedAlertId &&
                              "bg-elev-3 hover:bg-elev-3",
                          )}
                        >
                          <StatusPill
                            status={ALERT_STATUS[alert.status] ?? "neutral"}
                            className="w-[92px] justify-center"
                          >
                            {alert.status === "active"
                              ? "firing"
                              : alert.status}
                          </StatusPill>
                          <div className="min-w-0">
                            {/* line 1 — which rule, how bad, how often */}
                            <p className="flex items-center gap-2 text-foreground">
                              <button
                                type="button"
                                className="truncate text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openAlert(alert);
                                }}
                              >
                                {name}
                              </button>
                              <span className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
                                <StatusDot
                                  status={SEVERITY[alert.severity] ?? "neutral"}
                                />
                                {alert.severity}
                              </span>
                              {rest.length > 0 && (
                                <button
                                  type="button"
                                  aria-expanded={isOpen}
                                  title={`${rest.length + 1} firings of this rule under this filter`}
                                  className="shrink-0 rounded-md border border-border bg-elev-2 px-1.5 text-[11px] tabular-nums text-muted-foreground hover:text-foreground"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleExpanded(alert.ruleId);
                                  }}
                                >
                                  ×{rest.length + 1}
                                </button>
                              )}
                            </p>
                            {/* line 2 — because of what: the source and what it watches */}
                            <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                              <source.Icon
                                className="size-3.5 shrink-0"
                                aria-hidden
                              />
                              <span className="shrink-0">{source.label}</span>
                              {subject && (
                                <>
                                  <span aria-hidden>·</span>
                                  <span className="truncate text-foreground/80">
                                    {subject}
                                  </span>
                                </>
                              )}
                            </p>
                            {/* line 3 — the condition in words */}
                            <p
                              className="mt-0.5 truncate text-xs text-muted-foreground"
                              title={conditionLabel(rule?.condition, services)}
                            >
                              {conditionLabel(rule?.condition, services)}
                            </p>
                          </div>
                          <Evidence
                            value={alert.value}
                            threshold={alert.threshold}
                            condition={rule?.condition}
                            services={services}
                            className="hidden @3xl:flex [&>span:first-child]:text-sm [&>span:first-child]:font-semibold"
                          />
                          <span className="hidden text-right text-[11px] tabular-nums text-muted-foreground @3xl:block">
                            {relTime(alert.triggeredAt)}
                          </span>
                          <div
                            className="flex shrink-0 items-center justify-end gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {/* PLAN_9 N7 — triage this alert: the drawer reads the alert
                            and its rule before it says anything about the cause */}
                            <ExplainWithAssistant
                              iconOnly
                              variant="ghost"
                              label="Explain this alert"
                              scope={{
                                kind: "alert",
                                id: alert.id,
                                label: name,
                              }}
                              seed="Why is this alert firing?"
                            />
                            {isActive && (
                              <Button
                                variant="outline"
                                size="xs"
                                disabled={busy}
                                onClick={() => actions.acknowledge(alert)}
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
                                  aria-label="Silence for 1 hour"
                                  disabled={busy}
                                  onClick={() => actions.silence(alert, name)}
                                >
                                  <BellOff className="size-3.5" />
                                </Button>
                                <Button
                                  variant="outline"
                                  size="xs"
                                  disabled={busy}
                                  onClick={() => actions.resolve(alert, name)}
                                >
                                  Resolve
                                </Button>
                              </>
                            )}
                          </div>
                          {/* narrow screens: evidence + time go under the text */}
                          <div className="col-start-2 col-end-4 flex items-center gap-3 @3xl:hidden">
                            <Evidence
                              value={alert.value}
                              threshold={alert.threshold}
                              condition={rule?.condition}
                              services={services}
                            />
                            <span className="text-[11px] tabular-nums text-muted-foreground">
                              {relTime(alert.triggeredAt)}
                            </span>
                          </div>
                        </div>
                        {/* earlier firings of the same rule */}
                        {isOpen && rest.length > 0 && (
                          <ol className="mb-2 ml-[104px] mr-2.5 divide-y divide-border rounded-md border border-border bg-elev-2">
                            {rest.map((a) => (
                              <li key={a.id}>
                                <button
                                  type="button"
                                  id={`alert-${a.id}`}
                                  onClick={() => openAlert(a)}
                                  className={cn(
                                    "flex w-full items-center gap-3 px-2.5 py-1.5 text-left text-xs hover:bg-muted/40",
                                    a.id === focusedAlertId && "bg-elev-3",
                                  )}
                                >
                                  <StatusPill
                                    status={ALERT_STATUS[a.status] ?? "neutral"}
                                    className="w-[92px] justify-center"
                                  >
                                    {a.status === "active"
                                      ? "firing"
                                      : a.status}
                                  </StatusPill>
                                  <Evidence
                                    value={a.value}
                                    threshold={a.threshold}
                                    condition={rule?.condition}
                                    services={services}
                                  />
                                  <span className="ml-auto tabular-nums text-[11px] text-muted-foreground">
                                    {relTime(a.triggeredAt)}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ol>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </QueryState>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="rules" className="mt-3">
          <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
            <div className="flex items-center justify-between gap-3 px-3 py-3 text-[13px] sm:px-4">
              <span className="text-muted-foreground">
                What is watched, grouped by where the signal comes from. Click a
                firing rule to see its alert.
              </span>
              <Meta
                parts={[
                  `${rules.length} rules`,
                  rulesPaused > 0 ? `${rulesPaused} paused` : null,
                ]}
              />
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
                      <TableHead className="pl-4">Rule</TableHead>
                      <TableHead>Condition</TableHead>
                      <TableHead>Last check</TableHead>
                      <TableHead>Severity</TableHead>
                      <TableHead>State</TableHead>
                      <TableHead className="pr-4 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ruleGroups.map((group) => (
                      <Fragment key={group.source.key}>
                        {/* group heading — where these rules read their signal from */}
                        <TableRow className="hover:bg-transparent">
                          <TableCell
                            colSpan={6}
                            className="bg-elev-2 py-1.5 pl-4"
                          >
                            <span className="flex items-center gap-2 text-xs">
                              <group.source.Icon
                                className="size-3.5 text-muted-foreground"
                                aria-hidden
                              />
                              <span className="font-medium text-foreground">
                                {group.source.label}
                              </span>
                              <span className="tabular-nums text-muted-foreground">
                                {group.items.length}
                              </span>
                              {group.firing > 0 && (
                                <StatusPill status="error">
                                  {group.firing} firing
                                </StatusPill>
                              )}
                              {group.warning > 0 && (
                                <StatusPill status="warn">
                                  {group.warning} warning
                                </StatusPill>
                              )}
                            </span>
                          </TableCell>
                        </TableRow>
                        {group.items.map((rule) => {
                          const subject = ruleSubject(rule, lookups);
                          const busy =
                            updateRule.isPending || deleteRule.isPending;
                          const state = rule.enabled
                            ? rule.state?.status
                            : "paused";
                          const lastError = rule.enabled
                            ? rule.state?.lastError
                            : null;
                          return (
                            <TableRow
                              key={rule.id}
                              className={cn(!rule.enabled && "opacity-60")}
                            >
                              <TableCell className="max-w-[22rem] pl-4">
                                <div className="flex items-center gap-2">
                                  <StatusDot
                                    status={
                                      rule.enabled
                                        ? (RULE_STATE[state ?? ""] ?? "neutral")
                                        : "neutral"
                                    }
                                  />
                                  <span className="truncate text-sm font-medium text-foreground">
                                    {rule.name}
                                  </span>
                                  {rule.state?.incidentCaseId && (
                                    <Link
                                      href={`/support/cases/${rule.state.incidentCaseId}`}
                                      title="The open incident this rule's firings are added to"
                                    >
                                      <StatusPill
                                        status="error"
                                        className="gap-1"
                                      >
                                        <Siren className="size-3" />
                                        incident
                                      </StatusPill>
                                    </Link>
                                  )}
                                </div>
                                {subject && (
                                  <p className="mt-0.5 truncate pl-4 text-xs text-muted-foreground">
                                    {subject}
                                  </p>
                                )}
                              </TableCell>
                              <TableCell className="max-w-[26rem]">
                                <p className="line-clamp-2 whitespace-normal text-xs text-muted-foreground">
                                  {conditionLabel(rule.condition, services)}
                                </p>
                              </TableCell>
                              <TableCell>
                                {lastError ? (
                                  <span
                                    className="block max-w-[12rem] truncate text-xs text-warn"
                                    title={lastError}
                                  >
                                    can&apos;t evaluate
                                  </span>
                                ) : (
                                  <Evidence
                                    value={
                                      rule.enabled
                                        ? rule.state?.lastValue
                                        : null
                                    }
                                    threshold={rule.condition?.threshold ?? 0}
                                    condition={rule.condition}
                                    services={services}
                                  />
                                )}
                                {rule.enabled &&
                                  rule.state?.lastEvaluatedAt && (
                                    <span className="block text-[11px] tabular-nums text-muted-foreground">
                                      {relTime(rule.state.lastEvaluatedAt)}
                                    </span>
                                  )}
                              </TableCell>
                              <TableCell>
                                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <StatusDot
                                    status={
                                      SEVERITY[rule.severity] ?? "neutral"
                                    }
                                  />
                                  {rule.severity}
                                </span>
                              </TableCell>
                              <TableCell>
                                {rule.enabled &&
                                rule.state?.activeAlertId &&
                                alertById.has(rule.state.activeAlertId) ? (
                                  <button
                                    type="button"
                                    title="Open the alert this rule raised"
                                    onClick={() =>
                                      openAlert(
                                        alertById.get(
                                          rule.state.activeAlertId!,
                                        )!,
                                      )
                                    }
                                    className="rounded-md hover:opacity-80"
                                  >
                                    <StatusPill
                                      status={
                                        RULE_STATE[state ?? ""] ?? "neutral"
                                      }
                                      className="w-[74px] justify-center underline-offset-2 hover:underline"
                                    >
                                      {state ?? "unknown"}
                                    </StatusPill>
                                  </button>
                                ) : (
                                  <StatusPill
                                    status={
                                      rule.enabled
                                        ? (RULE_STATE[state ?? ""] ?? "neutral")
                                        : "neutral"
                                    }
                                    className="w-[74px] justify-center"
                                  >
                                    {state ?? "unknown"}
                                  </StatusPill>
                                )}
                              </TableCell>
                              <TableCell className="pr-4 text-right">
                                <div className="flex items-center justify-end gap-0.5">
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title={rule.enabled ? "Pause" : "Resume"}
                                    aria-label={
                                      rule.enabled
                                        ? `Pause ${rule.name}`
                                        : `Resume ${rule.name}`
                                    }
                                    disabled={busy}
                                    onClick={() => handleToggle(rule)}
                                  >
                                    {rule.enabled ? (
                                      <Pause className="size-3.5" />
                                    ) : (
                                      <Play className="size-3.5" />
                                    )}
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title="Edit"
                                    aria-label={`Edit ${rule.name}`}
                                    disabled={busy || !canEdit(rule)}
                                    onClick={() => startEdit(rule)}
                                  >
                                    <Pencil className="size-3.5" />
                                  </Button>
                                  {metricRuleSubject(rule) && (
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      title="Copy to other services"
                                      aria-label={`Copy ${rule.name} to other services`}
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
                                    aria-label={`Delete ${rule.name}`}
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
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </QueryState>
          </div>
        </TabsContent>
      </Tabs>

      <AlertRuleSheetHost
        target={editing?.target ?? null}
        rule={editing?.rule ?? null}
        open={!!editing}
        onOpenChange={(o) => {
          if (!o) setEditing(null);
        }}
      />

      {copying && (
        <CopyRuleDialog
          rule={copying}
          open={!!copying}
          onOpenChange={(o) => !o && setCopying(null)}
        />
      )}

      <Dialog
        open={!!pendingDelete}
        onOpenChange={(o) => !o && setPendingDelete(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this alert rule?</DialogTitle>
            <DialogDescription>
              &ldquo;{pendingDelete?.name}&rdquo; stops evaluating immediately.
              Alerts it already raised stay in the history.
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
