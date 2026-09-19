"use client";

// PLAN_12 D1 + D2 — the properties rail (§9, §11, §31).
//
// Edits the selected panel's document node and nothing else. What it shows is
// read from the registry's `capabilities`, not from a switch on the type: a form
// that consumes no dimension is not asked for an x axis, a form with no axes is
// not offered axis labels, and a form that reads no data is not offered a
// dataset. A new panel type appears here without this file changing.

import { Lock, LockOpen, MousePointerClick, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Pill } from "@/components/ops";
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

/** The rail's surface — a raised card like a Widget, sized to its content. */
const RAIL_CLS = "surface-highlight h-fit rounded-xl border border-border bg-card p-4 text-[13px]";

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
      <div className={RAIL_CLS}>
        <p className="text-xs font-medium text-foreground">Panel</p>
        <EmptyState
          className="px-3 py-8"
          icon={<MousePointerClick />}
          title="Nothing selected"
          description="Select a panel to edit its title, size and chart."
        />
      </div>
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
    <div className={RAIL_CLS}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-foreground">Panel</p>
        <Pill className="text-[11px]">
          {isInline ? def.label.toLowerCase() : "saved visualization"}
        </Pill>
      </div>
      <div className="mt-4 space-y-4">
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Title</Label>
          <Input
            value={panel.title ?? ""}
            onChange={(e) => onChange({ title: e.target.value })}
            placeholder={vizQuery.data?.name ?? "Untitled panel"}
            className="h-8 text-xs"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Width (of 12)</Label>
            <Input
              value={panel.layout.w}
              onChange={(e) => setSize("w", e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Height (rows)</Label>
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
              <Label className="text-[11px] font-normal text-fg-subtle">Panel type</Label>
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
              <p className="text-[11px] text-fg-subtle">{def.hint}</p>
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
                  <Label className="text-[11px] font-normal text-fg-subtle">X axis</Label>
                  <Select
                    value={inlineValue(panel, "xKey", "") || null}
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
                  <Label className="text-[11px] font-normal text-fg-subtle">Series</Label>
                  {metrics.length === 0 ? (
                    <p className="text-[11px] text-fg-subtle">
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
                            "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
                            seriesKeys.includes(field.key)
                              ? "border-border-strong bg-elev-3 text-foreground"
                              : "border-border text-fg-subtle hover:text-foreground",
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
                <Label className="text-[11px] font-normal text-fg-subtle">Multiple series</Label>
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
              <p className="text-xs font-medium text-foreground">Display</p>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-normal text-fg-subtle">Subtitle</Label>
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
                    <Label className="text-[11px] font-normal text-fg-subtle">X label</Label>
                    <Input
                      value={config.axis?.xLabel ?? ""}
                      onChange={(e) => setConfig({ axis: { ...config.axis, xLabel: e.target.value } })}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-normal text-fg-subtle">Y label</Label>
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
          <div className="rounded-lg border border-border bg-elev-2 p-3.5">
            <p className="text-xs font-medium text-foreground">{vizQuery.data?.name ?? "Saved visualization"}</p>
            <p className="mt-1 text-[11px] text-fg-subtle">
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
              <LockOpen className="mr-2 size-3.5" />
            ) : (
              <Lock className="mr-2 size-3.5" />
            )}
            {panel.locked ? "Unlock" : "Lock"}
          </Button>
          <Button variant="outline" size="sm" className="text-error" title="Remove panel" onClick={onRemove}>
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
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
        "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
        on ? "border-border-strong bg-elev-3 text-foreground" : "border-border text-fg-subtle hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}
