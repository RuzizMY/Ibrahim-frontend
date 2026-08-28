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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useWorkflowIntervals } from "@/hooks/api/useWorkflows";
import type { IntervalCell } from "@/lib/api/endpoints/workflows";

const RANGES = [
  { label: "7d", days: 7 },
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
];

const CELL_STYLE: Record<IntervalCell["status"], string> = {
  success: "bg-emerald-500/80 hover:bg-emerald-400",
  error: "bg-destructive/80 hover:bg-destructive",
  running: "bg-sky-500/80 hover:bg-sky-400 animate-pulse",
  queued: "bg-sky-500/40 hover:bg-sky-400",
  skipped: "bg-muted-foreground/40 hover:bg-muted-foreground/60",
  canceled: "bg-muted-foreground/30 hover:bg-muted-foreground/50",
  // the whole point of the view: an interval nobody ran is not blank, it is RED
  // in a different way from a failure — nothing was even attempted
  missing: "bg-amber-500/25 border border-dashed border-amber-500/60 hover:bg-amber-500/40",
};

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
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-xs font-medium">Interval coverage</span>
          {q.data && q.data.missing > 0 && (
            <Badge variant="outline" className="border-amber-500 text-amber-500 text-[10px]">
              {q.data.missing} never ran
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1">
          {RANGES.map((r) => (
            <Button
              key={r.label}
              variant={days === r.days ? "default" : "ghost"}
              size="sm"
              className="h-6 px-2 text-[11px]"
              onClick={() => setDays(r.days)}
            >
              {r.label}
            </Button>
          ))}
        </div>
      </div>

      {q.isLoading ? (
        <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading windows…
        </div>
      ) : items.length === 0 ? (
        <p className="py-3 text-xs text-muted-foreground">
          This workflow has no schedule, so it has no intervals to cover.
        </p>
      ) : (
        <div className="flex flex-wrap gap-1">
          {items.map((cell) => {
            const label = `${cell.start.slice(0, 16).replace("T", " ")} → ${cell.end
              .slice(0, 16)
              .replace("T", " ")} · ${cell.status}`;
            const box = (
              <div
                className={cn("h-4 w-4 rounded-sm transition-colors", CELL_STYLE[cell.status])}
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
      )}
    </div>
  );
}
