"use client";

// PLAN_6 A6 §21 — the application's metrics tab.
//
// Explicitly NOT a Grafana clone: seven series a non-DevOps user can read, each
// with a deploy marker so a spike can be explained by the release that caused
// it. The Grafana-grade surface already exists at /dashboards and stays there.
//
// A chart that is empty says WHY. "Nothing is measuring this yet" and "this is
// zero" look identical on a line chart and mean completely different things, so
// the backend returns a source per series and the empty state prints it.

import { use } from "react";
import { useAppContextStore, useAppScope } from "@/lib/app-context";
import Link from "next/link";
import { Activity, TriangleAlert } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState, Eyebrow, FilterChips, Frame, KpiRow, KpiTile, Meta, Notice, Panel, Pill } from "@/components/ops";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { QueryState } from "@/components/api/QueryState";
import { AppTabs } from "@/components/apps/AppTabs";
import { NewAlertRuleButton } from "@/components/alerts/AlertRuleLauncher";
import { useAppMetrics, useApplication } from "@/hooks/api/useApplications";
import type { AppMetricKey, AppMetrics, AppUsageGap, MetricPoint, MetricRange } from "@/lib/api/endpoints/applications";
import { useAuthStore } from "@/lib/auth-store";
import { areaStops, chartAxis, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";
import { yAxisScale } from "@/lib/axis-ticks";

const RANGES: MetricRange[] = ["15m", "1h", "6h", "24h", "7d"];

interface SeriesMeta {
  key: AppMetricKey;
  title: string;
  description: string;
  unit: "millicores" | "bytes" | "count" | "ms";
  color: string;
}

/** §21's seven, in the order a user asks the questions. */
const SERIES: SeriesMeta[] = [
  { key: "cpu", title: "CPU", description: "Across every copy of the app", unit: "millicores", color: "var(--chart-1)" },
  { key: "memory", title: "Memory", description: "Across every copy of the app", unit: "bytes", color: "var(--chart-5)" },
  { key: "instances", title: "Instances", description: "Copies ready to serve traffic", unit: "count", color: "var(--chart-2)" },
  { key: "restarts", title: "Restarts", description: "A rising line means something is crashing", unit: "count", color: "var(--chart-3)" },
  { key: "requests", title: "Checks", description: "Health checks against the public URL", unit: "count", color: "var(--primary)" },
  { key: "latency", title: "Response time", description: "95th percentile — the slow ones", unit: "ms", color: "var(--chart-7)" },
  // a failed check IS a status, so it takes the status colour (§6)
  { key: "errors", title: "Failed checks", description: "Checks that did not answer correctly", unit: "count", color: "var(--error)" },
];

const SOURCE_EXPLANATION: Record<"runtime" | "probe" | "none", string> = {
  runtime: "Sampled from the cluster",
  probe: "Measured by the health check",
  none: "Nothing is measuring this yet",
};

function formatValue(value: number | null | undefined, unit: SeriesMeta["unit"]): string {
  if (value === null || value === undefined) return "—";
  switch (unit) {
    case "bytes": {
      const units = ["B", "KB", "MB", "GB", "TB"];
      let n = value;
      let i = 0;
      while (n >= 1024 && i < units.length - 1) {
        n /= 1024;
        i += 1;
      }
      return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
    }
    case "millicores":
      return value >= 1000 ? `${(value / 1000).toFixed(2)} cores` : `${Math.round(value)}m`;
    case "ms":
      return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
    default:
      return Math.round(value).toLocaleString();
  }
}

export default function ApplicationMetricsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  // docs/APPS.md — environment and range are the context bar's; picking one here
  // moves the bar too, so every app view stays on the same environment
  const { environmentId, range } = useAppScope(id);
  const setEnvironmentId = (v: string | undefined) => useAppContextStore.getState().setEnvironment(id, v);
  const setRange = (v: MetricRange) => useAppContextStore.getState().setRange(id, v);
  const metricsQuery = useAppMetrics(id, { environmentId, range });

  const environments = appQuery.data?.environments ?? [];
  const metrics = metricsQuery.data;
  const current = metrics?.current;

  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={id} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>{appQuery.data?.name ?? "application"} · metrics</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Metrics</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {environments.length > 0 && (
            <FilterChips
              className="flex-wrap border-b-0 p-0 sm:p-0"
              options={environments.map((env) => ({ value: env.id, label: env.name }))}
              value={environmentId ?? metrics?.environment.id ?? ""}
              onChange={(v) => setEnvironmentId(v)}
            />
          )}
          {/* alerting on the app reads the monitored service the deploy bound it to */}
          <NewAlertRuleButton
            serviceId={appQuery.data?.serviceId ?? metrics?.monitoredServiceId ?? null}
            appId={id}
            appSlug={appQuery.data?.slug}
            label="Alert on this"
            variant="outline"
          />
        </div>
      </div>

      <QueryState
        isLoading={metricsQuery.isLoading}
        isError={metricsQuery.isError}
        error={metricsQuery.error}
        onRetry={() => metricsQuery.refetch()}
      >
        {metrics && (
          <div className="space-y-6">
            <KpiRow>
              <KpiTile status="neutral" label="CPU now" value={formatValue(current?.cpu, "millicores")} />
              <KpiTile status="neutral" label="Memory now" value={formatValue(current?.memory, "bytes")} />
              <KpiTile
                status={(current?.instances ?? 0) > 0 ? "ok" : "neutral"}
                label="Instances"
                value={formatValue(current?.instances, "count")}
              />
              <KpiTile
                status={(current?.restarts ?? 0) > 0 ? "warn" : "neutral"}
                label="Restarts"
                value={formatValue(current?.restarts, "count")}
              />
            </KpiRow>

            {metrics.monitoredServiceId ? (
              // the app IS an observe service — SLO, panels, alert rules and the
              // service map all work over it, so say so and link to the depth
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-elev-2 p-3.5 text-xs text-muted-foreground">
                <Activity className="size-3.5 shrink-0 text-ok" />
                <span>Monitored as a service — SLO, alert rules and panels are already running against it.</span>
                <Link
                  href={`/observe/${metrics.monitoredServiceId}`}
                  className="ml-auto text-primary hover:underline"
                >
                  Open in Observe
                </Link>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-elev-2 p-3.5 text-xs text-muted-foreground">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warn" />
                <span>
                  Response time and failed checks start as soon as there is something to measure: a live domain gets
                  a health check, and an app that ships logs or traces is monitored from its own telemetry instead.
                  Either way nothing needs configuring.{" "}
                  <Link href={`/apps/${id}/domains`} className="text-primary hover:underline">
                    Add a domain
                  </Link>{" "}
                  or{" "}
                  <Link href={`/apps/${id}/logs?mode=runtime`} className="text-primary hover:underline">
                    check what it is sending
                  </Link>
                  .
                </span>
              </div>
            )}

            {metrics.usageGap && metrics.usageGap.reason !== "not_cluster" && <UsageGapNotice gap={metrics.usageGap} />}

            <Frame
              crumbs={[workspace?.slug ?? "workspace", "apps", appQuery.data?.name ?? "application", "metrics"]}
              right={<Meta parts={[metrics.environment.name, `last ${range}`]} />}
              bodyClassName="space-y-0 p-0 sm:p-0"
            >
              <FilterChips
                className="flex-wrap"
                options={RANGES.map((r) => ({ value: r, label: r }))}
                value={range}
                onChange={setRange}
                right={<span className="text-[11px] text-fg-subtle">deploys marked on every chart · load tests shaded</span>}
              />
              <div className="grid gap-3 p-3 sm:p-4 lg:grid-cols-2">
                {SERIES.map((meta) => (
                  <MetricCard
                    key={meta.key}
                    meta={meta}
                    points={metrics.series[meta.key] ?? []}
                    source={metrics.sources[meta.key] ?? "none"}
                    markers={metrics.deployMarkers}
                    loadTests={metrics.loadTestMarkers ?? []}
                    emptyReason={meta.key === "cpu" || meta.key === "memory" ? metrics.usageGap?.message : undefined}
                  />
                ))}
              </div>
            </Frame>

            <p className="text-[11px] text-fg-subtle">
              Deploys are marked on every chart. For query-level dashboards, use{" "}
              <Link href="/dashboards" className="text-primary hover:underline">
                Dashboards
              </Link>
              .
            </p>
          </div>
        )}
      </QueryState>
    </div>
  );
}

function MetricCard({
  meta,
  points,
  source,
  markers,
  loadTests,
  emptyReason,
}: {
  meta: SeriesMeta;
  points: MetricPoint[];
  source: "runtime" | "probe" | "none";
  markers: { id: string; at: string; version: string; status: string }[];
  /** K6_TESTING L2 — load tests that watched this application */
  loadTests: NonNullable<AppMetrics["loadTestMarkers"]>;
  /** CPU/memory only: why nothing is measured, from the server */
  emptyReason?: string;
}) {
  const data = points.map((p) => ({ time: p.time, value: p.value }));
  // The time axis is categorical, so a band is drawn between the SAMPLES nearest
  // a run's start and end; a run with no sample inside it is not drawn at all.
  const bands = loadTests.flatMap((run) => {
    const from = Date.parse(run.at);
    // still running: the band reaches the newest sample
    const to = run.endedAt ? Date.parse(run.endedAt) : Number.POSITIVE_INFINITY;
    const inside = points.filter((p) => {
      const t = Date.parse(p.time);
      return t >= from && t <= to;
    });
    return inside.length > 0 ? [{ id: run.id, x1: inside[0].time, x2: inside[inside.length - 1].time }] : [];
  });
  const measured = points.some((p) => p.value !== null);
  // ticks chosen in the display unit, so two labels never read the same
  const yScale = yAxisScale(points.map((p) => p.value), meta.unit);
  const last = [...points].reverse().find((p) => p.value !== null)?.value ?? null;

  return (
    <Panel
      title={meta.title}
      meta={<span className="text-sm font-semibold text-foreground">{formatValue(last, meta.unit)}</span>}
    >
      <div className="-mt-2 mb-3 flex items-center justify-between gap-2">
        <span className="text-[11px] text-fg-subtle">{meta.description}</span>
        <Pill className="shrink-0 px-2 py-0 text-[11px]">{SOURCE_EXPLANATION[source]}</Pill>
      </div>
      {measured ? (
        <div className="h-40">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={`fill-${meta.key}`} x1="0" y1="0" x2="0" y2="1">
                  {areaStops(meta.color).map((stop) => (
                    <stop key={stop.offset} offset={stop.offset} stopColor={stop.color} stopOpacity={stop.opacity} />
                  ))}
                </linearGradient>
              </defs>
              <CartesianGrid {...chartGrid} />
              <XAxis
                dataKey="time"
                {...chartAxis}
                tickFormatter={(t: string) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                minTickGap={40}
              />
              <YAxis
                {...chartAxis}
                domain={yScale.domain}
                ticks={yScale.ticks}
                interval={0}
                tickFormatter={yScale.format}
                width={64}
              />
              <Tooltip
                {...chartTooltip}
                labelFormatter={(t) => new Date(t as string).toLocaleString()}
                formatter={(v) => [formatValue(v as number, meta.unit), meta.title]}
              />
              {/* K6_TESTING L2 — while a load test ran: the line moved because we pushed it */}
              {bands.map((band) => (
                <ReferenceArea key={band.id} x1={band.x1} x2={band.x2} fill="var(--deploy)" fillOpacity={0.08} stroke="var(--deploy)" strokeOpacity={0.25} />
              ))}
              {/* §21 — the release that explains the shape of the line */}
              {markers.map((marker) => (
                <ReferenceLine key={marker.id} x={marker.at} stroke="var(--deploy)" strokeOpacity={0.6} strokeDasharray="2 4" />
              ))}
              <Area
                type="monotone"
                dataKey="value"
                {...chartLine}
                stroke={meta.color}
                fill={`url(#fill-${meta.key})`}
                isAnimationActive={false}
                connectNulls={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <EmptyState
          className="h-40 py-0"
          icon={<Activity />}
          title={source === "none" ? "Nothing is measuring this yet" : "No samples in this window"}
          description={source === "none" ? emptyReason : "The first ones arrive within a minute."}
        />
      )}
    </Panel>
  );
}

const METRICS_SERVER_INSTALL =
  "kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml";

/**
 * CPU and memory come from metrics-server, an add-on the cluster may not have.
 * Instances and restarts still work without it, so the page says which part is
 * missing and how to add it, instead of two blank charts.
 */
function UsageGapNotice({ gap }: { gap: AppUsageGap }) {
  return (
    <Notice tone={gap.reason === "no_samples" ? "info" : "warn"} icon={<TriangleAlert />}>
      <p>{gap.message}</p>
      {gap.reason === "metrics_server_missing" && (
        <div className="mt-2 space-y-1.5">
          <CopyBlock text={METRICS_SERVER_INSTALL} label="Run once against the cluster" />
          <p className="text-[11px] text-muted-foreground">
            If its pod stays not-ready with a certificate error, the kubelets use self-signed certificates: add{" "}
            <code className="font-mono">--kubelet-insecure-tls</code> to the metrics-server container&apos;s args.
          </p>
        </div>
      )}
    </Notice>
  );
}
