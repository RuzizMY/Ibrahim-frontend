"use client";

// PLAN_6 A2 §13 — the deploy timeline. Built once and reused by the app overview,
// the deployments page and (in A8) the notification detail.
//
// It renders the derived §33 phase, not `deployments.status`: the phase is a
// projection over the event stream, so a build that is packaging reads as
// "Packaging" even though the deployment row does not exist yet.

import {
  Check,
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
import { StatusPill, type Status } from "@/components/ops";
import { cn } from "@/lib/utils";
import { CommitLine } from "./CommitLine";
import type {
  AppDeployEvent,
  AppEventPhase,
  TimelineAttempt,
} from "@/lib/api/endpoints/applications";

export const PHASE_META: Record<AppEventPhase, { label: string; icon: LucideIcon; tone: Status }> = {
  pending: { label: "waiting", icon: Clock, tone: "neutral" },
  queued: { label: "queued", icon: Clock, tone: "neutral" },
  building: { label: "building", icon: Loader2, tone: "deploy" },
  testing: { label: "testing", icon: Loader2, tone: "deploy" },
  packaging: { label: "packaging", icon: Package, tone: "deploy" },
  deploying: { label: "deploying", icon: Rocket, tone: "deploy" },
  health_check: { label: "health check", icon: Stethoscope, tone: "deploy" },
  // how ONE attempt ended — never "live": an attempt that finished last month
  // finished too. Whether it is still being served is the deployment list's
  // question (newest healthy per environment), and green is kept for that answer.
  success: { label: "deployed", icon: Check, tone: "neutral" },
  failed: { label: "failed", icon: X, tone: "error" },
  canceled: { label: "canceled", icon: TriangleAlert, tone: "neutral" },
  rolled_back: { label: "rolled back", icon: Undo2, tone: "neutral" },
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
  return (
    <StatusPill status={meta.tone} className={className}>
      {meta.label}
    </StatusPill>
  );
}

function EventRow({ event, last }: { event: AppDeployEvent; last: boolean }) {
  const failed = event.status === "failed";
  const running = event.status === "running";
  const dur = duration(event.durationMs);

  return (
    <div className="relative flex gap-3 pb-3.5 last:pb-0">
      {/* rail */}
      {!last && <span className="absolute left-[5px] top-4 h-full w-px bg-border" />}
      <span
        className={cn(
          "relative z-10 mt-[5px] flex size-[11px] shrink-0 items-center justify-center rounded-full border-2 bg-elev-2",
          failed
            ? "border-error"
            : running
              ? "border-deploy"
              : event.status === "skipped"
                ? "border-fg-subtle/40"
                : "border-ok"
        )}
      >
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className={cn("text-[13px]", failed ? "text-error" : "text-foreground")}>{labelFor(event)}</span>
          {dur && <span className="tabular-nums text-[11px] text-fg-subtle">{dur}</span>}
          <span className="ml-auto tabular-nums text-[11px] text-fg-subtle">{clockTime(event.at)}</span>
        </div>
        {(typeof event.data?.sha === "string" || typeof event.data?.branch === "string") && (
          <CommitLine
            branch={typeof event.data?.branch === "string" ? event.data.branch : null}
            sha={typeof event.data?.sha === "string" ? event.data.sha : null}
          />
        )}
      </div>
    </div>
  );
}

export function DeployTimeline({
  attempts,
  emptyText = "Nothing has been deployed yet.",
  max = 3,
  labelLatest = true,
}: {
  attempts: TimelineAttempt[];
  emptyText?: string;
  max?: number;
  /** false on a page about one attempt: the first is dated like the rest */
  labelLatest?: boolean;
}) {
  if (attempts.length === 0) {
    return <p className="py-6 text-center text-[13px] text-fg-subtle">{emptyText}</p>;
  }

  return (
    <div className="space-y-4">
      {attempts.slice(0, max).map((attempt, i) => {
        const total =
          attempt.finishedAt != null
            ? new Date(attempt.finishedAt).getTime() - new Date(attempt.startedAt).getTime()
            : null;
        return (
          <div key={attempt.runId ?? attempt.deploymentId ?? attempt.startedAt} className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <PhaseBadge phase={attempt.phase} />
              <span className="tabular-nums text-[11px] text-fg-subtle">
                {i === 0 && labelLatest ? "Latest attempt" : new Date(attempt.startedAt).toLocaleString()}
              </span>
              {total != null && (
                <span className="ml-auto tabular-nums text-[11px] text-fg-subtle">{duration(total)} total</span>
              )}
            </div>
            <div className="rounded-lg border border-border bg-elev-2 p-3.5">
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
