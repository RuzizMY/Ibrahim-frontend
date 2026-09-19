"use client";

// Edge traffic for one zone (CLOUDFLARE.md C3).
//
// Cloudflare's numbers are not our numbers: they are sampled, their retention and
// their granularity depend on the plan, and a range picker that ignores that asks
// for windows the API cannot answer. So the server resolves the window and says
// what it actually served — this panel's job is to *show* that, not to bury it.
// Three notices below (clamped range, hourly fallback, sampling) exist for that.
//
// One dimension is fetched at a time on purpose. Each read is a GraphQL query and
// Cloudflare meters those far harder than the REST API, so a screen that fanned
// out six charts at once would exhaust the account's budget on one page load.

import { useState, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState, FilterChips, Frame, KpiRow, KpiTile, Meta, Panel, Pill } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { useCloudflareAnalytics, useCloudflareThreats } from "@/hooks/api/useCloudflare";
import type {
  CfAnalyticsDimension,
  CfAnalyticsRange,
  CfZoneAnalytics,
} from "@/lib/api/endpoints/cloudflare";
import { ANALYTICS_RANGES } from "@/lib/api/endpoints/cloudflare";
import { areaStops, chartAxis, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";
import { cn } from "@/lib/utils";
import { AlertTriangle, BarChart2, Info } from "lucide-react";
import { INLINE_CHIPS, Notice, formatBytes, formatCount, formatRatio } from "./shared";

const DIMENSIONS: { id: CfAnalyticsDimension; label: string; description: string }[] = [
  { id: "time", label: "Over time", description: "Requests and bandwidth per bucket." },
  { id: "status", label: "Status codes", description: "What the edge answered with." },
  { id: "cache", label: "Cache", description: "How each request was served." },
  { id: "country", label: "Countries", description: "Where the traffic came from." },
  { id: "path", label: "Top paths", description: "Most requested paths." },
  { id: "host", label: "Hosts", description: "Hostnames under this zone." },
  { id: "referer", label: "Referrers", description: "Where visitors arrived from." },
];

/** Traffic is not a state — the series draws in the brand teal (STYLING_WEB.md §6). */
const SERIES = "var(--primary)";

/** Buckets are instants; the label depends on how wide each one is. */
function bucketLabel(ts: string, granularity: CfZoneAnalytics["granularity"]): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  if (granularity === "day") return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/** Status and cache values carry meaning; the rest are just keys. */
function bucketTone(dimension: CfAnalyticsDimension, key: string): string {
  if (dimension === "status") {
    const code = Number(key);
    if (code >= 500) return "text-error";
    if (code >= 400) return "text-warn";
    if (code >= 300) return "text-muted-foreground";
    return "text-ok";
  }
  if (dimension === "cache") {
    if (["hit", "stale", "updating", "revalidated"].includes(key.toLowerCase())) return "text-ok";
    if (key.toLowerCase() === "miss") return "text-warn";
    return "text-muted-foreground";
  }
  return "text-foreground";
}

/** Everything the server had to change about the question before answering it. */
function WindowNotices({ data }: { data: CfZoneAnalytics }) {
  const notices: { icon: ReactNode; text: string; tone: "warn" | "neutral" }[] = [];

  if (data.clamped) {
    notices.push({
      icon: <AlertTriangle />,
      tone: "warn",
      text: `${data.clamped.plan} keeps ${data.clamped.retentionDays} days of analytics, so ${data.clamped.requested} is not available — showing ${data.clamped.granted}.`,
    });
  }
  if (data.granularityClamped) {
    notices.push({
      icon: <Info />,
      tone: "neutral",
      text: "1-minute buckets are an Enterprise feature on this dataset — showing hourly buckets.",
    });
  }
  if (data.sampled) {
    notices.push({
      icon: <Info />,
      tone: "neutral",
      text: `Cloudflare sampled this window at 1 in ${Math.round(data.sampleInterval ?? 1)}. These counts are estimates scaled back up, not exact totals.`,
    });
  }

  if (notices.length === 0) return null;
  return (
    <div className="space-y-2">
      {notices.map((n) => (
        <Notice key={n.text} tone={n.tone} icon={n.icon}>
          {n.text}
        </Notice>
      ))}
    </div>
  );
}

/**
 * `host` narrows every number to one hostname inside the zone — that is how the
 * same panel serves both `/cloudflare/[zoneId]` (whole zone) and an application's
 * edge traffic (C5), instead of a second near-identical chart screen.
 *
 * `crumbs` is the frame's breadcrumb; callers that know the workspace and zone
 * pass it, everyone else gets a sensible default.
 */
export function AnalyticsCharts({
  accountId,
  zoneId,
  host,
  crumbs,
}: {
  accountId: string;
  zoneId: string;
  host?: string;
  crumbs?: ReactNode[];
}) {
  const [range, setRange] = useState<CfAnalyticsRange>("24h");
  const [dimension, setDimension] = useState<CfAnalyticsDimension>("time");
  const [metric, setMetric] = useState<"requests" | "bytes">("requests");

  const query = useCloudflareAnalytics(accountId, zoneId, { range, dimension, host });
  // The threats tile is its own read: firewall analytics sits behind a different
  // permission, so a token without it must lose one tile, not the whole screen.
  const threats = useCloudflareThreats(accountId, zoneId, { range, host });

  const data = query.data;
  // Breaking one hostname down "by host" is a single bar — drop the dimension
  // rather than shipping a chart that can only ever say one thing.
  const dimensions = host ? DIMENSIONS.filter((d) => d.id !== "host") : DIMENSIONS;
  const active = dimensions.find((d) => d.id === dimension) ?? dimensions[0]!;

  return (
    <Frame
      crumbs={crumbs ?? ["cloudflare", host ?? "zone", "edge analytics"]}
      right={
        data ? (
          <Meta
            className="hidden md:inline"
            parts={[`${new Date(data.since).toLocaleString()} → ${new Date(data.until).toLocaleString()}`]}
          />
        ) : undefined
      }
    >
      {/* ── Range ── */}
      <FilterChips
        options={ANALYTICS_RANGES.map((r) => ({ value: r, label: r }))}
        value={range}
        onChange={setRange}
        className={INLINE_CHIPS}
      />

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {data && (
          <div className="space-y-3">
            <WindowNotices data={data} />

            <KpiRow>
              <KpiTile label="Requests" value={formatCount(data.summary.requests)} />
              <KpiTile label="Data served" value={formatBytes(data.summary.bytes)} />
              <KpiTile
                label="Cache hit ratio"
                value={formatRatio(data.summary.cacheHitRatio)}
                hint={`${formatCount(data.summary.uncachedRequests)} reached the origin`}
              />
              <KpiTile
                label="Threats blocked"
                status={threats.data && threats.data.total > 0 ? "warn" : undefined}
                value={threats.isError ? "—" : threats.data ? formatCount(threats.data.total) : "…"}
                hint={threats.isError ? "needs Analytics on firewall events" : undefined}
              />
            </KpiRow>

            {/* ── Dimension ── */}
            <FilterChips
              options={dimensions.map((d) => ({ value: d.id, label: d.label }))}
              value={dimension}
              onChange={setDimension}
              className={INLINE_CHIPS}
            />

            <Panel
              title={active.label}
              meta={
                dimension === "time" ? (
                  <span className="inline-flex gap-1">
                    {(["requests", "bytes"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMetric(m)}
                        className={cn(
                          "rounded-md px-2 py-0.5 text-[11px] transition-colors duration-200",
                          metric === m ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                        )}
                      >
                        {m === "bytes" ? "bandwidth" : "requests"}
                      </button>
                    ))}
                  </span>
                ) : (
                  active.description
                )
              }
            >
              {dimension === "time" ? (
                <TimeSeries data={data} metric={metric} />
              ) : (
                <Breakdown data={data} />
              )}
            </Panel>
          </div>
        )}
      </QueryState>
    </Frame>
  );
}

function TimeSeries({ data, metric }: { data: CfZoneAnalytics; metric: "requests" | "bytes" }) {
  const points = (data.series ?? []).map((p) => ({
    ...p,
    label: bucketLabel(p.ts, data.granularity),
  }));

  if (points.length === 0) {
    return <EmptyState icon={<BarChart2 />} title="No traffic in this window" className="py-10" />;
  }

  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 5, right: 12, bottom: 5, left: 0 }}>
          <defs>
            <linearGradient id="cf-traffic" x1="0" y1="0" x2="0" y2="1">
              {areaStops(SERIES).map((s) => (
                <stop key={s.offset} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
              ))}
            </linearGradient>
          </defs>
          <CartesianGrid {...chartGrid} />
          <XAxis dataKey="label" {...chartAxis} minTickGap={24} />
          <YAxis
            {...chartAxis}
            width={52}
            tickFormatter={(v: number) => (metric === "bytes" ? formatBytes(v) : formatCount(v))}
          />
          <Tooltip
            {...chartTooltip}
            formatter={(v) => {
              const n = typeof v === "number" ? v : Number(v ?? 0);
              return [
                metric === "bytes" ? formatBytes(n) : formatCount(n),
                metric === "bytes" ? "bandwidth" : "requests",
              ];
            }}
          />
          <Area type="monotone" dataKey={metric} stroke={SERIES} fill="url(#cf-traffic)" {...chartLine} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * A leaderboard, not a pie: paths and countries have long tails, and the share
 * bar reads against the *window total* — including rows Cloudflare did not
 * return — so the shares deliberately do not add up to 100%.
 */
function Breakdown({ data }: { data: CfZoneAnalytics }) {
  const rows = data.breakdown ?? [];

  // Cloudflare refused this grouping — the tiles above are still this window's
  // real numbers, so say what is missing rather than drawing an empty chart.
  if (data.breakdownUnavailable) {
    return (
      <EmptyState
        icon={<Info />}
        title="This breakdown is not available for this zone"
        description={data.breakdownUnavailable}
        className="py-10"
      />
    );
  }

  if (rows.length === 0) {
    return <EmptyState icon={<BarChart2 />} title="Nothing in this window" className="py-10" />;
  }

  const top = rows[0]?.requests || 1;

  return (
    <div className="space-y-0.5">
      {rows.map((row) => (
        <div key={row.key} className="flex h-8 items-center gap-3 text-xs">
          <div className="relative min-w-0 flex-1">
            <div
              className="absolute inset-y-0 left-0 rounded-sm bg-elev-3 transition-[width] duration-700 ease-out-expo"
              style={{ width: `${(row.requests / top) * 100}%` }}
            />
            <span className={cn("relative block truncate px-2 py-1", bucketTone(data.dimension, row.key))}>
              {row.label}
            </span>
          </div>
          <span className="shrink-0 tabular-nums text-foreground">{formatCount(row.requests)}</span>
          <span className="w-12 shrink-0 text-right tabular-nums text-[11px] text-fg-subtle">
            {(row.share * 100).toFixed(1)}%
          </span>
        </div>
      ))}
      {data.truncated && (
        <p className="pt-2 text-[11px] text-fg-subtle">
          Top {rows.length} only — Cloudflare has a longer tail than this.
        </p>
      )}
    </div>
  );
}

/**
 * Headline tiles for the zone Overview tab: the same 24h read the Analytics tab
 * opens with, so switching to it is free.
 */
export function ZoneTrafficTiles({
  accountId,
  zoneId,
  host,
}: {
  accountId: string;
  zoneId: string;
  host?: string;
}) {
  const query = useCloudflareAnalytics(accountId, zoneId, { range: "24h", dimension: "time", host });
  const threats = useCloudflareThreats(accountId, zoneId, { range: "24h", host });
  const data = query.data;

  return (
    <Panel
      title="Last 24 hours"
      meta={
        data?.sampled ? (
          <Pill className="text-[11px]">sampled 1 in {Math.round(data.sampleInterval ?? 1)}</Pill>
        ) : (
          `${host ? `${host} · ` : ""}measured at the edge, not the origin`
        )
      }
    >
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {data && (
          <>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Requests" value={formatCount(data.summary.requests)} />
              <Stat label="Data served" value={formatBytes(data.summary.bytes)} />
              <Stat label="Cache hit" value={formatRatio(data.summary.cacheHitRatio)} />
              <Stat
                label="Threats"
                value={threats.isError ? "—" : threats.data ? formatCount(threats.data.total) : "…"}
              />
            </dl>
            {(data.series?.length ?? 0) > 0 && (
              <div className="mt-3 h-20">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.series ?? []} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="cf-spark" x1="0" y1="0" x2="0" y2="1">
                        {areaStops(SERIES).map((s) => (
                          <stop key={s.offset} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
                        ))}
                      </linearGradient>
                    </defs>
                    <Tooltip {...chartTooltip} />
                    <Area
                      type="monotone"
                      dataKey="requests"
                      stroke={SERIES}
                      fill="url(#cf-spark)"
                      {...chartLine}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </>
        )}
      </QueryState>
    </Panel>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] text-fg-subtle">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-foreground">{value}</dd>
    </div>
  );
}
