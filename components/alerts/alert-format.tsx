import { OPERATOR_WORDS, type AlertCondition, type AlertRule } from "@/lib/api/endpoints/alerts";
import type { MonitoredService } from "@/lib/api/endpoints/observe";
import { describeMetric, thresholdScale, toShown } from "@/components/observe/metric-guide";
import { cn } from "@/lib/utils";

/**
 * How an alert and its rule read in words and numbers — shared by the /alerts
 * feed, the rule list and the alert detail panel, so a threshold is written in
 * the same unit everywhere.
 */

export function relTime(iso: string | null): string {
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
export interface ListScale {
  factor: number;
  suffix: string;
}
const PLAIN: ListScale = { factor: 1, suffix: "" };

/** `80 %`, `250 ms`, `0.5` — a stored threshold in the unit a person thinks in. */
export function fmtThreshold(v: number, scale: ListScale): string {
  const shown = toShown(String(v), { ...scale, hint: "", shownRange: null });
  if (!scale.suffix) return shown;
  return scale.suffix === "%" ? `${shown}%` : `${shown} ${scale.suffix}`;
}

/**
 * The unit a condition's threshold is in. Metric rules read the service's own
 * metric definition — exactly what the editor uses — so a 0–1 error rate stored
 * as 0.05 is listed as 5%, never as a bare 0.05.
 */
export function conditionScale(c: AlertCondition, services: MonitoredService[]): ListScale {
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
  if (q.kind === "rum") {
    if (q.check === "error-rate" || q.check === "sessions-drop") return { factor: 1, suffix: "%" };
    if (q.check === "vital-p75") return q.vital === "CLS" ? PLAIN : { factor: 1, suffix: "ms" };
    return { factor: 1, suffix: "errors" };
  }
  if (q.kind === "ci") {
    if (q.check === "success-rate" || q.check === "duration-regression") return { factor: 1, suffix: "%" };
    if (q.check === "p95-queue") return { factor: 1, suffix: "s" };
    return { factor: 1, suffix: q.check === "failures" ? "failed" : "jobs" };
  }
  if (q.kind === "loadtest") {
    if (q.check === "p95") return { factor: 1, suffix: "ms" };
    if (q.check === "run-failure") return { factor: 1, suffix: "runs" };
    return { factor: 1, suffix: "%" };
  }
  if (q.kind === "backup") return q.check === "hours-since-success" ? { factor: 1, suffix: "h" } : { factor: 1, suffix: "failed" };
  if (q.kind === "deploy") return { factor: 1, suffix: "deploys" };
  if (q.kind === "k8s") return { factor: 1, suffix: "objects" };
  return PLAIN;
}

/**
 * The evidence: what was measured against where the line is. A composite's
 * value is how many member rules fire, so it reads as "2 of 3 rules".
 */
export function Evidence({
  value,
  threshold,
  condition,
  services,
  className,
}: {
  value: number | null | undefined;
  threshold: number;
  condition: AlertCondition | undefined;
  services: MonitoredService[];
  className?: string;
}) {
  if (value == null || !condition) return null;
  if (condition.query.kind === "composite") {
    return (
      <span className={cn("tabular-nums text-[13px] text-foreground", className)}>
        {value} <span className="text-muted-foreground">of {condition.query.ruleIds.length} rules</span>
      </span>
    );
  }
  const scale = conditionScale(condition, services);
  return (
    <span className={cn("flex items-baseline gap-1.5 tabular-nums", className)}>
      <span className="text-[13px] font-medium text-foreground">{fmtThreshold(value, scale)}</span>
      <span className="text-[11px] text-muted-foreground">
        {condition.operator} {fmtThreshold(threshold, scale)}
      </span>
    </span>
  );
}

export function conditionLabel(c: AlertCondition | undefined, services: MonitoredService[] = []): string {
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
  if (c.query.kind === "analytics") {
    const q = c.query;
    const change = q.compare && q.compare !== "none" ? ` change (${q.compare === "percent" ? "%" : "absolute"})` : "";
    return `${q.agg ?? "sum"} of ${q.metric}${change}${q.window ? ` over ${q.window}` : ""} ${OPERATOR_WORDS[c.operator]} ${c.threshold}`;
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
export function ruleServiceId(rule: AlertRule): string | null {
  if (rule.condition?.query?.kind === "metric") return rule.condition.query.serviceId || null;
  return rule.labels?.serviceId || null;
}

