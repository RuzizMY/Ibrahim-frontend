import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  Boxes,
  Database,
  DatabaseBackup,
  Gauge,
  GitBranch,
  Layers,
  Rocket,
  ScrollText,
  Users,
  Waypoints,
} from "lucide-react";
import type { AlertRule } from "@/lib/api/endpoints/alerts";

/**
 * WHERE a rule's signal comes from — the answer to "this is firing because of
 * what". One entry per family of condition kinds, so the alert feed and the rule
 * list group and label the same way. Kind is the icon and the word, never a
 * colour (STYLING.md §5.3: colour means state).
 */
export type RuleSourceKey =
  | "service"
  | "logs"
  | "traces"
  | "rum"
  | "deploy"
  | "ci"
  | "loadtest"
  | "k8s"
  | "backup"
  | "analytics"
  | "composite"
  | "query";

export interface RuleSource {
  key: RuleSourceKey;
  /** plural noun for a group heading */
  label: string;
  Icon: LucideIcon;
}

export const RULE_SOURCES: Record<RuleSourceKey, RuleSource> = {
  service: { key: "service", label: "Service metrics", Icon: Activity },
  logs: { key: "logs", label: "Logs", Icon: ScrollText },
  traces: { key: "traces", label: "Traces", Icon: Waypoints },
  rum: { key: "rum", label: "Real users", Icon: Users },
  deploy: { key: "deploy", label: "Deployments", Icon: Rocket },
  ci: { key: "ci", label: "CI health", Icon: GitBranch },
  loadtest: { key: "loadtest", label: "Performance tests", Icon: Gauge },
  k8s: { key: "k8s", label: "Kubernetes", Icon: Boxes },
  backup: { key: "backup", label: "Backups", Icon: DatabaseBackup },
  analytics: { key: "analytics", label: "Business metrics", Icon: BarChart3 },
  composite: { key: "composite", label: "Combined rules", Icon: Layers },
  query: { key: "query", label: "Data source queries", Icon: Database },
};

/** Display order of groups when nothing is firing. */
export const RULE_SOURCE_ORDER: RuleSourceKey[] = [
  "service",
  "rum",
  "deploy",
  "logs",
  "traces",
  "k8s",
  "ci",
  "loadtest",
  "backup",
  "analytics",
  "composite",
  "query",
];

export function ruleSourceKey(rule: AlertRule | undefined): RuleSourceKey {
  const kind = rule?.condition?.query?.kind;
  switch (kind) {
    case "metric":
      return "service";
    case "logs":
    case "traces":
    case "rum":
    case "deploy":
    case "ci":
    case "loadtest":
    case "k8s":
    case "backup":
    case "analytics":
    case "composite":
      return kind;
    default:
      return "query";
  }
}

export function ruleSource(rule: AlertRule | undefined): RuleSource {
  return RULE_SOURCES[ruleSourceKey(rule)];
}

/** Names the page already has on hand, so a subject reads as a name, not an id. */
export interface SubjectLookups {
  services: Map<string, string>;
  apps: Map<string, string>;
}

/**
 * WHAT the rule watches, in a few words: a service, an application, a log
 * search, a pipeline. `null` when the rule covers everything of its kind.
 */
export function ruleSubject(rule: AlertRule | undefined, names: SubjectLookups): string | null {
  if (!rule) return null;
  const q = rule.condition?.query;
  const labels = rule.labels ?? {};
  const app = (id?: string) => (id ? names.apps.get(id) ?? labels.app ?? "one application" : null);
  switch (q?.kind) {
    case "metric":
      return names.services.get(q.serviceId) ?? labels.service ?? "a monitored service";
    case "logs": {
      const scope = [q.q, ...(q.filters ?? []).map((f) => `${f.field} ${f.op} ${f.value ?? ""}`.trim())]
        .filter(Boolean)
        .join(" · ");
      return scope ? `search: ${scope}` : "all logs";
    }
    case "traces":
      return [q.service, q.operation].filter(Boolean).join(" · ") || "all spans";
    case "rum":
      return [app(q.appId), q.env].filter(Boolean).join(" · ");
    case "deploy":
      return [app(q.appId) ?? "every application", q.environment].filter(Boolean).join(" · ");
    case "ci":
      return labels.job || labels.pipeline || app(labels.appId ?? undefined) || "every pipeline";
    case "loadtest":
      return labels.test || "every performance test";
    case "k8s":
      return [labels.cluster || (q.clusterId ? "one cluster" : "every cluster"), q.namespace]
        .filter(Boolean)
        .join(" · ");
    case "backup":
      return labels.node || labels.policy || "every backup policy";
    case "analytics":
      return labels.dataset || q.metric;
    case "composite":
      return `${q.ruleIds.length} rules`;
    default:
      return labels.service || labels.app || null;
  }
}
