"use client";

// BURPSUITE Phase 3 — what every security screen says the same way: how a
// severity, an approval, a run and a triage decision read, and the words for them.
import type { ReactNode } from "react";
import { StatusPill, type Status } from "@/components/ops";
import { cn } from "@/lib/utils";
import type {
  SecurityApprovalStatus,
  SecurityAuthKind,
  SecurityCheckCategory,
  SecurityConfidence,
  SecurityEnvironment,
  SecurityFindingStatus,
  SecurityMethod,
  SecurityResultOutcome,
  SecurityRunStatus,
  SecuritySeverity,
  SecuritySourceKind,
} from "@/lib/api/endpoints/security";

export const SEVERITIES: SecuritySeverity[] = ["critical", "high", "medium", "low", "info"];
export const FINDING_STATUSES: SecurityFindingStatus[] = ["open", "accepted", "fixed", "false_positive", "risk_accepted"];
export const ENVIRONMENTS: SecurityEnvironment[] = ["development", "staging", "production", "custom"];
export const METHODS: SecurityMethod[] = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];
export const READ_ONLY_METHODS: SecurityMethod[] = ["GET", "HEAD", "OPTIONS"];

/** Severity is the one place colour carries rank: red · red · amber · blue · gray. */
export const SEVERITY_TONE: Record<SecuritySeverity, Status> = {
  critical: "error",
  high: "error",
  medium: "warn",
  low: "info",
  info: "neutral",
};

export const SEVERITY_RANK: Record<SecuritySeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

/** Critical and high share red; critical alone is outlined, so the two never read as one. */
export function SeverityPill({ severity, className }: { severity: SecuritySeverity; className?: string }) {
  return (
    <StatusPill
      status={SEVERITY_TONE[severity]}
      className={cn("w-[66px] justify-center", severity === "critical" && "ring-1 ring-inset ring-error/60 font-semibold", className)}
    >
      {severity}
    </StatusPill>
  );
}

export const FINDING_STATUS_LABEL: Record<SecurityFindingStatus, string> = {
  open: "needs decision",
  accepted: "to fix",
  fixed: "fixed",
  false_positive: "not a real issue",
  risk_accepted: "accepted risk",
};

/** What each decision means, for the person about to make it. */
export const FINDING_STATUS_HINT: Record<SecurityFindingStatus, string> = {
  open: "Nobody has decided what to do yet",
  accepted: "Real, and somebody will fix it",
  fixed: "Fixed — if a later check sees it again, it reopens",
  false_positive: "Looked at, and it is not a real problem",
  risk_accepted: "Real, and deliberately left as it is",
};

const FINDING_STATUS_TONE: Record<SecurityFindingStatus, Status> = {
  open: "warn",
  accepted: "deploy",
  fixed: "ok",
  false_positive: "neutral",
  risk_accepted: "neutral",
};

export function FindingStatusPill({ status, className }: { status: SecurityFindingStatus; className?: string }) {
  return (
    <StatusPill status={FINDING_STATUS_TONE[status]} className={cn("w-[112px] justify-center", className)}>
      {FINDING_STATUS_LABEL[status]}
    </StatusPill>
  );
}

const APPROVAL_TONE: Record<SecurityApprovalStatus, Status> = { draft: "warn", approved: "ok", archived: "neutral" };

/** "Draft" and "approved" are the model; what a reader needs is whether it can be checked yet. */
export const APPROVAL_LABEL: Record<SecurityApprovalStatus, string> = {
  draft: "needs approval",
  approved: "ready to check",
  archived: "archived",
};

export function ApprovalPill({ status, className }: { status: SecurityApprovalStatus; className?: string }) {
  return (
    <StatusPill status={APPROVAL_TONE[status]} className={cn("w-[104px] justify-center", className)}>
      {APPROVAL_LABEL[status]}
    </StatusPill>
  );
}

const RUN_TONE: Record<SecurityRunStatus, Status> = {
  queued: "neutral",
  planning: "deploy",
  awaiting_approval: "warn",
  running: "deploy",
  completed: "ok",
  failed: "error",
  cancelled: "neutral",
};

export const RUN_STATUS_LABEL: Record<SecurityRunStatus, string> = {
  queued: "queued",
  planning: "planning",
  awaiting_approval: "needs approval",
  running: "running",
  completed: "completed",
  failed: "failed",
  cancelled: "cancelled",
};

export function SecurityRunStatusPill({ status, className }: { status: SecurityRunStatus; className?: string }) {
  return (
    <StatusPill status={RUN_TONE[status]} className={cn("w-[98px] justify-center", className)}>
      {RUN_STATUS_LABEL[status]}
    </StatusPill>
  );
}

const OUTCOME_TONE: Record<SecurityResultOutcome, Status> = {
  finding: "warn",
  pass: "ok",
  inconclusive: "neutral",
  skipped: "neutral",
  error: "error",
  not_supported: "neutral",
};

export const OUTCOME_LABEL: Record<SecurityResultOutcome, string> = {
  finding: "finding",
  pass: "passed",
  inconclusive: "inconclusive",
  skipped: "skipped",
  error: "no answer",
  not_supported: "plan only",
};

/** What one check of an active run came to. */
export function OutcomePill({ outcome, className }: { outcome: SecurityResultOutcome; className?: string }) {
  return (
    <StatusPill status={OUTCOME_TONE[outcome]} className={cn("w-[88px] justify-center", className)}>
      {OUTCOME_LABEL[outcome]}
    </StatusPill>
  );
}

/** Fallback labels; `GET /security/checks` is the source of truth where it has loaded. */
export const CATEGORY_LABEL: Record<SecurityCheckCategory, string> = {
  missing_auth_declaration: "Sign-in requirement not stated",
  risky_unauthenticated_endpoint: "Action without signing in",
  idor_candidate: "Possible access-control issue",
  input_validation: "Unchecked input",
  sensitive_data_exposure: "Sensitive data exposed",
  deprecated_endpoint: "Outdated endpoint still offered",
  unsafe_method: "Risky request type allowed",
  security_headers: "Missing browser protections",
  cors: "Website access rules",
  error_disclosure: "Errors reveal internal details",
  method_exposure: "More request types than needed",
  auth_enforcement: "Sign-in not enforced",
  cookie_flags: "Cookies not protected",
  exposed_files: "Configuration files reachable",
};

/** One sentence a non-specialist can act on: what this kind of issue means for them. */
export const CATEGORY_PLAIN: Record<SecurityCheckCategory, string> = {
  missing_auth_declaration: "The API description does not say whether people must sign in to use this.",
  risky_unauthenticated_endpoint: "An action that changes data may be available without signing in.",
  idor_candidate: "Someone may be able to view or change records that belong to another user.",
  input_validation: "Data sent to this endpoint may not be checked before it is used.",
  sensitive_data_exposure: "Private information such as personal or account data may be returned to callers.",
  deprecated_endpoint: "An endpoint marked as outdated is still available and may lack newer protections.",
  unsafe_method: "Requests that change or delete data are allowed where they may not be expected.",
  security_headers: "Browsers are not told to apply standard protections against common web attacks.",
  cors: "Other websites may be allowed to read responses from this app in a visitor's browser.",
  error_disclosure: "Error messages reveal internal details that make attacks easier to plan.",
  method_exposure: "The app answers more request types than it needs to.",
  auth_enforcement: "A page or endpoint that should need sign-in answered without it.",
  cookie_flags: "Cookies are missing settings that keep them from being stolen or misused.",
  exposed_files: "Configuration or internal files can be downloaded by anyone.",
};

export const categoryPlain = (category: string): string | null => CATEGORY_PLAIN[category as SecurityCheckCategory] ?? null;

/** The words in front of an issue's headline. Severity stays the rank; this is how it reads. */
export const SEVERITY_WORD: Record<SecuritySeverity, string> = {
  critical: "Urgent",
  high: "Important",
  medium: "Worth fixing",
  low: "Minor",
  info: "For information",
};

/** Run modes, said by what they do to the app. */
export const MODE_LABEL: Record<"passive" | "safe_active" | "agentic", string> = {
  passive: "Safe review",
  safe_active: "Live check",
  agentic: "Guided live check",
};

export const MODE_HINT: Record<"passive" | "safe_active" | "agentic", string> = {
  passive: "Reads the API description only — sends no requests to the app",
  safe_active: "Sends a small number of approved, read-only test requests",
  agentic: "Sends test requests chosen step by step, within the approved scope",
};

export const categoryLabel = (category: string): string => CATEGORY_LABEL[category as SecurityCheckCategory] ?? category.replace(/_/g, " ");

export const SOURCE_LABEL: Record<SecuritySourceKind, string> = {
  manual: "Manual URL",
  catalog_api: "API catalog",
  catalog_spec_version: "Pinned spec version",
  application_environment: "Application environment",
};

export const AUTH_LABEL: Record<SecurityAuthKind, string> = {
  none: "No authentication",
  bearer: "Bearer token",
  basic: "Basic auth",
  api_key_header: "API key in a header",
  api_key_query: "API key in the query string",
};

export const CONFIDENCE_HINT: Record<SecurityConfidence, string> = {
  high: "The specification states it",
  medium: "Likely, worth a look",
  low: "A question only a request can answer",
};

/** `POST /orders`, or the words for a check about the target as a whole. */
export function EndpointLabel({ method, path, className }: { method: string | null; path: string | null; className?: string }) {
  if (!path) return <span className={cn("text-xs text-fg-subtle", className)}>whole target</span>;
  return (
    <span className={cn("font-mono text-xs", className)}>
      {method && <span className="text-fg-subtle">{method} </span>}
      <span className="text-muted-foreground">{path}</span>
    </span>
  );
}

export const when = (iso: string | null | undefined): string => (iso ? new Date(iso).toLocaleString() : "—");
export const day = (iso: string | null | undefined): string => (iso ? new Date(iso).toLocaleDateString() : "—");

/** Counts by severity as StatusMix segments, most severe first, critical and high kept apart by label. */
export function severitySegments(bySeverity: Partial<Record<SecuritySeverity, number>> | undefined) {
  return SEVERITIES.map((severity) => ({ status: SEVERITY_TONE[severity], label: severity, value: bySeverity?.[severity] ?? 0 }));
}

/** A label over a value, for the definition grids on detail screens. */
export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-[11px] text-fg-subtle">{label}</p>
      <div className="mt-0.5 min-w-0 text-[13px] text-foreground">{children}</div>
    </div>
  );
}

/** Text → the lines of it that hold something. For the path-pattern textareas. */
export const linesOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

// ---- Phase 6 — captured traffic and the repeater ---------------------------------------

/** What redaction leaves where a credential was. A header that reads this is not sent on replay. */
export const REDACTED = "[REDACTED]";

const httpTone = (status: number | null): Status => (status === null ? "neutral" : status >= 500 ? "error" : status >= 400 ? "warn" : status >= 300 ? "info" : "ok");

/** An HTTP status, coloured by class. No status means the request got no answer. */
export function HttpStatusPill({ status, className }: { status: number | null; className?: string }) {
  return (
    <StatusPill status={httpTone(status)} className={cn("w-[52px] justify-center font-mono tabular-nums", className)}>
      {status ?? "—"}
    </StatusPill>
  );
}

export const EXCHANGE_SOURCE_LABEL: Record<string, string> = { har: "captured", repeater: "sent" };

/** `1.2 kB`, for a response body. */
export const bytes = (n: number | null | undefined): string => (n == null ? "—" : n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} kB`);

// ---- Phase 7 — validation, gates, schedules ---------------------------------------------

export const VALIDATION_LABEL: Record<string, string> = {
  pending: "checking…",
  still_present: "still there",
  not_reproduced: "not reproduced",
  inconclusive: "inconclusive",
};

const VALIDATION_TONE: Record<string, Status> = { pending: "deploy", still_present: "warn", not_reproduced: "ok", inconclusive: "neutral" };

export function ValidationPill({ status, className }: { status: string; className?: string }) {
  return (
    <StatusPill status={VALIDATION_TONE[status] ?? "neutral"} className={cn("w-[104px] justify-center", className)}>
      {VALIDATION_LABEL[status] ?? status}
    </StatusPill>
  );
}

const GATE_TONE: Record<string, Status> = { pending: "deploy", passed: "ok", failed: "error", error: "warn" };
const GATE_LABEL: Record<string, string> = { pending: "running", passed: "passed", failed: "failed", error: "no verdict" };

export function GateStatusPill({ status, className }: { status: string; className?: string }) {
  return (
    <StatusPill status={GATE_TONE[status] ?? "neutral"} className={cn("w-[82px] justify-center", className)}>
      {GATE_LABEL[status] ?? status}
    </StatusPill>
  );
}

/** The schedules a person usually means, so nobody has to write cron for them. All UTC. */
export const SCHEDULE_PRESETS: Array<{ cron: string; label: string }> = [
  { cron: "0 2 * * *", label: "Every day at 02:00 UTC" },
  { cron: "0 2 * * 1-5", label: "Weekdays at 02:00 UTC" },
  { cron: "0 2 * * 1", label: "Every Monday at 02:00 UTC" },
  { cron: "0 */6 * * *", label: "Every 6 hours" },
  { cron: "0 * * * *", label: "Every hour" },
];

export const scheduleLabel = (cron: string): string => SCHEDULE_PRESETS.find((p) => p.cron === cron)?.label ?? cron;

/** The most requests a set of checks sends: some checks ask more than once. */
export function plannedRequests(checks: Array<{ category: string }>, scanners: Array<{ category: string; maxRequests: number }> | undefined): number {
  const byCategory = new Map((scanners ?? []).map((s) => [s.category, s.maxRequests]));
  return checks.reduce((n, c) => n + (byCategory.get(c.category) ?? 1), 0);
}

/**
 * Width of every security dialog: half the screen, never narrower than a form needs. The `sm:` prefix
 * is required — the dialog primitive sets `sm:max-w-sm`, which a bare `max-w-*` does not override.
 */
export const SECURITY_DIALOG_WIDE =
  "max-h-[90vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-[min(72rem,92vw)]";
