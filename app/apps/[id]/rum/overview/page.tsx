"use client";

// docs/ANALYTICS.md R2 — Real users → Overview: how the application behaves for the people
// using it. Sessions, page views, the share of sessions that hit an error, and the Web
// Vitals at p75 (the line Google and web-vitals report against), over time, with a marker
// where each version first appeared in the window.
//
// R3 (correlation): a solid marker is a deployment Ibrahim made in the window; a dashed one
// is a version real users ran that no deployment here matches (first event carrying it).
// The join is exact — equal version strings or commit-sha prefixes — never a guess
// (backend `modules/rum/correlate.ts`). "Slowest page loads" puts each slow load one click
// from the backend trace that served it, when the server sends Server-Timing: traceparent.

import { use, useMemo } from "react";
import Link from "next/link";
import { ArrowRight, Bug, Gauge, Waypoints } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState, Frame, KpiRow, KpiTile, Meta, Panel, StatusPill, type Status, ValueSkeleton } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import {
  PartialNotice,
  RumEmpty,
  RumPage,
  RumReadError,
  VITAL_LABELS,
  fmtCount,
  fmtMs,
  fmtPct,
  fmtTime,
  fmtVital,
  rumHref,
  vitalTone,
  vitalWord,
} from "@/components/rum/shared";
import { useRumErrors, useRumOverview, useRumSlowLoads } from "@/hooks/api/useRum";
import { chartAxis, chartGrid, chartLegend, chartLine, chartTooltip } from "@/lib/chart-theme";
import { relativeTime } from "@/lib/infra-format";
import { useRumScope } from "@/lib/rum-scope";

const tick = (ms: number, spanMs: number) =>
  new Date(ms).toLocaleString(undefined, spanMs > 2 * 86_400_000 ? { month: "short", day: "numeric" } : { hour: "2-digit", minute: "2-digit" });

/** "5 min after", "2 min before" — how long after a deploy real users first ran it */
function lagWords(ms: number): string {
  const m = Math.round(Math.abs(ms) / 60_000);
  const span = m < 1 ? "under a minute" : m < 120 ? `${m} min` : `${Math.round(m / 60)} h`;
  return ms < 0 ? `${span} before it finished` : `${span} after`;
}

function errorRateTone(rate: number | null): Status {
  if (rate == null) return "neutral";
  return rate >= 0.05 ? "error" : rate >= 0.01 ? "warn" : "neutral";
}

export default function RumOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const scope = useRumScope(id);
  const q = useRumOverview(id, scope);
  const errorsQ = useRumErrors(id, { ...scope, limit: 5 });
  const slowQ = useRumSlowLoads(id, { ...scope, limit: 8 });
  const data = q.data;

  const series = useMemo(() => (data?.series ?? []).map((p) => ({ ...p, ms: Date.parse(p.t) })), [data]);
  const fromMs = data ? Date.parse(data.range.from) : 0;
  const toMs = data ? Date.parse(data.range.to) : 0;
  const deploys = data?.deployments.available ? data.deployments.items : [];
  // a version present from the start of the window did not "arrive" in it — no marker; and a
  // version a deployment in the window shipped is drawn by that deployment's marker instead
  const shippedHere = new Set(deploys.map((d) => d.id));
  const markers = (data?.versions ?? []).filter(
    (v) => Date.parse(v.firstSeen) > fromMs + 60_000 && !(v.deploymentId && shippedHere.has(v.deploymentId)),
  );
  const showEnv = data?.deployments.available ? data.deployments.environment == null : false;
  const empty = !!data && data.totals.events === 0;

  return (
    <RumPage
      appId={id}
      title="Real users"
      description="What the people using this application experienced in their browsers — measured by rum.js on its pages, not by the server."
    >
      {q.isError ? (
        <RumReadError error={q.error} onRetry={() => q.refetch()} />
      ) : empty ? (
        <Frame crumbs={["real users", "Overview"]}>
          <RumEmpty appId={id} />
        </Frame>
      ) : (
        <>
          <PartialNotice data={data} />
          <KpiRow className="md:grid-cols-4">
            <KpiTile label="Sessions" value={q.isLoading ? <ValueSkeleton /> : fmtCount(data?.totals.sessions)} hint={`last ${scope.rangeLabel}`} />
            <KpiTile label="Page views" value={q.isLoading ? <ValueSkeleton /> : fmtCount(data?.totals.pageViews)} />
            <KpiTile
              label="Sessions with an error"
              status={errorRateTone(data?.errorRate ?? null)}
              value={q.isLoading ? <ValueSkeleton /> : fmtPct(data?.errorRate)}
              hint={data ? `${fmtCount(data.totals.sessionsWithError)} sessions · ${fmtCount(data.totals.errors)} errors` : undefined}
            />
            <KpiTile
              label="Identified users"
              value={q.isLoading ? <ValueSkeleton /> : fmtCount(data?.totals.users)}
              hint="sessions where the app called identify()"
            />
          </KpiRow>

          <Panel title="Web Vitals" meta={<Meta parts={["p75", "per page load"]} />}>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              {(data?.vitals ?? []).map((v) => {
                const tone = vitalTone(v.name, v.p75);
                return (
                  <div key={v.name} className="min-w-0 rounded-lg border border-border bg-elev-2/40 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-foreground">{v.name}</span>
                      <StatusPill status={tone}>{vitalWord(tone)}</StatusPill>
                    </div>
                    <div className="mt-2 text-xl font-semibold tabular-nums">{fmtVital(v.name, v.p75)}</div>
                    <div className="mt-1 truncate text-xs text-muted-foreground" title={VITAL_LABELS[v.name]}>
                      {VITAL_LABELS[v.name]}
                    </div>
                    <div className="mt-1 text-xs tabular-nums text-muted-foreground">
                      {v.samples ? `${fmtCount(v.samples)} samples · ${Math.round((v.poor / v.samples) * 100)}% poor` : "no samples"}
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel
            title="Activity"
            meta={
              <Meta
                parts={[
                  data ? `${data.interval} buckets` : "",
                  deploys.length ? "solid line = deployment" : "",
                  markers.length ? "dashed = version first seen, not deployed through Ibrahim" : "",
                ].filter(Boolean)}
              />
            }
          >
            <QueryState isLoading={q.isLoading} isEmpty={series.length === 0} emptyTitle="No activity">
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={series} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                    <CartesianGrid {...chartGrid} />
                    <XAxis
                      dataKey="ms"
                      type="number"
                      scale="time"
                      domain={[fromMs, toMs]}
                      tickFormatter={(ms: number) => tick(ms, toMs - fromMs)}
                      {...chartAxis}
                    />
                    <YAxis allowDecimals={false} width={40} {...chartAxis} />
                    <Tooltip {...chartTooltip} labelFormatter={(ms) => fmtTime(new Date(Number(ms)).toISOString())} />
                    <Legend {...chartLegend} />
                    {deploys.map((d) => (
                      <ReferenceLine
                        key={d.id}
                        x={Date.parse(d.at)}
                        stroke={d.status === "failed" || d.status === "rolled_back" || d.status === "unhealthy" ? "var(--error)" : "var(--deploy)"}
                        strokeOpacity={0.8}
                        label={{
                          value: `${d.version.slice(0, 16)}${showEnv ? ` · ${d.environment}` : ""}`,
                          position: "insideTopLeft",
                          fontSize: 11,
                          fill: "var(--muted-foreground)",
                        }}
                      />
                    ))}
                    {markers.map((m) => (
                      <ReferenceLine
                        key={m.version}
                        x={Date.parse(m.firstSeen)}
                        stroke="var(--deploy)"
                        strokeOpacity={0.7}
                        strokeDasharray="2 4"
                        label={{ value: m.version, position: "insideTopLeft", fontSize: 11, fill: "var(--muted-foreground)" }}
                      />
                    ))}
                    <Line dataKey="pageViews" name="Page views" {...chartLine} stroke="var(--chart-1)" />
                    <Line dataKey="sessions" name="Sessions" {...chartLine} stroke="var(--chart-2)" />
                    <Line dataKey="errors" name="Errors" {...chartLine} stroke="var(--error)" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </QueryState>
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel
              title="Most frequent errors"
              meta={
                <Link href={rumHref(id, "errors")} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                  All errors <ArrowRight className="size-3" />
                </Link>
              }
            >
              {errorsQ.isError ? (
                <RumReadError error={errorsQ.error} />
              ) : (errorsQ.data?.items.length ?? 0) === 0 ? (
                <EmptyState icon={<Bug />} title={errorsQ.isLoading ? "Loading…" : "No errors in this range"} />
              ) : (
                <ul className="divide-y divide-border">
                  {errorsQ.data!.items.map((e) => (
                    <li key={e.group} className="flex items-start justify-between gap-3 py-2.5">
                      <Link
                        href={`${rumHref(id, "errors")}?group=${encodeURIComponent(e.group)}`}
                        className="min-w-0 truncate text-sm text-foreground hover:underline"
                        title={e.group}
                      >
                        {e.group}
                      </Link>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {fmtCount(e.count)} · {fmtCount(e.sessions)} sessions
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel
              title="Versions seen"
              meta={
                <Link href={`/apps/${id}/deployments`} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                  Deployments <ArrowRight className="size-3" />
                </Link>
              }
            >
              {(data?.versions.length ?? 0) === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No version reported. Set <code className="font-mono text-xs">data-version</code> on the snippet to see which
                  release each session ran.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {[...data!.versions].reverse().map((v) => (
                    <li key={v.version} className="py-2.5 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate font-medium" title={v.version}>
                          {v.version}
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {fmtCount(v.sessions)} sessions · first seen {relativeTime(v.firstSeen)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {v.deploymentId && v.deployedAt ? (
                          <>
                            Deployed to {v.environment} {relativeTime(v.deployedAt)}
                            {v.lagMs != null && <> · users first ran it {lagWords(v.lagMs)}</>}
                          </>
                        ) : (
                          "No deployment through Ibrahim matches this version"
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <Panel
            title="Slowest page loads"
            meta={<Meta parts={["LCP ≥ 2.5 s or TTFB ≥ 800 ms", "slowest first"]} />}
          >
            {slowQ.isError ? (
              <RumReadError error={slowQ.error} />
            ) : (slowQ.data?.items.length ?? 0) === 0 ? (
              <EmptyState icon={<Gauge />} title={slowQ.isLoading ? "Loading…" : "No slow page loads in this range"} />
            ) : (
              <>
                {slowQ.data!.withTrace === 0 && (
                  <p className="mb-2 text-xs text-muted-foreground">
                    None of these loads carries a backend trace. Have the server that renders your pages answer with{" "}
                    <code className="font-mono">Server-Timing: traceparent;desc=&quot;00-…&quot;</code> —{" "}
                    <Link href={rumHref(id, "install")} className="underline hover:text-foreground">
                      see Install
                    </Link>
                    .
                  </p>
                )}
                <ul className="divide-y divide-border">
                  {slowQ.data!.items.map((l, i) => (
                    <li key={`${l.sessionId}-${l.at}-${l.vital}-${i}`} className="flex items-center gap-3 py-2.5 text-sm">
                      <StatusPill status={vitalTone(l.vital, l.valueMs)} className="w-[92px] justify-center">
                        {l.vital} {fmtMs(l.valueMs)}
                      </StatusPill>
                      <span className="min-w-0 flex-1 truncate" title={l.path ?? undefined}>
                        {l.path ?? "—"}
                      </span>
                      <span className="hidden shrink-0 text-xs tabular-nums text-muted-foreground sm:inline">
                        {[l.version, relativeTime(l.at)].filter(Boolean).join(" · ")}
                      </span>
                      <Link
                        href={rumHref(id, `sessions/${encodeURIComponent(l.sessionId)}`)}
                        className="shrink-0 text-xs text-muted-foreground hover:text-foreground"
                      >
                        Session
                      </Link>
                      {l.traceId ? (
                        <Link
                          href={`/traces/${l.traceId}`}
                          className="inline-flex shrink-0 items-center gap-1 text-xs text-info hover:underline"
                        >
                          <Waypoints className="size-3" /> Backend trace
                        </Link>
                      ) : (
                        <span className="shrink-0 text-xs text-fg-subtle" title="The page's response carried no Server-Timing traceparent">
                          no trace
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>
        </>
      )}
    </RumPage>
  );
}
