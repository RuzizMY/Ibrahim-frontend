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

import { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Activity, Cpu, Gauge, HardDrive, RefreshCcw, TriangleAlert } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/api/QueryState";
import { AppTabs } from "@/components/apps/AppTabs";
import { NewAlertRuleButton } from "@/components/alerts/AlertRuleLauncher";
import { useAppMetrics, useApplication } from "@/hooks/api/useApplications";
import type { AppMetricKey, MetricPoint, MetricRange } from "@/lib/api/endpoints/applications";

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
  { key: "cpu", title: "CPU", description: "Across every copy of the app", unit: "millicores", color: "#38bdf8" },
  { key: "memory", title: "Memory", description: "Across every copy of the app", unit: "bytes", color: "#a78bfa" },
  { key: "instances", title: "Instances", description: "Copies ready to serve traffic", unit: "count", color: "#34d399" },
  { key: "restarts", title: "Restarts", description: "A rising line means something is crashing", unit: "count", color: "#fbbf24" },
  { key: "requests", title: "Checks", description: "Health checks against the public URL", unit: "count", color: "#60a5fa" },
  { key: "latency", title: "Response time", description: "95th percentile — the slow ones", unit: "ms", color: "#f472b6" },
  { key: "errors", title: "Failed checks", description: "Checks that did not answer correctly", unit: "count", color: "#f87171" },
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
  const [environmentId, setEnvironmentId] = useState<string | undefined>(undefined);
  const [range, setRange] = useState<MetricRange>("1h");
  const metricsQuery = useAppMetrics(id, { environmentId, range });

  const environments = appQuery.data?.environments ?? [];
  const metrics = metricsQuery.data;
  const current = metrics?.current;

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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {environments.map((env) => (
            <Button
              key={env.id}
              variant={env.id === (environmentId ?? metrics?.environment.id) ? "default" : "outline"}
              size="sm"
              onClick={() => setEnvironmentId(env.id)}
            >
              {env.name}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            {RANGES.map((r) => (
              <Button key={r} variant={r === range ? "default" : "ghost"} size="xs" onClick={() => setRange(r)}>
                {r}
              </Button>
            ))}
          </div>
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
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Tile icon={Cpu} label="CPU now" value={formatValue(current?.cpu, "millicores")} />
              <Tile icon={HardDrive} label="Memory now" value={formatValue(current?.memory, "bytes")} />
              <Tile icon={Gauge} label="Instances" value={formatValue(current?.instances, "count")} />
              <Tile
                icon={RefreshCcw}
                label="Restarts"
                value={formatValue(current?.restarts, "count")}
                tone={(current?.restarts ?? 0) > 0 ? "warning" : undefined}
              />
            </div>

            {metrics.monitoredServiceId ? (
              // the app IS an observe service — SLO, panels, alert rules and the
              // service map all work over it, so say so and link to the depth
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground">
                <Activity className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                <span>Monitored as a service — SLO, alert rules and panels are already running against it.</span>
                <Link
                  href={`/observe/${metrics.monitoredServiceId}`}
                  className="ml-auto underline hover:text-foreground"
                >
                  Open in Observe
                </Link>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                <span>
                  Response time and failed checks start as soon as there is something to measure: a live domain gets
                  a health check, and an app that ships logs or traces is monitored from its own telemetry instead.
                  Either way nothing needs configuring.{" "}
                  <Link href={`/apps/${id}/domains`} className="underline">
                    Add a domain
                  </Link>{" "}
                  or{" "}
                  <Link href={`/apps/${id}/logs?mode=runtime`} className="underline">
                    check what it is sending
                  </Link>
                  .
                </span>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              {SERIES.map((meta) => (
                <MetricCard
                  key={meta.key}
                  meta={meta}
                  points={metrics.series[meta.key] ?? []}
                  source={metrics.sources[meta.key] ?? "none"}
                  markers={metrics.deployMarkers}
                />
              ))}
            </div>

            <p className="text-xs text-muted-foreground">
              Deploys are marked on every chart. For query-level dashboards, use{" "}
              <Link href="/dashboards" className="underline">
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

function Tile({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Cpu;
  label: string;
  value: string;
  tone?: "warning";
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-4">
        <Icon className={tone === "warning" ? "h-4 w-4 text-amber-500" : "h-4 w-4 text-muted-foreground"} />
        <div>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-lg font-semibold tabular-nums">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function MetricCard({
  meta,
  points,
  source,
  markers,
}: {
  meta: SeriesMeta;
  points: MetricPoint[];
  source: "runtime" | "probe" | "none";
  markers: { id: string; at: string; version: string; status: string }[];
}) {
  const data = points.map((p) => ({ time: p.time, value: p.value }));
  const measured = points.some((p) => p.value !== null);
  const last = [...points].reverse().find((p) => p.value !== null)?.value ?? null;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-sm">{meta.title}</CardTitle>
          <CardDescription>{meta.description}</CardDescription>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold tabular-nums">{formatValue(last, meta.unit)}</p>
          <Badge variant="outline" className="mt-1 text-[10px] text-muted-foreground">
            {SOURCE_EXPLANATION[source]}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        {measured ? (
          <div className="h-40">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id={`fill-${meta.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={meta.color} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={meta.color} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="time"
                  tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                  tickFormatter={(t: string) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  minTickGap={40}
                  stroke="var(--border)"
                />
                <YAxis
                  tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                  tickFormatter={(v: number) => formatValue(v, meta.unit)}
                  width={64}
                  stroke="var(--border)"
                />
                <Tooltip
                  contentStyle={{
                    background: "var(--card)",
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  labelFormatter={(t) => new Date(t as string).toLocaleString()}
                  formatter={(v) => [formatValue(v as number, meta.unit), meta.title]}
                />
                {/* §21 — the release that explains the shape of the line */}
                {markers.map((marker) => (
                  <ReferenceLine
                    key={marker.id}
                    x={marker.at}
                    stroke="var(--muted-foreground)"
                    strokeDasharray="2 4"
                  />
                ))}
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke={meta.color}
                  strokeWidth={2}
                  fill={`url(#fill-${meta.key})`}
                  isAnimationActive={false}
                  connectNulls={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="flex h-40 flex-col items-center justify-center gap-2 text-center">
            <Activity className="h-5 w-5 text-muted-foreground/50" />
            <p className="text-xs text-muted-foreground">
              {source === "none"
                ? "Nothing is measuring this yet."
                : "No samples in this window — the first ones arrive within a minute."}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
