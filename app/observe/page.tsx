"use client";

import { useState, useMemo, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Area, ComposedChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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
  ArrowUpRight,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { chartAxis, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";
import { useServiceSummaries, useServices } from "@/hooks/api/useObserve";
import { QueryState } from "@/components/api/QueryState";
import { EmptyState, FramePanel, SortHead, StatusPill, useSort, type Status } from "@/components/ops";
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

const pct = (n: number) => `${n.toFixed(n >= 99.95 || n === 0 ? 0 : n >= 99 ? 2 : 1)}%`;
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const q = useServices();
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
  const selected = sorted.find((s) => s.id === selectedId) ?? sorted[0] ?? null;

  const totals = useMemo(
    () => ({
      critical: services.filter((s) => s.status === "critical").length,
      failing: services.filter((s) => s.scrapeFailing).length,
    }),
    [services],
  );

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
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
                {q.isLoading ? "…" : services.length} {services.length === 1 ? "service" : "services"}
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
            </div>
          </div>

          {/* ── Body: table + selected service ── */}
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
              <div className="grid grid-cols-1 divide-y divide-border lg:h-[500px] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:divide-x lg:divide-y-0 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <section className="flex max-h-[440px] min-h-0 min-w-0 flex-col overflow-auto lg:max-h-none">
                  <table className="w-full min-w-[620px] table-fixed border-separate border-spacing-0 text-sm">
                    <colgroup>
                      <col />
                      <col className="w-14" />
                      <col className="w-[120px]" />
                      <col className="w-[104px]" />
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
                        <ServiceRow
                          key={svc.id}
                          svc={svc}
                          selected={svc.id === selected?.id}
                          onSelect={() => setSelectedId(svc.id)}
                        />
                      ))}
                    </tbody>
                  </table>
                </section>

                {selected && <SelectedService svc={selected} range={range} counts={counts} />}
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

function ServiceRow({ svc, selected, onSelect }: { svc: ServiceDef; selected: boolean; onSelect: () => void }) {
  const router = useRouter();
  const href = `/observe/${svc.id}`;
  const p95Over = svc.live != null && svc.live.p95 > svc.sloP95;

  return (
    <tr
      data-linked={selected || undefined}
      aria-selected={selected}
      className="cursor-pointer transition-colors hover:bg-muted/50 data-[linked]:bg-muted/50 [&>td]:border-b [&>td]:border-border [&>td]:px-2 [&>td]:py-1.5 [&>td]:align-middle [&>td:first-child]:pl-4 [&>td:last-child]:pr-4 [&:last-child>td]:border-b-0"
      onClick={onSelect}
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

// ─── Selected service ─────────────────────────────────────────────────────────

const timeLabel = (iso: string, range: ObserveRange) =>
  range === "7d"
    ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

function SelectedService({
  svc,
  range,
  counts,
}: {
  svc: ServiceDef;
  range: ObserveRange;
  counts: { healthy: number; degraded: number; critical: number };
}) {
  const live = svc.live;
  const points = useMemo(() => {
    const out: { time: string; running: number }[] = [];
    for (let i = 0, up = 0; i < (live?.buckets?.length ?? 0); i++) {
      if (live!.buckets![i].up) up += 1;
      out.push({ time: live!.buckets![i].time, running: (up / (i + 1)) * 100 });
    }
    return out;
  }, [live]);

  const lowest = Math.min(...points.map((p) => p.running), svc.sloUptime);
  const floor = Math.max(0, Math.floor(lowest - Math.max(0.5, (100 - lowest) * 0.5)));
  const below = live != null && live.uptime < svc.sloUptime;
  const color = below ? "var(--error)" : "var(--ok)";

  const stats: { label: string; value: string; target: string; bad: boolean }[] = live
    ? [
        { label: "Uptime", value: pct(live.uptime), target: `${svc.sloUptime}%`, bad: below },
        {
          label: "Error rate",
          value: `${live.errorRate.toFixed(2)}%`,
          target: `${svc.sloErrorRate}%`,
          bad: live.errorRate > svc.sloErrorRate,
        },
        { label: "p95 latency", value: ms(live.p95), target: ms(svc.sloP95), bad: live.p95 > svc.sloP95 },
      ]
    : [];

  return (
    <section className="flex min-h-[440px] min-w-0 flex-col gap-4 p-4 lg:min-h-0">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-sm font-semibold">Uptime vs objective</h2>
          <p className="flex h-4 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="min-w-0 truncate">{svc.name}</span>
            {svc.budgetLeft != null && (
              <>
                <Dot />
                <span className={cn("shrink-0 font-medium tabular-nums", svc.budgetLeft < 0 ? "text-error" : "text-ok")}>
                  {signedPct(svc.budgetLeft)}
                </span>
              </>
            )}
            <Dot className="max-sm:hidden" />
            <span className="shrink-0 tabular-nums max-sm:hidden">
              {svc.sloUptime}% over {range}
            </span>
          </p>
        </div>
        <Button variant="outline" size="sm" render={<Link href={`/observe/${svc.id}`} />}>
          Details
          <ArrowUpRight className="size-3.5" />
        </Button>
      </div>

      {stats.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {stats.map((s) => (
            <div key={s.label} className="min-w-0">
              <p className="truncate text-xs text-muted-foreground">{s.label}</p>
              <p className={cn("mt-0.5 text-lg font-semibold tabular-nums", s.bad ? "text-error" : "text-foreground")}>
                {s.value}
              </p>
              <p className="truncate text-xs tabular-nums text-muted-foreground">target {s.target}</p>
            </div>
          ))}
        </div>
      )}

      <div className="relative min-h-56 flex-1">
        {points.length < 2 ? (
          <div className="absolute inset-0 flex items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
            {live == null ? "Loading…" : "No whole interval measured in this window yet"}
          </div>
        ) : (
          <div className="absolute inset-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id={`spark-${svc.id}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity={0.24} />
                    <stop offset="100%" stopColor={color} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid {...chartGrid} />
                <XAxis {...chartAxis} dataKey="time" tickFormatter={(t: string) => timeLabel(t, range)} minTickGap={48} />
                <YAxis {...chartAxis} domain={[floor, 100]} tickFormatter={(v: number) => `${v}%`} tickCount={3} width={44} />
                <Tooltip
                  {...chartTooltip}
                  cursor={{ stroke: "var(--border)" }}
                  labelFormatter={(t) => new Date(String(t)).toLocaleString()}
                  formatter={(v) => [pct(Number(v)), "Running uptime"]}
                />
                <Area
                  type="monotone"
                  dataKey="running"
                  stroke={color}
                  fill={`url(#spark-${svc.id})`}
                  baseValue={floor}
                  {...chartLine}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <ReferenceLine y={svc.sloUptime} stroke="var(--fg-subtle)" strokeDasharray="4 4" strokeWidth={1.5} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {(
          [
            ["Healthy", "bg-ok", counts.healthy],
            ["Degraded", "bg-warn", counts.degraded],
            ["Critical", "bg-error", counts.critical],
          ] as const
        ).map(([label, bg, n]) => (
          <li key={label} className="flex items-center gap-1.5">
            <span className={cn("size-2 rounded-full", bg)} />
            {label}
            <span className="font-medium tabular-nums text-foreground">{n}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
