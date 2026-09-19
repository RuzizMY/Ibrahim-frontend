/**
 * Shared Recharts styling (STYLING_WEB.md §6). Spread these into the matching
 * Recharts element: `<CartesianGrid {...chartGrid} />`, `<XAxis {...chartAxis} />`,
 * `<Tooltip {...chartTooltip} />`, `<Line {...chartLine} stroke=… />`.
 */
import type { CSSProperties } from "react";

export const chartColors = {
  primary: "var(--primary)",
  ok: "var(--ok)",
  info: "var(--info)",
  warn: "var(--warn)",
  error: "var(--error)",
  deploy: "var(--deploy)",
  subtle: "var(--fg-subtle)",
  grid: "var(--grid-line)",
} as const;

/** Horizontal gridlines only. */
export const chartGrid = {
  stroke: "var(--grid-line)",
  vertical: false,
} as const;

/** No axis line, no ticks, 11px mono subtle labels. */
export const chartAxis = {
  axisLine: false,
  tickLine: false,
  tick: { fontSize: 11, fill: "var(--fg-subtle)", fontFamily: "var(--font-jetbrains), ui-monospace, monospace" },
} as const;

const tooltipBox: CSSProperties = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  fontSize: 12,
  padding: "6px 8px",
  boxShadow: "none",
};

export const chartTooltip = {
  contentStyle: tooltipBox,
  labelStyle: { color: "var(--fg-subtle)", fontFamily: "var(--font-jetbrains), ui-monospace, monospace", fontSize: 11 },
  itemStyle: { color: "var(--foreground)", fontVariantNumeric: "tabular-nums" },
  cursor: { stroke: "var(--border-strong)", fill: "var(--elev-3)", fillOpacity: 0.4 },
} as const;

/** 1.5px rounded line, no dots. */
export const chartLine = {
  strokeWidth: 1.5,
  strokeLinejoin: "round",
  dot: false,
  activeDot: { r: 3, strokeWidth: 0 },
} as const;

/** Bars: 2px top radius. Latest/selected bar → primary, rest subtle @ 40%. */
export const chartBar = {
  radius: [2, 2, 0, 0] as [number, number, number, number],
};
export const barFill = (highlight: boolean) => (highlight ? "var(--primary)" : "color-mix(in oklab, var(--fg-subtle) 40%, transparent)");

/** Area fill gradient id helper: pair with <AreaGradient id=… color=… />. */
export const areaStops = (color: string) => [
  { offset: "0%", color, opacity: 0.28 },
  { offset: "100%", color, opacity: 0 },
];

/** Legend in the frame's meta voice: 11px mono, subtle, 6px dots. */
export const chartLegend = {
  iconType: "circle" as const,
  iconSize: 6,
  wrapperStyle: {
    fontSize: 11,
    color: "var(--fg-subtle)",
    fontFamily: "var(--font-jetbrains), ui-monospace, monospace",
  },
};

/** Stacked bars: a 1px card-coloured seam between segments. */
export const chartSeam = { stroke: "var(--card)", strokeWidth: 1 } as const;
