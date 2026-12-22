"use client";

// PLAN_12 D2 — the KPI panel: one number, and what it is doing.
//
// The number is the LAST row of the result, not a client-side sum: a metric is
// aggregated by the planner (D0), so re-aggregating here would be a second
// answer to "what is revenue this month". The comparison is the row before it,
// which is why "vs previous" needs a query that returns a time series and says
// so plainly when it does not.

import { useMemo } from "react";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { chartLine } from "@/lib/chart-theme";
import { deltaPercent, formatDelta, formatValue, toNumber } from "@/lib/viz-format";
import type { PanelRenderProps } from "@/components/viz/panel-types";
import { PanelMessage, colorAt, resolveMetric } from "./shared";

export function KpiPanel({ dataset, config, height, compact }: PanelRenderProps) {
  const kpi = config.kpi ?? {};
  const metric = resolveMetric(dataset, kpi.metric);

  const series = useMemo(() => {
    if (!dataset || !metric) return [];
    return dataset.rows.map((row) => toNumber(row[metric.key]));
  }, [dataset, metric]);

  if (!dataset) return <PanelMessage text="No data yet." height={height} />;
  if (!metric) {
    return <PanelMessage text="This query returns no metric — pick one in the panel settings." height={height} />;
  }
  if (series.length === 0) return <PanelMessage text="The query returned no rows." height={height} />;

  const current = series[series.length - 1]!;
  const previous = series.length > 1 ? series[series.length - 2]! : null;
  const wantsCompare = (kpi.compareTo ?? "previous") === "previous";
  const delta = wantsCompare && previous !== null ? deltaPercent(current, previous) : null;
  // A drop in cost is good news; the panel is told which way is up rather than
  // assuming every metric wants to grow.
  const good = delta === null ? null : kpi.invertDelta ? delta < 0 : delta > 0;

  const target = kpi.target;
  const targetPct = target !== undefined && target !== 0 ? (current / target) * 100 : null;

  return (
    <div className="flex h-full flex-col justify-center gap-2" style={{ minHeight: Math.min(height, 96) }}>
      <p className="truncate text-[11px] text-fg-subtle">
        {config.subtitle || metric.label}
        {wantsCompare && previous === null && series.length === 1 && (
          <span className="ml-1 text-fg-subtle/80">· no earlier period to compare</span>
        )}
      </p>

      <div className="flex items-baseline gap-2">
        <span
          className={cn(
            "font-semibold tracking-tight tabular-nums text-foreground",
            compact ? "text-2xl" : "text-3xl",
          )}
        >
          {formatValue(current, { field: metric, override: config.format })}
        </span>
        {delta !== null && (
          <span
            className={cn(
              "flex items-center gap-0.5 text-xs font-medium tabular-nums",
              good === null ? "text-fg-subtle" : good ? "text-ok" : "text-error",
            )}
          >
            {delta > 0 ? <ArrowUp className="size-3" /> : delta < 0 ? <ArrowDown className="size-3" /> : <Minus className="size-3" />}
            {formatDelta(delta)}
          </span>
        )}
      </div>

      {target !== undefined && targetPct !== null && (
        <div className="space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-elev-3">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out-expo"
              style={{ width: `${Math.max(0, Math.min(targetPct, 100))}%` }}
            />
          </div>
          <p className="tabular-nums text-[11px] text-fg-subtle">
            {Math.round(targetPct)}% of target {formatValue(target, { field: metric, override: config.format })}
          </p>
        </div>
      )}

      {kpi.sparkline !== false && series.length > 2 && (
        <div style={{ height: Math.max(Math.min(height - 90, 60), 24) }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series.map((value, i) => ({ i, value }))} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
              <Area
                type="monotone"
                dataKey="value"
                stroke={colorAt(0, config.colors)}
                fill={colorAt(0, config.colors)}
                fillOpacity={0.15}
                {...chartLine}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
