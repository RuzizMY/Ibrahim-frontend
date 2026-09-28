"use client";

// WORKFLOW_DAG W6 — interval coverage.
//
// The view a run list cannot give. A list ordered by start time shows a re-run
// and its original next to each other and shows a MISSING day as nothing at all;
// this shows one cell per window the schedule should have produced, so "did last
// week actually load" is answerable at a glance and a gap is visible as a gap.

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, Loader2 } from "lucide-react";
import { StatusDot, StatusPill } from "@/components/ops";
import { cn } from "@/lib/utils";
import { useWorkflowIntervals } from "@/hooks/api/useWorkflows";
import type { IntervalCell } from "@/lib/api/endpoints/workflows";

const RANGES = [
  { label: "7d", days: 7 },
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
];

const CELL_STYLE: Record<IntervalCell["status"], string> = {
  success: "bg-ok/70 hover:bg-ok",
  error: "bg-error/70 hover:bg-error",
  running: "bg-deploy/70 hover:bg-deploy animate-pulse",
  queued: "bg-info/50 hover:bg-info/70",
  skipped: "bg-fg-subtle/30 hover:bg-fg-subtle/50",
  canceled: "bg-fg-subtle/20 hover:bg-fg-subtle/40",
  // the whole point of the view: an interval nobody ran is not blank, it is RED
  // in a different way from a failure — nothing was even attempted
  missing: "bg-warn/12 border border-dashed border-warn/70 hover:bg-warn/25",
};

/** Legend under the grid — the three states anybody opens this view to find. */
const LEGEND: { status: "ok" | "error" | "warn"; label: string }[] = [
  { status: "ok", label: "ran" },
  { status: "error", label: "failed" },
  { status: "warn", label: "never ran" },
];

export function IntervalCoverage({ workflowId }: { workflowId: string }) {
  const [days, setDays] = useState(7);
  const { from, to } = useMemo(() => {
    const end = new Date();
    const start = new Date(end.getTime() - days * 86_400_000);
    return { from: start.toISOString(), to: end.toISOString() };
  }, [days]);

  const q = useWorkflowIntervals(workflowId, from, to);
  const items = q.data?.items ?? [];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDays className="size-3.5 text-fg-subtle" />
          <span className="text-xs font-medium text-foreground">Interval coverage</span>
          {q.data && q.data.missing > 0 && <StatusPill status="warn">{q.data.missing} never ran</StatusPill>}
        </div>
        <div className="flex items-center gap-1">
          {RANGES.map((r) => (
            <button
              key={r.label}
              type="button"
              aria-pressed={days === r.days}
              className={cn(
                "rounded-md px-2 py-1 tabular-nums text-[11px] transition-colors duration-200",
                days === r.days ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
              )}
              onClick={() => setDays(r.days)}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {q.isLoading ? (
        <div className="flex items-center gap-2 py-3 text-xs text-fg-subtle">
          <Loader2 className="size-3.5 animate-spin" /> Loading windows…
        </div>
      ) : items.length === 0 ? (
        <p className="py-3 text-xs text-muted-foreground">
          This workflow has no schedule, so it has no intervals to cover.
        </p>
      ) : (
        <>
        <div className="flex flex-wrap gap-1">
          {items.map((cell) => {
            const label = `${cell.start.slice(0, 16).replace("T", " ")} → ${cell.end
              .slice(0, 16)
              .replace("T", " ")} · ${cell.status}`;
            const box = (
              <div
                className={cn("size-4 rounded-[3px] transition-colors duration-200", CELL_STYLE[cell.status])}
                title={label}
              />
            );
            return cell.runId ? (
              <Link key={cell.end} href={`/workflows/runs/${cell.runId}`} aria-label={label}>
                {box}
              </Link>
            ) : (
              <div key={cell.end} aria-label={label}>
                {box}
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-fg-subtle">
          {LEGEND.map((l) => (
            <span key={l.label} className="inline-flex items-center gap-1.5">
              <StatusDot status={l.status} />
              {l.label}
            </span>
          ))}
        </div>
        </>
      )}
    </div>
  );
}
