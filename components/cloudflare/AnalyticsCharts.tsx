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

import { useState } from "react";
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { useCloudflareAnalytics, useCloudflareThreats } from "@/hooks/api/useCloudflare";
import type {
  CfAnalyticsDimension,
  CfAnalyticsRange,
  CfZoneAnalytics,
} from "@/lib/api/endpoints/cloudflare";
import { ANALYTICS_RANGES } from "@/lib/api/endpoints/cloudflare";
import { cn } from "@/lib/utils";
import { AlertTriangle, BarChart2, Info } from "lucide-react";
import { CF_ACCENT, formatBytes, formatCount, formatRatio } from "./shared";

const DIMENSIONS: { id: CfAnalyticsDimension; label: string; description: string }[] = [
  { id: "time", label: "Over time", description: "Requests and bandwidth per bucket." },
  { id: "status", label: "Status codes", description: "What the edge answered with." },
  { id: "cache", label: "Cache", description: "How each request was served." },
  { id: "country", label: "Countries", description: "Where the traffic came from." },
  { id: "path", label: "Top paths", description: "Most requested paths." },
  { id: "host", label: "Hosts", description: "Hostnames under this zone." },
  { id: "referer", label: "Referrers", description: "Where visitors arrived from." },
];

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
    if (code >= 500) return "text-destructive";
    if (code >= 400) return "text-amber-500";
    if (code >= 300) return "text-muted-foreground";
    return "text-emerald-500";
  }
  if (dimension === "cache") {
    if (["hit", "stale", "updating", "revalidated"].includes(key.toLowerCase())) return "text-emerald-500";
    if (key.toLowerCase() === "miss") return "text-amber-500";
    return "text-muted-foreground";
  }
  return "text-foreground";
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-bold tracking-tight">{value}</p>
        {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

/** Everything the server had to change about the question before answering it. */
function WindowNotices({ data }: { data: CfZoneAnalytics }) {
  const notices: { icon: typeof Info; text: string; tone: string }[] = [];

  if (data.clamped) {
    notices.push({
      icon: AlertTriangle,
      tone: "text-amber-500 border-amber-500/30 bg-amber-500/8",
      text: `${data.clamped.plan} keeps ${data.clamped.retentionDays} days of analytics, so ${data.clamped.requested} is not available — showing ${data.clamped.granted}.`,
    });
  }
  if (data.granularityClamped) {
    notices.push({
      icon: Info,
      tone: "text-muted-foreground border-border/60 bg-muted/20",
      text: "1-minute buckets are an Enterprise feature on this dataset — showing hourly buckets.",
    });
  }
  if (data.sampled) {
    notices.push({
      icon: Info,
      tone: "text-muted-foreground border-border/60 bg-muted/20",
      text: `Cloudflare sampled this window at 1 in ${Math.round(data.sampleInterval ?? 1)}. These counts are estimates scaled back up, not exact totals.`,
    });
  }

  if (notices.length === 0) return null;
  return (
    <div className="space-y-2">
      {notices.map((n) => (
        <div
          key={n.text}
          className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-xs", n.tone)}
        >
          <n.icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{n.text}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * `host` narrows every number to one hostname inside the zone — that is how the
 * same panel serves both `/cloudflare/[zoneId]` (whole zone) and an application's
 * edge traffic (C5), instead of a second near-identical chart screen.
 */
export function AnalyticsCharts({
  accountId,
  zoneId,
  host,
}: {
  accountId: string;
  zoneId: string;
  host?: string;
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
    <div className="space-y-6">
      {/* ── Range ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-0.5 rounded-md bg-muted p-0.5">
          {ANALYTICS_RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={cn(
                "rounded px-2.5 py-1 text-xs transition-all",
                range === r ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              {r}
            </button>
          ))}
        </div>
        {data && (
          <span className="text-[11px] text-muted-foreground">
            {new Date(data.since).toLocaleString()} → {new Date(data.until).toLocaleString()}
          </span>
        )}
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {data && (
          <div className="space-y-6">
            <WindowNotices data={data} />

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Tile label="Requests" value={formatCount(data.summary.requests)} />
              <Tile label="Data served" value={formatBytes(data.summary.bytes)} />
              <Tile
                label="Cache hit ratio"
                value={formatRatio(data.summary.cacheHitRatio)}
                hint={`${formatCount(data.summary.uncachedRequests)} reached the origin`}
              />
              <Tile
                label="Threats blocked"
                value={
                  threats.isError ? "—" : threats.data ? formatCount(threats.data.total) : "…"
                }
                hint={threats.isError ? "needs Analytics on firewall events" : undefined}
              />
            </div>

            {/* ── Dimension ── */}
            <div className="flex flex-wrap gap-0.5 rounded-md bg-muted p-0.5 w-fit">
              {dimensions.map((d) => (
                <button
                  key={d.id}
                  onClick={() => setDimension(d.id)}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs transition-all",
                    dimension === d.id
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground",
                  )}
                >
                  {d.label}
                </button>
              ))}
            </div>

            <Card>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm">{active.label}</CardTitle>
                    <CardDescription className="text-xs">{active.description}</CardDescription>
                  </div>
                  {dimension === "time" && (
                    <div className="flex gap-0.5 rounded-md bg-muted p-0.5">
                      {(["requests", "bytes"] as const).map((m) => (
                        <button
                          key={m}
                          onClick={() => setMetric(m)}
                          className={cn(
                            "rounded px-2.5 py-1 text-xs capitalize transition-all",
                            metric === m
                              ? "bg-background text-foreground shadow-sm"
                              : "text-muted-foreground",
                          )}
                        >
                          {m === "bytes" ? "bandwidth" : "requests"}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {dimension === "time" ? (
                  <TimeSeries data={data} metric={metric} />
                ) : (
                  <Breakdown data={data} />
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </QueryState>
    </div>
  );
}

function TimeSeries({ data, metric }: { data: CfZoneAnalytics; metric: "requests" | "bytes" }) {
  const points = (data.series ?? []).map((p) => ({
    ...p,
    label: bucketLabel(p.ts, data.granularity),
  }));

  if (points.length === 0) {
    return (
      <div className="py-12 text-center">
        <BarChart2 className="mx-auto h-7 w-7 text-muted-foreground" />
        <p className="mt-2 text-sm">No traffic in this window.</p>
      </div>
    );
  }

  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 5, right: 12, bottom: 5, left: 0 }}>
          <defs>
            <linearGradient id="cf-traffic" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CF_ACCENT} stopOpacity={0.35} />
              <stop offset="100%" stopColor={CF_ACCENT} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" className="stroke-border/40" />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={24} />
          <YAxis
            tick={{ fontSize: 10 }}
            width={52}
            tickFormatter={(v: number) => (metric === "bytes" ? formatBytes(v) : formatCount(v))}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "hsl(var(--card))",
              border: "1px solid hsl(var(--border))",
              borderRadius: "6px",
              fontSize: "12px",
            }}
            formatter={(v) => {
              const n = typeof v === "number" ? v : Number(v ?? 0);
              return [
                metric === "bytes" ? formatBytes(n) : formatCount(n),
                metric === "bytes" ? "bandwidth" : "requests",
              ];
            }}
          />
          <Area
            type="monotone"
            dataKey={metric}
            stroke={CF_ACCENT}
            strokeWidth={2}
            fill="url(#cf-traffic)"
          />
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
      <div className="py-10 text-center">
        <Info className="mx-auto h-7 w-7 text-muted-foreground" />
        <p className="mt-2 text-sm">This breakdown is not available for this zone.</p>
        <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
          {data.breakdownUnavailable}
        </p>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="py-12 text-center">
        <BarChart2 className="mx-auto h-7 w-7 text-muted-foreground" />
        <p className="mt-2 text-sm">Nothing in this window.</p>
      </div>
    );
  }

  const top = rows[0]?.requests || 1;

  return (
    <div className="space-y-1">
      {rows.map((row) => (
        <div key={row.key} className="flex items-center gap-3 py-1.5">
          <div className="relative min-w-0 flex-1">
            <div
              className="absolute inset-y-0 left-0 rounded-sm"
              style={{ width: `${(row.requests / top) * 100}%`, background: `${CF_ACCENT}1f` }}
            />
            <span
              className={cn(
                "relative truncate px-2 py-1 text-xs",
                data.dimension === "path" || data.dimension === "host" ? "font-mono" : "",
                bucketTone(data.dimension, row.key),
              )}
            >
              {row.label}
            </span>
          </div>
          <span className="shrink-0 text-xs font-medium">{formatCount(row.requests)}</span>
          <span className="w-12 shrink-0 text-right text-[11px] text-muted-foreground">
            {(row.share * 100).toFixed(1)}%
          </span>
        </div>
      ))}
      {data.truncated && (
        <p className="pt-2 text-[11px] text-muted-foreground">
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
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Last 24 hours</CardTitle>
            <CardDescription>
              {host ? `${host} — measured` : "Measured"} at Cloudflare&apos;s edge, not at the
              origin.
            </CardDescription>
          </div>
          {data?.sampled && (
            <Badge variant="outline" className="border-border/60 text-muted-foreground">
              sampled 1 in {Math.round(data.sampleInterval ?? 1)}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          onRetry={() => query.refetch()}
        >
          {data && (
            <>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="Requests" value={formatCount(data.summary.requests)} />
                <Stat label="Data served" value={formatBytes(data.summary.bytes)} />
                <Stat label="Cache hit" value={formatRatio(data.summary.cacheHitRatio)} />
                <Stat
                  label="Threats"
                  value={threats.isError ? "—" : threats.data ? formatCount(threats.data.total) : "…"}
                />
              </dl>
              {(data.series?.length ?? 0) > 0 && (
                <div className="mt-4 h-20">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.series ?? []} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                      <defs>
                        <linearGradient id="cf-spark" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={CF_ACCENT} stopOpacity={0.35} />
                          <stop offset="100%" stopColor={CF_ACCENT} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <Area
                        type="monotone"
                        dataKey="requests"
                        stroke={CF_ACCENT}
                        strokeWidth={1.5}
                        fill="url(#cf-spark)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </>
          )}
        </QueryState>
      </CardContent>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold tracking-tight">{value}</dd>
    </div>
  );
}
