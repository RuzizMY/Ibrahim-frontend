"use client";

// docs/CI.md — one small chart: the window as bars or a line, and the previous
// window of equal length as a dashed line over it. Point i of both series covers
// the same offset into its window (the backend buckets from each window's start),
// so the dashed line is a real comparison, not a decoration.

import { format } from "date-fns";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { HelpCircle } from "lucide-react";
import { chartAxis, chartBar, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";
import type { CiSeriesPoint } from "@/lib/api/endpoints/ci";

export function CompareChart({
  title,
  help,
  headline,
  series,
  previous,
  value,
  kind,
  color,
  bucketMs,
  formatValue,
}: {
  title: string;
  help: string;
  headline?: React.ReactNode;
  series: CiSeriesPoint[];
  previous: CiSeriesPoint[];
  value: (p: CiSeriesPoint) => number | null;
  kind: "bar" | "line";
  color: string;
  bucketMs: number;
  formatValue: (v: number) => string;
}) {
  const data = series.map((p, i) => ({
    t: p.t,
    cur: value(p),
    prev: previous[i] ? value(previous[i]!) : null,
  }));
  const label = (t: string) => format(new Date(t), bucketMs >= 86_400_000 ? "MMM d" : "MMM d HH:mm");
  return (
    <div className="surface-highlight flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-1.5 font-semibold text-foreground">
          {title}
          <HelpCircle className="size-3.5 text-muted-foreground" aria-label={help}>
            <title>{help}</title>
          </HelpCircle>
        </span>
        {headline && <span className="tabular-nums text-xs text-muted-foreground">{headline}</span>}
      </div>
      <div className="h-36">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
            <CartesianGrid {...chartGrid} />
            <XAxis dataKey="t" {...chartAxis} tickFormatter={label} minTickGap={28} />
            <YAxis {...chartAxis} width={48} tickFormatter={(v: number) => formatValue(v)} allowDecimals={false} />
            <Tooltip
              {...chartTooltip}
              labelFormatter={(t) => label(String(t))}
              formatter={(v, name) => [v == null ? "—" : formatValue(Number(v)), name === "prev" ? "Previous period" : "This period"]}
            />
            {kind === "bar" ? (
              <Bar dataKey="cur" fill={color} {...chartBar} maxBarSize={14} />
            ) : (
              <Line dataKey="cur" stroke={color} {...chartLine} connectNulls type="monotone" />
            )}
            <Line
              dataKey="prev"
              stroke="var(--muted-foreground)"
              strokeDasharray="4 3"
              strokeWidth={1}
              dot={false}
              connectNulls
              type="monotone"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
