"use client";

// PLAN_6 A2 §13 — the deploy timeline. Built once and reused by the app overview,
// the deployments page and (in A8) the notification detail.
//
// It renders the derived §33 phase, not `deployments.status`: the phase is a
// projection over the event stream, so a build that is packaging reads as
// "Packaging" even though the deployment row does not exist yet.

import {
  Check,
  CircleDot,
  Clock,
  Loader2,
  Package,
  Rocket,
  Stethoscope,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { CanaryStrip } from "@/components/apps/CanaryStrip";
import { cn } from "@/lib/utils";
import type {
  AppDeployEvent,
  AppEventPhase,
  TimelineAttempt,
} from "@/lib/api/endpoints/applications";

export const PHASE_META: Record<AppEventPhase, { label: string; icon: LucideIcon; tone: string }> = {
  pending: { label: "Waiting", icon: Clock, tone: "text-muted-foreground" },
  queued: { label: "Queued", icon: Clock, tone: "text-muted-foreground" },
  building: { label: "Building", icon: Loader2, tone: "text-amber-500" },
  testing: { label: "Testing", icon: Loader2, tone: "text-amber-500" },
  packaging: { label: "Packaging", icon: Package, tone: "text-amber-500" },
  deploying: { label: "Deploying", icon: Rocket, tone: "text-amber-500" },
  health_check: { label: "Health check", icon: Stethoscope, tone: "text-amber-500" },
  success: { label: "Live", icon: Check, tone: "text-emerald-500" },
  failed: { label: "Failed", icon: X, tone: "text-destructive" },
  canceled: { label: "Canceled", icon: TriangleAlert, tone: "text-muted-foreground" },
  rolled_back: { label: "Rolled back", icon: Undo2, tone: "text-muted-foreground" },
};

const IN_FLIGHT: AppEventPhase[] = ["queued", "building", "testing", "packaging", "deploying", "health_check"];

export const isInFlight = (phase: AppEventPhase): boolean => IN_FLIGHT.includes(phase);

function duration(ms: number | null): string | null {
  if (ms == null) return null;
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/** Row label: the event's own message, falling back to a readable type. */
function labelFor(event: AppDeployEvent): string {
  if (event.message) return event.message;
  return event.type.replace(/^Step(Failed)?:/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
}

export function PhaseBadge({ phase, className }: { phase: AppEventPhase; className?: string }) {
  const meta = PHASE_META[phase] ?? PHASE_META.pending;
  const Icon = meta.icon;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs", meta.tone, className)}>
      <Icon className={cn("h-3.5 w-3.5", isInFlight(phase) && meta.icon === Loader2 && "animate-spin")} />
      {meta.label}
    </span>
  );
}

function EventRow({ event, last }: { event: AppDeployEvent; last: boolean }) {
  const failed = event.status === "failed";
  const running = event.status === "running";
  const dur = duration(event.durationMs);

  return (
    <div className="relative flex gap-3 pb-4 last:pb-0">
      {/* rail */}
      {!last && <span className="absolute left-[7px] top-5 h-full w-px bg-border" />}
      <span
        className={cn(
          "relative z-10 mt-1 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border-2 bg-background",
          failed
            ? "border-destructive"
            : running
              ? "border-amber-500"
              : event.status === "skipped"
                ? "border-muted-foreground/40"
                : "border-emerald-500"
        )}
      >
        {running && <CircleDot className="h-2 w-2 animate-pulse text-amber-500" />}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className={cn("text-sm", failed && "text-destructive")}>{labelFor(event)}</span>
          {dur && <span className="text-xs text-muted-foreground">{dur}</span>}
          <span className="ml-auto text-xs text-muted-foreground/70">{clockTime(event.at)}</span>
        </div>
        {typeof event.data?.sha === "string" && (
          <div className="font-mono text-xs text-muted-foreground">{String(event.data.sha).slice(0, 7)}</div>
        )}
      </div>
    </div>
  );
}

export function DeployTimeline({
  attempts,
  emptyText = "Nothing has been deployed yet.",
  max = 3,
}: {
  attempts: TimelineAttempt[];
  emptyText?: string;
  max?: number;
}) {
  if (attempts.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }

  return (
    <div className="space-y-5">
      {attempts.slice(0, max).map((attempt, i) => {
        const meta = PHASE_META[attempt.phase] ?? PHASE_META.pending;
        const total =
          attempt.finishedAt != null
            ? new Date(attempt.finishedAt).getTime() - new Date(attempt.startedAt).getTime()
            : null;
        return (
          <div key={attempt.runId ?? attempt.deploymentId ?? attempt.startedAt} className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <PhaseBadge phase={attempt.phase} />
              <span className="text-xs text-muted-foreground">
                {i === 0 ? "Latest attempt" : new Date(attempt.startedAt).toLocaleString()}
              </span>
              {total != null && (
                <span className="ml-auto text-xs text-muted-foreground">{duration(total)} total</span>
              )}
            </div>
            <div className={cn("rounded-xl border p-4", meta.tone.includes("destructive") && "border-destructive/40")}>
              {attempt.events.map((event, idx) => (
                <EventRow key={event.id} event={event} last={idx === attempt.events.length - 1} />
              ))}
              {/* PLAN_11 R3 §27 — renders itself only for a canary attempt, and
                  only from events this attempt already carries */}
              <CanaryStrip events={attempt.events} className="mt-3" />
            </div>
          </div>
        );
      })}
    </div>
  );
}
