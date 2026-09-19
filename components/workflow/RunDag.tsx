"use client";

// WORKFLOW_DAG W2 — the run's graph, coloured live by task status.
//
// Same layout maths as the builder canvas, but read-only: nodes cannot be moved,
// created or rewired here. The colour IS the information, so status drives the
// left bar, the icon and the chip; everything else is deliberately quiet.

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
import { StatusPill, statusTone, type Status } from "@/components/ops";
import { cn } from "@/lib/utils";
import { levelsOf } from "./dag-utils";
import { formatDuration } from "./run-format";
import { TASK_KIND_LABEL } from "./TaskInspector";
import type { TaskRunStatus, TaskSpec, WorkflowTaskRun } from "@/lib/api/endpoints/workflows";

/**
 * Run / task status → the five state tones (STYLING_WEB.md §2.2). Workflow words
 * the generic `statusTone()` reads differently: `running` is in flight (deploy,
 * not ok), `scheduled`/`queued` are waiting on a slot, and a `skipped` task is a
 * decision rather than a warning.
 */
export function taskTone(status: string | null | undefined): Status {
  switch (status) {
    case "success":
      return "ok";
    case "running":
      return "deploy";
    case "queued":
    case "scheduled":
      return "info";
    case "error":
    case "upstream_failed":
      return "error";
    case "canceled":
      return "warn";
    case "pending":
    case "skipped":
    case "missing":
      return "neutral";
    default:
      return statusTone(status);
  }
}

/** `upstream_failed` → `upstream failed`: chips are short lowercase words. */
export const statusWord = (status: string): string => status.replace(/_/g, " ");

export const TASK_STATUS_ICON: Record<string, React.ReactNode> = {
  success: <CheckCircle2 className="size-3.5 text-ok" />,
  running: <Loader2 className="size-3.5 animate-spin text-deploy" />,
  error: <XCircle className="size-3.5 text-error" />,
  upstream_failed: <XCircle className="size-3.5 text-error/70" />,
  skipped: <MinusCircle className="size-3.5 text-fg-subtle" />,
  canceled: <Ban className="size-3.5 text-warn" />,
  pending: <CircleDashed className="size-3.5 text-fg-subtle" />,
  scheduled: <CircleDashed className="size-3.5 text-info" />,
};

/** Left state bar on a run node — status is a bar, never a coloured card. */
const TASK_STATUS_BAR: Record<Status, string> = {
  ok: "bg-ok",
  info: "bg-info",
  warn: "bg-warn",
  error: "bg-error",
  deploy: "bg-deploy",
  neutral: "bg-elev-3",
};

/** React Flow's zoom controls on the frame surfaces instead of its white default. */
export const FLOW_CONTROLS_CLASS =
  "overflow-hidden rounded-md border border-border !shadow-none [&>button]:!border-b-border [&>button]:!bg-card [&>button]:!fill-muted-foreground [&>button:hover]:!bg-elev-3";

/** Edge colour tells you why a downstream task never started. */
const EDGE_STROKE: Record<string, string> = {
  success: "var(--ok)",
  error: "var(--error)",
  upstream_failed: "var(--error)",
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
  const tone = taskTone(status);
  return (
    <div
      className={cn(
        "surface-highlight relative w-56 overflow-hidden rounded-lg border bg-card py-2.5 pl-4 pr-3 text-xs transition-colors duration-200",
        data.selected ? "border-primary" : "border-border hover:border-border-strong",
      )}
    >
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-[3px]", TASK_STATUS_BAR[tone])} />
      <Handle type="target" position={Position.Left} className="!size-2 !border-card !bg-fg-subtle" />
      <div className="flex items-center gap-2">
        {TASK_STATUS_ICON[status] ?? TASK_STATUS_ICON.pending}
        <span className="flex-1 truncate font-medium text-foreground">{task.name}</span>
        {attempt && attempt.attempt > 1 && (
          <span className="flex items-center gap-0.5 tabular-nums text-[11px] text-warn">
            <RotateCcw className="size-3" />
            {attempt.attempt}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <StatusPill status={tone}>{statusWord(status)}</StatusPill>
        <span className="truncate text-[11px] text-fg-subtle">{TASK_KIND_LABEL[task.run.kind]}</span>
      </div>
      <div className="mt-1.5 flex items-center gap-2 tabular-nums text-[11px] text-muted-foreground">
        <span>{formatDuration(attempt?.durationMs)}</span>
        {attempt?.reusedFromRunId && <span className="text-info">reused</span>}
        {manual && <span className="text-primary">manual</span>}
      </div>
      {attempt?.error && (
        <div className="mt-1 line-clamp-2 break-words text-[11px] text-error">{attempt.error}</div>
      )}
      <Handle type="source" position={Position.Right} className="!size-2 !border-card !bg-primary" />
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
            const stroke = EDGE_STROKE[upstream] ?? "var(--border-strong)";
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
    <div className="h-[22rem] w-full overflow-hidden rounded-lg border border-border bg-elev-2">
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
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--border-strong)" />
        <Controls showInteractive={false} className={FLOW_CONTROLS_CLASS} />
      </ReactFlow>
    </div>
  );
}
