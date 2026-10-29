"use client";

// The workspace deploy feed — the Activity tab of `/apps`. Two questions, in the
// order somebody opening it asks them: "what is running in each environment right
// now" (one card per environment in the `Environment` enum, never a free-form
// list), then "what happened" (the history, newest first, filterable by outcome).
//
// Everything here is read from `GET /deployments`; the only derived values are
// the ones a reader would otherwise work out by scanning rows — the version a
// deploy replaced, its duration, and an environment's roll-up.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, GitBranch, GitCommitHorizontal, RotateCcw, Rocket, ScrollText } from "lucide-react";
import {
  DotJoin,
  EnvChip,
  FilterChips,
  LedgerCard,
  LedgerClear,
  LedgerFilters,
  LedgerSearch,
  SortHead,
  StatusDot,
  StatusPill,
  ledgerRow,
  useSort,
  type Status,
} from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { LogsDialog } from "@/components/deployments/panels";
import { isApiError } from "@/lib/api";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import type { DeploymentStatus, Environment } from "@/lib/api/types";
import { useApplications } from "@/hooks/api/useApplications";
import { useDeployServices, useDeployments, useRollbackDeployment } from "@/hooks/api/useDeployments";
import { cn } from "@/lib/utils";

/** The `environment` enum, in promotion order. */
const ENVIRONMENTS: Environment[] = ["dev", "staging", "production"];

const ENV_LABEL: Record<Environment, string> = {
  dev: "Development",
  staging: "Staging",
  production: "Production",
};

/** The feed reads one page this size; the history pages through it in the browser. */
const FEED_LIMIT = 200;
const PAGE_SIZES = [10, 25, 50] as const;

const STATUS_TONE: Record<DeploymentStatus, Status> = {
  pending: "warn",
  in_progress: "deploy",
  healthy: "ok",
  unhealthy: "error",
  rolled_back: "warn",
  failed: "error",
};

const STATUS_LABEL: Record<DeploymentStatus, string> = {
  pending: "queued",
  in_progress: "running",
  healthy: "succeeded",
  unhealthy: "unhealthy",
  rolled_back: "rolled back",
  failed: "failed",
};

type Outcome = "all" | "live" | "failed" | "rolled_back";

const OUTCOME_OF: Record<DeploymentStatus, Exclude<Outcome, "all"> | null> = {
  pending: "live",
  in_progress: "live",
  healthy: null,
  unhealthy: "failed",
  failed: "failed",
  rolled_back: "rolled_back",
};

const isRunning = (d: Deployment) => d.status === "pending" || d.status === "in_progress";

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

function relativeTime(iso: string | null, now: number): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Math.max(0, now - then);
  const units: [number, string][] = [
    [1000 * 60 * 60 * 24 * 365, "y"],
    [1000 * 60 * 60 * 24 * 30, "mo"],
    [1000 * 60 * 60 * 24, "d"],
    [1000 * 60 * 60, "h"],
    [1000 * 60, "m"],
  ];
  for (const [ms, label] of units) {
    if (diff >= ms) return `${Math.floor(diff / ms)}${label} ago`;
  }
  return "just now";
}

function absoluteTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}

/** Wall-clock run time; a deploy still running counts up to now. */
function durationMs(d: Deployment, now: number): number | null {
  if (!d.startedAt) return null;
  const start = new Date(d.startedAt).getTime();
  const end = d.finishedAt ? new Date(d.finishedAt).getTime() : isRunning(d) ? now : null;
  if (end == null || Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, end - start);
}

function formatDuration(ms: number | null): string {
  if (ms == null) return "—";
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

const shortSha = (sha: string) => (sha ? sha.slice(0, 7) : "—");

function triggerLabel(d: Deployment): string {
  const kind = (d.triggeredBy as { kind?: string } | null)?.kind;
  if (kind === "pipeline") return d.runNumber != null ? `Build #${d.runNumber}` : "Pipeline";
  if (kind === "rollback") return "Rollback";
  if (kind === "manual") return "Manual";
  return kind ?? "—";
}

/** Ticks once a second while something is running, so durations count up. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

// ---------------------------------------------------------------------------
// Feed
// ---------------------------------------------------------------------------

interface Subject {
  name: string;
  href: string | null;
}

export function DeployActivity() {
  const [logsFor, setLogsFor] = useState<string | null>(null);
  const [outcome, setOutcomeRaw] = useState<Outcome>("all");
  const [envFilter, setEnvFilterRaw] = useState<Environment | "all">("all");
  const [search, setSearchRaw] = useState("");
  const [pageSize, setPageSizeRaw] = useState<number>(10);
  const [page, setPage] = useState(0);
  // Any change to what is listed starts the history back on page one.
  const resetting =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(0);
    };
  const setOutcome = resetting(setOutcomeRaw);
  const setEnvFilter = resetting(setEnvFilterRaw);
  const setSearch = resetting(setSearchRaw);
  const setPageSize = resetting(setPageSizeRaw);

  // Poll only while a deploy is in flight — a quiet feed has nothing to refresh.
  const query = useDeployments(
    { limit: FEED_LIMIT },
    { refetchMs: (data) => (data?.items.some(isRunning) ? 5000 : false) },
  );
  const servicesQuery = useDeployServices({ limit: 200 });
  const appsQuery = useApplications();
  const rollback = useRollbackDeployment();

  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const anyRunning = items.some(isRunning);
  const now = useNow(anyRunning);

  /** serviceId → what a reader calls it: the Application wrapping it, else the deploy service. */
  const subjects = useMemo(() => {
    const map = new Map<string, Subject>();
    for (const s of servicesQuery.data?.items ?? []) map.set(s.id, { name: s.name, href: null });
    for (const a of appsQuery.data?.items ?? []) {
      if (a.serviceId) map.set(a.serviceId, { name: a.name, href: `/apps/${a.id}` });
    }
    return map;
  }, [servicesQuery.data, appsQuery.data]);
  const subjectOf = (d: Deployment): Subject => subjects.get(d.serviceId) ?? { name: d.serviceId.slice(0, 8), href: null };

  /** deployment id → the version it replaced (the last healthy one before it, same service + environment). */
  const previousVersion = useMemo(() => {
    const map = new Map<string, string>();
    // newest first, so walk backwards and remember the last healthy version per lane
    const lastHealthy = new Map<string, string>();
    for (let i = items.length - 1; i >= 0; i--) {
      const d = items[i];
      const lane = `${d.serviceId}:${d.environment}`;
      const prev = lastHealthy.get(lane);
      if (prev && prev !== d.version) map.set(d.id, prev);
      if (d.status === "healthy") lastHealthy.set(lane, d.version);
    }
    return map;
  }, [items]);

  const outcomeCounts = useMemo(() => {
    const acc: Record<Outcome, number> = { all: 0, live: 0, failed: 0, rolled_back: 0 };
    for (const d of items) {
      if (envFilter !== "all" && d.environment !== envFilter) continue;
      acc.all++;
      const o = OUTCOME_OF[d.status];
      if (o) acc[o]++;
    }
    return acc;
  }, [items, envFilter]);

  const envCounts = useMemo(() => {
    const acc: Record<string, number> = { all: items.length };
    for (const d of items) acc[d.environment] = (acc[d.environment] ?? 0) + 1;
    return acc;
  }, [items]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter((d) => {
      if (envFilter !== "all" && d.environment !== envFilter) return false;
      if (outcome !== "all" && OUTCOME_OF[d.status] !== outcome) return false;
      if (!needle) return true;
      const subject = subjects.get(d.serviceId)?.name ?? "";
      return [subject, d.version, d.commitSha, d.commitMessage ?? "", d.branch ?? ""].some((v) =>
        v.toLowerCase().includes(needle),
      );
    });
  }, [items, envFilter, outcome, search, subjects]);

  const { sorted, sort, toggle } = useSort(
    filtered,
    {
      deploy: (d: Deployment) => subjects.get(d.serviceId)?.name ?? d.serviceId,
      environment: (d: Deployment) => ENVIRONMENTS.indexOf(d.environment),
      status: (d: Deployment) => STATUS_LABEL[d.status],
      duration: (d: Deployment) => durationMs(d, Date.now()),
      started: (d: Deployment) => (d.startedAt ?? d.createdAt) || null,
    },
    { key: "started", dir: "desc" },
  );

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);

  async function handleRollback(id: string) {
    if (!window.confirm("Roll back this deployment? This reverts to the previous version.")) return;
    try {
      await rollback.mutateAsync(id);
      toast.success("Rollback triggered");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Rollback failed");
    }
  }

  const servicesTotal = new Set(items.map((d) => d.serviceId)).size;
  const envsInUse = new Set(items.map((d) => d.environment)).size;

  return (
    <div className="space-y-5">
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={items.length === 0}
        emptyIcon={Rocket}
        emptyTitle="No deployments yet"
        emptyText="Deploy an application and every rollout lands here, newest first."
        onRetry={() => query.refetch()}
      >
        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Environments</h2>
            <p className="text-xs text-muted-foreground">
              {servicesTotal} {servicesTotal === 1 ? "service" : "services"} across {envsInUse}{" "}
              {envsInUse === 1 ? "environment" : "environments"}
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {ENVIRONMENTS.map((env) => (
              <EnvironmentCard
                key={env}
                env={env}
                deployments={items.filter((d) => d.environment === env)}
                subjectOf={subjectOf}
                previousVersion={previousVersion}
                now={now}
                active={envFilter === env}
                onSelect={() => setEnvFilter(envFilter === env ? "all" : env)}
              />
            ))}
          </div>
        </section>

        <LedgerCard
          title="Deploy history"
          description={
            query.data?.nextCursor
              ? `Latest ${items.length} deploys`
              : `${items.length} ${items.length === 1 ? "deploy" : "deploys"}`
          }
          toolbar={
            <>
              <LedgerFilters
                facets={[
                  {
                    label: "Environment",
                    value: envFilter,
                    onChange: (v) => setEnvFilter(v as Environment | "all"),
                    options: [
                      { value: "all", label: "All environments", count: envCounts.all ?? 0 },
                      ...ENVIRONMENTS.map((e) => ({ value: e, label: ENV_LABEL[e], count: envCounts[e] ?? 0 })),
                    ],
                  },
                ]}
              />
              <LedgerSearch field="Deploy" value={search} onChange={setSearch} placeholder="App, version, commit…" />
              <LedgerClear
                disabled={!search && envFilter === "all" && outcome === "all"}
                onClick={() => {
                  setSearch("");
                  setEnvFilter("all");
                  setOutcome("all");
                }}
              />
            </>
          }
        >
          <FilterChips<Outcome>
            value={outcome}
            onChange={setOutcome}
            options={[
              { value: "all", label: "All", count: outcomeCounts.all },
              { value: "live", label: "Live", count: outcomeCounts.live },
              { value: "failed", label: "Failed", count: outcomeCounts.failed },
              { value: "rolled_back", label: "Rolled back", count: outcomeCounts.rolled_back },
            ]}
          />

          {pageRows.length === 0 ? (
            <p className="px-4 py-10 text-center text-[13px] text-muted-foreground">No deploys match these filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left">
                <thead>
                  <tr>
                    <SortHead label="Deploy" sortKey="deploy" sort={sort} onSort={toggle} />
                    <SortHead label="Environment" sortKey="environment" sort={sort} onSort={toggle} />
                    <SortHead label="Commit" />
                    <SortHead label="Status" sortKey="status" sort={sort} onSort={toggle} />
                    <SortHead label="Duration" sortKey="duration" sort={sort} onSort={toggle} />
                    <SortHead label="Trigger" />
                    <SortHead label="Started" sortKey="started" sort={sort} onSort={toggle} />
                    <SortHead label={<span className="sr-only">Actions</span>} />
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((d) => {
                    const subject = subjectOf(d);
                    return (
                      <tr key={d.id} className={ledgerRow}>
                        <td>
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-1.5 text-[13px]">
                              {subject.href ? (
                                <Link href={subject.href} className="truncate font-medium text-foreground hover:underline">
                                  {subject.name}
                                </Link>
                              ) : (
                                <span className="truncate font-medium text-foreground">{subject.name}</span>
                              )}
                              <span className="shrink-0 tabular-nums text-muted-foreground">{d.version}</span>
                            </div>
                            <div className="text-xs tabular-nums text-fg-subtle">{d.id.slice(0, 8)}</div>
                          </div>
                        </td>
                        <td>
                          <EnvChip env={d.environment} />
                        </td>
                        <td className="max-w-72">
                          <CommitCell d={d} />
                        </td>
                        <td>
                          <StatusPill status={STATUS_TONE[d.status]} className="w-[84px] justify-center">
                            {STATUS_LABEL[d.status]}
                          </StatusPill>
                        </td>
                        <td className="text-[13px] tabular-nums text-foreground">{formatDuration(durationMs(d, now))}</td>
                        <td className="text-[13px] text-muted-foreground">{triggerLabel(d)}</td>
                        <td>
                          <div className="text-[13px] tabular-nums text-foreground">
                            {absoluteTime(d.startedAt ?? d.createdAt)}
                          </div>
                          <div className="text-xs tabular-nums text-muted-foreground">
                            {relativeTime(d.startedAt ?? d.createdAt, now)}
                          </div>
                        </td>
                        <td>
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="xs" onClick={() => setLogsFor(d.id)}>
                              <ScrollText className="size-3.5" />
                              Logs
                            </Button>
                            <Button
                              variant="ghost"
                              size="xs"
                              className="text-muted-foreground hover:text-error"
                              disabled={rollback.isPending || isRunning(d)}
                              onClick={() => handleRollback(d.id)}
                            >
                              <RotateCcw className="size-3.5" />
                              Rollback
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <Pagination
            total={sorted.length}
            page={safePage}
            pageCount={pageCount}
            pageSize={pageSize}
            onPage={setPage}
            onPageSize={setPageSize}
          />
        </LedgerCard>
      </QueryState>

      <LogsDialog deploymentId={logsFor} onClose={() => setLogsFor(null)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Environment card
// ---------------------------------------------------------------------------

function EnvironmentCard({
  env,
  deployments,
  subjectOf,
  previousVersion,
  now,
  active,
  onSelect,
}: {
  env: Environment;
  deployments: Deployment[];
  subjectOf: (d: Deployment) => Subject;
  previousVersion: Map<string, string>;
  now: number;
  active: boolean;
  onSelect: () => void;
}) {
  // The newest deploy per service is what the environment is running (or trying to).
  const latestPerService = useMemo(() => {
    const seen = new Map<string, Deployment>();
    for (const d of deployments) if (!seen.has(d.serviceId)) seen.set(d.serviceId, d);
    return [...seen.values()];
  }, [deployments]);

  const running = latestPerService.filter(isRunning).length;
  const failing = latestPerService.filter((d) => d.status === "failed" || d.status === "unhealthy").length;
  const badge: { tone: Status; label: string } =
    latestPerService.length === 0
      ? { tone: "neutral", label: "no deploys" }
      : running > 0
        ? { tone: "deploy", label: running === 1 ? "deploying" : `${running} deploying` }
        : failing > 0
          ? { tone: "error", label: `${failing} failed` }
          : { tone: "ok", label: "healthy" };

  const latest = deployments[0];

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={cn(
        "surface-highlight flex min-w-0 flex-col rounded-xl border bg-card text-left shadow-xs transition-colors",
        active ? "border-border-strong ring-1 ring-border-strong" : "border-border hover:border-border-strong",
      )}
    >
      <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-foreground">{ENV_LABEL[env]}</div>
          <div className="truncate text-xs text-muted-foreground">
            <DotJoin
              parts={[
                <span key="e" className="tabular-nums">{env}</span>,
                `${latestPerService.length} ${latestPerService.length === 1 ? "service" : "services"}`,
              ]}
            />
          </div>
        </div>
        <StatusPill status={badge.tone}>{badge.label}</StatusPill>
      </div>

      {latest ? (
        <div className="flex flex-1 flex-col gap-2.5 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-foreground">
              <StatusDot status={STATUS_TONE[latest.status]} pulse={isRunning(latest)} />
              <span className="truncate">{subjectOf(latest).name}</span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{STATUS_LABEL[latest.status]}</span>
          </div>
          <div className="text-xs tabular-nums text-muted-foreground">
            <span className="text-foreground">{latest.version}</span>
            {previousVersion.get(latest.id) && <> from {previousVersion.get(latest.id)}</>}
          </div>
          <CommitCell d={latest} />
          <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-2.5 text-xs text-muted-foreground">
            <span className="truncate">{triggerLabel(latest)}</span>
            <span className="shrink-0 tabular-nums">
              {isRunning(latest)
                ? `Running ${formatDuration(durationMs(latest, now))}`
                : relativeTime(latest.finishedAt ?? latest.startedAt ?? latest.createdAt, now)}
            </span>
          </div>
        </div>
      ) : (
        <p className="flex flex-1 items-center px-4 py-6 text-xs text-muted-foreground">
          Nothing has deployed to {env} yet.
        </p>
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function CommitCell({ d }: { d: Deployment }) {
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
        <GitCommitHorizontal className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 tabular-nums text-foreground">{shortSha(d.commitSha)}</span>
        {d.commitMessage && <span className="truncate text-muted-foreground">{d.commitMessage}</span>}
      </div>
      {d.branch && (
        <div className="flex items-center gap-1.5 text-xs text-fg-subtle">
          <GitBranch className="size-3 shrink-0" />
          <span className="truncate">{d.branch}</span>
        </div>
      )}
    </div>
  );
}

/** Page numbers shown around the current one; the ends are always reachable. */
function pageWindow(page: number, count: number): (number | "gap")[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const keep = new Set([0, count - 1, page - 1, page, page + 1].filter((p) => p >= 0 && p < count));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("gap");
    out.push(p);
  });
  return out;
}

function Pagination({
  total,
  page,
  pageCount,
  pageSize,
  onPage,
  onPageSize,
}: {
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
}) {
  if (total === 0) return null;
  const from = page * pageSize + 1;
  const to = Math.min(total, from + pageSize - 1);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
      <div className="flex items-center gap-2">
        <span>Rows per page</span>
        <Select value={String(pageSize)} onValueChange={(v) => onPageSize(Number(v ?? pageSize))}>
          <SelectTrigger className="h-7 w-16 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZES.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-3">
        <span className="tabular-nums">
          {from} – {to} of {total} {total === 1 ? "deploy" : "deploys"}
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Go to previous page"
            disabled={page === 0}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          {pageWindow(page, pageCount).map((p, i) =>
            p === "gap" ? (
              <span key={`gap-${i}`} className="px-1 text-fg-subtle">
                …
              </span>
            ) : (
              <Button
                key={p}
                variant={p === page ? "outline" : "ghost"}
                size="icon"
                className="size-7 tabular-nums text-xs"
                aria-current={p === page ? "page" : undefined}
                onClick={() => onPage(p)}
              >
                {p + 1}
              </Button>
            ),
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Go to next page"
            disabled={page >= pageCount - 1}
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
