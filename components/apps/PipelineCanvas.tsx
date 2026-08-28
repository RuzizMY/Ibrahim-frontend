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

import { useMemo } from "react";
import ReactFlow, {
  Background,
  Controls,
  Handle,
  Position,
  type Edge,
  type Node,
  type NodeProps,
} from "reactflow";
import "reactflow/dist/style.css";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Clock,
  Database,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Timer,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { PipelineJobView, PipelineStepView } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<string, { border: string; text: string; icon: typeof CheckCircle2 }> = {
  ready: { border: "border-emerald-500/60", text: "text-emerald-500", icon: CheckCircle2 },
  success: { border: "border-emerald-500/60", text: "text-emerald-500", icon: CheckCircle2 },
  error: { border: "border-destructive/60", text: "text-destructive", icon: XCircle },
  failed: { border: "border-destructive/60", text: "text-destructive", icon: XCircle },
  running: { border: "border-amber-500/60", text: "text-amber-500", icon: Clock },
  building: { border: "border-amber-500/60", text: "text-amber-500", icon: Clock },
  skipped: { border: "border-border", text: "text-muted-foreground", icon: CircleDashed },
};

interface StepNodeData {
  step: PipelineStepView;
  job: string;
  selected: boolean;
}

interface ApprovalNodeData {
  environmentName: string;
}

const duration = (ms: number | null): string | null =>
  ms === null ? null : ms >= 60_000 ? `${Math.round(ms / 6000) / 10}m` : `${Math.round(ms / 100) / 10}s`;

function StepNode({ data }: NodeProps<StepNodeData>) {
  const style = data.step.status ? (STATUS_STYLE[data.step.status] ?? STATUS_STYLE.skipped!) : null;
  const Icon = style?.icon;
  const detail = data.step.run ?? (data.step.with?.tags as string | undefined) ?? data.step.uses ?? "";

  return (
    <div
      className={cn(
        "w-56 rounded-lg border bg-card p-3 text-left shadow-sm transition-colors",
        style?.border ?? "border-border/60",
        data.selected && "ring-2 ring-primary",
      )}
    >
      <Handle type="target" position={Position.Top} className="!h-2 !w-2 !bg-muted-foreground" />
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium">{data.step.name}</p>
        {Icon && <Icon className={cn("h-3.5 w-3.5 shrink-0", style?.text)} />}
      </div>
      {detail && <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">{detail}</p>}

      {/* PLAN_11 §17/§19 — a reporting step's card carries its own numbers, so
          the counts are on the canvas and not only in the run panel */}
      {data.step.tests && (
        <p
          className={cn(
            "mt-1 text-[10px]",
            data.step.tests.failed > 0 ? "text-destructive" : "text-emerald-500",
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
            "mt-1 text-[10px]",
            data.step.checks.failed > 0 ? "text-destructive" : "text-emerald-500",
          )}
        >
          {data.step.checks.passed}/{data.step.checks.total} checks passed
        </p>
      )}

      {/* PLAN_11 R1 §43 — the number people actually want when they are hunting
          flakiness: not "it passed", but "it passed on the third try" */}
      {(data.step.attempts ?? 1) > 1 && (
        <p className="mt-1 text-[10px] text-amber-500">
          {data.step.status === "success"
            ? `passed on retry ${data.step.attempts! - 1}`
            : `failed after ${data.step.attempts} attempts`}
        </p>
      )}
      {data.step.tolerated && (
        <p className="mt-1 text-[10px] text-amber-500">failed — allowed to continue</p>
      )}

      {/* PLAN_11 R2 §12 — a scan's verdict on its own card. "Nothing found" is
          stated, because a blank card would read the same as an unscanned one. */}
      {data.step.scan && (
        <p
          className={cn(
            "mt-1 text-[10px]",
            data.step.scan.critical > 0 || data.step.scan.high > 0
              ? "text-destructive"
              : data.step.scan.medium > 0
                ? "text-amber-500"
                : "text-emerald-500",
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

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {data.step.uses && (
          <Badge variant="outline" className="text-[10px] text-muted-foreground">
            {data.step.uses}
          </Badge>
        )}
        {data.step.always && (
          <Badge variant="outline" className="border-border/60 text-[10px] text-muted-foreground">
            <Repeat className="mr-1 h-2.5 w-2.5" />
            always
          </Badge>
        )}
        {/* PLAN_11 R1 §43 — the definition's own controls, so what the step is
            allowed to do is readable from the canvas and not only the inspector */}
        {(data.step.retry?.attempts ?? 1) > 1 && (
          <Badge variant="outline" className="border-border/60 text-[10px] text-muted-foreground">
            <RotateCcw className="mr-1 h-2.5 w-2.5" />
            {data.step.retry!.attempts}×
          </Badge>
        )}
        {data.step.timeoutSeconds && (
          <Badge variant="outline" className="border-border/60 text-[10px] text-muted-foreground">
            <Timer className="mr-1 h-2.5 w-2.5" />
            {data.step.timeoutSeconds}s
          </Badge>
        )}
        {data.step.continueOnError && (
          <Badge variant="outline" className="border-amber-500/60 text-[10px] text-amber-500">
            <AlertTriangle className="mr-1 h-2.5 w-2.5" />
            may fail
          </Badge>
        )}
        {duration(data.step.durationMs) && (
          <span className="text-[10px] text-muted-foreground">{duration(data.step.durationMs)}</span>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} className="!h-2 !w-2 !bg-muted-foreground" />
    </div>
  );
}

function ApprovalNode({ data }: NodeProps<ApprovalNodeData>) {
  return (
    <div className="w-56 rounded-lg border border-amber-500/60 bg-amber-500/5 p-3 shadow-sm">
      <Handle type="target" position={Position.Top} className="!h-2 !w-2 !bg-amber-500" />
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-3.5 w-3.5 text-amber-500" />
        <p className="text-xs font-medium text-amber-500">Approval</p>
      </div>
      <p className="mt-1 text-[10px] text-muted-foreground">
        A person approves before {data.environmentName} is released.
      </p>
      <Handle type="source" position={Position.Bottom} className="!h-2 !w-2 !bg-amber-500" />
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
    <div className="w-56 rounded-lg border border-border/60 bg-muted/40 p-3 shadow-sm">
      <div className="flex items-center gap-2">
        <Database className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-xs font-medium">Services</p>
      </div>
      <div className="mt-1.5 space-y-1">
        {data.services.map((service) => (
          <div key={service.id} className="truncate font-mono text-[10px] text-muted-foreground">
            {service.id}
            {service.ports.length > 0 ? `:${service.ports[0]}` : ""} — {service.image}
          </div>
        ))}
      </div>
      <Handle type="source" position={Position.Bottom} className="!h-2 !w-2 !bg-muted-foreground" />
    </div>
  );
}

const nodeTypes = { step: StepNode, approval: ApprovalNode, services: ServicesNode };

const COLUMN_WIDTH = 280;
const ROW_HEIGHT = 140;

export function PipelineCanvas({
  jobs,
  approval,
  selected,
  onSelect,
}: {
  jobs: PipelineJobView[];
  approval?: { environmentName: string; required: boolean } | null;
  /** `${jobId}:${stepIndex}` of the step being configured */
  selected: string | null;
  onSelect: (key: string | null) => void;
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
        });
        if (job.steps.length > 0) {
          edges.push({
            id: `${job.id}:services->${job.id}:0`,
            source: `${job.id}:services`,
            target: `${job.id}:0`,
            style: { strokeDasharray: "2 3" },
          });
        }
      }

      job.steps.forEach((step, row) => {
        const key = `${job.id}:${row}`;
        nodes.push({
          id: key,
          type: "step",
          position: { x: column * COLUMN_WIDTH, y: row * ROW_HEIGHT + 60 },
          data: { step, job: job.id, selected: selected === key },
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
          style: { strokeDasharray: "4 4" },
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
        });
        edges.push({
          id: `approval->${deployJob.id}:${deployIndex}`,
          source: "approval",
          target: `${deployJob.id}:${deployIndex}`,
          style: { stroke: "#f59e0b" },
        });
      }
    }

    return { nodes, edges };
  }, [jobs, approval, selected]);

  return (
    <div className="h-[520px] rounded-lg border border-border/60">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, node) => onSelect(node.type === "step" ? node.id : null)}
        onPaneClick={() => onSelect(null)}
      >
        <Background gap={16} color="var(--border)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
