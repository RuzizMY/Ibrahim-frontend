"use client";

import Link from "next/link";
import { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Plus,
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Activity,
  Server,
  LayoutTemplate,
  Zap,
  ArrowUpRight,
} from "lucide-react";
import { AreaChart, Area, ResponsiveContainer } from "recharts";
import { cn } from "@/lib/utils";
import { useServices } from "@/hooks/api/useObserve";
import { QueryState } from "@/components/api/QueryState";
import { ServiceFormSheet } from "@/components/observe/ServiceFormSheet";
import { DetectedServices } from "@/components/telemetry/DetectedServices";
import {
  isUrlScrape,
  OBSERVE_ENVIRONMENTS,
  type MonitoredService,
  type ObserveEnvironment,
  type ScrapeDriver,
} from "@/lib/api/endpoints/observe";

// ─── Types ────────────────────────────────────────────────────────────────────

type ServiceStatus = "healthy" | "degraded" | "critical";

interface ServiceDef {
  id: string;
  name: string;
  description: string;
  status: ServiceStatus;
  env: ObserveEnvironment;
  team: string;
  uptime: number;
  errorRate: number;
  p95Latency: number;
  /** what this service actually collects and draws — metrics are per-service */
  metricCount: number;
  panelCount: number;
  templateId: string | null;
  lastScrapeAt: string | null;
  scrapeFailing: boolean;
}

// ─── API → ServiceDef adapter ─────────────────────────────────────────────────

// useServices does not return timeseries, so per-card sparklines render as a
// flat placeholder line rather than fabricated random data.
const FLAT_SPARKLINE = Array.from({ length: 20 }, () => ({ v: 20 }));

function toServiceStatus(status: string): ServiceStatus {
  const s = status.toLowerCase();
  if (s === "degraded" || s === "warning" || s === "warn") return "degraded";
  if (s === "critical" || s === "down" || s === "error" || s === "unhealthy")
    return "critical";
  // "healthy" / "ok" / "up" / unknown → healthy
  return "healthy";
}

const SCRAPE_LABEL: Record<ScrapeDriver, string> = {
  http: "HTTP check",
  prometheus: "Prometheus scrape",
  promql: "PromQL query",
  elasticsearch: "Elasticsearch agg",
  telemetry: "Own telemetry",
  model: "Model traffic",
};

function toServiceDef(s: MonitoredService): ServiceDef {
  const target =
    s.scrape?.type === "elasticsearch"
      ? s.scrape.index
      : s.scrape?.type === "telemetry"
        ? `${s.scrape.service}${s.scrape.environment ? ` · ${s.scrape.environment}` : ""}`
        : (isUrlScrape(s.scrape) ? s.scrape.url : s.slug);
  return {
    id: s.id,
    name: s.name,
    description: `${SCRAPE_LABEL[s.scrape?.type] ?? "Monitored"} · ${target}`,
    status: toServiceStatus(s.status),
    env: s.env,
    team: s.team ?? "—",
    // list endpoint carries no timeseries — SLO targets stand in for live values
    uptime: s.slo.uptimePct,
    errorRate: s.slo.errorRatePct,
    p95Latency: s.slo.p95LatencyMs,
    metricCount: Object.keys(s.scrape?.mapping ?? {}).length,
    panelCount: s.dashboard?.panels?.length ?? 0,
    templateId: s.dashboard?.templateId ?? null,
    lastScrapeAt: s.lastScrapeAt,
    scrapeFailing: s.lastScrapeStatus === "failing",
  };
}

// ─── Status helpers ───────────────────────────────────────────────────────────

const STATUS_COLOR: Record<ServiceStatus, string> = {
  healthy: "border-emerald-500 text-emerald-500",
  degraded: "border-amber-500 text-amber-500",
  critical: "border-destructive text-destructive",
};

const STATUS_DOT: Record<ServiceStatus, string> = {
  healthy: "bg-emerald-500",
  degraded: "bg-amber-500",
  critical: "bg-destructive",
};

const STATUS_SPARKLINE: Record<ServiceStatus, string> = {
  healthy: "#10b981",
  degraded: "#f59e0b",
  critical: "hsl(var(--destructive))",
};

const STATUS_ICON = {
  healthy: CheckCircle2,
  degraded: AlertTriangle,
  critical: XCircle,
};

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ObservePage() {
  const [search, setSearch] = useState("");
  const [envFilter, setEnvFilter] = useState<"all" | ObserveEnvironment>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | ServiceStatus>("all");
  const [addOpen, setAddOpen] = useState(false);

  const q = useServices();

  const services = useMemo<ServiceDef[]>(
    () => (q.data?.items ?? []).map(toServiceDef),
    [q.data]
  );

  const filtered = useMemo(
    () =>
      services.filter(
        (s) =>
          (statusFilter === "all" || s.status === statusFilter) &&
          (envFilter === "all" || s.env === envFilter) &&
          s.name.toLowerCase().includes(search.toLowerCase())
      ),
    [services, search, statusFilter, envFilter]
  );

  const counts = useMemo(
    () => ({
      total: services.length,
      healthy: services.filter((s) => s.status === "healthy").length,
      degraded: services.filter((s) => s.status === "degraded").length,
      critical: services.filter((s) => s.status === "critical").length,
    }),
    [services]
  );

  return (
    // a block, not a flex column: in a flex column every card is a shrinkable item, and
    // Card's `overflow-hidden` lets it shrink below its content — the Detected card got
    // squeezed to half its height and clipped once the page outgrew the viewport
    <div className="flex-1 h-full overflow-y-auto p-6 space-y-6">
      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Services</h1>
          <p className="text-muted-foreground mt-1">
            Monitor service health and Prometheus metrics across your stack.
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />
          Add Service
        </Button>
      </div>

      <ServiceFormSheet open={addOpen} onOpenChange={setAddOpen} />

      {/* ── Detected (PLAN_7 T4) ── above the monitored list: what we already see
          is what you most likely wanted to add. Renders nothing when empty. ── */}
      <DetectedServices />

      {/* ── Summary stats ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card
          className="cursor-pointer hover:border-border/80 transition-colors"
          onClick={() => setStatusFilter("all")}
        >
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Services</CardTitle>
            <Server className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{counts.total}</div>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:border-emerald-500/40 transition-colors"
          onClick={() => setStatusFilter(statusFilter === "healthy" ? "all" : "healthy")}
        >
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Healthy</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-emerald-500">{counts.healthy}</div>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:border-amber-500/40 transition-colors"
          onClick={() => setStatusFilter(statusFilter === "degraded" ? "all" : "degraded")}
        >
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Degraded</CardTitle>
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-amber-500">{counts.degraded}</div>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer hover:border-destructive/40 transition-colors"
          onClick={() => setStatusFilter(statusFilter === "critical" ? "all" : "critical")}
        >
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">Critical</CardTitle>
            <XCircle className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-destructive">{counts.critical}</div>
          </CardContent>
        </Card>
      </div>

      {/* ── Filters ── */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search services..."
            className="pl-8 h-9 bg-muted/50 text-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2">
          {(["all", ...OBSERVE_ENVIRONMENTS] as const).map((e) => (
            <Button
              key={e}
              variant={envFilter === e ? "default" : "outline"}
              size="sm"
              className="h-9 text-xs capitalize"
              onClick={() => setEnvFilter(e)}
            >
              {e}
            </Button>
          ))}
        </div>
      </div>

      {/* ── Service cards grid ── */}
      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        isEmpty={services.length === 0}
        emptyIcon={Server}
        emptyTitle="No services"
        emptyText="No monitored services yet. Add one to start tracking health and metrics."
        onRetry={() => q.refetch()}
      >
        {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <Activity className="h-12 w-12 text-muted-foreground/30 mb-4" />
          <p className="text-muted-foreground font-medium">No services match your filters</p>
          <p className="text-sm text-muted-foreground/60 mt-1">Try adjusting the search or filter criteria.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((svc) => {
            const sparkData = FLAT_SPARKLINE;
            const StatusIcon = STATUS_ICON[svc.status];

            return (
              <Link key={svc.id} href={`/observe/${svc.id}`}>
                <Card className="hover:border-primary/40 transition-all cursor-pointer group h-full">
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={cn(
                            "h-2 w-2 rounded-full shrink-0 mt-0.5",
                            STATUS_DOT[svc.status],
                            svc.status !== "healthy" && "animate-pulse"
                          )}
                        />
                        <div className="min-w-0">
                          <CardTitle className="text-base font-semibold truncate group-hover:text-primary transition-colors">
                            {svc.name}
                          </CardTitle>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">{svc.description}</p>
                        </div>
                      </div>
                      <ArrowUpRight className="h-4 w-4 text-muted-foreground/40 group-hover:text-primary transition-colors shrink-0 mt-0.5" />
                    </div>

                    <div className="flex items-center gap-2 mt-2">
                      <Badge
                        variant="outline"
                        className={cn("text-[10px] h-5 px-1.5", STATUS_COLOR[svc.status])}
                      >
                        <StatusIcon className="h-2.5 w-2.5 mr-1" />
                        {svc.status}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px] h-5 px-1.5",
                          svc.env === "production"
                            ? "border-primary/40 text-primary"
                            : "border-muted-foreground/40 text-muted-foreground"
                        )}
                      >
                        {svc.env}
                      </Badge>
                      <span className="text-[10px] text-muted-foreground/60 ml-auto">{svc.team}</span>
                    </div>
                  </CardHeader>

                  <CardContent className="pt-0">
                    {/* Sparkline */}
                    <div className="h-10 mb-3 -mx-1">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={sparkData} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
                          <defs>
                            <linearGradient id={`sg-${svc.id}`} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={STATUS_SPARKLINE[svc.status]} stopOpacity={0.3} />
                              <stop offset="95%" stopColor={STATUS_SPARKLINE[svc.status]} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <Area
                            type="monotone"
                            dataKey="v"
                            stroke={STATUS_SPARKLINE[svc.status]}
                            strokeWidth={1.5}
                            fill={`url(#sg-${svc.id})`}
                            dot={false}
                            isAnimationActive={false}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>

                    {/* What this service collects — metrics and panels are per-service */}
                    <div className="grid grid-cols-3 gap-2">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1">
                          <Activity className="h-2.5 w-2.5" /> Metrics
                        </span>
                        <span
                          className={cn(
                            "text-xs font-medium tabular-nums",
                            svc.metricCount === 0 && "text-amber-500",
                          )}
                        >
                          {svc.metricCount}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1">
                          <LayoutTemplate className="h-2.5 w-2.5" /> Panels
                        </span>
                        <span className="text-xs font-medium tabular-nums">{svc.panelCount}</span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1">
                          <Zap className="h-2.5 w-2.5" /> Scrape
                        </span>
                        <span
                          className={cn(
                            "text-xs font-medium",
                            svc.scrapeFailing ? "text-destructive" : "text-emerald-500",
                          )}
                        >
                          {svc.scrapeFailing ? "failing" : "ok"}
                        </span>
                      </div>
                    </div>

                    {/* SLO targets — the list endpoint carries no live values */}
                    <div className="mt-3 pt-3 border-t border-border/60 space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>SLO targets</span>
                        <span className="tabular-nums">
                          {svc.uptime}% · {svc.errorRate}% err · {svc.p95Latency}ms p95
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>{svc.templateId ? `Template: ${svc.templateId}` : "Custom dashboard"}</span>
                        <span className="tabular-nums">
                          {svc.lastScrapeAt
                            ? new Date(svc.lastScrapeAt).toLocaleTimeString()
                            : "never scraped"}
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      </QueryState>
    </div>
  );
}
