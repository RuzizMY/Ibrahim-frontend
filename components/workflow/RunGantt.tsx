"use client";

// WORKFLOW_DAG W2 — the Gantt. The only view that shows where wall-clock actually
// went: which tasks overlapped, which one held everything else up, and how long a
// retry sat in backoff between attempts.
//
// Every ATTEMPT is its own bar, so a task that failed twice before succeeding
// reads as three segments with the waits visible between them.
//
// Drawn as the STYLING_WEB.md §6 timeline (the TraceWaterfall shape): a label
// column (status chip + muted task name), an elev-2 track with 1px tick
// gridlines, and status-toned bars that grow in from the left.

import { useEffect, useMemo, useState } from "react";
import { Clock } from "lucide-react";
import { EmptyState, StatusPill, type Status } from "@/components/ops";
import { cn } from "@/lib/utils";
import { formatDuration } from "./run-format";
import { statusWord, taskTone } from "./RunDag";
import type { TaskSpec, WorkflowTaskRun } from "@/lib/api/endpoints/workflows";

const BAR: Record<Status, string> = {
  ok: "bg-ok/70",
  info: "bg-info/70",
  warn: "bg-warn/70",
  error: "bg-error/70",
  deploy: "bg-deploy/70 animate-pulse",
  neutral: "bg-fg-subtle/40",
};

const BAR_SELECTED: Record<Status, string> = {
  ok: "bg-ok",
  info: "bg-info",
  warn: "bg-warn",
  error: "bg-error",
  deploy: "bg-deploy animate-pulse",
  neutral: "bg-fg-subtle/70",
};

/** Gridline positions across the track (fraction of the run's wall-clock). */
const TICKS = [0, 0.25, 0.5, 0.75, 1];

const ROW_GRID =
  "grid w-full grid-cols-[180px_minmax(0,1fr)_4rem] items-center gap-3 sm:grid-cols-[220px_minmax(0,1fr)_4.5rem] lg:grid-cols-[260px_minmax(0,1fr)_4.5rem]";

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

  // entrance: bars grow from the left once per run view; reduced motion skips it
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, []);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<Clock />}
        title="No task timings"
        description="No task timings recorded for this run."
      />
    );
  }

  return (
    <div className="min-w-[560px] text-xs">
      {/* time axis — the same ticks the track gridlines sit on */}
      <div className={cn(ROW_GRID, "h-7 border-b border-border px-2")}>
        <span className="text-[11px] text-fg-subtle">task</span>
        <div className="relative h-full">
          {TICKS.map((t) => (
            <span
              key={t}
              className={cn(
                "absolute top-1/2 -translate-y-1/2 whitespace-nowrap tabular-nums text-[11px] text-fg-subtle",
                t === 0 ? "" : t === 1 ? "-translate-x-full" : "-translate-x-1/2",
              )}
              style={{ left: `${t * 100}%` }}
            >
              +{formatDuration(Math.round(spanMs * t))}
            </span>
          ))}
        </div>
        <span className="text-right text-[11px] text-fg-subtle">duration</span>
      </div>

      <div className="py-1">
        {rows.map((row, i) => {
          const selected = selectedTaskId === row.id;
          const last = row.segments[row.segments.length - 1];
          const tone = last ? taskTone(last.taskRun.status) : "neutral";
          return (
            <button
              key={row.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(selected ? null : row.id)}
              className={cn(
                ROW_GRID,
                "h-8 rounded-md px-2 text-left transition-colors duration-200 hover:bg-elev-3",
                selected && "bg-elev-3",
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <StatusPill status={tone} className="w-[74px] justify-center">
                  {last ? statusWord(last.taskRun.status) : "not run"}
                </StatusPill>
                <span
                  className={cn("truncate", selected ? "text-foreground" : "text-muted-foreground")}
                  title={row.name}
                >
                  {row.name}
                </span>
              </div>

              <div className="relative h-6 min-w-0 overflow-hidden rounded bg-elev-2">
                {TICKS.slice(1, -1).map((t) => (
                  <span
                    key={t}
                    aria-hidden
                    className="absolute inset-y-0 w-px bg-border"
                    style={{ left: `${t * 100}%` }}
                  />
                ))}
                {row.segments.length === 0 && (
                  <span className="absolute inset-y-0 left-0 flex items-center pl-2 text-[11px] text-fg-subtle">
                    never started
                  </span>
                )}
                {row.segments.map((seg) => {
                  const segTone = taskTone(seg.taskRun.status);
                  return (
                    <span
                      key={seg.taskRun.id}
                      title={`${seg.taskRun.status} · attempt ${seg.taskRun.attempt} · ${formatDuration(seg.taskRun.durationMs)} · +${formatDuration(
                        seg.taskRun.startedAt ? new Date(seg.taskRun.startedAt).getTime() - start : 0,
                      )}`}
                      style={{
                        left: `${seg.leftPct}%`,
                        width: `${seg.widthPct}%`,
                        minWidth: 6,
                        transitionDelay: entered ? `${Math.min(i, 8) * 60}ms` : undefined,
                      }}
                      className={cn(
                        "absolute inset-y-1 origin-left rounded-sm transition-transform duration-700 ease-out-expo motion-reduce:scale-x-100 motion-reduce:transition-none",
                        selected ? BAR_SELECTED[segTone] : BAR[segTone],
                        entered ? "scale-x-100" : "scale-x-0",
                      )}
                    />
                  );
                })}
              </div>

              <span className="text-right text-[11px] tabular-nums text-muted-foreground">
                {formatDuration(
                  row.segments.reduce((sum, s) => sum + (s.taskRun.durationMs ?? 0), 0) || null,
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
