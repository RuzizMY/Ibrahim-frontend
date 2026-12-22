"use client";

// The application overview, in the order somebody asks: is it healthy (numbers),
// does anything need me, what just happened, can I trust the release, and the
// handful of facts that say what this app is. One line per item; the sentence
// behind an item is its tooltip, and the evidence is one click away.
//
// Nothing is judged here — verdict, findings, checks and runtime come from
// `GET /applications/:id/overview`, the numbers from `…/metrics`, the activity
// from `…/story` and the deploy timeline.

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Cpu, ExternalLink, Gauge, Loader2, Server, ShieldCheck, TriangleAlert, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Frame,
  Legend,
  Meta,
  StatCard,
  StatDetail,
  StatusDot,
  TickStrip,
  TrendLine,
  ValueBars,
  type Status,
  confirmEnvironmentAction,
} from "@/components/ops";
import { useOpenAttempt } from "@/components/apps/useOpenAttempt";
import { toast } from "@/components/api/toast";
import { Evidence, useLinkContext } from "@/components/apps/story/Evidence";
import { SafetySetupAction } from "@/components/apps/story/SafetySetupSheet";
import { PhaseBadge, isInFlight } from "@/components/apps/DeployTimeline";
import {
  useAppDomains,
  useAppMetrics,
  useAppOverview,
  useAppStory,
  useAppTimeline,
  useApplication,
} from "@/hooks/api/useApplications";
import { useRollbackDeployment } from "@/hooks/api/useDeployments";
import { queryKeys } from "@/hooks/api/queryKeys";
import type {
  AppEnvironment,
  ConfidenceItem,
  MetricPoint,
  Recommendation,
  RuntimeFacet,
} from "@/lib/api/endpoints/applications";
import { useAppContextStore, useAppScope } from "@/lib/app-context";
import { relativeTime } from "@/lib/infra-format";
import { cn } from "@/lib/utils";

/** The overview for the context bar's environment and range — one query, shared by every panel. */
export function useScopedOverview(appId: string) {
  const scope = useAppScope(appId);
  return useAppOverview(appId, {
    ...(scope.environmentId ? { environmentId: scope.environmentId } : {}),
    range: scope.range,
  });
}

const CONFIDENCE_TONE: Record<ConfidenceItem["state"], Status> = {
  pass: "ok",
  fail: "error",
  warn: "warn",
  running: "deploy",
  unknown: "neutral",
};

// ── 1. Health ──────────────────────────────────────────────────────────────

const lastValue = (points: MetricPoint[] | undefined, pick: (p: MetricPoint) => number | null | undefined = (p) => p.value) => {
  for (let i = (points?.length ?? 0) - 1; i >= 0; i--) {
    const v = pick(points![i]!);
    if (v != null) return v;
  }
  return null;
};

const sum = (points: MetricPoint[] | undefined) => {
  const nums = (points ?? []).map((p) => p.value).filter((v): v is number => v != null);
  return nums.length ? nums.reduce((a, b) => a + b, 0) : null;
};

function fmtMs(v: number | null) {
  if (v == null) return { value: "—" };
  return v >= 1000 ? { value: (v / 1000).toFixed(2), unit: "s" } : { value: String(Math.round(v)), unit: "ms" };
}

function fmtCpu(v: number | null) {
  if (v == null) return { value: "—" };
  return v >= 1000 ? { value: (v / 1000).toFixed(2), unit: "cores" } : { value: String(Math.round(v)), unit: "m" };
}

function fmtBytes(v: number | null) {
  if (v == null) return null;
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = v;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

/** The point with the highest value, and when — "Peak 1.2 s · 3h ago". */
const peakOf = (
  points: MetricPoint[] | undefined,
  pick: (p: MetricPoint) => number | null | undefined = (p) => p.value,
) => {
  let best: { v: number; at: string } | null = null;
  for (const p of points ?? []) {
    const v = pick(p);
    if (v != null && (!best || v > best.v)) best = { v, at: p.time };
  }
  return best;
};

const joinUnit = (f: { value: string; unit?: string }) =>
  f.unit ? `${f.value} ${f.unit}` : f.value;

export function OverviewHealth({ appId }: { appId: string }) {
  const scope = useAppScope(appId);
  const metrics = useAppMetrics(appId, {
    ...(scope.environmentId ? { environmentId: scope.environmentId } : {}),
    range: scope.range,
  });
  const overview = useScopedOverview(appId);
  const m = metrics.data;
  const o = overview.data;
  const off = (k: keyof NonNullable<typeof m>["sources"]) =>
    m?.sources[k] === "none";
  const loading = metrics.isLoading;
  const notCollected = loading ? "loading…" : "not collected yet";
  const range = `last ${scope.range}`;

  const p95 = (p: MetricPoint) => p.p95 ?? p.value;
  const latencyPoints = m?.series.latency;
  const latencyNow = lastValue(latencyPoints, p95);
  const latencyPeak = peakOf(latencyPoints, p95);
  const latencyAll = (latencyPoints ?? [])
    .map(p95)
    .filter((v): v is number => v != null);
  const latencyAvg = latencyAll.length
    ? latencyAll.reduce((a, b) => a + b, 0) / latencyAll.length
    : null;

  const errorPoints = m?.series.errors;
  const failed = sum(errorPoints);
  const failedBuckets = (errorPoints ?? []).filter(
    (p) => (p.value ?? 0) > 0,
  ).length;
  const lastFailure = [...(errorPoints ?? [])]
    .reverse()
    .find((p) => (p.value ?? 0) > 0);

  const instances = m?.current.instances ?? lastValue(m?.series.instances);
  const restarts = m?.current.restarts ?? lastValue(m?.series.restarts);
  const instancePeak = peakOf(m?.series.instances);

  const cpuNow = m?.current.cpu ?? lastValue(m?.series.cpu);
  const cpuPeak = peakOf(m?.series.cpu);
  const memory = fmtBytes(m?.current.memory ?? lastValue(m?.series.memory));

  const checks = o?.confidence ?? [];
  const checkCount = (state: ConfidenceItem["state"]) =>
    checks.filter((c) => c.state === state).length;
  const passing = checkCount("pass");
  const worstCheck =
    checks.find((c) => c.state === "fail") ??
    checks.find((c) => c.state === "warn") ??
    null;

  const card = "transition-colors hover:border-border-strong";
  const metricsHref = `/apps/${appId}/metrics`;
  const linked = (href: string, node: ReactNode) => (
    <Link
      href={href}
      className="flex min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:flex-1"
    >
      {node}
    </Link>
  );

  return (
    <section aria-label="Health" className="space-y-2.5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-sm font-medium text-foreground">Health</h2>
        <span className="text-xs text-muted-foreground">{range}</span>
        {o?.headline && (
          <p
            className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground"
            title={o.headline}
          >
            {o.headline}
          </p>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-5">
        {linked(
          metricsHref,
          <StatCard
            className={card}
            icon={<Gauge />}
            title="Response time"
            subtitle={`p95, ${range}`}
            value={latencyNow == null ? "—" : joinUnit(fmtMs(latencyNow))}
            context={
              latencyNow == null
                ? off("latency")
                  ? notCollected
                  : undefined
                : "now"
            }
            detail={
              latencyPeak ? (
                <StatDetail
                  label="Slowest"
                  aside={relativeTime(latencyPeak.at)}
                >
                  {joinUnit(fmtMs(latencyPeak.v))}
                </StatDetail>
              ) : undefined
            }
            chart={<TrendLine values={(latencyPoints ?? []).map(p95)} />}
            footer={
              latencyAvg != null ? (
                <>
                  <span className="tabular-nums">
                    avg {joinUnit(fmtMs(latencyAvg))}
                  </span>
                  {latencyAll.length > 0 && (
                    <span className="tabular-nums">
                      fastest {joinUnit(fmtMs(Math.min(...latencyAll)))}
                    </span>
                  )}
                </>
              ) : (
                <span>
                  {off("latency")
                    ? "Add a domain or telemetry to measure it"
                    : "No requests measured"}
                </span>
              )
            }
          />,
        )}

        {linked(
          metricsHref,
          <StatCard
            className={card}
            icon={<TriangleAlert />}
            title="Failed checks"
            subtitle={range}
            value={failed == null ? "—" : Math.round(failed).toLocaleString()}
            context={failed == null && off("errors") ? notCollected : undefined}
            badge={
              failed == null
                ? null
                : failed > 0
                  ? { status: "error", label: "failing" }
                  : { status: "ok", label: "none failed" }
            }
            detail={
              lastFailure ? (
                <StatDetail
                  label="Last failure"
                  aside={relativeTime(lastFailure.time)}
                >
                  {Math.round(lastFailure.value ?? 0).toLocaleString()} in one
                  interval
                </StatDetail>
              ) : undefined
            }
            chart={
              <ValueBars
                values={(errorPoints ?? []).map((p) => p.value)}
                status="error"
              />
            }
            footer={
              failed != null ? (
                <Legend
                  keepZero
                  items={[
                    {
                      status: "error",
                      label:
                        failedBuckets === 1
                          ? "interval with failures"
                          : "intervals with failures",
                      value: failedBuckets,
                    },
                  ]}
                />
              ) : (
                <span>Nothing probes this environment yet</span>
              )
            }
          />,
        )}

        {linked(
          `/apps/${appId}/scaling`,
          <StatCard
            className={card}
            icon={<Server />}
            title="Instances"
            subtitle="running now"
            value={instances == null ? "—" : String(instances)}
            context={
              instances == null && off("instances") ? notCollected : undefined
            }
            badge={
              restarts == null
                ? null
                : restarts > 0
                  ? {
                      status: "warn",
                      label: `${restarts} restart${restarts === 1 ? "" : "s"}`,
                    }
                  : { status: "ok", label: "steady" }
            }
            detail={
              instancePeak &&
              instances != null &&
              instancePeak.v !== instances ? (
                <StatDetail label="Most" aside={relativeTime(instancePeak.at)}>
                  {instancePeak.v} running
                </StatDetail>
              ) : undefined
            }
            chart={
              <TickStrip
                items={[
                  ...Array.from(
                    {
                      length: Math.max(
                        0,
                        (instances ?? 0) -
                          Math.min(restarts ?? 0, instances ?? 0),
                      ),
                    },
                    () => "ok" as Status,
                  ),
                  ...Array.from(
                    { length: Math.min(restarts ?? 0, instances ?? 0) },
                    () => "warn" as Status,
                  ),
                ]}
              />
            }
            footer={
              instances != null ? (
                <Legend
                  keepZero
                  items={[
                    { status: "ok", label: "running", value: instances },
                    {
                      status: "warn",
                      label: restarts === 1 ? "restart" : "restarts",
                      value: restarts ?? 0,
                    },
                  ]}
                />
              ) : (
                <span>Instance counts come from the deploy target</span>
              )
            }
          />,
        )}

        {linked(
          metricsHref,
          <StatCard
            className={card}
            icon={<Cpu />}
            title="CPU"
            subtitle={`across every instance, ${range}`}
            value={cpuNow == null ? "—" : joinUnit(fmtCpu(cpuNow))}
            context={
              cpuNow == null ? (off("cpu") ? notCollected : undefined) : "now"
            }
            detail={
              cpuPeak ? (
                <StatDetail label="Busiest" aside={relativeTime(cpuPeak.at)}>
                  {joinUnit(fmtCpu(cpuPeak.v))}
                </StatDetail>
              ) : undefined
            }
            chart={
              <TrendLine values={(m?.series.cpu ?? []).map((p) => p.value)} />
            }
            footer={
              <span className="tabular-nums">
                {memory ? `${memory} memory in use` : "Memory not reported"}
              </span>
            }
          />,
        )}

        {linked(
          "#release-checks",
          <StatCard
            className={card}
            icon={<ShieldCheck />}
            title="Release checks"
            subtitle="tests, scans, signing, load"
            value={o ? String(passing) : "—"}
            context={checks.length ? `of ${checks.length} passing` : undefined}
            badge={
              !o || checks.length === 0
                ? null
                : checkCount("fail") > 0
                  ? { status: "error", label: "blocked" }
                  : checkCount("warn") > 0
                    ? { status: "warn", label: "caution" }
                    : passing === checks.length
                      ? { status: "ok", label: "ready" }
                      : { status: "neutral", label: "incomplete" }
            }
            detail={
              worstCheck ? (
                <StatDetail
                  label={worstCheck.state === "fail" ? "Failing" : "Warning"}
                >
                  <span title={worstCheck.detail}>{worstCheck.label}</span>
                </StatDetail>
              ) : undefined
            }
            chart={
              <TickStrip items={checks.map((c) => CONFIDENCE_TONE[c.state])} />
            }
            footer={
              <Legend
                keepZero
                items={[
                  { status: "ok", label: "passing", value: passing },
                  {
                    status: "error",
                    label: "failing",
                    value: checkCount("fail"),
                  },
                  {
                    status: "warn",
                    label: "warning",
                    value: checkCount("warn"),
                  },
                  {
                    status: "deploy",
                    label: "running",
                    value: checkCount("running"),
                  },
                  {
                    status: "neutral",
                    label: "not checked",
                    value: checkCount("unknown"),
                  },
                ]}
              />
            }
          />,
        )}
      </div>
    </section>
  );
}

// ── 2. Needs attention ─────────────────────────────────────────────────────

const ATTENTION_SHOWN = 3;

export function OverviewAttention({
  appId,
  shownFailureId,
}: {
  appId: string;
  /** the failure the page already names above — not listed a second time */
  shownFailureId?: string;
}) {
  const ctx = useLinkContext(appId);
  const o = useScopedOverview(appId).data;
  const [all, setAll] = useState(false);
  if (!o) return null;

  // findings first, then the steps that answer them — one list, one line each
  const items: { id: string; tone: Status; title: string; hint: string | null; link: typeof o.attention[number]["link"]; rec?: Recommendation }[] = [
    ...o.attention.filter((a) => a.id !== `failure:${shownFailureId}`).map((a) => ({
      id: a.id,
      tone: (a.severity === "info" ? "info" : a.severity) as Status,
      title: a.title,
      hint: a.evidence,
      link: a.link,
    })),
    ...o.recommendations.map((r) => ({ id: r.id, tone: "info" as Status, title: r.title, hint: r.reason, link: r.link, rec: r })),
  ];
  if (items.length === 0) return null;
  const shown = all ? items : items.slice(0, ATTENTION_SHOWN);

  return (
    <Frame crumbs={[`Needs attention (${items.length})`]}>
      <ul className="-mx-1">
        {shown.map((it) => (
          <li key={it.id} className="flex min-h-9 items-center gap-2.5 border-b border-border px-1 py-1.5 text-[13px] last:border-b-0">
            <StatusDot status={it.tone} />
            <span className="min-w-0 flex-1 truncate" title={it.hint ?? undefined}>
              <Evidence link={it.link} ctx={ctx} className="text-foreground">
                {it.title}
              </Evidence>
            </span>
            {it.rec?.action?.kind === "rollback" && <RollbackButton appId={appId} rec={it.rec} />}
          </li>
        ))}
      </ul>
      {items.length > ATTENTION_SHOWN && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="pt-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          {all ? "Show less" : `${items.length - ATTENTION_SHOWN} more`}
        </button>
      )}
    </Frame>
  );
}

function RollbackButton({ appId, rec }: { appId: string; rec: Recommendation }) {
  const rollback = useRollbackDeployment();
  const openAttempt = useOpenAttempt(appId);
  const qc = useQueryClient();
  // the overview's recommendations are about the context bar's environment
  const scope = useAppScope(appId);
  const envs = useApplication(appId).data?.environments ?? [];
  const environment =
    envs.find((e) => e.id === scope.environmentId) ?? envs.find((e) => e.slot === "production") ?? envs[0] ?? null;
  if (rec.action?.kind !== "rollback") return null;
  const { fromDeploymentId, toVersion } = rec.action;
  return (
    <Button
      variant="outline"
      size="xs"
      disabled={rollback.isPending}
      onClick={async () => {
        const confirmEnvironment = await confirmEnvironmentAction(environment, {
          title: `Roll back ${environment?.name ?? ""} to ${toVersion}?`.replace("  ", " "),
          description: `Starts a new deployment of ${toVersion}. The current version stops serving; it stays in the history.`,
          confirmLabel: "Roll back",
        });
        if (confirmEnvironment === null) return;
        rollback.mutate({ id: fromDeploymentId, confirmEnvironment }, {
          onSuccess: (started) => {
            toast.success(`Rolling back to ${toVersion}`);
            void qc.invalidateQueries({ queryKey: queryKeys.application(appId) });
            openAttempt({ deploymentId: started.id });
          },
          onError: (err) => toast.error(err instanceof Error ? err.message : "Rollback failed to start"),
        });
      }}
    >
      {rollback.isPending ? <Loader2 className="size-3 animate-spin" /> : <Undo2 className="size-3" />}
      Roll back to {toVersion}
    </Button>
  );
}

// ── 3. Recent activity ─────────────────────────────────────────────────────

const ACTIVITY_SHOWN = 5;

export function OverviewActivity({ appId }: { appId: string }) {
  const scope = useAppScope(appId);
  const ctx = useLinkContext(appId);
  const timeline = useAppTimeline(appId).data;
  const story = useAppStory(appId, {
    ...(scope.environmentId ? { environmentId: scope.environmentId } : {}),
    range: "7d",
  });
  const attempt = timeline && isInFlight(timeline.phase) ? timeline.attempts[0] : null;
  const ref = attempt?.deploymentId ?? attempt?.runId ?? null;
  const entries = (story.data?.entries ?? []).slice(0, ACTIVITY_SHOWN);

  return (
    <Frame
      crumbs={["Recent activity"]}
      right={
        <Link href={`/apps/${appId}/deployments`} className="text-xs text-muted-foreground transition-colors hover:text-foreground">
          All deployments →
        </Link>
      }
    >
      <ul className="-mx-1">
        {attempt && timeline && (
          <li className="flex min-h-9 items-center gap-2.5 border-b border-border px-1 py-1.5 text-[13px]">
            <PhaseBadge phase={timeline.phase} className="w-[84px] justify-center" />
            {ref ? (
              <Link href={`/apps/${appId}/deployments/${ref}`} className="min-w-0 flex-1 truncate text-foreground hover:underline">
                Deploy in progress
              </Link>
            ) : (
              <span className="min-w-0 flex-1 truncate text-foreground">Deploy in progress</span>
            )}
            <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{relativeTime(attempt.startedAt)}</span>
          </li>
        )}
        {entries.map((e) => (
          <li key={e.id} className="flex min-h-9 items-center gap-2.5 border-b border-border px-1 py-1.5 text-[13px] last:border-b-0">
            <StatusDot status={e.tone} />
            <span className="min-w-0 flex-1 truncate" title={e.detail ?? undefined}>
              <Evidence link={e.link} ctx={ctx} className="text-foreground">
                {e.title}
              </Evidence>
            </span>
            <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{relativeTime(e.at)}</span>
          </li>
        ))}
      </ul>
      {!attempt && entries.length === 0 && (
        <p className="py-4 text-center text-xs text-muted-foreground">
          {story.isLoading ? "Loading…" : "Nothing in the last 7 days."}
        </p>
      )}
    </Frame>
  );
}

// ── 4. Release checks ──────────────────────────────────────────────────────

export function OverviewChecks({ appId }: { appId: string }) {
  const ctx = useLinkContext(appId);
  const o = useScopedOverview(appId).data;
  const items = o?.confidence ?? [];
  const passed = items.filter((c) => c.state === "pass").length;

  return (
    <div id="release-checks" className="scroll-mt-4">
      <Frame crumbs={["Release checks"]} right={items.length ? <Meta parts={[`${passed} of ${items.length} passing`]} /> : undefined}>
        <ul className="-mx-1">
          {items.map((c) => (
            <li key={c.id} className="flex min-h-9 items-center gap-2.5 border-b border-border px-1 py-1.5 text-[13px] last:border-b-0">
              <StatusDot status={CONFIDENCE_TONE[c.state]} />
              <span className="min-w-0 flex-1 truncate" title={c.detail}>
                <Evidence link={c.link} ctx={ctx} className="text-foreground">
                  {c.label}
                </Evidence>
              </span>
              <SafetySetupAction appId={appId} item={c} />
            </li>
          ))}
        </ul>
        {!o && <p className="py-4 text-center text-xs text-muted-foreground">Loading…</p>}
      </Frame>
    </div>
  );
}

// ── 5. Facts ───────────────────────────────────────────────────────────────

export function OverviewFacts({ appId, environment }: { appId: string; environment: AppEnvironment | null }) {
  const ctx = useLinkContext(appId);
  const app = useApplication(appId).data;
  const o = useScopedOverview(appId).data;
  const domains = useAppDomains(appId).data?.items ?? [];
  const setEnvironment = useAppContextStore((s) => s.setEnvironment);
  if (!app) return null;

  const mine = domains.filter((d) => !d.environmentId || d.environmentId === environment?.id);
  const domain = mine.find((d) => d.status === "active") ?? mine[0] ?? null;
  const facets = [o?.runtime.kubernetes, o?.runtime.cloud, o?.runtime.edge].filter((f): f is RuntimeFacet => !!f);

  return (
    <Frame crumbs={["About"]}>
      <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2 xl:grid-cols-4">
        <Fact label="Repository">
          {app.repo ? (
            <span className="truncate" title={app.repo.repo}>
              {app.repo.repo} <span className="text-muted-foreground">· {environment?.branchPattern ?? app.repo.defaultBranch}</span>
            </span>
          ) : (
            <Link href={`/apps/${appId}/settings`} className="text-muted-foreground hover:text-foreground">
              Not connected
            </Link>
          )}
        </Fact>

        <Fact label="Address">
          {domain ? (
            <a
              href={`https://${domain.domain}${domain.pathPrefix}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-w-0 items-center gap-1 text-foreground hover:underline"
            >
              <StatusDot status={domain.status === "active" ? "ok" : domain.status === "error" ? "error" : "warn"} />
              <span className="truncate">
                {domain.domain}
                {domain.pathPrefix}
              </span>
              <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
            </a>
          ) : (
            <Link href={`/apps/${appId}/domains`} className="text-muted-foreground hover:text-foreground">
              Add a domain
            </Link>
          )}
        </Fact>

        <Fact label="Runs on">
          {facets.length ? (
            <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              {facets.map((f) => (
                <span key={f.label} className="inline-flex min-w-0 items-center gap-1.5" title={f.summary}>
                  <StatusDot status={f.tone} />
                  <Evidence link={f.link} ctx={ctx} className="truncate text-foreground">
                    {f.label}
                  </Evidence>
                </span>
              ))}
            </span>
          ) : (
            <Link href={`/apps/${appId}/environment`} className="text-muted-foreground hover:text-foreground">
              {environment?.targetId ? "Not reported" : "No deploy target"}
            </Link>
          )}
        </Fact>

        <Fact label="Environments">
          <span className="flex flex-wrap gap-1.5">
            {(app.environments ?? []).map((env) => (
              <button
                key={env.id}
                type="button"
                onClick={() => setEnvironment(appId, env.id)}
                title={`Show ${env.name}`}
                className={cn(
                  "inline-flex h-6 items-center gap-1.5 rounded-md border border-border px-2 text-xs transition-colors hover:bg-muted/40",
                  env.id === environment?.id ? "bg-elev-2 text-foreground" : "text-muted-foreground",
                )}
              >
                <StatusDot status={env.autoDeploy ? "ok" : "neutral"} />
                {env.name}
              </button>
            ))}
          </span>
        </Fact>
      </dl>
    </Frame>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center">{children}</dd>
    </div>
  );
}

// ── Footer: what could not be read ────────────────────────────────────────

export function OverviewFooter({ appId }: { appId: string }) {
  const o = useScopedOverview(appId).data;
  if (!o) return null;
  const gaps = o.gaps.length;
  return (
    <Meta
      className="block text-[11px]"
      parts={[
        `refreshed ${relativeTime(o.generatedAt)}`,
        gaps ? (
          <span key="gaps" title={o.gaps.join("\n")} className="cursor-help underline decoration-dotted underline-offset-2">
            {gaps} source{gaps === 1 ? "" : "s"} unavailable
          </span>
        ) : null,
      ]}
    />
  );
}
