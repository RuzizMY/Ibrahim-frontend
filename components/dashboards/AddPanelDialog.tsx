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
import { Pill } from "@/components/ops";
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
import { Textarea } from "@/components/ui/textarea";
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
import {
  PLATFORM_PANEL_CATALOG,
  PLATFORM_PANEL_IDS,
  PLATFORM_SOURCES,
} from "@/components/viz/panels/platform/rollups";
import { PANEL_TEMPLATES, platformPanelDraft, templateDrafts } from "./panel-templates";
import { useDataSources } from "@/hooks/api/useDataSources";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useVisualizations } from "@/hooks/api";
import type { QueryMode } from "@/lib/api/endpoints/visualizations";
import type { ConnectorType } from "@/lib/api";
import { TABULAR_SOURCE_TYPES } from "@/lib/sql-introspect";
import { cn } from "@/lib/utils";
import type { PanelDraft } from "./useDashboardEditor";
import type { PlatformPanelId, VizType } from "@/lib/viz-types";

/** A KPI is a figure, a divider is a rule — neither wants a chart's footprint. */
export const LAYOUT_FOR: Partial<Record<VizType, { w: number; h: number }>> = {
  kpi: { w: 3, h: 5 },
  gauge: { w: 3, h: 7 },
  divider: { w: 12, h: 2 },
  text: { w: 4, h: 5 },
  table: { w: 8, h: 11 },
  pivot: { w: 8, h: 11 },
  leaderboard: { w: 4, h: 9 },
};

export const DEFAULT_LAYOUT = { w: 6, h: 9 };

const QUERY_TEMPLATE: Partial<Record<ConnectorType, string>> = {
  postgresql: `SELECT *
FROM public.orders
LIMIT 100;`,
  mysql: `SELECT *
FROM orders
LIMIT 100;`,
  elasticsearch: `GET logs-*/_search
{
  "size": 100,
  "query": { "match_all": {} }
}`,
};

export function AddPanelDialog({
  open,
  onOpenChange,
  onAdd,
  onAddMany,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (panel: PanelDraft) => void;
  /** a template is one edit, not one per panel — see `addPanels` */
  onAddMany: (panels: PanelDraft[]) => void;
}) {
  const vizQuery = useVisualizations();
  const datasetsQuery = useDatasets();
  const sourcesQuery = useDataSources();

  const [queryMode, setQueryMode] = useState<QueryMode>("dataset");
  const [datasetId, setDatasetId] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [customQuery, setCustomQuery] = useState("");
  const [vizType, setVizType] = useState<VizType>("bar");
  const [platformPanel, setPlatformPanel] = useState<PlatformPanelId>("service-health");
  const [title, setTitle] = useState("");

  const visualizations = vizQuery.data?.items ?? [];
  const datasets = useMemo(() => datasetsQuery.data?.items ?? [], [datasetsQuery.data]);
  const sources = useMemo(
    () => (sourcesQuery.data?.items ?? []).filter((source) => TABULAR_SOURCE_TYPES.includes(source.type)),
    [sourcesQuery.data],
  );
  const source = sources.find((s) => s.id === sourceId);
  const def = getVizType(vizType);
  const needsDataset = def.capabilities.data;
  const needsQuerySource = needsDataset && queryMode === "custom";
  const needsSavedDataset = needsDataset && queryMode === "dataset";

  const close = () => {
    onOpenChange(false);
    setTitle("");
    setDatasetId("");
    setSourceId("");
    setCustomQuery("");
    setQueryMode("dataset");
    setPlatformPanel("service-health");
  };

  const layoutFor = (type: VizType) => ({ x: 0, y: 0, ...(LAYOUT_FOR[type] ?? DEFAULT_LAYOUT) });

  const addSaved = (vizId: string, name: string) => {
    onAdd({ title: name, vizId, layout: { x: 0, y: 0, ...DEFAULT_LAYOUT } });
    close();
  };

  const addPlatform = () => {
    onAdd(platformPanelDraft(platformPanel, title));
    close();
  };

  const addInline = () => {
    if (needsSavedDataset && !datasetId) return;
    if (needsQuerySource && (!sourceId || customQuery.trim() === "")) return;
    const dataset = datasets.find((d) => d.id === datasetId);
    const name = title.trim() || (needsSavedDataset ? (dataset?.label ?? def.label) : def.label);
    onAdd({
      title: name,
      // matches the backend's createVizSchema — the panel carries a full viz config
      inline: {
        name,
        description: "",
        type: vizType,
        // A static form declares that it reads nothing; the server enforces the
        // same pairing, so a text panel can never be stored pointing at data.
        queryMode: needsDataset ? queryMode : "static",
        ...(needsSavedDataset ? { datasetId } : {}),
        ...(needsQuerySource ? { sourceId, customQuery: customQuery.trim() } : {}),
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
            Build a panel from a dataset, chart this platform&apos;s own services, apps, workflows and cases,
            start from a template, or place a visualization you already saved.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="chart" className="flex min-h-0 flex-1 flex-col gap-4">
          <TabsList className="shrink-0">
            <TabsTrigger value="chart">New panel</TabsTrigger>
            <TabsTrigger value="platform">Platform</TabsTrigger>
            <TabsTrigger value="templates">Templates</TabsTrigger>
            <TabsTrigger value="saved">Saved visualization</TabsTrigger>
          </TabsList>

          <TabsContent value="chart" className="flex min-h-0 flex-1 flex-col gap-4">
            <div className="grid shrink-0 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[11px] font-normal text-fg-subtle">Title</Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Revenue by branch"
                  className="h-9 text-sm"
                />
              </div>
              {needsDataset ? (
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-normal text-fg-subtle">Data</Label>
                  <Tabs
                    value={queryMode}
                    onValueChange={(v) => setQueryMode((v as QueryMode | null) ?? "dataset")}
                  >
                    <TabsList className="h-9 w-full">
                      <TabsTrigger value="dataset" className="flex-1 text-xs">
                        Saved dataset
                      </TabsTrigger>
                      <TabsTrigger value="custom" className="flex-1 text-xs">
                        Custom query
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-normal text-fg-subtle">Data</Label>
                  <div className="flex h-9 items-center rounded-md border border-border bg-elev-2 px-3 text-[13px] text-muted-foreground">
                    Not needed
                  </div>
                </div>
              )}
            </div>

            {needsSavedDataset ? (
              <div className="grid shrink-0 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-normal text-fg-subtle">Dataset</Label>
                  <Select value={datasetId || null} onValueChange={(v) => setDatasetId(v ?? "")}>
                    <SelectTrigger className="h-9 w-full text-sm">
                      <SelectValue placeholder="Pick a dataset" />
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
              </div>
            ) : needsQuerySource ? (
              <div className="grid shrink-0 gap-3 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-normal text-fg-subtle">Data source</Label>
                  <Select
                    value={sourceId || null}
                    onValueChange={(v) => {
                      const next = v ?? "";
                      setSourceId(next);
                      const picked = sources.find((s) => s.id === next);
                      if (picked && customQuery.trim() === "") {
                        setCustomQuery(QUERY_TEMPLATE[picked.type] ?? "");
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 w-full text-sm">
                      <SelectValue placeholder="Pick a source" />
                    </SelectTrigger>
                    <SelectContent>
                      {sources.map((source) => (
                        <SelectItem key={source.id} value={source.id}>
                          {source.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {source ? (
                    <p className="truncate text-[11px] text-fg-subtle">
                      {source.type} / {source.statusMessage ?? source.status}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5 lg:col-span-2">
                  <Label className="text-[11px] font-normal text-fg-subtle">Query</Label>
                  <Textarea
                    value={customQuery}
                    onChange={(e) => setCustomQuery(e.target.value)}
                    spellCheck={false}
                    placeholder={source ? QUERY_TEMPLATE[source.type] ?? "SELECT ..." : "Pick a source first"}
                    className="min-h-28 font-mono text-[11px] leading-relaxed"
                  />
                </div>
              </div>
            ) : null}

            <div className="-mr-1 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
              {/* `platform` has its own tab: it is picked by WHICH ROLLUP, not
                  by which shape, so listing it here would ask the reader to
                  choose a form and then choose again. */}
              {VIZ_GROUPS.filter((group) => group !== "platform").map((group) => (
                <div key={group} className="space-y-1.5">
                  <Label className="text-[11px] font-normal text-fg-subtle">{VIZ_GROUP_LABEL[group]}</Label>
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
                            "flex cursor-pointer flex-col items-center gap-2 rounded-lg border px-3 py-4 transition-colors duration-200",
                            vizType === entry.type
                              ? "border-border-strong bg-elev-3 text-foreground"
                              : "border-border text-fg-subtle hover:text-foreground",
                          )}
                        >
                          <Icon className="size-5" />
                          <span className="text-[11px] leading-tight">{entry.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <p className="shrink-0 text-[13px] text-muted-foreground">{def.hint}</p>

            {needsDataset && datasets.length === 0 && !datasetsQuery.isLoading && (
              <p className="shrink-0 text-[13px] text-muted-foreground">
                No datasets yet — create one under Build → Datasets, then chart it here.
              </p>
            )}

            {needsQuerySource && sources.length === 0 && !sourcesQuery.isLoading && (
              <p className="shrink-0 text-[13px] text-muted-foreground">
                No queryable data sources yet — connect PostgreSQL, MySQL or Elasticsearch first.
              </p>
            )}

            <DialogFooter className="shrink-0">
              <Button variant="outline" size="sm" onClick={close}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={(needsSavedDataset && !datasetId) || (needsQuerySource && (!sourceId || customQuery.trim() === ""))}
                onClick={addInline}
              >
                Add panel
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="platform" className="flex min-h-0 flex-1 flex-col gap-4">
            <p className="shrink-0 text-[13px] text-muted-foreground">
              These read this workspace directly — no dataset and no connection. Each one shows what the
              matching screen shows, with your own access, so a panel can never reveal more than you could
              already open. A rollup that reads one application, host or service picks a sensible subject
              on its own; pin it to a different one in the panel settings after it lands.
            </p>

            <div className="-mr-1 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
              {PLATFORM_SOURCES.map((sourceName) => {
                const ids = PLATFORM_PANEL_IDS.filter(
                  (id) => PLATFORM_PANEL_CATALOG[id].source === sourceName,
                );
                if (ids.length === 0) return null;
                return (
                  <div key={sourceName} className="space-y-1.5">
                    <Label className="text-[11px] font-normal text-fg-subtle">{sourceName}</Label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {ids.map((id) => {
                        const entry = PLATFORM_PANEL_CATALOG[id];
                        const Icon = entry.icon;
                        const active = platformPanel === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setPlatformPanel(id)}
                            className={cn(
                              "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-3 text-left transition-colors duration-200",
                              active
                                ? "border-border-strong bg-elev-3"
                                : "border-border hover:border-border-strong hover:bg-elev-2",
                            )}
                          >
                            <Icon
                              className={cn(
                                "mt-0.5 size-4 shrink-0",
                                active ? "text-foreground" : "text-fg-subtle",
                              )}
                            />
                            <div className="min-w-0">
                              <p
                                className={cn(
                                  "truncate text-[13px] font-medium",
                                  active ? "text-foreground" : "text-muted-foreground",
                                )}
                              >
                                {entry.label}
                              </p>
                              <p className="text-[11px] leading-snug text-fg-subtle">{entry.hint}</p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid shrink-0 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[11px] font-normal text-fg-subtle">Title</Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={PLATFORM_PANEL_CATALOG[platformPanel].label}
                  className="h-9 text-sm"
                />
              </div>
            </div>

            <DialogFooter className="shrink-0">
              <Button variant="outline" size="sm" onClick={close}>
                Cancel
              </Button>
              <Button size="sm" onClick={addPlatform}>
                Add panel
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="templates" className="flex min-h-0 flex-1 flex-col gap-4">
            <p className="shrink-0 text-[13px] text-muted-foreground">
              A set of platform panels, added to this page in one step. Everything stays editable
              afterwards — a template is a starting arrangement, not a linked object.
            </p>

            <div className="-mr-1 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
              {PANEL_TEMPLATES.map((template) => (
                <div
                  key={template.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-border bg-elev-2 p-3.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-foreground">{template.label}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-fg-subtle">{template.description}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {template.panels.map((id) => (
                        <Pill key={id} className="text-[11px]">
                          {PLATFORM_PANEL_CATALOG[id].label}
                        </Pill>
                      ))}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    onClick={() => {
                      onAddMany(templateDrafts(template));
                      close();
                    }}
                  >
                    Add {template.panels.length}
                  </Button>
                </div>
              ))}
            </div>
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
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-left transition-colors duration-200 hover:border-border-strong hover:bg-elev-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-foreground">{viz.name}</p>
                      {viz.description && (
                        <p className="truncate text-[11px] text-fg-subtle">{viz.description}</p>
                      )}
                    </div>
                    <Pill className="shrink-0 text-[11px]">{viz.type.replace("-", " ")}</Pill>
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
