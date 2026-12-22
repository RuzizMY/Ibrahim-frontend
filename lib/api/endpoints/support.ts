// PLAN_10 Phase 1 — Support Operations domain: customers, cases, conversation
// messages, immutable timeline, tasks, links and SLA policies.
import { del, get, patch, post } from "../client";
import type { ListQuery, Page } from "../types";

export type CaseType =
  | "ticket"
  | "incident"
  | "problem"
  | "service_request"
  | "question"
  | "bug"
  | "security";

export type CaseStatus =
  | "new"
  | "triaged"
  | "assigned"
  | "investigating"
  | "waiting_customer"
  | "waiting_engineering"
  | "waiting_approval"
  | "resolved"
  | "closed"
  | "cancelled";

export type CasePriority = "P1" | "P2" | "P3" | "P4";
export type CaseSeverity = "critical" | "high" | "medium" | "low";
export type SlaClockState = "none" | "ok" | "at_risk" | "breached" | "met";

export const CASE_TYPES: CaseType[] = [
  "ticket",
  "incident",
  "problem",
  "service_request",
  "question",
  "bug",
  "security",
];

export const CASE_STATUSES: CaseStatus[] = [
  "new",
  "triaged",
  "assigned",
  "investigating",
  "waiting_customer",
  "waiting_engineering",
  "waiting_approval",
  "resolved",
  "closed",
  "cancelled",
];

export const OPEN_CASE_STATUSES: CaseStatus[] = [
  "new",
  "triaged",
  "assigned",
  "investigating",
  "waiting_customer",
  "waiting_engineering",
  "waiting_approval",
];

export const CASE_PRIORITIES: CasePriority[] = ["P1", "P2", "P3", "P4"];
export const CASE_SEVERITIES: CaseSeverity[] = ["critical", "high", "medium", "low"];

export interface SupportCustomer {
  id: string;
  workspaceId: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  externalId: string | null;
  tier: "standard" | "enterprise";
  notes: string;
  metadata: Record<string, unknown>;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupportContact {
  id: string;
  customerId: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCustomerInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  externalId?: string | null;
  tier?: "standard" | "enterprise";
  notes?: string;
  metadata?: Record<string, unknown>;
}
export type UpdateCustomerInput = Partial<CreateCustomerInput>;

export interface CreateContactInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  role?: string;
}

export interface SupportCase {
  id: string;
  workspaceId: string;
  number: number;
  /** display key, e.g. SUP-42 */
  key: string;
  title: string;
  description: string;
  type: CaseType;
  status: CaseStatus;
  priority: CasePriority;
  severity: CaseSeverity;
  channel: string;
  customerId: string | null;
  contactId: string | null;
  applicationId: string | null;
  serviceId: string | null;
  assigneeId: string | null;
  tags: string[];
  slaPolicyId: string | null;
  firstResponseDueAt: string | null;
  resolutionDueAt: string | null;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  resolutionSummary: string;
  metadata: Record<string, unknown>;
  sla: { firstResponse: SlaClockState; resolution: SlaClockState };
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCaseInput {
  title: string;
  description?: string;
  type?: CaseType;
  status?: CaseStatus;
  priority?: CasePriority;
  severity?: CaseSeverity;
  customerId?: string | null;
  contactId?: string | null;
  applicationId?: string | null;
  serviceId?: string | null;
  assigneeId?: string | null;
  slaPolicyId?: string | null;
  tags?: string[];
  metadata?: Record<string, unknown>;
}
export type UpdateCaseInput = Partial<CreateCaseInput> & { resolutionSummary?: string };

export interface CaseListFilters extends ListQuery {
  q?: string;
  status?: CaseStatus;
  open?: boolean;
  type?: CaseType;
  priority?: CasePriority;
  assigneeId?: string;
  unassigned?: boolean;
  customerId?: string;
  applicationId?: string;
  severity?: CaseSeverity;
  channel?: string;
  /** the reporting end user's own id — matched via evidence reporter or customer externalId */
  reporterUserId?: string;
  /** shared <FilterBar /> conditions, JSON-encoded: [{column, op, value}] */
  filters?: string;
  sort?: string;
  order?: "asc" | "desc";
  /** a custom sort invalidates the cursor, so sorted pages walk by offset */
  offset?: number;
}

/**
 * The case list pages two ways: the shipped (createdAt, id) cursor in the default
 * order, and an offset once a custom sort makes that cursor meaningless. Exactly
 * one of the two is non-null on any response.
 */
export interface CasePage extends Page<SupportCase> {
  nextOffset?: number | null;
}

/** Columns the case list endpoint accepts in `filters` / `sort`. */
export const CASE_FILTER_COLUMNS = [
  "number",
  "title",
  "description",
  "type",
  "status",
  "priority",
  "severity",
  "channel",
  "customerId",
  "contactId",
  "applicationId",
  "serviceId",
  "assigneeId",
  "slaPolicyId",
  "createdBy",
  "resolutionSummary",
  "firstResponseDueAt",
  "resolutionDueAt",
  "firstResponseAt",
  "resolvedAt",
  "closedAt",
  "createdAt",
  "updatedAt",
] as const;

/** The subset of the above that the server will order by. */
export const CASE_SORT_COLUMNS = [
  "number",
  "title",
  "type",
  "status",
  "priority",
  "severity",
  "channel",
  "firstResponseDueAt",
  "resolutionDueAt",
  "firstResponseAt",
  "resolvedAt",
  "closedAt",
  "createdAt",
  "updatedAt",
] as const;

export interface CaseAttachment {
  name: string;
  contentType: string;
  size: number;
  storageKey?: string;
  url?: string;
}

export interface SupportCaseMessage {
  id: string;
  workspaceId: string;
  caseId: string;
  direction: "inbound" | "outbound" | "internal";
  authorType: "customer" | "agent" | "system" | "bot";
  authorId: string | null;
  authorName: string;
  body: string;
  channel: string;
  /** Phase 3 — the support channel that carried this message, when any did */
  channelId: string | null;
  /** provider message id (telegram msg id, slack ts, email Message-ID) */
  externalId: string | null;
  attachments: CaseAttachment[];
  metadata: Record<string, unknown>;
  createdAt: string;
}

// ── Phase 3 — channels ──────────────────────────────────────────────────────

export type SupportChannelKind = "email" | "telegram" | "slack" | "whatsapp" | "teams";

export const SUPPORT_CHANNEL_KINDS: SupportChannelKind[] = [
  "email",
  "telegram",
  "slack",
  "whatsapp",
  "teams",
];

/** which connector types can carry outbound sends per channel kind (mirrors backend) */
export const SUPPORT_CHANNEL_SOURCE_TYPES: Record<SupportChannelKind, string[]> = {
  email: ["email_smtp", "resend"],
  telegram: ["telegram"],
  slack: ["slack"],
  whatsapp: ["whatsapp"],
  teams: ["teams"],
};

export interface SupportChannel {
  /**
   * PLAN_10 Phase 8 — false means this door accepts unsigned deliveries: the
   * connector holds no signing secret, so a forged POST to the webhook URL is
   * indistinguishable from a real one.
   */
  signatureVerified?: boolean;
  /** which vault key on the connector would authenticate it (null = the channel's own token) */
  signingSecretKey?: string | null;
  id: string;
  workspaceId: string;
  name: string;
  kind: SupportChannelKind;
  /** dataSources connector used for outbound delivery */
  sourceId: string | null;
  enabled: boolean;
  config: Record<string, string>;
  /** paste this into the provider's webhook settings */
  webhookUrl: string;
  lastEventAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSupportChannelInput {
  name: string;
  kind: SupportChannelKind;
  sourceId?: string | null;
  enabled?: boolean;
  config?: Record<string, string>;
}
export type UpdateSupportChannelInput = Partial<Omit<CreateSupportChannelInput, "kind">>;

// ── widgets — the SDK's "my cases" list and its workflow suggestions ─────────

export type SupportWidgetFieldType = "text" | "textarea" | "number" | "select";

export const SUPPORT_WIDGET_FIELD_TYPES: SupportWidgetFieldType[] = ["text", "textarea", "number", "select"];

export interface SupportWidgetField {
  /** becomes `ctx.input.<name>` in the workflow */
  name: string;
  label: string;
  type: SupportWidgetFieldType;
  required: boolean;
  placeholder: string;
  options: string[];
}

export interface SupportWidgetSuggestion {
  /** absent on a new suggestion — the server mints it and keeps it across edits */
  id?: string;
  label: string;
  description: string;
  workflowId: string;
  fields: SupportWidgetField[];
}

export interface SupportWidget {
  id: string;
  name: string;
  applicationId: string | null;
  enabled: boolean;
  suggestions: SupportWidgetSuggestion[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** create and rotate are the only responses that carry the identity secret */
export type SupportWidgetWithSecret = SupportWidget & { identitySecret: string };

export interface SupportWidgetInput {
  name: string;
  applicationId?: string | null;
  enabled?: boolean;
  suggestions?: SupportWidgetSuggestion[];
}

export interface SupportCaseConversation {
  id: string;
  channelId: string;
  externalId: string;
  lastInboundAt: string | null;
  createdAt: string;
  channelName: string | null;
  channelKind: string | null;
  channelEnabled: boolean | null;
}

export interface SupportCaseEvent {
  id: string;
  caseId: string;
  type: string;
  actorId: string | null;
  actorName: string;
  message: string;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface SupportCaseTask {
  id: string;
  caseId: string;
  title: string;
  description: string;
  status: "open" | "in_progress" | "done" | "cancelled";
  priority: CasePriority;
  assigneeId: string | null;
  dueAt: string | null;
  dependsOn: string[];
  createdBy: string | null;
  completedBy: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  priority?: CasePriority;
  assigneeId?: string | null;
  dueAt?: string | null;
  dependsOn?: string[];
}
export type UpdateTaskInput = Partial<CreateTaskInput> & {
  status?: SupportCaseTask["status"];
};

export type LinkTargetType =
  | "case"
  | "incident"
  | "deployment"
  | "trace"
  | "log"
  | "alert"
  | "application"
  | "service"
  | "pod"
  | "dashboard"
  /** a git commit — `targetId` is `<projectId>:<sha>`, matching the token in the text */
  | "commit"
  /** docs/ANALYTICS.md R3 — the real-user session a browser report was filed from; written by ingest only */
  | "rum_session";

export interface SupportCaseLink {
  id: string;
  caseId: string;
  kind: "related" | "duplicate_of" | "parent_of" | "child_of" | "caused_by";
  targetType: LinkTargetType;
  targetId: string;
  note: string;
  /**
   * Phase 6 — the snapshot taken when the link was made. Rendered as-is, because
   * the log line or trace it points at may have rolled out of retention since.
   */
  data: {
    title?: string;
    detail?: string;
    at?: string | null;
    href?: string | null;
    [key: string]: unknown;
  };
  createdBy: string | null;
  createdAt: string;
}

// ── Phase 6 — observability + deployment correlation ────────────────────────

export interface CorrelationCandidate {
  targetType: LinkTargetType;
  targetId: string;
  title: string;
  detail: string;
  at: string | null;
  /** deterministic reasons this surfaced — always shown next to the confidence */
  signals: string[];
  score: number;
  confidence: "high" | "medium" | "low";
  href: string;
  data: Record<string, unknown>;
}

export interface CaseSubject {
  applicationId: string | null;
  applicationName: string | null;
  deployServiceId: string | null;
  deployServiceName: string | null;
  observeServiceId: string | null;
  serviceNames: string[];
}

/** docs/CI_GAPS.md B3 — the build behind the deployment a case links (or the last one before its first symptom) */
export interface ShippedFinding {
  kind:
    | "skipped_tests"
    | "skipped_test_step"
    | "passed_on_retry"
    | "tolerated_failure"
    | "flaky_job"
    | "auto_retried"
    | "tests_removed"
    | "untested_change"
    | "failing_tests";
  tone: "warn" | "info";
  text: string;
}

export interface ShippedRelease {
  deploymentId: string;
  /** false = not linked; the deployment that landed before the first symptom */
  linked: boolean;
  environment: string;
  version: string;
  deployedAt: string;
  minutesBeforeSymptom: number | null;
  release: { id: string; number: number } | null;
  build: {
    runId: string;
    number: number;
    projectId: string;
    applicationId: string | null;
    commit: { sha: string; shortSha: string; message: string } | null;
  } | null;
  previous: { deploymentId: string; version: string; sha: string | null } | null;
  diff: {
    files: number;
    truncated: boolean;
    url: string | null;
    sourceFiles: string[];
    testFiles: Array<{ path: string; status: "added" | "removed" | "modified" | "renamed" }>;
  } | null;
  diffNote: string | null;
  tests: { total: number; passed: number; failed: number; skipped: number } | null;
  skippedCases: Array<{ name: string; file: string | null }>;
  findings: ShippedFinding[];
}

export interface WhatShipped {
  caseId: string;
  firstSymptomAt: string;
  releases: ShippedRelease[];
  note: string | null;
}

export interface CaseCorrelationReport {
  firstSymptomAt: string;
  subject: CaseSubject;
  identifiers: {
    traceIds: string[];
    requestIds: string[];
    endpoints: string[];
    errorStatuses: number[];
    errorMessages: string[];
  };
  candidates: CorrelationCandidate[];
  /** `targetType:targetId` keys already linked */
  linked: string[];
  /** lookups that could not run — surfaced, never swallowed */
  degraded: string[];
}

export interface TechnicalTimelineEntry {
  at: string;
  kind: "case" | "evidence" | "log" | "trace" | "deployment" | "alert" | "commit" | "rum_session" | "link" | "message";
  title: string;
  detail: string;
  href: string | null;
  linkId?: string;
  targetType?: string;
  targetId?: string;
  data?: Record<string, unknown>;
}

// ── Phase 2 — evidence ──────────────────────────────────────────────────────

export interface EvidenceConsoleEntry {
  level: "log" | "info" | "warn" | "error";
  message: string;
  ts: number;
}

export interface EvidenceErrorEntry {
  message: string;
  source?: string;
  line?: number | null;
  column?: number | null;
  stack?: string | null;
  ts: number;
}

export interface EvidenceNetworkEntry {
  method: string;
  url: string;
  status: number;
  durationMs?: number;
  error?: string;
  ts: number;
}

export interface SupportCaseEvidence {
  /** Phase 8 — the row holds an excerpt; call `evidencePayload` for the full document */
  spilled?: boolean;
  id: string;
  caseId: string;
  kind: "browser_report" | "attachment" | "note";
  source: string;
  summary: string;
  payload: {
    description?: string;
    page?: Record<string, unknown>;
    browser?: Record<string, unknown>;
    console?: EvidenceConsoleEntry[];
    errors?: EvidenceErrorEntry[];
    network?: EvidenceNetworkEntry[];
    metadata?: Record<string, unknown>;
    screenshotInline?: string;
    [key: string]: unknown;
  };
  reporter: { id?: string; email?: string; name?: string };
  hasScreenshot: boolean;
  createdAt: string;
}

export interface SlaTarget {
  firstResponseMinutes: number;
  resolutionMinutes: number;
}

export interface SupportSlaPolicy {
  id: string;
  name: string;
  description: string;
  targets: Partial<Record<CasePriority, SlaTarget>>;
  isDefault: boolean;
  enabled: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSlaPolicyInput {
  name: string;
  description?: string;
  targets?: Partial<Record<CasePriority, SlaTarget>>;
  isDefault?: boolean;
  enabled?: boolean;
}
export type UpdateSlaPolicyInput = Partial<CreateSlaPolicyInput>;

// ── Phase 4 — AI on a case ──────────────────────────────────────────────────

export interface CaseTriageResult {
  type: CaseType;
  priority: CasePriority;
  severity: CaseSeverity;
  suspectedComponent: string;
  sentiment: "calm" | "neutral" | "frustrated" | "angry";
  confidence: number;
  reasons: string[];
  at: string;
  model: string;
}

export interface CaseAiSummary {
  summary: string;
  facts: string[];
  inferences: string[];
  recommendations: string[];
  at: string;
  model: string;
}

export interface CaseCorrelationEntry {
  caseId: string;
  key: string;
  title: string;
  status: CaseStatus;
  priority: CasePriority;
  relation: "duplicate" | "related";
  confidence: number;
  reasons: string[];
}

export interface CaseCorrelation {
  related: CaseCorrelationEntry[];
  candidates: number;
  at: string;
  model?: string;
}

export interface CaseInvestigation {
  sessionId: string;
  messageId: string;
  answer: string;
  citations: Array<{ kind: string; label: string; href?: string; resourceId?: string }>;
  toolCalls: Array<{ name: string; status: string }>;
  actionRequests: string[];
  latencyMs: number;
}

export interface CaseKnowledgeDraft {
  title: string;
  problem: string;
  rootCause: string;
  resolution: string;
  prevention: string;
  tags: string[];
  caseKey: string;
  at: string;
  model: string;
}

/** what a case's metadata.ai block can hold once analyses ran */
export interface CaseAiMetadata {
  triage?: CaseTriageResult;
  summary?: CaseAiSummary;
  correlation?: CaseCorrelation;
  investigation?: { sessionId: string; messageId: string; at: string; model: string };
  knowledgeDraft?: CaseKnowledgeDraft;
}

export interface SupportSettings {
  workspaceId: string;
  /** delete evidence older than this many days. 0 = keep forever */
  evidenceRetentionDays: number;
  /** delete closed/cancelled cases older than this many days. 0 = keep forever */
  closedCaseRetentionDays: number;
  /** refuse inbound webhooks that carry no verifiable signature */
  requireWebhookSignature: boolean;
  /**
   * Model the support AI analyses (triage, summary, correlation, knowledge
   * drafts) run on. Null = fall back to the workspace assistant default.
   */
  supportModelId: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export type UpdateSupportSettingsInput = Partial<
  Omit<SupportSettings, "workspaceId" | "updatedBy" | "updatedAt">
>;

export interface PortalAdminSettings {
  workspaceId: string;
  enabled: boolean;
  brandName: string;
  brandColor: string;
  welcomeMessage: string;
  allowCaseCreation: boolean;
  showTasks: boolean;
  knowledgeEnabled: boolean;
  /** the email support channel sign-in links are delivered through */
  loginChannelId: string | null;
  linkTtlMinutes: number;
  /** absolute URL to hand a customer */
  portalUrl: string;
  updatedBy: string | null;
  updatedAt: string;
}

export type UpdatePortalSettingsInput = Partial<
  Omit<PortalAdminSettings, "workspaceId" | "portalUrl" | "updatedBy" | "updatedAt">
>;

export interface SupportOverview {
  open: number;
  unassigned: number;
  slaBreached: number;
  slaAtRisk: number;
  byStatus: Partial<Record<CaseStatus, number>>;
  byPriority: Partial<Record<CasePriority, number>>;
}

/** Phase 5 — a workflow run linked to a case through its `workflow.started` timeline entry. */
export interface CaseWorkflowRun {
  runId: string;
  workflowId: string | null;
  workflowName: string;
  /** the support event that fired it, or "manual" from the case page */
  event: string | null;
  run: {
    id: string;
    workflowId: string;
    status: "queued" | "running" | "success" | "error" | "skipped" | "canceled";
    trigger: string;
    startedAt: string | null;
    finishedAt: string | null;
    durationMs: number | null;
    error: string | null;
    createdAt: string;
  } | null;
}

export const support = {
  overview: () => get<SupportOverview>("/support/overview"),

  customers: {
    list: (query?: ListQuery & { q?: string }) =>
      get<Page<SupportCustomer>>("/support/customers", { query }),
    get: (id: string) =>
      get<SupportCustomer & { contacts: SupportContact[] }>(`/support/customers/${id}`),
    create: (body: CreateCustomerInput) => post<SupportCustomer>("/support/customers", { body }),
    update: (id: string, body: UpdateCustomerInput) =>
      patch<SupportCustomer>(`/support/customers/${id}`, { body }),
    remove: (id: string) => del<void>(`/support/customers/${id}`),
    addContact: (customerId: string, body: CreateContactInput) =>
      post<SupportContact>(`/support/customers/${customerId}/contacts`, { body }),
    updateContact: (id: string, body: Partial<CreateContactInput>) =>
      patch<SupportContact>(`/support/contacts/${id}`, { body }),
    removeContact: (id: string) => del<void>(`/support/contacts/${id}`),
  },

  cases: {
    list: (query?: CaseListFilters) => get<CasePage>("/support/cases", { query }),
    get: (id: string) => get<SupportCase>(`/support/cases/${id}`),
    create: (body: CreateCaseInput) => post<SupportCase>("/support/cases", { body }),
    update: (id: string, body: UpdateCaseInput) =>
      patch<SupportCase>(`/support/cases/${id}`, { body }),
    remove: (id: string) => del<void>(`/support/cases/${id}`),

    messages: (id: string) => get<{ items: SupportCaseMessage[] }>(`/support/cases/${id}/messages`),
    addMessage: (
      id: string,
      body: {
        body: string;
        direction?: SupportCaseMessage["direction"];
        attachments?: CaseAttachment[];
        /** Phase 3 — deliver an outbound reply through this support channel */
        channelId?: string | null;
      },
    ) => post<SupportCaseMessage>(`/support/cases/${id}/messages`, { body }),

    conversations: (id: string) =>
      get<{ items: SupportCaseConversation[] }>(`/support/cases/${id}/conversations`),

    timeline: (id: string) => get<{ items: SupportCaseEvent[] }>(`/support/cases/${id}/timeline`),

    tasks: (id: string) => get<{ items: SupportCaseTask[] }>(`/support/cases/${id}/tasks`),
    addTask: (id: string, body: CreateTaskInput) =>
      post<SupportCaseTask>(`/support/cases/${id}/tasks`, { body }),
    updateTask: (taskId: string, body: UpdateTaskInput) =>
      patch<SupportCaseTask>(`/support/case-tasks/${taskId}`, { body }),
    removeTask: (taskId: string) => del<void>(`/support/case-tasks/${taskId}`),

    evidence: (id: string) =>
      get<{ items: SupportCaseEvidence[] }>(`/support/cases/${id}/evidence`),
    addEvidence: (
      id: string,
      body: { kind?: SupportCaseEvidence["kind"]; summary?: string; payload?: Record<string, unknown> },
    ) => post<SupportCaseEvidence>(`/support/cases/${id}/evidence`, { body }),
    screenshot: (evidenceId: string) =>
      get<{ url: string }>(`/support/evidence/${evidenceId}/screenshot`),
    /** Phase 8 — the full diagnostic document when it was spilled to object storage */
    evidencePayload: (evidenceId: string) =>
      get<{ spilled: boolean; payload: Record<string, unknown> }>(
        `/support/evidence/${evidenceId}/payload`,
      ),

    // Phase 5 — workflow automation on a case
    workflowRuns: (id: string) =>
      get<{ items: CaseWorkflowRun[] }>(`/support/cases/${id}/workflow-runs`),
    runWorkflow: (id: string, workflowId: string) =>
      post<{ runId: string; status: string }>(`/support/cases/${id}/run-workflow`, {
        body: { workflowId },
      }),

    links: (id: string) => get<{ items: SupportCaseLink[] }>(`/support/cases/${id}/links`),
    addLink: (
      id: string,
      body: { kind?: SupportCaseLink["kind"]; targetType?: SupportCaseLink["targetType"]; targetId: string; note?: string },
    ) => post<SupportCaseLink>(`/support/cases/${id}/links`, { body }),
    removeLink: (linkId: string) => del<void>(`/support/case-links/${linkId}`),

    // Phase 6 — correlation, technical links, technical timeline
    correlations: (id: string) =>
      get<CaseCorrelationReport>(`/support/cases/${id}/correlations`),
    whatShipped: (id: string) => get<WhatShipped>(`/support/cases/${id}/what-shipped`),
    technicalLinks: (id: string) =>
      get<{ items: SupportCaseLink[] }>(`/support/cases/${id}/technical-links`),
    technicalTimeline: (id: string) =>
      get<{ items: TechnicalTimelineEntry[]; firstSymptomAt: string }>(
        `/support/cases/${id}/technical-timeline`,
      ),
    linkLog: (id: string, logId: string, note?: string) =>
      post<SupportCaseLink>(`/support/cases/${id}/link-log`, { body: { logId, note } }),
    linkTrace: (id: string, traceId: string, note?: string) =>
      post<SupportCaseLink>(`/support/cases/${id}/link-trace`, { body: { traceId, note } }),
    linkDeployment: (id: string, deploymentId: string, note?: string) =>
      post<SupportCaseLink>(`/support/cases/${id}/link-deployment`, {
        body: { deploymentId, note },
      }),
    linkAlert: (id: string, alertId: string, note?: string) =>
      post<SupportCaseLink>(`/support/cases/${id}/link-alert`, { body: { alertId, note } }),
    /**
     * The body names a project and a sha; the title, author, date and permalink
     * are all read server-side. Rarely called directly — a token written into a
     * note or a resolution links itself.
     */
    linkCommit: (
      id: string,
      body: { projectId: string; sha: string; applicationId?: string | null; note?: string },
    ) => post<SupportCaseLink>(`/support/cases/${id}/link-commit`, { body }),
  },

  sla: {
    list: () => get<{ items: SupportSlaPolicy[] }>("/support/sla-policies"),
    create: (body: CreateSlaPolicyInput) =>
      post<SupportSlaPolicy>("/support/sla-policies", { body }),
    update: (id: string, body: UpdateSlaPolicyInput) =>
      patch<SupportSlaPolicy>(`/support/sla-policies/${id}`, { body }),
    remove: (id: string) => del<void>(`/support/sla-policies/${id}`),
  },

  // Phase 4 — AI triage / summary / correlation / investigation / knowledge
  ai: {
    triage: (id: string) => post<{ triage: CaseTriageResult }>(`/support/cases/${id}/triage`, { body: {} }),
    summary: (id: string) => post<{ summary: CaseAiSummary }>(`/support/cases/${id}/ai-summary`, { body: {} }),
    correlate: (id: string) => post<CaseCorrelation>(`/support/cases/${id}/correlate`, { body: {} }),
    investigate: (id: string) => post<CaseInvestigation>(`/support/cases/${id}/investigate`, { body: {} }),
    proposeKnowledge: (id: string) =>
      post<{ draft: CaseKnowledgeDraft }>(`/support/cases/${id}/propose-knowledge`, { body: {} }),
  },

  // Phase 3 — channel adapters
  channels: {
    list: () => get<{ items: SupportChannel[] }>("/support/channels"),
    create: (body: CreateSupportChannelInput) =>
      post<SupportChannel>("/support/channels", { body }),
    update: (id: string, body: UpdateSupportChannelInput) =>
      patch<SupportChannel>(`/support/channels/${id}`, { body }),
    remove: (id: string) => del<void>(`/support/channels/${id}`),
    test: (id: string, body?: { message?: string }) =>
      post<{ ok: boolean; latencyMs: number; message?: string }>(
        `/support/channels/${id}/test`,
        { body: body ?? {} },
      ),
  },

  widgets: {
    list: () => get<{ items: SupportWidget[] }>("/support/widgets"),
    create: (body: SupportWidgetInput) => post<SupportWidgetWithSecret>("/support/widgets", { body }),
    update: (id: string, body: Partial<SupportWidgetInput>) =>
      patch<SupportWidget>(`/support/widgets/${id}`, { body }),
    rotateSecret: (id: string) =>
      post<SupportWidgetWithSecret>(`/support/widgets/${id}/rotate-secret`, { body: {} }),
    remove: (id: string) => del<void>(`/support/widgets/${id}`),
  },

  // Phase 8 — workspace support policy: retention windows + webhook enforcement
  settings: {
    get: () => get<SupportSettings>("/support/settings"),
    update: (body: UpdateSupportSettingsInput) =>
      patch<SupportSettings>("/support/settings", { body }),
  },

  // Phase 7 — staff-side customer portal configuration. The customer-facing
  // calls live in lib/api/endpoints/portal.ts: they use a different session and
  // must never pick up the staff workspace header.
  portal: {
    settings: () => get<PortalAdminSettings>("/support/portal/settings"),
    updateSettings: (body: UpdatePortalSettingsInput) =>
      patch<PortalAdminSettings>("/support/portal/settings", { body }),
    cases: () =>
      get<{ items: Array<{ id: string; key: string; number: number; title: string; status: CaseStatus; createdAt: string }> }>(
        "/support/portal/cases",
      ),
  },
};
