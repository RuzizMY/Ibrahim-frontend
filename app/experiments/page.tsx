"use client";

import Link from "next/link";
import { ArrowRight, FlaskConical, GitBranch, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow, Frame, KpiRow, KpiTile, Meta, StatusPill, statusTone } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { useModels } from "@/hooks/api/useModels";
import { useAllWorkflowRuns, useWorkflows } from "@/hooks/api/useWorkflows";
import { useAuthStore } from "@/lib/auth-store";
import { isExperimentWorkflow, latestWorkflowRunFor } from "@/lib/ml-lifecycle";

export default function ExperimentsPage() {
  const modelsQuery = useModels({ limit: 100 });
  const workflowsQuery = useWorkflows({ limit: 100 });
  const runsQuery = useAllWorkflowRuns({ limit: 100 });
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);

  const models = modelsQuery.data?.items ?? [];
  const workflows = (workflowsQuery.data?.items ?? []).filter(isExperimentWorkflow);
  const runs = runsQuery.data?.items ?? [];
  const linkedRuns = models.filter((model) => model.registry?.lineage?.experimentRunId).length;

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>ml · experiments</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Experiments</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Compare evaluation workflows and model registry lineage before promoting a model version.
          </p>
        </div>
        <Link href="/workflows/new">
          <Button className="cta" size="sm">
            <Workflow className="size-3.5" />
            New Experiment Flow
          </Button>
        </Link>
      </div>

      <KpiRow>
        <KpiTile label="Experiment workflows" value={workflowsQuery.isLoading ? "…" : workflows.length} />
        <KpiTile label="Linked models" value={modelsQuery.isLoading ? "…" : linkedRuns} />
        <KpiTile label="Recent runs" value={runsQuery.isLoading ? "…" : runs.length} />
        <KpiTile label="Comparison" status="neutral" value="API" hint="pending" />
      </KpiRow>

      <Frame
        crumbs={[workspace?.slug ?? "workspace", "ml", "experiment runs"]}
        right={<Meta parts={[`${workflows.length} ${workflows.length === 1 ? "workflow" : "workflows"}`]} />}
      >
        <p className="text-[13px] text-muted-foreground">
          Until dedicated experiment APIs exist, workflow runs and model lineage carry the experiment trail.
        </p>
        <QueryState
          isLoading={workflowsQuery.isLoading || runsQuery.isLoading}
          isError={workflowsQuery.isError || runsQuery.isError}
          error={workflowsQuery.error ?? runsQuery.error}
          isEmpty={workflows.length === 0}
          emptyIcon={FlaskConical}
          emptyTitle="No experiment workflows"
          emptyText="Create an evaluation or benchmark workflow to start collecting comparable runs."
          onRetry={() => {
            void workflowsQuery.refetch();
            void runsQuery.refetch();
          }}
        >
          <ul className="-mx-1 divide-y divide-border">
            {workflows.map((workflow) => {
              const run = latestWorkflowRunFor(workflow, runs);
              return (
                <li key={workflow.id}>
                  <Link
                    href={run ? `/workflows/runs/${run.id}` : `/workflows/${workflow.id}/edit`}
                    className="group flex h-[52px] items-center gap-3 rounded-md px-2 transition-colors duration-200 hover:bg-elev-3"
                  >
                    <StatusPill
                      status={run ? statusTone(run.status) : "neutral"}
                      className="w-[74px] shrink-0 justify-center"
                    >
                      {run ? run.status : "no runs"}
                    </StatusPill>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] text-foreground">{workflow.name}</p>
                      <p className="truncate text-[11px] text-fg-subtle">
                        {run ? `Latest run ${run.status}` : "No runs captured yet"} · workflow
                      </p>
                    </div>
                    <GitBranch className="size-3.5 shrink-0 text-fg-subtle" />
                    <ArrowRight className="size-3.5 shrink-0 text-fg-subtle transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </QueryState>
      </Frame>
    </div>
  );
}
