// PLAN_12 D2 — the contract every panel form is rendered through.
//
// Its own file so the registry can import both the props and the components
// without a cycle. Every panel gets the same object; what it consumes of it is
// declared by its `capabilities` entry in the registry, which is also what the
// properties rail generates itself from (§31).

import type {
  CompareMode,
  GraphMapping,
  VizDataset,
  VizPanelConfig,
  VizType,
} from "@/lib/viz-types";

/**
 * Server-side paging and sort for a table. Present only when the panel carries
 * a query model (D0), because paging the raw result of a dataset's own query
 * would page rows the source already truncated.
 */
export interface TableControls {
  offset: number;
  pageSize: number;
  sort: { key: string; direction: "asc" | "desc" } | null;
  /** the server returned a full page, so another one may exist */
  hasMore: boolean;
  loading: boolean;
  onOffset: (next: number) => void;
  onSort: (key: string) => void;
}

export interface PanelRenderProps {
  type: VizType;
  /** null while loading, or for a static panel that never fetches */
  dataset: VizDataset | null;
  config: VizPanelConfig;
  /** chart axes — meaningless to the static and summary forms */
  xKey: string;
  seriesKeys: string[];
  compare: CompareMode;
  graph?: GraphMapping;
  height: number;
  compact?: boolean;
  /** absent ⇒ the table sorts and pages what it already holds */
  controls?: TableControls;
  /**
   * PLAN_12 D3 — the reader clicked a mark. What happens next is the DASHBOARD's
   * decision (cross-filter, drill, navigate), so a panel only reports which
   * value was clicked and on which field.
   */
  onMarkClick?: (click: { field: string; value: string | number }) => void;
}

/**
 * What a form consumes. The properties rail reads this instead of switching on
 * the type, so a new panel type needs no edit to the dashboard core.
 */
export interface VizCapabilities {
  /** false ⇒ nothing resolved through the planner (furniture, and platform panels) */
  data: boolean;
  /** how many dimension keys the form uses; max Infinity ⇒ as many as given */
  dimensions: { min: number; max: number };
  metrics: { min: number; max: number };
  /** cartesian chrome — axis labels, gridlines, the x/y bounds */
  axes: boolean;
  legend: boolean;
  /** D3 reads these: a mark that can emit a cross-filter, a form that can drill */
  crossFilter: boolean;
  drill: boolean;
}

export type VizGroup = "chart" | "summary" | "table" | "static" | "platform";

export interface VizTypeDef {
  type: VizType;
  label: string;
  group: VizGroup;
  /** one line in the picker — what this form is FOR, not what it looks like */
  hint: string;
  icon: React.ElementType;
  capabilities: VizCapabilities;
  /** applied when a panel of this type is created */
  defaults: VizPanelConfig;
  Component: React.ComponentType<PanelRenderProps>;
}
