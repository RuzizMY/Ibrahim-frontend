"use client";

// PLAN_12 D2 — the gauge: one number against a range someone declared.
//
// A gauge without a max is a gauge that invents its own scale, so the max is
// config, not inference: the panel says "set a maximum" rather than picking the
// largest value it happens to have seen and moving the needle every refresh.

import { cn } from "@/lib/utils";
import { formatValue, toNumber } from "@/lib/viz-format";
import type { PanelRenderProps } from "@/components/viz/panel-types";
import { PanelMessage, resolveMetric } from "./shared";

const THRESHOLD_COLOR = {
  ok: "var(--ok)",
  warning: "var(--warn)",
  critical: "var(--error)",
} as const;

export function GaugePanel({ dataset, config, height, compact }: PanelRenderProps) {
  const gauge = config.gauge ?? {};
  const metric = resolveMetric(dataset, gauge.metric);

  // The last row is the current one: a gauge shows where the number is now.
  const value =
    dataset && metric && dataset.rows.length > 0
      ? toNumber(dataset.rows[dataset.rows.length - 1]![metric.key])
      : null;

  if (!dataset) return <PanelMessage text="No data yet." height={height} />;
  if (!metric) return <PanelMessage text="Pick a metric for this gauge in the panel settings." height={height} />;
  if (value === null) return <PanelMessage text="The query returned no rows." height={height} />;

  const min = gauge.min ?? 0;
  const max = gauge.max;
  if (max === undefined || max <= min) {
    return <PanelMessage text="Set a maximum for this gauge — a gauge with no range has no scale." height={height} />;
  }

  const fraction = Math.max(0, Math.min((value - min) / (max - min), 1));
  // Highest crossed threshold wins; none crossed reads as the neutral primary —
  // a status tone only appears when a threshold says the value IS a status.
  const crossed = (gauge.thresholds ?? [])
    .filter((t) => value >= t.value)
    .sort((a, b) => b.value - a.value)[0];
  const stroke = crossed ? THRESHOLD_COLOR[crossed.color] : "var(--primary)";

  // Half-donut: a 180° arc, drawn as one stroked path with a dash offset.
  const radius = 52;
  const circumference = Math.PI * radius;
  const size = Math.max(Math.min(height - 40, 160), 90);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-1">
      <svg viewBox="0 0 120 70" style={{ width: size * 1.7, maxWidth: "100%", height: size * 0.72 }}>
        <path
          d={`M 8 62 A ${radius} ${radius} 0 0 1 112 62`}
          fill="none"
          stroke="var(--elev-3)"
          strokeWidth={10}
          strokeLinecap="round"
        />
        <path
          d={`M 8 62 A ${radius} ${radius} 0 0 1 112 62`}
          fill="none"
          stroke={stroke}
          strokeWidth={10}
          strokeLinecap="round"
          strokeDasharray={`${circumference * fraction} ${circumference}`}
          className="transition-[stroke-dasharray] duration-700 ease-out-expo"
        />
      </svg>
      <div className="-mt-4 flex flex-col items-center">
        <span className={cn("font-semibold tracking-tight tabular-nums text-foreground", compact ? "text-lg" : "text-2xl")}>
          {formatValue(value, { field: metric, override: config.format })}
        </span>
        <span className="text-[11px] text-fg-subtle">
          {crossed?.label ?? config.subtitle ?? metric.label}
        </span>
      </div>
      <div className="flex w-full max-w-[220px] justify-between px-2 tabular-nums text-[11px] text-fg-subtle">
        <span>{formatValue(min, { field: metric, override: config.format })}</span>
        <span>{formatValue(max, { field: metric, override: config.format })}</span>
      </div>
    </div>
  );
}
