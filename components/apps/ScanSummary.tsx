"use client";

// PLAN_11 R2 §12/§42 — how security findings are rendered everywhere they appear.
//
// Deliberately the same shape as TestSummary: a badge for a row, a panel for a
// build. And the same rule about silence — a build with no scan says "not
// scanned" rather than showing a green tick over something nobody looked at.
// "Clean" and "unexamined" are different facts and must never render alike.

import { CheckCircle2, ShieldAlert, ShieldCheck, ShieldQuestion } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ScanFinding, ScanRollUp, ScanRun, ScanSeverity } from "@/lib/api/endpoints/pipelines";
import { cn } from "@/lib/utils";

const SEVERITY_TONE: Record<ScanSeverity, string> = {
  critical: "text-destructive",
  high: "text-destructive",
  medium: "text-amber-500",
  low: "text-muted-foreground",
};

export const worstSeverity = (summary: ScanRollUp): ScanSeverity | null =>
  summary.critical > 0 ? "critical" : summary.high > 0 ? "high" : summary.medium > 0 ? "medium" : summary.low > 0 ? "low" : null;

/** One-line verdict for a table row or a release card. */
export function ScanSummaryBadge({ summary }: { summary: ScanRollUp | null }) {
  if (!summary || summary.scans === 0) {
    return (
      <Badge variant="outline" className="border-border/60 text-muted-foreground">
        <ShieldQuestion className="mr-1 h-3 w-3" />
        not scanned
      </Badge>
    );
  }
  const worst = worstSeverity(summary);
  if (!worst) {
    return (
      <Badge variant="outline" className="border-emerald-500 text-emerald-500">
        <ShieldCheck className="mr-1 h-3 w-3" />
        no findings
      </Badge>
    );
  }
  const count = summary[worst];
  return (
    <Badge
      variant="outline"
      className={cn(
        worst === "critical" || worst === "high"
          ? "border-destructive text-destructive"
          : worst === "medium"
            ? "border-amber-500 text-amber-500"
            : "border-border/60 text-muted-foreground",
      )}
    >
      <ShieldAlert className="mr-1 h-3 w-3" />
      {count} {worst}
    </Badge>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="space-y-0.5">
      <div className={cn("text-lg font-semibold tabular-nums", value > 0 ? tone : "text-muted-foreground")}>{value}</div>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
    </div>
  );
}

function FindingRow({ finding }: { finding: ScanFinding }) {
  const where = finding.package ? `${finding.package}${finding.version ? ` ${finding.version}` : ""}` : finding.target;
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-2 py-1.5 text-[11px]">
      <span className={cn("font-medium uppercase", SEVERITY_TONE[finding.severity])}>{finding.severity}</span>
      <span className="font-mono">{finding.id}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{where}</span>
      {finding.fixedVersion ? (
        <span className="shrink-0 text-emerald-500">fixed in {finding.fixedVersion}</span>
      ) : (
        <span className="shrink-0 text-muted-foreground">no fix yet</span>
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
        Nothing scanned. Add a <span className="font-mono">scan</span> step to check dependencies, secrets or the
        image it builds.
      </p>
    );
  }

  const findings = runs.flatMap((run) => run.findings);

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <ScanSummaryBadge summary={summary} />
        <span className="text-muted-foreground">
          {summary.scans} scan{summary.scans === 1 ? "" : "s"}
          {summary.unknown > 0 ? ` · ${summary.unknown} unclassified` : ""}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-3 rounded-lg border border-border/60 p-3">
        <Count label="Critical" value={summary.critical} tone="text-destructive" />
        <Count label="High" value={summary.high} tone="text-destructive" />
        <Count label="Medium" value={summary.medium} tone="text-amber-500" />
        <Count label="Low" value={summary.low} tone="text-muted-foreground" />
      </div>

      <div className="space-y-1">
        {runs.map((run) => (
          <div key={run.id} className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <Badge variant="outline" className="border-border/60 text-[10px] text-muted-foreground">
              {run.kind}
            </Badge>
            <span className="min-w-0 flex-1 truncate font-mono">{run.target}</span>
            <span>{run.failOn === "none" ? "advisory" : `fails at ${run.failOn}`}</span>
          </div>
        ))}
      </div>

      {findings.length === 0 ? (
        <p className="flex items-center gap-1.5 text-xs text-emerald-500">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Nothing found at the severities this build looked for.
        </p>
      ) : (
        <div className="divide-y divide-border/40 rounded-lg border border-border/60">
          {findings.slice(0, 12).map((finding, i) => (
            <FindingRow key={`${finding.id}-${finding.target}-${i}`} finding={finding} />
          ))}
          {findings.length > 12 && (
            <div className="px-2 py-1.5 text-[11px] text-muted-foreground">and {findings.length - 12} more</div>
          )}
        </div>
      )}
    </div>
  );
}
