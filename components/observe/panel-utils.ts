// Shared helpers for user-built observe panels: colour resolution, value
// formatting per unit, series merging for Recharts, and the fallback layout used
// when a service has metrics mapped but no dashboard built yet.

import type {
  DashboardConfig,
  MetricDef,
  MetricKey,
  MetricMapping,
  MetricSeriesPoint,
  MetricUnit,
  PanelColor,
  PanelConfig,
  PanelThreshold,
} from "@/lib/api/endpoints/observe";
import { PANEL_COLORS, PANEL_GRID_COLUMNS } from "@/lib/api/endpoints/observe";

// ─── Colour ───────────────────────────────────────────────────────────────────

/** Deterministic accent for a series that did not pick one. */
export function seriesColor(color: PanelColor | undefined, index: number): PanelColor {
  return color ?? PANEL_COLORS[index % PANEL_COLORS.length];
}

/** Highest threshold the value clears, if any — drives stat/gauge tint. */
export function thresholdColor(
  value: number,
  thresholds: PanelThreshold[] | undefined,
): PanelColor | null {
  if (!thresholds?.length) return null;
  const hit = [...thresholds].sort((a, b) => b.value - a.value).find((t) => value >= t.value);
  return hit?.color ?? null;
}

// ─── Formatting ───────────────────────────────────────────────────────────────

function compact(n: number, digits = 1): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(digits)}B`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(digits)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(digits)}k`;
  if (abs >= 100) return n.toFixed(0);
  if (abs >= 1) return n.toFixed(digits);
  if (abs === 0) return "0";
  return n.toFixed(2);
}

function bytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let v = Math.abs(n);
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${(n < 0 ? -v : v).toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

/** Full-precision value for tooltips and stat panels. A gap renders as an em dash. */
export function formatMetricValue(
  value: number | null | undefined,
  unit: MetricUnit | undefined,
): string {
  if (value == null || !Number.isFinite(value)) return "—";
  switch (unit) {
    case "percent":
      return `${value.toFixed(value < 10 ? 1 : 0)}%`;
    case "ms":
      return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value.toFixed(value < 10 ? 1 : 0)} ms`;
    case "s":
      return value >= 60 ? `${(value / 60).toFixed(1)} min` : `${value.toFixed(2)} s`;
    case "bytes":
      return bytes(value);
    case "ops":
      return `${compact(value)}/s`;
    case "count":
      return compact(value, 0);
    case "currency":
      return `$${compact(value, 2)}`;
    default:
      return compact(value);
  }
}

/** Tighter variant for axis ticks, where horizontal room is scarce. */
export function formatAxisValue(value: number, unit: MetricUnit | undefined): string {
  if (!Number.isFinite(value)) return "";
  switch (unit) {
    case "percent":
      return `${Math.round(value)}%`;
    case "ms":
      return value >= 1000 ? `${(value / 1000).toFixed(1)}s` : `${Math.round(value)}ms`;
    case "s":
      return `${compact(value, 0)}s`;
    case "bytes":
      return bytes(value);
    case "ops":
      return compact(value, 0);
    default:
      return compact(value, 0);
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Label for the shared time axis; tolerates the ISO strings the API returns.
 * The label has to say what the WINDOW needs: a clock time alone repeats once
 * the window passes a day (so a 7d axis read like a 1h one, and repeated labels
 * cannot carry an event marker), and minutes alone repeat under a minute a bucket.
 */
export function formatPointTime(raw: string, spanMs = 0, stepMs = 60_000): string {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  const two = (n: number) => n.toString().padStart(2, "0");
  const clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (spanMs >= 20 * 3600_000) return `${d.getDate()} ${MONTHS[d.getMonth()]} ${clock}`;
  if (stepMs < 60_000) return `${clock}:${two(d.getSeconds())}`;
  return clock;
}

/** Window length and bucket width of a series, read off its own timestamps. */
function seriesTiming(points: MetricSeriesPoint[]): { spanMs: number; stepMs: number } {
  if (points.length < 2) return { spanMs: 0, stepMs: 60_000 };
  const first = Date.parse(points[0]!.time);
  const second = Date.parse(points[1]!.time);
  const last = Date.parse(points[points.length - 1]!.time);
  // + one bucket: the last timestamp is where its bucket STARTS
  return { spanMs: last - first + (second - first), stepMs: second - first };
}

// ─── Series shaping ───────────────────────────────────────────────────────────

export interface ChartRow {
  time: string;
  /** `null` is a real value here — Recharts breaks the line on it rather than
   * plotting a zero, which is what an un-scraped bucket should look like. */
  [seriesKey: string]: string | number | null;
}

/**
 * Merge one series per metric key into the row-per-timestamp shape Recharts
 * wants. Every series shares the histogram the API built, so index alignment is
 * safe; a key with no data contributes nothing rather than zeros.
 */
export function toChartRows(
  keys: MetricKey[],
  series: Record<MetricKey, MetricSeriesPoint[]> | undefined,
): ChartRow[] {
  if (!series) return [];
  const longest = keys.reduce<MetricSeriesPoint[]>(
    (best, k) => ((series[k]?.length ?? 0) > best.length ? series[k]! : best),
    [],
  );
  const { spanMs, stepMs } = seriesTiming(longest);
  return longest.map((point, i) => {
    const row: ChartRow = { time: formatPointTime(point.time, spanMs, stepMs) };
    for (const key of keys) {
      const p = series[key]?.[i];
      // a missing point and a null value are both gaps; the key must still be
      // present so Recharts breaks the series instead of interpolating over it
      row[key] = p?.value ?? null;
    }
    return row;
  });
}

/** Percentile panels read p50/p95/p99 off a single key's points. */
export function toPercentileRows(
  key: MetricKey,
  series: Record<MetricKey, MetricSeriesPoint[]> | undefined,
): ChartRow[] {
  const points = series?.[key] ?? [];
  const { spanMs, stepMs } = seriesTiming(points);
  return points.map((p) => ({
    time: formatPointTime(p.time, spanMs, stepMs),
    p50: p.p50 ?? null,
    p95: p.p95 ?? p.value,
    p99: p.p99 ?? null,
  }));
}

/** Newest bucket that actually holds a sample — trailing buckets are empty while
 * the current scrape interval is still filling. A genuine 0 counts. */
export function latestValue(points: MetricSeriesPoint[] | undefined): number | null {
  if (!points?.length) return null;
  for (let i = points.length - 1; i >= 0; i--) {
    const v = points[i].value;
    if (v != null) return v;
  }
  return null;
}

/** Stats over the sampled buckets only; all-gap series report null, not zero. */
export function seriesStats(points: MetricSeriesPoint[] | undefined): {
  last: number | null;
  min: number | null;
  max: number | null;
  avg: number | null;
} {
  const values = (points ?? [])
    .map((p) => p.value)
    .filter((v): v is number => v != null && Number.isFinite(v));
  if (values.length === 0) return { last: null, min: null, max: null, avg: null };
  return {
    last: latestValue(points),
    min: Math.min(...values),
    max: Math.max(...values),
    avg: values.reduce((a, b) => a + b, 0) / values.length,
  };
}

/** Does a series carry at least one sample in the window? */
export function hasSamples(points: MetricSeriesPoint[] | undefined): boolean {
  return (points ?? []).some((p) => p.value != null);
}

/** Panel's effective unit: its override, else the first series' mapped unit. */
export function panelUnit(panel: PanelConfig, mapping: MetricMapping): MetricUnit | undefined {
  if (panel.unit) return panel.unit;
  const first = panel.series[0];
  return first ? mapping[first.key]?.unit : undefined;
}

export function seriesLabel(
  s: { key: MetricKey; label?: string },
  mapping: MetricMapping,
): string {
  return s.label ?? mapping[s.key]?.label ?? s.key;
}

export function metricLabel(key: MetricKey, def: MetricDef | undefined): string {
  return def?.label ?? key;
}

// ─── Layout ───────────────────────────────────────────────────────────────────

/** Reading order for a grid stored as free x/y coordinates. */
export function sortPanels(panels: PanelConfig[]): PanelConfig[] {
  return [...panels].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
}

/**
 * Re-flow panels left-to-right in their current order, wrapping at the grid
 * width. Called after every add/remove/resize/reorder so the stored coordinates
 * never leave holes — the renderer places panels by column span, not absolutely.
 */
export function reflowPanels(panels: PanelConfig[]): PanelConfig[] {
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  return panels.map((panel) => {
    const w = Math.min(Math.max(panel.layout.w, 1), PANEL_GRID_COLUMNS);
    const h = Math.max(panel.layout.h, 1);
    if (x + w > PANEL_GRID_COLUMNS) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    const next = { ...panel, layout: { x, y, w, h } };
    x += w;
    rowHeight = Math.max(rowHeight, h);
    return next;
  });
}

export function movePanel(panels: PanelConfig[], id: string, direction: -1 | 1): PanelConfig[] {
  const ordered = sortPanels(panels);
  const i = ordered.findIndex((p) => p.id === id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= ordered.length) return panels;
  const swapped = [...ordered];
  [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
  return reflowPanels(swapped);
}

/** Panel ids only need to be unique within one dashboard. */
export function newPanelId(existing: PanelConfig[]): string {
  for (let i = 1; i <= 999; i++) {
    const id = `panel-${i}`;
    if (!existing.some((p) => p.id === id)) return id;
  }
  return `panel-${existing.length + 1}`;
}

export function emptyPanel(existing: PanelConfig[], key: MetricKey): PanelConfig {
  return {
    id: newPanelId(existing),
    title: key,
    type: "line",
    series: [{ key }],
    stacked: false,
    percentiles: false,
    thresholds: [],
    layout: { x: 0, y: 0, w: 6, h: 8 },
  };
}

/**
 * Fallback dashboard for a service that has metrics but no panels — one chart
 * per mapped metric, two to a row. Keeps a pre-plan-15b service (or one created
 * without a template) from opening on an empty page.
 */
export function autoDashboard(mapping: MetricMapping): DashboardConfig {
  const keys = Object.keys(mapping);
  const panels = reflowPanels(
    keys.map((key, i) => {
      const def = mapping[key];
      return {
        id: `auto-${key}`,
        title: metricLabel(key, def),
        type: (def?.unit === "ops" ? "bar" : "area") as PanelConfig["type"],
        series: [{ key, color: seriesColor(undefined, i) }],
        unit: def?.unit,
        stacked: false,
        percentiles: def?.agg === "p95",
        thresholds: def?.unit === "percent" ? ([{ value: 85, color: "red" }] as PanelThreshold[]) : [],
        layout: { x: 0, y: 0, w: 6, h: 8 },
      };
    }),
  );
  return { panels, defaultRange: "1h", refreshSeconds: null, templateId: null };
}

/** Every metric key a dashboard needs data for. */
export function dashboardMetricKeys(dashboard: DashboardConfig): MetricKey[] {
  return [...new Set(dashboard.panels.flatMap((p) => p.series.map((s) => s.key)))];
}
