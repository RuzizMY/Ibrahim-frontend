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
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState, Eyebrow, FilterChips, Frame, KpiRow, KpiTile, Meta, Panel } from "@/components/ops";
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
import { useAuthStore } from "@/lib/auth-store";
import { barFill, chartAxis, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";

/** Categorical series colours (`--chart-1..8`, CVD-validated) — devices are not a status. */
const DEVICE_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-5)"];

export default function ApplicationTrafficPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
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

  const devicesTotal = devices.reduce((n, d) => n + d.value, 0);
  const crumbs = [workspace?.slug ?? "workspace", "apps", appQuery.data?.name ?? "application", "traffic"];

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <Link
        href={`/apps/${id}`}
        className="inline-flex items-center gap-1.5 text-xs text-fg-subtle transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" />
        {appQuery.data?.name ?? "Application"}
      </Link>

      <AppTabs appId={id} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>{appQuery.data?.name ?? "application"} · traffic</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Traffic</h1>
          {edgeDomain && (
            <p className="mt-1 text-[13px] text-muted-foreground">
              {source === "edge"
                ? `Measured at Cloudflare for ${edgeDomain.domain} — includes bots and blocked requests the origin never saw.`
                : "Measured at the origin — only requests that reached the application."}
            </p>
          )}
        </div>
        {edgeDomain && (
          <FilterChips
            className="border-b-0 p-0 sm:p-0"
            options={[
              { value: "origin" as const, label: "Origin" },
              {
                value: "edge" as const,
                label: (
                  <>
                    <CloudflareMark className="size-3" />
                    Edge (Cloudflare)
                  </>
                ),
              },
            ]}
            value={source}
            onChange={setSource}
          />
        )}
      </div>

      {source === "edge" && edgeDomain ? (
        <AnalyticsCharts
          accountId={edgeDomain.cloudAccountId!}
          zoneId={edgeDomain.zoneId!}
          host={edgeDomain.domain}
          crumbs={crumbs}
        />
      ) : !projectId ? (
        <Frame crumbs={crumbs}>
          <EmptyState
            icon={<BarChart2 />}
            title="No traffic data"
            description="This application is not connected to a repository, so no edge traffic is attributed to it."
          />
        </Frame>
      ) : (
        <Frame crumbs={crumbs} right={<Meta parts={["origin", `last ${range}`]} />} bodyClassName="space-y-0 p-0 sm:p-0">
          <FilterChips
            options={(["7d", "30d", "90d"] as const).map((r) => ({ value: r, label: r }))}
            value={range}
            onChange={setRange}
          />

          <div className="space-y-3 p-3 sm:p-4">
            <KpiRow className="md:grid-cols-3">
              {[
                { label: "Unique Visitors", value: summary?.visitors },
                { label: "Total Pageviews", value: summary?.pageviews },
                { label: "Bounce Rate", value: summary != null ? summary.bounce : undefined, unit: "%" },
              ].map((stat) => (
                <KpiTile
                  key={stat.label}
                  status="neutral"
                  label={stat.label}
                  value={
                    summaryQ.isLoading
                      ? "…"
                      : stat.value != null
                        ? typeof stat.value === "number"
                          ? stat.value.toLocaleString()
                          : stat.value
                        : "—"
                  }
                  unit={!summaryQ.isLoading && stat.value != null ? stat.unit : undefined}
                />
              ))}
            </KpiRow>

            <Panel
              title={metric === "visitors" ? "Unique Visitors" : "Pageviews"}
              meta={
                <FilterChips
                  className="border-b-0 p-0 sm:p-0"
                  options={[
                    { value: "visitors" as const, label: "Visitors" },
                    { value: "pageviews" as const, label: "Pageviews" },
                  ]}
                  value={metric}
                  onChange={setMetric}
                />
              }
            >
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
                      <CartesianGrid {...chartGrid} />
                      <XAxis dataKey="day" {...chartAxis} />
                      <YAxis {...chartAxis} />
                      <Tooltip {...chartTooltip} />
                      <Line type="monotone" dataKey={metric} {...chartLine} stroke="var(--primary)" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </QueryState>
            </Panel>

            <div className="grid gap-3 lg:grid-cols-3">
              <Panel title="Top Pages" meta="visitors · bounce">
                <RankList
                  rows={pages.map((p) => ({
                    key: p.path,
                    name: p.path,
                    value: p.visitors.toLocaleString(),
                    extra: p.bounce != null ? (typeof p.bounce === "number" ? `${p.bounce}%` : p.bounce) : null,
                  }))}
                />
              </Panel>

              <Panel title="Referrers" meta="visitors · share">
                <RankList
                  rows={referrers.map((r) => ({
                    key: r.source,
                    name: r.source,
                    value: r.visitors.toLocaleString(),
                    extra: r.share != null ? (typeof r.share === "number" ? `${r.share}%` : r.share) : null,
                  }))}
                />
              </Panel>

              <div className="space-y-3">
                <Panel title="Devices">
                  {devices.length === 0 ? (
                    <NoData />
                  ) : (
                    // a stacked bar + dot legend in place of a donut (the StatusMix
                    // shape, with categorical colours because a device is not a state)
                    <div>
                      <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-elev-3">
                        {devices
                          .filter((d) => d.value > 0)
                          .map((d) => (
                            <div
                              key={d.name}
                              title={`${d.name}: ${d.value}%`}
                              className="h-full transition-[width] duration-700 ease-out-expo"
                              style={{
                                width: `${(d.value / Math.max(devicesTotal, 1)) * 100}%`,
                                backgroundColor: DEVICE_COLORS[devices.indexOf(d) % DEVICE_COLORS.length],
                              }}
                            />
                          ))}
                      </div>
                      <div className="mt-3 space-y-1.5">
                        {devices.map((d, idx) => (
                          <div key={d.name} className="flex items-center gap-2 text-xs">
                            <span
                              aria-hidden
                              className="size-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: DEVICE_COLORS[idx % DEVICE_COLORS.length] }}
                            />
                            <span className="text-muted-foreground">{d.name}</span>
                            <span className="ml-auto pl-3 tabular-nums text-foreground">{d.value}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </Panel>

                <Panel title="By Country">
                  {geo.length === 0 ? (
                    <NoData />
                  ) : (
                    <div className="h-32">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={geo} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
                          <XAxis type="number" {...chartAxis} />
                          <YAxis type="category" dataKey="country" {...chartAxis} width={64} />
                          <Tooltip {...chartTooltip} />
                          <Bar dataKey="visitors" radius={[0, 2, 2, 0]}>
                            {geo.map((g, idx) => (
                              <Cell key={g.country} fill={barFill(idx === 0)} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </Panel>
              </div>
            </div>
          </div>
        </Frame>
      )}
    </div>
  );
}

function NoData() {
  return <div className="py-6 text-center text-xs text-fg-subtle">No data</div>;
}

/** Ranked one-line rows: name left, the count right-aligned in tabular figures (§5.6). */
function RankList({
  rows,
}: {
  rows: { key: string; name: string; value: string; extra: string | null }[];
}) {
  if (rows.length === 0) return <NoData />;
  return (
    <ul className="-mx-1 divide-y divide-border">
      {rows.map((row) => (
        <li key={row.key} className="flex h-9 items-center gap-3 px-1 text-xs">
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{row.name}</span>
          <span className="shrink-0 tabular-nums text-foreground">{row.value}</span>
          {row.extra != null && (
            <span className="w-12 shrink-0 text-right tabular-nums text-fg-subtle">{row.extra}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
