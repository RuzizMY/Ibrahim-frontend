"use client";

// The segmented stage bar: one segment per step of the build that shipped a
// deployment, so "how far did it get" reads at a glance in a lane card and in a
// history row alike. A deployment with no build behind it (a rollback, a manual
// version) still has a rollout of its own — queue, roll out, verify — and draws
// those three instead of an empty bar that would read as "nothing happened".

import type { Deployment, DeploymentStage } from "@/lib/api/endpoints/deployments";
import type { DeploymentStatus } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** Past this many steps the bar groups by job; forty hairline segments say nothing. */
const MAX_SEGMENTS = 12;

type Seg = { label: string; state: "done" | "running" | "failed" | "queued" | "skipped" };

const SEG_STATE: Record<string, Seg["state"]> = {
  success: "done",
  running: "running",
  error: "failed",
  failed: "failed",
  queued: "queued",
  canceled: "skipped",
  skipped: "skipped",
};

/** The rollout a build-less deployment still goes through, by its status. */
const SYNTHETIC: Record<DeploymentStatus, Seg["state"][]> = {
  pending: ["running", "queued", "queued"],
  in_progress: ["done", "running", "queued"],
  healthy: ["done", "done", "done"],
  unhealthy: ["done", "done", "failed"],
  failed: ["done", "failed", "skipped"],
  rolled_back: ["done", "done", "skipped"],
};
const SYNTHETIC_LABELS = ["Queue", "Roll out", "Verify"];

function groupByJob(stages: DeploymentStage[]): Seg[] {
  const order: string[] = [];
  const byJob = new Map<string, Seg["state"][]>();
  for (const s of stages) {
    if (!byJob.has(s.job)) {
      byJob.set(s.job, []);
      order.push(s.job);
    }
    byJob.get(s.job)!.push(SEG_STATE[s.status] ?? "queued");
  }
  return order.map((job) => {
    const states = byJob.get(job)!;
    const state: Seg["state"] = states.includes("failed")
      ? "failed"
      : states.includes("running")
        ? "running"
        : states.every((s) => s === "done")
          ? "done"
          : states.every((s) => s === "skipped")
            ? "skipped"
            : states.some((s) => s === "done")
              ? "running"
              : "queued";
    return { label: job, state };
  });
}

export function segmentsOf(d: Deployment): Seg[] {
  const stages = d.stages ?? [];
  if (stages.length === 0) {
    return SYNTHETIC[d.status].map((state, i) => ({ label: SYNTHETIC_LABELS[i], state }));
  }
  if (stages.length > MAX_SEGMENTS) return groupByJob(stages);
  return stages.map((s) => ({ label: s.name, state: SEG_STATE[s.status] ?? "queued" }));
}

export interface StageSummary {
  passed: number;
  total: number;
  failedAt: string | null;
  runningAt: string | null;
  /** one sentence for screen readers and the hover title */
  sentence: string;
}

export function summarize(segs: Seg[]): StageSummary {
  const passed = segs.filter((s) => s.state === "done").length;
  const total = segs.length;
  const failedAt = segs.find((s) => s.state === "failed")?.label ?? null;
  const runningAt = segs.find((s) => s.state === "running")?.label ?? null;
  const tail = `${passed} of ${total} stages passed`;
  const sentence = failedAt
    ? `Failed at ${failedAt}, ${tail}`
    : runningAt
      ? `Running ${runningAt}, ${tail}`
      : passed === total
        ? `Rollout complete, ${tail}`
        : tail;
  return { passed, total, failedAt, runningAt, sentence };
}

export function StageBar({ segments, className }: { segments: Seg[]; className?: string }) {
  const { sentence } = summarize(segments);
  return (
    <span
      role="img"
      aria-label={sentence}
      title={segments.map((s) => `${s.label}: ${s.state}`).join("\n")}
      className={cn("grid h-1.5 min-w-16 flex-1 gap-1", className)}
      style={{ gridTemplateColumns: `repeat(${segments.length}, minmax(0, 1fr))` }}
    >
      {segments.map((s, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={cn(
            "relative overflow-hidden rounded-full",
            s.state === "done" && "bg-ok",
            s.state === "failed" && "bg-error",
            s.state === "running" && "bg-deploy/25",
            s.state === "queued" && "bg-muted",
            s.state === "skipped" && "bg-muted-foreground/25",
          )}
        >
          {s.state === "running" && <span className="absolute inset-y-0 left-0 w-3/5 animate-pulse rounded-full bg-deploy" />}
        </span>
      ))}
    </span>
  );
}
