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
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  sourceClass,
  statusClass,
  type RangeOption,
} from "@/lib/api-catalog";
import type { EndpointOverlayDetail } from "@/lib/api/endpoints/api-catalog";
import { Activity, Gauge } from "lucide-react";

/**
 * Validated against the six data-viz checks in both modes (OKLCH band, chroma
 * floor, protan/deutan ΔE, normal-vision ΔE, contrast vs surface).
 */
const SERIES = {
  requests: { color: "#0284c7", label: "Requests" },
  errors: { color: "#e11d48", label: "Errors" },
  latency: { color: "#8b5cf6", label: "p95 latency" },
} as const;

const axisProps = {
  stroke: "var(--muted-foreground)",
  fontSize: 11,
  tickLine: false,
  axisLine: false,
} as const;

const gridProps = { strokeDasharray: "3 3", stroke: "var(--border)", vertical: false } as const;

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
    <div className="rounded-md border border-border/60 bg-card px-3 py-2 shadow-md">
      <p className="mb-1 text-xs text-muted-foreground">{label}</p>
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-2 text-xs">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: SERIES[r.key].color }}
          />
          <span className="text-muted-foreground">{SERIES[r.key].label}</span>
          <span className="ml-auto font-medium text-foreground">
            {r.value == null ? "no data" : unit === "ms" ? formatMs(r.value) : r.value.toLocaleString()}
          </span>
        </div>
      ))}
    </div>
  );
}

function Legend({ keys }: { keys: (keyof typeof SERIES)[] }) {
  return (
    <div className="flex items-center gap-4">
      {keys.map((key) => (
        <div key={key} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: SERIES[key].color }} />
          <span className="text-xs text-muted-foreground">{SERIES[key].label}</span>
        </div>
      ))}
    </div>
  );
}

function StatTile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "warn" | "bad";
}) {
  return (
    <div className="rounded-md border border-border/60 bg-muted/30 px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-xl font-semibold tabular-nums text-foreground",
          tone === "bad" && "text-destructive",
          tone === "warn" && "text-amber-500",
        )}
      >
        {value}
      </p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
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
              <stop offset="5%" stopColor={SERIES[key].color} stopOpacity={0.35} />
              <stop offset="95%" stopColor={SERIES[key].color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid {...gridProps} />
        <XAxis dataKey="time" {...axisProps} minTickGap={28} />
        <YAxis
          {...axisProps}
          width={52}
          tickFormatter={(v: number) => (unit === "ms" ? formatMs(v) : v.toLocaleString())}
        />
        <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ stroke: "var(--border)" }} />
        {keys.map((key) => (
          <Area
            key={key}
            type="monotone"
            dataKey={key}
            name={SERIES[key].label}
            stroke={SERIES[key].color}
            strokeWidth={2}
            fill={`url(#cat-${id}-${key})`}
            dot={false}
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
          <Badge variant="outline" className={sourceClass(metrics.source)}>
            {SOURCE_LABEL[metrics.source]}
          </Badge>
          {isFetching && <span className="text-xs text-muted-foreground">refreshing…</span>}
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
        <div className="flex flex-col items-center gap-3 rounded-md border border-dashed border-border/60 py-12 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-muted">
            <Activity className="h-5 w-5 text-muted-foreground" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">No metrics for this operation</p>
            <p className="max-w-md text-sm text-muted-foreground">
              Link this API to a monitored service, or deploy the same method and path as an endpoint,
              and its live latency and error rate appear here.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Volume" value={volume.value} hint={volume.unit} />
            <StatTile
              label="Error rate"
              value={formatPercent(metrics.errorRate)}
              tone={
                metrics.errorRate != null && metrics.errorRate >= 5
                  ? "bad"
                  : metrics.errorRate != null && metrics.errorRate >= 1
                    ? "warn"
                    : undefined
              }
            />
            <StatTile
              label="Latency p95"
              value={formatMs(metrics.latencyMs?.p95)}
              hint={
                metrics.latencyMs
                  ? `p50 ${formatMs(metrics.latencyMs.p50)} · p99 ${formatMs(metrics.latencyMs.p99)}`
                  : undefined
              }
            />
            <StatTile
              label="Coverage"
              value={formatPercent(metrics.availability, 1)}
              hint="sampling windows with traffic"
            />
          </div>

          <Card>
            <CardHeader className="flex-row items-center justify-between gap-3 space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">
                Traffic{metrics.requests == null ? " (avg req/s)" : ""}
              </CardTitle>
              <Legend keys={["requests", "errors"]} />
            </CardHeader>
            <CardContent>
              {hasTraffic ? (
                <TrendChart rows={rows} keys={["requests", "errors"]} unit="" />
              ) : (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  No traffic samples in this window.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">p95 latency</CardTitle>
            </CardHeader>
            <CardContent>
              {hasLatency ? (
                <TrendChart rows={rows} keys={["latency"]} unit="ms" />
              ) : (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  No latency samples in this window.
                </p>
              )}
            </CardContent>
          </Card>

          {statusCodes.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Response codes</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {statusCodes.map((s) => (
                  <div
                    key={s.status}
                    className="flex items-center gap-2 rounded-md border border-border/60 px-2.5 py-1.5"
                  >
                    <Badge variant="outline" className={statusClass(String(s.status))}>
                      {s.status}
                    </Badge>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {s.count.toLocaleString()}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/** Compact one-line overlay for a list row — no chart, just the headline numbers. */
export function MetricsInline({ metrics }: { metrics: EndpointOverlayDetail["metrics"] }) {
  if (metrics.source === "none") {
    return <span className="text-xs text-muted-foreground">{DASH}</span>;
  }
  const volume = formatVolume(metrics);
  return (
    <span className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
      <span className="inline-flex items-center gap-1">
        <Gauge className="h-3 w-3" />
        {formatMs(metrics.latencyMs?.p95)}
      </span>
      <span
        className={cn(metrics.errorRate != null && metrics.errorRate >= 1 && "text-amber-500")}
      >
        {formatPercent(metrics.errorRate, 1)} err
      </span>
      <span>{volume.value}</span>
    </span>
  );
}
