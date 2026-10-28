"use client";

import Link from "next/link";
import { ArrowRight, GitFork, Plus, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow, Frame, GlowCard, KpiRow, KpiTile, Meta, Pill } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useWorkflowDatasets, useWorkflows } from "@/hooks/api/useWorkflows";
import { useAuthStore } from "@/lib/auth-store";
import { datasetShape, isFeatureWorkflow } from "@/lib/ml-lifecycle";

function countLabel(value: number, loading: boolean): string {
  return loading ? "…" : String(value);
}

export default function FeatureStorePage() {
  const datasetsQuery = useDatasets({ limit: 100 });
  const workflowDatasetsQuery = useWorkflowDatasets({ limit: 100 });
  const workflowsQuery = useWorkflows({ limit: 100 });
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);

  const datasets = datasetsQuery.data?.items ?? [];
  const workflowDatasets = workflowDatasetsQuery.data?.items ?? [];
  const featureWorkflows = (workflowsQuery.data?.items ?? []).filter(isFeatureWorkflow);
  const candidates = datasets.filter((dataset) => dataset.fields.some((field) => field.kind === "metric"));

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>ml · feature store</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Feature Store</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Feature sets are planned as governed views over dataset versions and workflow materialization.
          </p>
        </div>
        <Link href="/workflows/new">
          <Button className="cta" size="sm">
            <Plus className="size-3.5" />
            Materialize
          </Button>
        </Link>
      </div>

      <KpiRow>
        <KpiTile label="Feature candidates" value={countLabel(candidates.length, datasetsQuery.isLoading)} />
        <KpiTile
          label="Materialization flows"
          value={countLabel(featureWorkflows.length, workflowsQuery.isLoading)}
        />
        <KpiTile
          label="Workflow outputs"
          value={countLabel(workflowDatasets.length, workflowDatasetsQuery.isLoading)}
        />
        <KpiTile label="Metadata-only slice" status="neutral" value="v1" />
      </KpiRow>

      <Frame
        crumbs={[workspace?.slug ?? "workspace", "ml", "candidate feature sets"]}
        right={<Meta parts={[`${candidates.length} ${candidates.length === 1 ? "candidate" : "candidates"}`]} />}
      >
        <p className="text-[13px] text-muted-foreground">
          Datasets with metrics can be promoted into reusable offline features once feature-set APIs land.
        </p>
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
              <Link href={`/datasets/${dataset.id}`} key={dataset.id} className="block h-full">
                <GlowCard className="h-full p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{dataset.label}</p>
                      <p className="mt-0.5 truncate text-[11px] text-fg-subtle">{datasetShape(dataset)}</p>
                    </div>
                    <Pill className="px-2 text-[11px]">offline</Pill>
                  </div>
                  <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                    <GitFork className="size-3.5 text-fg-subtle" />
                    Dataset version and lineage source
                    <ArrowRight className="ml-auto size-3.5 text-fg-subtle transition-transform duration-200 group-hover/glow:translate-x-0.5" />
                  </div>
                </GlowCard>
              </Link>
            ))}
          </div>
        </QueryState>
      </Frame>
    </div>
  );
}
