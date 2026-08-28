"use client";

// Platform overview — a summary-only landing page. Every module gets a headline
// number and a link; nothing here is a management surface (no tables, no
// mutations). Deep work happens on the module page itself.

import { useMemo } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  Database,
  GitBranch,
  LayoutDashboard,
  type LucideIcon,
  Network,
  Package,
  PieChart,
  Rocket,
  Server,
  Sparkles,
  Table2,
  Workflow,
} from "lucide-react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { useOverview, useServices } from "@/hooks/api/useObserve";
import { useAlerts, useAlertRules } from "@/hooks/api/useAlerts";
import { useApplications } from "@/hooks/api/useApplications";
import { useDeployServices, useDeployments } from "@/hooks/api/useDeployments";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useWorkflows } from "@/hooks/api/useWorkflows";
import { useStateMachines } from "@/hooks/api/useStateMachines";
import { useDataSources } from "@/hooks/api/useDataSources";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useModels } from "@/hooks/api/useModels";
import { useDashboards } from "@/hooks/api/useDashboards";
import { useVisualizations } from "@/hooks/api/useVisualizations";
import { useAppInstalls } from "@/hooks/api/useApps";
import type { AlertRule } from "@/lib/api/endpoints/alerts";

// The /overview payload is an opaque aggregate; read known-ish keys defensively.
type Ov = Record<string, unknown>;

/** Every list endpoint is cursor-paginated, so a page read is a floor, not a total. */
const PAGE = 100;

interface CountableQuery {
  data?: { items: unknown[]; nextCursor: string | null };
  isLoading: boolean;
  isError: boolean;
}

/** Renders a page read as a count — `12`, `100+` when more pages remain. */
function count(q: CountableQuery): string {
  if (q.isLoading) return "…";
  if (q.isError || !q.data) return "—";
  return `${q.data.items.length}${q.data.nextCursor ? "+" : ""}`;
}

function pick(ov: Ov | undefined, ...keys: string[]): unknown {
  if (!ov) return undefined;
  for (const k of keys) {
    if (ov[k] !== undefined && ov[k] !== null) return ov[k];
  }
  return undefined;
}

function asText(v: unknown, fallback = "—"): string {
  if (v === undefined || v === null) return fallback;
  if (typeof v === "number" || typeof v === "string") return String(v);
  return fallback;
}

function relTime(iso: string | null): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  return `${Math.round(hrs / 24)} day${Math.round(hrs / 24) === 1 ? "" : "s"} ago`;
}

function toErrorSeries(v: unknown): { time: string; errors: number }[] {
  if (!Array.isArray(v)) return [];
  return v.map((p, i) => {
    const o = (p ?? {}) as Record<string, unknown>;
    const ts = o.time ?? o.t ?? o.ts ?? o.bucket;
    const val = o.errors ?? o.value ?? o.count ?? o.v ?? 0;
    return {
      time: typeof ts === "string" ? ts : String(i),
      errors: typeof val === "number" ? val : Number(val) || 0,
    };
  });
}

function StatCard({
  title,
  icon: Icon,
  value,
  hint,
  tone = "default",
}: {
  title: string;
  icon: LucideIcon;
  value: string;
  hint: string;
  tone?: "default" | "good" | "warn" | "bad";
}) {
  const valueTone =
    tone === "good"
      ? "text-emerald-500"
      : tone === "warn"
        ? "text-amber-500"
        : tone === "bad"
          ? "text-destructive"
          : "";
  const iconTone =
    tone === "good"
      ? "text-emerald-500"
      : tone === "warn"
        ? "text-amber-500"
        : tone === "bad"
          ? "text-destructive"
          : "text-muted-foreground";
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Icon className={`h-4 w-4 ${iconTone}`} />
      </CardHeader>
      <CardContent>
        <div className={`text-2xl font-bold ${valueTone}`}>{value}</div>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}

function ModuleCard({
  href,
  title,
  icon: Icon,
  value,
  hint,
}: {
  href: string;
  title: string;
  icon: LucideIcon;
  value: string;
  hint: string;
}) {
  return (
    <Link href={href} className="block">
      <Card className="h-full transition-colors hover:border-primary/50 hover:bg-muted/50">
        <CardContent className="flex items-start gap-3 p-4">
          <div className="rounded-md bg-primary/10 p-2 text-primary">
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium leading-none">{title}</p>
            <p className="mt-2 text-xl font-bold leading-none">{value}</p>
            <p className="mt-1 truncate text-xs text-muted-foreground">{hint}</p>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

export default function OverviewPage() {
  // Overview endpoint sets Cache-Control: max-age=15 — poll to match.
  const overview = useOverview();
  const activeAlerts = useAlerts({ status: "active", limit: PAGE });
  const rulesQuery = useAlertRules({ limit: PAGE });

  const services = useServices({ limit: PAGE });
  const nodes = useInfraNodes({ limit: PAGE });
  const sources = useDataSources({ limit: PAGE });
  const datasets = useDatasets({ limit: PAGE });
  const applications = useApplications({ limit: PAGE });
  const deployServices = useDeployServices({ limit: PAGE });
  const deployments = useDeployments({ limit: PAGE });
  const workflows = useWorkflows({ limit: PAGE });
  const machines = useStateMachines({ limit: PAGE });
  const models = useModels({ limit: PAGE });
  const dashboards = useDashboards({ limit: PAGE });
  const visualizations = useVisualizations({ limit: PAGE });
  const appInstalls = useAppInstalls({ limit: PAGE });

  const ov = overview.data as Ov | undefined;
  const alerts = activeAlerts.data?.items ?? [];
  const recentAlerts = alerts.slice(0, 4);
  const criticalCount = alerts.filter((a) => a.severity === "critical").length;

  const ruleMap = useMemo(() => {
    const m = new Map<string, AlertRule>();
    for (const r of rulesQuery.data?.items ?? []) m.set(r.id, r);
    return m;
  }, [rulesQuery.data]);

  const serviceItems = services.data?.items ?? [];
  const servicesHealthy = serviceItems.filter((s) => s.status === "healthy").length;

  const nodeItems = nodes.data?.items ?? [];
  const nodesOnline = nodeItems.filter(
    (n) => n.status === "online" || n.status === "ready" || n.status === "healthy",
  ).length;

  const sourceItems = sources.data?.items ?? [];
  const sourcesConnected = sourceItems.filter((s) => s.status === "connected").length;

  const deployItems = deployments.data?.items ?? [];
  const deployFailed = deployItems.filter(
    (d) => d.status === "failed" || d.status === "unhealthy" || d.status === "rolled_back",
  ).length;
  const lastDeploy = deployItems[0];

  const workflowsActive = (workflows.data?.items ?? []).filter((w) => w.status === "active").length;
  const machinesActive = (machines.data?.items ?? []).filter((m) => m.status === "active").length;

  const errorSeries = toErrorSeries(pick(ov, "errorSeries", "errorRate24h", "errors"));
  const clusterHealth = asText(pick(ov, "clusterHealth", "health", "status"), "—");

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Overview</h1>
        <p className="text-muted-foreground">Platform-wide summary across every module.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        <StatCard
          title="Active Alerts"
          icon={AlertTriangle}
          value={count(activeAlerts)}
          hint={criticalCount > 0 ? `${criticalCount} critical` : "No critical alerts"}
          tone={criticalCount > 0 ? "bad" : alerts.length > 0 ? "warn" : "good"}
        />
        <StatCard
          title="Services Healthy"
          icon={Activity}
          value={services.isLoading ? "…" : services.isError ? "—" : `${servicesHealthy}/${serviceItems.length}`}
          hint="Monitored services reporting healthy"
          tone={
            services.isLoading || services.isError
              ? "default"
              : servicesHealthy === serviceItems.length
                ? "good"
                : "warn"
          }
        />
        <StatCard
          title="Nodes Online"
          icon={Server}
          value={nodes.isLoading ? "…" : nodes.isError ? "—" : `${nodesOnline}/${nodeItems.length}`}
          hint="Enrolled infrastructure nodes"
          tone={
            nodes.isLoading || nodes.isError ? "default" : nodesOnline === nodeItems.length ? "good" : "warn"
          }
        />
        <StatCard
          title="Data Sources"
          icon={Database}
          value={
            sources.isLoading ? "…" : sources.isError ? "—" : `${sourcesConnected}/${sourceItems.length}`
          }
          hint="Connectors reachable"
          tone={
            sources.isLoading || sources.isError
              ? "default"
              : sourcesConnected === sourceItems.length
                ? "good"
                : "warn"
          }
        />
        <StatCard
          title="Cluster Health"
          icon={Network}
          value={clusterHealth}
          hint="Aggregate observability status"
          tone={clusterHealth === "green" || clusterHealth === "healthy" ? "good" : "default"}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
        <Card className="col-span-4">
          <CardHeader>
            <CardTitle>Error Rate (24h)</CardTitle>
            <CardDescription>System errors over the last 24 hours.</CardDescription>
          </CardHeader>
          <CardContent className="pl-2">
            <div className="h-[300px] w-full">
              <QueryState
                isLoading={overview.isLoading}
                isError={overview.isError}
                error={overview.error}
                isEmpty={errorSeries.length === 0}
                emptyIcon={Activity}
                emptyTitle="No error data"
                emptyText="No error-rate series available for this window."
                onRetry={() => overview.refetch()}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={errorSeries} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="time" stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(value) => `${value}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', borderRadius: '8px' }}
                      itemStyle={{ color: 'var(--foreground)' }}
                    />
                    <Line type="monotone" dataKey="errors" stroke="var(--destructive)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </QueryState>
            </div>
          </CardContent>
        </Card>

        <Card className="col-span-3">
          <CardHeader>
            <CardTitle>Recent Alerts</CardTitle>
            <CardDescription>Active issues requiring attention.</CardDescription>
          </CardHeader>
          <CardContent>
            <QueryState
              isLoading={activeAlerts.isLoading}
              isError={activeAlerts.isError}
              error={activeAlerts.error}
              isEmpty={recentAlerts.length === 0}
              emptyIcon={AlertTriangle}
              emptyTitle="No active alerts"
              emptyText="Everything looks healthy right now."
              onRetry={() => activeAlerts.refetch()}
            >
              <div className="space-y-4">
                {recentAlerts.map((alert) => {
                  const rule = ruleMap.get(alert.ruleId);
                  const critical = alert.severity === "critical";
                  return (
                    <div key={alert.id} className="flex items-center justify-between border-b border-border pb-4 last:border-0 last:pb-0">
                      <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-full ${critical ? 'bg-destructive/10 text-destructive' : 'bg-amber-500/10 text-amber-500'}`}>
                          <AlertTriangle className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-sm font-medium leading-none">{rule?.name ?? alert.ruleId}</p>
                          <p className="text-xs text-muted-foreground mt-1">{relTime(alert.triggeredAt)}</p>
                        </div>
                      </div>
                      <div className={`text-xs font-medium px-2 py-1 rounded-full ${critical ? 'bg-destructive/20 text-destructive' : 'bg-amber-500/20 text-amber-500'}`}>
                        {alert.severity}
                      </div>
                    </div>
                  );
                })}
              </div>
            </QueryState>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Modules</h2>
          <p className="text-sm text-muted-foreground">Each module at a glance — open one to work in it.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <ModuleCard
            href="/apps"
            title="Applications"
            icon={GitBranch}
            value={count(applications)}
            hint="Source, builds and deploys in one place"
          />
          <ModuleCard
            href="/deployments"
            title="Deployments"
            icon={Rocket}
            value={count(deployServices)}
            hint={
              deployments.isLoading
                ? "Loading recent deploys…"
                : lastDeploy
                  ? `Last ${lastDeploy.status} · ${relTime(lastDeploy.createdAt)}`
                  : "No deployments yet"
            }
          />
          <ModuleCard
            href="/infrastructure"
            title="Infrastructure"
            icon={Server}
            value={count(nodes)}
            hint={`${nodesOnline} online`}
          />
          <ModuleCard
            href="/observe"
            title="Observability"
            icon={Activity}
            value={count(services)}
            hint={`${servicesHealthy} healthy services`}
          />
          <ModuleCard
            href="/workflows"
            title="Workflows"
            icon={Workflow}
            value={count(workflows)}
            hint={`${workflowsActive} active`}
          />
          <ModuleCard
            href="/state-machines"
            title="State Machines"
            icon={Network}
            value={count(machines)}
            hint={`${machinesActive} active`}
          />
          <ModuleCard
            href="/alerts"
            title="Alerting"
            icon={AlertTriangle}
            value={count(rulesQuery)}
            hint={`${alerts.length} firing · ${deployFailed} failed deploys`}
          />
          <ModuleCard
            href="/data-sources"
            title="Data Sources"
            icon={Database}
            value={count(sources)}
            hint={`${sourcesConnected} connected`}
          />
          <ModuleCard
            href="/datasets"
            title="Datasets"
            icon={Table2}
            value={count(datasets)}
            hint="Data assets and registry versions"
          />
          <ModuleCard
            href="/models"
            title="Model Registry"
            icon={Sparkles}
            value={count(models)}
            hint="Model families, versions and prediction APIs"
          />
          <ModuleCard
            href="/dashboards"
            title="Dashboards"
            icon={LayoutDashboard}
            value={count(dashboards)}
            hint="Saved dashboards"
          />
          <ModuleCard
            href="/visualize"
            title="Visualizations"
            icon={PieChart}
            value={count(visualizations)}
            hint="Saved charts and graphs"
          />
          <ModuleCard
            href="/integrations"
            title="Marketplace"
            icon={Package}
            value={count(appInstalls)}
            hint="Installed apps"
          />
        </div>
      </div>
    </div>
  );
}
