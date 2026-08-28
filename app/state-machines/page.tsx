"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "reactflow";
import "reactflow/dist/style.css";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  CircleDot,
  CircleCheck,
  Circle,
  Plus,
  Trash2,
  Database,
  Globe,
  Workflow,
  GitFork,
  Play,
  Square,
  Zap,
  Filter,
  Save,
  ArrowRight,
  Pencil,
  ShieldCheck,
  AlertTriangle,
  X,
  ListChecks,
} from "lucide-react";
import { WorkflowDesigner, newWorkflow, type WorkflowDef } from "@/components/workflow/WorkflowDesigner";
import { api, isApiError } from "@/lib/api";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useStateMachines,
  useStateMachine,
  useMachineInstances,
  useCreateStateMachine,
  useUpdateStateMachine,
  useDeleteStateMachine,
} from "@/hooks/api/useStateMachines";
import type {
  StateMachine,
  MachineDefinition,
  MachineState,
  MachineTransition,
  MachineTransitionCondition,
  MachineAction,
} from "@/lib/api/endpoints/state-machines";

// ─── Types ────────────────────────────────────────────────────────────────

type StateKind = "initial" | "normal" | "final";

type StateData = {
  label: string;
  kind: StateKind;
  description: string;
  /** Actions fired automatically when the machine enters this state. */
  triggers: TransitionAction[];
  active?: boolean;
};

type ActionType = "sql" | "webhook" | "workflow";

type TransitionAction = {
  id: string;
  type: ActionType;
  // sql
  dataSource: string;
  query: string;
  // webhook / api
  method: string;
  url: string;
  body: string;
  // workflow
  workflowId: string;
};

type Condition = {
  id: string;
  field: string;
  operator: string;
  value: string;
};

type TransitionData = {
  event: string;
  conditionLogic: "AND" | "OR";
  conditions: Condition[];
  actions: TransitionAction[];
};

// ─── Mock reference data ──────────────────────────────────────────────────

const DATA_SOURCES = ["pg-analytics", "mysql-legacy", "es-prod-cluster"];
const OPERATORS = ["==", "!=", ">", ">=", "<", "<=", "contains", "exists"];
const seedWorkflows = (): WorkflowDef[] => [
  { ...newWorkflow("Daily Error Report"), id: "wf-1" },
  { ...newWorkflow("High CPU Alert"), id: "wf-2" },
  { ...newWorkflow("Data Cleanup"), id: "wf-3" },
];

const ACTION_META: Record<ActionType, { label: string; icon: React.ElementType; color: string }> = {
  sql: { label: "SQL Query", icon: Database, color: "text-sky-400" },
  webhook: { label: "Webhook / API", icon: Globe, color: "text-violet-400" },
  workflow: { label: "Trigger Workflow", icon: Workflow, color: "text-emerald-400" },
};

const KIND_META: Record<StateKind, { label: string; icon: React.ElementType; ring: string }> = {
  initial: { label: "Initial", icon: CircleDot, ring: "border-emerald-500/60" },
  normal: { label: "Intermediate", icon: Circle, ring: "border-border" },
  final: { label: "Final", icon: CircleCheck, ring: "border-primary/60" },
};

const uid = () => crypto.randomUUID().slice(0, 8);

const newAction = (type: ActionType): TransitionAction => ({
  id: `act-${uid()}`,
  type,
  dataSource: DATA_SOURCES[0],
  query: "UPDATE orders SET status = :state WHERE id = :entity_id;",
  method: "POST",
  url: "https://hooks.example.com/notify",
  body: '{ "event": "{{event}}", "entity": "{{entity_id}}" }',
  workflowId: "wf-1",
});

const newCondition = (): Condition => ({
  id: `cond-${uid()}`,
  field: "amount",
  operator: ">",
  value: "0",
});

// ─── API ⇄ flow mapping ───────────────────────────────────────────────────
// The editor works with flat local shapes (StateData/TransitionData/
// TransitionAction/Condition). The API stores richer union shapes
// (MachineState/MachineTransition/MachineAction). These helpers translate
// between the two and persist node positions into the machine `layout`.

/** API MachineAction (discriminated union) → flat editor TransitionAction. */
function actionFromApi(a: MachineAction): TransitionAction {
  const base = newAction(a.type);
  if (a.type === "sql") return { ...base, id: `act-${uid()}`, type: "sql", dataSource: a.sourceId, query: a.query };
  if (a.type === "webhook")
    return { ...base, id: `act-${uid()}`, type: "webhook", method: a.method ?? "POST", url: a.url, body: a.body ?? "" };
  return { ...base, id: `act-${uid()}`, type: "workflow", workflowId: a.workflowId };
}

/** Flat editor TransitionAction → API MachineAction. */
function actionToApi(a: TransitionAction): MachineAction {
  if (a.type === "sql") return { type: "sql", sourceId: a.dataSource, query: a.query };
  if (a.type === "webhook")
    return {
      type: "webhook",
      method: (a.method as "GET" | "POST" | "PUT" | "PATCH" | "DELETE") || "POST",
      url: a.url,
      body: a.body,
    };
  return { type: "workflow", workflowId: a.workflowId };
}

function conditionFromApi(c: MachineTransitionCondition): Condition {
  return {
    id: `cond-${uid()}`,
    field: c.field,
    operator: c.operator,
    value: c.value == null ? "" : String(c.value),
  };
}

function conditionToApi(c: Condition): MachineTransitionCondition {
  return {
    field: c.field,
    operator: c.operator as MachineTransitionCondition["operator"],
    value: c.value,
  };
}

/** Read a persisted {x,y} for a state id out of the machine `layout` blob. */
function layoutPosition(layout: StateMachine["layout"], id: string): { x: number; y: number } | null {
  if (!layout || typeof layout !== "object") return null;
  const entry = (layout as Record<string, unknown>)[id];
  if (entry && typeof entry === "object") {
    const p = entry as { x?: unknown; y?: unknown };
    if (typeof p.x === "number" && typeof p.y === "number") return { x: p.x, y: p.y };
  }
  return null;
}

/** StateMachine → React Flow nodes + edges. Uses sm.layout for positions,
 *  else falls back to a grid. `transitions` are full edges carrying TransitionData. */
function machineToFlow(sm: StateMachine): { nodes: Node<StateData>[]; transitions: Edge<TransitionData>[] } {
  const states = sm.definition?.states ?? [];
  const transitions = sm.definition?.transitions ?? [];

  const nodes: Node<StateData>[] = states.map((s, i) => ({
    id: s.id,
    type: "state",
    position: layoutPosition(sm.layout, s.id) ?? { x: (i % 4) * 240, y: Math.floor(i / 4) * 160 },
    data: {
      label: s.label ?? s.id,
      kind: s.kind ?? "normal",
      description: s.description ?? "",
      triggers: (s.entryActions ?? []).map(actionFromApi),
    },
  }));

  const edges: Edge<TransitionData>[] = transitions.map((t) => ({
    id: t.id,
    source: t.from,
    target: t.to,
    type: "smoothstep",
    data: {
      event: t.event,
      conditionLogic: t.conditionLogic ?? "AND",
      conditions: (t.conditions ?? []).map(conditionFromApi),
      actions: (t.actions ?? []).map(actionFromApi),
    },
  }));

  return { nodes, transitions: edges };
}

/** React Flow nodes + edges → API MachineDefinition (inverse of machineToFlow). */
function flowToDefinition(nodes: Node<StateData>[], edges: Edge<TransitionData>[]): MachineDefinition {
  const states: MachineState[] = nodes.map((n) => ({
    id: n.id,
    label: n.data.label,
    kind: n.data.kind,
    description: n.data.description,
    entryActions: (n.data.triggers ?? []).map(actionToApi),
  }));

  const transitions: MachineTransition[] = edges.map((e) => {
    const d = e.data as TransitionData;
    return {
      id: e.id,
      from: e.source,
      to: e.target,
      event: d?.event ?? "event",
      conditionLogic: d?.conditionLogic ?? "AND",
      conditions: (d?.conditions ?? []).map(conditionToApi),
      actions: (d?.actions ?? []).map(actionToApi),
    };
  });

  return { states, transitions };
}

/** Persist current node positions as the machine `layout` blob. */
function flowToLayout(nodes: Node<StateData>[]): Record<string, unknown> {
  return Object.fromEntries(
    nodes.map((n, i) => [
      n.id,
      {
        x: Number.isFinite(n.position?.x) ? n.position.x : 140 + (i % 4) * 220,
        y: Number.isFinite(n.position?.y) ? n.position.y : 120 + Math.floor(i / 4) * 140,
      },
    ]),
  );
}

// ─── Custom state node ────────────────────────────────────────────────────

function StateNode({ data, selected }: NodeProps<StateData>) {
  const meta = KIND_META[data.kind];
  const Icon = meta.icon;
  return (
    <div
      className={cn(
        "rounded-lg border-2 bg-card px-4 py-3 min-w-[150px] shadow-sm transition-colors",
        meta.ring,
        selected && "border-primary",
        data.active && "border-amber-500 shadow-[0_0_18px_-2px] shadow-amber-500/40"
      )}
    >
      <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !bg-muted-foreground !border-background" />
      <div className="flex items-center gap-2">
        <Icon
          className={cn(
            "h-4 w-4 shrink-0",
            data.kind === "initial" ? "text-emerald-500" : data.kind === "final" ? "text-primary" : "text-muted-foreground",
            data.active && "text-amber-500"
          )}
        />
        <span className="text-sm font-semibold">{data.label}</span>
      </div>
      <div className="mt-1 text-[10px] uppercase tracking-wider text-muted-foreground">{meta.label} state</div>
      {data.triggers?.length > 0 && (
        <div className="mt-2 flex items-center gap-1.5 border-t border-border/60 pt-1.5">
          <Zap className="h-3 w-3 text-amber-500 shrink-0" />
          {data.triggers.map((t) => {
            const am = ACTION_META[t.type];
            const AIcon = am.icon;
            return <AIcon key={t.id} className={cn("h-3 w-3 shrink-0", am.color)} />;
          })}
          <span className="text-[9px] text-muted-foreground">on enter</span>
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !bg-primary !border-background" />
    </div>
  );
}

const nodeTypes: NodeTypes = { state: StateNode };

// ─── Page ─────────────────────────────────────────────────────────────────

export default function StateMachinesPage() {
  const qc = useQueryClient();

  // ── Machines list + selection ──────────────────────────────────────────
  const machinesQ = useStateMachines();
  const machines = machinesQ.data?.items ?? [];
  const [selectedMachineId, setSelectedMachineId] = useState<string | null>(null);
  const machineQ = useStateMachine(selectedMachineId ?? "");

  const createMachine = useCreateStateMachine();
  const updateMachine = useUpdateStateMachine();
  const deleteMachine = useDeleteStateMachine();

  const [machineName, setMachineName] = useState("New Machine");
  const [nodes, setNodes, onNodesChange] = useNodesState<StateData>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<TransitionData>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[] | null>(null);

  // Load a machine's definition into the editor when it (re)loads. Keyed on
  // id + updatedAt so a background refetch of unchanged data won't clobber edits.
  const loadedKey = useRef<string | null>(null);
  useEffect(() => {
    const sm = machineQ.data;
    if (!sm) return;
    const key = `${sm.id}:${sm.updatedAt}`;
    if (loadedKey.current === key) return;
    loadedKey.current = key;
    const { nodes: n, transitions: e } = machineToFlow(sm);
    setNodes(n);
    setEdges(e);
    setMachineName(sm.name);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setValidationErrors(null);
  }, [machineQ.data, setNodes, setEdges]);

  const startNewMachine = () => {
    setSelectedMachineId(null);
    loadedKey.current = null;
    setNodes([]);
    setEdges([]);
    setMachineName("New Machine");
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setValidationErrors(null);
    stopSimulation();
  };

  // ── Save / delete ──────────────────────────────────────────────────────
  const saveMachine = async () => {
    const definition = flowToDefinition(nodes, edges);
    const layout = flowToLayout(nodes);
    // Client-side guard: server validation requires exactly one `initial` state.
    // Surface it before the round-trip so the fix is obvious.
    if (nodes.length > 0) {
      const initialCount = nodes.filter((n) => n.data.kind === "initial").length;
      if (initialCount === 0) {
        toast.error("Mark one state as Initial (its Type) — the machine needs an entry point.", "No initial state");
        return;
      }
      if (initialCount > 1) {
        toast.error(`${initialCount} states are marked Initial — only one entry point is allowed.`, "Multiple initial states");
        return;
      }
    }
    try {
      if (selectedMachineId) {
        await updateMachine.mutateAsync({ id: selectedMachineId, body: { name: machineName, definition, layout } });
        loadedKey.current = null; // allow reload after server bumps updatedAt
        toast.success("Machine saved");
      } else {
        const created = await createMachine.mutateAsync({
          name: machineName,
          definition,
          layout,
          status: "active",
        });
        loadedKey.current = null;
        setSelectedMachineId(created.id);
        toast.success("Machine created");
      }
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to save machine", "Save failed");
    }
  };

  const removeMachine = async () => {
    if (!selectedMachineId) return;
    if (!window.confirm("Delete this state machine? This cannot be undone.")) return;
    try {
      await deleteMachine.mutateAsync(selectedMachineId);
      toast.success("Machine deleted");
      startNewMachine();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete machine", "Delete failed");
    }
  };

  // ── Validate ───────────────────────────────────────────────────────────
  const validateM = useMutation({
    mutationFn: (id: string) => api.stateMachines.validate(id),
  });
  const validateMachine = async () => {
    if (!selectedMachineId) {
      toast.info("Save the machine before validating.");
      return;
    }
    try {
      const res = await validateM.mutateAsync(selectedMachineId);
      if (res.ok) {
        setValidationErrors(null);
        toast.success("Machine definition is valid");
      } else {
        setValidationErrors(res.errors);
        toast.error(`${res.errors.length} validation error(s) found`, "Invalid definition");
      }
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Validation failed");
    }
  };

  // Workflows (designable inline, bottom panel)
  const [workflows, setWorkflows] = useState<WorkflowDef[]>(seedWorkflows);
  const [designingWorkflowId, setDesigningWorkflowId] = useState<string | null>(null);
  const designingWorkflow = workflows.find((w) => w.id === designingWorkflowId) ?? null;

  const updateWorkflow = useCallback(
    (wf: WorkflowDef) => setWorkflows((wfs) => wfs.map((w) => (w.id === wf.id ? wf : w))),
    []
  );

  const createWorkflow = (event: string): string => {
    const wf = newWorkflow(`On ${event}`, { machine: machineName, event });
    setWorkflows((wfs) => [...wfs, wf]);
    setDesigningWorkflowId(wf.id);
    return wf.id;
  };

  // ── Simulation via real machine instances ──────────────────────────────
  const [simulating, setSimulating] = useState(false);
  const [activeInstanceId, setActiveInstanceId] = useState<string | null>(null);
  const [newBusinessKey, setNewBusinessKey] = useState("");
  const [simLog, setSimLog] = useState<string[]>([]);

  const instancesQ = useMachineInstances(simulating ? selectedMachineId ?? "" : "");
  const instances = instancesQ.data?.items ?? [];
  const activeInstance = instances.find((i) => i.id === activeInstanceId) ?? null;
  const currentStateId = activeInstance?.currentState ?? null;

  const invalidateInstances = () => qc.invalidateQueries({ queryKey: ["state-machines"] });

  const createInstanceM = useMutation({
    mutationFn: (vars: { id: string; businessKey: string }) =>
      api.stateMachines.instances.create(vars.id, { businessKey: vars.businessKey }),
    onSuccess: invalidateInstances,
  });

  const sendEventM = useMutation({
    mutationFn: (vars: { instanceId: string; event: string }) =>
      api.stateMachines.instances.sendEvent(vars.instanceId, { event: vars.event }),
    onSuccess: invalidateInstances,
  });

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) ?? null;

  // Edge labels + styling derived from data
  const displayEdges = useMemo(
    () =>
      edges.map((e) => {
        const active = simulating && currentStateId === e.source;
        return {
          ...e,
          label: e.data?.event ?? "event",
          labelStyle: { fill: "var(--muted-foreground)", fontSize: 10, fontFamily: "var(--font-mono, monospace)" },
          labelBgStyle: { fill: "var(--card)", fillOpacity: 0.9 },
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 4,
          animated: active,
          style: {
            stroke: e.id === selectedEdgeId ? "var(--primary)" : active ? "#f59e0b" : "var(--border)",
            strokeWidth: e.id === selectedEdgeId || active ? 2 : 1.5,
          },
          markerEnd: { type: MarkerType.ArrowClosed, color: e.id === selectedEdgeId ? "var(--primary)" : "var(--muted-foreground)" },
        };
      }),
    [edges, selectedEdgeId, simulating, currentStateId]
  );

  const displayNodes = useMemo(
    () =>
      nodes.map((n) => ({
        ...n,
        data: { ...n.data, active: simulating && currentStateId === n.id },
      })),
    [nodes, simulating, currentStateId]
  );

  // ─── Graph mutations ────────────────────────────────────────────────────

  const onConnect = useCallback(
    (connection: Connection) => {
      const id = `t-${uid()}`;
      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            id,
            type: "smoothstep",
            data: { event: "new.event", conditionLogic: "AND", conditions: [], actions: [] } satisfies TransitionData,
          },
          eds
        )
      );
      setSelectedEdgeId(id);
      setSelectedNodeId(null);
    },
    [setEdges]
  );

  const addState = () => {
    const id = `state-${uid()}`;
    setNodes((nds) => {
      // First state becomes the machine's entry point (exactly one `initial`
      // state is required by server validation).
      const isFirst = nds.length === 0;
      return [
        ...nds,
        {
          id,
          type: "state",
          position: { x: 200 + Math.round(nds.length * 40) % 400, y: 380 },
          data: {
            label: isFirst ? "Start" : `State ${nds.length + 1}`,
            kind: isFirst ? "initial" : "normal",
            description: "",
            triggers: [],
          },
        },
      ];
    });
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
  };

  const updateNodeData = (id: string, patch: Partial<StateData>) =>
    setNodes((nds) => nds.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)));

  const updateEdgeData = (id: string, patch: Partial<TransitionData>) =>
    setEdges((eds) =>
      eds.map((e) => (e.id === id ? { ...e, data: { ...(e.data as TransitionData), ...patch } } : e))
    );

  const deleteSelected = () => {
    if (selectedNodeId) {
      setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId));
      setEdges((eds) => eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId));
      setSelectedNodeId(null);
    } else if (selectedEdgeId) {
      setEdges((eds) => eds.filter((e) => e.id !== selectedEdgeId));
      setSelectedEdgeId(null);
    }
  };

  // ─── Simulation ─────────────────────────────────────────────────────────

  const actionLines = useCallback(
    (actions: TransitionAction[], prefix: string) =>
      actions.map((a) => {
        if (a.type === "sql") return `${prefix} SQL on ${a.dataSource}: ${a.query.slice(0, 48)}…`;
        if (a.type === "webhook") return `${prefix} ${a.method} ${a.url}`;
        return `${prefix} workflow "${workflows.find((w) => w.id === a.workflowId)?.name ?? a.workflowId}" triggered`;
      }),
    [workflows]
  );

  const startSimulation = () => {
    if (!selectedMachineId) {
      toast.info("Save the machine before running instances.");
      return;
    }
    setSimulating(true);
    setSimLog(["▶ instances loaded — create one or pick an existing instance to drive."]);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  };

  const stopSimulation = () => {
    setSimulating(false);
    setActiveInstanceId(null);
    setNewBusinessKey("");
    setSimLog([]);
  };

  const createInstance = async () => {
    if (!selectedMachineId) return;
    const businessKey = newBusinessKey.trim() || `run-${uid()}`;
    try {
      const inst = await createInstanceM.mutateAsync({ id: selectedMachineId, businessKey });
      setActiveInstanceId(inst.id);
      setNewBusinessKey("");
      setSimLog((log) => [...log, `▶ instance "${inst.businessKey}" created in "${inst.currentState}"`]);
      toast.success(`Instance "${inst.businessKey}" created`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create instance");
    }
  };

  const fireTransition = async (edge: Edge<TransitionData>) => {
    if (!activeInstanceId || !edge.data) {
      toast.info("Pick or create an instance first.");
      return;
    }
    try {
      const res = await sendEventM.mutateAsync({ instanceId: activeInstanceId, event: edge.data.event });
      if (res.transitioned) {
        const target = nodes.find((n) => n.id === res.to);
        setSimLog((log) => [
          ...log,
          `⚡ event "${edge.data!.event}" → ${res.from} → ${res.to}`,
          ...actionLines(target?.data.triggers ?? [], "⚡ on-enter:"),
        ]);
        toast.success(`${res.from} → ${res.to}`, "Transition");
      } else {
        setSimLog((log) => [...log, `✗ event "${edge.data!.event}" — no transition from ${res.from}`]);
        toast.info("Event did not trigger a transition");
      }
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to send event");
    }
  };

  const availableTransitions = simulating && currentStateId
    ? edges.filter((e) => e.source === currentStateId)
    : [];

  // ─── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="flex-1 flex h-full overflow-hidden bg-background">
      {/* Machines list rail */}
      <div className="w-56 border-r border-border bg-card flex flex-col shrink-0">
        <div className="flex h-14 items-center justify-between border-b border-border px-3 shrink-0">
          <span className="text-sm font-semibold">State Machines</span>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={startNewMachine} title="New machine">
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto">
          <QueryState
            isLoading={machinesQ.isLoading}
            isError={machinesQ.isError}
            error={machinesQ.error}
            isEmpty={machines.length === 0}
            emptyIcon={GitFork}
            emptyTitle="No machines"
            emptyText="Create one with the + button."
            onRetry={() => machinesQ.refetch()}
          >
            <div className="p-2 space-y-1">
              {machines.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setSelectedMachineId(m.id)}
                  className={cn(
                    "w-full text-left rounded-md px-2.5 py-2 text-sm transition-colors",
                    m.id === selectedMachineId ? "bg-primary/10 text-primary" : "hover:bg-muted/60"
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <GitFork className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate font-medium">{m.name}</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 pl-5.5 text-[10px] text-muted-foreground">
                    <Badge
                      variant="outline"
                      className={cn(
                        "h-4 px-1 text-[9px]",
                        m.status === "active" ? "border-emerald-500 text-emerald-500" : "border-amber-500 text-amber-500"
                      )}
                    >
                      {m.status}
                    </Badge>
                    <span>{m.definition?.states?.length ?? 0} states</span>
                  </div>
                </button>
              ))}
            </div>
          </QueryState>
        </div>
      </div>

      {/* Editor column */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Header */}
      <div className="flex h-14 items-center justify-between border-b border-border px-4 shrink-0 gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <GitFork className="h-5 w-5 text-primary shrink-0" />
          <Input
            value={machineName}
            onChange={(e) => setMachineName(e.target.value)}
            className="h-8 w-56 font-semibold"
          />
          <Badge variant="outline" className="text-xs shrink-0">
            {nodes.length} states · {edges.length} transitions
          </Badge>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {simulating ? (
            <Button variant="outline" size="sm" onClick={stopSimulation}>
              <Square className="mr-2 h-3.5 w-3.5" />
              Stop Simulation
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={startSimulation}>
              <Play className="mr-2 h-3.5 w-3.5" />
              Simulate
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={addState}>
            <Plus className="mr-2 h-3.5 w-3.5" />
            Add State
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={validateMachine}
            disabled={validateM.isPending || !selectedMachineId}
          >
            <ShieldCheck className="mr-2 h-3.5 w-3.5" />
            {validateM.isPending ? "Validating…" : "Validate"}
          </Button>
          {selectedMachineId && (
            <Button
              variant="outline"
              size="sm"
              className="text-destructive"
              onClick={removeMachine}
              disabled={deleteMachine.isPending}
            >
              <Trash2 className="mr-2 h-3.5 w-3.5" />
              Delete
            </Button>
          )}
          <Button size="sm" onClick={saveMachine} disabled={createMachine.isPending || updateMachine.isPending}>
            <Save className="mr-2 h-3.5 w-3.5" />
            {createMachine.isPending || updateMachine.isPending
              ? "Saving…"
              : selectedMachineId
                ? "Save Machine"
                : "Create Machine"}
          </Button>
        </div>
      </div>

      {/* Validation errors banner */}
      {validationErrors && validationErrors.length > 0 && (
        <div className="border-b border-destructive/40 bg-destructive/10 px-4 py-2.5 shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-destructive">
              <AlertTriangle className="h-3.5 w-3.5" />
              {validationErrors.length} validation error(s)
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 text-destructive"
              onClick={() => setValidationErrors(null)}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
          <ul className="mt-1.5 space-y-0.5 pl-5 text-[11px] text-destructive/90 list-disc">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex-1 flex flex-col min-h-0">
        <div className={cn("flex min-h-0", designingWorkflow ? "h-[55%]" : "flex-1")}>
        {/* Canvas */}
        <div className="flex-1 min-w-0 relative">
          <ReactFlow
            nodes={displayNodes}
            edges={displayEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, n) => {
              setSelectedNodeId(n.id);
              setSelectedEdgeId(null);
            }}
            onEdgeClick={(_, e) => {
              setSelectedEdgeId(e.id);
              setSelectedNodeId(null);
            }}
            onPaneClick={() => {
              setSelectedNodeId(null);
              setSelectedEdgeId(null);
            }}
            fitView
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
            <Controls />
          </ReactFlow>

          {/* Simulation overlay — driven by real machine instances */}
          {simulating && (
            <div className="absolute bottom-4 left-4 w-[26rem] max-h-[26rem] rounded-lg border border-border bg-card/95 backdrop-blur p-3 space-y-2 flex flex-col">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground shrink-0">
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                Instances — run &amp; drive the machine
              </div>

              {/* Create instance */}
              <div className="flex items-center gap-1.5 shrink-0">
                <Input
                  value={newBusinessKey}
                  onChange={(e) => setNewBusinessKey(e.target.value)}
                  placeholder="business key (optional)"
                  className="h-7 text-[11px] font-mono flex-1"
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-[11px] shrink-0"
                  onClick={createInstance}
                  disabled={createInstanceM.isPending}
                >
                  <Plus className="mr-1 h-3 w-3" />
                  New instance
                </Button>
              </div>

              {/* Instance picker */}
              <div className="shrink-0 max-h-24 overflow-y-auto rounded border border-border/60 bg-muted/30">
                <QueryState
                  isLoading={instancesQ.isLoading}
                  isError={instancesQ.isError}
                  error={instancesQ.error}
                  isEmpty={instances.length === 0}
                  emptyIcon={ListChecks}
                  emptyTitle="No instances yet"
                  emptyText="Create one above."
                  onRetry={() => instancesQ.refetch()}
                  className="py-6"
                >
                  <div className="divide-y divide-border/50">
                    {instances.map((inst) => (
                      <button
                        key={inst.id}
                        onClick={() => setActiveInstanceId(inst.id)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-[11px] transition-colors",
                          inst.id === activeInstanceId ? "bg-primary/10 text-primary" : "hover:bg-muted/60"
                        )}
                      >
                        <span className="truncate font-mono">{inst.businessKey}</span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          <span className="text-muted-foreground">{inst.currentState}</span>
                          <Badge
                            variant="outline"
                            className={cn(
                              "h-4 px-1 text-[9px]",
                              inst.status === "running"
                                ? "border-emerald-500 text-emerald-500"
                                : inst.status === "failed"
                                  ? "border-destructive text-destructive"
                                  : "border-border text-muted-foreground"
                            )}
                          >
                            {inst.status}
                          </Badge>
                        </span>
                      </button>
                    ))}
                  </div>
                </QueryState>
              </div>

              {/* Fire event */}
              <div className="flex flex-wrap gap-1.5 shrink-0">
                {!activeInstance && (
                  <span className="text-xs text-muted-foreground">Select an instance to fire events.</span>
                )}
                {activeInstance && availableTransitions.length === 0 && (
                  <span className="text-xs text-muted-foreground">
                    No outgoing transitions from &quot;{currentStateId}&quot;.
                  </span>
                )}
                {activeInstance &&
                  availableTransitions.map((e) => (
                    <Button
                      key={e.id}
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs font-mono"
                      onClick={() => fireTransition(e)}
                      disabled={sendEventM.isPending}
                    >
                      <Zap className="mr-1.5 h-3 w-3 text-amber-500" />
                      {e.data?.event}
                    </Button>
                  ))}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto rounded bg-muted/50 p-2 font-mono text-[10px] leading-relaxed text-muted-foreground space-y-0.5">
                {simLog.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Inspector panel */}
        <div className="w-96 border-l border-border bg-card overflow-y-auto shrink-0">
          {selectedNode && (
            <StateInspector
              node={selectedNode}
              workflows={workflows}
              designingWorkflowId={designingWorkflowId}
              onChange={(patch) => updateNodeData(selectedNode.id, patch)}
              onDelete={deleteSelected}
              onDesignWorkflow={setDesigningWorkflowId}
              onCreateWorkflow={createWorkflow}
            />
          )}
          {selectedEdge && (
            <TransitionInspector
              edge={selectedEdge}
              nodes={nodes}
              workflows={workflows}
              designingWorkflowId={designingWorkflowId}
              onChange={(patch) => updateEdgeData(selectedEdge.id, patch)}
              onDelete={deleteSelected}
              onDesignWorkflow={setDesigningWorkflowId}
              onCreateWorkflow={createWorkflow}
            />
          )}
          {!selectedNode && !selectedEdge && (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center space-y-3">
              <GitFork className="h-10 w-10 text-muted-foreground/40" />
              <p className="text-sm font-medium">Nothing selected</p>
              <p className="text-xs text-muted-foreground">
                Click a state to edit it, click a transition to configure its event, conditions and actions, or drag
                between state handles to create a new transition.
              </p>
            </div>
          )}
        </div>
        </div>

        {/* Inline workflow designer */}
        {designingWorkflow && (
          <div className="h-[45%] border-t border-border flex flex-col min-h-0">
            <WorkflowDesigner
              key={designingWorkflow.id}
              workflow={designingWorkflow}
              onChange={updateWorkflow}
              onClose={() => setDesigningWorkflowId(null)}
            />
          </div>
        )}
      </div>
      </div>
    </div>
  );
}

// ─── State inspector ──────────────────────────────────────────────────────

function StateInspector({
  node,
  workflows,
  designingWorkflowId,
  onChange,
  onDelete,
  onDesignWorkflow,
  onCreateWorkflow,
}: {
  node: Node<StateData>;
  workflows: WorkflowDef[];
  designingWorkflowId: string | null;
  onChange: (patch: Partial<StateData>) => void;
  onDelete: () => void;
  onDesignWorkflow: (id: string | null) => void;
  onCreateWorkflow: (event: string) => string;
}) {
  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">State</h2>
        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={onDelete}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="space-y-2">
        <Label className="text-xs">Name</Label>
        <Input value={node.data.label} onChange={(e) => onChange({ label: e.target.value })} className="h-8 text-sm" />
      </div>

      <div className="space-y-2">
        <Label className="text-xs">Type</Label>
        <Select value={node.data.kind} onValueChange={(v) => onChange({ kind: (v as StateKind) ?? "normal" })}>
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(KIND_META) as StateKind[]).map((k) => (
              <SelectItem key={k} value={k}>
                {KIND_META[k].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[11px] text-muted-foreground">
          Initial: entry point of machine. Final: terminal, no outgoing transitions expected.
        </p>
      </div>

      <div className="space-y-2">
        <Label className="text-xs">Description</Label>
        <Textarea
          value={node.data.description}
          onChange={(e) => onChange({ description: e.target.value })}
          className="text-xs min-h-20"
          placeholder="What this state means for the entity…"
        />
      </div>

      <Separator />

      <ActionsSection
        title="Triggers on enter"
        emptyText="No triggers — nothing fires when the machine enters this state."
        actions={node.data.triggers ?? []}
        workflows={workflows}
        designingWorkflowId={designingWorkflowId}
        onActionsChange={(triggers) => onChange({ triggers })}
        onDesignWorkflow={onDesignWorkflow}
        onCreateWorkflow={() => onCreateWorkflow(`enter ${node.data.label}`)}
      />
    </div>
  );
}

// ─── Transition inspector ─────────────────────────────────────────────────

function TransitionInspector({
  edge,
  nodes,
  workflows,
  designingWorkflowId,
  onChange,
  onDelete,
  onDesignWorkflow,
  onCreateWorkflow,
}: {
  edge: Edge<TransitionData>;
  nodes: Node<StateData>[];
  workflows: WorkflowDef[];
  designingWorkflowId: string | null;
  onChange: (patch: Partial<TransitionData>) => void;
  onDelete: () => void;
  onDesignWorkflow: (id: string | null) => void;
  onCreateWorkflow: (event: string) => string;
}) {
  const data = edge.data as TransitionData;
  const sourceLabel = nodes.find((n) => n.id === edge.source)?.data.label ?? edge.source;
  const targetLabel = nodes.find((n) => n.id === edge.target)?.data.label ?? edge.target;

  const updateCondition = (id: string, patch: Partial<Condition>) =>
    onChange({ conditions: data.conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  return (
    <div className="p-4 space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Transition</h2>
        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={onDelete}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="flex items-center gap-2 text-xs bg-muted/50 border border-border rounded-md px-3 py-2">
        <span className="font-medium">{sourceLabel}</span>
        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        <span className="font-medium">{targetLabel}</span>
      </div>

      <div className="space-y-2">
        <Label className="text-xs">Event name</Label>
        <Input
          value={data.event}
          onChange={(e) => onChange({ event: e.target.value })}
          className="h-8 text-xs font-mono"
          placeholder="e.g. payment.confirmed"
        />
      </div>

      <Separator />

      {/* Conditions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-muted-foreground" />
            Conditions
          </Label>
          <div className="flex items-center gap-1.5">
            {data.conditions.length > 1 && (
              <Select value={data.conditionLogic} onValueChange={(v) => onChange({ conditionLogic: (v as "AND" | "OR") ?? "AND" })}>
                <SelectTrigger className="h-6 text-[10px] w-16">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="AND">AND</SelectItem>
                  <SelectItem value="OR">OR</SelectItem>
                </SelectContent>
              </Select>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              onClick={() => onChange({ conditions: [...data.conditions, newCondition()] })}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {data.conditions.length === 0 && (
          <p className="text-[11px] text-muted-foreground">No conditions — transition fires on event alone.</p>
        )}

        {data.conditions.map((c) => (
          <div key={c.id} className="flex items-center gap-1.5">
            <Input
              value={c.field}
              onChange={(e) => updateCondition(c.id, { field: e.target.value })}
              className="h-7 text-[11px] font-mono flex-1"
              placeholder="field"
            />
            <Select value={c.operator} onValueChange={(v) => updateCondition(c.id, { operator: v ?? "==" })}>
              <SelectTrigger className="h-7 text-[11px] w-20 font-mono shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OPERATORS.map((op) => (
                  <SelectItem key={op} value={op} className="font-mono text-xs">
                    {op}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              value={c.value}
              onChange={(e) => updateCondition(c.id, { value: e.target.value })}
              className="h-7 text-[11px] font-mono flex-1"
              placeholder="value"
            />
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
              onClick={() => onChange({ conditions: data.conditions.filter((x) => x.id !== c.id) })}
            >
              <Trash2 className="h-3 w-3" />
            </Button>
          </div>
        ))}
      </div>

      <Separator />

      {/* Actions */}
      <ActionsSection
        title="Actions on transition"
        emptyText="No actions attached to this transition."
        actions={data.actions}
        workflows={workflows}
        designingWorkflowId={designingWorkflowId}
        onActionsChange={(actions) => onChange({ actions })}
        onDesignWorkflow={onDesignWorkflow}
        onCreateWorkflow={() => onCreateWorkflow(data.event)}
      />
    </div>
  );
}

// ─── Shared actions editor (used by state triggers + transition actions) ──

function ActionsSection({
  title,
  emptyText,
  actions,
  workflows,
  designingWorkflowId,
  onActionsChange,
  onDesignWorkflow,
  onCreateWorkflow,
}: {
  title: string;
  emptyText: string;
  actions: TransitionAction[];
  workflows: WorkflowDef[];
  designingWorkflowId: string | null;
  onActionsChange: (actions: TransitionAction[]) => void;
  onDesignWorkflow: (id: string | null) => void;
  onCreateWorkflow: () => string;
}) {
  const updateAction = (id: string, patch: Partial<TransitionAction>) =>
    onActionsChange(actions.map((a) => (a.id === id ? { ...a, ...patch } : a)));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label className="text-xs flex items-center gap-1.5">
          <Zap className="h-3.5 w-3.5 text-muted-foreground" />
          {title}
        </Label>
        <Select value="" onValueChange={(v) => v && onActionsChange([...actions, newAction(v as ActionType)])}>
          <SelectTrigger className="h-6 text-[10px] w-28">
            <SelectValue placeholder="+ Add action" />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(ACTION_META) as ActionType[]).map((t) => (
              <SelectItem key={t} value={t}>
                {ACTION_META[t].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {actions.length === 0 && <p className="text-[11px] text-muted-foreground">{emptyText}</p>}

      {actions.map((a) => {
        const meta = ACTION_META[a.type];
        const Icon = meta.icon;
        return (
          <div key={a.id} className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium">
                <Icon className={cn("h-3.5 w-3.5", meta.color)} />
                {meta.label}
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-muted-foreground hover:text-destructive"
                onClick={() => onActionsChange(actions.filter((x) => x.id !== a.id))}
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            </div>

            {a.type === "sql" && (
              <>
                <Select value={a.dataSource} onValueChange={(v) => updateAction(a.id, { dataSource: v ?? DATA_SOURCES[0] })}>
                  <SelectTrigger className="h-7 text-[11px] w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DATA_SOURCES.map((ds) => (
                      <SelectItem key={ds} value={ds}>
                        {ds}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Textarea
                  value={a.query}
                  onChange={(e) => updateAction(a.id, { query: e.target.value })}
                  className="text-[11px] font-mono min-h-16"
                  placeholder="SQL query — :entity_id, :state variables available"
                />
              </>
            )}

            {a.type === "webhook" && (
              <>
                <div className="flex gap-1.5">
                  <Select value={a.method} onValueChange={(v) => updateAction(a.id, { method: v ?? "POST" })}>
                    <SelectTrigger className="h-7 text-[11px] w-20 font-mono shrink-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                        <SelectItem key={m} value={m} className="font-mono text-xs">
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    value={a.url}
                    onChange={(e) => updateAction(a.id, { url: e.target.value })}
                    className="h-7 text-[11px] font-mono flex-1"
                    placeholder="https://…"
                  />
                </div>
                <Textarea
                  value={a.body}
                  onChange={(e) => updateAction(a.id, { body: e.target.value })}
                  className="text-[11px] font-mono min-h-14"
                  placeholder="Request body — {{event}}, {{entity_id}} templates available"
                />
              </>
            )}

            {a.type === "workflow" && (
              <>
                <div className="flex items-center gap-1.5">
                  <Select
                    value={a.workflowId}
                    onValueChange={(v) => updateAction(a.id, { workflowId: v ?? workflows[0]?.id ?? "" })}
                  >
                    <SelectTrigger className="h-7 text-[11px] flex-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {workflows.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn(
                      "h-7 text-[11px] shrink-0",
                      designingWorkflowId === a.workflowId && "border-primary text-primary"
                    )}
                    onClick={() =>
                      onDesignWorkflow(designingWorkflowId === a.workflowId ? null : a.workflowId)
                    }
                  >
                    <Pencil className="mr-1.5 h-3 w-3" />
                    Design
                  </Button>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 w-full text-[11px] text-muted-foreground"
                  onClick={() => {
                    const id = onCreateWorkflow();
                    updateAction(a.id, { workflowId: id });
                  }}
                >
                  <Plus className="mr-1.5 h-3 w-3" />
                  New workflow from here
                </Button>
                <p className="text-[10px] text-muted-foreground">
                  Design opens the workflow canvas below — edit steps without leaving this page.
                </p>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
