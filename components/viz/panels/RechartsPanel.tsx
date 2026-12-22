"use client";

// PLAN_12 D2 — the registry's recharts entry.
//
// Fourteen chart forms, one adapter. `ChartRenderer` keeps its own signature
// (it is used directly by the gallery and the chart builder); this is the thin
// piece that lets a chart sit in the registry beside a KPI or a table without
// either of them knowing about the other.

import { ChartRenderer } from "@/components/viz/ChartRenderer";
import type { PanelRenderProps } from "@/components/viz/panel-types";
import type { ChartType } from "@/lib/viz-types";
import { PanelMessage } from "./shared";

export function RechartsPanel({
  type,
  dataset,
  config,
  xKey,
  seriesKeys,
  compare,
  graph,
  height,
  compact,
  onMarkClick,
}: PanelRenderProps) {
  if (!dataset) return <PanelMessage text="No data yet." height={height} />;
  return (
    <ChartRenderer
      type={type as ChartType}
      datasetId=""
      dataset={dataset}
      xKey={xKey}
      seriesKeys={seriesKeys}
      compare={compare}
      graph={graph}
      config={config}
      height={height}
      compact={compact}
      // The chart knows the value; the field it belongs to is the x axis.
      onMarkClick={onMarkClick && xKey ? (value) => onMarkClick({ field: xKey, value }) : undefined}
    />
  );
}
