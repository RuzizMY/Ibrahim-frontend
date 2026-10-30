"use client";

// Renders one user-configured panel. Every panel type reads the same batched
// series payload, so a dashboard of twelve panels still costs one request.

import { Button } from "@/components/ui/button";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChevronDown, ChevronUp, GripVertical, Pencil, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { chartAxis, chartBar, chartGrid, chartLine, chartSeam, chartTooltip } from "@/lib/chart-theme";
import { SegmentedDial } from "@/components/viz/SegmentedDial";
import type {
  MetricKey,
  MetricMapping,
  MetricSeriesPoint,
  PanelColor,
  PanelConfig,
} from "@/lib/api/endpoints/observe";
import {
  formatAxisValue,
  formatMetricValue,
  hasSamples,
  panelUnit,
  seriesColor,
  seriesLabel,
  seriesStats,
  thresholdColor,
  toChartRows,
  toPercentileRows,
} from "./panel-utils";

interface MetricPanelProps {
  panel: PanelConfig;
  mapping: MetricMapping;
  series: Record<MetricKey, MetricSeriesPoint[]> | undefined;
  isLoading?: boolean;
  /** edit affordances render only in edit mode */
  editing?: boolean;
  onEdit?: () => void;
  onRemove?: () => void;
  onMove?: (direction: -1 | 1) => void;
  /**
   * DATADOG_IMPLT_2 O7 — events to draw as vertical markers (deploys, alerts, status changes).
   * Snapped to the nearest bucket; a marker whose bucket label repeats on the axis (a range
   * spanning days, where 10:00 appears more than once) is not drawn rather than drawn on the
   * wrong day.
   */
  markers?: Array<{ id: string; at: string; label: string }>;
}

/**
 * A series colour is categorical — it names a line, not a state — so it resolves onto the
 * CVD-validated `--chart-1..8` set (STYLING.md §6). `primary` stays the brand teal.
 */
export const SERIES_STROKE: Record<PanelColor, string> = {
  primary: "var(--primary)",
  sky: "var(--chart-1)",
  emerald: "var(--chart-2)",
  amber: "var(--chart-3)",
  violet: "var(--chart-5)",
  red: "var(--chart-6)",
  pink: "var(--chart-7)",
  slate: "var(--fg-subtle)",
};

/**
 * A threshold colour IS a state — green/amber/red bands on a value — so it resolves onto the
 * status tokens; the non-status accents fall back to their categorical colour.
 */
export const THRESHOLD_STROKE: Record<PanelColor, string> = {
  ...SERIES_STROKE,
  emerald: "var(--ok)",
  amber: "var(--warn)",
  red: "var(--error)",
  sky: "var(--info)",
  violet: "var(--deploy)",
};

const THRESHOLD_TEXT: Record<PanelColor, string> = {
  primary: "text-foreground",
  emerald: "text-ok",
  amber: "text-warn",
  red: "text-error",
  sky: "text-info",
  violet: "text-deploy",
  pink: "text-chart-7",
  slate: "text-muted-foreground",
};

function PanelTooltip({
  active,
  payload,
  label,
  unit,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value: number | null; color: string; dataKey: string }>;
  label?: string;
  unit?: PanelConfig["unit"];
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-card px-2 py-1.5 text-xs">
      <p className="mb-1 tabular-nums text-[11px] text-fg-subtle">{label}</p>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: p.color }} />
          <span className="text-muted-foreground">{p.name ?? p.dataKey}</span>
          <span className="ml-auto pl-3 tabular-nums text-foreground">
            {formatMetricValue(p.value, unit)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Beyond this many event lines, labels would overprint — show dots with hover instead. */
const MAX_LABELLED_MARKERS = 4;

// room on the left for "858 MB" / "1.1 GB" — a negative margin clipped the first digit
const CHART_MARGIN = { top: 8, right: 8, bottom: 0, left: 0 };

export function MetricPanel({
  panel,
  mapping,
  series,
  isLoading,
  editing,
  onEdit,
  onRemove,
  onMove,
  markers,
}: MetricPanelProps) {
  const unit = panelUnit(panel, mapping);
  const keys = panel.series.map((s) => s.key);
  const percentileMode = panel.percentiles && panel.series.length === 1;
  const rows = percentileMode ? toPercentileRows(keys[0], series) : toChartRows(keys, series);
  // a sample of 0 is data — only the absence of any sample is "no data"
  const hasData = keys.some((k) => hasSamples(series?.[k]));

  const domain: [number | "auto", number | "auto"] = [
    panel.min ?? (unit === "percent" ? 0 : "auto"),
    panel.max ?? (unit === "percent" ? 100 : "auto"),
  ];

  const chartSeries = percentileMode
    ? [
        { key: "p50", label: "p50", color: "violet" as const },
        { key: "p95", label: "p95", color: "primary" as const },
        { key: "p99", label: "p99", color: "red" as const },
      ]
    : panel.series.map((s, i) => ({
        key: s.key,
        label: seriesLabel(s, mapping),
        color: seriesColor(s.color, i),
      }));

  const markerLines = (() => {
    if (!markers?.length || rows.length === 0) return null;
    const points = percentileMode
      ? (series?.[keys[0]] ?? [])
      : keys.reduce<MetricSeriesPoint[]>(
          (best, k) => ((series?.[k]?.length ?? 0) > best.length ? series![k]! : best),
          [],
        );
    const times = points.map((p) => Date.parse(p.time));
    if (times.length === 0) return null;
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.time, (counts.get(r.time) ?? 0) + 1);

    // snap every event to its nearest bucket, then draw ONE line per bucket: ten
    // status flips inside a bucket are one place on the axis, not ten stacked labels
    const groups = new Map<string, string[]>();
    for (const m of markers) {
      const at = Date.parse(m.at);
      if (!Number.isFinite(at) || at < times[0]! || at > times[times.length - 1]!) continue;
      let idx = 0;
      for (let i = 1; i < times.length; i += 1) {
        if (Math.abs(times[i]! - at) < Math.abs(times[idx]! - at)) idx = i;
      }
      const x = rows[idx]?.time;
      if (!x || counts.get(x) !== 1) continue;
      groups.set(x, [...(groups.get(x) ?? []), m.label]);
    }
    if (groups.size === 0) return null;

    // text only while it can fit — beyond that each line keeps a dot whose hover
    // lists what happened there, so nothing is lost and nothing overprints
    const withText = groups.size <= MAX_LABELLED_MARKERS;
    return [...groups.entries()].map(([x, labels]) => {
      const text = labels.length === 1 ? labels[0]! : `${labels.length} events`;
      const hover = labels.join("\n");
      return (
        <ReferenceLine
          key={`ev-${x}`}
          x={x}
          // a crowd of full-height lines buries the series — past the label limit
          // each event is only a tick on the top edge, still hoverable
          stroke={withText ? "var(--fg-subtle)" : "transparent"}
          strokeDasharray="2 4"
          strokeOpacity={0.5}
          label={(props: { viewBox?: { x?: number; y?: number } }) => {
            const vx = props.viewBox?.x ?? 0;
            const vy = props.viewBox?.y ?? 0;
            return (
              <g style={{ pointerEvents: "auto", cursor: "default" }}>
                <title>{hover}</title>
                {withText ? (
                  <circle cx={vx} cy={vy + 3} r={3} fill="var(--fg-subtle)" />
                ) : (
                  <rect x={vx - 1} y={vy - 2} width={2} height={7} rx={1} fill="var(--deploy)" fillOpacity={0.7} />
                )}
                {withText ? (
                  <text x={vx + 6} y={vy + 6} fontSize={11} fill="var(--fg-subtle)">
                    {text}
                  </text>
                ) : null}
              </g>
            );
          }}
        />
      );
    });
  })();

  const body = () => {
    if (isLoading) {
      return (
        <div className="h-full w-full animate-pulse rounded-md bg-elev-2" aria-label="loading" />
      );
    }
    if (!hasData && panel.type !== "table") {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
          <p className="text-xs text-muted-foreground">No data in this window</p>
          <p className="tabular-nums text-[11px] text-fg-subtle">
            {keys.join(", ")} — check the scrape target and mapping
          </p>
        </div>
      );
    }

    switch (panel.type) {
      case "stat": {
        const stats = seriesStats(series?.[keys[0]]);
        // colour means state: only a threshold band tints the value, never the series accent
        const band = stats.last != null ? thresholdColor(stats.last, panel.thresholds) : null;
        return (
          <div className="flex h-full flex-col justify-center">
            <div
              className={cn(
                "text-3xl font-semibold tracking-tight tabular-nums",
                band ? THRESHOLD_TEXT[band] : "text-foreground",
              )}
            >
              {formatMetricValue(stats.last, unit)}
            </div>
            <div className="mt-2 flex items-center gap-3 tabular-nums text-[11px] text-fg-subtle">
              <span>min {formatMetricValue(stats.min, unit)}</span>
              <span>avg {formatMetricValue(stats.avg, unit)}</span>
              <span>max {formatMetricValue(stats.max, unit)}</span>
            </div>
          </div>
        );
      }

      case "gauge": {
        const stats = seriesStats(series?.[keys[0]]);
        const last = stats.last;
        const min = panel.min ?? 0;
        const max =
          panel.max ??
          (unit === "percent" ? 100 : Math.max(stats.max ?? 0, last ?? 0) || 1);
        const span = max - min || 1;
        // no sample yet → an unlit dial rather than a needle pinned at the floor
        const fraction = last == null ? null : (last - min) / span;
        const base = chartSeries[0]?.color ?? "primary";
        // each tick takes the threshold band it sits in, so the dial reads
        // green → amber → red at the panel's own bands; no thresholds, one colour
        const colourAt = (position: number) => {
          const band = thresholdColor(min + position * span, panel.thresholds);
          return band ? THRESHOLD_STROKE[band] : SERIES_STROKE[base];
        };
        const band = last != null ? thresholdColor(last, panel.thresholds) : null;
        return (
          <SegmentedDial
            fraction={fraction}
            colourAt={colourAt}
            label={`${panel.title} ${formatMetricValue(last, unit)}`}
            className="mx-auto h-full max-w-full aspect-square"
          >
            <span
              className={cn(
                "text-2xl font-semibold leading-none tracking-tight tabular-nums",
                band ? THRESHOLD_TEXT[band] : "text-foreground",
              )}
            >
              {formatMetricValue(last, unit)}
            </span>
            <span className="tabular-nums text-[11px] text-fg-subtle">
              {formatMetricValue(min, unit)} – {formatMetricValue(max, unit)}
            </span>
          </SegmentedDial>
        );
      }

      case "table":
        return (
          <div className="h-full overflow-auto">
            <table className="w-full text-xs">
              <thead className="text-[11px] text-fg-subtle">
                <tr className="border-b border-border text-left">
                  <th className="py-1.5 font-normal">metric</th>
                  <th className="py-1.5 text-right font-normal">last</th>
                  <th className="py-1.5 text-right font-normal">avg</th>
                  <th className="py-1.5 text-right font-normal">min</th>
                  <th className="py-1.5 text-right font-normal">max</th>
                </tr>
              </thead>
              <tbody>
                {panel.series.map((s, i) => {
                  const stats = seriesStats(series?.[s.key]);
                  const rowUnit = panel.unit ?? mapping[s.key]?.unit;
                  return (
                    <tr key={s.key} className="border-b border-border last:border-0">
                      <td className="py-1.5 text-foreground">
                        <span className="flex items-center gap-2">
                          <span
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: SERIES_STROKE[seriesColor(s.color, i)] }}
                          />
                          {seriesLabel(s, mapping)}
                        </span>
                      </td>
                      <td className="text-right tabular-nums text-foreground">
                        {formatMetricValue(stats.last, rowUnit)}
                      </td>
                      <td className="text-right tabular-nums text-muted-foreground">
                        {formatMetricValue(stats.avg, rowUnit)}
                      </td>
                      <td className="text-right tabular-nums text-muted-foreground">
                        {formatMetricValue(stats.min, rowUnit)}
                      </td>
                      <td className="text-right tabular-nums text-muted-foreground">
                        {formatMetricValue(stats.max, rowUnit)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );

      case "bar":
        return (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={CHART_MARGIN}>
              <CartesianGrid {...chartGrid} />
              <XAxis dataKey="time" {...chartAxis} minTickGap={36} tickMargin={6} />
              <YAxis {...chartAxis} width={56} domain={domain} tickFormatter={(v) => formatAxisValue(v, unit)} />
              <Tooltip content={<PanelTooltip unit={unit} />} cursor={chartTooltip.cursor} />
              {panel.thresholds.map((t) => (
                <ReferenceLine
                  key={t.value}
                  y={t.value}
                  stroke={THRESHOLD_STROKE[t.color]}
                  strokeDasharray="4 2"
                  strokeWidth={1}
                  opacity={0.6}
                />
              ))}
              {markerLines}
              {chartSeries.map((s) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  stackId={panel.stacked ? "stack" : undefined}
                  fill={SERIES_STROKE[s.color]}
                  {...chartBar}
                  // stacked segments meet on a card-coloured seam; a grouped bar keeps its own edge
                  {...(panel.stacked ? chartSeam : {})}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        );

      case "area":
        return (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={CHART_MARGIN}>
              <defs>
                {chartSeries.map((s) => (
                  <linearGradient key={s.key} id={`pg-${panel.id}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={SERIES_STROKE[s.color]} stopOpacity={0.28} />
                    <stop offset="100%" stopColor={SERIES_STROKE[s.color]} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid {...chartGrid} />
              <XAxis dataKey="time" {...chartAxis} minTickGap={36} tickMargin={6} />
              <YAxis {...chartAxis} width={56} domain={domain} tickFormatter={(v) => formatAxisValue(v, unit)} />
              <Tooltip content={<PanelTooltip unit={unit} />} cursor={chartTooltip.cursor} />
              {panel.thresholds.map((t) => (
                <ReferenceLine
                  key={t.value}
                  y={t.value}
                  stroke={THRESHOLD_STROKE[t.color]}
                  strokeDasharray="4 2"
                  strokeWidth={1}
                  opacity={0.6}
                />
              ))}
              {markerLines}
              {chartSeries.map((s) => (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stackId={panel.stacked ? "stack" : undefined}
                  stroke={SERIES_STROKE[s.color]}
                  {...chartLine}
                  fill={`url(#pg-${panel.id}-${s.key})`}
                  // gaps stay gaps — never bridge un-scraped buckets
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        );

      default:
        return (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={CHART_MARGIN}>
              <CartesianGrid {...chartGrid} />
              <XAxis dataKey="time" {...chartAxis} minTickGap={36} tickMargin={6} />
              <YAxis {...chartAxis} width={56} domain={domain} tickFormatter={(v) => formatAxisValue(v, unit)} />
              <Tooltip content={<PanelTooltip unit={unit} />} cursor={chartTooltip.cursor} />
              {panel.thresholds.map((t) => (
                <ReferenceLine
                  key={t.value}
                  y={t.value}
                  stroke={THRESHOLD_STROKE[t.color]}
                  strokeDasharray="4 2"
                  strokeWidth={1}
                  opacity={0.6}
                />
              ))}
              {markerLines}
              {chartSeries.map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={SERIES_STROKE[s.color]}
                  {...chartLine}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        );
    }
  };

  const showLegend = chartSeries.length > 1 && panel.type !== "table";
  const chartHeight = Math.max(panel.layout.h * 22, 160);

  return (
    <div
      className={cn(
        "surface-highlight flex h-full flex-col rounded-lg border border-border bg-card p-4 text-[13px]",
        editing && "border-dashed border-border-strong",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 truncate text-xs font-medium text-foreground">
            {editing && <GripVertical className="size-3.5 shrink-0 text-fg-subtle" />}
            <span className="truncate">{panel.title}</span>
          </p>
          {panel.description && (
            <p className="mt-0.5 truncate text-[11px] text-fg-subtle">{panel.description}</p>
          )}
        </div>
        {editing ? (
          <div className="-mr-1 -mt-1 flex shrink-0 items-center gap-0.5">
            <Button variant="ghost" size="icon" className="size-6" onClick={() => onMove?.(-1)}>
              <ChevronUp className="size-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="size-6" onClick={() => onMove?.(1)}>
              <ChevronDown className="size-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="size-6" onClick={onEdit}>
              <Pencil className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-6 text-fg-subtle hover:text-error"
              onClick={onRemove}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ) : (
          <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">{panel.type}</span>
        )}
      </div>
      {showLegend && (
        <div className="mt-1.5 flex flex-wrap items-center gap-3">
          {chartSeries.map((s) => (
            <span key={s.key} className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
              <span
                className="inline-block size-1.5 rounded-full"
                style={{ backgroundColor: SERIES_STROKE[s.color] }}
              />
              {s.label}
            </span>
          ))}
        </div>
      )}
      <div className="relative mt-3 flex-1" style={{ minHeight: chartHeight }}>
        {/* absolute so ResponsiveContainer measures the box the row stretched to, never 0 */}
        <div className="absolute inset-0">{body()}</div>
      </div>
    </div>
  );
}
