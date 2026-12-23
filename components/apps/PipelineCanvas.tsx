"use client";

// PLAN_6 A7 §10 — the pipeline canvas.
//
// One card per JOB, its steps listed inside it as rows, laid out left to right by
// stage: a job sits one column right of the longest chain of jobs it waits for,
// and jobs that run side by side share a column (`lib/pipeline-layout.ts`). The
// arrows are the job DAG and nothing else — the order of steps inside a job is
// the order of its rows, so it needs no arrows of its own.
//
// It is drawn to be READ at 100%: rows have fixed heights so every card's size is
// known before it renders, the canvas is as tall as the tallest column (within
// bounds), it opens at full size and never fits by zooming below 75%. The wheel
// scrolls the page, not the canvas; drag the background to move around.
//
// Each row carries the last run's status and duration, read off
// `pipeline_runs.jobs`, which the runner already writes. The approval row is
// derived from the environment (A4's `requiresApproval`), not from a step: the
// gate covers every deploy path, so storing it as a step would be a lie about
// where it lives — it is drawn just before the step that deploys.
//
// Reordering is drag-and-drop inside a card (a step never leaves its job).

import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import ReactFlow, {
  Controls,
  Background,
  Handle,
  Position,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "reactflow";
import "reactflow/dist/style.css";
import {
  AlertTriangle,
  BookOpen,
  Box,
  Copy,
  Database,
  FileCheck2,
  FlaskConical,
  Gauge,
  GitBranch,
  Globe,
  GripVertical,
  Hammer,
  Package,
  Plus,
  Repeat,
  Rocket,
  RotateCcw,
  ShieldCheck,
  SplitSquareHorizontal,
  Terminal,
  Timer,
  Upload,
  Wrench,
} from "lucide-react";
import { StatusDot, StatusPill, type Status } from "@/components/ops";
import type { PipelineJobView, PipelineStepView } from "@/lib/api/endpoints/applications";
import { layoutStages } from "@/lib/pipeline-layout";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<string, { tone: Status; label: string }> = {
  ready: { tone: "ok", label: "passed" },
  success: { tone: "ok", label: "passed" },
  error: { tone: "error", label: "failed" },
  failed: { tone: "error", label: "failed" },
  running: { tone: "deploy", label: "running" },
  building: { tone: "deploy", label: "running" },
  queued: { tone: "neutral", label: "queued" },
  skipped: { tone: "neutral", label: "skipped" },
};
const styleOf = (status: string | null | undefined) => (status ? (STATUS_STYLE[status] ?? STATUS_STYLE.skipped!) : null);
const isRunning = (status: string | null | undefined) => status === "running" || status === "building";

// ── fixed geometry: what makes a card's height known before it renders ──
const CARD_WIDTH = 272;
const GAP_X = 72;
const GAP_Y = 20;
const HEADER_H = 54;
const SERVICES_H = 28;
const ROW_H = 34;
const ROW_SUB_H = 50;
const LIST_PAD = 8; // py-1 around the rows
const FOOTER_H = 36;
const BORDER = 2;
const CANVAS_MIN = 240;
const CANVAS_MAX = 640;
const CANVAS_PAD = 32;
const MIN_FIT_ZOOM = 0.75;

const duration = (ms: number | null | undefined): string | null =>
  ms === null || ms === undefined
    ? null
    : ms >= 60_000
      ? `${Math.round(ms / 6000) / 10}m`
      : `${Math.round(ms / 100) / 10}s`;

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

/** What kind of step it is, as an icon — the name says the rest. */
function stepIcon(step: PipelineStepView) {
  const uses = step.uses ?? "";
  if (uses.startsWith("ws/")) return BookOpen;
  if (uses === "checkout") return GitBranch;
  if (uses.startsWith("setup")) return Wrench;
  if (uses === "install") return Package;
  if (uses === "test" || uses === "test-split") return uses === "test-split" ? SplitSquareHorizontal : FlaskConical;
  if (uses === "test-report") return FileCheck2;
  if (uses === "build") return Hammer;
  if (uses === "docker-build") return Box;
  if (uses === "docker-push" || uses === "upload-artifact" || uses === "publish-static") return Upload;
  if (uses === "deploy") return Rocket;
  if (uses === "scan") return ShieldCheck;
  if (uses === "http-test") return Globe;
  if (uses === "load-test") return Gauge;
  return uses ? Wrench : Terminal;
}

const TONE_TEXT: Record<Status, string> = {
  ok: "text-ok",
  info: "text-info",
  warn: "text-warn",
  error: "text-error",
  deploy: "text-deploy",
  neutral: "text-fg-subtle",
};
const TONE_RANK: Status[] = ["neutral", "ok", "info", "deploy", "warn", "error"];

/**
 * What the last run proved about this step, in one line: test counts, checks,
 * a scan's findings, retries. The worst part decides the colour. null = nothing
 * beyond pass/fail, and the row stays one line tall.
 */
function stepResult(step: PipelineStepView): { text: string; tone: Status } | null {
  const parts: { text: string; tone: Status }[] = [];
  if (step.tests) {
    const t = step.tests;
    parts.push(
      t.failed > 0
        ? { text: `${t.failed} of ${t.total} tests failed`, tone: "error" }
        : { text: `${t.passed} tests passed${t.skipped > 0 ? ` · ${t.skipped} skipped` : ""}`, tone: "ok" },
    );
  }
  if (step.checks) {
    parts.push({
      text: `${step.checks.passed}/${step.checks.total} checks passed`,
      tone: step.checks.failed > 0 ? "error" : "ok",
    });
  }
  if (step.scan) {
    const s = step.scan;
    const found = [
      s.critical > 0 ? `${s.critical} critical` : null,
      s.high > 0 ? `${s.high} high` : null,
      s.medium > 0 ? `${s.medium} medium` : null,
    ].filter(Boolean);
    // "nothing found" is stated: a quiet row would read the same as an unscanned one
    parts.push(
      s.critical + s.high + s.medium + s.low === 0
        ? { text: "nothing found", tone: "ok" }
        : { text: found.join(" · ") || `${s.low} low`, tone: s.critical > 0 || s.high > 0 ? "error" : s.medium > 0 ? "warn" : "neutral" },
    );
  }
  if ((step.attempts ?? 1) > 1) {
    parts.push({
      text: step.status === "success" ? `passed on retry ${step.attempts! - 1}` : `failed after ${step.attempts} tries`,
      tone: "warn",
    });
  }
  if (step.tolerated) parts.push({ text: "failed — allowed to continue", tone: "warn" });
  if (step.impact) {
    parts.push({
      text:
        step.impact.changedFiles === null
          ? "impact order unknown"
          : `${step.impact.impacted} of ${step.impact.files} test files first`,
      tone: "neutral",
    });
  }
  if (parts.length === 0) return null;
  const tone = parts.reduce<Status>((w, p) => (TONE_RANK.indexOf(p.tone) > TONE_RANK.indexOf(w) ? p.tone : w), "neutral");
  return { text: parts.map((p) => p.text).join(" · "), tone };
}

/** The definition's own controls, as small icons with a tooltip each. */
function StepFlags({ step }: { step: PipelineStepView }) {
  const flags: { icon: ReactNode; title: string; className?: string }[] = [];
  if (step.always) flags.push({ icon: <Repeat />, title: "Runs even when an earlier step failed" });
  if ((step.retry?.attempts ?? 1) > 1) flags.push({ icon: <RotateCcw />, title: `Tries up to ${step.retry!.attempts} times` });
  if (step.timeoutSeconds) flags.push({ icon: <Timer />, title: `Stops after ${step.timeoutSeconds}s` });
  if (step.continueOnError) flags.push({ icon: <AlertTriangle />, title: "May fail without failing the job", className: "text-warn" });
  if (flags.length === 0) return null;
  return (
    <span className="flex shrink-0 items-center gap-1 text-fg-subtle [&_svg]:size-3">
      {flags.map((f) => (
        <span key={f.title} title={f.title} className={f.className}>
          {f.icon}
        </span>
      ))}
    </span>
  );
}

type Row = { kind: "step"; step: PipelineStepView; index: number; result: ReturnType<typeof stepResult> } | { kind: "approval" };

interface JobNodeData {
  job: PipelineJobView;
  rows: Row[];
  fanOut: string | null;
  height: number;
  selectedIndex: number | null;
  approvalFor: string | null;
  editable: boolean;
  onSelect: (key: string | null) => void;
  onReorder?: (jobId: string, from: number, to: number) => void;
  onAddStep?: (jobId: string) => void;
  onAddLibraryStep?: (jobId: string) => void;
}

const rowsHeight = (rows: Row[]) =>
  rows.reduce((h, r) => h + (r.kind === "step" && r.result ? ROW_SUB_H : ROW_H), 0) || ROW_H; // an empty job draws one "no steps" row

/** The drag payload type, scoped to one job so a row can only be dropped inside its own card. */
const dragType = (jobId: string) => `application/x-ibrahim-step-${jobId.toLowerCase()}`;

const HANDLE_STYLE = { top: HEADER_H / 2 };
const HANDLE = "!h-2 !w-2 !border-2 !border-card !bg-border-strong";

function JobNode({ data }: NodeProps<JobNodeData>) {
  const { job, rows, editable } = data;
  const status = styleOf(job.status);
  const total = job.steps.reduce<number | null>((sum, s) => (s.durationMs === null ? sum : (sum ?? 0) + s.durationMs), null);
  // insertion point while a row is dragged over this card: 0…steps.length
  const [dropAt, setDropAt] = useState<number | null>(null);
  const canDrag = editable && !!data.onReorder && job.steps.length > 1;

  const onDragOver = (e: DragEvent<HTMLElement>, index: number) => {
    if (!e.dataTransfer.types.includes(dragType(job.id))) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const box = e.currentTarget.getBoundingClientRect();
    setDropAt(e.clientY < box.top + box.height / 2 ? index : index + 1);
  };
  const onDrop = (e: DragEvent<HTMLElement>) => {
    const raw = e.dataTransfer.getData(dragType(job.id));
    const at = dropAt;
    setDropAt(null);
    if (raw === "" || at === null) return;
    e.preventDefault();
    const from = Number(raw);
    const to = from < at ? at - 1 : at;
    if (to !== from) data.onReorder?.(job.id, from, to);
  };

  return (
    <div
      style={{ width: CARD_WIDTH, height: data.height }}
      className={cn(
        "surface-highlight box-border flex flex-col overflow-hidden rounded-xl border bg-card shadow-xs transition-colors",
        data.selectedIndex !== null ? "border-border-strong" : "border-border",
      )}
    >
      <Handle type="target" position={Position.Left} style={HANDLE_STYLE} className={HANDLE} isConnectable={false} />

      {/* header — what the job is, where it runs, how it ended */}
      <div style={{ height: HEADER_H }} className="flex shrink-0 items-center gap-2 border-b border-border px-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-foreground">{job.name}</p>
          <p className="flex min-w-0 items-center gap-1.5 truncate text-[11px] text-fg-subtle tabular-nums">
            <span className="truncate">{job.runsOn}</span>
            {data.fanOut && (
              <span className="flex shrink-0 items-center gap-0.5">
                · <Copy className="size-2.5" />
                {data.fanOut}
              </span>
            )}
            {total !== null && <span className="shrink-0">· {duration(total)}</span>}
          </p>
        </div>
        {status && (
          <StatusPill status={status.tone} className="h-[18px] shrink-0 px-1.5">
            {status.label}
          </StatusPill>
        )}
      </div>

      {/* PLAN_11 §18 — sidecars are a property of the job, so they ride its header */}
      {job.services && job.services.length > 0 && (
        <div
          style={{ height: SERVICES_H }}
          className="flex shrink-0 items-center gap-1.5 truncate border-b border-border bg-elev-2 px-3 text-[11px] text-fg-subtle"
          title={job.services.map((s) => `${s.id} — ${s.image}`).join("\n")}
        >
          <Database className="size-3 shrink-0" />
          <span className="truncate">
            with {job.services.map((s) => `${s.id}${s.ports[0] ? `:${s.ports[0]}` : ""}`).join(", ")}
          </span>
        </div>
      )}

      <ul
        style={{ paddingTop: LIST_PAD / 2, paddingBottom: LIST_PAD / 2 }}
        className="nodrag nopan min-h-0 flex-1"
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setDropAt(null);
        }}
        onDrop={onDrop}
      >
        {job.steps.length === 0 && (
          <li style={{ height: ROW_H }} className="flex items-center px-3 text-[12px] text-fg-subtle">
            No steps yet
          </li>
        )}
        {rows.map((row) => {
          if (row.kind === "approval") {
            return (
              <li
                key="approval"
                style={{ height: ROW_H }}
                className="mx-1.5 flex items-center gap-2 rounded-md px-1.5 text-[12px] text-warn"
                title={`A person approves before ${data.approvalFor ?? "this environment"} is released`}
              >
                <ShieldCheck className="size-3.5 shrink-0" />
                <span className="truncate">Approval · {data.approvalFor}</span>
              </li>
            );
          }
          const { step, index, result } = row;
          const style = styleOf(step.status);
          const Icon = stepIcon(step);
          const selected = data.selectedIndex === index;
          const time = duration(step.durationMs);
          return (
            <li
              key={index}
              style={{ height: result ? ROW_SUB_H : ROW_H }}
              className="relative px-1.5"
              onDragOver={(e) => onDragOver(e, index)}
            >
              {dropAt === index && <span aria-hidden className="absolute inset-x-2 -top-px h-0.5 rounded-full bg-brand" />}
              {dropAt === index + 1 && index === job.steps.length - 1 && (
                <span aria-hidden className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand" />
              )}
              <button
                type="button"
                draggable={canDrag}
                onDragStart={(e) => {
                  e.dataTransfer.setData(dragType(job.id), String(index));
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={() => setDropAt(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onSelect(selected ? null : `${job.id}:${index}`);
                }}
                title={step.run ?? step.uses ?? step.name}
                className={cn(
                  "group flex h-full w-full flex-col justify-center rounded-md px-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  selected ? "bg-elev-3 ring-1 ring-primary/40" : "hover:bg-muted/40",
                  canDrag && "cursor-grab active:cursor-grabbing",
                )}
              >
                <span className="flex w-full min-w-0 items-center gap-2">
                  {canDrag ? (
                    <span className="relative size-3.5 shrink-0">
                      <Icon className="absolute inset-0 size-3.5 text-fg-subtle transition-opacity group-hover:opacity-0" />
                      <GripVertical className="absolute inset-0 size-3.5 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" />
                    </span>
                  ) : (
                    <Icon className="size-3.5 shrink-0 text-fg-subtle" />
                  )}
                  <span className={cn("min-w-0 flex-1 truncate text-[12.5px] text-foreground", selected && "font-medium")}>
                    {step.name}
                  </span>
                  <StepFlags step={step} />
                  {time && <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">{time}</span>}
                  {style ? (
                    <StatusDot status={style.tone} className={cn("shrink-0", isRunning(step.status) && "animate-pulse")} />
                  ) : (
                    <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-fg-subtle/25" />
                  )}
                </span>
                {result && (
                  <span className={cn("mt-0.5 block truncate pl-[22px] text-[11px] tabular-nums", TONE_TEXT[result.tone])}>
                    {result.text}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {editable && (data.onAddStep || data.onAddLibraryStep) && (
        <div style={{ height: FOOTER_H }} className="nodrag nopan flex shrink-0 items-center gap-1 border-t border-border px-1.5">
          {data.onAddStep && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                data.onAddStep?.(job.id);
              }}
              className="flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
            >
              <Plus className="size-3.5" />
              Add step
            </button>
          )}
          {data.onAddLibraryStep && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                data.onAddLibraryStep?.(job.id);
              }}
              className="ml-auto flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
            >
              <BookOpen className="size-3.5" />
              Ready-made
            </button>
          )}
        </div>
      )}

      <Handle type="source" position={Position.Right} style={HANDLE_STYLE} className={HANDLE} isConnectable={false} />
    </div>
  );
}

const nodeTypes = { job: JobNode };

export function PipelineCanvas(props: {
  jobs: PipelineJobView[];
  approval?: { environmentName: string; required: boolean } | null;
  /** `${jobId}:${stepIndex}` of the step being configured */
  selected: string | null;
  onSelect: (key: string | null) => void;
  /** Drag a step up or down inside its own card to move it. Omitted ⇒ read-only. */
  onReorder?: (jobId: string, from: number, to: number) => void;
  /** "Add step" at the foot of a card */
  onAddStep?: (jobId: string) => void;
  /** "Ready-made" at the foot of a card — a step from the workspace library */
  onAddLibraryStep?: (jobId: string) => void;
  /** jobs whose steps cannot be edited here (a stage from a job template) */
  lockedJobs?: string[];
}) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

function Canvas({
  jobs,
  approval,
  selected,
  onSelect,
  onReorder,
  onAddStep,
  onAddLibraryStep,
  lockedJobs,
}: Parameters<typeof PipelineCanvas>[0]) {
  const { nodes, edges, layout } = useMemo(() => {
    const [selectedJob, selectedRaw] = (selected ?? "").split(":");
    // the step that deploys gets the approval row in front of it
    const deployJob = approval?.required ? jobs.find((j) => j.steps.some((s) => s.uses === "deploy")) : undefined;
    const locked = new Set(lockedJobs ?? []);

    const prepared = jobs.map((job) => {
      const editable = !locked.has(job.id);
      const rows: Row[] = [];
      job.steps.forEach((step, index) => {
        if (deployJob?.id === job.id && step.uses === "deploy" && !rows.some((r) => r.kind === "approval")) {
          rows.push({ kind: "approval" });
        }
        rows.push({ kind: "step", step, index, result: stepResult(step) });
      });
      const footer = editable && (onAddStep || onAddLibraryStep) ? FOOTER_H : 0;
      const services = job.services && job.services.length > 0 ? SERVICES_H : 0;
      const height = BORDER + HEADER_H + services + LIST_PAD + rowsHeight(rows) + footer;
      return { job, rows, editable, height };
    });

    const layout = layoutStages(
      prepared.map((p) => ({ id: p.job.id, needs: p.job.needs, height: p.height })),
      { cardWidth: CARD_WIDTH, gapX: GAP_X, gapY: GAP_Y },
    );

    const nodes: Node<JobNodeData>[] = prepared.map(({ job, rows, editable, height }) => ({
      id: job.id,
      type: "job",
      position: layout.positions[job.id] ?? { x: 0, y: 0 },
      draggable: false,
      selectable: false,
      data: {
        job,
        rows,
        height,
        editable,
        fanOut: fanOutLabel(job),
        selectedIndex: selectedJob === job.id && selectedRaw !== undefined && selectedRaw !== "" ? Number(selectedRaw) : null,
        approvalFor: approval?.environmentName ?? null,
        onSelect,
        onReorder,
        onAddStep: editable ? onAddStep : undefined,
        onAddLibraryStep: editable ? onAddLibraryStep : undefined,
      },
    }));

    const ids = new Set(jobs.map((j) => j.id));
    const edges: Edge[] = jobs.flatMap((job) =>
      job.needs
        .filter((need) => ids.has(need) && need !== job.id)
        .map((need) => ({
          id: `${need}->${job.id}`,
          source: need,
          target: job.id,
          type: "smoothstep",
          pathOptions: { borderRadius: 12 },
          animated: isRunning(job.status),
          style: { stroke: "var(--border-strong)", strokeWidth: 1.5 },
        })),
    );

    return { nodes, edges, layout };
  }, [jobs, approval, selected, onSelect, onReorder, onAddStep, onAddLibraryStep, lockedJobs]);

  // as tall as the tallest column, within bounds — the page scrolls, not the canvas
  const height = Math.min(Math.max(layout.height + CANVAS_PAD * 2, CANVAS_MIN), CANVAS_MAX);

  // open at full size; only shrink to fit down to MIN_FIT_ZOOM, and when even that
  // is too wide, start at the left (where the build starts) instead of the middle
  const box = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setBoxWidth(Math.round(entry!.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const flow = useReactFlow();
  useEffect(() => {
    if (boxWidth === 0 || layout.width === 0) return;
    const zoom = Math.min(
      1,
      Math.max(
        MIN_FIT_ZOOM,
        Math.min((boxWidth - CANVAS_PAD * 2) / layout.width, (height - CANVAS_PAD * 2) / layout.height),
      ),
    );
    const w = layout.width * zoom;
    const h = layout.height * zoom;
    flow.setViewport({
      x: w + CANVAS_PAD * 2 <= boxWidth ? (boxWidth - w) / 2 : CANVAS_PAD,
      y: h + CANVAS_PAD * 2 <= height ? (height - h) / 2 : CANVAS_PAD,
      zoom,
    });
  }, [flow, boxWidth, height, layout.width, layout.height]);

  return (
    <div ref={box} style={{ height }} className="overflow-hidden rounded-lg border border-border bg-elev-2">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        zoomOnDoubleClick={false}
        preventScrolling={false}
        minZoom={0.4}
        maxZoom={1.5}
        proOptions={{ hideAttribution: true }}
        onPaneClick={() => onSelect(null)}
      >
        <Background gap={20} size={1} color="var(--grid-line)" />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  );
}
