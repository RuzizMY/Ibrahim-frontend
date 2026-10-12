"use client";

import Link from "next/link";
import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Plus,
  Search,
  Activity,
  Server,
  LayoutTemplate,
  Zap,
  ArrowUpRight,
} from "lucide-react";
import { AreaChart, Area, ResponsiveContainer } from "recharts";
import { cn } from "@/lib/utils";
import { chartColors, chartLine } from "@/lib/chart-theme";
import { useServices } from "@/hooks/api/useObserve";
import { QueryState } from "@/components/api/QueryState";
import {
  EmptyState,
  Eyebrow,
  FilterChips,
  GlowCard,
  KpiRow,
  KpiTile,
  Meta,
  Pill,
  StatusDot,
  StatusPill,
  type Status,
} from "@/components/ops";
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

const STATUS_TONE: Record<ServiceStatus, Status> = {
  healthy: "ok",
  degraded: "warn",
  critical: "error",
};

const STATUS_SPARKLINE: Record<ServiceStatus, string> = {
  healthy: chartColors.ok,
  degraded: chartColors.warn,
  critical: chartColors.error,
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

  const loadingValue = (n: number) => (q.isLoading ? "…" : n);

  return (
    // a block, not a flex column: in a flex column every card is a shrinkable item, and
    // Card's `overflow-hidden` lets it shrink below its content — the Detected card got
    // squeezed to half its height and clipped once the page outgrew the viewport
    <div className="h-full flex-1 space-y-3 overflow-y-auto p-4 sm:p-6">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div>
          <Eyebrow>observability · services</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Services</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Monitor service health and Prometheus metrics across your stack.
          </p>
        </div>
        {/* The one brand CTA on this screen — teal via `cta`. */}
        <Button size="sm" className="cta" onClick={() => setAddOpen(true)}>
          <Plus className="size-3.5" />
          Add Service
        </Button>
      </div>

      <ServiceFormSheet open={addOpen} onOpenChange={setAddOpen} />

      {/* ── Detected (PLAN_7 T4) ── above the monitored list: what we already see
          is what you most likely wanted to add. Renders nothing when empty. ── */}
      <DetectedServices />

      {/* ── Summary stats ── */}
      <KpiRow>
        <KpiTile
          label="Total services"
          status="neutral"
          value={loadingValue(counts.total)}
          hint={`${counts.healthy} healthy`}
        />
        <KpiTile label="Healthy" status="ok" value={loadingValue(counts.healthy)} unit={`/ ${counts.total}`} />
        <KpiTile
          label="Degraded"
          status={counts.degraded > 0 ? "warn" : "neutral"}
          value={loadingValue(counts.degraded)}
        />
        <KpiTile
          label="Critical"
          status={counts.critical > 0 ? "error" : "neutral"}
          value={loadingValue(counts.critical)}
        />
      </KpiRow>

      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
        {/* toolbar — title + count left, environment chips right */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 pt-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex items-center gap-2 text-[13px] font-medium text-foreground">
              <Server className="size-4 text-fg-subtle" /> Monitored services
            </span>
            <Meta
              parts={[
                filtered.length === services.length
                  ? `${services.length} monitored`
                  : `${filtered.length} of ${services.length} shown`,
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(["all", ...OBSERVE_ENVIRONMENTS] as const).map((e) => (
              <button
                key={e}
                type="button"
                aria-pressed={envFilter === e}
                onClick={() => setEnvFilter(e)}
                className={cn(
                  "rounded-md px-2 py-1 text-xs capitalize transition-colors duration-200",
                  envFilter === e ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                )}
              >
                {e}
              </button>
            ))}
          </div>
        </div>

        <FilterChips
          className="mt-3 flex-wrap"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "all", label: "All", count: counts.total },
            { value: "healthy", label: "Healthy", count: counts.healthy },
            { value: "degraded", label: "Degraded", count: counts.degraded },
            { value: "critical", label: "Critical", count: counts.critical },
          ]}
          right={
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
              <Input
                placeholder="Search services..."
                className="h-7 w-48 pl-7 text-xs"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          }
        />

        <div className="p-3 sm:p-4">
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
              <EmptyState
                icon={<Activity />}
                title="No services match your filters"
                description="Try adjusting the search or filter criteria."
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 min-[1400px]:grid-cols-5">
                {filtered.map((svc) => (
                  <ServiceCard key={svc.id} svc={svc} />
                ))}
              </div>
            )}
          </QueryState>
        </div>
      </div>
    </div>
  );
}

// ─── Service card ─────────────────────────────────────────────────────────────

function ServiceCard({ svc }: { svc: ServiceDef }) {
  const sparkData = FLAT_SPARKLINE;
  const tone = STATUS_TONE[svc.status];

  return (
    <Link
      href={`/observe/${svc.id}`}
      className="group block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <GlowCard status={tone} className="flex h-full flex-col gap-3.5 p-4">
        {/* header — dot, name, scrape description, state chip */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <StatusDot status={tone} pulse={svc.status !== "healthy"} />
              <span className="truncate text-[13px] text-foreground">{svc.name}</span>
              <ArrowUpRight className="size-3.5 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            <p className="mt-1 truncate pl-3.5 tabular-nums text-[11px] text-fg-subtle">{svc.description}</p>
          </div>
          <StatusPill status={tone} className="w-[74px] justify-center">
            {svc.status}
          </StatusPill>
        </div>

        <div className="flex items-center gap-1.5">
          <Pill className="px-2 py-0 text-[11px]">{svc.env}</Pill>
          <span className="ml-auto truncate text-[11px] text-fg-subtle">{svc.team}</span>
        </div>

        {/* Sparkline */}
        <div className="-mx-1 h-8">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={sparkData} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={`sg-${svc.id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={STATUS_SPARKLINE[svc.status]} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={STATUS_SPARKLINE[svc.status]} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey="v"
                stroke={STATUS_SPARKLINE[svc.status]}
                {...chartLine}
                fill={`url(#sg-${svc.id})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* What this service collects — metrics and panels are per-service */}
        <div className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-elev-2 py-2 text-center">
          <div className="min-w-0 px-1">
            <div className={cn("truncate text-xs tabular-nums", svc.metricCount === 0 ? "text-warn" : "text-foreground")}>
              {svc.metricCount}
            </div>
            <div className="mt-0.5 flex items-center justify-center gap-1 text-[11px] text-fg-subtle">
              <Activity className="size-3" /> metrics
            </div>
          </div>
          <div className="min-w-0 px-1">
            <div className="truncate text-xs tabular-nums text-foreground">{svc.panelCount}</div>
            <div className="mt-0.5 flex items-center justify-center gap-1 text-[11px] text-fg-subtle">
              <LayoutTemplate className="size-3" /> panels
            </div>
          </div>
          <div className="min-w-0 px-1">
            <div className={cn("truncate text-xs", svc.scrapeFailing ? "text-error" : "text-ok")}>
              {svc.scrapeFailing ? "failing" : "ok"}
            </div>
            <div className="mt-0.5 flex items-center justify-center gap-1 text-[11px] text-fg-subtle">
              <Zap className="size-3" /> scrape
            </div>
          </div>
        </div>

        {/* SLO targets — the list endpoint carries no live values */}
        <div className="mt-auto space-y-1 border-t border-border pt-3 text-[11px] text-fg-subtle">
          <div className="flex items-center justify-between gap-2">
            <span>SLO targets</span>
            <span className="tabular-nums">
              {svc.uptime}% · {svc.errorRate}% err · {svc.p95Latency}ms p95
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">{svc.templateId ? `Template: ${svc.templateId}` : "Custom dashboard"}</span>
            <span className="shrink-0 tabular-nums">
              {svc.lastScrapeAt ? new Date(svc.lastScrapeAt).toLocaleTimeString() : "never scraped"}
            </span>
          </div>
        </div>
      </GlowCard>
    </Link>
  );
}
