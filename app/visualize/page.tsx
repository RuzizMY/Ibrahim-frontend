"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { GlowCard, Pill, StatusPill, confirmAction } from "@/components/ops";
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
    <GlowCard className="flex h-full flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="truncate text-[13px] font-medium text-foreground">{viz.name}</p>
          <p className="truncate text-[11px] text-fg-subtle">
            {viz.description || viz.sourceId || undefined}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger className="-mr-1.5 -mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-fg-subtle outline-none transition-colors duration-200 hover:bg-elev-3 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring">
            <MoreVertical className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => router.push(`/visualize/view?id=${viz.id}`)}>
              <Maximize2 className="mr-2 size-4" />
              Open full view
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push(`/visualize/builder?id=${viz.id}`)}>
              <Pencil className="mr-2 size-4" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => onDelete(viz)}>
              <Trash2 className="mr-2 size-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="mt-3 flex-1">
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
            <div className="flex h-[200px] items-center justify-center rounded-md bg-elev-2">
              <Loader2 className="size-4 animate-spin text-fg-subtle" />
            </div>
          ) : dataQuery.isError || !vizDataset ? (
            <div className="flex h-[200px] items-center justify-center rounded-md bg-elev-2">
              <span className="text-xs text-fg-subtle">preview unavailable</span>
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
          <Pill className="text-[11px]">{viz.type.replace("-", " ")}</Pill>
          {viz.compare !== "overlay" && <Pill className="text-[11px]">{viz.compare.replace("-", " ")}</Pill>}
          {viz.sourceId && (
            <span className="ml-auto truncate tabular-nums text-[11px] text-fg-subtle">{viz.sourceId}</span>
          )}
        </div>
      </div>
    </GlowCard>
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
        <Pill className="text-[11px]">{viz.type.replace("-", " ")}</Pill>
        {viz.compare !== "overlay" && <Pill className="text-[11px]">{viz.compare.replace("-", " ")}</Pill>}
        {source && <span className="text-[11px] text-fg-subtle">{source}</span>}
      </div>

      {dataset ? (
        <div className="rounded-lg border border-border bg-elev-2 p-3.5">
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
        <div className="flex h-[360px] items-center justify-center rounded-md bg-elev-2">
          <span className="text-xs text-fg-subtle">dataset missing</span>
        </div>
      )}

      {dataset && (
        <div className="space-y-3">
          <div>
            <h4 className="mb-1.5 text-xs font-medium text-foreground">Dataset</h4>
            <p className="text-[13px] text-muted-foreground">{dataset.label}</p>
          </div>
          <div>
            <h4 className="mb-1.5 text-xs font-medium text-foreground">Fields</h4>
            <div className="flex flex-wrap gap-1.5">
              {dataset.fields.map((f) => (
                <Pill
                  key={f.key}
                  className={f.kind === "metric" ? "border-border-strong text-[11px] text-foreground" : "text-[11px]"}
                  title={f.kind}
                >
                  {f.label}
                </Pill>
              ))}
            </div>
          </div>
          <div>
            <h4 className="mb-1.5 text-xs font-medium text-foreground">Query</h4>
            <pre className="overflow-x-auto rounded-md border border-border bg-elev-2 p-3 font-mono text-xs leading-5 text-muted-foreground">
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
      <GlowCard className="flex h-full flex-col p-4">
        <div className="min-w-0 space-y-0.5">
          <p className="truncate text-[13px] font-medium text-foreground">{viz.name}</p>
          <p className="truncate text-[11px] text-fg-subtle">{viz.description}</p>
        </div>
        <div className="mt-3 flex-1">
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
              <div className="flex h-[200px] items-center justify-center rounded-md bg-elev-2">
                <span className="text-xs text-fg-subtle">dataset missing</span>
              </div>
            )}
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md bg-background/60 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-card px-2.5 py-1 text-xs font-medium text-foreground">
                <Maximize2 className="size-3.5" />
                View details
              </span>
            </span>
          </button>
          <div className="mt-3 flex items-center gap-2">
            <Pill className="text-[11px]">{viz.type.replace("-", " ")}</Pill>
            {viz.compare !== "overlay" && <Pill className="text-[11px]">{viz.compare.replace("-", " ")}</Pill>}
            {source && <span className="ml-auto truncate text-[11px] text-fg-subtle">{source}</span>}
          </div>
        </div>
      </GlowCard>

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
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">Mock data</h2>
          <StatusPill status="warn">sample</StatusPill>
        </div>
        <p className="text-[13px] text-muted-foreground">
          Every chart type Ibrahim can render — line, area, bar, pie/donut, treemap, radar, funnel,
          heatmap, and relationship graphs — drawn from static seed data.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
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
    if (
      !(await confirmAction({
        title: `Delete visualization "${viz.name}"?`,
        description: "The saved visualization is removed.",
        confirmLabel: "Delete visualization",
        tone: "danger",
      }))
    )
      return;
    try {
      await deleteViz.mutateAsync(viz.id);
      toast.success("Visualization deleted");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete visualization");
    }
  };

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Visualize</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Build charts from any connected source, compare metrics, and map relationships.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => router.push("/visualize/graph")}>
            <GitFork className="size-3.5" />
            Relationship graph
          </Button>
          {/* The one brand CTA on this screen — teal via `cta`. */}
          <Button size="sm" className="cta" onClick={() => router.push("/visualize/builder")}>
            <Plus className="size-3.5" />
            New visualization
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
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((viz) => (
            <VizCard key={viz.id} viz={viz} onDelete={handleDelete} />
          ))}

          <button
            onClick={() => router.push("/visualize/builder")}
            className="flex h-full min-h-64 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-border-strong bg-transparent text-fg-subtle transition-colors duration-200 hover:bg-elev-2 hover:text-foreground"
          >
            <Plus className="mb-2 size-6" />
            <p className="text-[13px] font-medium">New visualization</p>
          </button>
        </div>
      </QueryState>

      <MockGallery />
    </div>
  );
}
