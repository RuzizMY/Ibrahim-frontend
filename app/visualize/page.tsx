"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PanelRenderer } from "@/components/viz/PanelRenderer";
import { getVizType } from "@/components/viz/registry";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { api, isApiError } from "@/lib/api";
import { useVisualizations, useDeleteVisualization } from "@/hooks/api";
import { toVizDataset } from "@/lib/viz-adapt";
import { seedVisualizations, getDataset } from "@/lib/mock-viz";
import type { VizConfig } from "@/lib/viz-types";
import type { Visualization } from "@/lib/api/endpoints/visualizations";
import { GitFork, Loader2, Maximize2, MoreVertical, Pencil, Plus, Trash2 } from "lucide-react";

function VizCard({ viz, onDelete }: { viz: Visualization; onDelete: (viz: Visualization) => void }) {
  const router = useRouter();
  // A platform rollup draws itself from this workspace's own APIs; the data
  // route refuses it outright, so the card never asks and renders the panel
  // live instead of a preview of something that does not exist.
  const readsData = getVizType(viz.type).capabilities.data;
  const dataQuery = useQuery({
    queryKey: ["viz-data", viz.id],
    queryFn: () => api.visualizations.data(viz.id),
    enabled: readsData,
  });

  const vizDataset = dataQuery.data
    ? toVizDataset(
        {
          id: viz.id,
          label: viz.name,
          sourceId: viz.sourceId ?? "",
          query: viz.customQuery ?? "",
        },
        dataQuery.data,
      )
    : undefined;

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
        <div className="space-y-1 min-w-0">
          <CardTitle className="text-sm font-medium truncate">{viz.name}</CardTitle>
          <CardDescription className="text-xs truncate">
            {viz.description || viz.sourceId || undefined}
          </CardDescription>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring">
            <MoreVertical className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => router.push(`/visualize/view?id=${viz.id}`)}>
              <Maximize2 className="mr-2 h-4 w-4" />
              Open full view
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push(`/visualize/builder?id=${viz.id}`)}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => onDelete(viz)}>
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </CardHeader>
      <CardContent className="flex-1">
        <Link href={`/visualize/builder?id=${viz.id}`} className="block">
          {!readsData ? (
            <PanelRenderer
              type={viz.type}
              dataset={null}
              config={viz.config ?? {}}
              xKey=""
              seriesKeys={[]}
              compare="overlay"
              height={200}
              compact
            />
          ) : dataQuery.isLoading ? (
            <div className="flex h-[200px] items-center justify-center rounded-md bg-muted/50">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : dataQuery.isError || !vizDataset ? (
            <div className="flex h-[200px] items-center justify-center rounded-md bg-muted/50">
              <span className="text-xs text-muted-foreground">preview unavailable</span>
            </div>
          ) : (
            <PanelRenderer
              type={viz.type}
              dataset={vizDataset}
              config={viz.config ?? {}}
              xKey={viz.xKey}
              seriesKeys={viz.seriesKeys}
              compare={viz.compare}
              graph={viz.graph ?? undefined}
              height={200}
              compact
            />
          )}
        </Link>
        <div className="mt-3 flex items-center gap-2">
          <Badge variant="outline" className="text-xs capitalize">
            {viz.type.replace("-", " ")}
          </Badge>
          {viz.compare !== "overlay" && (
            <Badge variant="outline" className="border-primary/40 text-primary text-xs capitalize">
              {viz.compare.replace("-", " ")}
            </Badge>
          )}
          {viz.sourceId && (
            <span className="ml-auto truncate text-xs text-muted-foreground">{viz.sourceId}</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Mock data gallery ───────────────────────────────────────────────────────
// Static seed configs (all chart types + relationship graphs) drawn from
// lib/mock-viz. No backend — showcases every visualization Ibrahim can render.

function MockTemplateDetail({ viz }: { viz: VizConfig }) {
  const dataset = getDataset(viz.datasetId);
  const source = dataset?.sourceId;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="text-xs capitalize">
          {viz.type.replace("-", " ")}
        </Badge>
        {viz.compare !== "overlay" && (
          <Badge variant="outline" className="border-primary/40 text-primary text-xs capitalize">
            {viz.compare.replace("-", " ")}
          </Badge>
        )}
        {source && <span className="text-xs text-muted-foreground">{source}</span>}
      </div>

      {dataset ? (
        <div className="rounded-md border border-border/60 bg-card p-3">
          <PanelRenderer
            type={viz.type}
            dataset={dataset}
            config={{}}
            xKey={viz.xKey}
            seriesKeys={viz.seriesKeys}
            compare={viz.compare}
            graph={viz.graph}
            height={360}
          />
        </div>
      ) : (
        <div className="flex h-[360px] items-center justify-center rounded-md bg-muted/50">
          <span className="text-xs text-muted-foreground">dataset missing</span>
        </div>
      )}

      {dataset && (
        <div className="space-y-3">
          <div>
            <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">Dataset</h4>
            <p className="text-sm">{dataset.label}</p>
          </div>
          <div>
            <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">Fields</h4>
            <div className="flex flex-wrap gap-1.5">
              {dataset.fields.map((f) => (
                <Badge
                  key={f.key}
                  variant="outline"
                  className={
                    f.kind === "metric"
                      ? "border-primary/40 text-primary text-xs"
                      : "text-xs"
                  }
                >
                  {f.label}
                </Badge>
              ))}
            </div>
          </div>
          <div>
            <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">Query</h4>
            <pre className="overflow-x-auto rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
              {dataset.query}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

function MockTemplateCard({ viz }: { viz: VizConfig }) {
  const [open, setOpen] = useState(false);
  const dataset = getDataset(viz.datasetId);
  const source = dataset?.sourceId;

  return (
    <>
      <Card className="flex flex-col">
        <CardHeader className="space-y-1 pb-2">
          <CardTitle className="text-sm font-medium truncate">{viz.name}</CardTitle>
          <CardDescription className="text-xs truncate">{viz.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex-1">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="group relative block w-full text-left outline-none"
            aria-label={`Open ${viz.name} details`}
          >
            {dataset ? (
              <PanelRenderer
                type={viz.type}
                dataset={dataset}
                config={{}}
                xKey={viz.xKey}
                seriesKeys={viz.seriesKeys}
                compare={viz.compare}
                graph={viz.graph}
                height={200}
                compact
              />
            ) : (
              <div className="flex h-[200px] items-center justify-center rounded-md bg-muted/50">
                <span className="text-xs text-muted-foreground">dataset missing</span>
              </div>
            )}
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md bg-background/60 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium">
                <Maximize2 className="h-3.5 w-3.5" />
                View details
              </span>
            </span>
          </button>
          <div className="mt-3 flex items-center gap-2">
            <Badge variant="outline" className="text-xs capitalize">
              {viz.type.replace("-", " ")}
            </Badge>
            {viz.compare !== "overlay" && (
              <Badge variant="outline" className="border-primary/40 text-primary text-xs capitalize">
                {viz.compare.replace("-", " ")}
              </Badge>
            )}
            {source && (
              <span className="ml-auto truncate text-xs text-muted-foreground">{source}</span>
            )}
          </div>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] w-[95vw] max-w-5xl overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>{viz.name}</DialogTitle>
            <DialogDescription>{viz.description}</DialogDescription>
          </DialogHeader>
          <MockTemplateDetail viz={viz} />
        </DialogContent>
      </Dialog>
    </>
  );
}

// Fill chart types the seed list doesn't already cover (pie, stacked-bar,
// scatter, radial, funnel) so the gallery shows every renderable type.
const extraTemplates: VizConfig[] = [
  {
    id: "mock-pie-levels",
    name: "Log levels",
    description: "Staging log level split — pie",
    type: "pie",
    datasetId: "staging-log-levels",
    xKey: "level",
    seriesKeys: ["count"],
    compare: "overlay",
    createdAt: "2026-07-04",
  },
  {
    id: "mock-stacked-heat",
    name: "Errors by hour (stacked)",
    description: "Error counts stacked per hour bucket",
    type: "stacked-bar",
    datasetId: "error-heat",
    xKey: "service",
    seriesKeys: ["h08", "h12", "h16", "h20"],
    compare: "overlay",
    createdAt: "2026-07-04",
  },
  {
    id: "mock-scatter-latency",
    name: "p50 vs p95 latency",
    description: "Endpoint latency correlation — scatter",
    type: "scatter",
    datasetId: "api-endpoint-latency",
    xKey: "endpoint",
    seriesKeys: ["p50", "p95", "p99"],
    compare: "overlay",
    createdAt: "2026-07-04",
  },
  {
    id: "mock-radial-orders",
    name: "Orders by status",
    description: "ERP order volume — radial bars",
    type: "radial",
    datasetId: "mysql-orders",
    xKey: "status",
    seriesKeys: ["orders"],
    compare: "overlay",
    createdAt: "2026-07-04",
  },
  {
    id: "mock-funnel-deploy",
    name: "Deploy pipeline funnel",
    description: "Runs surviving each pipeline stage",
    type: "funnel",
    datasetId: "deploy-funnel",
    xKey: "stage",
    seriesKeys: ["runs"],
    compare: "overlay",
    createdAt: "2026-07-04",
  },
];

const mockTemplates: VizConfig[] = [...seedVisualizations, ...extraTemplates];

function MockGallery() {
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h2 className="text-xl font-semibold tracking-tight">Mock data</h2>
          <Badge variant="outline" className="border-amber-500 text-amber-500 text-xs">
            sample
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Every chart type Ibrahim can render — line, area, bar, pie/donut, treemap, radar, funnel,
          heatmap, and relationship graphs — drawn from static seed data.
        </p>
      </div>
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {mockTemplates.map((viz) => (
          <MockTemplateCard key={viz.id} viz={viz} />
        ))}
      </div>
    </div>
  );
}

export default function VisualizePage() {
  const router = useRouter();
  const query = useVisualizations();
  const deleteViz = useDeleteVisualization();

  const items = query.data?.items ?? [];

  const handleDelete = async (viz: Visualization) => {
    if (!window.confirm(`Delete visualization "${viz.name}"?`)) return;
    try {
      await deleteViz.mutateAsync(viz.id);
      toast.success("Visualization deleted");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete visualization");
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight">Visualize</h1>
          <p className="text-muted-foreground">
            Build charts from any connected source, compare metrics, and map relationships.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => router.push("/visualize/graph")}>
            <GitFork className="mr-2 h-4 w-4" />
            Relationship Graph
          </Button>
          <Button onClick={() => router.push("/visualize/builder")}>
            <Plus className="mr-2 h-4 w-4" />
            New Visualization
          </Button>
        </div>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={items.length === 0}
        emptyTitle="No visualizations yet"
        onRetry={() => query.refetch()}
      >
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {items.map((viz) => (
            <VizCard key={viz.id} viz={viz} onDelete={handleDelete} />
          ))}

          <button
            onClick={() => router.push("/visualize/builder")}
            className="flex h-full min-h-64 flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-transparent text-muted-foreground transition-colors hover:bg-muted/50 cursor-pointer"
          >
            <Plus className="mb-2 h-8 w-8" />
            <p className="text-sm font-medium">New visualization</p>
          </button>
        </div>
      </QueryState>

      <MockGallery />
    </div>
  );
}
