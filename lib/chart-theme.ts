/**
 * Shared Recharts styling (STYLING.md §5.14 — the Lucent chart voice). Spread these into the matching
 * Recharts element: `<CartesianGrid {...chartGrid} />`, `<XAxis {...chartAxis} />`,
 * `<Tooltip {...chartTooltip} />`, `<Line {...chartLine} stroke=… />`.
 */
import type { CSSProperties } from "react";

export const chartColors = {
  // A single series draws in the brand blue; --primary is neutral now.
  primary: "var(--brand)",
  ok: "var(--ok)",
  info: "var(--info)",
  warn: "var(--warn)",
  error: "var(--error)",
  deploy: "var(--deploy)",
  brand2: "var(--brand-2)",
  subtle: "var(--fg-subtle)",
  grid: "var(--grid-line)",
} as const;

/** Horizontal gridlines only, a half-strength hairline. */
export const chartGrid = {
  stroke: "color-mix(in oklab, var(--border) 50%, transparent)",
  vertical: false,
} as const;

/** No axis line, no ticks, 12px muted tabular labels. */
export const chartAxis = {
  axisLine: false,
  tickLine: false,
  tick: { fontSize: 12, fill: "var(--muted-foreground)", fontVariantNumeric: "tabular-nums" },
} as const;

const tooltipBox: CSSProperties = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 12,
  padding: "8px 10px",
  minWidth: 112,
  boxShadow: "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
};

export const chartTooltip = {
  contentStyle: tooltipBox,
  labelStyle: { color: "var(--muted-foreground)", fontSize: 12 },
  itemStyle: { color: "var(--popover-foreground)", fontWeight: 600, fontVariantNumeric: "tabular-nums" },
  cursor: { stroke: "var(--border)", fill: "var(--muted)", fillOpacity: 0.6 },
} as const;

/** 1.5px rounded line, no dots. */
export const chartLine = {
  strokeWidth: 1.5,
  strokeLinejoin: "round",
  dot: false,
  activeDot: { r: 3, strokeWidth: 0 },
} as const;

/** Bars: 3px top radius. Latest/selected bar → brand, rest muted @ 40%. */
export const chartBar = {
  radius: [3, 3, 0, 0] as [number, number, number, number],
};
export const barFill = (highlight: boolean) => (highlight ? "var(--brand)" : "color-mix(in oklab, var(--muted-foreground) 40%, transparent)");

/** Area fill gradient id helper: pair with <AreaGradient id=… color=… />. */
export const areaStops = (color: string) => [
  { offset: "0%", color, opacity: 0.28 },
  { offset: "100%", color, opacity: 0 },
];

/** Legend in the frame's meta voice: 12px muted, 8px dots. */
export const chartLegend = {
  iconType: "circle" as const,
  iconSize: 8,
  wrapperStyle: {
    fontSize: 12,
    color: "var(--muted-foreground)",
  },
};

/** Stacked bars: a 1px card-coloured seam between segments. */
export const chartSeam = { stroke: "var(--card)", strokeWidth: 1 } as const;

/** Value / axis-title text drawn inside the plot: 12px muted. Spread into a
 *  `label={{ value, position, ...chartLabel }}` or a `<LabelList style={chartLabel} />`. */
export const chartLabel = { fontSize: 12, fill: "var(--muted-foreground)" } as const;

/** Radar axes: the cartesian axis voice, with a hairline radius spoke. */
export const chartPolarAxis = {
  tick: { fontSize: 12, fill: "var(--muted-foreground)" },
  stroke: "var(--border)",
} as const;
