"use client";

import Link from "next/link";
import { Container, Cpu, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Eyebrow,
  Frame,
  GlowCard,
  KpiRow,
  KpiTile,
  Meta,
  Pill,
  ProgressBar,
  StatusPill,
  statusTone,
} from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { useModels } from "@/hooks/api/useModels";
import { useAllWorkflowRuns, useWorkflowDatasets, useWorkflows } from "@/hooks/api/useWorkflows";
import { useAuthStore } from "@/lib/auth-store";
import { isTrainingWorkflow, latestWorkflowRunFor, modelLineageScore, workflowTasks } from "@/lib/ml-lifecycle";

export default function TrainingJobsPage() {
  const workflowsQuery = useWorkflows({ limit: 100 });
  const runsQuery = useAllWorkflowRuns({ limit: 100 });
  const workflowDatasetsQuery = useWorkflowDatasets({ limit: 100 });
  const modelsQuery = useModels({ limit: 100 });
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const slug = workspace?.slug ?? "workspace";

  const workflows = (workflowsQuery.data?.items ?? []).filter(isTrainingWorkflow);
  const runs = runsQuery.data?.items ?? [];
  const workflowDatasets = workflowDatasetsQuery.data?.items ?? [];
  const models = modelsQuery.data?.items ?? [];
  const modelsWithTraining = models.filter((model) => model.registry?.lineage?.trainingJobId).length;

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>ml · training</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Training Jobs</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Training uses the workflow engine, dataset refs and model registry metadata from the existing control plane.
          </p>
        </div>
        <Link href="/workflows/new">
          <Button className="cta" size="sm">
            <Workflow className="size-3.5" />
            New Training Flow
          </Button>
        </Link>
      </div>

      <KpiRow>
        <KpiTile label="Training workflows" value={workflowsQuery.isLoading ? "…" : workflows.length} />
        <KpiTile label="Recent runs" value={runsQuery.isLoading ? "…" : runs.length} />
        <KpiTile label="Dataset refs" value={workflowDatasetsQuery.isLoading ? "…" : workflowDatasets.length} />
        <KpiTile label="Models with training lineage" value={modelsQuery.isLoading ? "…" : modelsWithTraining} />
      </KpiRow>

      <Frame
        crumbs={[slug, "ml", "workflow-backed jobs"]}
        right={<Meta parts={[`${workflows.length} ${workflows.length === 1 ? "job" : "jobs"}`]} />}
      >
        <p className="text-[13px] text-muted-foreground">
          Container, script and model tasks form the minimal training-job slice without a second pipeline engine.
        </p>
        <QueryState
          isLoading={workflowsQuery.isLoading || runsQuery.isLoading}
          isError={workflowsQuery.isError || runsQuery.isError}
          error={workflowsQuery.error ?? runsQuery.error}
          isEmpty={workflows.length === 0}
          emptyIcon={Cpu}
          emptyTitle="No training jobs"
          emptyText="Create a workflow with script, container or model tasks to register training lineage."
          onRetry={() => {
            void workflowsQuery.refetch();
            void runsQuery.refetch();
          }}
        >
          <div className="grid gap-3 xl:grid-cols-2">
            {workflows.map((workflow) => {
              const run = latestWorkflowRunFor(workflow, runs);
              const tasks = workflowTasks(workflow);
              return (
                <Link
                  href={run ? `/workflows/runs/${run.id}` : `/workflows/${workflow.id}/edit`}
                  key={workflow.id}
                  className="block h-full"
                >
                  <GlowCard className="h-full p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{workflow.name}</p>
                        <p className="mt-0.5 truncate tabular-nums text-[11px] text-fg-subtle">
                          {tasks.length} tasks · {run ? `latest ${run.status}` : "not run yet"}
                        </p>
                      </div>
                      <StatusPill status={statusTone(workflow.status)}>{workflow.status}</StatusPill>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {tasks.slice(0, 5).map((task) => (
                        <Pill key={task.id} className="px-2 text-[11px]">
                          {task.run.kind}
                        </Pill>
                      ))}
                    </div>
                    <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                      <Container className="size-3.5 text-fg-subtle" />
                      Artifacts and metrics attach through model registry metadata
                    </div>
                  </GlowCard>
                </Link>
              );
            })}
          </div>
        </QueryState>
      </Frame>

      {models.length > 0 && (
        <Frame crumbs={[slug, "ml", "model lineage readiness"]}>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {models.slice(0, 6).map((model) => {
              const lineage = modelLineageScore(model);
              return (
                <Link href="/models" key={model.id} className="block">
                  <div className="rounded-lg border border-border bg-elev-2 p-3.5 transition-colors duration-200 hover:border-border-strong">
                    <p className="truncate text-xs font-medium text-foreground">{model.name}</p>
                    <p className="mt-1 tabular-nums text-[11px] text-fg-subtle">
                      {lineage.complete}/{lineage.total} lineage fields filled
                    </p>
                    <ProgressBar
                      className="mt-2"
                      pct={lineage.total ? (lineage.complete / lineage.total) * 100 : 0}
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        </Frame>
      )}
    </div>
  );
}
