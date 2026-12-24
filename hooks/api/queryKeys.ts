// Centralized query-key factory. Keys are scoped by the active workspace so that
// switching workspaces refetches automatically. `wsScoped()` reads the current
// workspace from the auth store; pass extra args to narrow a specific resource.

import { useAuthStore } from "@/lib/auth-store";

type KeyArgs = readonly (string | number | boolean | null | undefined | object)[];

function ws(): string | null {
  return useAuthStore.getState().activeWorkspaceId;
}

/** Build a workspace-scoped key: [domain, workspaceId, ...args]. */
export function wsKey(domain: string, ...args: KeyArgs) {
  return [domain, ws(), ...args] as const;
}

/** Build a global (non-workspace) key: [domain, ...args]. */
export function globalKey(domain: string, ...args: KeyArgs) {
  return [domain, ...args] as const;
}

export const queryKeys = {
  me: () => ["me"] as const,
  authProviders: () => ["auth", "providers"] as const,
  workspaces: () => ["workspaces"] as const,

  dataSources: (args?: object) => wsKey("data-sources", args),
  dataSource: (id: string) => wsKey("data-sources", id),

  savedSearches: (args?: object) => wsKey("saved-searches", args),
  telemetrySavedViews: (signal: string) => wsKey("telemetry-saved-views", { signal }),
  // K6_TESTING L0 — performance tests, runs and load generator hosts
  loadTests: (args?: object) => wsKey("load-tests", args),
  loadTest: (id: string) => wsKey("load-tests", id),
  loadTestRuns: (args?: object) => wsKey("load-test-runs", args),
  loadTestRun: (id: string) => wsKey("load-test-runs", id),
  loadTestRunners: () => wsKey("load-test-runners"),
  loadTestLimits: () => wsKey("load-test-limits"),
  loadTestTargets: () => wsKey("load-test-targets"),
  loadTestTargetCheck: (baseUrl: string) => wsKey("load-test-targets", "check", baseUrl),
  // BURPSUITE Phase 3 — security targets, plans, runs and findings
  securityChecks: () => wsKey("security-checks"),
  securitySettings: () => wsKey("security-settings"),
  securityProviders: () => wsKey("security-providers"),
  securityTargets: (args?: object) => wsKey("security-targets", args),
  securityTarget: (id: string) => wsKey("security-targets", id),
  securityPlan: (targetId: string, mode: string) => wsKey("security-plan", targetId, mode),
  securityRuns: (args?: object) => wsKey("security-runs", args),
  securityRun: (id: string) => wsKey("security-runs", id),
  securityFindings: (args?: object) => wsKey("security-findings", args),
  securityFinding: (id: string) => wsKey("security-findings", id),
  // BURPSUITE Phase 6 — captured traffic and the repeater
  securityExchanges: (args?: object) => wsKey("security-exchanges", args),
  securityExchange: (id: string) => wsKey("security-exchanges", id),
  securityExchangeHistory: (id: string) => wsKey("security-exchanges", "history", id),
  securityExchangeDiff: (id: string, against: string) => wsKey("security-exchanges", "diff", id, against),
  // BURPSUITE Phase 7 — spec diff, gates, schedules
  securitySpecDiff: (args: object) => wsKey("security-spec-diff", args),
  securityGates: (args?: object) => wsKey("security-gates", args),
  securityGate: (id: string) => wsKey("security-gates", id),
  securitySchedules: (args?: object) => wsKey("security-schedules", args),

  sqlScripts: (args?: object) => wsKey("sql-scripts", args),
  sqlScript: (id: string) => wsKey("sql-scripts", id),
  datasets: (args?: object) => wsKey("datasets", args),
  datasetRows: (id: string) => wsKey("dataset-rows", { id }),
  // PLAN_12 D0.3 — Google Drive listings, keyed by the connector they are read through
  driveFiles: (connectorId: string, search?: string) => wsKey("drive-files", { connectorId, search }),
  driveSheets: (connectorId: string, fileId: string) => wsKey("drive-sheets", { connectorId, fileId }),
  // PLAN_12 D0 — the semantic layer describes a dataset, so it is keyed under one
  semanticFields: (datasetId: string) => wsKey("semantic-fields", { datasetId }),
  datasetJoins: (datasetId: string) => wsKey("dataset-joins", { datasetId }),
  analyticsQuery: (args?: object) => wsKey("analytics-query", args),
  // PLAN_12 D5 — row/column policies are a property of the dataset they govern
  datasetPolicies: (datasetId: string) => wsKey("dataset-policies", { datasetId }),
  datasetPolicyEffect: (datasetId: string) => wsKey("dataset-policy-effect", { datasetId }),
  visualizations: (args?: object) => wsKey("visualizations", args),
  dashboards: (args?: object) => wsKey("dashboards", args),
  // PLAN_12 D3 — a filter's options come from the planner, not from a stored list
  dashboardFilterValues: (dashboardId: string, filterId: string) =>
    wsKey("dashboard-filter-values", { dashboardId, filterId }),
  // PLAN_12 D6 — history and the template catalogue
  dashboardVersions: (dashboardId: string) => wsKey("dashboard-versions", { dashboardId }),
  dashboardVersionDiff: (dashboardId: string, from: number, to: number | "current") =>
    wsKey("dashboard-version-diff", { dashboardId, from, to }),
  dashboardTemplates: () => wsKey("dashboard-templates"),

  services: (args?: object) => wsKey("services", args),
  overview: () => wsKey("overview"),
  topology: () => wsKey("topology"),
  observeTemplates: (args?: object) => wsKey("observe-templates", args),

  alertRules: (args?: object) => wsKey("alert-rules", args),
  alerts: (args?: object) => wsKey("alerts", args),
  calendar: (args: object) => wsKey("calendar", args),

  // docs/ANALYTICS.md — real-user monitoring per application
  rumWorkspaceApps: (args?: object) => wsKey("rum", "workspace-apps", args),
  rumSetup: (appId: string) => wsKey("rum", appId, "setup"),
  rumReads: (appId: string) => wsKey("rum", appId, "read"),
  rumRead: (appId: string, view: string, args?: object) => wsKey("rum", appId, "read", view, args),
  rumReplay: (appId: string, sessionId: string) => wsKey("rum", appId, "replay", sessionId),
  // docs/CI.md — CI health
  ci: (part: string, args?: object) => wsKey("ci", part, args),
  ciRunSummary: (runId: string) => wsKey("ci", "run-summary", runId),
  ciRunVerdict: (runId: string) => wsKey("ci", "run-verdict", runId),
  ciRunCost: (runId: string) => wsKey("ci", "run-cost", runId),
  ciSuggestions: (projectId: string) => wsKey("ci", "suggestions", projectId),

  workflows: (args?: object) => wsKey("workflows", args),
  workflow: (id: string) => wsKey("workflows", id),
  workflowRuns: (id: string, args?: object) => wsKey("workflows", id, "runs", args),
  // WORKFLOW_DAG W0/W1 — the run feed is workspace-wide (not per workflow), and a
  // run is addressed by its own id because the Runs tab links straight to it.
  workflowAllRuns: (args?: object) => wsKey("workflow-runs", args),
  workflowsMetrics: () => wsKey("workflows-metrics"),
  workflowRunStrips: (limit?: number) => wsKey("workflow-run-strips", limit),
  workflowRun: (runId: string) => wsKey("workflow-run", runId),
  workflowRunTasks: (id: string, runId: string) => wsKey("workflows", id, "runs", runId, "tasks"),
  // W2 — logs are keyed by (run, task) because the task slice is a different read,
  // and history is keyed by (workflow, task) because it spans runs.
  workflowRunLogs: (id: string, runId: string) => wsKey("workflow-run-logs", id, runId),
  workflowTaskLogs: (id: string, runId: string, taskId: string) =>
    wsKey("workflow-task-logs", id, runId, taskId),
  workflowTaskHistory: (id: string, taskId: string, limit?: number) =>
    wsKey("workflow-task-history", id, taskId, limit),
  // WORKFLOW_DAG W3 — a spilled output outlives its run, so datasets are keyed on
  // their own id, not under the run that happened to produce them.
  workflowDatasets: (args?: object) => wsKey("workflow-datasets", args),
  workflowDataset: (datasetId: string) => wsKey("workflow-dataset", datasetId),
  workflowDatasetPreview: (datasetId: string, offset: number, limit: number) =>
    wsKey("workflow-dataset", datasetId, "preview", offset, limit),
  // WORKFLOW_DAG W4/W5 — pools and executor capabilities are workspace-wide, not
  // per workflow; mapped instances belong to one (run, task).
  workflowPools: () => wsKey("workflow-pools"),
  workflowExecutors: () => wsKey("workflow-executors"),
  workflowTaskInstances: (id: string, runId: string, taskId: string) =>
    wsKey("workflow-task-instances", id, runId, taskId),
  // WORKFLOW_DAG W6 — a backfill and the interval grid are both addressed by the
  // WINDOW they cover, which is why neither hangs off the run-feed keys.
  workflowBackfills: (id: string) => wsKey("workflow-backfills", id),
  workflowBackfill: (id: string, backfillId: string) => wsKey("workflow-backfills", id, backfillId),
  workflowIntervals: (id: string, from: string, to: string) =>
    wsKey("workflow-intervals", id, from, to),
  // WORKFLOW_DAG W7 — the DSL and the version history are per workflow; templates
  // are a static catalog, so they carry no id at all.
  workflowSource: (id: string) => wsKey("workflow-source", id),
  workflowVersions: (id: string) => wsKey("workflow-versions", id),
  workflowVersion: (id: string, version: number, diffAgainst?: number) =>
    wsKey("workflow-versions", id, version, diffAgainst),
  workflowTemplates: () => wsKey("workflow-templates"),

  projects: (args?: object) => wsKey("projects", args),
  /** PLAN_11 R6 §30 — the asset bundles a project still serves */
  projectStaticAssets: (id: string) => wsKey("projects", id, "static-assets"),
  // PLAN_11 §17/§22 — a release outlives the run that made it, and test results
  // are read per run, so both get keys of their own rather than riding "projects"
  releases: (args?: object) => wsKey("releases", args),
  release: (id: string) => wsKey("releases", id),
  releaseArtifacts: (id: string) => wsKey("releases", id, "artifacts"),
  runTests: (runId: string) => wsKey("run-tests", runId),
  runRelease: (runId: string) => wsKey("run-release", runId),
  /** PLAN_11 R2 §12 */
  runScans: (runId: string) => wsKey("run-scans", runId),
  signingKey: () => wsKey("pipeline-signing-key"),
  // docs/CI_GAPS.md G8 — the workspace step library
  pipelineLibrary: () => wsKey("pipeline-library"),
  pipelineLibraryItem: (id: string) => wsKey("pipeline-library", id),
  // under the library prefix, so anything that invalidates the library refreshes `installed`
  pipelineLibraryStarters: () => wsKey("pipeline-library", "starters"),
  pipelineLibraryDuplicates: () => wsKey("pipeline-library", "duplicates"),
  pipelineLibraryUsage: (id: string) => wsKey("pipeline-library", id, "usage"),
  pipelineLibraryDiff: (id: string, from: number, to: number) => wsKey("pipeline-library", id, "diff", from, to),
  // docs/CI_GAPS.md G10 / G11
  projectPlacements: (projectId: string) => wsKey("projects", projectId, "placements"),
  pipelineOidc: () => wsKey("pipeline-oidc"),
  // docs/CI_GAPS.md G7
  debugSession: (id: string) => wsKey("debug-sessions", id),
  projectWebhook: (id: string) => wsKey("projects", id, "webhook"),
  gitConnections: (args?: object) => wsKey("git-connections", args),
  gitConnectionWebhooks: (id: string) => wsKey("git-connections", id, "webhooks"),
  githubApp: () => wsKey("github-app"),
  connectProviders: () => wsKey("connect-providers"),
  connectPick: (provider: string, pick: string) => wsKey("connect-pick", provider, pick),
  firewallRules: (args?: object) => wsKey("firewall-rules", args),

  deployTargets: (args?: object) => wsKey("deploy-targets", args),
  deployServices: (args?: object) => wsKey("services-deploy", args),
  deployments: (args?: object) => wsKey("deployments", args),
  secretGroups: (args?: object) => wsKey("secret-groups", args),

  apiCollections: (args?: object) => wsKey("api-collections", args),
  apiEnvironments: (args?: object) => wsKey("api-environments", args),
  mockServers: (args?: object) => wsKey("mock-servers", args),
  endpoints: (args?: object) => wsKey("endpoints", args),
  egressAllowlist: () => wsKey("egress-allowlist"),
  containerRegistry: () => wsKey("container-registry"),

  // PLAN_4 — API catalog. Child lists are keyed by (api, version) because a
  // revision owns its endpoints/schemas outright: switching versions must
  // refetch rather than reuse another revision's rows.
  catalogApis: (args?: object) => wsKey("catalog-apis", args),
  catalogApi: (ref: string) => wsKey("catalog-api", ref),
  catalogVersions: (ref: string) => wsKey("catalog-versions", ref),
  catalogVersion: (id: string) => wsKey("catalog-version", id),
  catalogVersionRaw: (id: string) => wsKey("catalog-version-raw", id),
  catalogEndpoints: (ref: string, args?: object) => wsKey("catalog-endpoints", ref, args),
  catalogEndpoint: (id: string) => wsKey("catalog-endpoint", id),
  catalogSchemas: (ref: string, args?: object) => wsKey("catalog-schemas", ref, args),
  catalogSchema: (id: string) => wsKey("catalog-schema", id),
  catalogEvents: (ref: string, args?: object) => wsKey("catalog-events", ref, args),
  catalogApiMetrics: (ref: string, args?: object) => wsKey("catalog-api-metrics", ref, args),
  catalogEndpointMetrics: (id: string, args?: object) => wsKey("catalog-endpoint-metrics", id, args),

  models: (args?: object) => wsKey("models", args),
  modelProviders: () => wsKey("model-providers"),
  stateMachines: (args?: object) => wsKey("state-machines", args),

  apps: () => wsKey("apps"),
  appInstalls: (args?: object) => wsKey("app-installs", args),

  // PLAN_6 A0 — the Application entity. Distinct from `apps` above, which is the
  // installable-app catalog: same word, different product surface.
  applications: (args?: object) => wsKey("applications", args),
  application: (id: string) => wsKey("applications", id),
  applicationEnvironments: (id: string) => wsKey("applications", id, "environments"),
  applicationEnvSetupPreview: (id: string, fromEnvId?: string, name?: string) =>
    wsKey("applications", id, "environments", "setup-preview", fromEnvId, name),
  applicationDeployments: (id: string, limit?: number) => wsKey("applications", id, "deployments", limit),
  applicationAttempt: (id: string, ref: string) => wsKey("applications", id, "attempt", ref),
  applicationTimeline: (id: string, args?: object) => wsKey("applications", id, "timeline", args),
  // docs/APPS.md — overview, unified story, identity contract
  applicationOverview: (id: string, args?: object) => wsKey("applications", id, "overview", args),
  applicationStory: (id: string, args?: object) => wsKey("applications", id, "story", args),
  applicationRelations: (id: string, envId?: string) => wsKey("applications", id, "relations", envId),
  // PLAN_6 A3 — failure explanations and the two-mode log view
  applicationFailures: (id: string, limit?: number) => wsKey("applications", id, "failures", limit),
  applicationFailure: (id: string, ref: string) => wsKey("applications", id, "failure", ref),
  applicationLogs: (id: string, args?: object) => wsKey("applications", id, "logs", args),
  applicationInstanceLogs: (id: string, args?: object) => wsKey("applications", id, "instance-logs", args),
  // PLAN_6 A4 — variables, secrets and the promotion diff, per environment
  applicationVars: (id: string, envId: string) => wsKey("applications", id, "vars", envId),
  applicationVarsDiff: (id: string, envId: string, fromEnvId: string) =>
    wsKey("applications", id, "vars", envId, "diff", fromEnvId),
  // PLAN_6 A5 — domains and scaling
  applicationDomains: (id: string) => wsKey("applications", id, "domains"),
  applicationDomainDetect: (id: string, domain: string) => wsKey("applications", id, "domains", "detect", domain),
  applicationScaling: (id: string, envId?: string) => wsKey("applications", id, "scaling", envId),
  applicationResilience: (id: string, envId?: string) => wsKey("applications", id, "resilience", envId),
  applicationPower: (id: string, envId?: string) => wsKey("applications", id, "power", envId),
  applicationStorage: (id: string, envId?: string) => wsKey("applications", id, "storage", envId),
  applicationPreviews: (id: string) => wsKey("applications", id, "previews"),
  // PLAN_6 A6 — app metrics and the workspace infrastructure rollup
  applicationMetrics: (id: string, args?: object) => wsKey("applications", id, "metrics", args),
  applicationsSummary: () => wsKey("applications-summary"),
  // PLAN_6 A7 — pipeline builder, template switch preview, changes, approvals
  applicationPipeline: (id: string, envId?: string) => wsKey("applications", id, "pipeline", envId),
  applicationLoadTestSetup: (id: string) => wsKey("applications", id, "load-test-setup"),
  applicationSafetySetup: (id: string, check: string, level?: string) => wsKey("applications", id, "safety-setup", check, level),
  applicationPipelineSource: (id: string) => wsKey("applications", id, "pipeline-source"),
  applicationChanges: (id: string, args?: object) => wsKey("applications", id, "changes", args),
  applicationCommitDiff: (id: string, sha: string, base?: string | null) =>
    wsKey("applications", id, "commit-diff", sha, base ?? null),
  applicationApprovals: (id: string, limit?: number) => wsKey("applications", id, "approvals", limit),
  adoptable: () => wsKey("applications-adoptable"),
  /** PLAN_13 S0 — the runtime catalog; a property of the drivers, so it is served */
  appRuntimes: () => wsKey("applications-runtimes"),

  infraNodes: (args?: object) => wsKey("infra-nodes", args),
  fleetTokens: () => wsKey("infra-fleet-tokens"),
  /** the public installer status — same answer for every workspace */
  agentInstaller: () => ["agent-installer"] as const,
  // DATADOG_IMPLT_2 O5 — releases + fleet eligibility, and staged rollouts (list prefixes detail)
  agentReleases: () => wsKey("agent-releases"),
  agentRollouts: () => wsKey("agent-rollouts"),
  agentRollout: (id: string) => wsKey("agent-rollouts", id),
  nodeCommands: (nodeId: string, args?: object) => wsKey("node-commands", { nodeId, ...args }),
  nodeCommand: (commandId: string) => wsKey("node-command", commandId),
  nodeContainers: (nodeId: string) => wsKey("node-containers", nodeId),
  nodePolicy: (nodeId: string) => wsKey("node-policy", nodeId),
  hostSupport: (nodeId: string) => wsKey("host-support", nodeId),
  hostInspect: (nodeId: string) => wsKey("host-inspect", nodeId),
  hardenRun: (nodeId: string, commandId: string) => wsKey("harden-run", nodeId, commandId),
  hostWeb: (nodeId: string) => wsKey("host-web", nodeId),
  webStatus: (nodeId: string) => wsKey("web-status", nodeId),
  packageRun: (nodeId: string, commandId: string) => wsKey("package-run", nodeId, commandId),
  hostProcesses: (nodeId: string) => wsKey("host-processes", nodeId),
  managedDatabases: () => wsKey("managed-databases"),
  managedDatabaseLogs: (dbId: string) => wsKey("managed-database-logs", dbId),
  clusterDatabaseOptions: (clusterId: string) => wsKey("cluster-database-options", clusterId),
  hostDatabases: (nodeId: string) => wsKey("host-databases", nodeId),
  hostDatabaseLogs: (nodeId: string, dbId: string) => wsKey("host-database-logs", nodeId, dbId),
  nodeCredential: (nodeId: string) => wsKey("node-credential", nodeId),

  // PLAN_2 P5 — shedding. Keyed per node: the graph, the plan, and the controller
  // state are all node-scoped, and a fleet-wide key would refetch the wrong things.
  servicePriorities: (nodeId: string) => wsKey("service-priorities", nodeId),
  sheddingSettings: (nodeId: string) => wsKey("shedding-settings", nodeId),
  sheddingState: (nodeId: string) => wsKey("shedding-state", nodeId),
  sheddingPlan: (nodeId: string) => wsKey("shedding-plan", nodeId),
  sheddingEvents: (nodeId: string, args?: object) => wsKey("shedding-events", nodeId, args),

  // PLAN_2 P6 — file browser + transfers
  nodeFiles: (nodeId: string, path: string) => wsKey("node-files", nodeId, path),
  nodeFileContent: (nodeId: string, path: string) => wsKey("node-file-content", nodeId, path),
  nodeTransfers: (nodeId: string, args?: object) => wsKey("node-transfers", nodeId, args),

  // PLAN_5 K0/K1 — Kubernetes. Live reads are keyed by (cluster, kind, query)
  // because a kind list is a live API-server call: two namespaces are two
  // different reads, not one cached list filtered client-side.
  k8sMeta: () => globalKey("k8s-meta"),
  k8sClusters: (args?: object) => wsKey("k8s-clusters", args),
  k8sCluster: (id: string) => wsKey("k8s-clusters", id),
  k8sClusterHealth: (id: string, limit?: number) => wsKey("k8s-cluster-health", id, limit),
  k8sAdoptable: (args?: object) => wsKey("k8s-adoptable", args),
  k8sOverview: (id: string) => wsKey("k8s-overview", id),
  k8sResources: (id: string, kind: string, args?: object) => wsKey("k8s-resources", id, kind, args),
  k8sResource: (id: string, kind: string, namespace: string, name: string) =>
    wsKey("k8s-resource", id, kind, namespace, name),
  k8sOwners: (id: string, kind: string, namespace: string, name: string) =>
    wsKey("k8s-owners", id, kind, namespace, name),
  k8sEvents: (id: string, args?: object) => wsKey("k8s-events", id, args),
  k8sLogs: (id: string, args?: object) => wsKey("k8s-logs", id, args),
  k8sNodeMetrics: (id: string) => wsKey("k8s-node-metrics", id),
  k8sPodMetrics: (id: string, namespace?: string) => wsKey("k8s-pod-metrics", id, namespace),

  // K2 — operations log and role bindings
  k8sOperations: (args?: object) => wsKey("k8s-operations", args),
  k8sRollout: (id: string, args?: object) => wsKey("k8s-rollout", id, args),
  k8sEditable: (id: string, kind: string, namespace: string, name: string) =>
    wsKey("k8s-editable", id, kind, namespace, name),
  k8sBindings: (args?: object) => wsKey("k8s-bindings", args),

  // K3 — fleet views. All three read the backend's cached health + resource
  // tables, so they are cheap to poll and stay useful while clusters are down.
  k8sSetup: (id: string) => wsKey("k8s-setup", id),
  k8sTraffic: (id: string, namespace?: string) => wsKey("k8s-traffic", id, namespace),
  k8sWorkloadInsights: (id: string, namespace?: string) => wsKey("k8s-workload-insights", id, namespace),
  k8sCost: (id: string) => wsKey("k8s-cost", id),
  k8sCostRate: (id: string) => wsKey("k8s-cost-rate", id),
  k8sForecast: (id: string, days?: number) => wsKey("k8s-forecast", id, days),
  k8sOwnerRules: (args?: object) => wsKey("k8s-owner-rules", args),
  k8sTrafficTimeline: (id: string, args?: object) => wsKey("k8s-traffic-timeline", id, args),
  k8sHelmRepos: () => wsKey("k8s-helm-repos"),
  k8sHelmCharts: (repoId: string, q?: string) => wsKey("k8s-helm-charts", repoId, q),
  k8sHelmChart: (repoId: string, chart: string, version?: string) => wsKey("k8s-helm-chart", repoId, chart, version),
  k8sHelmReleases: (id: string, namespace?: string) => wsKey("k8s-helm-releases", id, namespace),
  k8sHelmRelease: (id: string, namespace: string, name: string, revision?: number) =>
    wsKey("k8s-helm-release", id, namespace, name, revision),
  // §11 — catalog (static) and blueprints; status and baseline are live cluster reads
  k8sNodePools: (id: string) => wsKey("k8s-node-pools", id),
  k8sAddons: () => wsKey("k8s-addons"),
  k8sBlueprints: () => wsKey("k8s-blueprints"),
  k8sBlueprint: (id: string) => wsKey("k8s-blueprint", id),
  k8sBlueprintStatus: (id: string) => wsKey("k8s-blueprint-status", id),
  k8sBaseline: (clusterId: string) => wsKey("k8s-baseline", clusterId),
  k8sFleet: () => wsKey("k8s-fleet"),
  k8sSearch: (args?: object) => wsKey("k8s-search", args),
  k8sCompare: (ids: string[]) => wsKey("k8s-compare", ids.join(",")),

  remediationPolicies: (args?: object) => wsKey("remediation-policies", args),
  remediationPolicy: (id: string) => wsKey("remediation-policies", id),
  remediationExecutions: (args?: object) => wsKey("remediation-executions", args),
  remediationExecution: (id: string) => wsKey("remediation-executions", id),
  remediationSettings: () => wsKey("remediation-settings"),
  remediationActions: () => wsKey("remediation-actions"),
  maintenanceWindows: () => wsKey("maintenance-windows"),
  remediationTargetPreview: (target: object) => wsKey("remediation-target-preview", target),

  cloudAccounts: (args?: object) => wsKey("cloud-accounts", args),
  cloudAccount: (id: string) => wsKey("cloud-accounts", id),
  // docs/BARE_HOST.md BK — backups to the workspace's own storage
  backupDestinations: () => wsKey("backup-destinations"),
  // docs/PLATFORM_SETTINGS.md — admin-ness depends on the workspace (owner), so keyed by it
  platformAccess: () => wsKey("platform-access"),
  platformSettings: () => wsKey("platform-settings"),
  platformSettingHistory: (key: string) => wsKey("platform-setting-history", key),
  buildHosts: () => wsKey("build-hosts"),
  nodeBackups: (nodeId: string) => wsKey("node-backups", nodeId),
  // docs/BARE_HOST.md B0 — servers Ibrahim creates in a customer's cloud account
  provisioningAccounts: () => wsKey("cloud-servers", "accounts"),
  serverAccounts: () => wsKey("cloud-servers", "accounts", "all"),
  doScopes: () => wsKey("cloud-servers", "do-scopes"),
  tokenClouds: () => wsKey("cloud-servers", "token-clouds"),
  keyClouds: () => wsKey("cloud-servers", "key-clouds"),
  cloudServers: (applicationId?: string) => wsKey("cloud-servers", "list", applicationId ?? null),
  cloudServerPreflight: (accountId: string, instanceType: string) => wsKey("cloud-servers", "preflight", accountId, instanceType),
  cloudServerOrphans: (accountId: string) => wsKey("cloud-servers", "orphans", accountId),
  // docs/CLOUD.md — cross-account overview + the reference instance catalogue
  cloudOverview: (args?: object) => wsKey("cloud-overview", args),
  cloudViews: () => wsKey("cloud-views"),
  cloudCatalog: (args?: object) => wsKey("cloud-catalog", args),
  costIntelligenceStatus: () => wsKey("cost-intelligence", "status"),
  costIntelligenceRegions: () => wsKey("cost-intelligence", "regions"),

  // Cloudflare (CLOUDFLARE.md C0). Keyed under the cloud account id so every
  // zone read for one account invalidates together after a write.
  cloudflareAccounts: () => wsKey("cloudflare"),
  cloudflareCaps: (accountId: string, args?: object) => wsKey("cloudflare", accountId, "caps", args),
  cloudflareZones: (accountId: string, args?: object) => wsKey("cloudflare", accountId, "zones", args),
  cloudflareZone: (accountId: string, zoneId: string, part?: string, args?: object) =>
    wsKey("cloudflare", accountId, "zones", zoneId, part, args),
  /** C3 Workers analytics is account-wide — a Worker can serve several zones or none */
  cloudflareWorkers: (accountId: string, args?: object) =>
    wsKey("cloudflare", accountId, "workers", args),

  pages: (args?: object) => wsKey("pages", args),
  pageTree: (args?: object) => wsKey("pages", "tree", args),
  page: (id: string) => wsKey("pages", id),
  pageBlocks: (id: string) => wsKey("pages", id, "blocks"),
  pageVersions: (id: string, args?: object) => wsKey("pages", id, "versions", args),
  pageVersion: (id: string, versionId: string) => wsKey("pages", id, "versions", versionId),
  pageAttachments: (id: string, args?: object) => wsKey("pages", id, "attachments", args),
  pagePresence: (id: string) => wsKey("pages", id, "presence"),
  pageSearch: (q: string, args?: object) => wsKey("pages", "search", q, args),
  // NOTION_STYLE M1/M3 — the template gallery (built-ins + workspace templates)
  pageTemplates: (args?: object) => wsKey("page-templates", args),
  pageTemplate: (id: string, version?: number) => wsKey("page-templates", id, version ?? "latest"),
  pageTemplateVersions: (id: string) => wsKey("page-templates", id, "versions"),

  // Page databases (NOTION_STYLE M3). Everything for one database hangs off
  // pageDatabase(id), so a single prefix invalidation covers schema, rows and
  // row details.
  pageDatabaseLookup: (pageId: string) => wsKey("page-databases", "lookup", pageId),
  pageDatabase: (id: string) => wsKey("page-databases", id),
  pageDatabaseQuery: (id: string, args?: object) => wsKey("page-databases", id, "query", args),
  pageDatabaseRow: (id: string, rowId: string) => wsKey("page-databases", id, "rows", rowId),
  pageDatabaseAutomations: (id: string) => wsKey("page-databases", id, "automations"),

  apiTokens: () => wsKey("api-tokens"),

  // Elasticsearch index administration — keyed by (source, index) because an
  // index pattern and a concrete index are different reads of the same cluster.
  esIndexSettings: (sourceId: string, index: string) => wsKey("es-index-settings", sourceId, index),
  esIndexMeta: (sourceId: string, index: string) => wsKey("es-index-meta", sourceId, index),
  esIlmPolicies: (sourceId: string) => wsKey("es-ilm-policies", sourceId),
  esDataStreamRetention: (sourceId: string, name: string) =>
    wsKey("es-data-stream-retention", sourceId, name),

  // PLAN_7 T1 — telemetry collector desired state + reported health, per node
  telemetryCollectors: () => wsKey("telemetry-collectors"),
  telemetryCollector: (nodeId: string) => wsKey("telemetry-collectors", nodeId),
  telemetryRendered: (nodeId: string) => wsKey("telemetry-collectors", nodeId, "rendered"),

  // PLAN_7 T2/T3 — the platform's own log and trace store
  telemetryLogFields: () => wsKey("telemetry-log-fields"),
  telemetryLogFacets: (args?: object) => wsKey("telemetry-log-facets", args),
  telemetryLogSearch: (args?: object) => wsKey("telemetry-log-search", args),
  telemetryLogHistogram: (args?: object) => wsKey("telemetry-log-histogram", args),
  telemetryTraces: (args?: object) => wsKey("telemetry-traces", args),
  telemetryTrace: (traceId: string) => wsKey("telemetry-traces", traceId),
  telemetryTraceLogs: (traceId: string, spanId?: string) =>
    wsKey("telemetry-traces", traceId, "logs", spanId ?? "all"),
  telemetryTraceOps: (service?: string) => wsKey("telemetry-trace-ops", service ?? "all"),
  telemetryServiceEdges: (args?: object) => wsKey("telemetry-service-edges", args),

  // PLAN_7 T4 — services discovered from the telemetry they emit
  telemetryDetectedServices: (args?: object) => wsKey("telemetry-detected-services", args),

  // PLAN_7 T6 — "has anything arrived yet?" behind the onboarding wizard
  telemetryArrival: (args?: object) => wsKey("telemetry-arrival", args),
  // DATADOG_IMPLT_2 O7 — events for one resource (chart markers)
  telemetryEvents: (args?: object) => wsKey("telemetry-events", args),
  telemetryIngestInfo: () => wsKey("telemetry-ingest-info"),
  // DATADOG_IMPLT_2 O2 — usage against limits, metric cardinality, label drop rules
  telemetryUsage: (days: number) => wsKey("telemetry-usage", days),
  telemetryCardinality: () => wsKey("telemetry-cardinality"),
  telemetryDropLabels: () => wsKey("telemetry-drop-labels"),
  // DATADOG_IMPLT_2 O3 — retention per signal and direct-OTLP sampling
  telemetryRetention: () => wsKey("telemetry-retention"),
  telemetryStore: () => wsKey("telemetry-store"),
  telemetrySampling: () => wsKey("telemetry-sampling"),

  // PLAN_9 N1 — assistant conversations and the workspace's model choice
  assistantSettings: () => wsKey("assistant-settings"),
  assistantTools: (scope?: string) => wsKey("assistant-tools", scope),
  assistantSessions: () => wsKey("assistant-sessions"),
  assistantSession: (id: string) => wsKey("assistant-sessions", id),
  assistantMessages: (sessionId: string) => wsKey("assistant-sessions", sessionId, "messages"),

  // PLAN_9 N7 — scoped sessions. Nested under "assistant-sessions" on purpose: the
  // invalidation every turn already fires covers a drawer's list as well as the page's.
  assistantScopes: () => wsKey("assistant-scopes"),
  assistantScopedSessions: (args?: object) => wsKey("assistant-sessions", "scoped", args),

  // PLAN_9 N6 — changes the assistant proposed, and their decisions
  assistantActionRequests: (args?: object) => wsKey("assistant-action-requests", args),

  // PLAN_9 N5 — assistant health, aggregated out of the event store
  assistantStats: (range?: string) => wsKey("assistant-stats", range),

  // PLAN_9 N4 — the documentation index behind retrieval
  assistantContextStatus: () => wsKey("assistant-context-status"),
  assistantContextSources: () => wsKey("assistant-context-sources"),
  assistantContextDocuments: (args?: object) => wsKey("assistant-context-documents", args),
  assistantSkills: (args?: object) => wsKey("assistant-skills", args),

  // PLAN_10 Phase 1 — support operations domain
  supportOverview: () => wsKey("support-overview"),
  supportCustomers: (args?: object) => wsKey("support-customers", args),
  supportCustomer: (id: string) => wsKey("support-customers", id),
  supportCases: (args?: object) => wsKey("support-cases", args),
  supportCase: (id: string) => wsKey("support-cases", id),
  supportCaseMessages: (id: string) => wsKey("support-cases", id, "messages"),
  supportCaseTimeline: (id: string) => wsKey("support-cases", id, "timeline"),
  supportCaseTasks: (id: string) => wsKey("support-cases", id, "tasks"),
  supportCaseLinks: (id: string) => wsKey("support-cases", id, "links"),
  supportSlaPolicies: () => wsKey("support-sla-policies"),
  supportCaseEvidence: (id: string) => wsKey("support-cases", id, "evidence"),
  // PLAN_10 Phase 3 — channel adapters
  supportChannels: () => wsKey("support-channels"),
  supportWidgets: () => wsKey("support-widgets"),
  supportCaseConversations: (id: string) => wsKey("support-cases", id, "conversations"),
  // PLAN_10 Phase 5 — workflow automation on a case
  supportCaseWorkflowRuns: (id: string) => wsKey("support-cases", id, "workflow-runs"),
  // PLAN_10 Phase 6 — observability + deployment correlation
  supportCaseCorrelations: (id: string) => wsKey("support-cases", id, "correlations"),
  supportCaseTechnicalLinks: (id: string) => wsKey("support-cases", id, "technical-links"),
  supportCaseTechnicalTimeline: (id: string) => wsKey("support-cases", id, "technical-timeline"),
  // docs/CI_GAPS.md B3 — the build behind the deployment
  supportCaseWhatShipped: (id: string) => wsKey("support-cases", id, "what-shipped"),
  // PLAN_10 Phase 8 — workspace support policy + spilled evidence payloads
  supportSettings: () => wsKey("support-settings"),
  supportEvidencePayload: (evidenceId: string) => wsKey("support-evidence", evidenceId, "payload"),
  // PLAN_10 Phase 7 — customer portal
  supportPortalSettings: () => wsKey("support-portal-settings"),
  supportPortalCases: () => wsKey("support-portal-cases"),
  // TRACKER_SYNC.md — tracker connectors, discovery, and a case's linked records
  trackerConnectors: () => wsKey("tracker-connectors"),
  trackerTargets: (connectorId: string, q?: string) => wsKey("tracker-targets", connectorId, q ?? ""),
  trackerDescribe: (connectorId: string, partial: object) => wsKey("tracker-describe", connectorId, partial),
  trackerSearch: (connectorId: string, q: string, advanced: boolean) => wsKey("tracker-search", connectorId, q, advanced),
  supportCasePostmortem: (id: string) => wsKey("support-cases", id, "postmortem"),
  supportCasePostmortemPreview: (id: string, connectorId: string) => wsKey("support-cases", id, "postmortem-preview", connectorId),
  trackerSync: (connectorId: string) => wsKey("tracker-sync", connectorId),
  supportCaseTrackers: (id: string) => wsKey("support-cases", id, "trackers"),
  // docs/TEAMS.md — teams, ownership and access
  teams: () => wsKey("teams"),
  team: (id: string) => wsKey("teams", id),
  teamTokens: (id: string) => wsKey("teams", id, "tokens"),
  teamOncall: (id: string) => wsKey("teams", id, "oncall"),
  oncallNow: () => wsKey("oncall-now"),
  owners: (args?: object) => wsKey("owners", args),
  myAccess: () => wsKey("my-access"),
  moduleAccess: () => wsKey("module-access"),
  accessSimulate: (userId: string) => wsKey("access-simulate", userId),
  objectAccess: (type: string, id: string) => wsKey("object-access", type, id),
};
