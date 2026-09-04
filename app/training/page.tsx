"use client";

import Link from "next/link";
import { Activity, BrainCircuit, Container, Cpu, Database, Workflow } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { useModels } from "@/hooks/api/useModels";
import { useAllWorkflowRuns, useWorkflowDatasets, useWorkflows } from "@/hooks/api/useWorkflows";
import { isTrainingWorkflow, latestWorkflowRunFor, modelLineageScore, workflowTasks } from "@/lib/ml-lifecycle";

export default function TrainingJobsPage() {
  const workflowsQuery = useWorkflows({ limit: 100 });
  const runsQuery = useAllWorkflowRuns({ limit: 100 });
  const workflowDatasetsQuery = useWorkflowDatasets({ limit: 100 });
  const modelsQuery = useModels({ limit: 100 });

  const workflows = (workflowsQuery.data?.items ?? []).filter(isTrainingWorkflow);
  const runs = runsQuery.data?.items ?? [];
  const workflowDatasets = workflowDatasetsQuery.data?.items ?? [];
  const models = modelsQuery.data?.items ?? [];
  const modelsWithTraining = models.filter((model) => model.registry?.lineage?.trainingJobId).length;

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Training Jobs</h1>
          <p className="mt-2 text-muted-foreground">
            Training uses the workflow engine, dataset refs and model registry metadata from the existing control plane.
          </p>
        </div>
        <Link href="/workflows/new">
          <Button>
            <Workflow className="mr-2 h-4 w-4" />
            New Training Flow
          </Button>
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Cpu className="h-5 w-5 text-primary" />
            <div>
              <p className="text-2xl font-bold">{workflowsQuery.isLoading ? "..." : workflows.length}</p>
              <p className="text-xs text-muted-foreground">Training workflows</p>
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
            <Database className="h-5 w-5 text-sky-500" />
            <div>
              <p className="text-2xl font-bold">
                {workflowDatasetsQuery.isLoading ? "..." : workflowDatasets.length}
              </p>
              <p className="text-xs text-muted-foreground">Dataset refs</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <BrainCircuit className="h-5 w-5 text-amber-500" />
            <div>
              <p className="text-2xl font-bold">{modelsQuery.isLoading ? "..." : modelsWithTraining}</p>
              <p className="text-xs text-muted-foreground">Models with training lineage</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Workflow-backed Jobs</CardTitle>
          <CardDescription>
            Container, script and model tasks form the minimal training-job slice without a second pipeline engine.
          </CardDescription>
        </CardHeader>
        <CardContent>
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
                  <Link href={run ? `/workflows/runs/${run.id}` : `/workflows/${workflow.id}/edit`} key={workflow.id}>
                    <Card className="h-full transition-colors hover:border-primary/50 hover:bg-muted/40">
                      <CardContent className="space-y-3 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{workflow.name}</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {tasks.length} tasks · {run ? `latest ${run.status}` : "not run yet"}
                            </p>
                          </div>
                          <Badge variant="outline">{workflow.status}</Badge>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {tasks.slice(0, 5).map((task) => (
                            <Badge key={task.id} variant="outline" className="text-[10px]">
                              {task.run.kind}
                            </Badge>
                          ))}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Container className="h-3.5 w-3.5" />
                          Artifacts and metrics attach through model registry metadata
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

      {models.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Model Lineage Readiness</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {models.slice(0, 6).map((model) => {
              const lineage = modelLineageScore(model);
              return (
                <Link href="/models" key={model.id} className="block">
                  <div className="rounded-md border border-border p-3">
                    <p className="truncate text-sm font-medium">{model.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {lineage.complete}/{lineage.total} lineage fields filled
                    </p>
                  </div>
                </Link>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
