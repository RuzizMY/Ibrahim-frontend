"use client";

// WORKFLOW_DAG W2 — the run's graph, coloured live by task status.
//
// Same layout maths as the builder canvas, but read-only: nodes cannot be moved,
// created or rewired here. The colour IS the information, so status drives the
// border, the icon and the badge; everything else is deliberately quiet.

import { useMemo } from "react";
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "reactflow";
import "reactflow/dist/style.css";
import { Ban, CheckCircle2, CircleDashed, Loader2, MinusCircle, RotateCcw, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { levelsOf } from "./dag-utils";
import { formatDuration } from "./run-format";
import { TASK_KIND_LABEL } from "./TaskInspector";
import type { TaskRunStatus, TaskSpec, WorkflowTaskRun } from "@/lib/api/endpoints/workflows";

export const TASK_STATUS_ICON: Record<string, React.ReactNode> = {
  success: <CheckCircle2 className="h-4 w-4 text-emerald-500" />,
  running: <Loader2 className="h-4 w-4 text-amber-500 animate-spin" />,
  error: <XCircle className="h-4 w-4 text-destructive" />,
  upstream_failed: <XCircle className="h-4 w-4 text-destructive/70" />,
  skipped: <MinusCircle className="h-4 w-4 text-muted-foreground" />,
  canceled: <Ban className="h-4 w-4 text-muted-foreground" />,
  pending: <CircleDashed className="h-4 w-4 text-muted-foreground" />,
  scheduled: <CircleDashed className="h-4 w-4 text-sky-500" />,
};

export const TASK_STATUS_BORDER: Record<string, string> = {
  success: "border-emerald-500/70",
  running: "border-amber-500",
  error: "border-destructive",
  upstream_failed: "border-destructive/50",
  skipped: "border-border",
  canceled: "border-border",
  pending: "border-border/60",
  scheduled: "border-sky-500/60",
};

/** Edge colour tells you why a downstream task never started. */
const EDGE_STROKE: Record<string, string> = {
  success: "var(--color-emerald-500)",
  error: "var(--color-destructive)",
  upstream_failed: "var(--color-destructive)",
};

type RunNodeData = {
  task: TaskSpec;
  status: TaskRunStatus;
  attempt: WorkflowTaskRun | undefined;
  selected: boolean;
};

function RunNode({ data }: NodeProps<RunNodeData>) {
  const { task, status, attempt } = data;
  const manual = (attempt?.executor as { kind?: string } | null)?.kind === "manual";
  return (
    <div
      className={cn(
        "rounded-lg border-2 bg-card px-3 py-2.5 w-56 shadow-sm transition-colors",
        TASK_STATUS_BORDER[status] ?? "border-border",
        data.selected && "ring-2 ring-primary",
      )}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !bg-muted-foreground !border-background" />
      <div className="flex items-center gap-2">
        {TASK_STATUS_ICON[status] ?? TASK_STATUS_ICON.pending}
        <span className="text-xs font-semibold truncate flex-1">{task.name}</span>
        {attempt && attempt.attempt > 1 && (
          <span className="flex items-center gap-0.5 text-[10px] text-amber-500">
            <RotateCcw className="h-3 w-3" />
            {attempt.attempt}
          </span>
        )}
      </div>
      <div className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground truncate">
        {TASK_KIND_LABEL[task.run.kind]} · {status}
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-[10px] font-mono text-muted-foreground">
        <span>{formatDuration(attempt?.durationMs)}</span>
        {attempt?.reusedFromRunId && <span className="text-sky-500">reused</span>}
        {manual && <span className="text-primary">manual</span>}
      </div>
      {attempt?.error && (
        <div className="mt-1 text-[10px] text-destructive line-clamp-2 break-words">{attempt.error}</div>
      )}
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !bg-primary !border-background" />
    </div>
  );
}

const nodeTypes: NodeTypes = { runTask: RunNode };

export function RunDag({
  tasks,
  statusOf,
  attemptOf,
  selectedTaskId,
  onSelect,
}: {
  tasks: TaskSpec[];
  statusOf: (taskId: string) => TaskRunStatus;
  attemptOf: (taskId: string) => WorkflowTaskRun | undefined;
  selectedTaskId: string | null;
  onSelect: (taskId: string | null) => void;
}) {
  const nodes: Node<RunNodeData>[] = useMemo(() => {
    const position: Record<string, { x: number; y: number }> = {};
    levelsOf(tasks).forEach((level, x) =>
      level.forEach((id, y) => {
        position[id] = { x: x * 300, y: y * 150 };
      }),
    );
    return tasks.map((task) => ({
      id: task.id,
      type: "runTask",
      position: position[task.id] ?? { x: 0, y: 0 },
      draggable: false,
      data: {
        task,
        status: statusOf(task.id),
        attempt: attemptOf(task.id),
        selected: selectedTaskId === task.id,
      },
    }));
    // statusOf/attemptOf close over the run, which changes identity on every
    // refetch — that is exactly when the colours must be recomputed
  }, [tasks, statusOf, attemptOf, selectedTaskId]);

  const edges: Edge[] = useMemo(
    () =>
      tasks.flatMap((task) =>
        task.needs
          .filter((need) => tasks.some((t) => t.id === need))
          .map((need) => {
            const upstream = statusOf(need);
            const stroke = EDGE_STROKE[upstream] ?? "var(--border)";
            return {
              id: `${need}->${task.id}`,
              source: need,
              target: task.id,
              type: "smoothstep",
              animated: statusOf(task.id) === "running",
              style: { stroke, strokeWidth: 1.5 },
              markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
            };
          }),
      ),
    [tasks, statusOf],
  );

  return (
    <div className="h-[22rem] w-full rounded-md border border-border bg-muted/20">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        onNodeClick={(_, n) => onSelect(selectedTaskId === n.id ? null : n.id)}
        onPaneClick={() => onSelect(null)}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
