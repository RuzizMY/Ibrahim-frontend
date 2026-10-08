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
  | "auth_enforcement";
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
    executableCategories: SecurityCheckCategory[];
    methods: string[];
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
  runId: string;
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
  replay: { method: string | null; url: string; note: string } | null;
  /** the support case opened for it */
  caseId: string | null;
  aiPriority: SecurityAiPriority | null;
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

export const security = {
  /** Every kind of check, with its OWASP mapping and remediation template. */
  checks: () => get<{ items: SecurityCheckInfo[] }>("/security/checks"),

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
};
