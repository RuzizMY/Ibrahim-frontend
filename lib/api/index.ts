// Public API surface. Import the aggregate `api` for calls, or reach into
// specific modules for their types.
//
//   import { api } from "@/lib/api";
//   const page = await api.dataSources.list();
//
// Errors thrown are ApiError (see ./errors). SSE helpers live in ./realtime.

import { auth } from "./endpoints/auth";
import { workspaces } from "./endpoints/workspaces";
import { apiTokens } from "./endpoints/api-tokens";
import { secrets } from "./endpoints/secrets";
import { dataSources } from "./endpoints/data-sources";
import { query } from "./endpoints/query";
import { savedSearches } from "./endpoints/saved-searches";
import { sqlScripts } from "./endpoints/sql-scripts";
import { datasets } from "./endpoints/datasets";
import { analytics } from "./endpoints/analytics";
import { visualizations } from "./endpoints/visualizations";
import { dashboards, dashboardTemplates } from "./endpoints/dashboards";
import { observe } from "./endpoints/observe";
import { alerts } from "./endpoints/alerts";
import { calendar } from "./endpoints/calendar";
import { rum, rumTraffic } from "./endpoints/rum";
import { ci } from "./endpoints/ci";
import { workflows } from "./endpoints/workflows";
import { pipelines } from "./endpoints/pipelines";
import { deployments } from "./endpoints/deployments";
import { apiBuilder } from "./endpoints/api-builder";
import { apiCatalog } from "./endpoints/api-catalog";
import { models } from "./endpoints/models";
import { stateMachines } from "./endpoints/state-machines";
import { apps } from "./endpoints/apps";
import { applications } from "./endpoints/applications";
import { infra } from "./endpoints/infra";
import { managedDatabases } from "./endpoints/databases";
import { k8s } from "./endpoints/k8s";
import { pages } from "./endpoints/pages";
import { pageDatabases } from "./endpoints/page-databases";
import { pageTemplates } from "./endpoints/page-templates";
import { remediation } from "./endpoints/remediation";
import { shedding } from "./endpoints/shedding";
import { cloudAccounts } from "./endpoints/cloud-accounts";
import { cloudServers } from "./endpoints/cloud-servers";
import { backups } from "./endpoints/backups";
import { platform } from "./endpoints/platform";
import { cloud } from "./endpoints/cloud";
import { costIntelligence } from "./endpoints/cost-intelligence";
import { cloudflare } from "./endpoints/cloudflare";
import { health } from "./endpoints/health";
import { telemetry } from "./endpoints/telemetry";
import { assistant } from "./endpoints/assistant";
import { portal } from "./endpoints/portal";
import { support } from "./endpoints/support";
import { trackers } from "./endpoints/trackers";
import { loadTests } from "./endpoints/loadtests";
import { registry } from "./endpoints/registry";
import { security } from "./endpoints/security";
import { teams, owners, access } from "./endpoints/teams";

export const api = {
  auth,
  workspaces,
  apiTokens,
  secrets,
  dataSources,
  query,
  savedSearches,
  sqlScripts,
  datasets,
  analytics,
  visualizations,
  dashboards,
  // PLAN_12 D6 §24 — the template catalogue is code, not a workspace resource
  dashboardTemplates,
  observe,
  alerts,
  calendar,
  rum,
  // docs/ANALYTICS.md R5 — the Traffic tab, read from RUM
  rumTraffic,
  ci,
  workflows,
  pipelines,
  deployments,
  apiBuilder,
  apiCatalog,
  models,
  stateMachines,
  apps,
  applications,
  infra,
  // one-click databases across servers and clusters
  managedDatabases,
  k8s,
  remediation,
  shedding,
  cloudAccounts,
  cloudServers,
  backups,
  // docs/PLATFORM_SETTINGS.md — deployment-wide settings + build hosts
  platform,
  cloud,
  costIntelligence,
  cloudflare,
  pages,
  pageDatabases,
  pageTemplates,
  health,
  telemetry,
  assistant,
  support,
  portal,
  // TRACKER_SYNC.md — Jira (and later Notion, ClickUp) records linked from cases
  trackers,
  loadTests,
  // BURPSUITE Phase 3 — security targets, plans, passive runs and findings
  security,
  // KUBERNETES.md §28 CS4 — the workspace container registry
  registry,
  // docs/TEAMS.md — teams, ownership and module / object access
  teams,
  owners,
  access,
};

export { ApiError, apiErrorText, isApiError, validationIssues } from "./errors";
export { API_BASE, API_ORIGIN } from "./config";
export * from "./realtime";
export * from "./types";

// Re-export every domain module namespace-free for type imports.
export * from "./endpoints/auth";
export * from "./endpoints/workspaces";
export * from "./endpoints/api-tokens";
export * from "./endpoints/teams";
export * from "./endpoints/secrets";
export * from "./endpoints/data-sources";
export * from "./endpoints/query";
export * from "./endpoints/saved-searches";
export * from "./endpoints/datasets";
export * from "./endpoints/visualizations";
export * from "./endpoints/dashboards";
export * from "./endpoints/observe";
export * from "./endpoints/alerts";
export * from "./endpoints/workflows";
export * from "./endpoints/pipelines";
export * from "./endpoints/deployments";
export * from "./endpoints/telemetry";
export * from "./endpoints/api-builder";
export * from "./endpoints/api-catalog";
export * from "./endpoints/models";
export * from "./endpoints/state-machines";
export * from "./endpoints/apps";
export * from "./endpoints/applications";
export * from "./endpoints/infra";
export * from "./endpoints/databases";
export * from "./endpoints/backups";
export * from "./endpoints/platform";
export * from "./endpoints/k8s";
export * from "./endpoints/shedding";
export * from "./endpoints/pages";
export * from "./endpoints/page-databases";
export * from "./endpoints/page-templates";
export * from "./endpoints/cloud-accounts";
export * from "./endpoints/cloud";
export * from "./endpoints/cost-intelligence";
export * from "./endpoints/cloudflare";
export * from "./endpoints/health";
export * from "./endpoints/assistant";
export * from "./endpoints/support";
export * from "./endpoints/portal";
export * from "./endpoints/trackers";
export * from "./endpoints/loadtests";
export * from "./endpoints/registry";
export * from "./endpoints/security";
