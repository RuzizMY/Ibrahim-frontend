// Template parameters an alert channel message can reference.
//
// Mirrors `buildAlertScope` in the API (modules/alerts/notify.ts) — if a
// variable is added there, add it here so the editor's palette keeps listing
// everything that actually resolves. The samples are illustrative only; the
// editor renders a real preview against live values via /alert-rules/preview.

export interface AlertVar {
  /** what goes inside {{ }} */
  path: string;
  description: string;
  sample: string;
}

export interface AlertVarGroup {
  label: string;
  vars: AlertVar[];
}

export const ALERT_TEMPLATE_VARS: AlertVarGroup[] = [
  {
    label: "Value",
    vars: [
      { path: "value", description: "the evaluated value that fired the rule", sample: "142" },
      { path: "threshold", description: "the configured threshold", sample: "100" },
      { path: "operator", description: "comparison operator", sample: ">" },
      { path: "severity", description: "critical | warning | info", sample: "critical" },
      { path: "verb", description: "firing | escalated | resolved", sample: "firing" },
      { path: "kind", description: "fire | escalate | resolve", sample: "fire" },
      { path: "time", description: "when it fired (or resolved)", sample: "2026-07-28T09:12:04.000Z" },
      { path: "link", description: "link to the alert in Ibrahim", sample: "https://…/alerts/019f…" },
    ],
  },
  {
    label: "Metric",
    vars: [
      { path: "metric.key", description: "metric the condition reads", sample: "errors" },
      { path: "metric.agg", description: "how the window collapses", sample: "avg" },
      { path: "metric.window", description: "lookback window", sample: "5m" },
    ],
  },
  {
    // PLAN_7 × alerts — what a logs/traces rule was watching. Empty on a metric
    // rule, the same way `metric.*` is empty here.
    label: "Logs / traces",
    vars: [
      { path: "telemetry.query", description: "the search the rule counts", sample: "severity:ERROR" },
      { path: "telemetry.check", description: "trace check that fired", sample: "error-rate" },
      { path: "telemetry.service", description: "service the rule watches", sample: "checkout-api" },
      { path: "telemetry.operation", description: "span operation", sample: "POST /pay" },
      { path: "telemetry.field", description: "field a distinct count reads", sample: "host.name" },
      { path: "telemetry.window", description: "lookback window", sample: "5m" },
      { path: "telemetry.link", description: "link to the explorer", sample: "https://…/logs" },
      { path: "condition.kind", description: "metric | logs | traces | k8s | …", sample: "logs" },
    ],
  },
  {
    label: "Service",
    vars: [
      { path: "service.name", description: "monitored service name", sample: "checkout-api" },
      { path: "service.slug", description: "service slug", sample: "checkout-api" },
      { path: "service.env", description: "environment", sample: "production" },
      { path: "service.team", description: "owning team", sample: "payments" },
      { path: "service.status", description: "healthy | degraded | critical", sample: "critical" },
      { path: "service.link", description: "link to the service dashboard", sample: "https://…/observe/019f…" },
    ],
  },
  {
    label: "Rule",
    vars: [
      { path: "rule.name", description: "rule name", sample: "Error rate too high" },
      { path: "rule.description", description: "rule description", sample: "5xx above budget" },
      { path: "rule.for", description: "breach must hold this long", sample: "2m" },
      { path: "rule.every", description: "evaluation interval", sample: "1m" },
      { path: "labels.<key>", description: "any label set on the rule", sample: "payments" },
    ],
  },
  {
    label: "Alert",
    vars: [
      { path: "alert.id", description: "alert instance id", sample: "019f…" },
      { path: "alert.status", description: "active | acknowledged | resolved", sample: "active" },
      { path: "alert.triggeredAt", description: "fire timestamp", sample: "2026-07-28T09:12:04.000Z" },
      { path: "alert.resolvedAt", description: "resolve timestamp (empty while open)", sample: "" },
    ],
  },
];

/** Ready-made messages the editor offers as a starting point. */
export const ALERT_TEMPLATE_PRESETS: Array<{ label: string; template: string }> = [
  {
    label: "Default",
    template:
      "[{{severity}}] {{rule.name}} {{verb}}\n{{service.name}} · {{metric.key}} ({{metric.agg}} over {{metric.window}}) = {{value}}\nthreshold {{operator}} {{threshold}}\n{{link}}",
  },
  {
    label: "Short",
    template: "{{severity}}: {{service.name}} {{metric.key}} = {{value}} ({{operator}} {{threshold}})",
  },
  {
    label: "On-call",
    template:
      "🚨 {{service.name}} ({{service.env}}) — {{rule.name}} {{verb}}\n{{metric.key}}: {{value}} {{operator}} {{threshold}} for {{rule.for}}\nStatus: {{service.status}}\nDashboard: {{service.link}}\nAlert: {{link}}",
  },
  {
    label: "Logs",
    template:
      "[{{severity}}] {{rule.name}} {{verb}}\n{{value}} matching lines in {{telemetry.window}} — threshold {{operator}} {{threshold}}\nsearch: {{telemetry.query}}\n{{link}}",
  },
  {
    label: "Resolved-friendly",
    template: "✅ {{rule.name}} {{verb}} on {{service.name}} — {{metric.key}} back to {{value}}",
  },
];

const VAR_RE = /\{\{\s*([\w.$-]+)\s*\}\}/g;

function lookupPath(scope: unknown, path: string): unknown {
  let current: unknown = scope;
  for (const part of path.split(".")) {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** Same {{path}} substitution the API performs — used for the offline preview. */
export function renderTemplate(template: string, scope: Record<string, unknown>): string {
  return template.replace(VAR_RE, (_m, path: string) => {
    const value = lookupPath(scope, path);
    if (value === undefined || value === null) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    return JSON.stringify(value);
  });
}

/** Paths referenced by a template that no variable in the catalog provides. */
export function unknownVars(template: string): string[] {
  const known = new Set(ALERT_TEMPLATE_VARS.flatMap((g) => g.vars.map((v) => v.path)));
  const found = new Set<string>();
  for (const match of template.matchAll(VAR_RE)) {
    const path = match[1];
    // labels.<anything> is always valid — the catalog lists it as a pattern
    if (known.has(path) || path.startsWith("labels.")) continue;
    found.add(path);
  }
  return [...found];
}
