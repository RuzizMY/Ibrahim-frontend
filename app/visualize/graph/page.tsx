"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { GitFork, Pencil } from "lucide-react";
import { api } from "@/lib/api";
import { useVisualizations } from "@/hooks/api";
import { toVizDataset } from "@/lib/viz-adapt";
import { ChartRenderer } from "@/components/viz/ChartRenderer";
import { QueryState } from "@/components/api/QueryState";
import { Eyebrow, Frame } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const GRAPH_HEIGHT = 560;

export default function VizGraphPage() {
  return (
    <Suspense>
      <VizGraphView />
    </Suspense>
  );
}

function VizGraphView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlId = searchParams.get("id");

  const list = useVisualizations({ limit: 100 });
  const graphVizs = (list.data?.items ?? []).filter((v) => v.type === "graph");

  // Local override wins; otherwise honor ?id=, else fall back to the first graph.
  const [picked, setPicked] = useState<string | null>(null);
  const activeId = picked ?? urlId ?? graphVizs[0]?.id ?? null;
  const viz = graphVizs.find((v) => v.id === activeId) ?? graphVizs[0];

  const dataQuery = useQuery({
    queryKey: ["viz-data", viz?.id],
    queryFn: () => api.visualizations.data(viz!.id),
    enabled: !!viz,
  });

  const vizDataset =
    viz && dataQuery.data ? toVizDataset(
      {
        id: viz.id,
        label: viz.name,
        sourceId: viz.sourceId ?? "",
        query: viz.customQuery ?? "",
      },
      dataQuery.data,
    ) : undefined;

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>analytics · visualize</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Relationship graph</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Map how sources, indices, tables, services, and alerts connect — each dataset
            row becomes an edge.
          </p>
        </div>
        {graphVizs.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Select value={viz?.id ?? ""} onValueChange={(v) => setPicked(v ?? null)}>
              <SelectTrigger size="sm" className="w-full text-xs sm:w-56">
                <SelectValue placeholder="Select a graph" />
              </SelectTrigger>
              <SelectContent>
                {graphVizs.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    {g.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {viz && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => router.push(`/visualize/builder?id=${viz.id}`)}
              >
                <Pencil className="size-3.5" />
                Edit in builder
              </Button>
            )}
          </div>
        )}
      </div>

      <QueryState
        isLoading={list.isLoading}
        isError={list.isError}
        error={list.error}
        isEmpty={graphVizs.length === 0}
        emptyIcon={GitFork}
        emptyTitle="No relationship graphs yet"
        emptyText="Create a graph-type visualization in the builder to see it here."
        onRetry={() => list.refetch()}
      >
        {viz && (
          <Frame
            crumbs={["visualize", "graphs", viz.name]}
            right={
              viz.description ? (
                <span className="hidden max-w-[40ch] truncate text-[11px] text-fg-subtle md:inline">{viz.description}</span>
              ) : undefined
            }
          >
              <QueryState
                isLoading={dataQuery.isLoading || !vizDataset}
                isError={dataQuery.isError}
                error={dataQuery.error}
                onRetry={() => dataQuery.refetch()}
              >
                {vizDataset && (
                  <ChartRenderer
                    type="graph"
                    datasetId={viz.datasetId ?? ""}
                    dataset={vizDataset}
                    xKey={viz.xKey}
                    seriesKeys={viz.seriesKeys}
                    compare={viz.compare}
                    graph={viz.graph ?? undefined}
                    height={GRAPH_HEIGHT}
                  />
                )}
              </QueryState>
          </Frame>
        )}
      </QueryState>
    </div>
  );
}
