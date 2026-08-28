"use client";

// WORKFLOW_DAG W2 — the Gantt. The only view that shows where wall-clock actually
// went: which tasks overlapped, which one held everything else up, and how long a
// retry sat in backoff between attempts.
//
// Every ATTEMPT is its own bar, so a task that failed twice before succeeding
// reads as three segments with the waits visible between them.

import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { formatDuration } from "./run-format";
import type { TaskSpec, WorkflowTaskRun } from "@/lib/api/endpoints/workflows";

const BAR_FILL: Record<string, string> = {
  success: "bg-emerald-500/80",
  running: "bg-amber-500/80 animate-pulse",
  error: "bg-destructive/80",
  upstream_failed: "bg-destructive/30",
  skipped: "bg-muted-foreground/30",
  canceled: "bg-muted-foreground/30",
  pending: "bg-muted-foreground/20",
  scheduled: "bg-sky-500/50",
};

interface Segment {
  taskRun: WorkflowTaskRun;
  leftPct: number;
  widthPct: number;
}

/**
 * "Now", ticked from an effect rather than read during render — a running bar has
 * no end timestamp, so the axis has to keep moving, and reading the clock while
 * rendering is neither pure nor stable. 0 means "not sampled yet".
 */
function useNow(active: boolean): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    // first sample off the render path entirely, then once a second while live
    const first = setTimeout(tick, 0);
    const timer = active ? setInterval(tick, 1000) : null;
    return () => {
      clearTimeout(first);
      if (timer) clearInterval(timer);
    };
  }, [active]);
  return now;
}

export function RunGantt({
  tasks,
  taskRuns,
  runStartedAt,
  runFinishedAt,
  selectedTaskId,
  onSelect,
}: {
  tasks: TaskSpec[];
  taskRuns: WorkflowTaskRun[];
  runStartedAt: string | null | undefined;
  runFinishedAt: string | null | undefined;
  selectedTaskId: string | null;
  onSelect: (taskId: string | null) => void;
}) {
  // an unfinished attempt keeps the axis growing until the run ends
  const openEnded = !runFinishedAt || taskRuns.some((tr) => tr.startedAt && !tr.finishedAt);
  const now = useNow(openEnded);

  const { rows, spanMs, start } = useMemo(() => {
    const times = taskRuns
      .flatMap((tr) => [tr.startedAt, tr.finishedAt])
      .filter((t): t is string => !!t)
      .map((t) => new Date(t).getTime());
    const known = [...times, ...(runStartedAt ? [new Date(runStartedAt).getTime()] : [])];
    const startMs = known.length > 0 ? Math.min(...known) : now;
    let endMs = Math.max(
      ...(runFinishedAt ? [new Date(runFinishedAt).getTime()] : []),
      ...(times.length > 0 ? times : [startMs + 1]),
    );
    if (openEnded && now > endMs) endMs = now;
    const span = Math.max(1, endMs - startMs);

    const byTask = new Map<string, Segment[]>();
    for (const tr of taskRuns) {
      if (!tr.startedAt) continue;
      const s = new Date(tr.startedAt).getTime();
      const e = tr.finishedAt ? new Date(tr.finishedAt).getTime() : endMs;
      const segment: Segment = {
        taskRun: tr,
        leftPct: ((s - startMs) / span) * 100,
        // sub-second tasks still need to be visible and clickable
        widthPct: Math.max(0.6, ((e - s) / span) * 100),
      };
      byTask.set(tr.taskId, [...(byTask.get(tr.taskId) ?? []), segment]);
    }

    const order = tasks.length > 0 ? tasks.map((t) => t.id) : [...byTask.keys()];
    return {
      rows: order.map((id) => ({
        id,
        name: tasks.find((t) => t.id === id)?.name ?? id,
        segments: byTask.get(id) ?? [],
      })),
      spanMs: span,
      start: startMs,
    };
  }, [tasks, taskRuns, runStartedAt, runFinishedAt, openEnded, now]);

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No task timings recorded for this run.</p>;
  }

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="space-y-1">
      {/* axis */}
      <div className="flex items-center gap-3 pl-40 text-[10px] font-mono text-muted-foreground">
        {ticks.map((t) => (
          <span key={t} className="flex-1 first:text-left last:text-right">
            +{formatDuration(Math.round(spanMs * t))}
          </span>
        ))}
      </div>

      {rows.map((row) => (
        <button
          key={row.id}
          onClick={() => onSelect(selectedTaskId === row.id ? null : row.id)}
          className={cn(
            "w-full flex items-center gap-3 rounded-md px-1 py-1 text-left transition-colors hover:bg-muted/50",
            selectedTaskId === row.id && "bg-muted",
          )}
        >
          <span className="w-36 shrink-0 truncate text-xs">{row.name}</span>
          <span className="relative h-5 flex-1 rounded-sm bg-muted/40">
            {row.segments.length === 0 && (
              <span className="absolute inset-y-0 left-0 flex items-center pl-2 text-[10px] text-muted-foreground">
                never started
              </span>
            )}
            {row.segments.map((seg) => (
              <span
                key={seg.taskRun.id}
                title={`${seg.taskRun.status} · attempt ${seg.taskRun.attempt} · ${formatDuration(seg.taskRun.durationMs)} · +${formatDuration(
                  seg.taskRun.startedAt ? new Date(seg.taskRun.startedAt).getTime() - start : 0,
                )}`}
                style={{ left: `${seg.leftPct}%`, width: `${seg.widthPct}%` }}
                className={cn(
                  "absolute inset-y-0 rounded-sm",
                  BAR_FILL[seg.taskRun.status] ?? "bg-muted-foreground/30",
                )}
              />
            ))}
          </span>
          <span className="w-16 shrink-0 text-right text-[10px] font-mono text-muted-foreground">
            {formatDuration(
              row.segments.reduce((sum, s) => sum + (s.taskRun.durationMs ?? 0), 0) || null,
            )}
          </span>
        </button>
      ))}
    </div>
  );
}
