"use client";

import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Database,
  FileSearch,
  GitFork,
  Layers,
  Table2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { NewDatasetButton } from "@/components/datasets/DatasetEditorDialog";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useDataSources } from "@/hooks/api/useDataSources";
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
    <Link href={`/datasets/${dataset.id}`} className="block">
      <Card className="h-full transition-colors hover:border-primary/50 hover:bg-muted/40">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="rounded-md bg-primary/10 p-2 text-primary">
                <Table2 className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <CardTitle className="truncate text-base">{dataset.label}</CardTitle>
                <p className="mt-1 truncate text-xs text-muted-foreground">{sourceName}</p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="outline" className="text-[10px]">
              {dataset.fields.length} fields
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              {dataset.cache ? `${dataset.cache.ttlSeconds}s cache` : "live query"}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              v1 registry seed
            </Badge>
          </div>

          <div className="rounded-md border border-border bg-muted/30 p-2">
            <p className="truncate font-mono text-xs text-muted-foreground">{dataset.query}</p>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-md border border-border bg-muted/20 p-2">
              <p className="text-muted-foreground">Quality</p>
              <p className="mt-1 font-medium">Pending</p>
            </div>
            <div className="rounded-md border border-border bg-muted/20 p-2">
              <p className="text-muted-foreground">Lineage</p>
              <p className="mt-1 font-medium">Source</p>
            </div>
            <div className="rounded-md border border-border bg-muted/20 p-2">
              <p className="text-muted-foreground">Refreshed</p>
              <p className="mt-1 font-medium">{relTime(dataset.refreshedAt)}</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

export default function DatasetsPage() {
  const datasetsQuery = useDatasets({ limit: 100 });
  const sourcesQuery = useDataSources({ limit: 100 });
  const datasets = datasetsQuery.data?.items ?? [];
  const sources = sourcesQuery.data?.items ?? [];
  const sourceName = new Map(sources.map((source) => [source.id, source.name]));

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Datasets</h1>
          <p className="mt-2 text-muted-foreground">
            Registry for data assets, source queries, immutable versions, quality and lineage.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/data-sources">
            <Button variant="outline">
              <Database className="mr-2 h-4 w-4" />
              Manage Connections
            </Button>
          </Link>
          <NewDatasetButton />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Table2 className="h-5 w-5 text-primary" />
            <div>
              <p className="text-2xl font-bold">{datasetsQuery.isLoading ? "..." : datasets.length}</p>
              <p className="text-xs text-muted-foreground">Data assets</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Layers className="h-5 w-5 text-sky-500" />
            <div>
              <p className="text-2xl font-bold">{datasets.length}</p>
              <p className="text-xs text-muted-foreground">Seed versions</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
            <div>
              <p className="text-2xl font-bold">0</p>
              <p className="text-xs text-muted-foreground">Quality reports</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <GitFork className="h-5 w-5 text-amber-500" />
            <div>
              <p className="text-2xl font-bold">{datasets.length}</p>
              <p className="text-xs text-muted-foreground">Source lineage links</p>
            </div>
          </CardContent>
        </Card>
      </div>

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
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {datasets.map((dataset) => (
            <DatasetCard
              key={dataset.id}
              dataset={dataset}
              sourceName={sourceLabel(dataset, dataset.sourceId ? sourceName.get(dataset.sourceId) : undefined)}
            />
          ))}
        </div>
      </QueryState>
    </div>
  );
}
