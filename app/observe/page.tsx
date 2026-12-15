"use client";

import { useState, useMemo, type ReactNode } from "react";
import { TeamFilter } from "@/components/teams/TeamFilter";
import { useTeams } from "@/hooks/api/useTeams";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  Activity,
  Server,
  Globe,
  Flame,
  Sigma,
  Database,
  RadioTower,
  BrainCircuit,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useServiceSummaries, useServices } from "@/hooks/api/useObserve";
import { QueryState } from "@/components/api/QueryState";
import { EmptyState, LedgerCard, ListSearch, ListSelect, ListToolbar, SortHead, StatusPill, useSort, type Status, ValueSkeleton } from "@/components/ops";
import { ServiceFormSheet } from "@/components/observe/ServiceFormSheet";
import { readUptimeBuckets, type UptimeBucket } from "@/components/observe/AvailabilityStrip";
import { UptimeSpark } from "@/components/observe/UptimeSpark";
import { DetectedServices } from "@/components/telemetry/DetectedServices";
import { useTimeRange } from "@/lib/dashboard-range";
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
  target: string;
  env: ObserveEnvironment;
  team: string | null;
  /** SLO objectives off the row */
  sloUptime: number;
  sloErrorRate: number;
  sloP95: number;
  scrapeFailing: boolean;
  /** live, from the summary for the chosen window — null until it answers */
  live: LiveSummary | null;
  /** the summary's status when it has answered, the row's stored one until then */
  status: ServiceStatus;
  /** share of the error budget left; negative once overspent, null when no budget is set */
  budgetLeft: number | null;
}

interface LiveSummary {
  status: ServiceStatus;
  uptime: number;
  errorRate: number;
  p95: number;
  buckets: UptimeBucket[] | undefined;
}

// ─── API → ServiceDef adapter ─────────────────────────────────────────────────

function toServiceStatus(status: unknown): ServiceStatus {
  const s = String(status ?? "").toLowerCase();
  if (s === "degraded" || s === "warning" || s === "warn") return "degraded";
  if (s === "critical" || s === "down" || s === "error" || s === "unhealthy") return "critical";
  // "healthy" / "ok" / "up" / unknown → healthy
  return "healthy";
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function readLive(summary: Record<string, unknown> | undefined): LiveSummary | null {
  if (!summary) return null;
  return {
    status: toServiceStatus(summary.status),
    uptime: num(summary.uptime),
    errorRate: num(summary.errorRate),
    p95: num(summary.p95Latency),
    buckets: readUptimeBuckets(summary),
  };
}

function targetOf(s: MonitoredService): string {
  if (s.scrape?.type === "elasticsearch") return s.scrape.index;
  if (s.scrape?.type === "telemetry")
    return `${s.scrape.service}${s.scrape.environment ? ` · ${s.scrape.environment}` : ""}`;
  return isUrlScrape(s.scrape) ? s.scrape.url : s.slug;
}

function toServiceDef(s: MonitoredService, live: LiveSummary | null): ServiceDef {
  const allowed = s.slo.errorRatePct;
  return {
    id: s.id,
    name: s.name,
    driver: s.scrape?.type,
    target: targetOf(s),
    env: s.env,
    team: s.team,
    sloUptime: s.slo.uptimePct,
    sloErrorRate: allowed,
    sloP95: s.slo.p95LatencyMs,
    scrapeFailing: s.lastScrapeStatus === "failing",
    live,
    status: live?.status ?? toServiceStatus(s.status),
    budgetLeft: live && allowed > 0 ? (1 - live.errorRate / allowed) * 100 : null,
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

type SortKey = "name" | "budget" | "p95" | "status";
const SORT: Record<SortKey, (s: ServiceDef) => string | number | null> = {
  name: (s) => s.name.toLowerCase(),
  budget: (s) => s.budgetLeft,
  p95: (s) => (s.live ? s.live.p95 : null),
  // worst first, and within a tier the one burning hardest
  status: (s) => STATUS_RANK[s.status] * 1e6 + (s.budgetLeft ?? 1e5),
};

const ALL_TEAMS = "__all";

const signedPct = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}%`;
const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(2)}s` : `${Math.round(n)}ms`);
const initials = (team: string) =>
  team
    .split(/[\s\-_/]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** A small separator dot, Strata's `•` between meta parts. */
const Dot = ({ className }: { className?: string }) => (
  <span aria-hidden className={cn("size-1 shrink-0 rounded-full bg-muted-foreground/40", className)} />
);

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ObservePage() {
  const [search, setSearch] = useState("");
  const [envFilter, setEnvFilter] = useState<"all" | ObserveEnvironment>("all");
  const [teamFilter, setTeamFilter] = useState<string>(ALL_TEAMS);
  const [statusFilter, setStatusFilter] = useState<"all" | ServiceStatus>("all");
  // the window is the topbar's (DashboardRangePicker) — one choice for /, /observe and a service page
  const range = useTimeRange();
  const [addOpen, setAddOpen] = useState(false);

  // docs/TEAMS.md §8 — with real teams the filter is by OWNER, server-side; the free-text
  // `team` label filter stays for workspaces that have not created teams yet
  const [ownerTeam, setOwnerTeam] = useState<string | undefined>(undefined);
  const teamsQuery = useTeams();
  const hasTeams = (teamsQuery.data?.items.length ?? 0) > 0;
  const q = useServices(ownerTeam ? { team: ownerTeam } : undefined);
  const rows = useMemo(() => q.data?.items ?? [], [q.data]);
  const summaries = useServiceSummaries(
    rows.map((s) => s.id),
    { range },
  );
  const evaluatedAt = Math.max(0, ...summaries.map((s) => s.dataUpdatedAt));
  // useQueries hands back a fresh array every render; the update stamps say when an answer moved
  const summaryStamp = summaries.map((s) => s.dataUpdatedAt).join(",");

  const services = useMemo<ServiceDef[]>(
    () => rows.map((s, i) => toServiceDef(s, readLive(summaries[i]?.data))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, summaryStamp],
  );

  const teams = useMemo(
    () => [...new Set(services.map((s) => s.team).filter((t): t is string => !!t))].sort(),
    [services],
  );

  // tabs count what the other filters leave, so a tab's number is what clicking it shows
  const narrowed = useMemo(() => {
    const needle = search.toLowerCase();
    return services.filter(
      (s) =>
        (envFilter === "all" || s.env === envFilter) &&
        (teamFilter === ALL_TEAMS || s.team === teamFilter) &&
        (s.name.toLowerCase().includes(needle) || s.target.toLowerCase().includes(needle)),
    );
  }, [services, search, envFilter, teamFilter]);

  const counts = useMemo(
    () => ({
      all: narrowed.length,
      critical: narrowed.filter((s) => s.status === "critical").length,
      degraded: narrowed.filter((s) => s.status === "degraded").length,
      healthy: narrowed.filter((s) => s.status === "healthy").length,
    }),
    [narrowed],
  );

  const filtered = useMemo(
    () => (statusFilter === "all" ? narrowed : narrowed.filter((s) => s.status === statusFilter)),
    [narrowed, statusFilter],
  );

  const { sorted, sort, toggle } = useSort(filtered, SORT, { key: "status", dir: "asc" });

  const totals = useMemo(
    () => ({
      critical: services.filter((s) => s.status === "critical").length,
      failing: services.filter((s) => s.scrapeFailing).length,
    }),
    [services],
  );

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <h1 className="sr-only">Services</h1>
      <ServiceFormSheet open={addOpen} onOpenChange={setAddOpen} />

      {/* ── Detected (PLAN_7 T4) ── above the monitored list: what we already see
          is what you most likely wanted to add. Renders nothing when empty. ── */}
      <DetectedServices />

      <LedgerCard
        title="Service reliability"
        description={
          <>
            {q.isLoading ? <ValueSkeleton /> : services.length} {services.length === 1 ? "service" : "services"} ·{" "}
            {totals.critical} critical · {totals.failing} failing scrape{totals.failing === 1 ? "" : "s"}
          </>
        }
        action={
          // The one brand CTA on this screen.
          <Button size="sm" className="cta" onClick={() => setAddOpen(true)}>
            <Plus className="size-3.5" />
            Add service
          </Button>
        }
        toolbar={
          <ListToolbar<"all" | ServiceStatus>
            status={{
              options: [
                { value: "all", label: "All", count: counts.all },
                { value: "critical", label: "Critical", count: counts.critical },
                { value: "degraded", label: "Degraded", count: counts.degraded },
                { value: "healthy", label: "Healthy", count: counts.healthy },
              ],
              value: statusFilter,
              onChange: setStatusFilter,
            }}
            narrowed={!!search || statusFilter !== "all" || envFilter !== "all" || teamFilter !== ALL_TEAMS || !!ownerTeam}
            onClear={() => {
              setSearch("");
              setStatusFilter("all");
              setEnvFilter("all");
              setTeamFilter(ALL_TEAMS);
              setOwnerTeam(undefined);
            }}
          >
            <ListSearch value={search} onChange={setSearch} placeholder="Search services…" />
            <ListSelect<ObserveEnvironment>
              value={envFilter}
              onChange={setEnvFilter}
              options={OBSERVE_ENVIRONMENTS.map((e) => ({ value: e, label: e[0].toUpperCase() + e.slice(1) }))}
              allLabel="All environments"
              label="Environment"
            />
            {hasTeams ? (
              <TeamFilter value={ownerTeam} onChange={setOwnerTeam} />
            ) : teams.length > 0 ? (
              <ListSelect
                value={teamFilter === ALL_TEAMS ? "all" : teamFilter}
                onChange={(v: string) => setTeamFilter(v === "all" ? ALL_TEAMS : v)}
                options={teams.map((t) => ({ value: t, label: t }))}
                allLabel="All teams"
                label="Team"
              />
            ) : null}
          </ListToolbar>
        }
        footer={
          <>
      <div className="flex items-center gap-1.5">
        <span>
          Showing <span className="font-medium text-foreground">{sorted.length}</span> of {services.length}{" "}
          {services.length === 1 ? "service" : "services"}
        </span>
        {totals.failing > 0 && (
          <>
            <Dot />
            <span className="text-error">{totals.failing} failing</span>
          </>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <span className="flex items-center gap-1.5 max-sm:hidden">
          <Clock className="size-3.5" />
          Measured over <span className="text-foreground">{range}</span>
        </span>
        {evaluatedAt > 0 && (
          <>
            <Dot className="max-sm:hidden" />
            <span>
              Evaluated{" "}
              {new Date(evaluatedAt).toLocaleString(undefined, {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </>
        )}
      </div>
          </>
        }
      >
          {/* ── Body ── */}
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
            {sorted.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={<Activity />}
                  title="No services match your filters"
                  description="Try adjusting the search or filter criteria."
                />
              </div>
            ) : (
              <div className="max-h-[640px] overflow-auto">
                  <table className="w-full min-w-[760px] table-fixed border-separate border-spacing-0 text-sm">
                    <colgroup>
                      <col />
                      <col className="w-20" />
                      <col className="w-[200px]" />
                      <col className="w-[120px]" />
                      <col className="w-20" />
                      <col className="w-[100px]" />
                    </colgroup>
                    <thead className="sticky top-0 z-10 bg-card">
                      <tr className="[&>th]:h-8 [&>th]:!border-l-0 [&>th]:px-2 [&>th:first-child]:pl-4 [&>th:last-child]:pr-4">
                        <SortHead label="Service" sortKey="name" sort={sort} onSort={toggle} />
                        <SortHead label="Team" />
                        <SortHead label="Uptime" />
                        <SortHead label="Budget left" sortKey="budget" sort={sort} onSort={toggle} />
                        <SortHead label="p95" sortKey="p95" sort={sort} onSort={toggle} />
                        <SortHead label="Status" sortKey="status" sort={sort} onSort={toggle} />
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
  const href = `/observe/${svc.id}`;
  const p95Over = svc.live != null && svc.live.p95 > svc.sloP95;

  return (
    <tr
      className="cursor-pointer transition-colors hover:bg-muted/50 [&>td]:border-b [&>td]:border-border [&>td]:px-2 [&>td]:py-1.5 [&>td]:align-middle [&>td:first-child]:pl-4 [&>td:last-child]:pr-4 [&:last-child>td]:border-b-0"
      onClick={() => router.push(href)}
      onKeyDown={(e) => e.key === "Enter" && router.push(href)}
      tabIndex={0}
    >
      <td>
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link
            href={href}
            onClick={(e) => e.stopPropagation()}
            className="min-w-0 truncate font-medium text-foreground underline-offset-2 transition-colors hover:underline"
          >
            {svc.name}
          </Link>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="flex shrink-0 [&_svg]:size-3.5">{(svc.driver && DRIVER_ICON[svc.driver]) ?? <Activity />}</span>
              <span className="truncate">{svc.target}</span>
            </span>
            <Dot />
            <span className="shrink-0 tabular-nums">{svc.sloUptime}%</span>
            <Dot />
            <span className="shrink-0 capitalize">{svc.env}</span>
          </span>
        </div>
      </td>
      <td>
        {svc.team ? (
          <span
            title={svc.team}
            className="flex size-5 items-center justify-center rounded-full bg-muted text-[9px] text-muted-foreground"
          >
            {initials(svc.team)}
          </span>
        ) : (
          <span className="text-fg-subtle">—</span>
        )}
      </td>
      <td>
        <UptimeSpark buckets={svc.live?.buckets} target={svc.sloUptime} label={svc.name} />
      </td>
      <td>
        {svc.budgetLeft == null ? (
          <span className="text-fg-subtle">—</span>
        ) : (
          <span className={cn("block font-medium tabular-nums", svc.budgetLeft < 0 ? "text-error" : "text-ok")}>
            {svc.budgetLeft < 0 ? "Spent" : signedPct(svc.budgetLeft)}
          </span>
        )}
      </td>
      <td>
        {svc.live == null ? (
          <span className="text-fg-subtle">—</span>
        ) : (
          <span className={cn("block tabular-nums", p95Over ? "text-warn" : "text-foreground")}>{ms(svc.live.p95)}</span>
        )}
      </td>
      <td>
        <StatusPill status={svc.scrapeFailing ? "error" : STATUS_TONE[svc.status]} className="w-[74px] justify-center">
          {svc.scrapeFailing ? "failing" : svc.status}
        </StatusPill>
      </td>
    </tr>
  );
}
