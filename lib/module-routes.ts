// docs/TEAMS.md §6.5 — which backend MODULE a frontend route belongs to, so the
// sidebar, the app launcher and ⌘K can hide what /me/access says is `none`.
// Hiding is convenience only: the server refuses the module either way.
import type { ModuleKey } from "@/lib/api/endpoints/teams";

/** First path segment → module. A route not listed is core and always shown. */
const SEGMENT_MODULE: Record<string, ModuleKey> = {
  apps: "apps",
  ci: "apps",
  pipelines: "apps",
  deployments: "apps",
  rum: "apps",
  observe: "observe",
  logs: "observe",
  "logs-2": "observe",
  traces: "observe",
  events: "observe",
  alerts: "alerts",
  incidents: "support",
  remediation: "remediation",
  infrastructure: "fleet",
  cost: "fleet",
  kubernetes: "kubernetes",
  cloud: "cloud",
  topology: "cloud",
  cloudflare: "cloudflare",
  workflows: "workflows",
  "state-machines": "workflows",
  "data-sources": "data",
  sql: "data",
  elasticsearch: "data",
  mongo: "data",
  datasets: "data",
  integrations: "data",
  dashboards: "dashboards",
  visualize: "dashboards",
  api: "api",
  "api-catalog": "api",
  models: "models",
  assistant: "assistant",
  support: "support",
  pages: "pages",
  security: "security",
  performance: "testing",
};

export function moduleForPath(href: string): ModuleKey | null {
  const segment = href.split("?")[0]!.split("/").filter(Boolean)[0];
  return segment ? (SEGMENT_MODULE[segment] ?? null) : null;
}

/** The module's name as the UI says it (mirrors the backend catalogue). */
export const MODULE_NAMES: Record<ModuleKey, string> = {
  apps: "Applications",
  observe: "Observe",
  alerts: "Alerts",
  remediation: "Auto-Fix",
  fleet: "Fleet Agents",
  kubernetes: "Kubernetes",
  cloud: "Cloud",
  cloudflare: "Cloudflare",
  workflows: "Workflows",
  data: "Data",
  dashboards: "Dashboards",
  api: "API Builder",
  models: "Models",
  assistant: "Assistant",
  support: "Support",
  pages: "Pages",
  security: "Security testing",
  testing: "Load testing",
};
