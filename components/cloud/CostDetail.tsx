"use client";

// The detail under a bill: the daily shape of the window, then every service as
// an expandable row whose inside is the same bill sliced by another dimension.
//
// Two rules run through the whole file:
//   · a number nobody can compare is not actionable, so every row carries its
//     share of the bill and its change against the previous window of equal
//     length; and
//   · what a provider cannot answer is SAID, never rendered as an empty chart —
//     "this provider has no dimension API" and "this cost nothing" look nothing
//     alike here.

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChevronDown, ChevronRight, Info, Loader2, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtMoney } from "@/components/cloud/shared";
import { Panel } from "@/components/ops";
import { chartAxis, chartBar, chartGrid, chartLegend, chartSeam, chartTooltip } from "@/lib/chart-theme";
import { useCloudCostBreakdown, useCloudCostCapabilities } from "@/hooks/api/useCloudAccounts";
import type {
  CloudCost,
  CloudCostBreakdown,
  CloudCostCapabilities,
  CostGranularity,
  CostGroupBy,
  CostGroupRow,
} from "@/lib/api/endpoints/cloud-accounts";

// Slot order is the CVD-safety mechanism (globals.css) — a series keeps its slot
// while the window is open, so expanding a row never repaints the chart above it.
const CHART_VARS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
];

export const DIMENSION_LABELS: Record<CostGroupBy, string> = {
  service: "Service",
  usage_type: "Usage type",
  region: "Region",
  instance_type: "Instance type",
  linked_account: "Account",
  record_type: "Charge type",
  operation: "Operation",
  purchase_type: "Purchase type",
  resource_group: "Resource group",
  resource: "Resource",
  tag: "Tag",
};

/** In a bill, up is the bad direction — so the arrow, not only the colour, says which way. */
function DeltaChip({ row, currency }: { row: CostGroupRow; currency: string }) {
  if (row.changePct == null) {
    // A line with no previous cost is NEW, which is a different fact from "flat".
    if (row.prevCost === 0) {
      return <span className="text-[11px] font-medium text-warn">new</span>;
    }
    return <span className="text-[11px] text-fg-subtle">—</span>;
  }
  const up = row.changePct > 0.5;
  const down = row.changePct < -0.5;
  const Icon = up ? TrendingUp : down ? TrendingDown : Minus;
  return (
    <span
      title={`was ${fmtMoney(row.prevCost ?? 0, currency)} in the previous window of equal length`}
      className={cn(
        "inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums",
        up ? "text-warn" : down ? "text-ok" : "text-fg-subtle",
      )}
    >
      <Icon className="size-3" />
      {row.changePct > 0 ? "+" : ""}
      {row.changePct.toFixed(0)}%
    </span>
  );
}

function ShareBar({ share, slot = 0 }: { share: number; slot?: number }) {
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-elev-3">
      <div
        className="h-full rounded-full"
        style={{ width: `${Math.max(1, share * 100)}%`, backgroundColor: CHART_VARS[slot % CHART_VARS.length] }}
      />
    </div>
  );
}

// ─── the shape of the window ─────────────────────────────────────────────────

/**
 * Daily cost, stacked by service. Bars rather than an area because a day's cost
 * is a bucket the provider closed, not a continuous reading between two points.
 */
export function CostTrendChart({ data }: { data: CloudCostBreakdown }) {
  const { rows, keys } = useMemo(() => {
    const totals = new Map<string, number>();
    for (const point of data.series) {
      for (const g of point.groups) totals.set(g.key, (totals.get(g.key) ?? 0) + g.cost);
    }
    // A 9th series is never a generated hue: past the palette everything folds
    // into one "Other" band rather than repeating a colour somebody just read.
    const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    const named = ranked.slice(0, CHART_VARS.length - 1).map(([key]) => key);
    const hasRest = ranked.length > named.length;
    const seriesKeys = hasRest ? [...named, "Other"] : named;
    const shaped = data.series.map((point) => {
      const row: Record<string, string | number> = { day: point.start.slice(5) };
      for (const key of seriesKeys) row[key] = 0;
      for (const g of point.groups) {
        const bucket = named.includes(g.key) ? g.key : "Other";
        if (bucket === "Other" && !hasRest) continue;
        row[bucket] = (Number(row[bucket]) || 0) + g.cost;
      }
      return row;
    });
    return { rows: shaped, keys: seriesKeys };
  }, [data]);

  if (rows.length < 2) return null;

  return (
    <Panel title="Daily cost" meta={`${data.period.from} → ${data.period.to}`}>
      <ResponsiveContainer width="100%" height={180}>
        <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
          <CartesianGrid {...chartGrid} />
          <XAxis dataKey="day" {...chartAxis} />
          <YAxis
            {...chartAxis}
            width={48}
            tickFormatter={(v: number) => fmtMoney(v, data.currency)}
          />
          <Tooltip
            {...chartTooltip}
            formatter={(value, name) => [fmtMoney(Number(value ?? 0), data.currency), String(name)]}
          />
          <Legend {...chartLegend} />
          {keys.map((key, i) => (
            <Bar
              key={key}
              dataKey={key}
              stackId="cost"
              fill={CHART_VARS[i % CHART_VARS.length]}
              // 2px of the card surface between stacked segments, so adjacent
              // bands stay separable without a border colour of their own.
              {...chartSeam}
              radius={i === keys.length - 1 ? chartBar.radius : 0}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </Panel>
  );
}

// ─── one service, opened ─────────────────────────────────────────────────────

function DrillPanel({
  accountId,
  service,
  period,
  capabilities,
}: {
  accountId: string;
  service: string;
  period: { from: string; to: string };
  capabilities: CloudCostCapabilities;
}) {
  // Only dimensions this provider can actually group by are offered; "service"
  // is excluded because we are already inside one.
  const dimensions = capabilities.dimensions.filter((d) => d !== "service" && d !== "tag");
  const [dimension, setDimension] = useState<CostGroupBy>(dimensions[0] ?? "usage_type");
  const query = useCloudCostBreakdown(
    accountId,
    { ...period, groupBy: dimension, service, granularity: "MONTHLY", limit: 15, compare: true },
    dimensions.length > 0,
  );

  if (dimensions.length === 0) {
    return (
      <div className="px-3 py-3 text-[11px] text-fg-subtle">
        {capabilities.provider} bills this service as a single line — there is no dimension underneath it.
      </div>
    );
  }

  return (
    <div className="space-y-2 border-t border-border bg-elev-2 px-3 py-3">
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-[11px] text-fg-subtle">Break down by</span>
        {dimensions.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={dimension === d}
            onClick={() => setDimension(d)}
            className={cn(
              "rounded-md px-2 py-0.5 text-[11px] transition-colors duration-200",
              dimension === d ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
            )}
          >
            {DIMENSION_LABELS[d]}
          </button>
        ))}
      </div>

      {query.isLoading ? (
        <div className="flex h-16 items-center justify-center text-fg-subtle">
          <Loader2 className="size-4 animate-spin" />
        </div>
      ) : query.isError || !query.data ? (
        <div className="text-[11px] text-warn">
          {query.error instanceof Error ? query.error.message : "Could not read this breakdown"}
        </div>
      ) : query.data.items.length === 0 ? (
        <div className="text-[11px] text-fg-subtle">
          No {DIMENSION_LABELS[dimension].toLowerCase()} detail was billed for {service} in this window.
        </div>
      ) : (
        <div className="space-y-1">
          {query.data.items.map((row, i) => (
            <div key={`${row.key}-${i}`} className="grid grid-cols-[1fr_5rem_4rem] items-center gap-2">
              <div className="min-w-0">
                <div className="truncate text-[11px] text-foreground" title={row.key}>
                  {row.key}
                </div>
                <ShareBar share={row.share} slot={i} />
              </div>
              <span className="text-right text-[11px] font-medium tabular-nums text-foreground">
                {fmtMoney(row.cost, query.data!.currency)}
              </span>
              <span className="text-right">
                <DeltaChip row={row} currency={query.data!.currency} />
              </span>
            </div>
          ))}
          {query.data.truncated && (
            <div className="pt-1 tabular-nums text-[11px] text-fg-subtle">
              + {query.data.truncated.count} smaller line items totalling{" "}
              {fmtMoney(query.data.truncated.cost, query.data.currency)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── the bill ────────────────────────────────────────────────────────────────

/**
 * Every service as a row that opens. Falls back to the flat summary list when
 * the provider has no breakdown API — the same rows the Cost tab always showed,
 * with a line saying why they do not open.
 */
export function ServiceBreakdown({
  accountId,
  period,
  summary,
}: {
  accountId: string;
  period: { from: string; to: string };
  summary: CloudCost;
}) {
  const caps = useCloudCostCapabilities(accountId);
  const capabilities = caps.data;
  const canBreakDown = capabilities?.breakdown === true;

  const byService = useCloudCostBreakdown(
    accountId,
    { ...period, groupBy: "service", granularity: "MONTHLY", limit: 40, compare: true },
    canBreakDown,
  );
  const daily = useCloudCostBreakdown(
    accountId,
    { ...period, groupBy: "service", granularity: "DAILY", limit: 12, compare: false },
    canBreakDown && (capabilities?.granularities.includes("DAILY") ?? false),
  );

  const [open, setOpen] = useState<string | null>(null);

  // The summary is what every account can answer; the breakdown adds share and
  // change to it. Deduped on service, the way the flat list always was.
  const fallbackRows: CostGroupRow[] = useMemo(() => {
    const sums = new Map<string, number>();
    for (const item of summary.items) sums.set(item.service, (sums.get(item.service) ?? 0) + item.cost);
    const total = [...sums.values()].reduce((s, v) => s + v, 0);
    return [...sums.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key, cost]) => ({ key, cost, share: total > 0 ? cost / total : 0, prevCost: null, changePct: null }));
  }, [summary.items]);

  const rows = byService.data?.items ?? fallbackRows;
  const currency = byService.data?.currency ?? summary.currency;
  const total = byService.data?.total ?? summary.total;
  const prevTotal = byService.data?.prevTotal ?? null;

  return (
    <div className="space-y-3">
      {daily.data && <CostTrendChart data={daily.data} />}

      <div className="overflow-hidden rounded-lg border border-border">
        <div className="grid grid-cols-[1fr_6rem_4rem_1.5rem] items-center gap-2 bg-elev-2 px-3 py-2 text-[11px] font-normal text-fg-subtle">
          <span>service</span>
          <span className="text-right">cost</span>
          <span className="text-right">vs prev</span>
          <span />
        </div>

        {byService.isLoading ? (
          <div className="flex h-20 items-center justify-center text-fg-subtle">
            <Loader2 className="size-4 animate-spin" />
          </div>
        ) : rows.length === 0 ? (
          <div className="px-3 py-4 text-center text-[11px] text-fg-subtle">
            No billed line items this period.
          </div>
        ) : (
          rows.map((row, i) => {
            const isOpen = open === row.key;
            return (
              <div key={`${row.key}-${i}`} className="border-t border-border">
                <button
                  type="button"
                  disabled={!canBreakDown}
                  onClick={() => setOpen(isOpen ? null : row.key)}
                  className={cn(
                    "grid w-full grid-cols-[1fr_6rem_4rem_1.5rem] items-center gap-2 px-3 py-2 text-left transition-colors duration-200",
                    canBreakDown ? "hover:bg-elev-3" : "cursor-default",
                    isOpen && "bg-elev-3",
                  )}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="truncate text-xs text-foreground" title={row.key}>
                      {row.key}
                    </div>
                    <div className="flex items-center gap-2">
                      <ShareBar share={row.share} slot={i} />
                      <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                        {(row.share * 100).toFixed(0)}%
                      </span>
                    </div>
                  </div>
                  <span className="text-right text-xs font-medium tabular-nums text-foreground">{fmtMoney(row.cost, currency)}</span>
                  <span className="text-right">
                    <DeltaChip row={row} currency={currency} />
                  </span>
                  {canBreakDown ? (
                    isOpen ? (
                      <ChevronDown className="size-3.5 text-fg-subtle" />
                    ) : (
                      <ChevronRight className="size-3.5 text-fg-subtle" />
                    )
                  ) : (
                    <span />
                  )}
                </button>
                {isOpen && capabilities && (
                  <DrillPanel
                    accountId={accountId}
                    service={row.key}
                    period={period}
                    capabilities={capabilities}
                  />
                )}
              </div>
            );
          })
        )}

        {byService.data?.truncated && (
          <div className="border-t border-border px-3 py-2 tabular-nums text-[11px] text-fg-subtle">
            + {byService.data.truncated.count} smaller services totalling{" "}
            {fmtMoney(byService.data.truncated.cost, currency)}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between rounded-lg border border-border bg-elev-2 px-3.5 py-3">
        <div>
          <div className="text-xs font-medium text-foreground">Total</div>
          {prevTotal != null && (
            <div className="tabular-nums text-[11px] text-fg-subtle">
              {fmtMoney(prevTotal, currency)} in the previous {periodLength(period)}
            </div>
          )}
        </div>
        <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{fmtMoney(total, currency)}</span>
      </div>

      {capabilities && !capabilities.breakdown && capabilities.reason && (
        <div className="flex items-start gap-1.5 rounded-md bg-elev-2 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-3 shrink-0 text-fg-subtle" />
          <span>
            These lines do not open: {capabilities.reason}. The totals above are what this provider reports.
          </span>
        </div>
      )}
    </div>
  );
}

/** "31 days" / "7 days" — what "the previous window" actually was. */
function periodLength(period: { from: string; to: string }): string {
  const days = Math.max(
    1,
    Math.round((Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000),
  );
  return days === 1 ? "day" : `${days} days`;
}

export type { CostGranularity };
