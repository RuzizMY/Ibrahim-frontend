"use client";

// WORKFLOW_DAG W4 — a mapped task is one node on the canvas and N runs underneath.
//
// Collapsed it answers the only question an operator has about a batch of 200:
// how much of it made it. Expanded it is a grid of squares, one per index, so the
// three that failed are a click away instead of a query.

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pill, StatusDot, StatusPill } from "@/components/ops";
import { useTaskInstances } from "@/hooks/api/useWorkflows";
import { cn } from "@/lib/utils";
import { formatDuration } from "./run-format";
import { statusWord, taskTone } from "./RunDag";
import type { TaskRunStatus, WorkflowTaskRun } from "@/lib/api/endpoints/workflows";

const SQUARE: Record<TaskRunStatus, string> = {
  success: "bg-ok/70 hover:bg-ok",
  error: "bg-error/70 hover:bg-error",
  upstream_failed: "bg-error/35 hover:bg-error/60",
  running: "bg-deploy/70 animate-pulse",
  scheduled: "bg-info/50 hover:bg-info/70",
  pending: "bg-elev-3 hover:bg-fg-subtle/40",
  skipped: "bg-fg-subtle/25 hover:bg-fg-subtle/40",
  canceled: "bg-warn/40 hover:bg-warn/60",
};

/** Latest attempt per index — a task that failed twice then succeeded is one success. */
function latestPerIndex(items: WorkflowTaskRun[]): WorkflowTaskRun[] {
  const byIndex = new Map<number, WorkflowTaskRun>();
  for (const item of items) {
    const key = item.mapIndex ?? -1;
    const prior = byIndex.get(key);
    if (!prior || item.attempt >= prior.attempt) byIndex.set(key, item);
  }
  return [...byIndex.values()].sort((a, b) => (a.mapIndex ?? 0) - (b.mapIndex ?? 0));
}

export function MappedGrid({
  workflowId,
  runId,
  taskId,
  live,
}: {
  workflowId: string;
  runId: string;
  taskId: string;
  /** poll while the run is still moving */
  live: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<WorkflowTaskRun | null>(null);
  const q = useTaskInstances(workflowId, runId, taskId, live);

  const summary = q.data?.summary;
  const instances = latestPerIndex(q.data?.items ?? []);

  if (q.isLoading) return <p className="text-xs text-fg-subtle">Loading instances…</p>;
  if (!summary || summary.total === 0) {
    return <p className="text-xs text-muted-foreground">This task produced no mapped instances.</p>;
  }

  return (
    <div className="space-y-2">
      <button
        className="flex w-full items-center gap-2 rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-left transition-colors duration-200 hover:bg-elev-3"
        onClick={() => setOpen(!open)}
      >
        {open ? (
          <ChevronDown className="size-3.5 text-fg-subtle" />
        ) : (
          <ChevronRight className="size-3.5 text-fg-subtle" />
        )}
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums text-xs">
          <span className="inline-flex items-center gap-1.5 text-ok">
            <StatusDot status="ok" />
            {summary.success}/{summary.total} ✓
          </span>
          {summary.failed > 0 && (
            <span className="inline-flex items-center gap-1.5 text-error">
              <StatusDot status="error" />
              {summary.failed} ✗
            </span>
          )}
          {summary.running > 0 && (
            <span className="inline-flex items-center gap-1.5 text-deploy">
              <StatusDot status="deploy" pulse />
              {summary.running} running
            </span>
          )}
          {summary.skipped > 0 && <span className="text-fg-subtle">{summary.skipped} skipped</span>}
          {summary.canceled > 0 && <span className="text-fg-subtle">{summary.canceled} canceled</span>}
        </span>
      </button>

      {open && (
        <>
          <div className="flex flex-wrap gap-1">
            {instances.map((instance) => (
              <button
                key={instance.id}
                title={`#${instance.mapIndex ?? 0} · ${instance.status} · ${formatDuration(instance.durationMs)}${
                  instance.error ? ` · ${instance.error}` : ""
                }`}
                onClick={() => setSelected(selected?.id === instance.id ? null : instance)}
                className={cn(
                  "size-4 rounded-[3px] transition-colors duration-200",
                  SQUARE[instance.status] ?? SQUARE.pending,
                  selected?.id === instance.id && "ring-2 ring-primary ring-offset-1 ring-offset-card",
                )}
              />
            ))}
          </div>

          {selected && (
            <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <Pill className="py-0 text-[11px] leading-5 tabular-nums">#{selected.mapIndex ?? 0}</Pill>
                <StatusPill status={taskTone(selected.status)}>{statusWord(selected.status)}</StatusPill>
                <span className="tabular-nums text-fg-subtle">
                  attempt {selected.attempt} · {formatDuration(selected.durationMs)}
                </span>
                {selected.executor?.kind && selected.executor.kind !== "inline" && (
                  <Pill className="py-0 text-[11px] leading-5">{selected.executor.kind}</Pill>
                )}
              </div>
              {selected.error && <p className="break-words text-error">{selected.error}</p>}
              {selected.output !== null && selected.output !== undefined && (
                <pre className="max-h-32 overflow-auto font-mono text-[11px] leading-5 text-muted-foreground">
                  {JSON.stringify(selected.output, null, 2).slice(0, 2000)}
                </pre>
              )}
              <Button variant="ghost" size="sm" className="h-6 px-2" onClick={() => setSelected(null)}>
                Close
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
