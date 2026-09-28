"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { EmptyState, Eyebrow, Pill } from "@/components/ops";
import { fieldLabel } from "@/components/viz/ChartRenderer";
import { PanelRenderer } from "@/components/viz/PanelRenderer";
import { getVizType } from "@/components/viz/registry";
import { useVisualization } from "@/hooks/api";
import { api } from "@/lib/api";
import { toVizDataset } from "@/lib/viz-adapt";
import { cn } from "@/lib/utils";
import { AlertCircle, ArrowLeft, Loader2, Maximize2, Minimize2, Pencil } from "lucide-react";

function ViewContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = searchParams.get("id");

  const { data: viz, isLoading: metaLoading, isError: metaError } = useVisualization(id ?? "");

  // A platform rollup fetches its own data and the data route refuses it
  // outright ("this panel renders no data"), so it is never asked. `undefined`
  // while the viz is still loading keeps the hook unconditional.
  const readsData = viz ? getVizType(viz.type).capabilities.data : false;

  const { data, isLoading: dataLoading } = useQuery({
    queryKey: ["viz-data", id],
    queryFn: () => api.visualizations.data(id!),
    enabled: !!id && readsData,
  });

  const vizDataset = viz && readsData
    ? toVizDataset(
        {
          id: viz.id,
          label: viz.name,
          sourceId: viz.sourceId ?? "",
          query: viz.customQuery ?? "",
        },
        data ?? { fields: [], rows: [] },
      )
    : undefined;

  // Browser-native fullscreen on the whole view (header included).
  const pageRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      pageRef.current?.requestFullscreen();
    }
  }, []);

  // Renderers need a pixel height — track the body area.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [bodyHeight, setBodyHeight] = useState(0);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      setBodyHeight(Math.floor(entries[0].contentRect.height));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [viz?.id]);

  if (metaLoading) {
    return (
      <div className="flex h-full items-center justify-center text-fg-subtle">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  if (metaError || !viz) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <EmptyState
          icon={<AlertCircle />}
          title="Visualization not found"
          description="It may have been deleted, or the link points at another workspace."
          action={
            <Button variant="outline" size="sm" onClick={() => router.push("/visualize")}>
              Back to gallery
            </Button>
          }
        />
      </div>
    );
  }

  const isGraph = viz.type === "graph";
  // Graph draws inside its own bordered box; charts get breathing room.
  const chartHeight = Math.max(bodyHeight - (isGraph ? 0 : 48), 240);

  return (
    <div ref={pageRef} className="flex h-full flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 sm:gap-4 border-b border-border bg-card px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => router.push("/visualize")}>
            <ArrowLeft className="size-4" />
          </Button>
          <div className="min-w-0">
            <Eyebrow>visualize · view</Eyebrow>
            <h1 className="truncate text-lg font-semibold tracking-tight">{viz.name}</h1>
            <p className="truncate text-[13px] text-muted-foreground">
              {viz.description || viz.name}
              {isGraph && vizDataset && viz.graph && (
                <> · {fieldLabel(vizDataset, viz.graph.sourceKey)} → {fieldLabel(vizDataset, viz.graph.targetKey)}</>
              )}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Pill className="text-[11px]">{viz.type.replace("-", " ")}</Pill>
          {viz.sourceId && (
            <span className="hidden tabular-nums text-[11px] text-fg-subtle sm:inline">{viz.sourceId}</span>
          )}
          <Button variant="outline" size="sm" onClick={() => router.push(`/visualize/builder?id=${viz.id}`)}>
            <Pencil className="size-3.5" />
            Edit
          </Button>
          <Button variant="outline" size="icon" onClick={toggleFullscreen} title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}>
            {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </Button>
        </div>
      </div>

      <div ref={bodyRef} className={cn("min-h-0 flex-1 bg-background", isGraph ? "p-3" : "p-4 sm:p-6")}>
        {readsData && dataLoading ? (
          <div className="flex h-full items-center justify-center text-fg-subtle">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : (
          bodyHeight > 0 &&
          (vizDataset || !readsData) && (
            <PanelRenderer
              type={viz.type}
              dataset={vizDataset ?? null}
              config={viz.config ?? {}}
              xKey={viz.xKey}
              seriesKeys={viz.seriesKeys}
              compare={viz.compare}
              graph={viz.graph ?? undefined}
              height={chartHeight}
            />
          )
        )}
      </div>
    </div>
  );
}

export default function VisualizationViewPage() {
  return (
    <Suspense>
      <ViewContent />
    </Suspense>
  );
}
