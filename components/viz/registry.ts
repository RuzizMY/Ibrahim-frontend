// PLAN_12 D2 — the visualization registry (§10, §31).
//
// One table describing every form a panel can take: what it is for, what it
// consumes, what it defaults to, and what draws it. The properties rail, the
// "add a panel" picker and the panel frame all read THIS rather than switching
// on a type, so a new form is one entry here and no edit to the dashboard core.
//
// `ChartRenderer` is the registry's recharts-backed entry: the fourteen chart
// forms all map to one adapter instead of each being a case in a switch that
// every panel had to pass through.

import {
  AlignLeft,
  AreaChart as AreaIcon,
  BarChart3,
  CircleDot,
  Donut,
  Gauge as GaugeIcon,
  GitFork,
  Grid3x3,
  Hash,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  LineChart as LineIcon,
  ListOrdered,
  Minus,
  PieChart as PieIcon,
  SplitSquareVertical,
  SquareStack,
  Server,
  Table2,
  Target,
  TrendingDown,
  Waypoints,
} from "lucide-react";
import type { VizGroup, VizTypeDef } from "./panel-types";
import type { VizType } from "@/lib/viz-types";
import { RechartsPanel } from "./panels/RechartsPanel";
import { KpiPanel } from "./panels/KpiPanel";
import { GaugePanel } from "./panels/GaugePanel";
import { TablePanel } from "./panels/TablePanel";
import { PivotPanel } from "./panels/PivotPanel";
import { LeaderboardPanel } from "./panels/LeaderboardPanel";
import { DividerPanel, IframePanel, ImagePanel, TextPanel } from "./panels/StaticPanels";
import { PlatformPanel } from "./panels/PlatformPanel";

const MANY = Number.POSITIVE_INFINITY;

/** A cartesian chart: one dimension on x, as many metrics as you like. */
const cartesian = {
  data: true,
  dimensions: { min: 1, max: 1 },
  metrics: { min: 1, max: MANY },
  axes: true,
  legend: true,
  crossFilter: true,
  drill: true,
};

/** A part-of-whole chart: one dimension, exactly one metric. */
const partToWhole = {
  data: true,
  dimensions: { min: 1, max: 1 },
  metrics: { min: 1, max: 1 },
  axes: false,
  legend: true,
  crossFilter: true,
  drill: true,
};

const staticForm = {
  data: false,
  dimensions: { min: 0, max: 0 },
  metrics: { min: 0, max: 0 },
  axes: false,
  legend: false,
  crossFilter: false,
  drill: false,
};

/**
 * A platform panel reads the product, not a dataset — so `data: false` for the
 * same reason furniture has it: nothing here goes through the planner, and the
 * panel-data route is never called. What it draws comes from the module APIs
 * the dedicated screens call, with the reader's own identity.
 */
const platformForm = { ...staticForm };

const entries: VizTypeDef[] = [
  // ── charts ────────────────────────────────────────────────────────────────
  { type: "line", label: "Line", group: "chart", hint: "A value over time.", icon: LineIcon, capabilities: cartesian, defaults: {}, Component: RechartsPanel },
  { type: "area", label: "Area", group: "chart", hint: "A value over time, with volume.", icon: AreaIcon, capabilities: cartesian, defaults: {}, Component: RechartsPanel },
  { type: "bar", label: "Bar", group: "chart", hint: "Compare categories.", icon: BarChart3, capabilities: cartesian, defaults: {}, Component: RechartsPanel },
  { type: "stacked-bar", label: "Stacked bar", group: "chart", hint: "Composition inside each category.", icon: Layers, capabilities: cartesian, defaults: {}, Component: RechartsPanel },
  {
    type: "combo",
    label: "Combo",
    group: "chart",
    hint: "Bars and a line together, on two scales.",
    icon: SplitSquareVertical,
    capabilities: { ...cartesian, metrics: { min: 2, max: MANY } },
    defaults: { combo: { lineKeys: [] } },
    Component: RechartsPanel,
  },
  { type: "pie", label: "Pie", group: "chart", hint: "Share of a whole.", icon: PieIcon, capabilities: partToWhole, defaults: {}, Component: RechartsPanel },
  { type: "donut", label: "Donut", group: "chart", hint: "Share of a whole, with room in the middle.", icon: Donut, capabilities: partToWhole, defaults: {}, Component: RechartsPanel },
  {
    type: "scatter",
    label: "Scatter",
    group: "chart",
    hint: "One metric against another.",
    icon: CircleDot,
    capabilities: { ...cartesian, metrics: { min: 2, max: 3 }, legend: false },
    defaults: {},
    Component: RechartsPanel,
  },
  { type: "radar", label: "Radar", group: "chart", hint: "Several metrics per category.", icon: Waypoints, capabilities: { ...cartesian, axes: false }, defaults: {}, Component: RechartsPanel },
  { type: "radial", label: "Radial", group: "chart", hint: "Ranked values as arcs.", icon: Target, capabilities: partToWhole, defaults: {}, Component: RechartsPanel },
  { type: "treemap", label: "Treemap", group: "chart", hint: "Magnitude as area.", icon: LayoutGrid, capabilities: partToWhole, defaults: {}, Component: RechartsPanel },
  { type: "funnel", label: "Funnel", group: "chart", hint: "Drop-off between stages.", icon: TrendingDown, capabilities: partToWhole, defaults: {}, Component: RechartsPanel },
  { type: "heatmap", label: "Heatmap", group: "chart", hint: "Density across two axes.", icon: Grid3x3, capabilities: cartesian, defaults: {}, Component: RechartsPanel },
  {
    type: "graph",
    label: "Graph",
    group: "chart",
    hint: "Relationships between rows.",
    icon: GitFork,
    capabilities: { data: true, dimensions: { min: 2, max: MANY }, metrics: { min: 0, max: 1 }, axes: false, legend: false, crossFilter: false, drill: false },
    defaults: {},
    Component: RechartsPanel,
  },

  // ── summaries ─────────────────────────────────────────────────────────────
  {
    type: "kpi",
    label: "KPI",
    group: "summary",
    hint: "One number, and which way it is moving.",
    icon: Hash,
    capabilities: { data: true, dimensions: { min: 0, max: 1 }, metrics: { min: 1, max: 1 }, axes: false, legend: false, crossFilter: false, drill: false },
    defaults: { kpi: { compareTo: "previous", sparkline: true } },
    Component: KpiPanel,
  },
  {
    type: "gauge",
    label: "Gauge",
    group: "summary",
    hint: "One number against a range you set.",
    icon: GaugeIcon,
    capabilities: { data: true, dimensions: { min: 0, max: 0 }, metrics: { min: 1, max: 1 }, axes: false, legend: false, crossFilter: false, drill: false },
    defaults: { gauge: { min: 0, max: 100 } },
    Component: GaugePanel,
  },

  // ── tabular ───────────────────────────────────────────────────────────────
  {
    type: "table",
    label: "Table",
    group: "table",
    hint: "The rows themselves, paged and sorted.",
    icon: Table2,
    capabilities: { data: true, dimensions: { min: 0, max: MANY }, metrics: { min: 0, max: MANY }, axes: false, legend: false, crossFilter: true, drill: false },
    defaults: { table: { pageSize: 20, striped: true } },
    Component: TablePanel,
  },
  {
    type: "pivot",
    label: "Pivot",
    group: "table",
    hint: "Two dimensions crossed, one metric in the cells.",
    icon: SquareStack,
    capabilities: { data: true, dimensions: { min: 2, max: 2 }, metrics: { min: 1, max: 1 }, axes: false, legend: false, crossFilter: false, drill: false },
    defaults: { pivot: { showTotals: true } },
    Component: PivotPanel,
  },
  {
    type: "leaderboard",
    label: "Leaderboard",
    group: "table",
    hint: "Who is on top, ranked with bars.",
    icon: ListOrdered,
    capabilities: { data: true, dimensions: { min: 1, max: 1 }, metrics: { min: 1, max: 1 }, axes: false, legend: false, crossFilter: true, drill: false },
    defaults: { leaderboard: { showBars: true, showRank: true } },
    Component: LeaderboardPanel,
  },

  // ── static furniture ──────────────────────────────────────────────────────
  { type: "text", label: "Text", group: "static", hint: "A note for whoever reads this.", icon: AlignLeft, capabilities: staticForm, defaults: { text: { align: "left" } }, Component: TextPanel },
  { type: "image", label: "Image", group: "static", hint: "A logo or a diagram.", icon: ImageIcon, capabilities: staticForm, defaults: { image: { fit: "contain" } }, Component: ImagePanel },
  { type: "divider", label: "Divider", group: "static", hint: "Break the page into sections.", icon: Minus, capabilities: staticForm, defaults: {}, Component: DividerPanel },
  { type: "iframe", label: "Embed", group: "static", hint: "Another https page, inline.", icon: LayoutGrid, capabilities: staticForm, defaults: {}, Component: IframePanel },

  // ── the platform itself ───────────────────────────────────────────────────
  {
    type: "platform",
    label: "Platform panel",
    group: "platform",
    hint: "A rollup of this workspace — services, apps, workflow runs or cases.",
    icon: Server,
    capabilities: platformForm,
    // Switching an existing panel to this type lands on a real rollup rather
    // than an empty one the server would refuse — the picker overwrites it, so
    // this default is only ever what the type dropdown produces.
    defaults: { platform: { panel: "service-health" as const } },
    Component: PlatformPanel,
  },
];

export const vizRegistry: Record<VizType, VizTypeDef> = Object.fromEntries(
  entries.map((entry) => [entry.type, entry]),
) as Record<VizType, VizTypeDef>;

export const vizTypeList: VizTypeDef[] = entries;

export const VIZ_GROUP_LABEL: Record<VizGroup, string> = {
  chart: "Charts",
  summary: "Summary",
  table: "Tables",
  static: "Layout",
  platform: "Platform",
};

export const VIZ_GROUPS: VizGroup[] = ["chart", "summary", "table", "static", "platform"];

export function vizTypesInGroup(group: VizGroup): VizTypeDef[] {
  return entries.filter((entry) => entry.group === group);
}

/**
 * A stored panel may name a type this build does not know — an older row, or a
 * newer server. Falling back to `bar` keeps the dashboard readable instead of
 * blanking a panel, and the type picker shows what it actually resolved to.
 */
export function getVizType(type: string | undefined): VizTypeDef {
  return vizRegistry[(type ?? "bar") as VizType] ?? vizRegistry.bar;
}

export function isStaticVizType(type: string | undefined): boolean {
  return getVizType(type).capabilities.data === false;
}

/** Does this form read data, and therefore need a dataset before it is added? */
export function needsDataset(type: string | undefined): boolean {
  return getVizType(type).capabilities.data;
}
