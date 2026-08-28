"use client";

// WORKFLOW_DAG W4 — a mapped task is one node on the canvas and N runs underneath.
//
// Collapsed it answers the only question an operator has about a batch of 200:
// how much of it made it. Expanded it is a grid of squares, one per index, so the
// three that failed are a click away instead of a query.

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useTaskInstances } from "@/hooks/api/useWorkflows";
import { cn } from "@/lib/utils";
import { formatDuration } from "./run-format";
import type { TaskRunStatus, WorkflowTaskRun } from "@/lib/api/endpoints/workflows";

const SQUARE: Record<TaskRunStatus, string> = {
  success: "bg-emerald-500/80 hover:bg-emerald-400",
  error: "bg-destructive/80 hover:bg-destructive",
  upstream_failed: "bg-destructive/40 hover:bg-destructive/60",
  running: "bg-sky-500/80 animate-pulse",
  scheduled: "bg-amber-500/60",
  pending: "bg-muted-foreground/30",
  skipped: "bg-muted-foreground/20",
  canceled: "bg-muted-foreground/40",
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

  if (q.isLoading) return <p className="text-xs text-muted-foreground">Loading instances…</p>;
  if (!summary || summary.total === 0) {
    return <p className="text-xs text-muted-foreground">This task produced no mapped instances.</p>;
  }

  return (
    <div className="space-y-2">
      <button
        className="flex w-full items-center gap-2 rounded-md border border-border px-2 py-1.5 text-left hover:bg-muted"
        onClick={() => setOpen(!open)}
      >
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        <span className="font-mono text-xs">
          <span className="text-emerald-500">
            {summary.success}/{summary.total} ✓
          </span>
          {summary.failed > 0 && <span className="text-destructive"> · {summary.failed} ✗</span>}
          {summary.running > 0 && <span className="text-sky-400"> · {summary.running} running</span>}
          {summary.skipped > 0 && <span className="text-muted-foreground"> · {summary.skipped} skipped</span>}
          {summary.canceled > 0 && <span className="text-muted-foreground"> · {summary.canceled} canceled</span>}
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
                  "h-4 w-4 rounded-sm transition-colors",
                  SQUARE[instance.status] ?? SQUARE.pending,
                  selected?.id === instance.id && "ring-2 ring-primary ring-offset-1 ring-offset-background",
                )}
              />
            ))}
          </div>

          {selected && (
            <div className="rounded-md border border-border bg-muted/30 p-2 space-y-1 text-[11px]">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="font-mono text-[10px]">
                  #{selected.mapIndex ?? 0}
                </Badge>
                <span className="font-mono">{selected.status}</span>
                <span className="text-muted-foreground">
                  attempt {selected.attempt} · {formatDuration(selected.durationMs)}
                </span>
                {selected.executor?.kind && selected.executor.kind !== "inline" && (
                  <Badge variant="outline" className="text-[10px]">
                    {selected.executor.kind}
                  </Badge>
                )}
              </div>
              {selected.error && <p className="font-mono text-destructive break-words">{selected.error}</p>}
              {selected.output !== null && selected.output !== undefined && (
                <pre className="max-h-32 overflow-auto font-mono text-[10px] text-muted-foreground">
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
