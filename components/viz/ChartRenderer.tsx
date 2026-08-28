"use client";

import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Funnel,
  FunnelChart,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import { getDataset } from "@/lib/mock-viz";
import { GraphRenderer } from "@/components/viz/GraphRenderer";
import type { ChartType, CompareMode, GraphMapping, VizDataset } from "@/lib/viz-types";
import { AlertCircle } from "lucide-react";

// Slot order is the CVD-safety mechanism (see globals.css) — assigned by the
// metric's position in the dataset, so a filtered view never repaints survivors.
const CHART_VARS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
];

const TOOLTIP_STYLE = {
  contentStyle: {
    backgroundColor: "var(--card)",
    borderColor: "var(--border)",
    borderRadius: "8px",
    fontSize: "12px",
  },
  itemStyle: { color: "var(--foreground)" },
  labelStyle: { color: "var(--muted-foreground)" },
} as const;

const AXIS_PROPS = {
  stroke: "var(--muted-foreground)",
  fontSize: 11,
  tickLine: false,
  axisLine: false,
} as const;

export function seriesColor(dataset: VizDataset, key: string): string {
  const metrics = dataset.fields.filter((f) => f.kind === "metric");
  const idx = metrics.findIndex((f) => f.key === key);
  return CHART_VARS[Math.max(idx, 0) % CHART_VARS.length];
}

export function fieldLabel(dataset: VizDataset, key: string): string {
  return dataset.fields.find((f) => f.key === key)?.label ?? key;
}

interface ChartRendererProps {
  type: ChartType;
  datasetId: string;
  xKey: string;
  seriesKeys: string[];
  compare?: CompareMode;
  height?: number;
  compact?: boolean;
  /** Overrides datasetId lookup — used for custom-query (ephemeral) datasets. */
  dataset?: VizDataset;
  /** Required when type === "graph". */
  graph?: GraphMapping;
}

export function ChartRenderer({
  type,
  datasetId,
  xKey,
  seriesKeys,
  compare = "overlay",
  height = 300,
  compact = false,
  dataset: datasetOverride,
  graph,
}: ChartRendererProps) {
  const dataset = datasetOverride ?? getDataset(datasetId);
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const visibleKeys = seriesKeys.filter((k) => !hidden.has(k));

  const rows = useMemo(() => {
    if (!dataset) return [];
    if (compare !== "normalized") return dataset.rows;
    // Each series scaled to % of its own max so different magnitudes compare.
    const maxes: Record<string, number> = {};
    for (const key of seriesKeys) {
      maxes[key] = Math.max(...dataset.rows.map((r) => Number(r[key]) || 0), 1);
    }
    return dataset.rows.map((r) => {
      const out: Record<string, string | number> = { [xKey]: r[xKey] };
      for (const key of seriesKeys) {
        out[key] = Math.round(((Number(r[key]) || 0) / maxes[key]) * 100);
      }
      return out;
    });
  }, [dataset, compare, seriesKeys, xKey]);

  if (!dataset) {
    return <VizMessage text="Dataset not found." />;
  }
  if (type === "graph") {
    if (!graph?.sourceKey || !graph?.targetKey) {
      return <VizMessage text="Pick source and target columns for the graph." />;
    }
    return <GraphRenderer dataset={dataset} mapping={graph} height={height} compact={compact} />;
  }
  if (seriesKeys.length === 0) {
    return <VizMessage text="Select at least one metric." />;
  }
  if (type === "scatter" && seriesKeys.length < 2) {
    return <VizMessage text="Scatter needs two metrics — one per axis." />;
  }

  const multiSeries = seriesKeys.length > 1;
  const showLegend =
    multiSeries && !["pie", "donut", "treemap", "funnel", "radial", "heatmap", "scatter"].includes(type);

  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const body =
    compare === "side-by-side" && multiSeries && isCartesian(type) ? (
      <div className={cn("grid gap-4", seriesKeys.length > 2 ? "md:grid-cols-3" : "md:grid-cols-2")}>
        {visibleKeys.map((key) => (
          <div key={key} className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: seriesColor(dataset, key) }} />
              {fieldLabel(dataset, key)}
            </div>
            <div style={{ height: Math.max(height - 60, 140) }}>
              <CartesianBody
                type={type}
                rows={rows}
                dataset={dataset}
                xKey={xKey}
                keys={[key]}
                syncId={`viz-${datasetId}-${xKey}`}
                normalized={false}
              />
            </div>
          </div>
        ))}
      </div>
    ) : (
      <div style={{ height }}>{renderChart(type, rows, dataset, xKey, visibleKeys, compare === "normalized")}</div>
    );

  return (
    <div className="w-full space-y-3">
      {body}
      {showLegend && !compact && (
        <div className="flex flex-wrap items-center gap-2">
          {seriesKeys.map((key) => {
            const off = hidden.has(key);
            return (
              <button
                key={key}
                onClick={() => toggle(key)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs transition-colors",
                  off ? "text-muted-foreground/50 line-through" : "text-foreground hover:bg-muted"
                )}
              >
                <span
                  className={cn("h-2 w-2 rounded-full shrink-0", off && "opacity-30")}
                  style={{ backgroundColor: seriesColor(dataset, key) }}
                />
                {fieldLabel(dataset, key)}
                {compare === "normalized" && <span className="text-muted-foreground">% of max</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── Chart bodies ───────────────────────────────────────────────────────────

function isCartesian(type: ChartType) {
  return ["line", "area", "bar", "stacked-bar"].includes(type);
}

function renderChart(
  type: ChartType,
  rows: Record<string, string | number>[],
  dataset: VizDataset,
  xKey: string,
  keys: string[],
  normalized: boolean
) {
  switch (type) {
    case "line":
    case "area":
    case "bar":
    case "stacked-bar":
      return (
        <CartesianBody type={type} rows={rows} dataset={dataset} xKey={xKey} keys={keys} normalized={normalized} />
      );
    case "pie":
    case "donut":
      return <PieBody rows={rows} dataset={dataset} xKey={xKey} valueKey={keys[0]} donut={type === "donut"} />;
    case "scatter":
      return <ScatterBody rows={rows} dataset={dataset} xKey={xKey} keys={keys} />;
    case "radar":
      return <RadarBody rows={rows} dataset={dataset} xKey={xKey} keys={keys} />;
    case "radial":
      return <RadialBody rows={rows} dataset={dataset} xKey={xKey} valueKey={keys[0]} />;
    case "treemap":
      return <TreemapBody rows={rows} xKey={xKey} valueKey={keys[0]} />;
    case "funnel":
      return <FunnelBody rows={rows} dataset={dataset} xKey={xKey} valueKey={keys[0]} />;
    case "heatmap":
      return <HeatmapBody rows={rows} dataset={dataset} xKey={xKey} keys={keys} />;
    case "graph":
      // Handled by GraphRenderer before this switch is reached.
      return null;
  }
}

function CartesianBody({
  type,
  rows,
  dataset,
  xKey,
  keys,
  syncId,
  normalized,
}: {
  type: ChartType;
  rows: Record<string, string | number>[];
  dataset: VizDataset;
  xKey: string;
  keys: string[];
  syncId?: string;
  normalized: boolean;
}) {
  const margin = { top: 5, right: 5, bottom: 5, left: 0 };
  const grid = <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />;
  const xAxis = <XAxis dataKey={xKey} {...AXIS_PROPS} />;
  const yAxis = <YAxis {...AXIS_PROPS} domain={normalized ? [0, 100] : undefined} unit={normalized ? "%" : undefined} />;
  const tooltip = <Tooltip {...TOOLTIP_STYLE} cursor={{ fill: "var(--muted)", opacity: 0.4 }} />;
  const nameOf = (k: string) => fieldLabel(dataset, k);

  if (type === "line") {
    return (
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={margin} syncId={syncId}>
          {grid}
          {xAxis}
          {yAxis}
          {tooltip}
          {keys.map((k) => (
            <Line
              key={k}
              type="monotone"
              dataKey={k}
              name={nameOf(k)}
              stroke={seriesColor(dataset, k)}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  }

  if (type === "area") {
    return (
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={margin} syncId={syncId}>
          {grid}
          {xAxis}
          {yAxis}
          {tooltip}
          {keys.map((k) => (
            <Area
              key={k}
              type="monotone"
              dataKey={k}
              name={nameOf(k)}
              stroke={seriesColor(dataset, k)}
              fill={seriesColor(dataset, k)}
              fillOpacity={0.15}
              strokeWidth={2}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    );
  }

  const stacked = type === "stacked-bar";
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} margin={margin} syncId={syncId} barGap={2}>
        {grid}
        {xAxis}
        {yAxis}
        {tooltip}
        {keys.map((k, i) => (
          <Bar
            key={k}
            dataKey={k}
            name={nameOf(k)}
            stackId={stacked ? "stack" : undefined}
            fill={seriesColor(dataset, k)}
            maxBarSize={32}
            // 2px surface gap between stacked segments / adjacent bars
            stroke="var(--card)"
            strokeWidth={stacked ? 1 : 0}
            radius={!stacked || i === keys.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

function PieBody({
  rows,
  dataset,
  xKey,
  valueKey,
  donut,
}: {
  rows: Record<string, string | number>[];
  dataset: VizDataset;
  xKey: string;
  valueKey: string;
  donut: boolean;
}) {
  const data = rows.map((r) => ({ name: String(r[xKey]), value: Number(r[valueKey]) || 0 }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Tooltip {...TOOLTIP_STYLE} />
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius={donut ? "55%" : 0}
          outerRadius="85%"
          paddingAngle={2}
          stroke="var(--card)"
          strokeWidth={2}
          label={({ name, percent }) => `${name} ${Math.round((percent ?? 0) * 100)}%`}
          labelLine={{ stroke: "var(--border)" }}
        >
          {data.map((_, i) => (
            <Cell key={i} fill={CHART_VARS[i % CHART_VARS.length]} />
          ))}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  );
}

function ScatterBody({
  rows,
  dataset,
  xKey,
  keys,
}: {
  rows: Record<string, string | number>[];
  dataset: VizDataset;
  xKey: string;
  keys: string[];
}) {
  // Metric-vs-metric: first key = X, second = Y, optional third = bubble size.
  const [xMetric, yMetric, zMetric] = keys;
  const data = rows.map((r) => ({
    name: String(r[xKey]),
    x: Number(r[xMetric]) || 0,
    y: Number(r[yMetric]) || 0,
    z: zMetric ? Number(r[zMetric]) || 0 : 1,
  }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ScatterChart margin={{ top: 10, right: 10, bottom: 5, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis type="number" dataKey="x" name={fieldLabel(dataset, xMetric)} {...AXIS_PROPS} />
        <YAxis type="number" dataKey="y" name={fieldLabel(dataset, yMetric)} {...AXIS_PROPS} />
        {zMetric && <ZAxis type="number" dataKey="z" range={[60, 400]} name={fieldLabel(dataset, zMetric)} />}
        <Tooltip
          {...TOOLTIP_STYLE}
          cursor={{ strokeDasharray: "3 3", stroke: "var(--muted-foreground)" }}
          formatter={(value, name) => [String(value), String(name)]}
          labelFormatter={() => ""}
        />
        <Scatter data={data} fill="var(--chart-1)" fillOpacity={0.8} stroke="var(--card)" strokeWidth={2}>
          <LabelList dataKey="name" position="top" style={{ fontSize: 10, fill: "var(--muted-foreground)" }} />
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  );
}

function RadarBody({
  rows,
  dataset,
  xKey,
  keys,
}: {
  rows: Record<string, string | number>[];
  dataset: VizDataset;
  xKey: string;
  keys: string[];
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <RadarChart data={rows} outerRadius="75%">
        <PolarGrid stroke="var(--border)" />
        <PolarAngleAxis dataKey={xKey} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
        <PolarRadiusAxis tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} stroke="var(--border)" />
        <Tooltip {...TOOLTIP_STYLE} />
        {keys.map((k) => (
          <Radar
            key={k}
            dataKey={k}
            name={fieldLabel(dataset, k)}
            stroke={seriesColor(dataset, k)}
            fill={seriesColor(dataset, k)}
            fillOpacity={0.12}
            strokeWidth={2}
          />
        ))}
      </RadarChart>
    </ResponsiveContainer>
  );
}

function RadialBody({
  rows,
  dataset,
  xKey,
  valueKey,
}: {
  rows: Record<string, string | number>[];
  dataset: VizDataset;
  xKey: string;
  valueKey: string;
}) {
  const data = rows.map((r, i) => ({
    name: String(r[xKey]),
    value: Number(r[valueKey]) || 0,
    fill: CHART_VARS[i % CHART_VARS.length],
  }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <RadialBarChart data={data} innerRadius="20%" outerRadius="90%" startAngle={90} endAngle={-270}>
        <Tooltip {...TOOLTIP_STYLE} />
        <RadialBar
          dataKey="value"
          background={{ fill: "var(--muted)" }}
          cornerRadius={4}
          label={{ position: "insideStart", fill: "var(--foreground)", fontSize: 10 }}
        />
      </RadialBarChart>
    </ResponsiveContainer>
  );
}

interface TreemapCellProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  index?: number;
}

function TreemapCell({ x = 0, y = 0, width = 0, height = 0, name, index = 0 }: TreemapCellProps) {
  const showLabel = width > 70 && height > 28;
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={4}
        fill={CHART_VARS[index % CHART_VARS.length]}
        fillOpacity={0.85}
        stroke="var(--card)"
        strokeWidth={2}
      />
      {showLabel && (
        <text x={x + 8} y={y + 18} fill="var(--primary-foreground)" fontSize={11} fontWeight={500}>
          {name}
        </text>
      )}
    </g>
  );
}

function TreemapBody({
  rows,
  xKey,
  valueKey,
}: {
  rows: Record<string, string | number>[];
  xKey: string;
  valueKey: string;
}) {
  const data = rows.map((r) => ({ name: String(r[xKey]), size: Number(r[valueKey]) || 0 }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <Treemap data={data} dataKey="size" nameKey="name" content={<TreemapCell />}>
        <Tooltip {...TOOLTIP_STYLE} />
      </Treemap>
    </ResponsiveContainer>
  );
}

function FunnelBody({
  rows,
  dataset,
  xKey,
  valueKey,
}: {
  rows: Record<string, string | number>[];
  dataset: VizDataset;
  xKey: string;
  valueKey: string;
}) {
  // Ordinal ramp: one hue, deeper mix per stage — magnitude, not identity.
  const n = rows.length;
  const data = rows.map((r, i) => ({
    name: String(r[xKey]),
    value: Number(r[valueKey]) || 0,
    fill: `color-mix(in oklab, var(--chart-1) ${Math.round(45 + (i / Math.max(n - 1, 1)) * 55)}%, var(--card))`,
  }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <FunnelChart>
        <Tooltip {...TOOLTIP_STYLE} />
        <Funnel dataKey="value" data={data} isAnimationActive={false} stroke="var(--card)" strokeWidth={2}>
          <LabelList position="right" dataKey="name" style={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
          <LabelList position="center" dataKey="value" style={{ fontSize: 11, fill: "var(--primary-foreground)", fontWeight: 600 }} />
        </Funnel>
      </FunnelChart>
    </ResponsiveContainer>
  );
}

function HeatmapBody({
  rows,
  dataset,
  xKey,
  keys,
}: {
  rows: Record<string, string | number>[];
  dataset: VizDataset;
  xKey: string;
  keys: string[];
}) {
  const max = Math.max(...rows.flatMap((r) => keys.map((k) => Number(r[k]) || 0)), 1);
  return (
    <div className="h-full w-full overflow-auto">
      <div
        className="grid gap-0.5 text-xs min-w-[480px]"
        style={{ gridTemplateColumns: `minmax(120px, auto) repeat(${keys.length}, 1fr)` }}
      >
        <div />
        {keys.map((k) => (
          <div key={k} className="px-1 py-1 text-center text-muted-foreground">
            {fieldLabel(dataset, k)}
          </div>
        ))}
        {rows.map((r, ri) => (
          <div key={ri} className="contents">
            <div className="truncate py-1.5 pr-2 text-muted-foreground">{String(r[xKey])}</div>
            {keys.map((k) => {
              const v = Number(r[k]) || 0;
              const pct = Math.round((v / max) * 100);
              return (
                <div
                  key={k}
                  title={`${String(r[xKey])} · ${fieldLabel(dataset, k)}: ${v}`}
                  className={cn(
                    "flex items-center justify-center rounded-sm py-1.5 tabular-nums transition-colors",
                    pct > 55 ? "text-primary-foreground" : "text-foreground"
                  )}
                  // Sequential: one hue, light→dark with magnitude
                  style={{ backgroundColor: `color-mix(in oklab, var(--chart-1) ${pct}%, var(--card))` }}
                >
                  {v}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function VizMessage({ text }: { text: string }) {
  return (
    <div className="flex h-full min-h-40 w-full flex-col items-center justify-center gap-2 text-muted-foreground">
      <AlertCircle className="h-6 w-6" />
      <p className="text-sm">{text}</p>
    </div>
  );
}
