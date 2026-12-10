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
import { CatalogCard, CatalogGrid, Eyebrow, Pill } from "@/components/ops";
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
    <div className="flex h-full flex-1 flex-col space-y-4 overflow-y-auto p-3 sm:p-4">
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

      <CatalogGrid className="max-w-5xl md:grid-cols-3 xl:grid-cols-3">
        <CatalogCard
          icon={<Zap />}
          title="Simple"
          subtitle="A form"
          clamp={0}
          description="Schedule a trigger, optionally fetch from a source, transform with a Python or JavaScript script, then run one action. Fastest for a straight line."
          onPick={() => setMode("simple")}
        />
        <CatalogCard
          icon={<Workflow />}
          title="Task Graph"
          subtitle="A canvas"
          clamp={0}
          description="Tasks wired by dependencies. Independent tasks run in parallel, each retries on its own, and a failed task re-runs without repeating the work above it."
          onPick={() => {
            setSeed(null);
            setMode("visual");
          }}
        />
        <CatalogCard
          icon={<Code2 />}
          title="Code"
          subtitle="YAML"
          clamp={0}
          description="The same graph as YAML, edited in Monaco and reviewable in a pull request. Create it, then switch to the Code tab — canvas and code are one object, not two copies."
          onPick={() => {
            setSeed(null);
            setMode("visual");
          }}
        />
      </CatalogGrid>

      {/* Templates: the non-obvious capabilities, as working graphs. */}
      <div className="max-w-5xl pt-2">
        <div className="mb-3 flex items-center gap-2">
          <FileText className="size-4 text-fg-subtle" />
          <h2 className="text-sm font-semibold">Start from a shape</h2>
          {templates.isLoading && <Loader2 className="size-3.5 animate-spin text-fg-subtle" />}
        </div>
        <CatalogGrid>
          {(templates.data?.items ?? []).map((t) => {
            const Icon = TEMPLATE_ICON[t.id] ?? Layers;
            return (
              <CatalogCard
                key={t.id}
                icon={<Icon />}
                title={t.name}
                subtitle={t.useCase}
                chip={
                  <Pill className="shrink-0 py-0 text-[11px] leading-5 tabular-nums">
                    {t.tasks.length} task{t.tasks.length === 1 ? "" : "s"}
                  </Pill>
                }
                description={t.description}
                clamp={3}
                meta={t.placeholders.length > 0 && <span>Needs: {t.placeholders.map((p) => p.label).join(", ")}</span>}
                onPick={() => startFromTemplate(t)}
              />
            );
          })}
        </CatalogGrid>
      </div>

      <ImportWorkflowDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}
