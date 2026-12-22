"use client";

// WORKFLOW_DAG W1 — the canvas over `tasks[]`.
//
// Replaces the derive-from-nodes mapping in the old visual editor: one canvas
// node is one TaskSpec, one edge is one entry in `needs`, and positions are the
// ONLY thing that goes to `graph`. Nothing on screen is invented at save time,
// so what you draw is what the engine runs.

import { useCallback, useEffect, useMemo, useState } from "react";
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "reactflow";
import "reactflow/dist/style.css";
import {
  Bell,
  Box,
  Code2,
  Cpu,
  Database,
  GitBranch,
  Hourglass,
  Layers,
  Plus,
  Search,
  Sparkles,
  Workflow as WorkflowIcon,
} from "lucide-react";
import { EmptyState, Pill } from "@/components/ops";
import { cn } from "@/lib/utils";
import { levelsOf } from "./dag-utils";
import { FLOW_CONTROLS_CLASS } from "./RunDag";
import { TASK_KIND_LABEL, TaskInspector, defaultRunFor, taskSummary } from "./TaskInspector";
import type { TaskKind, TaskRun, TaskSpec } from "@/lib/api/endpoints/workflows";

export type Positions = Record<string, { x: number; y: number }>;

const KIND_ICON: Record<TaskKind, React.ElementType> = {
  dataset_read: Database,
  validation: Layers,
  dataset_write: Database,
  script: Code2,
  query: Database,
  "saved-search": Search,
  sql_transform: Layers,
  sql_exec: Database,
  spark: Cpu,
  container: Box,
  // W6 — the two kinds that spend their time waiting rather than working
  sensor: Hourglass,
  subworkflow: GitBranch,
  action: Bell,
  model: Sparkles,
};

type DagNodeData = { task: TaskSpec };

/** Small neutral tag on a node — throttle, fan-out, placement. Not a state, so no colour. */
function NodeTag({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-[18px] items-center rounded-full border border-border bg-elev-2 px-1.5 text-[11px] text-muted-foreground">
      {children}
    </span>
  );
}

// Colour on the canvas means state, and a task being edited has none — so the kind
// reads from its glyph and its label, not from a tinted border. A sensor still looks
// different from a stuck task: it says "Sensor" and carries the hourglass.
function DagNode({ data, selected }: NodeProps<DagNodeData>) {
  const { task } = data;
  const Icon = KIND_ICON[task.run.kind];
  return (
    <div
      className={cn(
        "surface-highlight w-56 rounded-lg border bg-card px-3 py-2.5 text-xs transition-colors duration-200",
        selected ? "border-primary" : "border-border hover:border-border-strong",
      )}
    >
      <Handle type="target" position={Position.Left} className="!size-2.5 !border-card !bg-fg-subtle" />
      <div className="flex items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-md border border-border bg-elev-2">
          <Icon className={cn("size-3", selected ? "text-primary" : "text-fg-subtle")} />
        </span>
        <span className="flex-1 truncate font-medium text-foreground">{task.name}</span>
      </div>
      <div className="mt-1 truncate text-[11px] text-fg-subtle">
        {TASK_KIND_LABEL[task.run.kind]} · {task.id}
      </div>
      <div className="mt-1.5 truncate text-[11px] text-muted-foreground">{taskSummary(task)}</div>
      {task.when && (
        <div className="mt-1 truncate text-[11px] text-fg-subtle">
          when <span className="text-muted-foreground">{task.when}</span>
        </div>
      )}
      {/* W4/W5 — how many times it runs, what throttles it, and where it lands */}
      {(task.mapOver || task.pool || (task.executor && task.executor.kind !== "inline")) && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {task.mapOver && <NodeTag>×N over {task.mapOver.from ?? task.needs[0] ?? "?"}</NodeTag>}
          {task.pool && <NodeTag>pool {task.pool}</NodeTag>}
          {task.executor && task.executor.kind !== "inline" && (
            <NodeTag>
              {task.executor.kind === "node" ? `node ${task.executor.roleTag ?? ""}` : task.executor.kind}
            </NodeTag>
          )}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!size-2.5 !border-card !bg-primary" />
    </div>
  );
}

const nodeTypes: NodeTypes = { task: DagNode };

/** Level-based auto-layout for tasks that have never been dragged. */
export function autoLayout(tasks: TaskSpec[], existing: Positions = {}): Positions {
  const out: Positions = { ...existing };
  levelsOf(tasks).forEach((level, x) =>
    level.forEach((id, y) => {
      if (!out[id]) out[id] = { x: x * 300, y: y * 140 };
    }),
  );
  return out;
}

const PALETTE: { kind: TaskKind; description: string }[] = [
  { kind: "dataset_read", description: "Read a registered dataset version" },
  { kind: "query", description: "Read rows from a connection" },
  { kind: "saved-search", description: "Run a saved search" },
  { kind: "script", description: "Transform data in a sandbox" },
  { kind: "validation", description: "Gate rows before writing a version" },
  { kind: "dataset_write", description: "Emit a new immutable dataset version" },
  { kind: "sql_transform", description: "Run SQL in the database, keep the result there" },
  { kind: "sql_exec", description: "Insert, update or delete rows with bound values" },
  { kind: "spark", description: "Submit large Parquet/Iceberg processing to Spark" },
  { kind: "container", description: "Run an image on docker or a k8s Job" },
  { kind: "sensor", description: "Wait until something is there" },
  { kind: "subworkflow", description: "Call another workflow" },
  { kind: "action", description: "Notify, call, index, or act on k8s" },
  { kind: "model", description: "Ask a registry model — the answer becomes this task's output" },
];

export function DagCanvas({
  tasks,
  positions,
  onTasks,
  onPositions,
}: {
  tasks: TaskSpec[];
  positions: Positions;
  onTasks: (tasks: TaskSpec[]) => void;
  onPositions: (positions: Positions) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<DagNodeData>([]);
  const [, setEdges, onEdgesChange] = useEdgesState([]);

  const laidOut = useMemo(() => autoLayout(tasks, positions), [tasks, positions]);

  // Nodes are derived from tasks; live drag positions are preserved so editing a
  // field does not snap a node the user just moved.
  useEffect(() => {
    setNodes((prev) => {
      const live = new Map(prev.map((n) => [n.id, n.position]));
      return tasks.map((task) => ({
        id: task.id,
        type: "task",
        position: live.get(task.id) ?? laidOut[task.id] ?? { x: 0, y: 0 },
        data: { task },
      }));
    });
  }, [tasks, laidOut, setNodes]);

  const edges: Edge[] = useMemo(
    () =>
      tasks.flatMap((task) =>
        task.needs
          .filter((need) => tasks.some((t) => t.id === need))
          .map((need) => {
            // the selected task's own dependencies light up — "what does this wait on"
            const active = selectedId !== null && (need === selectedId || task.id === selectedId);
            const stroke = active ? "var(--primary)" : "var(--border-strong)";
            return {
              id: `${need}->${task.id}`,
              source: need,
              target: task.id,
              type: "smoothstep",
              style: { stroke, strokeWidth: 1.5 },
              markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
            };
          }),
      ),
    [tasks, selectedId],
  );

  useEffect(() => setEdges(edges), [edges, setEdges]);

  const patchTask = useCallback(
    (id: string, patch: Partial<TaskSpec>) =>
      onTasks(tasks.map((t) => (t.id === id ? { ...t, ...patch } : t))),
    [tasks, onTasks],
  );

  const setRun = useCallback(
    (id: string, run: TaskRun) => onTasks(tasks.map((t) => (t.id === id ? { ...t, run } : t))),
    [tasks, onTasks],
  );

  /** Renaming a task rewires every `needs` entry pointing at it — ids are references. */
  const renameTask = useCallback(
    (id: string, nextRaw: string) => {
      const next = nextRaw.trim();
      if (!next || next === id) return;
      if (tasks.some((t) => t.id === next)) return;
      onTasks(
        tasks.map((t) => ({
          ...t,
          id: t.id === id ? next : t.id,
          needs: t.needs.map((n) => (n === id ? next : n)),
        })),
      );
      const { [id]: pos, ...rest } = positions;
      onPositions(pos ? { ...rest, [next]: pos } : rest);
      setSelectedId(next);
    },
    [tasks, onTasks, positions, onPositions],
  );

  const deleteTask = useCallback(
    (id: string) => {
      onTasks(tasks.filter((t) => t.id !== id).map((t) => ({ ...t, needs: t.needs.filter((n) => n !== id) })));
      const { [id]: _removed, ...rest } = positions;
      onPositions(rest);
      setSelectedId(null);
    },
    [tasks, onTasks, positions, onPositions],
  );

  const addTask = useCallback(
    (kind: TaskKind) => {
      let n = tasks.length + 1;
      const stem = kind === "saved-search" ? "search" : kind === "sql_transform" ? "sql" : kind === "sql_exec" ? "write" : kind;
      let id = `${stem}-${n}`;
      while (tasks.some((t) => t.id === id)) id = `${stem}-${++n}`;
      const task: TaskSpec = {
        id,
        name: TASK_KIND_LABEL[kind],
        // a new task chains onto the current selection — the common case is
        // "and then do this", and any edge can be removed on the canvas
        needs: selectedId ? [selectedId] : [],
        run: defaultRunFor(kind),
        onFailure: "fail",
      };
      onTasks([...tasks, task]);
      setSelectedId(id);
    },
    [tasks, onTasks, selectedId],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target || c.source === c.target) return;
      onTasks(
        tasks.map((t) =>
          t.id === c.target && !t.needs.includes(c.source!) ? { ...t, needs: [...t.needs, c.source!] } : t,
        ),
      );
    },
    [tasks, onTasks],
  );

  const onEdgesDelete = useCallback(
    (removed: Edge[]) => {
      const drop = new Map<string, string[]>();
      for (const e of removed) drop.set(e.target, [...(drop.get(e.target) ?? []), e.source]);
      onTasks(
        tasks.map((t) =>
          drop.has(t.id) ? { ...t, needs: t.needs.filter((n) => !drop.get(t.id)!.includes(n)) } : t,
        ),
      );
    },
    [tasks, onTasks],
  );

  const selected = tasks.find((t) => t.id === selectedId) ?? null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-visible">
      {/* Palette */}
      <div className="max-h-48 w-full shrink-0 space-y-0.5 overflow-y-auto border-b border-r border-border bg-card p-3 md:max-h-none md:w-56 md:border-b-0">
        <div className="px-2 pb-1.5 text-xs font-medium text-foreground">Add task</div>
        {PALETTE.map((entry) => {
          const Icon = KIND_ICON[entry.kind];
          return (
            <button
              key={entry.kind}
              className="group flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors duration-200 hover:bg-elev-3"
              onClick={() => addTask(entry.kind)}
            >
              <Icon className="mt-0.5 size-3.5 shrink-0 text-fg-subtle group-hover:text-foreground" />
              <div className="min-w-0 flex-1">
                <div className="text-xs text-foreground">{TASK_KIND_LABEL[entry.kind]}</div>
                <div className="truncate text-[11px] text-fg-subtle">{entry.description}</div>
              </div>
              <Plus className="mt-1 size-3 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          );
        })}
        <div className="mt-2 border-t border-border px-2 pt-3 text-[11px] leading-relaxed text-fg-subtle">
          Drag from a task&apos;s right handle to another task&apos;s left handle to make it wait for that one.
          Select an edge and press Backspace to remove the dependency.
        </div>
      </div>

      {/* Canvas */}
      <div className="h-[60vh] min-w-0 flex-none bg-elev-2 md:h-auto md:flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onEdgesDelete={onEdgesDelete}
          onNodeClick={(_, n) => setSelectedId(n.id)}
          onNodeDragStop={(_, n) => onPositions({ ...positions, [n.id]: n.position })}
          onPaneClick={() => setSelectedId(null)}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--border-strong)" />
          <Controls className={FLOW_CONTROLS_CLASS} />
        </ReactFlow>
      </div>

      {/* Inspector */}
      <div className="w-full shrink-0 overflow-y-auto border-t border-l border-border bg-card md:w-80 md:border-t-0">
        {selected ? (
          <TaskInspector
            key={selected.id}
            task={selected}
            allTasks={tasks}
            onPatch={(patch) => patchTask(selected.id, patch)}
            onRun={(run) => setRun(selected.id, run)}
            onRename={(next) => renameTask(selected.id, next)}
            onDelete={() => deleteTask(selected.id)}
          />
        ) : (
          <EmptyState
            className="h-full"
            icon={<WorkflowIcon />}
            title="No task selected"
            description="Add tasks from the palette, connect them, then click one to configure it. Tasks with no shared ancestor run in parallel."
            action={
              <Pill className="tabular-nums text-[11px]">
                {tasks.length} task{tasks.length === 1 ? "" : "s"}
              </Pill>
            }
          />
        )}
      </div>
    </div>
  );
}
