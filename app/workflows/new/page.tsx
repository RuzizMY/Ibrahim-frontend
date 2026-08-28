"use client";

// WORKFLOW_DAG W7 — three tiers plus a template row.
//
// The tiers are not skill levels, they are three honest answers to "what shape
// is this job": a form for a linear one, a canvas for a graph, and YAML for the
// person who wants it in a repo. All three produce the same `tasks[]`, so
// nothing is lost by starting in the wrong one.
//
// The template row exists because fan-out over a spilled dataset, a sensor
// gating a branch, and an interval-keyed incremental load are all things you
// have to already know exist before you can search for them.

import { useState } from "react";
import { useRouter } from "next/navigation";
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
  Workflow,
  Zap,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SimpleWorkflowEditor } from "@/components/workflow/SimpleWorkflowEditor";
import { VisualWorkflowEditor } from "@/components/workflow/VisualWorkflowEditor";
import { ImportWorkflowDialog } from "@/components/workflow/ImportWorkflowDialog";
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
  const router = useRouter();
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
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-background p-6">
      <div className="flex items-center justify-between gap-3 mb-8">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => router.push("/workflows")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Create Workflow</h1>
            <p className="text-muted-foreground mt-1">Pick how you want to build it.</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
          <Download className="mr-2 h-3.5 w-3.5" />
          Import from Airflow or Prefect
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl">
        <Card
          className="cursor-pointer hover:border-primary/60 transition-colors"
          onClick={() => setMode("simple")}
        >
          <CardContent className="p-6 space-y-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10">
              <Zap className="h-5 w-5 text-primary" />
            </div>
            <h2 className="text-lg font-semibold">Simple</h2>
            <p className="text-sm text-muted-foreground">
              A form: schedule a trigger, optionally fetch from a source, transform with a Python or
              JavaScript script, then run one action. Fastest for a straight line.
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:border-primary/60 transition-colors"
          onClick={() => {
            setSeed(null);
            setMode("visual");
          }}
        >
          <CardContent className="p-6 space-y-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10">
              <Workflow className="h-5 w-5 text-primary" />
            </div>
            <h2 className="text-lg font-semibold">Task Graph</h2>
            <p className="text-sm text-muted-foreground">
              A canvas of tasks wired by dependencies. Independent tasks run in parallel, each retries
              on its own, and a failed task re-runs without repeating the work above it.
            </p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:border-primary/60 transition-colors"
          onClick={() => {
            setSeed(null);
            setMode("visual");
          }}
        >
          <CardContent className="p-6 space-y-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10">
              <Code2 className="h-5 w-5 text-primary" />
            </div>
            <h2 className="text-lg font-semibold">Code</h2>
            <p className="text-sm text-muted-foreground">
              The same graph as YAML, edited in Monaco and reviewable in a pull request. Create it,
              then switch to the Code tab — canvas and code are one object, not two copies.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Templates: the non-obvious capabilities, as working graphs. */}
      <div className="mt-10 max-w-5xl">
        <div className="flex items-center gap-2 mb-3">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold">Start from a shape</h2>
          {templates.isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {(templates.data?.items ?? []).map((t) => {
            const Icon = TEMPLATE_ICON[t.id] ?? Layers;
            return (
              <button
                key={t.id}
                onClick={() => startFromTemplate(t)}
                className="rounded-lg border border-border/60 bg-card p-4 text-left transition-colors hover:border-primary/60"
              >
                <div className="flex items-start justify-between gap-2">
                  <Icon className="h-4 w-4 text-primary shrink-0" />
                  <Badge variant="outline" className="text-[10px] shrink-0">
                    {t.tasks.length} task{t.tasks.length === 1 ? "" : "s"}
                  </Badge>
                </div>
                <h3 className="mt-2 text-sm font-semibold">{t.name}</h3>
                <p className="mt-0.5 text-[11px] font-medium text-primary">{t.useCase}</p>
                <p className="mt-1.5 text-xs text-muted-foreground line-clamp-3">{t.description}</p>
                {t.placeholders.length > 0 && (
                  <p className="mt-2 text-[10px] text-muted-foreground">
                    Needs: {t.placeholders.map((p) => p.label).join(", ")}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <ImportWorkflowDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}
