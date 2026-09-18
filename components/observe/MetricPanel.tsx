"use client";

// Renders one user-configured panel. Every panel type reads the same batched
// series payload, so a dashboard of twelve panels still costs one request.

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { SegmentedDial } from "@/components/viz/SegmentedDial";
import type {
  MetricKey,
  MetricMapping,
  MetricSeriesPoint,
  PanelConfig,
} from "@/lib/api/endpoints/observe";
import {
  PANEL_COLOR_HEX,
  PANEL_COLOR_TEXT,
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

const axisProps = {
  stroke: "var(--muted-foreground)",
  fontSize: 11,
  tickLine: false,
  axisLine: false,
} as const;

const gridProps = {
  strokeDasharray: "3 3",
  stroke: "var(--border)",
  vertical: false,
} as const;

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
    <div className="rounded-md border border-border bg-card px-3 py-2 shadow-lg text-xs">
      <p className="text-muted-foreground mb-1.5 font-medium">{label}</p>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span
            className="h-1.5 w-1.5 rounded-full shrink-0"
            style={{ backgroundColor: p.color }}
          />
          <span className="text-muted-foreground">{p.name ?? p.dataKey}</span>
          <span className="ml-auto font-semibold tabular-nums" style={{ color: p.color }}>
            {formatMetricValue(p.value, unit)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Beyond this many event lines, labels would overprint — show dots with hover instead. */
const MAX_LABELLED_MARKERS = 4;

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
          stroke="var(--muted-foreground)"
          strokeDasharray="2 4"
          strokeOpacity={0.6}
          label={(props: { viewBox?: { x?: number; y?: number } }) => {
            const vx = props.viewBox?.x ?? 0;
            const vy = props.viewBox?.y ?? 0;
            return (
              <g style={{ pointerEvents: "auto", cursor: "default" }}>
                <title>{hover}</title>
                <circle cx={vx} cy={vy + 3} r={3} fill="var(--muted-foreground)" />
                {withText ? (
                  <text x={vx + 6} y={vy + 6} fontSize={9} fill="var(--muted-foreground)">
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
        <div className="h-full w-full animate-pulse rounded-md bg-muted/40" aria-label="loading" />
      );
    }
    if (!hasData && panel.type !== "table") {
      return (
        <div className="h-full flex flex-col items-center justify-center text-center gap-1">
          <p className="text-xs text-muted-foreground">No data in this window</p>
          <p className="text-[10px] text-muted-foreground/60">
            {keys.join(", ")} — check the scrape target and mapping
          </p>
        </div>
      );
    }

    switch (panel.type) {
      case "stat": {
        const stats = seriesStats(series?.[keys[0]]);
        const tone =
          (stats.last != null ? thresholdColor(stats.last, panel.thresholds) : null) ??
          chartSeries[0]?.color ??
          "primary";
        return (
          <div className="h-full flex flex-col justify-center">
            <div className={cn("text-4xl font-bold tabular-nums", PANEL_COLOR_TEXT[tone])}>
              {formatMetricValue(stats.last, unit)}
            </div>
            <div className="mt-2 flex items-center gap-3 text-[10px] text-muted-foreground tabular-nums">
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
        const colourAt = (position: number) =>
          PANEL_COLOR_HEX[thresholdColor(min + position * span, panel.thresholds) ?? base];
        const tone = (last != null ? thresholdColor(last, panel.thresholds) : null) ?? base;
        return (
          <SegmentedDial
            fraction={fraction}
            colourAt={colourAt}
            label={`${panel.title} ${formatMetricValue(last, unit)}`}
            className="mx-auto h-full max-w-full aspect-square"
          >
            <span className={cn("text-2xl font-bold tabular-nums leading-none", PANEL_COLOR_TEXT[tone])}>
              {formatMetricValue(last, unit)}
            </span>
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {formatMetricValue(min, unit)} – {formatMetricValue(max, unit)}
            </span>
          </SegmentedDial>
        );
      }

      case "table":
        return (
          <div className="h-full overflow-auto">
            <table className="w-full text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
                <tr className="border-b border-border/60">
                  <th className="text-left font-semibold py-1.5">Metric</th>
                  <th className="text-right font-semibold py-1.5">Last</th>
                  <th className="text-right font-semibold py-1.5">Avg</th>
                  <th className="text-right font-semibold py-1.5">Min</th>
                  <th className="text-right font-semibold py-1.5">Max</th>
                </tr>
              </thead>
              <tbody>
                {panel.series.map((s, i) => {
                  const stats = seriesStats(series?.[s.key]);
                  const rowUnit = panel.unit ?? mapping[s.key]?.unit;
                  return (
                    <tr key={s.key} className="border-b border-border/40 last:border-0">
                      <td className="py-1.5">
                        <span className="flex items-center gap-2">
                          <span
                            className="h-1.5 w-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: PANEL_COLOR_HEX[seriesColor(s.color, i)] }}
                          />
                          {seriesLabel(s, mapping)}
                        </span>
                      </td>
                      <td className="text-right tabular-nums font-medium">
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
            <BarChart data={rows} margin={{ top: 5, right: 4, bottom: 0, left: -12 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="time" {...axisProps} minTickGap={28} />
              <YAxis {...axisProps} domain={domain} tickFormatter={(v) => formatAxisValue(v, unit)} />
              <Tooltip content={<PanelTooltip unit={unit} />} cursor={{ fill: "var(--muted)", opacity: 0.3 }} />
              {panel.thresholds.map((t) => (
                <ReferenceLine
                  key={t.value}
                  y={t.value}
                  stroke={PANEL_COLOR_HEX[t.color]}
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
                  fill={PANEL_COLOR_HEX[s.color]}
                  radius={[2, 2, 0, 0]}
                  opacity={0.85}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        );

      case "area":
        return (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 5, right: 4, bottom: 0, left: -12 }}>
              <defs>
                {chartSeries.map((s) => (
                  <linearGradient key={s.key} id={`pg-${panel.id}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={PANEL_COLOR_HEX[s.color]} stopOpacity={0.35} />
                    <stop offset="95%" stopColor={PANEL_COLOR_HEX[s.color]} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="time" {...axisProps} minTickGap={28} />
              <YAxis {...axisProps} domain={domain} tickFormatter={(v) => formatAxisValue(v, unit)} />
              <Tooltip content={<PanelTooltip unit={unit} />} />
              {panel.thresholds.map((t) => (
                <ReferenceLine
                  key={t.value}
                  y={t.value}
                  stroke={PANEL_COLOR_HEX[t.color]}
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
                  stroke={PANEL_COLOR_HEX[s.color]}
                  strokeWidth={1.5}
                  fill={`url(#pg-${panel.id}-${s.key})`}
                  dot={false}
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
            <LineChart data={rows} margin={{ top: 5, right: 4, bottom: 0, left: -12 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="time" {...axisProps} minTickGap={28} />
              <YAxis {...axisProps} domain={domain} tickFormatter={(v) => formatAxisValue(v, unit)} />
              <Tooltip content={<PanelTooltip unit={unit} />} />
              {panel.thresholds.map((t) => (
                <ReferenceLine
                  key={t.value}
                  y={t.value}
                  stroke={PANEL_COLOR_HEX[t.color]}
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
                  stroke={PANEL_COLOR_HEX[s.color]}
                  strokeWidth={1.75}
                  dot={false}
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
  const chartHeight = Math.max(panel.layout.h * 22, 140);

  return (
    <Card className={cn("h-full flex flex-col", editing && "border-dashed border-primary/40")}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="text-sm font-semibold truncate flex items-center gap-2">
              {editing && <GripVertical className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />}
              {panel.title}
            </CardTitle>
            {panel.description && (
              <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{panel.description}</p>
            )}
          </div>
          {editing ? (
            <div className="flex items-center gap-0.5 shrink-0">
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => onMove?.(-1)}>
                <ChevronUp className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => onMove?.(1)}>
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onEdit}>
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-destructive hover:text-destructive"
                onClick={onRemove}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : (
            <Badge variant="outline" className="text-[10px] h-5 shrink-0 border-border/60 text-muted-foreground">
              {panel.type}
            </Badge>
          )}
        </div>
        {showLegend && (
          <div className="flex items-center gap-3 flex-wrap mt-1">
            {chartSeries.map((s) => (
              <span key={s.key} className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <span
                  className="h-1.5 w-1.5 rounded-full inline-block"
                  style={{ backgroundColor: PANEL_COLOR_HEX[s.color] }}
                />
                {s.label}
              </span>
            ))}
          </div>
        )}
      </CardHeader>
      <CardContent className="pt-0 flex-1" style={{ height: chartHeight }}>
        {body()}
      </CardContent>
    </Card>
  );
}
