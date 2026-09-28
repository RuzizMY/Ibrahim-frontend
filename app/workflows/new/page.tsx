"use client";

// WORKFLOW_DAG W7 — three tiers plus a template row.
//
// The tiers are not skill levels, they are three honest answers to "what shape
// is this job": a form for a linear one, a canvas for a graph, and YAML for the
// person who wants it in a repo. All three produce the same `tasks[]`, so
// nothing is lost by starting in the wrong one.
//
// Above the tiers (W9 Level 1): describe it in a sentence and the model writes
// the graph, against this workspace's real connectors. It lands in the same
// place — a paused workflow — and a dry run is one click from the preview.
//
// The template row exists because fan-out over a spilled dataset, a sensor
// gating a branch, and an interval-keyed incremental load are all things you
// have to already know exist before you can search for them.

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarClock,
  Code2,
  Download,
  FileText,
  Hourglass,
  LifeBuoy,
  Layers,
  Loader2,
  Send,
  Sparkles,
  Workflow,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow, GlowCard, Pill } from "@/components/ops";
import { cn } from "@/lib/utils";
import { SimpleWorkflowEditor } from "@/components/workflow/SimpleWorkflowEditor";
import { VisualWorkflowEditor } from "@/components/workflow/VisualWorkflowEditor";
import { ImportWorkflowDialog } from "@/components/workflow/ImportWorkflowDialog";
import { GenerateWorkflowPanel } from "@/components/workflow/GenerateWorkflowPanel";
import { useWorkflowTemplates } from "@/hooks/api/useWorkflows";
import type { TaskSpec, WorkflowTemplate, WorkflowTrigger } from "@/lib/api/endpoints/workflows";

type Mode = "choose" | "simple" | "visual";

const TEMPLATE_ICON: Record<string, React.ElementType> = {
  "etl-warehouse": Layers,
  "partitioned-batch": Layers,
  "daily-report": Send,
  "sensor-process": Hourglass,
  "incremental-load": CalendarClock,
  "support-case-triage": LifeBuoy,
};

/** A GlowCard that acts as a button — click or Enter/Space. */
function ChoiceCard({
  onPick,
  className,
  children,
}: {
  onPick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <GlowCard
      role="button"
      tabIndex={0}
      onClick={onPick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPick();
        }
      }}
      className={cn("cursor-pointer", className)}
    >
      {children}
    </GlowCard>
  );
}

/** Icon tile on a choice card: neutral until hovered, then brand. */
function IconTile({ icon: Icon }: { icon: React.ElementType }) {
  return (
    <div className="flex size-9 items-center justify-center rounded-md border border-border bg-elev-2">
      <Icon className="size-4 text-fg-subtle transition-colors duration-300 group-hover/glow:text-primary" />
    </div>
  );
}

export default function NewWorkflowPage() {
  const [mode, setMode] = useState<Mode>("choose");
  const [seed, setSeed] = useState<{ tasks: TaskSpec[]; trigger: WorkflowTrigger; name: string } | null>(
    null,
  );
  const [importing, setImporting] = useState(false);
  const templates = useWorkflowTemplates();

  if (mode === "simple") return <SimpleWorkflowEditor />;
  if (mode === "visual") {
    return <VisualWorkflowEditor seed={seed ?? undefined} />;
  }

  const startFromTemplate = (t: WorkflowTemplate) => {
    setSeed({ tasks: t.tasks, trigger: t.trigger, name: t.name });
    setMode("visual");
  };

  return (
    <div className="flex h-full flex-1 flex-col space-y-6 overflow-y-auto p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link
            href="/workflows"
            className="mb-2 inline-flex items-center gap-1 text-[11px] text-fg-subtle transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3" />
            All workflows
          </Link>
          <div>
            <Eyebrow>automation · workflows</Eyebrow>
          </div>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Create Workflow</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">Describe it, or pick how you want to build it.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
          <Download className="size-3.5" />
          Import from Airflow or Prefect
        </Button>
      </div>

      {/* W9: describe it — the model writes the graph, the engine validates it. */}
      <div className="max-w-5xl">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Sparkles className="size-4 text-fg-subtle" />
          <h2 className="text-sm font-semibold">Describe it</h2>
          <span className="text-[11px] text-fg-subtle">
            written by the assistant model · checked against your connectors · saved paused
          </span>
        </div>
        <GenerateWorkflowPanel />
      </div>

      <div className="grid max-w-5xl grid-cols-1 gap-3 md:grid-cols-3">
        <ChoiceCard onPick={() => setMode("simple")}>
          <div className="space-y-3">
            <IconTile icon={Zap} />
            <h2 className="text-base font-semibold">Simple</h2>
            <p className="text-[13px] text-muted-foreground">
              A form: schedule a trigger, optionally fetch from a source, transform with a Python or
              JavaScript script, then run one action. Fastest for a straight line.
            </p>
          </div>
        </ChoiceCard>

        <ChoiceCard
          onPick={() => {
            setSeed(null);
            setMode("visual");
          }}
        >
          <div className="space-y-3">
            <IconTile icon={Workflow} />
            <h2 className="text-base font-semibold">Task Graph</h2>
            <p className="text-[13px] text-muted-foreground">
              A canvas of tasks wired by dependencies. Independent tasks run in parallel, each retries
              on its own, and a failed task re-runs without repeating the work above it.
            </p>
          </div>
        </ChoiceCard>

        <ChoiceCard
          onPick={() => {
            setSeed(null);
            setMode("visual");
          }}
        >
          <div className="space-y-3">
            <IconTile icon={Code2} />
            <h2 className="text-base font-semibold">Code</h2>
            <p className="text-[13px] text-muted-foreground">
              The same graph as YAML, edited in Monaco and reviewable in a pull request. Create it,
              then switch to the Code tab — canvas and code are one object, not two copies.
            </p>
          </div>
        </ChoiceCard>
      </div>

      {/* Templates: the non-obvious capabilities, as working graphs. */}
      <div className="max-w-5xl pt-2">
        <div className="mb-3 flex items-center gap-2">
          <FileText className="size-4 text-fg-subtle" />
          <h2 className="text-sm font-semibold">Start from a shape</h2>
          {templates.isLoading && <Loader2 className="size-3.5 animate-spin text-fg-subtle" />}
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {(templates.data?.items ?? []).map((t) => {
            const Icon = TEMPLATE_ICON[t.id] ?? Layers;
            return (
              <ChoiceCard key={t.id} className="p-4" onPick={() => startFromTemplate(t)}>
                <div className="flex items-start justify-between gap-2">
                  <Icon className="size-4 shrink-0 text-fg-subtle transition-colors duration-300 group-hover/glow:text-primary" />
                  <Pill className="shrink-0 py-0 text-[11px] leading-5 tabular-nums">
                    {t.tasks.length} task{t.tasks.length === 1 ? "" : "s"}
                  </Pill>
                </div>
                <h3 className="mt-2 text-[13px] font-semibold">{t.name}</h3>
                <p className="mt-0.5 text-[11px] font-medium text-primary">{t.useCase}</p>
                <p className="mt-1.5 line-clamp-3 text-xs text-muted-foreground">{t.description}</p>
                {t.placeholders.length > 0 && (
                  <p className="mt-2 text-[11px] text-fg-subtle">
                    Needs: {t.placeholders.map((p) => p.label).join(", ")}
                  </p>
                )}
              </ChoiceCard>
            );
          })}
        </div>
      </div>

      <ImportWorkflowDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}
