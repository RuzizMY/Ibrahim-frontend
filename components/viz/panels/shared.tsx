"use client";

// PLAN_12 D2 — pieces every non-chart panel needs.
//
// The key resolution here is the reason a panel can be added with two clicks:
// a form that needs "the metric" takes the one its config names, else the first
// metric the query returned. A panel is never blank because nobody opened the
// properties rail.

import { AlertCircle } from "lucide-react";
import type { VizDataset, VizField } from "@/lib/viz-types";

export function PanelMessage({ text, height }: { text: string; height?: number }) {
  return (
    <div
      className="flex w-full flex-col items-center justify-center gap-2 text-fg-subtle"
      style={{ height: height ?? "100%", minHeight: 80 }}
    >
      <AlertCircle className="size-4" />
      <p className="max-w-sm px-4 text-center text-xs text-muted-foreground">{text}</p>
    </div>
  );
}

export function fieldOf(dataset: VizDataset | null, key: string | undefined): VizField | null {
  if (!dataset || !key) return null;
  return dataset.fields.find((f) => f.key === key) ?? null;
}

/** The configured metric if it is still in the result, else the first metric. */
export function resolveMetric(dataset: VizDataset | null, configured?: string): VizField | null {
  if (!dataset) return null;
  const named = configured ? dataset.fields.find((f) => f.key === configured) : undefined;
  return named ?? dataset.fields.find((f) => f.kind === "metric") ?? null;
}

/** The configured dimension if it is still in the result, else the first one. */
export function resolveDimension(dataset: VizDataset | null, configured?: string): VizField | null {
  if (!dataset) return null;
  const named = configured ? dataset.fields.find((f) => f.key === configured) : undefined;
  return named ?? dataset.fields.find((f) => f.kind === "dimension") ?? null;
}

/** Slot palette — position in the metric list, so a filtered view never repaints survivors. */
export const PANEL_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
];

export function colorAt(index: number, override?: string[]): string {
  const palette = override && override.length > 0 ? override : PANEL_COLORS;
  return palette[index % palette.length]!;
}
