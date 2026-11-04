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
  open: "open",
  accepted: "accepted",
  fixed: "fixed",
  false_positive: "false positive",
  risk_accepted: "risk accepted",
};

/** What each decision means, for the person about to make it. */
export const FINDING_STATUS_HINT: Record<SecurityFindingStatus, string> = {
  open: "Not looked at yet",
  accepted: "Real, and to be fixed",
  fixed: "Fixed — a later run that sees it again reopens it",
  false_positive: "Not an issue",
  risk_accepted: "Real, and deliberately left as is",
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
    <StatusPill status={FINDING_STATUS_TONE[status]} className={cn("w-[92px] justify-center", className)}>
      {FINDING_STATUS_LABEL[status]}
    </StatusPill>
  );
}

const APPROVAL_TONE: Record<SecurityApprovalStatus, Status> = { draft: "warn", approved: "ok", archived: "neutral" };

export function ApprovalPill({ status, className }: { status: SecurityApprovalStatus; className?: string }) {
  return (
    <StatusPill status={APPROVAL_TONE[status]} className={cn("w-[74px] justify-center", className)}>
      {status}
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
  missing_auth_declaration: "Missing auth declaration",
  risky_unauthenticated_endpoint: "Unauthenticated state change",
  idor_candidate: "IDOR candidate",
  input_validation: "Input validation",
  sensitive_data_exposure: "Sensitive data exposure",
  deprecated_endpoint: "Deprecated endpoint",
  unsafe_method: "Unsafe method",
  security_headers: "Security headers",
  cors: "CORS policy",
  error_disclosure: "Error disclosure",
  method_exposure: "Method exposure",
  auth_enforcement: "Authentication not enforced",
  cookie_flags: "Cookie flags",
  exposed_files: "Exposed configuration files",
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
