"use client";

// PLAN_6 A7 §10 — the pipeline canvas.
//
// One node per STEP, grouped by job, wired in execution order, with the job DAG
// drawn between the last step of a job and the first step of everything that
// needs it. Each card carries the last run's status, its command or image and
// how long it took — read off `pipeline_runs.jobs`, which the runner already
// writes, so nothing new is stored to draw this.
//
// The approval node is derived from the environment (A4's `requiresApproval`),
// not from a step: the gate covers every deploy path, so drawing it as a stored
// step would be a lie about where it lives.

import { useEffect, useMemo, type ReactNode } from "react";
import ReactFlow, {
  Background,
  Controls,
  Handle,
  Position,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from "reactflow";
import "reactflow/dist/style.css";
import { AlertTriangle, Copy, Database, Repeat, RotateCcw, ShieldCheck, Timer } from "lucide-react";
import { StatusDot, StatusPill, type Status } from "@/components/ops";
import type { PipelineJobView, PipelineStepView } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<string, { tone: Status; label: string }> = {
  ready: { tone: "ok", label: "passed" },
  success: { tone: "ok", label: "passed" },
  error: { tone: "error", label: "failed" },
  failed: { tone: "error", label: "failed" },
  running: { tone: "deploy", label: "running" },
  building: { tone: "deploy", label: "running" },
  skipped: { tone: "neutral", label: "skipped" },
};

/** Small neutral tag on a card — the canvas-sized sibling of `Pill`. */
function Tag({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-[18px] items-center gap-1 rounded-full bg-elev-3 px-1.5 text-[11px] text-fg-subtle",
        className,
      )}
    >
      {children}
    </span>
  );
}

interface StepNodeData {
  step: PipelineStepView;
  job: string;
  selected: boolean;
  /** docs/CI_GAPS.md G5/G6 — on a fanned-out job's first card: "3 copies", "4 nodes" */
  fanOut?: string | null;
}

/** How many times a matrix / parallel job runs, in words; null for a job that runs once. */
function fanOutLabel(job: PipelineJobView): string | null {
  let cells = 1;
  if (job.matrix) {
    const axes = Object.entries(job.matrix).filter(([k]) => k !== "exclude");
    cells = axes.reduce((n, [, values]) => n * values.length, 1) - (job.matrix.exclude?.length ?? 0);
  }
  const nodes = job.parallelism ?? 1;
  if (cells <= 1 && nodes <= 1) return null;
  if (nodes <= 1) return `${cells} copies`;
  return cells > 1 ? `${cells} × ${nodes} nodes` : `${nodes} nodes`;
}

interface ApprovalNodeData {
  environmentName: string;
}

const duration = (ms: number | null): string | null =>
  ms === null ? null : ms >= 60_000 ? `${Math.round(ms / 6000) / 10}m` : `${Math.round(ms / 100) / 10}s`;

const HANDLE = "!h-1.5 !w-1.5 !border-0 !bg-fg-subtle";

function StepNode({ data }: NodeProps<StepNodeData>) {
  const style = data.step.status ? (STATUS_STYLE[data.step.status] ?? STATUS_STYLE.skipped!) : null;
  const detail = data.step.run ?? (data.step.with?.tags as string | undefined) ?? data.step.uses ?? "";

  return (
    <div
      className={cn(
        "surface-highlight w-56 rounded-lg border bg-card p-3 text-left transition-colors duration-200 hover:border-border-strong",
        data.selected ? "border-primary ring-1 ring-primary/40" : "border-border",
      )}
    >
      <Handle type="target" position={Position.Top} className={HANDLE} />
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-2 text-xs font-medium text-foreground">
          <StatusDot status={style?.tone ?? "neutral"} pulse={style?.tone === "deploy"} />
          <span className="truncate">{data.step.name}</span>
        </p>
        {style && (
          <StatusPill status={style.tone} className="h-[18px] px-1.5">
            {style.label}
          </StatusPill>
        )}
      </div>
      {detail && <p className="mt-1 truncate font-mono text-[11px] text-fg-subtle">{detail}</p>}

      {/* PLAN_11 §17/§19 — a reporting step's card carries its own numbers, so
          the counts are on the canvas and not only in the run panel */}
      {data.step.tests && (
        <p
          className={cn(
            "mt-1 tabular-nums text-[11px]",
            data.step.tests.failed > 0 ? "text-error" : "text-ok",
          )}
        >
          {data.step.tests.failed > 0
            ? `${data.step.tests.failed} of ${data.step.tests.total} failed`
            : `${data.step.tests.passed} passed`}
          {data.step.tests.skipped > 0 ? ` · ${data.step.tests.skipped} skipped` : ""}
        </p>
      )}
      {data.step.checks && (
        <p
          className={cn(
            "mt-1 tabular-nums text-[11px]",
            data.step.checks.failed > 0 ? "text-error" : "text-ok",
          )}
        >
          {data.step.checks.passed}/{data.step.checks.total} checks passed
        </p>
      )}

      {/* PLAN_11 R1 §43 — the number people actually want when they are hunting
          flakiness: not "it passed", but "it passed on the third try" */}
      {(data.step.attempts ?? 1) > 1 && (
        <p className="mt-1 tabular-nums text-[11px] text-warn">
          {data.step.status === "success"
            ? `passed on retry ${data.step.attempts! - 1}`
            : `failed after ${data.step.attempts} attempts`}
        </p>
      )}
      {data.step.tolerated && (
        <p className="mt-1 text-[11px] text-warn">failed — allowed to continue</p>
      )}

      {/* docs/CI_GAPS.md B1 — the tests this change touches run first */}
      {data.step.impact && (
        <p className="mt-1 tabular-nums text-[11px] text-fg-subtle">
          {data.step.impact.changedFiles === null
            ? "impact order: changed files not known"
            : `${data.step.impact.impacted} of ${data.step.impact.files} test files run first`}
        </p>
      )}

      {/* PLAN_11 R2 §12 — a scan's verdict on its own card. "Nothing found" is
          stated, because a blank card would read the same as an unscanned one. */}
      {data.step.scan && (
        <p
          className={cn(
            "mt-1 tabular-nums text-[11px]",
            data.step.scan.critical > 0 || data.step.scan.high > 0
              ? "text-error"
              : data.step.scan.medium > 0
                ? "text-warn"
                : "text-ok",
          )}
        >
          {data.step.scan.critical + data.step.scan.high + data.step.scan.medium + data.step.scan.low === 0
            ? "nothing found"
            : [
                data.step.scan.critical > 0 ? `${data.step.scan.critical} critical` : null,
                data.step.scan.high > 0 ? `${data.step.scan.high} high` : null,
                data.step.scan.medium > 0 ? `${data.step.scan.medium} medium` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {data.step.uses && <Tag>{data.step.uses}</Tag>}
        {data.fanOut && (
          <Tag className="tabular-nums">
            <Copy className="size-2.5" />
            {data.fanOut}
          </Tag>
        )}
        {data.step.always && (
          <Tag>
            <Repeat className="size-2.5" />
            always
          </Tag>
        )}
        {/* PLAN_11 R1 §43 — the definition's own controls, so what the step is
            allowed to do is readable from the canvas and not only the inspector */}
        {(data.step.retry?.attempts ?? 1) > 1 && (
          <Tag className="tabular-nums">
            <RotateCcw className="size-2.5" />
            {data.step.retry!.attempts}×
          </Tag>
        )}
        {data.step.timeoutSeconds && (
          <Tag className="tabular-nums">
            <Timer className="size-2.5" />
            {data.step.timeoutSeconds}s
          </Tag>
        )}
        {data.step.continueOnError && (
          <Tag className="bg-warn/12 text-warn">
            <AlertTriangle className="size-2.5" />
            may fail
          </Tag>
        )}
        {duration(data.step.durationMs) && (
          <span className="ml-auto tabular-nums text-[11px] text-fg-subtle">{duration(data.step.durationMs)}</span>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} className={HANDLE} />
    </div>
  );
}

function ApprovalNode({ data }: NodeProps<ApprovalNodeData>) {
  return (
    <div className="surface-highlight w-56 rounded-lg border border-border bg-card p-3">
      <Handle type="target" position={Position.Top} className="!h-1.5 !w-1.5 !border-0 !bg-warn" />
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-xs font-medium text-foreground">
          <ShieldCheck className="size-3.5 text-warn" />
          Approval
        </p>
        <StatusPill status="warn" className="h-[18px] px-1.5">
          gate
        </StatusPill>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">
        A person approves before {data.environmentName} is released.
      </p>
      <Handle type="source" position={Position.Bottom} className="!h-1.5 !w-1.5 !border-0 !bg-warn" />
    </div>
  );
}

interface ServicesNodeData {
  services: { id: string; image: string; ports: number[] }[];
  job: string;
}

/** PLAN_11 §18 — what this job's steps can reach, and at which hostname. */
function ServicesNode({ data }: NodeProps<ServicesNodeData>) {
  return (
    <div className="w-56 rounded-lg border border-border bg-elev-2 p-3">
      <div className="flex items-center gap-2">
        <Database className="size-3.5 text-fg-subtle" />
        <p className="text-xs font-medium text-foreground">Services</p>
      </div>
      <div className="mt-1.5 space-y-1">
        {data.services.map((service) => (
          <div key={service.id} className="truncate tabular-nums text-[11px] text-fg-subtle">
            <span className="text-muted-foreground">
              {service.id}
              {service.ports.length > 0 ? `:${service.ports[0]}` : ""}
            </span>{" "}
            — {service.image}
          </div>
        ))}
      </div>
      <Handle type="source" position={Position.Bottom} className={HANDLE} />
    </div>
  );
}

const nodeTypes = { step: StepNode, approval: ApprovalNode, services: ServicesNode };

/** Hairline edges in the border-strong gray; the approval edge overrides with warn. */
const EDGE_DEFAULTS = { style: { stroke: "var(--border-strong)", strokeWidth: 1.25 } };

const COLUMN_WIDTH = 280;
const ROW_HEIGHT = 140;

export function PipelineCanvas({
  jobs,
  approval,
  selected,
  onSelect,
  onReorder,
}: {
  jobs: PipelineJobView[];
  approval?: { environmentName: string; required: boolean } | null;
  /** `${jobId}:${stepIndex}` of the step being configured */
  selected: string | null;
  onSelect: (key: string | null) => void;
  /** Drag a step card up or down its own job's column to move it. Omitted ⇒ read-only. */
  onReorder?: (jobId: string, from: number, to: number) => void;
}) {
  const { nodes, edges } = useMemo(() => {
    const nodes: Node[] = [];
    const edges: Edge[] = [];

    jobs.forEach((job, column) => {
      // PLAN_11 §18 — sidecars are a property of the JOB, so they get one node
      // above its first step rather than being invisible on the canvas
      if (job.services && job.services.length > 0) {
        nodes.push({
          id: `${job.id}:services`,
          type: "services",
          position: { x: column * COLUMN_WIDTH, y: -60 },
          data: { services: job.services, job: job.id },
          draggable: false,
        });
        if (job.steps.length > 0) {
          edges.push({
            id: `${job.id}:services->${job.id}:0`,
            source: `${job.id}:services`,
            target: `${job.id}:0`,
            style: { ...EDGE_DEFAULTS.style, strokeDasharray: "2 3" },
          });
        }
      }

      job.steps.forEach((step, row) => {
        const key = `${job.id}:${row}`;
        nodes.push({
          id: key,
          type: "step",
          position: { x: column * COLUMN_WIDTH, y: row * ROW_HEIGHT + 60 },
          data: { step, job: job.id, selected: selected === key, fanOut: row === 0 ? fanOutLabel(job) : null },
          draggable: Boolean(onReorder),
        });
        if (row > 0) {
          edges.push({
            id: `${job.id}:${row - 1}->${key}`,
            source: `${job.id}:${row - 1}`,
            target: key,
            animated: step.status === "running",
          });
        }
      });

      // the job DAG: the last step of each dependency feeds this job's first step
      for (const need of job.needs) {
        const dependency = jobs.find((j) => j.id === need);
        if (!dependency || dependency.steps.length === 0 || job.steps.length === 0) continue;
        edges.push({
          id: `${need}->${job.id}`,
          source: `${need}:${dependency.steps.length - 1}`,
          target: `${job.id}:0`,
          style: { ...EDGE_DEFAULTS.style, strokeDasharray: "4 4" },
        });
      }
    });

    // the derived approval node sits before the step that actually deploys
    if (approval?.required) {
      const deployJob = jobs.find((job) => job.steps.some((s) => s.uses === "deploy"));
      const deployIndex = deployJob?.steps.findIndex((s) => s.uses === "deploy") ?? -1;
      if (deployJob && deployIndex >= 0) {
        const column = jobs.indexOf(deployJob);
        nodes.push({
          id: "approval",
          type: "approval",
          position: { x: column * COLUMN_WIDTH + 40, y: deployIndex * ROW_HEIGHT - 20 },
          data: { environmentName: approval.environmentName },
          draggable: false,
        });
        edges.push({
          id: `approval->${deployJob.id}:${deployIndex}`,
          source: "approval",
          target: `${deployJob.id}:${deployIndex}`,
          style: { stroke: "var(--warn)" },
        });
      }
    }

    return { nodes, edges };
  }, [jobs, approval, selected, onReorder]);

  // React Flow owns positions while a card is being dragged; the layout above is
  // re-applied whenever the pipeline changes, so a drop always snaps to a row
  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState(nodes);
  useEffect(() => setFlowNodes(nodes), [nodes, setFlowNodes]);

  const onNodeDragStop = (_: unknown, node: Node) => {
    if (node.type !== "step" || !onReorder) return;
    const jobId = (node.data as StepNodeData).job;
    const from = Number(node.id.slice(jobId.length + 1));
    const count = jobs.find((j) => j.id === jobId)?.steps.length ?? 0;
    // a card only moves within its own job: the row it was dropped nearest to
    const to = Math.min(Math.max(Math.round((node.position.y - 60) / ROW_HEIGHT), 0), count - 1);
    if (to === from) setFlowNodes(nodes);
    else onReorder(jobId, from, to);
  };

  return (
    <div className="h-[520px] overflow-hidden rounded-lg border border-border bg-elev-2">
      <ReactFlow
        nodes={flowNodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onNodeDragStop={onNodeDragStop}
        nodesConnectable={false}
        nodeDragThreshold={4}
        nodeTypes={nodeTypes}
        defaultEdgeOptions={EDGE_DEFAULTS}
        fitView
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, node) => onSelect(node.type === "step" ? node.id : null)}
        onPaneClick={() => onSelect(null)}
      >
        <Background gap={16} color="var(--grid-line)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
