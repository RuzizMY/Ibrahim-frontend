// Which form fits a question — the Explore → panel bridge.
//
// A query model already says most of what a chart picker asks: how many
// dimensions, how many metrics, whether the first dimension is time. The
// registry's capabilities decide which forms CAN draw it; the rules here only
// rank those, so a suggestion is never a form the panel would refuse.

import type { VizType } from "@/lib/viz-types";
import type { VizTypeDef } from "./panel-types";
import { vizTypeList } from "./registry";

/** A slice chart stops being readable somewhere past this many slices. */
export const MAX_SLICES = 8;

export interface QueryShape {
  dimensions: number;
  metrics: number;
  /** the first dimension is a date/datetime, or is bucketed by a granularity */
  timeSeries: boolean;
  /** distinct values of the first dimension in a COMPLETE result; null when unknown */
  categories: number | null;
}

export interface VizSuggestion {
  def: VizTypeDef;
  /** why this form — null for a form that merely fits */
  reason: string | null;
}

/** `graph` needs a node/edge mapping a query model does not carry. */
const NEEDS_MORE_THAN_A_QUERY = new Set<VizType>(["graph"]);

function fits(def: VizTypeDef, shape: QueryShape): boolean {
  const { data, dimensions, metrics } = def.capabilities;
  if (!data || NEEDS_MORE_THAN_A_QUERY.has(def.type)) return false;
  return (
    shape.dimensions >= dimensions.min &&
    shape.dimensions <= dimensions.max &&
    shape.metrics >= metrics.min &&
    shape.metrics <= metrics.max
  );
}

function ranked(shape: QueryShape): Array<[VizType, string]> {
  const { dimensions, metrics, timeSeries, categories } = shape;
  if (dimensions === 0 && metrics === 1) {
    return [
      ["kpi", "One figure, no grouping — a number to watch."],
      ["gauge", "The same figure against a range."],
    ];
  }
  if (metrics === 0) return [["table", "No measure — these are rows to read."]];
  if (dimensions === 1 && timeSeries) {
    return [
      ["line", "A measure over time."],
      ["area", "A measure over time, with volume."],
      ["bar", "One bar per period."],
    ];
  }
  if (dimensions === 1 && metrics === 1) {
    const few = categories !== null && categories <= MAX_SLICES;
    const bar: [VizType, string] = ["bar", "Compare one measure across categories."];
    const leaderboard: [VizType, string] = ["leaderboard", "Rank the categories by the measure."];
    return few
      ? [["donut", `${categories} categories — share of a whole.`], bar, leaderboard]
      : [bar, leaderboard, ["table", "Too many categories to read as slices."]];
  }
  if (dimensions === 1) {
    return [
      ["bar", "Several measures side by side per category."],
      ["stacked-bar", "The measures as parts of each category."],
      ["table", "Every measure as a column."],
    ];
  }
  if (dimensions === 2 && metrics === 1) {
    return [
      ["pivot", "Two groupings — one down, one across."],
      ["table", "One row per combination."],
    ];
  }
  return [["table", "More groupings than a chart has axes."]];
}

/**
 * Every form that can draw this query, best first. The first entry is the
 * recommendation; entries without a reason fit but were not singled out.
 */
export function suggestVizTypes(shape: QueryShape): VizSuggestion[] {
  const fitting = vizTypeList.filter((def) => fits(def, shape));
  const byType = new Map(fitting.map((def) => [def.type, def]));
  const out: VizSuggestion[] = [];
  for (const [type, reason] of ranked(shape)) {
    const def = byType.get(type);
    if (!def) continue;
    out.push({ def, reason });
    byType.delete(type);
  }
  for (const def of byType.values()) out.push({ def, reason: null });
  return out;
}
