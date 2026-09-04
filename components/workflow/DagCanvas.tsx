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
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { levelsOf } from "./dag-utils";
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
  spark: Cpu,
  container: Box,
  // W6 — the two kinds that spend their time waiting rather than working
  sensor: Hourglass,
  subworkflow: GitBranch,
  action: Bell,
  model: Sparkles,
};

const KIND_STYLE: Record<TaskKind, { border: string; icon: string }> = {
  dataset_read: { border: "border-emerald-500/50", icon: "text-emerald-400" },
  validation: { border: "border-amber-500/50", icon: "text-amber-400" },
  dataset_write: { border: "border-teal-500/50", icon: "text-teal-400" },
  query: { border: "border-emerald-500/50", icon: "text-emerald-400" },
  "saved-search": { border: "border-emerald-500/50", icon: "text-emerald-400" },
  script: { border: "border-sky-500/50", icon: "text-sky-400" },
  sql_transform: { border: "border-violet-500/50", icon: "text-violet-400" },
  spark: { border: "border-orange-500/50", icon: "text-orange-400" },
  container: { border: "border-cyan-500/50", icon: "text-cyan-400" },
  // waiting reads as a distinct colour on the canvas: a graph that is "stuck" on
  // a sensor is behaving correctly, and should not look like a stuck task
  sensor: { border: "border-indigo-500/50", icon: "text-indigo-400" },
  subworkflow: { border: "border-fuchsia-500/50", icon: "text-fuchsia-400" },
  action: { border: "border-amber-500/50", icon: "text-amber-400" },
  // a model call costs money and can answer differently twice — it should not
  // look like the deterministic tasks around it
  model: { border: "border-purple-500/50", icon: "text-purple-400" },
};

type DagNodeData = { task: TaskSpec };

function DagNode({ data, selected }: NodeProps<DagNodeData>) {
  const { task } = data;
  const Icon = KIND_ICON[task.run.kind];
  const style = KIND_STYLE[task.run.kind];
  return (
    <div
      className={cn(
        "rounded-lg border-2 bg-card px-3 py-2.5 w-56 shadow-sm transition-colors",
        style.border,
        selected && "border-primary",
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !bg-muted-foreground !border-background"
      />
      <div className="flex items-center gap-2">
        <Icon className={cn("h-4 w-4 shrink-0", style.icon)} />
        <span className="text-xs font-semibold truncate flex-1">{task.name}</span>
      </div>
      <div className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
        {TASK_KIND_LABEL[task.run.kind]} · {task.id}
      </div>
      <div className="mt-1.5 text-[10px] font-mono text-muted-foreground truncate">{taskSummary(task)}</div>
      {task.when && (
        <div className="mt-1 text-[10px] font-mono text-amber-500 truncate">when {task.when}</div>
      )}
      {/* W4/W5 — how many times it runs, what throttles it, and where it lands */}
      {(task.mapOver || task.pool || (task.executor && task.executor.kind !== "inline")) && (
        <div className="mt-1 flex flex-wrap gap-1">
          {task.mapOver && (
            <span className="rounded bg-primary/10 px-1 text-[9px] font-mono text-primary">
              ×N over {task.mapOver.from ?? task.needs[0] ?? "?"}
            </span>
          )}
          {task.pool && (
            <span className="rounded bg-muted px-1 text-[9px] font-mono text-muted-foreground">
              pool {task.pool}
            </span>
          )}
          {task.executor && task.executor.kind !== "inline" && (
            <span className="rounded bg-violet-500/10 px-1 text-[9px] font-mono text-violet-400">
              {task.executor.kind === "node"
                ? `node ${task.executor.roleTag ?? ""}`
                : task.executor.kind}
            </span>
          )}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !bg-primary !border-background" />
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
          .map((need) => ({
            id: `${need}->${task.id}`,
            source: need,
            target: task.id,
            type: "smoothstep",
            style: { stroke: "var(--border)", strokeWidth: 1.5 },
            markerEnd: { type: MarkerType.ArrowClosed, color: "var(--muted-foreground)" },
          })),
      ),
    [tasks],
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
      const stem = kind === "saved-search" ? "search" : kind === "sql_transform" ? "sql" : kind;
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
    <div className="flex-1 flex min-h-0">
      {/* Palette */}
      <div className="w-56 border-r border-border bg-card overflow-y-auto shrink-0 p-3 space-y-1">
        <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Add task
        </div>
        {PALETTE.map((entry) => {
          const Icon = KIND_ICON[entry.kind];
          return (
            <button
              key={entry.kind}
              className="w-full flex items-start gap-2.5 rounded-md border border-transparent px-2 py-1.5 text-left hover:bg-muted hover:border-border transition-colors"
              onClick={() => addTask(entry.kind)}
            >
              <Icon className={cn("h-4 w-4 mt-0.5 shrink-0", KIND_STYLE[entry.kind].icon)} />
              <div className="min-w-0">
                <div className="text-xs font-medium">{TASK_KIND_LABEL[entry.kind]}</div>
                <div className="text-[10px] text-muted-foreground truncate">{entry.description}</div>
              </div>
              <Plus className="h-3 w-3 mt-1 shrink-0 text-muted-foreground" />
            </button>
          );
        })}
        <div className="pt-3 text-[11px] text-muted-foreground px-1 leading-relaxed">
          Drag from a task&apos;s right handle to another task&apos;s left handle to make it wait for that one.
          Select an edge and press Backspace to remove the dependency.
        </div>
      </div>

      {/* Canvas */}
      <div className="flex-1 min-w-0">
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
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
          <Controls />
        </ReactFlow>
      </div>

      {/* Inspector */}
      <div className="w-80 border-l border-border bg-card overflow-y-auto shrink-0">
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
          <div className="flex flex-col items-center justify-center h-full p-6 text-center space-y-3">
            <WorkflowIcon className="h-8 w-8 text-muted-foreground/40" />
            <p className="text-sm font-medium">No task selected</p>
            <p className="text-xs text-muted-foreground">
              Add tasks from the palette, connect them, then click one to configure it. Tasks with no shared
              ancestor run in parallel.
            </p>
            <Badge variant="outline" className="text-[10px]">
              {tasks.length} task{tasks.length === 1 ? "" : "s"}
            </Badge>
          </div>
        )}
      </div>
    </div>
  );
}
