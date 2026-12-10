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
import { Cpu, ExternalLink, Gauge, Loader2, Server, TriangleAlert, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Frame, HealthStrip, Meta, StatusDot, thinSpark, type HealthTone, type Status, confirmEnvironmentAction } from "@/components/ops";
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

export function OverviewHealth({ appId }: { appId: string }) {
  const scope = useAppScope(appId);
  const metrics = useAppMetrics(appId, { ...(scope.environmentId ? { environmentId: scope.environmentId } : {}), range: scope.range });
  const overview = useScopedOverview(appId);
  const m = metrics.data;
  const href = `/apps/${appId}/metrics`;
  const off = (k: keyof NonNullable<typeof m>["sources"]) => m?.sources[k] === "none";

  const latency = fmtMs(lastValue(m?.series.latency, (p) => p.p95 ?? p.value));
  const failed = sum(m?.series.errors);
  const instances = m?.current.instances ?? lastValue(m?.series.instances);
  const restarts = m?.current.restarts ?? lastValue(m?.series.restarts);
  const cpu = fmtCpu(m?.current.cpu ?? lastValue(m?.series.cpu));
  const memory = fmtBytes(m?.current.memory ?? lastValue(m?.series.memory));

  const notCollected = metrics.isLoading ? "loading…" : "not collected";
  const failedTone: HealthTone = failed == null ? "neutral" : failed > 0 ? "error" : "ok";
  const restartTone: HealthTone = restarts != null && restarts > 0 ? "warn" : "neutral";

  return (
    <HealthStrip
      title="Health"
      meta={`last ${scope.range}`}
      sentence={overview.data?.headline}
      cells={[
        {
          icon: <Gauge />,
          label: "Response time",
          ...latency,
          spark: thinSpark((m?.series.latency ?? []).map((p) => p.p95 ?? p.value)),
          note: off("latency") ? notCollected : "p95",
          href,
        },
        {
          icon: <TriangleAlert />,
          label: "Failed checks",
          value: failed == null ? "—" : Math.round(failed).toLocaleString(),
          tone: failedTone,
          spark: thinSpark((m?.series.errors ?? []).map((p) => p.value)),
          note: off("errors") ? notCollected : failed === 0 ? "none failed" : undefined,
          href,
        },
        {
          icon: <Server />,
          label: "Instances",
          value: instances == null ? "—" : String(instances),
          tone: restartTone,
          spark: thinSpark((m?.series.instances ?? []).map((p) => p.value)),
          note: off("instances") ? notCollected : restarts != null ? `${restarts} restart${restarts === 1 ? "" : "s"}` : undefined,
          href,
        },
        {
          icon: <Cpu />,
          label: "CPU",
          ...cpu,
          spark: thinSpark((m?.series.cpu ?? []).map((p) => p.value)),
          note: off("cpu") ? notCollected : memory ? `${memory} memory` : undefined,
          href,
        },
      ]}
    />
  );
}

// ── 2. Needs attention ─────────────────────────────────────────────────────

const ATTENTION_SHOWN = 3;

export function OverviewAttention({ appId }: { appId: string }) {
  const ctx = useLinkContext(appId);
  const o = useScopedOverview(appId).data;
  const [all, setAll] = useState(false);
  if (!o) return null;

  // findings first, then the steps that answer them — one list, one line each
  const items: { id: string; tone: Status; title: string; hint: string | null; link: typeof o.attention[number]["link"]; rec?: Recommendation }[] = [
    ...o.attention.map((a) => ({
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
          onSuccess: () => {
            toast.success(`Rolling back to ${toVersion}`);
            void qc.invalidateQueries({ queryKey: queryKeys.application(appId) });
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
