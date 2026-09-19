"use client";

// PLAN_11 R2 §12/§42 — how security findings are rendered everywhere they appear.
//
// Deliberately the same shape as TestSummary: a badge for a row, a panel for a
// build. And the same rule about silence — a build with no scan says "not
// scanned" rather than showing a green tick over something nobody looked at.
// "Clean" and "unexamined" are different facts and must never render alike.

import { CheckCircle2 } from "lucide-react";
import { Pill, StatusPill, type Status } from "@/components/ops";
import type { ScanFinding, ScanRollUp, ScanRun, ScanSeverity } from "@/lib/api/endpoints/pipelines";
import { cn } from "@/lib/utils";

const SEVERITY_STATUS: Record<ScanSeverity, Status> = {
  critical: "error",
  high: "error",
  medium: "warn",
  low: "neutral",
};

const SEVERITY_TEXT: Record<ScanSeverity, string> = {
  critical: "text-error",
  high: "text-error",
  medium: "text-warn",
  low: "text-fg-subtle",
};

export const worstSeverity = (summary: ScanRollUp): ScanSeverity | null =>
  summary.critical > 0 ? "critical" : summary.high > 0 ? "high" : summary.medium > 0 ? "medium" : summary.low > 0 ? "low" : null;

/** One-line verdict for a table row or a release card. */
export function ScanSummaryBadge({ summary }: { summary: ScanRollUp | null }) {
  if (!summary || summary.scans === 0) {
    return <StatusPill status="neutral">not scanned</StatusPill>;
  }
  const worst = worstSeverity(summary);
  if (!worst) {
    return <StatusPill status="ok">no findings</StatusPill>;
  }
  const count = summary[worst];
  return (
    <StatusPill status={SEVERITY_STATUS[worst]} className="tabular-nums">
      {count} {worst}
    </StatusPill>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="space-y-0.5">
      <div className={cn("text-2xl font-semibold tracking-tight tabular-nums", value > 0 ? tone : "text-fg-subtle")}>
        {value}
      </div>
      <div className="text-[11px] text-fg-subtle">{label}</div>
    </div>
  );
}

function FindingRow({ finding }: { finding: ScanFinding }) {
  const where = finding.package ? `${finding.package}${finding.version ? ` ${finding.version}` : ""}` : finding.target;
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-2.5 py-1.5 text-[11px]">
      <span className={cn("w-14 shrink-0 font-medium", SEVERITY_TEXT[finding.severity])}>{finding.severity}</span>
      <span className="tabular-nums text-foreground">{finding.id}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{where}</span>
      {finding.fixedVersion ? (
        <span className="shrink-0 tabular-nums text-ok">fixed in {finding.fixedVersion}</span>
      ) : (
        <span className="shrink-0 text-fg-subtle">no fix yet</span>
      )}
    </div>
  );
}

/**
 * The build's security panel: the counts, then the findings themselves. Which
 * severity failed the build is shown per scan, because "3 high" means something
 * different on a step gating at `critical` than on one gating at `high`.
 */
export function ScanResultsPanel({
  summary,
  runs,
  className,
}: {
  summary: ScanRollUp | null;
  runs: ScanRun[];
  className?: string;
}) {
  if (!summary || summary.scans === 0) {
    return (
      <p className={cn("text-xs text-muted-foreground", className)}>
        Nothing scanned. Add a <code className="font-mono text-foreground">scan</code> step to check dependencies,
        secrets or the image it builds.
      </p>
    );
  }

  const findings = runs.flatMap((run) => run.findings);

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <ScanSummaryBadge summary={summary} />
        <span className="tabular-nums text-[11px] text-fg-subtle">
          {summary.scans} scan{summary.scans === 1 ? "" : "s"}
          {summary.unknown > 0 ? ` · ${summary.unknown} unclassified` : ""}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-3 rounded-lg border border-border bg-elev-2 p-3.5">
        <Count label="Critical" value={summary.critical} tone="text-error" />
        <Count label="High" value={summary.high} tone="text-error" />
        <Count label="Medium" value={summary.medium} tone="text-warn" />
        <Count label="Low" value={summary.low} tone="text-foreground" />
      </div>

      <div className="space-y-1">
        {runs.map((run) => (
          <div key={run.id} className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <Pill className="px-2 py-0 text-[11px]">{run.kind}</Pill>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{run.target}</span>
            <span>{run.failOn === "none" ? "advisory" : `fails at ${run.failOn}`}</span>
          </div>
        ))}
      </div>

      {findings.length === 0 ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CheckCircle2 className="size-3.5 text-ok" />
          Nothing found at the severities this build looked for.
        </p>
      ) : (
        <div className="divide-y divide-border rounded-lg border border-border bg-elev-2">
          {findings.slice(0, 12).map((finding, i) => (
            <FindingRow key={`${finding.id}-${finding.target}-${i}`} finding={finding} />
          ))}
          {findings.length > 12 && (
            <div className="px-2.5 py-1.5 tabular-nums text-[11px] text-fg-subtle">and {findings.length - 12} more</div>
          )}
        </div>
      )}
    </div>
  );
}
