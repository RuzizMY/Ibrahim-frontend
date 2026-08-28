"use client";

// Audience analytics for one application — visitors, pageviews, bounce, top
// pages, referrers, devices, geography.
//
// This is the edge/traffic view, not the infra view: /apps/[id]/metrics answers
// "how is the process doing", this answers "who is hitting it". The series come
// off the CI project the application wraps, so an application with no repository
// has nothing to show here.
//
// CLOUDFLARE C5 — when a domain of this app is bound to a Cloudflare zone, the
// same question has a second answer: Cloudflare counts requests our origin never
// sees, because it blocked or cached them. The source toggle exists for that
// delta, not to duplicate the chart — the two are different populations and are
// never merged into one series.

import { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BarChart2 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { AppTabs } from "@/components/apps/AppTabs";
import { AnalyticsCharts } from "@/components/cloudflare/AnalyticsCharts";
import { CloudflareMark } from "@/components/cloudflare/shared";
import { useAppDomains, useApplication } from "@/hooks/api/useApplications";
import {
  useAnalyticsDevices,
  useAnalyticsGeo,
  useAnalyticsPages,
  useAnalyticsReferrers,
  useAnalyticsSummary,
  useAnalyticsTimeseries,
} from "@/hooks/api/usePipelines";
import type { AnalyticsRange } from "@/lib/api/endpoints/pipelines";
import { cn } from "@/lib/utils";

const DEVICE_COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#a855f7"];

export default function ApplicationTrafficPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  const projectId = appQuery.data?.projectId ?? "";

  const [range, setRange] = useState<AnalyticsRange>("7d");
  const [metric, setMetric] = useState<"visitors" | "pageviews">("visitors");
  const [source, setSource] = useState<"origin" | "edge">("origin");

  // The first Cloudflare-published domain is the edge view's subject. A domain
  // the user pointed here manually has no zone binding, so it is not offered.
  const domainsQuery = useAppDomains(id);
  const edgeDomain = (domainsQuery.data?.items ?? []).find(
    (d) => d.provider === "cloudflare" && d.cloudAccountId && d.zoneId,
  );

  const summaryQ = useAnalyticsSummary(projectId, range);
  const seriesQ = useAnalyticsTimeseries(projectId, range);
  const pagesQ = useAnalyticsPages(projectId, range);
  const referrersQ = useAnalyticsReferrers(projectId, range);
  const devicesQ = useAnalyticsDevices(projectId, range);
  const geoQ = useAnalyticsGeo(projectId, range);

  const summary = summaryQ.data;
  const series = (seriesQ.data?.items ?? []) as { day: string; visitors: number; pageviews: number }[];
  const pages = (pagesQ.data?.items ?? []) as { path: string; visitors: number; bounce?: string | number }[];
  const referrers = (referrersQ.data?.items ?? []) as {
    source: string;
    visitors: number;
    share?: string | number;
  }[];
  const devices = (devicesQ.data?.items ?? []) as { name: string; value: number }[];
  const geo = (geoQ.data?.items ?? []) as { country: string; visitors: number }[];

  return (
    <div className="space-y-6 p-6">
      <Link
        href={`/apps/${id}`}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {appQuery.data?.name ?? "Application"}
      </Link>

      <AppTabs appId={id} />

      {edgeDomain && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-0.5 rounded-md bg-muted p-0.5">
            <button
              onClick={() => setSource("origin")}
              className={cn(
                "rounded px-2.5 py-1 text-xs transition-all",
                source === "origin" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              Origin
            </button>
            <button
              onClick={() => setSource("edge")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs transition-all",
                source === "edge" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              <CloudflareMark className="h-3 w-3" />
              Edge (Cloudflare)
            </button>
          </div>
          <span className="text-[11px] text-muted-foreground">
            {source === "edge"
              ? `Measured at Cloudflare for ${edgeDomain.domain} — includes bots and blocked requests the origin never saw.`
              : "Measured at the origin — only requests that reached the application."}
          </span>
        </div>
      )}

      {source === "edge" && edgeDomain ? (
        <AnalyticsCharts
          accountId={edgeDomain.cloudAccountId!}
          zoneId={edgeDomain.zoneId!}
          host={edgeDomain.domain}
        />
      ) : !projectId ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <BarChart2 className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-medium">No traffic data</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              This application is not connected to a repository, so no edge traffic is attributed to it.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex items-center justify-end">
            <div className="flex gap-0.5 rounded-md bg-muted p-0.5">
              {(["7d", "30d", "90d"] as const).map((r) => (
                <button
                  key={r}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs transition-all",
                    range === r ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
                  )}
                  onClick={() => setRange(r)}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {[
              { label: "Unique Visitors", value: summary?.visitors },
              { label: "Total Pageviews", value: summary?.pageviews },
              { label: "Bounce Rate", value: summary != null ? `${summary.bounce}%` : undefined },
            ].map((stat) => (
              <Card key={stat.label}>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                  <p className="mt-1 text-2xl font-bold tracking-tight">
                    {summaryQ.isLoading
                      ? "…"
                      : stat.value != null
                        ? typeof stat.value === "number"
                          ? stat.value.toLocaleString()
                          : stat.value
                        : "—"}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm">
                  {metric === "visitors" ? "Unique Visitors" : "Pageviews"}
                </CardTitle>
                <div className="flex gap-0.5 rounded-md bg-muted p-0.5">
                  {(["visitors", "pageviews"] as const).map((m) => (
                    <button
                      key={m}
                      className={cn(
                        "rounded px-2.5 py-1 text-xs capitalize transition-all",
                        metric === m ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
                      )}
                      onClick={() => setMetric(m)}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <QueryState
                isLoading={seriesQ.isLoading}
                isError={seriesQ.isError}
                error={seriesQ.error}
                isEmpty={series.length === 0}
                emptyIcon={BarChart2}
                emptyTitle="No analytics yet"
                onRetry={() => seriesQ.refetch()}
              >
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={series} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-border/40" />
                      <XAxis dataKey="day" tick={{ fontSize: 10 }} className="text-muted-foreground" />
                      <YAxis tick={{ fontSize: 10 }} className="text-muted-foreground" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "hsl(var(--card))",
                          border: "1px solid hsl(var(--border))",
                          borderRadius: "6px",
                          fontSize: "12px",
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey={metric}
                        stroke="hsl(var(--primary))"
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 4 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </QueryState>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Top Pages</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-border/50">
                  {pages.map((p) => (
                    <div key={p.path} className="flex items-center justify-between px-4 py-2.5">
                      <span className="flex-1 truncate font-mono text-xs text-muted-foreground">{p.path}</span>
                      <div className="ml-2 flex shrink-0 items-center gap-3">
                        <span className="text-xs font-medium">{p.visitors.toLocaleString()}</span>
                        {p.bounce != null && (
                          <span className="text-xs text-muted-foreground">
                            {typeof p.bounce === "number" ? `${p.bounce}%` : p.bounce}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                  {pages.length === 0 && (
                    <div className="px-4 py-6 text-center text-xs text-muted-foreground">No data</div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Referrers</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-border/50">
                  {referrers.map((r) => (
                    <div key={r.source} className="flex items-center justify-between px-4 py-2.5">
                      <span className="flex-1 truncate text-xs text-muted-foreground">{r.source}</span>
                      <div className="ml-2 flex shrink-0 items-center gap-3">
                        <span className="text-xs font-medium">{r.visitors.toLocaleString()}</span>
                        {r.share != null && (
                          <span className="text-xs text-muted-foreground">
                            {typeof r.share === "number" ? `${r.share}%` : r.share}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                  {referrers.length === 0 && (
                    <div className="px-4 py-6 text-center text-xs text-muted-foreground">No data</div>
                  )}
                </div>
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Devices</CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  {devices.length === 0 ? (
                    <div className="py-6 text-center text-xs text-muted-foreground">No data</div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <div className="h-20 w-20 shrink-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={devices} dataKey="value" cx="50%" cy="50%" innerRadius={22} outerRadius={38}>
                              {devices.map((_, idx) => (
                                <Cell key={idx} fill={DEVICE_COLORS[idx % DEVICE_COLORS.length]} />
                              ))}
                            </Pie>
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="space-y-1.5">
                        {devices.map((d, idx) => (
                          <div key={d.name} className="flex items-center gap-2 text-xs">
                            <div
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: DEVICE_COLORS[idx % DEVICE_COLORS.length] }}
                            />
                            <span className="text-muted-foreground">{d.name}</span>
                            <span className="ml-auto pl-3 font-medium">{d.value}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">By Country</CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  {geo.length === 0 ? (
                    <div className="py-6 text-center text-xs text-muted-foreground">No data</div>
                  ) : (
                    <div className="h-32">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={geo} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
                          <XAxis type="number" tick={{ fontSize: 9 }} />
                          <YAxis type="category" dataKey="country" tick={{ fontSize: 9 }} width={64} />
                          <Bar dataKey="visitors" fill="hsl(var(--primary))" radius={[0, 2, 2, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
