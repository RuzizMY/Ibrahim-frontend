"use client";

// PLAN_11 R3 §27 — the canary progress strip.
//
// Built entirely from timeline events the deployment already emits, so it needs
// no extra request and no second source of truth about what happened.
//
// The important thing this fixes: the UI used to render a weight the cluster was
// not honouring. `TrafficShifted` now carries `honored`, and an approximation is
// labelled as one — "2 of 5 instances", not "40% of traffic". A number we cannot
// back is worse than no number.

import { Activity, ShieldQuestion, TriangleAlert } from "lucide-react";
import { StatusPill } from "@/components/ops";
import type { AppDeployEvent } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

interface Check {
  name: string;
  value: number | null;
  limit: number | null;
  ok: boolean;
}

interface CanaryStep {
  weightPct: number;
  honored: boolean;
  detail: string;
  at: string;
  analysis: {
    outcome: "pass" | "fail" | "inconclusive";
    checks: Check[];
    samples: number;
    source: string;
    /** docs/ANALYTICS.md R5 — real users of this release vs the other versions in the same hold */
    rum: {
      outcome: "pass" | "fail" | "inconclusive";
      reason: string;
      checks: Check[];
      sessions: number;
      stableSessions: number;
    } | null;
  } | null;
}

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * Pair each `TrafficShifted` with the `CanaryAnalysis` that judged the hold it
 * started. They arrive as separate events because they happen at separate times:
 * the weight moves, then the window is judged.
 */
export function canarySteps(events: AppDeployEvent[]): CanaryStep[] {
  const steps: CanaryStep[] = [];
  for (const event of events) {
    const data = (event.data ?? {}) as Record<string, unknown>;
    if (event.type === "TrafficShifted") {
      steps.push({
        weightPct: num(data.weightPct) ?? 0,
        honored: data.honored === true,
        detail: typeof data.detail === "string" ? data.detail : "",
        at: event.at,
        analysis: null,
      });
      continue;
    }
    if (event.type === "CanaryAnalysis" && steps.length > 0) {
      const outcome = data.outcome;
      const rum = (data.rum ?? null) as Record<string, unknown> | null;
      steps[steps.length - 1]!.analysis = {
        outcome: outcome === "pass" || outcome === "fail" ? outcome : "inconclusive",
        checks: Array.isArray(data.checks) ? (data.checks as Check[]) : [],
        samples: num(data.samples) ?? 0,
        source: typeof data.source === "string" ? data.source : "none",
        rum: rum
          ? {
              outcome: rum.outcome === "pass" || rum.outcome === "fail" ? rum.outcome : "inconclusive",
              reason: typeof rum.reason === "string" ? rum.reason : "",
              checks: Array.isArray(rum.checks) ? (rum.checks as Check[]) : [],
              sessions: num(rum.sessions) ?? 0,
              stableSessions: num(rum.stableSessions) ?? 0,
            }
          : null,
      };
    }
  }
  return steps;
}

function OutcomeBadge({ outcome }: { outcome: CanaryStep["analysis"] extends null ? never : "pass" | "fail" | "inconclusive" }) {
  if (outcome === "pass") {
    return (
      <StatusPill status="ok" className="gap-1">
        <Activity className="size-3" />
        healthy
      </StatusPill>
    );
  }
  if (outcome === "fail") {
    return (
      <StatusPill status="error" className="gap-1">
        <TriangleAlert className="size-3" />
        rolled back
      </StatusPill>
    );
  }
  return (
    <StatusPill status="warn" className="gap-1">
      <ShieldQuestion className="size-3" />
      inconclusive
    </StatusPill>
  );
}

export function CanaryStrip({ events, className }: { events: AppDeployEvent[]; className?: string }) {
  const steps = canarySteps(events);
  if (steps.length === 0) return null;

  return (
    <div className={cn("space-y-2 rounded-lg border border-border bg-card p-3", className)}>
      <div className="flex items-center gap-2">
        <p className="text-xs font-medium text-foreground">Canary</p>
        <span className="tabular-nums text-[11px] text-fg-subtle">
          {steps.length} step{steps.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* the weight bar. A weight the cluster is genuinely honouring is solid;
          an approximation is hatched, so the difference is visible at a glance */}
      <div className="flex h-1.5 overflow-hidden rounded-full bg-elev-3">
        {(() => {
          const last = steps[steps.length - 1]!;
          return (
            <div
              className={cn(
                "h-full rounded-full text-card/40 transition-[width,background-color] duration-700 ease-out-expo",
                last.analysis?.outcome === "fail" ? "bg-error" : last.weightPct >= 100 ? "bg-ok" : "bg-deploy",
              )}
              style={{
                width: `${Math.min(100, Math.max(0, last.weightPct))}%`,
                ...(last.honored
                  ? {}
                  : {
                      backgroundImage:
                        "repeating-linear-gradient(45deg, currentColor 0 4px, transparent 4px 8px)",
                    }),
              }}
            />
          );
        })()}
      </div>

      <div className="space-y-1.5">
        {steps.map((step, i) => (
          <div key={`${step.at}-${i}`} className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
              <span className="font-medium tabular-nums text-foreground">{step.weightPct}%</span>
              {step.honored ? (
                <span className="text-fg-subtle">of traffic</span>
              ) : (
                // never claim a share of requests the cluster is not splitting
                <span className="text-warn">approximate — {step.detail || "by instance count"}</span>
              )}
              {step.analysis && <OutcomeBadge outcome={step.analysis.outcome} />}
              {step.analysis && (
                <span className="tabular-nums text-fg-subtle">
                  {step.analysis.samples} req ({step.analysis.source})
                </span>
              )}
              <span className="ml-auto tabular-nums text-fg-subtle">
                {new Date(step.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
            {step.analysis && step.analysis.checks.length > 0 && (
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 pl-1 text-[11px] text-fg-subtle">
                {step.analysis.checks.map((check) => (
                  <span key={check.name} className={cn(!check.ok && "text-error")}>
                    {check.name} <span className="tabular-nums">{check.value ?? "—"}</span>
                    <span className="tabular-nums text-fg-subtle/60"> / {check.limit ?? "—"}</span>
                  </span>
                ))}
              </div>
            )}
            {step.analysis?.rum && (
              // real users can only fail a step; inconclusive is said, never held on
              <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 pl-1 text-[11px] text-fg-subtle">
                <span className={cn(step.analysis.rum.outcome === "fail" && "text-error")}>
                  real users:{" "}
                  {step.analysis.rum.outcome === "inconclusive"
                    ? `not judged — ${step.analysis.rum.reason}`
                    : `${step.analysis.rum.sessions} sessions on this release, ${step.analysis.rum.stableSessions} on others`}
                </span>
                {step.analysis.rum.checks.map((check) => (
                  <span key={check.name} className={cn(!check.ok && "text-error")}>
                    {check.name} <span className="tabular-nums">{check.value ?? "—"}</span>
                    <span className="tabular-nums text-fg-subtle/60"> / {check.limit ?? "—"}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
