// BURPSUITE Phase 3 — security testing: approved targets, plans, runs, findings.
//
// A target says what may be tested and within which scope; a plan is what a run
// WOULD check; a run records what it did; a finding is what it concluded. Only
// passive runs execute today — they read the API catalog and send nothing.
import { get, post, patch, put, del } from "../client";
import type { ListQuery, Page } from "../types";

export type SecuritySourceKind = "manual" | "catalog_api" | "catalog_spec_version" | "application_environment";
export type SecurityEnvironment = "development" | "staging" | "production" | "custom";
export type SecurityApprovalStatus = "draft" | "approved" | "archived";
export type SecurityRunMode = "passive" | "safe_active" | "agentic";
export type SecurityRunStatus = "queued" | "planning" | "awaiting_approval" | "running" | "completed" | "failed" | "cancelled";
export type SecuritySeverity = "info" | "low" | "medium" | "high" | "critical";
export type SecurityConfidence = "low" | "medium" | "high";
export type SecurityFindingStatus = "open" | "accepted" | "false_positive" | "fixed" | "risk_accepted";
export type SecurityMethod = "GET" | "HEAD" | "OPTIONS" | "POST" | "PUT" | "PATCH" | "DELETE";
export type SecurityCheckCategory =
  | "missing_auth_declaration"
  | "risky_unauthenticated_endpoint"
  | "idor_candidate"
  | "input_validation"
  | "sensitive_data_exposure"
  | "deprecated_endpoint"
  | "unsafe_method"
  | "security_headers"
  | "cors"
  | "error_disclosure"
  | "method_exposure"
  | "auth_enforcement"
  | "cookie_flags"
  | "exposed_files";
export type SecurityAuthKind = "none" | "bearer" | "basic" | "api_key_header" | "api_key_query";

export interface SecurityScope {
  allowedMethods: SecurityMethod[];
  /** empty = every path that is not blocked */
  allowedPaths: string[];
  blockedPaths: string[];
}

/** The credential itself never comes back — `hasSecret` is all the API says about one. */
export interface SecurityAuthProfile {
  kind: SecurityAuthKind;
  name?: string;
  username?: string;
  hasSecret: boolean;
}

export interface SecurityRateLimits {
  requestsPerSecond: number;
  concurrency: number;
}

export interface SecurityTarget {
  id: string;
  name: string;
  description: string;
  sourceKind: SecuritySourceKind;
  sourceRef: string | null;
  baseUrl: string;
  environment: SecurityEnvironment;
  approvalStatus: SecurityApprovalStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  scope: SecurityScope;
  authProfile: SecurityAuthProfile;
  rateLimits: SecurityRateLimits;
  tags: string[];
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** How one executed check ended. `not_supported` = planned, but no run executes it yet. */
export type SecurityResultOutcome = "finding" | "pass" | "inconclusive" | "skipped" | "error" | "not_supported";

export interface SecurityRunSummary {
  checks: number;
  findingsCreated: number;
  findingsUpdated: number;
  bySeverity: Record<SecuritySeverity, number>;
  /** active runs only */
  requestsSent?: number;
  outcomes?: Record<SecurityResultOutcome, number>;
  /** why an active run ended before its plan did */
  stoppedEarly?: string;
}

/** What one check of an active run came to. */
export interface SecurityCheckResult {
  checkId: string;
  category: SecurityCheckCategory;
  method: string | null;
  path: string | null;
  outcome: SecurityResultOutcome;
  detail: string;
  requests: number;
  status?: number;
  durationMs?: number;
}

export interface SecuritySettings {
  /** may a run send requests to a production target at all — admin-set */
  allowProductionActive: boolean;
  limits: {
    maxConcurrentRuns: number;
    maxRequestsPerRun: number;
    maxAuthProbes: number;
    requestTimeoutMs: number;
    /** captured and replayed exchanges kept per target; the oldest go first */
    maxExchangesPerTarget?: number;
    executableCategories: SecurityCheckCategory[];
    methods: string[];
    /** Phase 7: every check an active run can execute */
    scanners?: SecurityScanner[];
  };
}

export interface SecurityRunBrief {
  id: string;
  targetId: string;
  targetName: string;
  mode: SecurityRunMode;
  status: SecurityRunStatus;
  trigger: string;
  summary: SecurityRunSummary | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface SecurityTargetListItem extends SecurityTarget {
  lastRun: SecurityRunBrief | null;
  openFindings: number;
}

export interface SecurityPlanCheck {
  /** stable across plans for the same (category, method, path) */
  id: string;
  title: string;
  category: SecurityCheckCategory;
  severity: SecuritySeverity;
  confidence: SecurityConfidence;
  method: string | null;
  path: string | null;
  endpointRef: string | null;
  owasp: string;
  safetyLevel: "passive" | "safe_active";
  requiresActive: boolean;
  /** can a run execute it today — false for active checks that are still plan-only */
  runnable: boolean;
  preconditions: string[];
  explanation: string;
  expectedEvidence: string;
  remediation: string;
  evidence: Record<string, unknown>;
}

export interface SecurityRiskSummary {
  total: number;
  passive: number;
  active: number;
  bySeverity: Record<SecuritySeverity, number>;
  byCategory: Partial<Record<SecurityCheckCategory, number>>;
  endpointsConsidered: number;
  endpointsOutOfScope: number;
}

export interface SecurityPlan {
  checks: SecurityPlanCheck[];
  riskSummary: SecurityRiskSummary;
  /** true when the plan holds a check that sends requests */
  requiresApproval: boolean;
  source: { apiId: string; specVersionId: string; version: string } | null;
}

export interface SecurityPlanPreview extends SecurityPlan {
  target: SecurityTarget;
}

export interface SecurityRun extends SecurityRunBrief {
  plan: SecurityPlan | null;
  /** per-check outcomes of an active run; empty for a passive one */
  results: SecurityCheckResult[];
  targetSnapshot: SecurityTarget;
  /** what started it, when not a person */
  context?: { findingId?: string; gateId?: string; scheduleId?: string };
}

export interface SecurityGuidance {
  label: string;
  owasp: { id: string; name: string; url: string };
  impact: string;
  summary: string;
  steps: string[];
  verify: string;
  references: Array<{ title: string; url: string }>;
}

export interface SecurityCheckInfo extends SecurityGuidance {
  category: SecurityCheckCategory;
  requiresActive: boolean;
  safetyLevel: "passive" | "safe_active";
}

/** Stamped on everything a model wrote, so it is never mistaken for a fact of the finding. */
export interface SecurityAiStamp {
  modelName: string;
  generatedAt: string;
  generatedBy: string | null;
}

export interface SecurityAiExplanation extends SecurityAiStamp {
  summary: string;
  whyItMatters: string;
  likelyCause: string;
  howToVerify: string;
  falsePositiveSignals: string[];
}

export interface SecurityAiRemediation extends SecurityAiStamp {
  summary: string;
  steps: string[];
  code: { language: string; snippet: string } | null;
  regressionTest: string | null;
  effort: "low" | "medium" | "high";
  stack: string | null;
}

/** Where the AI analyst placed a finding in the queue. An order to read in — not a severity. */
export interface SecurityAiPriority extends SecurityAiStamp {
  rank: number;
  of: number;
  reason: string;
}

/** AI commentary on a finding. Analysis only: nothing in it changes severity, status or scope. */
export interface SecurityFindingAi {
  explanation?: SecurityAiExplanation;
  remediation?: SecurityAiRemediation;
  priority?: SecurityAiPriority;
}

/** Findings that are probably one mistake made on several endpoints. */
export interface SecurityFindingCluster {
  key: string;
  targetId: string;
  category: SecurityCheckCategory;
  label: string;
  severity: SecuritySeverity;
  count: number;
  findingIds: string[];
  endpoints: string[];
  /** set only when a model was asked to name the cause */
  ai?: { title: string; rootCause: string; fix: string };
}

export interface SecurityClusters {
  clusters: SecurityFindingCluster[];
  findings: number;
  clustered: number;
  modelName: string | null;
  /** why the clusters carry no AI names, when they were asked for */
  aiError: string | null;
}

export interface SecurityPlanAnalysis {
  overview: string;
  priorities: Array<{ checkId: string; rank: number; reason: string }>;
  focus: string[];
  modelName: string;
  generatedAt: string;
  considered: number;
}

/** A finding as a list row carries it. */
export interface SecurityFindingBrief {
  id: string;
  targetId: string;
  /** null for a finding a person filed from a captured request */
  runId: string | null;
  title: string;
  category: SecurityCheckCategory;
  severity: SecuritySeverity;
  confidence: SecurityConfidence;
  status: SecurityFindingStatus;
  method: string | null;
  path: string | null;
  /** catalog endpoint id, when the finding came from one */
  endpointRef: string | null;
  owasp: string | null;
  evidence: Record<string, unknown>;
  impact: string;
  recommendation: string;
  replay: { method: string | null; url: string; note: string; exchangeId?: string } | null;
  /** the support case opened for it */
  caseId: string | null;
  aiPriority: SecurityAiPriority | null;
  /** times it came back after being marked fixed */
  regressions: number;
  lastRegressedAt: string | null;
  /** the last "is this still there" */
  validation: SecurityFindingValidation | null;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SecurityFinding extends SecurityFindingBrief {
  guidance: SecurityGuidance | null;
  ai: SecurityFindingAi;
}

export interface SecurityCaseRef {
  id: string;
  key: string;
  number: number;
  title: string;
  type: string;
  status: string;
  priority: string;
  severity: string;
}

// ---- Phase 6 — captured traffic and the repeater ---------------------------------------

export type SecurityExchangeSource = "har" | "repeater";

/** An exchange without its bodies — a history row. */
export interface SecurityExchangeBrief {
  id: string;
  targetId: string;
  source: SecurityExchangeSource;
  /** the exchange this one was replayed from */
  parentId: string | null;
  /** the first request of its replay chain; null on the original itself */
  rootId: string | null;
  method: string;
  /** credentials in the query are already redacted */
  url: string;
  /** relative to the target's base URL, no query */
  path: string;
  status: number | null;
  durationMs: number | null;
  responseBytes: number | null;
  contentType: string | null;
  /** why a sent request has no response */
  error: string | null;
  findingId: string | null;
  occurredAt: string;
  createdBy: string | null;
  createdAt: string;
}

/** Stored after redaction: a sensitive header reads `[REDACTED]`, and is not sent on replay. */
export interface SecurityExchange extends SecurityExchangeBrief {
  request: { headers: Record<string, string>; body: string | null; bodyTruncated: boolean };
  response: { status: number; headers: Record<string, string>; body: string; bodyTruncated: boolean } | null;
}

export interface SecurityDiffLine {
  op: "equal" | "add" | "remove";
  text: string;
}

export interface SecurityTextDiff {
  identical: boolean;
  added: number;
  removed: number;
  lines: SecurityDiffLine[];
  truncated: boolean;
}

export interface SecurityHeaderDiff {
  added: Record<string, string>;
  removed: Record<string, string>;
  changed: Record<string, { from: string; to: string }>;
  unchanged: number;
}

export interface SecurityExchangeDiff {
  from: SecurityExchangeBrief;
  to: SecurityExchangeBrief;
  diff: {
    method: { from: string; to: string; changed: boolean };
    url: { from: string; to: string; changed: boolean };
    status: { from: number | null; to: number | null; changed: boolean };
    durationMs: { from: number | null; to: number | null };
    request: { headers: SecurityHeaderDiff; body: SecurityTextDiff };
    response: { headers: SecurityHeaderDiff; body: SecurityTextDiff };
    /** nothing the server sent back differs, volatile headers aside */
    sameResponse: boolean;
  };
}

export interface SecurityImportResult {
  captured: number;
  outOfScope: number;
  invalid: number;
  overLimit: number;
}

export interface ListSecurityExchangesQuery extends ListQuery {
  targetId?: string;
  source?: SecurityExchangeSource;
  method?: SecurityMethod;
  /** 2 → 2xx, 4 → 4xx … */
  statusClass?: number;
  q?: string;
  /** only the first request of each replay chain */
  originals?: boolean;
}

export interface SendSecurityRequestInput {
  targetId: string;
  method: SecurityMethod;
  /** relative to the target's base URL; may carry a query */
  path: string;
  headers?: Record<string, string>;
  body?: string | null;
  /** `profile` adds the target's stored credential at send time */
  auth?: "none" | "profile";
  confirmProduction?: boolean;
}

export type ReplaySecurityExchangeInput = Partial<Omit<SendSecurityRequestInput, "targetId">>;

export interface FileSecurityFindingInput {
  title: string;
  category: SecurityCheckCategory;
  severity?: SecuritySeverity;
  confidence?: SecurityConfidence;
  impact?: string;
}

// ---- Phase 7 — scanner registry, spec diff, validation, gates, schedules ----------------

/** One check an active run can execute: what it sends and what makes it file a finding. */
export interface SecurityScanner {
  category: SecurityCheckCategory;
  level: "target" | "endpoint";
  methods: string[];
  /** the most requests one check of this kind sends */
  maxRequests: number;
  sends: string;
  filesWhen: string;
}

export type SecurityValidationStatus = "pending" | "still_present" | "not_reproduced" | "inconclusive";

/** An answer, not a decision: it never marks a finding fixed. */
export interface SecurityFindingValidation {
  status: SecurityValidationStatus;
  detail: string;
  runId: string | null;
  requestedBy: string | null;
  requestedAt: string;
  settledAt: string | null;
}

export interface SecuritySpecChange {
  kind: string;
  severity: SecuritySeverity;
  /** true when the change widens what is reachable or exposed */
  regression: boolean;
  method: string | null;
  path: string | null;
  title: string;
  detail: string;
}

export interface SecuritySpecDiff {
  apiId: string;
  /** null when the API has one version: nothing to compare */
  from: { id: string; version: string; createdAt: string } | null;
  to: { id: string; version: string; createdAt: string };
  changes: SecuritySpecChange[];
  summary: { regressions: number; improvements: number; bySeverity: Record<SecuritySeverity, number> };
}

export type SecurityGateStatus = "pending" | "passed" | "failed" | "error";
export type SecurityFailOn = SecuritySeverity | "none";

export interface SecurityGatePolicy {
  mode: "passive" | "safe_active";
  failOn: SecurityFailOn;
  newOnly: boolean;
  failOnRegression: boolean;
  failOnSpecRegression: boolean;
  baseVersionId?: string;
}

export interface SecurityGateBlocker {
  findingId: string;
  title: string;
  severity: SecuritySeverity;
  category: SecurityCheckCategory;
  method: string | null;
  path: string | null;
  status: SecurityFindingStatus;
  why: "severity" | "regression";
}

export interface SecurityGate {
  id: string;
  targetId: string;
  runId: string | null;
  status: SecurityGateStatus;
  /** null while pending */
  passed: boolean | null;
  policy: SecurityGatePolicy;
  result: {
    reasons: string[];
    blocking: SecurityGateBlocker[];
    considered: number;
    bySeverity: Record<SecuritySeverity, number>;
    specChanges: Array<SecuritySpecChange & { blocking: boolean }>;
    runStatus: string;
  } | null;
  /** api · pipeline · manual */
  trigger: string;
  ref: string | null;
  createdBy: string | null;
  createdAt: string;
  evaluatedAt: string | null;
}

export interface StartSecurityGateInput extends Partial<SecurityGatePolicy> {
  targetId: string;
  confirmActive?: boolean;
  confirmProduction?: boolean;
  ref?: string;
}

export interface SecuritySchedule {
  id: string;
  targetId: string;
  name: string;
  mode: "passive" | "safe_active";
  /** five fields, UTC */
  cron: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastRunId: string | null;
  /** why the last fire started nothing */
  lastError: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSecurityScheduleInput {
  targetId: string;
  name: string;
  mode?: "passive" | "safe_active";
  cron: string;
  enabled?: boolean;
  /** `safe_active`: an admin's standing confirmation for every time it fires */
  confirmActive?: boolean;
  confirmProduction?: boolean;
}

export interface CreateSecurityTargetInput {
  name: string;
  description?: string;
  sourceKind?: SecuritySourceKind;
  sourceRef?: string;
  /** optional for catalog sources — defaults to the specification's first absolute server */
  baseUrl?: string;
  environment?: SecurityEnvironment;
  scope?: Partial<SecurityScope>;
  authProfile?: Omit<SecurityAuthProfile, "hasSecret">;
  authSecret?: string | null;
  rateLimits?: Partial<SecurityRateLimits>;
  tags?: string[];
}

export type UpdateSecurityTargetInput = Partial<Omit<CreateSecurityTargetInput, "sourceKind" | "sourceRef">> & {
  /** an editor may shelve a target or take it back to draft — approving is its own, admin-only call */
  approvalStatus?: "draft" | "archived";
};

export interface ListSecurityTargetsQuery extends ListQuery {
  q?: string;
  approvalStatus?: SecurityApprovalStatus;
  environment?: SecurityEnvironment;
}

export interface ListSecurityRunsQuery extends ListQuery {
  /** manual · schedule · validation · api · pipeline · gate */
  trigger?: string;
  targetId?: string;
  status?: SecurityRunStatus;
  mode?: SecurityRunMode;
}

export interface ListSecurityFindingsQuery extends ListQuery {
  targetId?: string;
  runId?: string;
  severity?: SecuritySeverity;
  status?: SecurityFindingStatus;
  category?: SecurityCheckCategory;
  confidence?: SecurityConfidence;
}

export interface StartSecurityRunInput {
  targetId: string;
  mode?: SecurityRunMode;
  checkIds?: string[];
  /** `safe_active`: the caller says this run will send requests to the target */
  confirmActive?: boolean;
  /** `safe_active` against production, in addition to `confirmActive` */
  confirmProduction?: boolean;
}

export interface UpdateSecurityFindingInput {
  status?: SecurityFindingStatus;
  severity?: SecuritySeverity;
  confidence?: SecurityConfidence;
}

// ---- PENTEST — external security engines (providers) ----------------------------------
//
// The built-in engine (passive probes + the `safe_active` runner) is `ibrahim-native` and
// is not a provider: it always runs. A provider is an EXTERNAL engine — Nuclei, ZAP, Strix,
// … — that a workspace enables and the orchestrator drives through the isolated execution
// plane. Capabilities are read from the engine itself, never sent by the client.

export type SecurityProviderIntegration = "cli_docker" | "rest" | "graphql";

export interface SecurityProviderCapabilities {
  /** the run modes this engine serves */
  modes: SecurityRunMode[];
  /** the engine can send state-mutating requests — gates the production acknowledgement */
  mutatesState: boolean;
  /** the engine needs an LLM credential (Strix, Shannon, PentAGI) */
  needsModel: boolean;
  /** source code is an input (Shannon, Semgrep): the engine is white-box */
  whiteBox: boolean;
  /** how the adapter talks to it */
  integration: SecurityProviderIntegration;
}

export interface SecurityProvider {
  id: string;
  name: string;
  version: string;
  capabilities: SecurityProviderCapabilities;
  enabled: boolean;
  /** the engine's LLM credential is set — the reference itself never comes back */
  hasModelCredential: boolean;
}

export interface UpdateSecurityProviderInput {
  enabled: boolean;
  /** vault reference for the engine's LLM credential, when it needs one */
  modelCredentialRef?: string;
}

/** What `update` echoes back — the stored registry entry, not the full list shape. */
export interface SecurityProviderEntry {
  id: string;
  enabled: boolean;
  capabilities: SecurityProviderCapabilities;
}

export const security = {
  /** Every kind of check, with its OWASP mapping and remediation template. */
  checks: () => get<{ items: SecurityCheckInfo[] }>("/security/checks"),

  /** External security engines and this workspace's configuration for each. */
  providers: {
    list: () => get<{ items: SecurityProvider[] }>("/security/providers"),
    /** Admin only — enable or reconfigure one engine. */
    update: (id: string, body: UpdateSecurityProviderInput) => put<SecurityProviderEntry>(`/security/providers/${id}`, { body }),
  },

  settings: {
    get: () => get<SecuritySettings>("/security/settings"),
    /** Admin only. */
    update: (body: { allowProductionActive: boolean }) => put<SecuritySettings>("/security/settings", { body }),
  },

  targets: {
    list: (query?: ListSecurityTargetsQuery) => get<Page<SecurityTargetListItem>>("/security/targets", { query }),
    get: (id: string) => get<SecurityTarget>(`/security/targets/${id}`),
    create: (body: CreateSecurityTargetInput) => post<SecurityTarget>("/security/targets", { body }),
    update: (id: string, body: UpdateSecurityTargetInput) => patch<SecurityTarget>(`/security/targets/${id}`, { body }),
    /** Admin only — the act that makes a target testable. */
    approve: (id: string) => post<SecurityTarget>(`/security/targets/${id}/approve`, { body: {} }),
    /** Admin only — takes the target's runs and findings with it. */
    remove: (id: string) => del<void>(`/security/targets/${id}`),
    /** What a run would check. Reads the catalog and sends nothing. */
    plan: (id: string, mode: "passive" | "safe_active" = "safe_active") =>
      post<SecurityPlanPreview>(`/security/targets/${id}/plan`, { body: { mode } }),
    /** An AI brief on the plan: where the risk is and the order to work through it. Adds no checks. */
    analyzePlan: (id: string, mode: "passive" | "safe_active" = "safe_active") =>
      post<{ target: SecurityTarget; analysis: SecurityPlanAnalysis }>(`/security/targets/${id}/plan/analyze`, { body: { mode } }),
  },

  runs: {
    list: (query?: ListSecurityRunsQuery) => get<Page<SecurityRunBrief>>("/security/runs", { query }),
    get: (id: string) => get<SecurityRun>(`/security/runs/${id}`),
    create: (body: StartSecurityRunInput) => post<SecurityRun>("/security/runs", { body }),
    cancel: (id: string) => post<SecurityRun>(`/security/runs/${id}/cancel`, { body: {} }),
  },

  findings: {
    list: (query?: ListSecurityFindingsQuery) => get<Page<SecurityFindingBrief>>("/security/findings", { query }),
    get: (id: string) => get<SecurityFinding>(`/security/findings/${id}`),
    update: (id: string, body: UpdateSecurityFindingInput) => patch<SecurityFinding>(`/security/findings/${id}`, { body }),
    /** Open a support case for the finding, or get the one it already has. */
    openCase: (id: string) =>
      post<{ created: boolean; finding: SecurityFinding; case: SecurityCaseRef }>(`/security/findings/${id}/case`, { body: {} }),

    // Phase 5 — the AI analyst. Each asks the workspace's assistant model about results that
    // already exist; none changes a severity, a status or a scope.
    explain: (id: string) => post<SecurityFinding>(`/security/findings/${id}/explain`, { body: {} }),
    suggestFix: (id: string, stack?: string) => post<SecurityFinding>(`/security/findings/${id}/remediation`, { body: stack ? { stack } : {} }),
    prioritize: (targetId?: string) =>
      post<{ ranking: Array<{ findingId: string; rank: number; reason: string }>; considered: number; total: number; modelName: string | null }>(
        "/security/findings/prioritize",
        { body: targetId ? { targetId } : {} },
      ),
    /** The grouping needs no model; `explain` asks one to name each group's root cause. */
    clusters: (body: { targetId?: string; explain?: boolean } = {}) => post<SecurityClusters>("/security/findings/clusters", { body }),
  },

  // Phase 6 — captured traffic and the repeater. Capturing sends nothing; sending is held
  // to the target's approval, scope, rate limit and the production switch.
  exchanges: {
    list: (query?: ListSecurityExchangesQuery) => get<Page<SecurityExchangeBrief>>("/security/exchanges", { query }),
    get: (id: string) => get<SecurityExchange>(`/security/exchanges/${id}`),
    /** A request and every replay of it, oldest first. */
    history: (id: string) => get<{ rootId: string; items: SecurityExchangeBrief[] }>(`/security/exchanges/${id}/history`),
    /** Without `against`, the request this one was replayed from. */
    diff: (id: string, against?: string) => get<SecurityExchangeDiff>(`/security/exchanges/${id}/diff`, { query: against ? { against } : undefined }),
    remove: (id: string) => del<void>(`/security/exchanges/${id}`),
    clear: (targetId: string) => del<{ removed: number }>(`/security/targets/${targetId}/exchanges`),
    /** A HAR exported from a browser. Only entries inside the target's scope are kept. */
    importHar: (targetId: string, har: unknown) => post<SecurityImportResult>(`/security/targets/${targetId}/exchanges/import`, { body: { har } }),
    send: (body: SendSecurityRequestInput) => post<SecurityExchange>("/security/repeater/send", { body }),
    replay: (id: string, body: ReplaySecurityExchangeInput = {}) => post<SecurityExchange>(`/security/exchanges/${id}/replay`, { body }),
    fileFinding: (id: string, body: FileSecurityFindingInput) =>
      post<{ created: boolean; finding: SecurityFinding }>(`/security/exchanges/${id}/finding`, { body }),
  },

  // Phase 7 — continuous security.
  scanners: () => get<{ items: SecurityScanner[] }>("/security/scanners"),
  /** What a specification change did to security: current version measured from the one before, unless named. */
  specDiff: (query: { targetId?: string; apiId?: string; from?: string; to?: string }) => get<SecuritySpecDiff>("/security/spec-diff", { query }),
  /** Re-run the one check behind a finding. An answer, never a triage decision. */
  validateFinding: (id: string, body: { confirmActive?: boolean; confirmProduction?: boolean } = {}) =>
    post<SecurityFinding>(`/security/findings/${id}/validate`, { body }),
  gates: {
    list: (query?: ListQuery & { targetId?: string; status?: SecurityGateStatus }) => get<Page<SecurityGate>>("/security/gates", { query }),
    get: (id: string) => get<SecurityGate>(`/security/gates/${id}`),
    /** Runs the target and judges it. A passive gate answers at once; an active one answers `pending`. */
    start: (body: StartSecurityGateInput) => post<SecurityGate>("/security/gates", { body }),
  },
  schedules: {
    list: (query?: ListQuery & { targetId?: string }) => get<Page<SecuritySchedule> & { minIntervalMinutes: number }>("/security/schedules", { query }),
    create: (body: CreateSecurityScheduleInput) => post<SecuritySchedule>("/security/schedules", { body }),
    update: (id: string, body: { name?: string; cron?: string; enabled?: boolean }) => patch<SecuritySchedule>(`/security/schedules/${id}`, { body }),
    remove: (id: string) => del<void>(`/security/schedules/${id}`),
    /** Start its scan now, without moving its next time. */
    runNow: (id: string) => post<SecurityRun>(`/security/schedules/${id}/run`, { body: {} }),
  },
};
