"use client";

import Link from "next/link";
import { Activity, BarChart3, BrainCircuit, FlaskConical, GitBranch, Workflow } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { useModels } from "@/hooks/api/useModels";
import { useAllWorkflowRuns, useWorkflows } from "@/hooks/api/useWorkflows";
import { isExperimentWorkflow, latestWorkflowRunFor } from "@/lib/ml-lifecycle";

export default function ExperimentsPage() {
  const modelsQuery = useModels({ limit: 100 });
  const workflowsQuery = useWorkflows({ limit: 100 });
  const runsQuery = useAllWorkflowRuns({ limit: 100 });

  const models = modelsQuery.data?.items ?? [];
  const workflows = (workflowsQuery.data?.items ?? []).filter(isExperimentWorkflow);
  const runs = runsQuery.data?.items ?? [];
  const linkedRuns = models.filter((model) => model.registry?.lineage?.experimentRunId).length;

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Experiments</h1>
          <p className="mt-2 text-muted-foreground">
            Compare evaluation workflows and model registry lineage before promoting a model version.
          </p>
        </div>
        <Link href="/workflows/new">
          <Button>
            <Workflow className="mr-2 h-4 w-4" />
            New Experiment Flow
          </Button>
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <FlaskConical className="h-5 w-5 text-primary" />
            <div>
              <p className="text-2xl font-bold">{workflowsQuery.isLoading ? "..." : workflows.length}</p>
              <p className="text-xs text-muted-foreground">Experiment workflows</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <BrainCircuit className="h-5 w-5 text-sky-500" />
            <div>
              <p className="text-2xl font-bold">{modelsQuery.isLoading ? "..." : linkedRuns}</p>
              <p className="text-xs text-muted-foreground">Linked models</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Activity className="h-5 w-5 text-emerald-500" />
            <div>
              <p className="text-2xl font-bold">{runsQuery.isLoading ? "..." : runs.length}</p>
              <p className="text-xs text-muted-foreground">Recent runs</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <BarChart3 className="h-5 w-5 text-amber-500" />
            <div>
              <p className="text-2xl font-bold">API</p>
              <p className="text-xs text-muted-foreground">Comparison pending</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Experiment Runs</CardTitle>
          <CardDescription>
            Until dedicated experiment APIs exist, workflow runs and model lineage carry the experiment trail.
          </CardDescription>
        </CardHeader>
        <CardContent>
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
            <div className="space-y-3">
              {workflows.map((workflow) => {
                const run = latestWorkflowRunFor(workflow, runs);
                return (
                  <Link href={run ? `/workflows/runs/${run.id}` : `/workflows/${workflow.id}/edit`} key={workflow.id}>
                    <Card className="transition-colors hover:border-primary/50 hover:bg-muted/40">
                      <CardContent className="flex items-center justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{workflow.name}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {run ? `Latest run ${run.status}` : "No runs captured yet"}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">workflow</Badge>
                          <GitBranch className="h-4 w-4 text-muted-foreground" />
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                );
              })}
            </div>
          </QueryState>
        </CardContent>
      </Card>
    </div>
  );
}
