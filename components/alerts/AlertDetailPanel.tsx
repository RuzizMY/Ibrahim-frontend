"use client";

import Link from "next/link";
import { useMemo } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BellOff, ExternalLink, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusDot, StatusPill, type Status } from "@/components/ops";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { RuleTransitionsStrip } from "@/components/alerts/rule-shared";
import { Evidence, conditionLabel, conditionScale, fmtThreshold, relTime } from "@/components/alerts/alert-format";
import { ruleSource, ruleSubject, type SubjectLookups } from "@/components/alerts/rule-source";
import { useAlertActions } from "@/components/alerts/useAlertActions";
import { useAlertRuleTransitions, useAlertRules, useAlerts } from "@/hooks/api/useAlerts";
import { useServiceMetricsBatch } from "@/hooks/api/useObserve";
import type { Alert, AlertCondition, AlertRule } from "@/lib/api/endpoints/alerts";
import type { MonitoredService, ObserveRange } from "@/lib/api/endpoints/observe";
import { chartAxis, chartColors, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";

const ALERT_STATUS: Record<string, Status> = {
  active: "error",
  acknowledged: "warn",
  silenced: "neutral",
  resolved: "ok",
};
const SEVERITY: Record<string, Status> = { critical: "error", warning: "warn", info: "info" };

/** Wide enough to show the run-up to the firing, never wider than the store keeps. */
function rangeFor(triggeredAt: string): ObserveRange {
  const age = Date.now() - new Date(triggeredAt).getTime();
  if (age < 45 * 60_000) return "1h";
  if (age < 5 * 3_600_000) return "6h";
  if (age < 22 * 3_600_000) return "24h";
  return "7d";
}

function clock(t: number, range: ObserveRange): string {
  const d = new Date(t);
  return range === "7d"
    ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/**
 * One alert, opened from the /alerts feed: what it measured, where the line
 * is, how the value moved around the moment it fired, and what people did.
 * Reads the alert and its rule from the cached lists by id, so an action taken
 * here (or arriving over the stream) shows without reopening the panel.
 */
export function AlertDetailPanel({
  alertId,
  services,
  lookups,
  onEditRule,
}: {
  alertId: string;
  services: MonitoredService[];
  lookups: SubjectLookups;
  onEditRule?: (rule: AlertRule) => void;
}) {
  const alert = useAlerts().data?.items.find((a) => a.id === alertId);
  const rule = useAlertRules().data?.items.find((r) => r.id === alert?.ruleId);
  const actions = useAlertActions();

  if (!alert) {
    return <p className="p-4 text-[13px] text-muted-foreground">This alert is no longer in the list.</p>;
  }

  const source = ruleSource(rule);
  const subject = ruleSubject(rule, lookups);
  const name = rule?.name ?? "this alert";
  const open = alert.status === "active" || alert.status === "acknowledged";
  const metricQuery = rule?.condition?.query?.kind === "metric" ? rule.condition.query : null;

  return (
    <div className="space-y-5 p-4 text-[13px]">
      {/* what and where */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <StatusPill status={ALERT_STATUS[alert.status] ?? "neutral"}>
            {alert.status === "active" ? "firing" : alert.status}
          </StatusPill>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <StatusDot status={SEVERITY[alert.severity] ?? "neutral"} />
            {alert.severity}
          </span>
        </div>
        <h2 className="text-base font-semibold text-foreground">{name}</h2>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <source.Icon className="size-3.5 shrink-0" aria-hidden />
          <span>{source.label}</span>
          {subject && (
            <>
              <span aria-hidden>·</span>
              <span className="truncate text-foreground/80">{subject}</span>
            </>
          )}
        </p>
      </div>

      {/* why — measured against the line */}
      <div className="rounded-lg border border-border bg-elev-2 p-3">
        <p className="text-xs text-muted-foreground">Measured when it fired</p>
        <Evidence
          value={alert.value}
          threshold={alert.threshold}
          condition={rule?.condition}
          services={services}
          className="mt-1 [&>span:first-child]:text-xl [&>span:first-child]:font-semibold"
        />
        <p className="mt-2 text-xs text-muted-foreground">{conditionLabel(rule?.condition, services)}</p>
      </div>

      {/* how it moved */}
      {rule?.condition && (
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-foreground">Value around the firing</h3>
          {metricQuery ? (
            <MetricAroundFiring
              alert={alert}
              condition={rule.condition}
              serviceId={metricQuery.serviceId}
              metric={metricQuery.metric}
              services={services}
            />
          ) : (
            <TransitionsChart ruleId={rule.id} alert={alert} condition={rule.condition} services={services} />
          )}
        </section>
      )}

      {/* what people did */}
      <section className="space-y-1.5">
        <h3 className="text-xs font-medium text-foreground">Timeline</h3>
        <ol className="space-y-1 text-xs">
          <TimelineRow label="Fired" at={alert.triggeredAt} />
          {alert.acknowledgedAt && (
            <TimelineRow
              label={`Acknowledged${alert.acknowledgedBy ? ` by ${alert.acknowledgedBy}` : ""}`}
              at={alert.acknowledgedAt}
            />
          )}
          {alert.silencedUntil && (
            <TimelineRow label="Silenced until" at={alert.silencedUntil} absolute />
          )}
          {alert.resolvedAt && <TimelineRow label="Resolved" at={alert.resolvedAt} />}
        </ol>
        {alert.resolutionNote && (
          <p className="rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-xs text-muted-foreground">
            {alert.resolutionNote}
          </p>
        )}
      </section>

      {/* act */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-4">
        {alert.status === "active" && (
          <Button size="sm" disabled={actions.busy} onClick={() => actions.acknowledge(alert)}>
            Acknowledge
          </Button>
        )}
        {open && (
          <>
            <Button size="sm" variant="outline" disabled={actions.busy} onClick={() => actions.silence(alert, name)}>
              <BellOff className="size-3.5" /> Silence 1h
            </Button>
            <Button size="sm" variant="outline" disabled={actions.busy} onClick={() => actions.resolve(alert, name)}>
              Resolve
            </Button>
          </>
        )}
        <ExplainWithAssistant
          variant="ghost"
          label="Explain"
          scope={{ kind: "alert", id: alert.id, label: name }}
          seed="Why is this alert firing?"
        />
      </div>

      <div className="flex flex-wrap gap-3 text-xs">
        {rule && onEditRule && (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
            onClick={() => onEditRule(rule)}
          >
            <Pencil className="size-3" /> Edit the rule
          </button>
        )}
        {metricQuery && (
          <Link
            href={`/observe/${metricQuery.serviceId}`}
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
          >
            <ExternalLink className="size-3" /> Open the service
          </Link>
        )}
      </div>

      {rule && <RuleTransitionsStrip ruleId={rule.id} />}
    </div>
  );
}

function TimelineRow({ label, at, absolute }: { label: string; at: string; absolute?: boolean }) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums text-foreground" title={new Date(at).toLocaleString()}>
        {absolute ? new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : relTime(at)}
      </span>
    </li>
  );
}

/** The value line, the threshold, and a marker where it fired. */
function ValueChart({
  points,
  condition,
  services,
  firedAt,
  range,
}: {
  points: { t: number; v: number }[];
  condition: AlertCondition;
  services: MonitoredService[];
  firedAt: number;
  range: ObserveRange;
}) {
  const scale = conditionScale(condition, services);
  const fmt = (v: number) => fmtThreshold(v, scale);
  return (
    <div className="h-40">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
          <CartesianGrid {...chartGrid} />
          <XAxis
            {...chartAxis}
            dataKey="t"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(t: number) => clock(t, range)}
            minTickGap={32}
          />
          <YAxis {...chartAxis} width={52} tickFormatter={fmt} domain={["auto", "auto"]} />
          <Tooltip
            {...chartTooltip}
            labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
            formatter={(v) => [fmt(Number(v)), "value"]}
          />
          <ReferenceLine y={condition.threshold} stroke={chartColors.error} strokeDasharray="4 3" ifOverflow="extendDomain" />
          {condition.warning && (
            <ReferenceLine
              y={condition.warning.threshold}
              stroke={chartColors.warn}
              strokeDasharray="4 3"
              ifOverflow="extendDomain"
            />
          )}
          <ReferenceLine x={firedAt} stroke={chartColors.subtle} />
          <Line {...chartLine} type="monotone" dataKey="v" stroke={chartColors.primary} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function ChartLegend({ warning }: { warning: boolean }) {
  return (
    <p className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
      <span className="flex items-center gap-1">
        <span className="h-0 w-3 border-t border-dashed border-error" /> threshold
      </span>
      {warning && (
        <span className="flex items-center gap-1">
          <span className="h-0 w-3 border-t border-dashed border-warn" /> warning
        </span>
      )}
      <span className="flex items-center gap-1">
        <span className="h-3 w-0 border-l border-fg-subtle" /> fired
      </span>
    </p>
  );
}

function MetricAroundFiring({
  alert,
  condition,
  serviceId,
  metric,
  services,
}: {
  alert: Alert;
  condition: AlertCondition;
  serviceId: string;
  metric: string;
  services: MonitoredService[];
}) {
  const range = rangeFor(alert.triggeredAt);
  const q = useServiceMetricsBatch(serviceId, [metric], { range });
  const points = useMemo(
    () =>
      (q.data?.series?.[metric] ?? [])
        .filter((p) => p.value != null)
        .map((p) => ({ t: new Date(p.time).getTime(), v: p.value as number })),
    [q.data, metric],
  );
  if (q.isLoading) return <div className="h-40 animate-pulse rounded-md bg-muted/40" />;
  if (points.length < 2) {
    return <p className="text-xs text-muted-foreground">No readings of {metric} in the last {range}.</p>;
  }
  return (
    <>
      <ValueChart
        points={points}
        condition={condition}
        services={services}
        firedAt={new Date(alert.triggeredAt).getTime()}
        range={range}
      />
      <ChartLegend warning={!!condition.warning} />
    </>
  );
}

/**
 * Rules with no series of their own (deploys, CI, logs…) still record the value
 * at every state change — enough to show the climb and the recovery.
 */
function TransitionsChart({
  ruleId,
  alert,
  condition,
  services,
}: {
  ruleId: string;
  alert: Alert;
  condition: AlertCondition;
  services: MonitoredService[];
}) {
  const q = useAlertRuleTransitions(ruleId, 50);
  const points = useMemo(
    () =>
      (q.data?.items ?? [])
        .filter((t) => t.value != null)
        .map((t) => ({ t: new Date(t.at).getTime(), v: t.value as number }))
        .sort((a, b) => a.t - b.t),
    [q.data],
  );
  if (q.isLoading) return <div className="h-40 animate-pulse rounded-md bg-muted/40" />;
  if (points.length < 2) {
    return (
      <p className="text-xs text-muted-foreground">
        This kind of rule keeps no running series — only the value above, measured when it fired.
      </p>
    );
  }
  const span = points[points.length - 1]!.t - points[0]!.t;
  return (
    <>
      <ValueChart
        points={points}
        condition={condition}
        services={services}
        firedAt={new Date(alert.triggeredAt).getTime()}
        range={span > 22 * 3_600_000 ? "7d" : "24h"}
      />
      <p className="text-[11px] text-muted-foreground">Value at each state change, not a continuous reading.</p>
      <ChartLegend warning={!!condition.warning} />
    </>
  );
}
