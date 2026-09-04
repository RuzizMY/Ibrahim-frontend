"use client";

import Link from "next/link";
import { Boxes, Clock, Database, GitFork, Plus, Table2, Workflow } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useWorkflowDatasets, useWorkflows } from "@/hooks/api/useWorkflows";
import { datasetShape, isFeatureWorkflow } from "@/lib/ml-lifecycle";

function countLabel(value: number, loading: boolean): string {
  return loading ? "..." : String(value);
}

export default function FeatureStorePage() {
  const datasetsQuery = useDatasets({ limit: 100 });
  const workflowDatasetsQuery = useWorkflowDatasets({ limit: 100 });
  const workflowsQuery = useWorkflows({ limit: 100 });

  const datasets = datasetsQuery.data?.items ?? [];
  const workflowDatasets = workflowDatasetsQuery.data?.items ?? [];
  const featureWorkflows = (workflowsQuery.data?.items ?? []).filter(isFeatureWorkflow);
  const candidates = datasets.filter((dataset) => dataset.fields.some((field) => field.kind === "metric"));

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Feature Store</h1>
          <p className="mt-2 text-muted-foreground">
            Feature sets are planned as governed views over dataset versions and workflow materialization.
          </p>
        </div>
        <Link href="/workflows/new">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Materialize
          </Button>
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Boxes className="h-5 w-5 text-primary" />
            <div>
              <p className="text-2xl font-bold">{countLabel(candidates.length, datasetsQuery.isLoading)}</p>
              <p className="text-xs text-muted-foreground">Feature candidates</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Workflow className="h-5 w-5 text-sky-500" />
            <div>
              <p className="text-2xl font-bold">{countLabel(featureWorkflows.length, workflowsQuery.isLoading)}</p>
              <p className="text-xs text-muted-foreground">Materialization flows</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Database className="h-5 w-5 text-emerald-500" />
            <div>
              <p className="text-2xl font-bold">
                {countLabel(workflowDatasets.length, workflowDatasetsQuery.isLoading)}
              </p>
              <p className="text-xs text-muted-foreground">Workflow outputs</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Clock className="h-5 w-5 text-amber-500" />
            <div>
              <p className="text-2xl font-bold">v1</p>
              <p className="text-xs text-muted-foreground">Metadata-only slice</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Candidate Feature Sets</CardTitle>
          <CardDescription>
            Datasets with metrics can be promoted into reusable offline features once feature-set APIs land.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={datasetsQuery.isLoading}
            isError={datasetsQuery.isError}
            error={datasetsQuery.error}
            isEmpty={candidates.length === 0}
            emptyIcon={Table2}
            emptyTitle="No feature candidates"
            emptyText="Curate dataset fields first, then materialize them with a workflow."
            onRetry={() => datasetsQuery.refetch()}
          >
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {candidates.map((dataset) => (
                <Link href={`/datasets/${dataset.id}`} key={dataset.id} className="block">
                  <Card className="h-full transition-colors hover:border-primary/50 hover:bg-muted/40">
                    <CardContent className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{dataset.label}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{datasetShape(dataset)}</p>
                        </div>
                        <Badge variant="outline">offline</Badge>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <GitFork className="h-3.5 w-3.5" />
                        Dataset version and lineage source
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          </QueryState>
        </CardContent>
      </Card>
    </div>
  );
}
