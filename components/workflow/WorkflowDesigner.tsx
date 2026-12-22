"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { EmptyState, Pill } from "@/components/ops";
import { useModels } from "@/hooks/api/useModels";
import { useDataSources } from "@/hooks/api/useDataSources";
import { useAlertRules } from "@/hooks/api/useAlerts";
import {
  Clock,
  Webhook,
  BellRing,
  GitFork,
  Database,
  Globe,
  Code2,
  Send,
  Split,
  Timer,
  Trash2,
  Play,
  Workflow,
  CheckCircle2,
  XCircle,
  Loader2,
  X,
  BrainCircuit,
} from "lucide-react";
import { isSqlSourceType } from "@/lib/sql-introspect";

// ─── Node catalog ─────────────────────────────────────────────────────────

export type WfKind =
  | "trigger-cron"
  | "trigger-webhook"
  | "trigger-alert"
  | "trigger-statemachine"
  | "trigger-model"
  | "action-model"
  | "action-sql"
  | "action-http"
  | "action-script"
  | "action-notify"
  | "logic-condition"
  | "logic-delay";

type Category = "trigger" | "action" | "logic";

type NodeStatus = "idle" | "running" | "success" | "error";

export type WfNodeData = {
  kind: WfKind;
  label: string;
  config: Record<string, string>;
  status: NodeStatus;
};

export type WorkflowDef = {
  id: string;
  name: string;
  nodes: Node<WfNodeData>[];
  edges: Edge[];
};

type CatalogEntry = {
  kind: WfKind;
  category: Category;
  label: string;
  icon: React.ElementType;
  description: string;
  defaults: Record<string, string>;
};

const CATALOG: CatalogEntry[] = [
  { kind: "trigger-cron",         category: "trigger", label: "Schedule",      icon: Clock,    description: "Run on cron schedule",       defaults: { cron: "0 8 * * *" } },
  { kind: "trigger-webhook",      category: "trigger", label: "Webhook",       icon: Webhook,  description: "Run on incoming HTTP call",  defaults: { path: "/hooks/my-workflow", method: "POST" } },
  { kind: "trigger-alert",        category: "trigger", label: "Alert",         icon: BellRing, description: "Run when alert fires",       defaults: { alert: "High CPU Alert" } },
  { kind: "trigger-statemachine", category: "trigger", label: "State Machine", icon: GitFork,  description: "Run on state transition",    defaults: { machine: "Order Lifecycle", event: "payment.confirmed" } },
  { kind: "trigger-model",        category: "trigger", label: "Model Event",   icon: BrainCircuit, description: "Run when model prediction fires", defaults: { model: "fraud-detector", event: "prediction.completed" } },
  { kind: "action-model",         category: "action",  label: "Run Model",     icon: BrainCircuit, description: "Invoke a registered model",  defaults: { model: "fraud-detector", inputs: '{\n  "amount": "{{result.amount}}"\n}' } },
  { kind: "action-sql",           category: "action",  label: "SQL Query",     icon: Database, description: "Query or mutate a database", defaults: { dataSource: "pg-analytics", query: "SELECT count(*) AS n FROM events WHERE ts > now() - interval '1 hour';" } },
  { kind: "action-http",          category: "action",  label: "HTTP Request",  icon: Globe,    description: "Call external API",          defaults: { method: "POST", url: "https://api.example.com/v1/resource", body: "{}" } },
  { kind: "action-script",        category: "action",  label: "Run Script",    icon: Code2,    description: "Transform data with code",   defaults: { language: "python", code: "def transform(data):\n    return data" } },
  { kind: "action-notify",        category: "action",  label: "Notify",        icon: Send,     description: "Telegram / Slack / Email",   defaults: { channel: "telegram", target: "@ops-team", message: "Workflow {{name}} finished: {{result}}" } },
  { kind: "logic-condition",      category: "logic",   label: "Condition",     icon: Split,    description: "Branch on true / false",     defaults: { expression: "result.n > 100" } },
  { kind: "logic-delay",          category: "logic",   label: "Delay",         icon: Timer,    description: "Wait before next step",      defaults: { duration: "5m" } },
];

const CATALOG_BY_KIND = Object.fromEntries(CATALOG.map((c) => [c.kind, c])) as Record<WfKind, CatalogEntry>;

// Kind is told by icon + text, never by colour — colour is reserved for state.
const CATEGORY_STYLE: Record<Category, { border: string; icon: string; badge: string }> = {
  trigger: { border: "border-border", icon: "text-fg-subtle", badge: "Trigger" },
  action:  { border: "border-border", icon: "text-fg-subtle", badge: "Action" },
  logic:   { border: "border-border", icon: "text-fg-subtle", badge: "Logic" },
};


const uid = () => crypto.randomUUID().slice(0, 8);

// ─── Workflow factories ───────────────────────────────────────────────────

export function newWorkflow(name: string, smTrigger?: { machine: string; event: string }): WorkflowDef {
  const triggerNode: Node<WfNodeData> = smTrigger
    ? {
        id: `n-${uid()}`,
        type: "wf",
        position: { x: 0, y: 120 },
        data: {
          kind: "trigger-statemachine",
          label: `On ${smTrigger.event}`,
          config: { machine: smTrigger.machine, event: smTrigger.event },
          status: "idle",
        },
      }
    : {
        id: `n-${uid()}`,
        type: "wf",
        position: { x: 0, y: 120 },
        data: { kind: "trigger-cron", label: "Schedule", config: { cron: "0 8 * * *" }, status: "idle" },
      };
  return { id: `wf-${uid()}`, name, nodes: [triggerNode], edges: [] };
}

// ─── Config summary shown inside node ─────────────────────────────────────

function configSummary(data: WfNodeData): string {
  const c = data.config;
  switch (data.kind) {
    case "trigger-cron": return c.cron;
    case "trigger-webhook": return `${c.method} ${c.path}`;
    case "trigger-alert": return c.alert;
    case "trigger-statemachine": return `${c.machine} · ${c.event}`;
    case "trigger-model": return `${c.model} · ${c.event}`;
    case "action-model": return `predict → ${c.model}`;
    case "action-sql": return `${c.dataSource}: ${c.query}`;
    case "action-http": return `${c.method} ${c.url}`;
    case "action-script": return `${c.language} script`;
    case "action-notify": return `${c.channel} → ${c.target}`;
    case "logic-condition": return c.expression;
    case "logic-delay": return `wait ${c.duration}`;
  }
}

// ─── Custom node ──────────────────────────────────────────────────────────

const STATUS_ICON: Record<Exclude<NodeStatus, "idle">, React.ReactNode> = {
  running: <Loader2 className="size-3.5 animate-spin text-deploy" />,
  success: <CheckCircle2 className="size-3.5 text-ok" />,
  error: <XCircle className="size-3.5 text-error" />,
};

function WfNode({ data, selected }: NodeProps<WfNodeData>) {
  const entry = CATALOG_BY_KIND[data.kind];
  const style = CATEGORY_STYLE[entry.category];
  const Icon = entry.icon;
  const isCondition = data.kind === "logic-condition";

  return (
    <div
      className={cn(
        "surface-highlight w-56 rounded-lg border bg-card px-3 py-2.5 transition-colors duration-200 hover:border-border-strong",
        style.border,
        data.status === "running" && "border-deploy/60",
        data.status === "success" && "border-ok/60",
        data.status === "error" && "border-error/60",
        selected && "border-primary",
      )}
    >
      {entry.category !== "trigger" && (
        <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !border-card !bg-fg-subtle" />
      )}

      <div className="flex items-center gap-2">
        <Icon className={cn("size-4 shrink-0", style.icon)} />
        <span className="flex-1 truncate text-xs font-medium text-foreground">{data.label}</span>
        {data.status !== "idle" && STATUS_ICON[data.status]}
      </div>
      <div className="mt-0.5 text-[11px] text-fg-subtle">{style.badge} · {entry.label}</div>
      <div className="tabular-nums mt-1.5 truncate text-[11px] text-muted-foreground">{configSummary(data)}</div>

      {isCondition ? (
        <>
          <Handle id="true" type="source" position={Position.Right} style={{ top: "35%" }} className="!h-2.5 !w-2.5 !border-card !bg-ok" />
          <Handle id="false" type="source" position={Position.Right} style={{ top: "75%" }} className="!h-2.5 !w-2.5 !border-card !bg-error" />
          <div className="absolute -right-9 top-[24%] text-[11px] text-ok">true</div>
          <div className="absolute -right-10 top-[64%] text-[11px] text-error">false</div>
        </>
      ) : (
        <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !border-card !bg-primary" />
      )}
    </div>
  );
}

const nodeTypes: NodeTypes = { wf: WfNode };

// ─── Designer ─────────────────────────────────────────────────────────────

export function WorkflowDesigner({
  workflow,
  onChange,
  onClose,
}: {
  workflow: WorkflowDef;
  onChange: (wf: WorkflowDef) => void;
  onClose?: () => void;
}) {
  const [name, setName] = useState(workflow.name);
  const [nodes, setNodes, onNodesChange] = useNodesState<WfNodeData>(workflow.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(workflow.edges);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const runToken = useRef(0);

  // Propagate edits upward (parent keys this component by workflow.id, so no feedback loop)
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    onChangeRef.current({ id: workflow.id, name, nodes, edges });
  }, [workflow.id, name, nodes, edges]);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;

  const displayEdges = useMemo(
    () =>
      edges.map((e) => ({
        ...e,
        labelStyle: { fill: "var(--fg-subtle)", fontSize: 11 },
        labelBgStyle: { fill: "var(--card)", fillOpacity: 0.9 },
        style: { stroke: "var(--border-strong)", strokeWidth: 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color: "var(--fg-subtle)" },
      })),
    [edges]
  );

  const onConnect = useCallback(
    (connection: Connection) =>
      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            id: `e-${uid()}`,
            type: "smoothstep",
            label: connection.sourceHandle === "true" ? "true" : connection.sourceHandle === "false" ? "false" : undefined,
          },
          eds
        )
      ),
    [setEdges]
  );

  const addNode = (entry: CatalogEntry) => {
    const id = `n-${uid()}`;
    setNodes((nds) => [
      ...nds,
      {
        id,
        type: "wf",
        position: { x: 160 + (nds.length % 4) * 60, y: 360 + (nds.length % 3) * 30 },
        data: { kind: entry.kind, label: entry.label, config: { ...entry.defaults }, status: "idle" },
      },
    ]);
    setSelectedNodeId(id);
  };

  const updateNode = (id: string, patch: Partial<WfNodeData>) =>
    setNodes((nds) => nds.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)));

  const updateConfig = (id: string, key: string, value: string) =>
    setNodes((nds) =>
      nds.map((n) => (n.id === id ? { ...n, data: { ...n.data, config: { ...n.data.config, [key]: value } } } : n))
    );

  const deleteSelected = () => {
    if (!selectedNodeId) return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId));
    setSelectedNodeId(null);
  };

  // ─── Mock run: walk graph breadth-first from triggers ───────────────────

  const setStatus = (id: string, status: NodeStatus) =>
    setNodes((nds) => nds.map((n) => (n.id === id ? { ...n, data: { ...n.data, status } } : n)));

  const runWorkflow = async () => {
    if (running) return;
    const token = ++runToken.current;
    setRunning(true);
    setNodes((nds) => nds.map((n) => ({ ...n, data: { ...n.data, status: "idle" as NodeStatus } })));

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const order: string[] = [];
    const visited = new Set<string>();
    let frontier = nodes.filter((n) => n.data.kind.startsWith("trigger")).map((n) => n.id);
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const id of frontier) {
        if (visited.has(id)) continue;
        visited.add(id);
        order.push(id);
        for (const e of edges) if (e.source === id) next.push(e.target);
      }
      frontier = next;
    }

    for (const id of order) {
      if (runToken.current !== token) return;
      setStatus(id, "running");
      await sleep(650);
      if (runToken.current !== token) return;
      setStatus(id, "success");
    }
    setRunning(false);
  };

  // ─── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Header */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Workflow className="size-4 shrink-0 text-fg-subtle" />
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-7 w-40 text-[13px] font-medium text-foreground sm:w-56" />
          <Pill className="shrink-0 px-2 py-0 text-[11px] tabular-nums">{nodes.length} steps</Pill>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" className="h-7" onClick={runWorkflow} disabled={running}>
            {running ? <Loader2 className="mr-2 size-3.5 animate-spin" /> : <Play className="mr-2 size-3.5" />}
            {running ? "Running…" : "Test Run"}
          </Button>
          {onClose && (
            <Button variant="ghost" size="icon" className="size-7" onClick={onClose}>
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-visible">
        {/* Palette */}
        <div className="max-h-48 w-full shrink-0 space-y-4 overflow-y-auto border-b border-r border-border bg-card p-3 md:max-h-none md:w-56 md:border-b-0">
          {(["trigger", "action", "logic"] as Category[]).map((cat) => (
            <div key={cat} className="space-y-1">
              <div className="px-1 text-[11px] font-medium text-fg-subtle">
                {cat === "trigger" ? "Triggers" : cat === "action" ? "Actions" : "Logic"}
              </div>
              {CATALOG.filter((c) => c.category === cat).map((entry) => {
                const Icon = entry.icon;
                return (
                  <button
                    key={entry.kind}
                    className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors duration-200 hover:bg-elev-3"
                    onClick={() => addNode(entry)}
                  >
                    <Icon className={cn("mt-0.5 size-3.5 shrink-0", CATEGORY_STYLE[cat].icon)} />
                    <div className="min-w-0">
                      <div className="text-xs text-foreground">{entry.label}</div>
                      <div className="truncate text-[11px] text-fg-subtle">{entry.description}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Canvas */}
        <div className="h-[60vh] min-w-0 flex-none md:h-auto md:flex-1">
          <ReactFlow
            nodes={nodes}
            edges={displayEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, n) => setSelectedNodeId(n.id)}
            onPaneClick={() => setSelectedNodeId(null)}
            fitView
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--border-strong)" />
            <Controls />
          </ReactFlow>
        </div>

        {/* Inspector */}
        <div className="w-full shrink-0 overflow-y-auto border-t border-l border-border bg-card md:w-80 md:border-t-0">
          {selectedNode ? (
            <NodeInspector
              node={selectedNode}
              onLabel={(label) => updateNode(selectedNode.id, { label })}
              onConfig={(k, v) => updateConfig(selectedNode.id, k, v)}
              onDelete={deleteSelected}
            />
          ) : (
            <EmptyState
              className="h-full"
              icon={<Workflow />}
              title="No step selected"
              description="Add steps from the palette, connect them by dragging between handles, then click a step to configure it. Condition steps expose separate true / false outputs."
            />
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Node inspector ───────────────────────────────────────────────────────

function NodeInspector({
  node,
  onLabel,
  onConfig,
  onDelete,
}: {
  node: Node<WfNodeData>;
  onLabel: (label: string) => void;
  onConfig: (key: string, value: string) => void;
  onDelete: () => void;
}) {
  const entry = CATALOG_BY_KIND[node.data.kind];
  const style = CATEGORY_STYLE[entry.category];
  const Icon = entry.icon;
  const c = node.data.config;
  const models = useModels().data?.items ?? [];
  const modelSlugs = models.length > 0 ? models.map((m) => m.slug) : ["fraud-detector"];
  const selectedModel = models.find((m) => m.slug === c.model);

  // Real connections/alert rules so node config stores UUIDs the API accepts.
  const sources = useDataSources().data?.items ?? [];
  const alertRules = useAlertRules().data?.items ?? [];
  const sqlSourceOpts = sources
    .filter((s) => isSqlSourceType(s.type))
    .map((s) => ({ value: s.id, label: s.name }));
  // Notify channel -> connector type that carries its sourceId.
  const notifyTypes =
    c.channel === "slack" ? ["slack"] : c.channel === "email" ? ["email_smtp", "resend"] : ["telegram"];
  const notifySourceOpts = sources
    .filter((s) => notifyTypes.includes(s.type))
    .map((s) => ({ value: s.id, label: s.name }));
  const alertOpts = alertRules.map((a) => ({ value: a.id, label: a.name }));

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Icon className={cn("size-4", style.icon)} />
          <h2 className="text-[13px] font-medium text-foreground">{entry.label}</h2>
          <Pill className="px-2 py-0 text-[11px]">{style.badge.toLowerCase()}</Pill>
        </div>
        <Button variant="ghost" size="icon" className="size-7 text-error" onClick={onDelete}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Step name</Label>
        <Input value={node.data.label} onChange={(e) => onLabel(e.target.value)} className="h-8 text-xs" />
      </div>

      <Separator />

      {node.data.kind === "trigger-cron" && (
        <Field label="Cron expression" mono value={c.cron} onChange={(v) => onConfig("cron", v)} hint="e.g. 0 8 * * * — every day at 08:00" />
      )}

      {node.data.kind === "trigger-webhook" && (
        <>
          <SelectField label="Method" value={c.method} options={["GET", "POST", "PUT"]} onChange={(v) => onConfig("method", v)} mono />
          <Field label="Path" value={c.path} onChange={(v) => onConfig("path", v)} hint="Incoming requests to this path start the workflow." />
        </>
      )}

      {node.data.kind === "trigger-alert" && (
        <SelectField
          label="Alert rule"
          value={c.alert}
          options={alertOpts}
          placeholder={alertOpts.length ? "Select an alert rule" : "No alert rules yet"}
          onChange={(v) => onConfig("alert", v)}
        />
      )}

      {node.data.kind === "trigger-statemachine" && (
        <>
          <Field label="State machine" value={c.machine} onChange={(v) => onConfig("machine", v)} />
          <Field label="Transition event" value={c.event} onChange={(v) => onConfig("event", v)} hint="Workflow starts when this event fires a transition." />
        </>
      )}

      {node.data.kind === "trigger-model" && (
        <>
          <SelectField label="Model" mono value={c.model} options={modelSlugs} onChange={(v) => onConfig("model", v)} />
          <SelectField
            label="Event"
            mono
            value={c.event}
            options={["prediction.completed", "prediction.failed", "drift.detected", "deployment.ready"]}
            onChange={(v) => onConfig("event", v)}
          />
          <p className="text-[11px] text-fg-subtle">
            Workflow starts whenever the model&apos;s API fires this event. Prediction inputs and outputs are
            available to next steps as <code className="font-mono text-muted-foreground">result</code>.
          </p>
        </>
      )}

      {node.data.kind === "action-model" && (
        <>
          <SelectField label="Model" mono value={c.model} options={modelSlugs} onChange={(v) => onConfig("model", v)} />
          <TextField
            label="Input mapping"
            mono
            value={c.inputs}
            onChange={(v) => onConfig("inputs", v)}
            rows="min-h-28"
            hint="JSON matching the model's input schema. Templates: {{result}}, {{name}}, {{now}}."
          />
          {selectedModel && (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Model I/O contract</Label>
              <div className="space-y-0.5 rounded-md border border-border bg-elev-2 p-2 text-[11px] text-muted-foreground">
                {selectedModel.inputs.map((f, i) => (
                  <div key={`in-${f.name}-${i}`}>→ {f.name}: {f.type ?? "string"}{f.required ? "" : "?"}</div>
                ))}
                {selectedModel.outputs.map((f, i) => (
                  <div key={`out-${f.name}-${i}`}>← {f.name}: {f.type ?? "string"}</div>
                ))}
              </div>
              <p className="text-[11px] text-fg-subtle">
                Outputs available to next steps as <code className="font-mono text-muted-foreground">result</code>.
              </p>
            </div>
          )}
        </>
      )}

      {node.data.kind === "action-sql" && (
        <>
          <SelectField
            label="Data source"
            value={c.dataSource}
            options={sqlSourceOpts}
            placeholder={sqlSourceOpts.length ? "Select a data source" : "No SQL data sources yet"}
            onChange={(v) => onConfig("dataSource", v)}
          />
          <TextField label="Query" mono value={c.query} onChange={(v) => onConfig("query", v)} rows="min-h-28" hint="Result rows available to next steps as `result`." />
        </>
      )}

      {node.data.kind === "action-http" && (
        <>
          <SelectField label="Method" value={c.method} options={["GET", "POST", "PUT", "PATCH", "DELETE"]} onChange={(v) => onConfig("method", v)} mono />
          <Field label="URL" value={c.url} onChange={(v) => onConfig("url", v)} />
          <TextField label="Body" mono value={c.body} onChange={(v) => onConfig("body", v)} rows="min-h-20" hint="Templates: {{result}}, {{name}}, {{now}}." />
        </>
      )}

      {node.data.kind === "action-script" && (
        <>
          <SelectField label="Language" value={c.language} options={["python", "node"]} onChange={(v) => onConfig("language", v)} />
          <TextField label="Code" mono value={c.code} onChange={(v) => onConfig("code", v)} rows="min-h-40" hint="Receives previous step output, returns transformed data." />
        </>
      )}

      {node.data.kind === "action-notify" && (
        <>
          <SelectField label="Channel" value={c.channel} options={["telegram", "slack", "email"]} onChange={(v) => onConfig("channel", v)} />
          <SelectField
            label="Connection"
            value={c.source}
            options={notifySourceOpts}
            placeholder={notifySourceOpts.length ? "Select a connection" : `No ${notifyTypes.join(" / ")} connections yet`}
            onChange={(v) => onConfig("source", v)}
          />
          <Field label="Target" value={c.target} onChange={(v) => onConfig("target", v)} hint="Chat ID, channel, or email address." />
          <TextField label="Message" value={c.message} onChange={(v) => onConfig("message", v)} rows="min-h-20" hint="Templates: {{result}}, {{name}}, {{now}}." />
        </>
      )}

      {node.data.kind === "logic-condition" && (
        <Field
          label="Expression"
          mono
          value={c.expression}
          onChange={(v) => onConfig("expression", v)}
          hint="Evaluated against previous step output. True → green handle, false → red handle."
        />
      )}

      {node.data.kind === "logic-delay" && (
        <Field label="Duration" value={c.duration} onChange={(v) => onConfig("duration", v)} hint="e.g. 30s, 5m, 2h" />
      )}
    </div>
  );
}

// ─── Small field helpers ──────────────────────────────────────────────────

function Field({
  label,
  value,
  onChange,
  hint,
  mono,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  mono?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input value={value} onChange={(e) => onChange(e.target.value)} className={cn("h-8 text-xs", mono && "font-mono")} />
      {hint && <p className="text-[11px] text-fg-subtle">{hint}</p>}
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
  hint,
  mono,
  rows,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  mono?: boolean;
  rows?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Textarea value={value} onChange={(e) => onChange(e.target.value)} className={cn("text-xs", mono && "font-mono", rows)} />
      {hint && <p className="text-[11px] text-fg-subtle">{hint}</p>}
    </div>
  );
}

type SelectOption = string | { value: string; label: string };

function SelectField({
  label,
  value,
  options,
  onChange,
  mono,
  placeholder,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (v: string) => void;
  mono?: boolean;
  placeholder?: string;
}) {
  const opts = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Select value={value} onValueChange={(v) => onChange(v ?? "")}>
        <SelectTrigger className={cn("h-8 w-full text-xs", mono && "tabular-nums")}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {opts.map((o) => (
            <SelectItem key={o.value} value={o.value} className={cn("text-xs", mono && "tabular-nums")}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
