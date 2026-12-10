"use client";

// The workspace deploy feed — the Activity tab of `/apps`. Two questions, in the
// order somebody opening it asks them: "what is running in each environment right
// now" (one lane per value of the `Environment` enum, in promotion order, joined
// by a promote arrow), then "what happened" (the history, newest first,
// filterable by outcome).
//
// Everything is read from `GET /deployments`, which carries each deploy's build
// steps (`stages`) and author; the only derived values are the ones a reader
// would otherwise work out by scanning rows — the version a deploy replaced, its
// duration, and an environment's roll-up.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GitBranch,
  Loader2,
  MoreHorizontal,
  RotateCcw,
  Rocket,
  ScrollText,
  Workflow,
} from "lucide-react";
import {
  FilterChips,
  LedgerCard,
  LedgerClear,
  LedgerFilters,
  LedgerSearch,
  Pill,
  SortHead,
  StatusDot,
  StatusPill,
  ledgerRow,
  useSort,
  type Status, confirmAction, confirmEnvironmentAction } from "@/components/ops";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { LogsDialog } from "@/components/deployments/panels";
import { StageBar, segmentsOf, summarize } from "@/components/deployments/StageBar";
import { isApiError } from "@/lib/api";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import type { DeploymentStatus, Environment } from "@/lib/api/types";
import { useApplications } from "@/hooks/api/useApplications";
import {
  useDeployServices,
  useDeployments,
  useRollbackDeployment,
  useTriggerDeploy,
} from "@/hooks/api/useDeployments";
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

function initials(name: string): string {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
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
  /** the Application wrapping this service, when one does */
  appId: string | null;
  target: string | null;
}

export function DeployActivity() {
  const [logsFor, setLogsFor] = useState<string | null>(null);
  const [showServices, setShowServices] = useState(false);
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
  const trigger = useTriggerDeploy();

  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const anyRunning = items.some(isRunning);
  const now = useNow(anyRunning);

  /** serviceId → what a reader calls it: the Application wrapping it, else the deploy service. */
  const subjects = useMemo(() => {
    const map = new Map<string, Subject>();
    for (const s of servicesQuery.data?.items ?? []) {
      map.set(s.id, { name: s.name, appId: null, target: s.target?.name ?? null });
    }
    for (const a of appsQuery.data?.items ?? []) {
      if (!a.serviceId) continue;
      const prev = map.get(a.serviceId);
      map.set(a.serviceId, { name: a.name, appId: a.id, target: prev?.target ?? null });
    }
    return map;
  }, [servicesQuery.data, appsQuery.data]);
  const subjectOf = (d: Deployment): Subject =>
    subjects.get(d.serviceId) ?? { name: d.serviceId.slice(0, 8), appId: null, target: null };

  /** deployment id → the version it replaced (the last healthy one before it, same service + environment). */
  const previousVersion = useMemo(() => {
    const map = new Map<string, string>();
    const lastHealthy = new Map<string, string>();
    // newest first, so walk backwards and remember the last healthy version per lane
    for (let i = items.length - 1; i >= 0; i--) {
      const d = items[i];
      const lane = `${d.serviceId}:${d.environment}`;
      const prev = lastHealthy.get(lane);
      if (prev && prev !== d.version) map.set(d.id, prev);
      if (d.status === "healthy") lastHealthy.set(lane, d.version);
    }
    return map;
  }, [items]);

  const byEnv = useMemo(() => {
    const out = {} as Record<Environment, Deployment[]>;
    for (const env of ENVIRONMENTS) out[env] = items.filter((d) => d.environment === env);
    return out;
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
      return [subject, d.version, d.commitSha, d.commitMessage ?? "", d.branch ?? "", d.author?.name ?? ""].some((v) =>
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
      pipeline: (d: Deployment) => {
        const s = summarize(segmentsOf(d));
        return s.total ? s.passed / s.total : null;
      },
      duration: (d: Deployment) => durationMs(d, Date.now()),
      author: (d: Deployment) => d.author?.name ?? null,
      started: (d: Deployment) => (d.startedAt ?? d.createdAt) || null,
    },
    { key: "started", dir: "desc" },
  );

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);

  async function handleRollback(d: Deployment) {
    const confirmEnvironment = await confirmEnvironmentAction(
      { name: d.environment, slot: d.environment },
      {
        title: `Roll back ${subjectOf(d).name} in ${d.environment}?`,
        description: `Starts a new deployment of the last version that was healthy before ${d.version}. Nothing is deleted.`,
        confirmLabel: "Roll back",
      },
    );
    if (confirmEnvironment === null) return;
    try {
      await rollback.mutateAsync({ id: d.id, confirmEnvironment });
      toast.success("Rollback triggered");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Rollback failed");
    }
  }

  /** Ship to `to` exactly what is healthy in `from` — the release, never a rebuild. */
  async function handlePromote(from: Environment, to: Environment, ahead: Deployment[]) {
    const names = ahead.map((d) => `${subjectOf(d).name} ${d.version}`).join(", ");
    const ok = await confirmAction({
      title: `Promote ${ENV_LABEL[from]} to ${ENV_LABEL[to]}?`,
      description: `Ships to ${ENV_LABEL[to]} exactly what is healthy in ${ENV_LABEL[from]} now: ${names}.`,
      confirmLabel: "Promote",
      ...(to === "production" ? { typed: ENV_LABEL[to], tone: "danger" as const } : {}),
    });
    if (!ok) return;
    const results = await Promise.allSettled(
      ahead.map((d) =>
        trigger.mutateAsync({
          id: d.serviceId,
          environment: to,
          ...(d.releaseId ? { releaseId: d.releaseId } : { version: d.version, commitSha: d.commitSha }),
        }),
      ),
    );
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    if (failed.length === 0) toast.success(`Promoting ${ahead.length} to ${ENV_LABEL[to]}`);
    else {
      const reason = failed[0].reason;
      toast.error(
        `${failed.length} of ${ahead.length} could not be promoted: ${isApiError(reason) ? reason.message : "request failed"}`,
      );
    }
  }

  const servicesTotal = new Set(items.map((d) => d.serviceId)).size;
  const envsInUse = ENVIRONMENTS.filter((e) => byEnv[e].length > 0).length;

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
        <section aria-label="Environments" className="rounded-xl border border-border bg-muted/50 p-1">
          <header className="flex items-center justify-between gap-3 px-3.5 pb-3 pt-2.5">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">Environments</h2>
              <p className="text-xs tabular-nums text-muted-foreground">
                {servicesTotal} {servicesTotal === 1 ? "service" : "services"} across {envsInUse}{" "}
                {envsInUse === 1 ? "environment" : "environments"}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5"
              aria-expanded={showServices}
              onClick={() => setShowServices((v) => !v)}
            >
              Services
              <ChevronDown className={cn("size-3.5 transition-transform", showServices && "rotate-180")} />
            </Button>
          </header>

          <div className="grid grid-cols-1 gap-1 @4xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] @4xl:gap-0">
            {ENVIRONMENTS.map((env, i) => {
              const next = ENVIRONMENTS[i + 1];
              return (
                <div key={env} className="contents">
                  <EnvironmentLane
                    env={env}
                    deployments={byEnv[env]}
                    subjectOf={subjectOf}
                    previousVersion={previousVersion}
                    now={now}
                    expanded={showServices}
                    rollbackPending={rollback.isPending}
                    onShowHistory={() => setEnvFilter(env)}
                    onLogs={setLogsFor}
                    onRollback={handleRollback}
                  />
                  {next && (
                    <PromoteArrow
                      from={env}
                      to={next}
                      fromDeploys={byEnv[env]}
                      toDeploys={byEnv[next]}
                      busy={trigger.isPending}
                      onPromote={handlePromote}
                    />
                  )}
                </div>
              );
            })}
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
              <LedgerSearch field="Deploy" value={search} onChange={setSearch} placeholder="App, version, commit, author…" />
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
              <table className="w-full min-w-[1080px] text-left">
                <thead>
                  <tr>
                    <SortHead label="Deploy" sortKey="deploy" sort={sort} onSort={toggle} />
                    <SortHead label="Commit" />
                    <SortHead label="Status" sortKey="status" sort={sort} onSort={toggle} />
                    <SortHead label="Pipeline" sortKey="pipeline" sort={sort} onSort={toggle} />
                    <SortHead label="Duration" sortKey="duration" sort={sort} onSort={toggle} />
                    <SortHead label="Author" sortKey="author" sort={sort} onSort={toggle} />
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
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <SubjectName subject={subject} />
                            <span className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
                              <span>{d.version}</span>
                              <span aria-hidden className="size-1 rounded-full bg-muted-foreground/40" />
                              <span className="capitalize">{d.environment}</span>
                              <span aria-hidden className="size-1 rounded-full bg-muted-foreground/40" />
                              <span className="text-fg-subtle">{d.id.slice(0, 8)}</span>
                            </span>
                          </div>
                        </td>
                        <td className="max-w-72">
                          <CommitLine d={d} />
                        </td>
                        <td>
                          <StatusPill status={STATUS_TONE[d.status]} className="w-[88px] justify-center">
                            {isRunning(d) && <Loader2 className="size-3 animate-spin" />}
                            {STATUS_LABEL[d.status]}
                          </StatusPill>
                        </td>
                        <td>
                          <PipelineCell d={d} subject={subject} />
                        </td>
                        <td className="text-[13px] tabular-nums text-foreground">{formatDuration(durationMs(d, now))}</td>
                        <td>
                          <AuthorChip d={d} />
                        </td>
                        <td>
                          <div className="text-[13px] tabular-nums text-foreground">
                            {absoluteTime(d.startedAt ?? d.createdAt)}
                          </div>
                          <div className="text-xs tabular-nums text-muted-foreground">
                            {relativeTime(d.startedAt ?? d.createdAt, now)}
                          </div>
                        </td>
                        <td>
                          <div className="flex justify-end gap-0.5">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-7"
                              aria-label={`Logs, ${d.id.slice(0, 8)}`}
                              title="Logs"
                              onClick={() => setLogsFor(d.id)}
                            >
                              <ScrollText className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-7 text-muted-foreground hover:text-error"
                              aria-label={`Roll back, ${d.id.slice(0, 8)}`}
                              title="Roll back"
                              disabled={rollback.isPending || isRunning(d)}
                              onClick={() => handleRollback(d)}
                            >
                              <RotateCcw className="size-3.5" />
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
// Environment lane
// ---------------------------------------------------------------------------

/** The newest deploy per service — what the environment is running, or trying to. */
function latestPerService(deployments: Deployment[]): Deployment[] {
  const seen = new Map<string, Deployment>();
  for (const d of deployments) if (!seen.has(d.serviceId)) seen.set(d.serviceId, d);
  return [...seen.values()];
}

/** The newest healthy deploy per service — what is actually serving. */
function healthyPerService(deployments: Deployment[]): Map<string, Deployment> {
  const seen = new Map<string, Deployment>();
  for (const d of deployments) if (d.status === "healthy" && !seen.has(d.serviceId)) seen.set(d.serviceId, d);
  return seen;
}

function EnvironmentLane({
  env,
  deployments,
  subjectOf,
  previousVersion,
  now,
  expanded,
  rollbackPending,
  onShowHistory,
  onLogs,
  onRollback,
}: {
  env: Environment;
  deployments: Deployment[];
  subjectOf: (d: Deployment) => Subject;
  previousVersion: Map<string, string>;
  now: number;
  expanded: boolean;
  rollbackPending: boolean;
  onShowHistory: () => void;
  onLogs: (id: string) => void;
  onRollback: (d: Deployment) => void;
}) {
  const current = useMemo(() => latestPerService(deployments), [deployments]);
  const running = current.filter(isRunning).length;
  const failing = current.filter((d) => d.status === "failed" || d.status === "unhealthy").length;
  const badge: { tone: Status; label: string } =
    current.length === 0
      ? { tone: "neutral", label: "no deploys" }
      : running > 0
        ? { tone: "deploy", label: running === 1 ? "deploying" : `${running} deploying` }
        : failing > 0
          ? { tone: "error", label: `${failing} failed` }
          : { tone: "ok", label: "healthy" };

  // The hero is what a reader wants first: a rollout in flight, else the newest deploy.
  const hero = deployments.find(isRunning) ?? deployments[0];
  const targets = [...new Set(current.map((d) => subjectOf(d).target).filter((t): t is string => !!t))];

  return (
    <div
      data-lane={env}
      className="surface-highlight flex min-w-0 grow flex-col gap-4 rounded-lg border border-border bg-card px-4 py-3.5 shadow-xs"
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="truncate text-sm font-medium text-foreground">{ENV_LABEL[env]}</h3>
            <StatusPill status={badge.tone}>{badge.label}</StatusPill>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon" className="-me-1.5 size-7" aria-label={`${ENV_LABEL[env]} actions`} />}
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem className="text-xs" onClick={onShowHistory}>
                <Rocket className="size-3.5" />
                Show in history
              </DropdownMenuItem>
              <DropdownMenuItem className="text-xs" disabled={!hero} onClick={() => hero && onLogs(hero.id)}>
                <ScrollText className="size-3.5" />
                Latest deploy logs
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-xs"
                disabled={!hero || isRunning(hero) || rollbackPending}
                onClick={() => hero && onRollback(hero)}
              >
                <RotateCcw className="size-3.5" />
                Roll back latest
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className="truncate">{env}</span>
          {targets.length > 0 && (
            <>
              <span aria-hidden className="size-1 shrink-0 rounded-full bg-muted-foreground/40" />
              <span className="truncate">{targets.join(", ")}</span>
            </>
          )}
        </p>
      </div>

      {hero ? (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <SubjectName subject={subjectOf(hero)} />
            <StatusPill status={STATUS_TONE[hero.status]}>
              {isRunning(hero) && <Loader2 className="size-3 animate-spin" />}
              {STATUS_LABEL[hero.status]}
            </StatusPill>
          </div>
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="text-xl font-semibold tracking-tight tabular-nums text-foreground">{hero.version}</span>
            {previousVersion.get(hero.id) && (
              <span className="truncate text-xs text-muted-foreground">from {previousVersion.get(hero.id)}</span>
            )}
          </div>
          <CommitLine d={hero} />
          <PipelineLine d={hero} />
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <AuthorChip d={hero} />
            <span aria-hidden className="size-1 shrink-0 rounded-full bg-muted-foreground/40" />
            <span className="shrink-0 whitespace-nowrap tabular-nums">
              {isRunning(hero)
                ? `Running ${formatDuration(durationMs(hero, now))}`
                : relativeTime(hero.finishedAt ?? hero.startedAt ?? hero.createdAt, now)}
            </span>
          </div>
        </div>
      ) : (
        <p className="py-6 text-xs text-muted-foreground">Nothing has deployed to {env} yet.</p>
      )}

      {expanded && (
        <div className="-mx-4 -mb-3.5 border-t border-border">
          <p className="px-4 pb-1 pt-2.5 text-xs text-muted-foreground">
            Running now · {current.length} {current.length === 1 ? "service" : "services"}
          </p>
          {current.length === 0 ? (
            <p className="px-4 pb-3 text-xs text-fg-subtle">No services.</p>
          ) : (
            <ul className="pb-1.5">
              {current.map((d) => (
                <li key={d.id} className="flex min-w-0 items-center gap-2 px-4 py-1.5 hover:bg-muted/40">
                  <StatusDot status={STATUS_TONE[d.status]} />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-baseline gap-1.5 text-[13px]">
                      <SubjectName subject={subjectOf(d)} bare />
                      <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{d.version}</span>
                    </div>
                    <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="shrink-0 tabular-nums text-foreground/80">{shortSha(d.commitSha)}</span>
                      <span className="truncate">{d.commitMessage ?? d.branch ?? ""}</span>
                    </div>
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-fg-subtle">
                    {relativeTime(d.finishedAt ?? d.startedAt ?? d.createdAt, now)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function PromoteArrow({
  from,
  to,
  fromDeploys,
  toDeploys,
  busy,
  onPromote,
}: {
  from: Environment;
  to: Environment;
  fromDeploys: Deployment[];
  toDeploys: Deployment[];
  busy: boolean;
  onPromote: (from: Environment, to: Environment, ahead: Deployment[]) => void;
}) {
  // A service is "ahead" when what serves in `from` is not what serves in `to`.
  const ahead = useMemo(() => {
    const target = healthyPerService(toDeploys);
    return [...healthyPerService(fromDeploys).values()].filter(
      (d) => target.get(d.serviceId)?.version !== d.version,
    );
  }, [fromDeploys, toDeploys]);
  const toRunning = latestPerService(toDeploys).some(isRunning);
  const disabled = busy || toRunning || ahead.length === 0;
  const label = toRunning
    ? `Promote ${ENV_LABEL[from]} to ${ENV_LABEL[to]}, ${ENV_LABEL[to]} rolling out`
    : ahead.length === 0
      ? `Promote ${ENV_LABEL[from]} to ${ENV_LABEL[to]}, nothing ahead`
      : `Promote ${ENV_LABEL[from]} to ${ENV_LABEL[to]}, ${ahead.length} ahead of ${ENV_LABEL[to]}`;

  return (
    <div className="flex items-center justify-center py-1 @4xl:px-1.5 @4xl:py-0">
      <Button
        variant="outline"
        size="icon"
        className="relative size-7"
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={() => onPromote(from, to, ahead)}
      >
        <span className="flex rotate-90 @4xl:rotate-0">
          <ArrowRight className="size-3.5" />
        </span>
        {ahead.length > 0 && !toRunning && (
          <span className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-foreground text-[10px] font-medium tabular-nums text-background">
            {ahead.length}
          </span>
        )}
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function SubjectName({ subject, bare }: { subject: Subject; bare?: boolean }) {
  const body = (
    <span className="flex min-w-0 items-center gap-2">
      {!bare && <Box className="size-4 shrink-0 text-muted-foreground" />}
      <span className="truncate">{subject.name}</span>
    </span>
  );
  const cls = "flex min-w-0 text-sm font-medium text-foreground underline-offset-2";
  return subject.appId ? (
    <Link href={`/apps/${subject.appId}`} className={cn(cls, "transition-colors hover:underline")}>
      {body}
    </Link>
  ) : (
    <span className={cls}>{body}</span>
  );
}

function CommitLine({ d }: { d: Deployment }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <div className="flex min-w-0 items-center gap-2">
        <Pill className="shrink-0 tabular-nums">{shortSha(d.commitSha)}</Pill>
        <span className="min-w-0 truncate text-sm text-muted-foreground">{d.commitMessage ?? "—"}</span>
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

/** The lane's stage line: the bar, then where it is — "4/6", "Failed at test", "Running build". */
function PipelineLine({ d }: { d: Deployment }) {
  const segs = segmentsOf(d);
  const s = summarize(segs);
  const tail = s.failedAt ? `Failed at ${s.failedAt}` : s.runningAt ? s.runningAt : `${s.passed}/${s.total}`;
  return (
    <div className="flex min-h-6 min-w-0 items-center gap-2">
      <StageBar segments={segs} />
      <span className={cn("max-w-[45%] shrink-0 truncate text-xs tabular-nums", s.failedAt ? "text-error" : "text-foreground")}>
        {tail}
      </span>
    </div>
  );
}

/** The history's Pipeline column: bar + n/N, opening the app's builds when there is one. */
function PipelineCell({ d, subject }: { d: Deployment; subject: Subject }) {
  const segs = segmentsOf(d);
  const s = summarize(segs);
  const body = (
    <>
      <StageBar segments={segs} className="w-20 flex-none" />
      <span className={cn("text-xs tabular-nums", s.failedAt ? "text-error" : "text-foreground")}>
        {s.passed}/{s.total}
      </span>
    </>
  );
  if (d.run && subject.appId) {
    return (
      <Link
        href={`/apps/${subject.appId}/pipeline`}
        aria-label={`${s.sentence}, open pipeline`}
        title={s.sentence}
        className="flex w-fit items-center gap-2 rounded-md px-1 py-0.5 -mx-1 hover:bg-muted/60"
      >
        {body}
        <Workflow className="size-3 text-fg-subtle" />
      </Link>
    );
  }
  return (
    <span className="flex w-fit items-center gap-2" title={s.sentence}>
      {body}
    </span>
  );
}

function AuthorChip({ d }: { d: Deployment }) {
  const author = d.author;
  if (!author) {
    return <span className="text-xs text-muted-foreground">{triggerLabel(d)}</span>;
  }
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={triggerLabel(d)}>
      <Avatar size="sm" className="size-4">
        {author.avatarUrl && <AvatarImage src={author.avatarUrl} alt="" />}
        <AvatarFallback className="text-[8px]">{initials(author.name)}</AvatarFallback>
      </Avatar>
      <span className="truncate">{author.name}</span>
    </span>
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
                className="size-7 text-xs tabular-nums"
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
