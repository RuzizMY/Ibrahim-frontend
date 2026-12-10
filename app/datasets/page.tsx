"use client";

import Link from "next/link";
import { ArrowRight, Database, FileSearch, FlaskConical, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow, Frame, GlowCard, KpiRow, KpiTile, Meta, Pill } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { NewDatasetButton } from "@/components/datasets/DatasetEditorDialog";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useDataSources } from "@/hooks/api/useDataSources";
import { useAuthStore } from "@/lib/auth-store";
import type { Dataset } from "@/lib/api/endpoints/datasets";

function relTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "-";
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function sourceLabel(dataset: Dataset, connectionName?: string): string {
  if (connectionName) return connectionName;
  if (dataset.source?.kind === "file") return dataset.source.filename;
  if (dataset.source?.kind === "object_storage") return dataset.source.uri;
  if (dataset.source?.kind === "google_drive") return dataset.source.fileName;
  return dataset.sourceId ?? "source";
}

function DatasetCard({
  dataset,
  sourceName,
}: {
  dataset: Dataset;
  sourceName: string;
}) {
  return (
    <Link href={`/datasets/${dataset.id}`} className="block h-full">
      <GlowCard className="h-full p-4 hover:border-border-strong">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-elev-2">
              <Table2 className="size-4 text-fg-subtle transition-colors duration-300 group-hover/glow:text-primary" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{dataset.label}</p>
              <p className="truncate text-[11px] text-fg-subtle">{sourceName}</p>
            </div>
          </div>
          <ArrowRight className="size-4 shrink-0 text-fg-subtle transition-transform duration-200 group-hover/glow:translate-x-0.5" />
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          <Pill className="px-2 text-[11px] tabular-nums">{dataset.fields.length} fields</Pill>
          <Pill className="px-2 text-[11px] tabular-nums">
            {dataset.cache ? `${dataset.cache.ttlSeconds}s cache` : "live query"}
          </Pill>
          <Pill className="px-2 text-[11px]">v1 registry seed</Pill>
        </div>

        <div className="mt-3 rounded-md border border-border bg-elev-2 px-2.5 py-1.5">
          <p className="truncate font-mono text-xs text-muted-foreground">{dataset.query}</p>
        </div>

        <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
          {[
            ["Quality", "Pending"],
            ["Lineage", "Source"],
            ["Refreshed", relTime(dataset.refreshedAt)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-md border border-border bg-elev-2 px-2.5 py-2">
              <dt className="text-[11px] text-fg-subtle">{k}</dt>
              <dd className="mt-0.5 tabular-nums text-foreground">{v}</dd>
            </div>
          ))}
        </dl>
      </GlowCard>
    </Link>
  );
}

export default function DatasetsPage() {
  const datasetsQuery = useDatasets({ limit: 100 });
  const sourcesQuery = useDataSources({ limit: 100 });
  const datasets = datasetsQuery.data?.items ?? [];
  const sources = sourcesQuery.data?.items ?? [];
  const sourceName = new Map(sources.map((source) => [source.id, source.name]));
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>analytics · datasets</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Datasets</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Registry for data assets, source queries, immutable versions, quality and lineage.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/datasets/lab">
            <Button variant="outline" size="sm">
              <FlaskConical className="size-3.5" />
              Datasets Lab
            </Button>
          </Link>
          <Link href="/data-sources">
            <Button variant="outline" size="sm">
              <Database className="size-3.5" />
              Manage Connections
            </Button>
          </Link>
          {/* The one brand CTA on this screen. */}
          <NewDatasetButton className="cta" />
        </div>
      </div>

      <KpiRow>
        <KpiTile label="Data assets" value={datasetsQuery.isLoading ? "…" : datasets.length} />
        <KpiTile label="Seed versions" value={datasets.length} />
        <KpiTile label="Quality reports" status="neutral" value={0} />
        <KpiTile label="Source lineage links" value={datasets.length} />
      </KpiRow>

      <Frame
        crumbs={[workspace?.slug ?? "workspace", "analytics", "datasets"]}
        description="Data you can chart, with the source each one reads from."
        right={<Meta parts={[`${datasets.length} ${datasets.length === 1 ? "dataset" : "datasets"}`]} />}
      >
        <QueryState
          isLoading={datasetsQuery.isLoading}
          isError={datasetsQuery.isError}
          error={datasetsQuery.error}
          isEmpty={datasets.length === 0}
          emptyIcon={FileSearch}
          emptyTitle="No datasets registered"
          emptyText="Create a saved dataset from a data source query, then promote workflow outputs into immutable versions."
          emptyAction={<NewDatasetButton />}
          onRetry={() => datasetsQuery.refetch()}
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {datasets.map((dataset) => (
              <DatasetCard
                key={dataset.id}
                dataset={dataset}
                sourceName={sourceLabel(dataset, dataset.sourceId ? sourceName.get(dataset.sourceId) : undefined)}
              />
            ))}
          </div>
        </QueryState>
      </Frame>
    </div>
  );
}
