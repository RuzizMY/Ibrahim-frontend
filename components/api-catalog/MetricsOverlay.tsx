"use client";

// PLAN_4 §20 overlay: the live operational view attached to a documented
// operation. Volume, error rate, latency and coverage come from whichever source
// the backend resolved (self-hosted request metrics, or the linked monitored
// service's scraped route metrics).
//
// Two charts, never one: requests and errors share a unit, p95 does not — a
// second y-axis would be a lie about their relative size.

import { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState, KpiRow, KpiTile, Panel, StatusPill, type Status } from "@/components/ops";
import { httpStatusTone } from "@/components/api/method";
import { areaStops, chartAxis, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  DASH,
  RANGE_OPTIONS,
  SOURCE_LABEL,
  formatMs,
  formatPercent,
  formatSeriesTime,
  formatVolume,
  type RangeOption,
} from "@/lib/api-catalog";
import type { EndpointOverlayDetail } from "@/lib/api/endpoints/api-catalog";
import { Activity, Gauge } from "lucide-react";

/**
 * Requests are the brand line; errors ARE a status, so they take the error
 * token. Latency sits alone on its own chart, so it takes the brand line too.
 */
const SERIES = {
  requests: { color: "var(--primary)", label: "Requests" },
  errors: { color: "var(--error)", label: "Errors" },
  latency: { color: "var(--primary)", label: "p95 latency" },
} as const;

/** Where the numbers came from: self-hosted ok, a linked service info, nothing neutral. */
const SOURCE_TONE: Record<EndpointOverlayDetail["metrics"]["source"], Status> = {
  deployed: "ok",
  service: "info",
  none: "neutral",
};

interface TooltipRow {
  key: keyof typeof SERIES;
  value: number | null;
}

function ChartTooltip({
  active,
  payload,
  label,
  unit,
}: {
  active?: boolean;
  payload?: { dataKey?: string | number; value?: number | null }[];
  label?: string;
  unit?: "ms" | "";
}) {
  if (!active || !payload?.length) return null;
  const rows: TooltipRow[] = payload
    .map((p) => ({ key: p.dataKey as keyof typeof SERIES, value: p.value ?? null }))
    .filter((r) => r.key in SERIES);
  return (
    <div className="rounded-md border border-border bg-card px-2 py-1.5">
      <p className="mb-1 text-[11px] tabular-nums text-fg-subtle">{label}</p>
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-2 text-xs">
          <span
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: SERIES[r.key].color }}
          />
          <span className="text-muted-foreground">{SERIES[r.key].label}</span>
          <span className="ml-auto font-medium tabular-nums text-foreground">
            {r.value == null ? "no data" : unit === "ms" ? formatMs(r.value) : r.value.toLocaleString()}
          </span>
        </div>
      ))}
    </div>
  );
}

function Legend({ keys }: { keys: (keyof typeof SERIES)[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {keys.map((key) => (
        <div key={key} className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full" style={{ backgroundColor: SERIES[key].color }} />
          <span className="text-[11px] text-fg-subtle">{SERIES[key].label}</span>
        </div>
      ))}
    </div>
  );
}

interface ChartRow {
  time: string;
  requests: number | null;
  errors: number | null;
  latency: number | null;
}

function TrendChart({
  rows,
  keys,
  unit,
  height = 150,
}: {
  rows: ChartRow[];
  keys: (keyof typeof SERIES)[];
  unit?: "ms" | "";
  height?: number;
}) {
  const id = keys.join("-");
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={rows} margin={{ top: 4, right: 6, bottom: 0, left: -14 }}>
        <defs>
          {keys.map((key) => (
            <linearGradient key={key} id={`cat-${id}-${key}`} x1="0" y1="0" x2="0" y2="1">
              {areaStops(SERIES[key].color).map((st) => (
                <stop key={st.offset} offset={st.offset} stopColor={st.color} stopOpacity={st.opacity} />
              ))}
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid {...chartGrid} />
        <XAxis dataKey="time" {...chartAxis} minTickGap={28} />
        <YAxis
          {...chartAxis}
          width={52}
          tickFormatter={(v: number) => (unit === "ms" ? formatMs(v) : v.toLocaleString())}
        />
        <Tooltip content={<ChartTooltip unit={unit} />} cursor={chartTooltip.cursor} />
        {keys.map((key) => (
          <Area
            key={key}
            type="monotone"
            dataKey={key}
            name={SERIES[key].label}
            {...chartLine}
            stroke={SERIES[key].color}
            fill={`url(#cat-${id}-${key})`}
            // a null bucket is missing coverage, not a measured zero — leave the gap
            connectNulls={false}
            isAnimationActive={false}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

interface Props {
  detail: EndpointOverlayDetail;
  range: RangeOption;
  onRangeChange: (range: RangeOption) => void;
  isFetching?: boolean;
}

export function MetricsOverlay({ detail, range, onRangeChange, isFetching }: Props) {
  const { metrics, series, statusCodes } = detail;
  const volume = formatVolume(metrics);

  const rows: ChartRow[] = useMemo(
    () =>
      series.map((p) => ({
        time: formatSeriesTime(p.time, range),
        requests: p.value,
        errors: p.errors,
        latency: p.p95,
      })),
    [series, range],
  );

  const hasTraffic = rows.some((r) => r.requests != null || r.errors != null);
  const hasLatency = rows.some((r) => r.latency != null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <StatusPill status={SOURCE_TONE[metrics.source]}>
            {SOURCE_LABEL[metrics.source]}
          </StatusPill>
          {isFetching && <span className="text-[11px] text-fg-subtle">refreshing…</span>}
        </div>
        <Select value={range} onValueChange={(v) => onRangeChange((v as RangeOption) ?? "24h")}>
          <SelectTrigger className="h-8 w-28 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RANGE_OPTIONS.map((r) => (
              <SelectItem key={r} value={r}>
                Last {r}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {metrics.source === "none" ? (
        <EmptyState
          icon={<Activity />}
          title="No metrics for this operation"
          description="Link this API to a monitored service, or deploy the same method and path as an endpoint, and its live latency and error rate appear here."
        />
      ) : (
        <>
          <KpiRow>
            <KpiTile label="Volume" value={volume.value} hint={volume.unit} />
            <KpiTile
              label="Error rate"
              value={formatPercent(metrics.errorRate)}
              status={
                metrics.errorRate != null && metrics.errorRate >= 5
                  ? "error"
                  : metrics.errorRate != null && metrics.errorRate >= 1
                    ? "warn"
                    : undefined
              }
            />
            <KpiTile
              label="Latency p95"
              value={formatMs(metrics.latencyMs?.p95)}
              hint={
                metrics.latencyMs
                  ? `p50 ${formatMs(metrics.latencyMs.p50)} · p99 ${formatMs(metrics.latencyMs.p99)}`
                  : undefined
              }
            />
            <KpiTile
              label="Coverage"
              value={formatPercent(metrics.availability, 1)}
              hint="sampling windows with traffic"
            />
          </KpiRow>

          <Panel
            title={`Traffic${metrics.requests == null ? " (avg req/s)" : ""}`}
            meta={<Legend keys={["requests", "errors"]} />}
          >
              {hasTraffic ? (
                <TrendChart rows={rows} keys={["requests", "errors"]} unit="" />
              ) : (
                <p className="py-10 text-center text-xs text-fg-subtle">
                  No traffic samples in this window.
                </p>
              )}
          </Panel>

          <Panel title="p95 latency">
              {hasLatency ? (
                <TrendChart rows={rows} keys={["latency"]} unit="ms" />
              ) : (
                <p className="py-10 text-center text-xs text-fg-subtle">
                  No latency samples in this window.
                </p>
              )}
          </Panel>

          {statusCodes.length > 0 && (
            <Panel title="Response codes" className="[&>div:last-child]:flex [&>div:last-child]:flex-wrap [&>div:last-child]:gap-2">
                {statusCodes.map((s) => (
                  <div
                    key={s.status}
                    className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5"
                  >
                    <StatusPill status={httpStatusTone(s.status)} className="tabular-nums">
                      {s.status}
                    </StatusPill>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {s.count.toLocaleString()}
                    </span>
                  </div>
                ))}
            </Panel>
          )}
        </>
      )}
    </div>
  );
}

/** Compact one-line overlay for a list row — no chart, just the headline numbers. */
export function MetricsInline({ metrics }: { metrics: EndpointOverlayDetail["metrics"] }) {
  if (metrics.source === "none") {
    return <span className="text-xs text-fg-subtle">{DASH}</span>;
  }
  const volume = formatVolume(metrics);
  return (
    <span className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
      <span className="inline-flex items-center gap-1">
        <Gauge className="size-3" />
        {formatMs(metrics.latencyMs?.p95)}
      </span>
      <span
        className={cn(metrics.errorRate != null && metrics.errorRate >= 1 && "text-warn")}
      >
        {formatPercent(metrics.errorRate, 1)} err
      </span>
      <span>{volume.value}</span>
    </span>
  );
}
