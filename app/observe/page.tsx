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
  Search,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useServiceSummaries, useServices } from "@/hooks/api/useObserve";
import { QueryState } from "@/components/api/QueryState";
import { EmptyState, FramePanel, SortHead, StatusPill, useSort, type Status, ValueSkeleton } from "@/components/ops";
import { ServiceFormSheet } from "@/components/observe/ServiceFormSheet";
import { readUptimeBuckets, type UptimeBucket } from "@/components/observe/AvailabilityStrip";
import { UptimeSpark } from "@/components/observe/UptimeSpark";
import { DetectedServices } from "@/components/telemetry/DetectedServices";
import {
  isUrlScrape,
  OBSERVE_ENVIRONMENTS,
  type MonitoredService,
  type ObserveEnvironment,
  type ObserveRange,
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

const WINDOWS: ObserveRange[] = ["1h", "24h", "7d"];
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
  const [range, setRange] = useState<ObserveRange>("24h");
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

      <div data-slot="frame" className="flex flex-col rounded-xl border border-border bg-muted/50 bg-clip-padding">
        {/* ── Tray header ── */}
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
          <div className="flex min-w-0 flex-col gap-px text-sm">
            <span className="font-semibold text-foreground">Service reliability</span>
            <span className="inline-flex flex-wrap items-center gap-1.5 tabular-nums text-muted-foreground">
              <span>
                {q.isLoading ? <ValueSkeleton /> : services.length} {services.length === 1 ? "service" : "services"}
              </span>
              <Dot />
              <span>{totals.critical} critical</span>
              <Dot />
              <span>{totals.failing} failing scrape{totals.failing === 1 ? "" : "s"}</span>
            </span>
          </div>
          {/* The one brand CTA on this screen. */}
          <Button size="sm" className="cta" onClick={() => setAddOpen(true)}>
            <Plus className="size-3.5" />
            Add service
          </Button>
        </header>

        <FramePanel className="shadow-xs">
          {/* ── Status tabs ── */}
          <div className="px-4 pt-2">
            <div role="tablist" className="flex max-w-full items-center gap-5 overflow-x-auto [scrollbar-width:none]">
              {(
                [
                  ["all", "All"],
                  ["critical", "Critical"],
                  ["degraded", "Degraded"],
                  ["healthy", "Healthy"],
                ] as const
              ).map(([value, label]) => {
                const active = statusFilter === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusFilter(value)}
                    className={cn(
                      "relative inline-flex h-8 shrink-0 items-center gap-2 pb-2 text-sm font-medium transition-colors",
                      "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-foreground after:opacity-0 after:transition-opacity",
                      active ? "text-foreground after:opacity-100" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-border px-1.5 text-xs tabular-nums dark:bg-input/30">
                      {counts[value]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ── Toolbar ── */}
          <div className="flex flex-col gap-2 border-y border-border px-4 py-2.5 lg:flex-row lg:items-center lg:justify-between">
            <label className="flex h-8 min-w-0 items-center gap-2 rounded-lg border border-input px-2.5 text-sm text-muted-foreground lg:w-72 dark:bg-input/30">
              <Search className="size-4 shrink-0" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search services…"
                aria-label="Search services"
                className="h-full w-full min-w-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={envFilter} onValueChange={(v) => setEnvFilter((v ?? "all") as typeof envFilter)}>
                <SelectTrigger className="h-8 w-40 text-sm" aria-label="Environment">
                  <SelectValue>{(v: string) => (v === "all" ? "All environments" : v[0].toUpperCase() + v.slice(1))}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All environments</SelectItem>
                  {OBSERVE_ENVIRONMENTS.map((e) => (
                    <SelectItem key={e} value={e} className="capitalize">
                      {e}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div role="group" aria-label="Window" className="flex items-center gap-1">
                {WINDOWS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    aria-pressed={range === w}
                    onClick={() => setRange(w)}
                    className={cn(
                      "inline-flex h-8 min-w-10 items-center justify-center rounded-lg border border-input px-2.5 text-sm font-medium uppercase tabular-nums transition-colors",
                      range === w ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {w}
                  </button>
                ))}
              </div>
              {hasTeams ? (
                <TeamFilter value={ownerTeam} onChange={setOwnerTeam} className="h-8 w-40 text-sm" />
              ) : (
              <Select value={teamFilter} onValueChange={(v) => setTeamFilter(v ?? ALL_TEAMS)}>
                <SelectTrigger className="h-8 w-36 text-sm" aria-label="Team">
                  <SelectValue>{(v: string) => (v === ALL_TEAMS ? "All teams" : v)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_TEAMS}>All teams</SelectItem>
                  {teams.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              )}
            </div>
          </div>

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
        </FramePanel>

        {/* ── Tray footer ── */}
        <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 whitespace-nowrap px-4 py-2 text-xs tabular-nums text-muted-foreground">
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
        </footer>
      </div>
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
