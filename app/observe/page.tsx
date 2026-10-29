"use client";

import { useState, useMemo, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Plus,
  Activity,
  Server,
  ChevronRight,
  Globe,
  Flame,
  Sigma,
  Database,
  RadioTower,
  BrainCircuit,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { relativeTime } from "@/lib/infra-format";
import { useServices } from "@/hooks/api/useObserve";
import { QueryState } from "@/components/api/QueryState";
import {
  DotJoin,
  EmptyState,
  EnvChip,
  Eyebrow,
  IconTile,
  KpiRow,
  KpiTile,
  LedgerCard,
  LedgerClear,
  LedgerFilters,
  LedgerSearch,
  SortHead,
  StatusDot,
  StatusPill,
  TwoLine,
  ledgerRow,
  useSort,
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
  driver: ScrapeDriver | undefined;
  description: string;
  target: string;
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
    driver: s.scrape?.type,
    description: SCRAPE_LABEL[s.scrape?.type] ?? "Monitored",
    target,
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

/** What the platform reads to watch the service — the row's icon says which. */
const DRIVER_ICON: Record<ScrapeDriver, ReactNode> = {
  http: <Globe />,
  prometheus: <Flame />,
  promql: <Sigma />,
  elasticsearch: <Database />,
  telemetry: <RadioTower />,
  model: <BrainCircuit />,
};

const STATUS_RANK: Record<ServiceStatus, number> = { critical: 0, degraded: 1, healthy: 2 };

type SortKey = "name" | "team" | "env" | "slo" | "metrics" | "scraped" | "status";
const SORT: Record<SortKey, (s: ServiceDef) => string | number | null> = {
  name: (s) => s.name.toLowerCase(),
  team: (s) => (s.team === "—" ? null : s.team.toLowerCase()),
  env: (s) => s.env,
  slo: (s) => s.uptime,
  metrics: (s) => s.metricCount,
  scraped: (s) => (s.lastScrapeAt ? -new Date(s.lastScrapeAt).getTime() : null),
  status: (s) => STATUS_RANK[s.status],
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
          (s.name.toLowerCase().includes(search.toLowerCase()) ||
            s.target.toLowerCase().includes(search.toLowerCase()))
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

  const { sorted, sort, toggle } = useSort(filtered, SORT, { key: "status", dir: "asc" });
  const narrowed = search !== "" || envFilter !== "all" || statusFilter !== "all";
  const clear = () => {
    setSearch("");
    setEnvFilter("all");
    setStatusFilter("all");
  };

  const loadingValue = (n: number) => (q.isLoading ? "…" : n);

  return (
    // a block, not a flex column: in a flex column every card is a shrinkable item, and
    // Card's `overflow-hidden` lets it shrink below its content — the Detected card got
    // squeezed to half its height and clipped once the page outgrew the viewport
    <div className="h-full flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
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

      <LedgerCard
        title="Monitored services"
        description={
          filtered.length === services.length
            ? `${services.length} monitored · health, SLOs and what each one collects`
            : `${filtered.length} of ${services.length} shown`
        }
        toolbar={
          <>
            <LedgerFilters
              facets={[
                {
                  label: "Status",
                  value: statusFilter,
                  onChange: (v) => setStatusFilter(v as typeof statusFilter),
                  options: [
                    { value: "all", label: "All", count: counts.total },
                    { value: "healthy", label: "Healthy", count: counts.healthy },
                    { value: "degraded", label: "Degraded", count: counts.degraded },
                    { value: "critical", label: "Critical", count: counts.critical },
                  ],
                },
                {
                  label: "Environment",
                  value: envFilter,
                  onChange: (v) => setEnvFilter(v as typeof envFilter),
                  options: (["all", ...OBSERVE_ENVIRONMENTS] as const).map((e) => ({
                    value: e,
                    label: e === "all" ? "All" : e[0].toUpperCase() + e.slice(1),
                    count: e === "all" ? services.length : services.filter((s) => s.env === e).length,
                  })),
                },
              ]}
            />
            <LedgerSearch field="Service" value={search} onChange={setSearch} />
            <LedgerClear onClick={clear} disabled={!narrowed} />
          </>
        }
      >
        <QueryState
          isLoading={q.isLoading}
          isError={q.isError}
          error={q.error}
          isEmpty={services.length === 0}
          emptyIcon={Server}
          emptyTitle="No services"
          emptyText="No monitored services yet. Add one to start tracking health and metrics."
          onRetry={() => q.refetch()}
          className="p-4"
        >
          {filtered.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={<Activity />}
                title="No services match your filters"
                description="Try adjusting the search or filter criteria."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-sm">
                <thead>
                  <tr>
                    <SortHead label="Service" sortKey="name" sort={sort} onSort={toggle} className="w-[30%]" />
                    <SortHead label="Team" sortKey="team" sort={sort} onSort={toggle} />
                    <SortHead label="Environment" sortKey="env" sort={sort} onSort={toggle} />
                    <SortHead label="SLO targets" sortKey="slo" sort={sort} onSort={toggle} />
                    <SortHead label="Collects" sortKey="metrics" sort={sort} onSort={toggle} />
                    <SortHead label="Last scrape" sortKey="scraped" sort={sort} onSort={toggle} />
                    <SortHead label="Status" sortKey="status" sort={sort} onSort={toggle} />
                    <th className="w-10 border-b border-border" aria-label="Open" />
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((svc) => (
                    <ServiceRow key={svc.id} svc={svc} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </QueryState>
      </LedgerCard>
    </div>
  );
}

// ─── Service row ──────────────────────────────────────────────────────────────

function ServiceRow({ svc }: { svc: ServiceDef }) {
  const router = useRouter();
  const tone = STATUS_TONE[svc.status];
  const href = `/observe/${svc.id}`;

  return (
    <tr
      className={cn(ledgerRow, "cursor-pointer")}
      onClick={() => router.push(href)}
      onKeyDown={(e) => e.key === "Enter" && router.push(href)}
      tabIndex={0}
    >
      <td>
        <div className="flex min-w-0 items-center gap-3">
          <IconTile status={svc.status === "healthy" ? undefined : tone}>
            {(svc.driver && DRIVER_ICON[svc.driver]) ?? <Activity />}
          </IconTile>
          <TwoLine
            className="max-w-[320px]"
            primary={svc.name}
            secondary={<DotJoin parts={[svc.description, svc.target]} />}
          />
        </div>
      </td>
      <td className="text-[13px] text-foreground">
        {svc.team === "—" ? <span className="text-fg-subtle">—</span> : svc.team}
      </td>
      <td>
        <EnvChip env={svc.env} />
      </td>
      <td>
        <TwoLine
          primary={<span className="tabular-nums">{svc.uptime}% uptime</span>}
          secondary={
            <span className="tabular-nums">
              {svc.p95Latency}ms p95 · {svc.errorRate}% err
            </span>
          }
        />
      </td>
      <td>
        <TwoLine
          primary={
            <span className={cn("tabular-nums", svc.metricCount === 0 && "text-warn")}>
              {svc.metricCount} {svc.metricCount === 1 ? "metric" : "metrics"}
            </span>
          }
          secondary={
            <span className="tabular-nums">
              {svc.panelCount} panels · {svc.templateId ?? "custom"}
            </span>
          }
        />
      </td>
      <td>
        <span className="inline-flex items-center gap-2 whitespace-nowrap text-[13px] tabular-nums text-foreground">
          <StatusDot status={svc.scrapeFailing ? "error" : svc.lastScrapeAt ? "ok" : "neutral"} />
          {svc.scrapeFailing ? <span className="text-error">failing</span> : relativeTime(svc.lastScrapeAt)}
        </span>
      </td>
      <td>
        <StatusPill status={tone} className="w-[74px] justify-center">
          {svc.status}
        </StatusPill>
      </td>
      <td className="!pl-0 text-right">
        <ChevronRight className="inline size-4 text-fg-subtle" />
      </td>
    </tr>
  );
}
