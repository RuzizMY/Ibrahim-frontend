"use client";

// PLAN_12 D1 + D2 — the properties rail (§9, §11, §31).
//
// Edits the selected panel's document node and nothing else. What it shows is
// read from the registry's `capabilities`, not from a switch on the type: a form
// that consumes no dimension is not asked for an x axis, a form with no axes is
// not offered axis labels, and a form that reads no data is not offered a
// dataset. A new panel type appears here without this file changing.

import { Lock, LockOpen, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PanelInteractionOptions } from "./PanelInteractionOptions";
import { PanelQueryEditor } from "./PanelQueryEditor";
import { PanelTypeOptions } from "./PanelTypeOptions";
import { VIZ_GROUPS, VIZ_GROUP_LABEL, getVizType, vizTypesInGroup } from "@/components/viz/registry";
import { useSemanticFields } from "@/hooks/api/useAnalytics";
import { useVisualization } from "@/hooks/api";
import { cn } from "@/lib/utils";
import type { DashboardPage, Panel } from "@/lib/api/endpoints/dashboards";
import type { VizQueryModel } from "@/lib/api/endpoints/visualizations";
import type { CompareMode, VizPanelConfig, VizType } from "@/lib/viz-types";

const COMPARE_MODES: CompareMode[] = ["overlay", "side-by-side", "normalized"];

export interface PanelInspectorProps {
  panel: Panel | null;
  /** PLAN_12 D3 — cross-filter targets and "go to page" both name real panels */
  pages?: DashboardPage[];
  onChange: (patch: Partial<Panel>) => void;
  onRemove: () => void;
}

/** Inline panels carry a viz config object; typed access without casting at every use. */
function inlineValue<T>(panel: Panel, key: string, fallback: T): T {
  const value = panel.inline?.[key];
  return (value === undefined ? fallback : value) as T;
}

export function PanelInspector({ panel, pages = [], onChange, onRemove }: PanelInspectorProps) {
  const datasetId = panel ? inlineValue(panel, "datasetId", "") : "";
  const fieldsQuery = useSemanticFields(datasetId);
  const vizQuery = useVisualization(panel?.vizId ?? "");

  if (!panel) {
    return (
      <Card className="h-fit">
        <CardHeader>
          <CardTitle className="text-sm">Panel</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground">
            Select a panel to edit its title, size and chart.
          </p>
        </CardContent>
      </Card>
    );
  }

  const isInline = !!panel.inline;
  const type = inlineValue<VizType>(panel, "type", "bar");
  const def = getVizType(isInline ? type : vizQuery.data?.type);
  const caps = def.capabilities;

  const fields = (fieldsQuery.data?.items ?? []).filter((field) => !field.hidden);
  const dimensions = fields.filter((field) => field.kind === "dimension");
  const metrics = fields.filter((field) => field.kind === "metric");
  const seriesKeys = inlineValue<string[]>(panel, "seriesKeys", []);
  const config = inlineValue<VizPanelConfig>(panel, "config", {});
  const queryModel = inlineValue<VizQueryModel | null>(panel, "query", null);

  const setInline = (patch: Record<string, unknown>) =>
    onChange({ inline: { ...(panel.inline ?? {}), ...patch } });

  const setConfig = (patch: VizPanelConfig) => setInline({ config: { ...config, ...patch } });

  /**
   * Changing the type takes the new form's defaults but keeps what the panel
   * already said — a KPI that becomes a gauge keeps its metric.
   */
  const setType = (next: VizType) => {
    const nextDef = getVizType(next);
    setInline({
      type: next,
      config: { ...nextDef.defaults, ...config },
      // A static form reads nothing; the server refuses the mismatch anyway,
      // so the panel is switched over here rather than saved and rejected.
      queryMode: nextDef.capabilities.data ? "dataset" : "static",
      ...(nextDef.capabilities.data ? {} : { query: null }),
    });
  };

  const toggleSeries = (key: string) =>
    setInline({
      seriesKeys: seriesKeys.includes(key)
        ? seriesKeys.filter((k) => k !== key)
        : [...seriesKeys, key],
    });

  const setSize = (axis: "w" | "h", raw: string) => {
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 1) return;
    onChange({ layout: { ...panel.layout, [axis]: Math.min(value, axis === "w" ? 12 : 60) } });
  };

  const showAxesPickers = isInline && caps.data && def.group === "chart";
  const comparable = caps.axes && caps.metrics.max > 1;

  return (
    <Card className="h-fit">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm">Panel</CardTitle>
        <Badge variant="outline" className="text-[10px]">
          {isInline ? def.label.toLowerCase() : "saved visualization"}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label className="text-xs">Title</Label>
          <Input
            value={panel.title ?? ""}
            onChange={(e) => onChange({ title: e.target.value })}
            placeholder={vizQuery.data?.name ?? "Untitled panel"}
            className="h-8 text-xs"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Width (of 12)</Label>
            <Input
              value={panel.layout.w}
              onChange={(e) => setSize("w", e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Height (rows)</Label>
            <Input
              value={panel.layout.h}
              onChange={(e) => setSize("h", e.target.value)}
              className="h-8 text-xs"
            />
          </div>
        </div>

        {isInline ? (
          <>
            <div className="space-y-1.5">
              <Label className="text-xs">Panel type</Label>
              <Select value={type} onValueChange={(v) => setType((v as VizType) ?? "bar")}>
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VIZ_GROUPS.map((group) => (
                    <SelectGroup key={group}>
                      <SelectLabel>{VIZ_GROUP_LABEL[group]}</SelectLabel>
                      {vizTypesInGroup(group).map((entry) => (
                        <SelectItem key={entry.type} value={entry.type}>
                          {entry.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">{def.hint}</p>
            </div>

            {caps.data && datasetId && (
              <PanelQueryEditor
                datasetId={datasetId}
                value={queryModel}
                onChange={(next) => setInline({ query: next })}
              />
            )}

            {showAxesPickers && (
              <>
                <div className="space-y-1.5">
                  <Label className="text-xs">X axis</Label>
                  <Select
                    value={inlineValue(panel, "xKey", "") || undefined}
                    onValueChange={(v) => setInline({ xKey: v ?? "" })}
                  >
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue placeholder="From the result" />
                    </SelectTrigger>
                    <SelectContent>
                      {dimensions.map((field) => (
                        <SelectItem key={field.key} value={field.key}>
                          {field.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Series</Label>
                  {metrics.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      This dataset has no metrics defined yet — the chart uses every numeric column it
                      gets back.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {metrics.map((field) => (
                        <button
                          key={field.key}
                          type="button"
                          onClick={() => toggleSeries(field.key)}
                          className={cn(
                            "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors",
                            seriesKeys.includes(field.key)
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border text-muted-foreground hover:bg-muted",
                          )}
                        >
                          {field.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            <PanelTypeOptions type={type} config={config} fields={fields} onChange={setConfig} />

            {caps.data && (
              <PanelInteractionOptions
                config={config}
                fields={fields}
                pages={pages}
                panelId={panel.id}
                canDrill={caps.drill}
                hasQueryModel={!!queryModel}
                onChange={setConfig}
              />
            )}

            {comparable && (
              <div className="space-y-1.5">
                <Label className="text-xs">Multiple series</Label>
                <Select
                  value={inlineValue(panel, "compare", "overlay")}
                  onValueChange={(v) => setInline({ compare: (v as CompareMode) ?? "overlay" })}
                >
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COMPARE_MODES.map((mode) => (
                      <SelectItem key={mode} value={mode}>
                        {mode.replace("-", " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* §11 chrome — only what this form can actually show. */}
            <div className="space-y-3 border-t border-border pt-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Subtitle</Label>
                <Input
                  value={config.subtitle ?? ""}
                  onChange={(e) => setConfig({ subtitle: e.target.value })}
                  placeholder="optional"
                  className="h-8 text-xs"
                />
              </div>

              {caps.axes && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">X label</Label>
                    <Input
                      value={config.axis?.xLabel ?? ""}
                      onChange={(e) => setConfig({ axis: { ...config.axis, xLabel: e.target.value } })}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Y label</Label>
                    <Input
                      value={config.axis?.yLabel ?? ""}
                      onChange={(e) => setConfig({ axis: { ...config.axis, yLabel: e.target.value } })}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                <ChromeToggle
                  label="Title"
                  on={config.hideTitle !== true}
                  onToggle={(on) => setConfig({ hideTitle: !on })}
                />
                {caps.legend && (
                  <ChromeToggle
                    label="Legend"
                    on={config.legend?.show !== false}
                    onToggle={(on) => setConfig({ legend: { ...config.legend, show: on } })}
                  />
                )}
                {caps.axes && (
                  <>
                    <ChromeToggle
                      label="Gridlines"
                      on={config.grid?.show !== false}
                      onToggle={(on) => setConfig({ grid: { show: on } })}
                    />
                    <ChromeToggle
                      label="Value labels"
                      on={config.labels?.show === true}
                      onToggle={(on) => setConfig({ labels: { show: on } })}
                    />
                  </>
                )}
                {caps.data && (
                  <ChromeToggle
                    label="Tooltip"
                    on={config.tooltip?.show !== false}
                    onToggle={(on) => setConfig({ tooltip: { show: on } })}
                  />
                )}
                {caps.data && (
                  <ChromeToggle
                    label="Compact numbers"
                    on={config.format?.compact === true}
                    onToggle={(on) => setConfig({ format: { ...config.format, compact: on } })}
                  />
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="rounded-md border border-border p-3">
            <p className="text-xs font-medium">{vizQuery.data?.name ?? "Saved visualization"}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Its chart type and axes are edited where it is defined, so every dashboard using it
              stays in step.
            </p>
          </div>
        )}

        <div className="flex gap-2 border-t border-border pt-3">
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => onChange({ locked: !panel.locked })}
          >
            {panel.locked ? (
              <LockOpen className="mr-2 h-3.5 w-3.5" />
            ) : (
              <Lock className="mr-2 h-3.5 w-3.5" />
            )}
            {panel.locked ? "Unlock" : "Lock"}
          </Button>
          <Button variant="outline" size="sm" className="text-destructive" onClick={onRemove}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ChromeToggle({
  label,
  on,
  onToggle,
}: {
  label: string;
  on: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onToggle(!on)}
      className={cn(
        "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors",
        on ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted",
      )}
    >
      {label}
    </button>
  );
}
