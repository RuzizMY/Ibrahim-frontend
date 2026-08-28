"use client";

// PLAN_11 R5 §38 — what a proposed pipeline changes, before it changes it.
//
// Extracted from the A7 template-switch dialog so the wizard's model proposal is
// reviewed in exactly the same shape: nobody should have to learn a second way
// of reading "these jobs and steps are about to appear".

import type { PipelineDiff } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

const isEmpty = (diff: PipelineDiff): boolean =>
  diff.addedJobs.length === 0 &&
  diff.removedJobs.length === 0 &&
  diff.addedSteps.length === 0 &&
  diff.removedSteps.length === 0;

export function PipelineDiffList({
  diff,
  emptyText = "The pipeline itself is unchanged.",
  limit = 8,
  className,
}: {
  diff: PipelineDiff;
  emptyText?: string;
  limit?: number;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1 rounded-lg border border-border/60 bg-muted/30 p-3 text-xs", className)}>
      {diff.addedJobs.map((job) => (
        <p key={`add-${job}`} className="text-emerald-500">
          + job {job}
        </p>
      ))}
      {diff.removedJobs.map((job) => (
        <p key={`del-${job}`} className="text-destructive">
          − job {job}
        </p>
      ))}
      {diff.addedSteps.slice(0, limit).map((step) => (
        <p key={`add-step-${step.job}-${step.step}`} className="text-muted-foreground">
          + {step.step} <span className="opacity-60">in {step.job}</span>
        </p>
      ))}
      {diff.removedSteps.slice(0, limit).map((step) => (
        <p key={`del-step-${step.job}-${step.step}`} className="text-muted-foreground">
          − {step.step} <span className="opacity-60">in {step.job}</span>
        </p>
      ))}
      {isEmpty(diff) && <p className="text-muted-foreground">{emptyText}</p>}
    </div>
  );
}
