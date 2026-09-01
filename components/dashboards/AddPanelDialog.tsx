"use client";

// PLAN_12 D1 + D2 — adding a panel (§9).
//
// The shipped flow demanded a saved visualization before a dashboard could show
// anything, which is why an empty dashboard was a dead end. A chart can now be
// built here: pick a dataset, pick a shape, and the panel carries its own inline
// config. D2 makes the shape list the registry's, so a KPI, a table or a text
// note is added the same way — and a static form is not asked for a dataset it
// would never read.

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { QueryState } from "@/components/api/QueryState";
import { VIZ_GROUPS, VIZ_GROUP_LABEL, getVizType, vizTypesInGroup } from "@/components/viz/registry";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useVisualizations } from "@/hooks/api";
import { cn } from "@/lib/utils";
import type { PanelDraft } from "./useDashboardEditor";
import type { VizType } from "@/lib/viz-types";

/** A KPI is a figure, a divider is a rule — neither wants a chart's footprint. */
const LAYOUT_FOR: Partial<Record<VizType, { w: number; h: number }>> = {
  kpi: { w: 3, h: 5 },
  gauge: { w: 3, h: 7 },
  divider: { w: 12, h: 2 },
  text: { w: 4, h: 5 },
  table: { w: 8, h: 11 },
  pivot: { w: 8, h: 11 },
  leaderboard: { w: 4, h: 9 },
};

const DEFAULT_LAYOUT = { w: 6, h: 9 };

export function AddPanelDialog({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (panel: PanelDraft) => void;
}) {
  const vizQuery = useVisualizations();
  const datasetsQuery = useDatasets();

  const [datasetId, setDatasetId] = useState("");
  const [vizType, setVizType] = useState<VizType>("bar");
  const [title, setTitle] = useState("");

  const visualizations = vizQuery.data?.items ?? [];
  const datasets = useMemo(() => datasetsQuery.data?.items ?? [], [datasetsQuery.data]);
  const def = getVizType(vizType);
  const needsDataset = def.capabilities.data;

  const close = () => {
    onOpenChange(false);
    setTitle("");
    setDatasetId("");
  };

  const layoutFor = (type: VizType) => ({ x: 0, y: 0, ...(LAYOUT_FOR[type] ?? DEFAULT_LAYOUT) });

  const addSaved = (vizId: string, name: string) => {
    onAdd({ title: name, vizId, layout: { x: 0, y: 0, ...DEFAULT_LAYOUT } });
    close();
  };

  const addInline = () => {
    if (needsDataset && !datasetId) return;
    const dataset = datasets.find((d) => d.id === datasetId);
    const name = title.trim() || (needsDataset ? (dataset?.label ?? def.label) : def.label);
    onAdd({
      title: name,
      // matches the backend's createVizSchema — the panel carries a full viz config
      inline: {
        name,
        description: "",
        type: vizType,
        // A static form declares that it reads nothing; the server enforces the
        // same pairing, so a text panel can never be stored pointing at data.
        queryMode: needsDataset ? "dataset" : "static",
        ...(needsDataset ? { datasetId } : {}),
        xKey: "",
        seriesKeys: [],
        compare: "overlay",
        graph: null,
        config: def.defaults,
        query: null,
      },
      layout: layoutFor(vizType),
    });
    close();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="flex max-h-[88vh] w-full max-w-[calc(100%-2rem)] flex-col sm:max-w-5xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>Add a panel</DialogTitle>
          <DialogDescription>
            Build a chart from a dataset, or place a visualization you already saved.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="chart" className="flex min-h-0 flex-1 flex-col gap-4">
          <TabsList className="shrink-0">
            <TabsTrigger value="chart">New panel</TabsTrigger>
            <TabsTrigger value="saved">Saved visualization</TabsTrigger>
          </TabsList>

          <TabsContent value="chart" className="flex min-h-0 flex-1 flex-col gap-4">
            <div className="grid shrink-0 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Dataset</Label>
                <Select
                  value={datasetId || undefined}
                  onValueChange={(v) => setDatasetId(v ?? "")}
                  disabled={!needsDataset}
                >
                  <SelectTrigger className="h-9 w-full text-sm">
                    <SelectValue placeholder={needsDataset ? "Pick a dataset" : "Not needed"} />
                  </SelectTrigger>
                  <SelectContent>
                    {datasets.map((dataset) => (
                      <SelectItem key={dataset.id} value={dataset.id}>
                        {dataset.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Title</Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Revenue by branch"
                  className="h-9 text-sm"
                />
              </div>
            </div>

            <div className="-mr-1 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
              {VIZ_GROUPS.map((group) => (
                <div key={group} className="space-y-1.5">
                  <Label className="text-xs">{VIZ_GROUP_LABEL[group]}</Label>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
                    {vizTypesInGroup(group).map((entry) => {
                      const Icon = entry.icon;
                      return (
                        <button
                          key={entry.type}
                          type="button"
                          title={entry.hint}
                          onClick={() => setVizType(entry.type)}
                          className={cn(
                            "flex cursor-pointer flex-col items-center gap-2 rounded-lg border px-3 py-4 transition-colors",
                            vizType === entry.type
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border text-muted-foreground hover:bg-muted",
                          )}
                        >
                          <Icon className="h-5 w-5" />
                          <span className="text-[11px] leading-tight">{entry.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <p className="shrink-0 text-xs text-muted-foreground">{def.hint}</p>

            {needsDataset && datasets.length === 0 && !datasetsQuery.isLoading && (
              <p className="shrink-0 text-xs text-muted-foreground">
                No datasets yet — create one under Build → Datasets, then chart it here.
              </p>
            )}

            <DialogFooter className="shrink-0">
              <Button variant="outline" size="sm" onClick={close}>
                Cancel
              </Button>
              <Button size="sm" disabled={needsDataset && !datasetId} onClick={addInline}>
                Add panel
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="saved" className="flex min-h-0 flex-1 flex-col">
            <div className="-mr-1 min-h-0 flex-1 space-y-2 overflow-y-auto py-1 pr-1">
              <QueryState
                isLoading={vizQuery.isLoading}
                isError={vizQuery.isError}
                error={vizQuery.error}
                isEmpty={visualizations.length === 0}
                emptyTitle="No visualizations to add"
                emptyText="Build one under Visualization → Charts, or create a panel on the other tab."
              >
                {visualizations.map((viz) => (
                  <button
                    key={viz.id}
                    onClick={() => addSaved(viz.id, viz.name)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-left transition-colors hover:bg-muted"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{viz.name}</p>
                      {viz.description && (
                        <p className="truncate text-xs text-muted-foreground">{viz.description}</p>
                      )}
                    </div>
                    <Badge variant="outline" className="shrink-0 text-xs capitalize">
                      {viz.type.replace("-", " ")}
                    </Badge>
                  </button>
                ))}
              </QueryState>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
