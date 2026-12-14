"use client";

// The built-in workspace overview (what "/" shows until somebody picks a
// dashboard). It answers one question first: what needs me right now? Every
// row below names ONE thing that is wrong and opens it. The sidebar already
// counts alerts, cases, incidents and offline servers, so this page never
// repeats those counts as its headline: it lists the items behind them.
//
// Everything here is a read over hooks other screens already use. No chart
// sits above the fold; the per-service and per-host charts live on /observe
// and /infrastructure, where there is room to read them.

import { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, type LucideIcon } from "lucide-react";
import { QueryState } from "@/components/api/QueryState";
import {
  Frame,
  KpiRow,
  KpiTile,
  StatusDot,
  StatusMix,
  StatusPill,
  ValueSkeleton,
  ListSkeleton,
  statusTone,
  type Status,
} from "@/components/ops";
import { useAlertRules, useAlerts } from "@/hooks/api/useAlerts";
import { useApplications } from "@/hooks/api/useApplications";
import { useCalendar } from "@/hooks/api/useCalendar";
import { useDeployments } from "@/hooks/api/useDeployments";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useServices } from "@/hooks/api/useObserve";
import { useSupportCases, useSupportOverview } from "@/hooks/api/useSupport";
import { KIND_META, entryHref, entryStateWord, entrySubtitle, entryTone, useNow } from "@/components/calendar/shared";
import type { Application } from "@/lib/api/endpoints/applications";
import { nodeStatus } from "@/lib/infra-format";
import { cn } from "@/lib/utils";

/** List routes are cursor-paginated: one page is a floor, and a full page says so ("100+"). */
const PAGE = 100;
const DAY_MS = 86_400_000;
const ATTENTION_SHOWN = 8;
const LIST_SHOWN = 8;
const ACTIVITY_SHOWN = 10;

const RANK: Record<Status, number> = { error: 0, warn: 1, deploy: 2, info: 3, neutral: 4, ok: 5 };

function ago(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const mins = Math.round((Date.now() - then) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} d ago`;
}

const floor = (n: number, full: boolean) => (full ? `${n}+` : String(n));

// ── shared rows ───────────────────────────────────────────────────────────────

/** One clickable list row: dot, name, a muted detail, then the state chip. */
function LinkRow({
  href,
  status,
  name,
  detail,
  chip,
}: {
  href: string;
  status: Status;
  name: React.ReactNode;
  detail?: React.ReactNode;
  chip: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex h-10 items-center gap-3 rounded-md px-2 text-sm outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <StatusDot status={status} />
        <span className="min-w-0 truncate font-medium text-foreground">{name}</span>
        {detail != null && (
          <span className="ml-auto hidden min-w-0 truncate tabular-nums text-xs text-muted-foreground sm:inline">
            {detail}
          </span>
        )}
        <StatusPill status={status} className={cn("w-[74px] shrink-0 justify-center", detail == null && "ml-auto")}>
          {chip}
        </StatusPill>
      </Link>
    </li>
  );
}

function ViewAll({ href, total, shown }: { href: string; total: number; shown: number }) {
  return (
    <Link href={href} className="text-xs text-muted-foreground hover:text-foreground">
      {total > shown ? `View all ${total}` : "View all"}
    </Link>
  );
}

// ── needs attention ──────────────────────────────────────────────────────────

interface AttentionItem {
  key: string;
  status: Status;
  /** the chip: what is wrong, in one word */
  word: string;
  title: string;
  detail: string;
  /** when it started, or when it was last seen; null when nobody recorded it */
  since: string | null;
  href: string;
  /** order inside one tone: lower first */
  order: number;
}

function AttentionRow({ item }: { item: AttentionItem }) {
  const when = ago(item.since);
  return (
    <li>
      <Link
        href={item.href}
        className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 rounded-md px-2 py-2 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[auto_1fr_auto_auto]"
      >
        <StatusPill status={item.status} className="w-[74px] justify-center">
          {item.word}
        </StatusPill>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
          <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>
        </span>
        <span className="hidden whitespace-nowrap tabular-nums text-xs text-muted-foreground sm:inline">
          {when ?? ""}
        </span>
        <span className="text-xs text-muted-foreground" aria-hidden>
          Open
        </span>
      </Link>
    </li>
  );
}

// ── page ─────────────────────────────────────────────────────────────────────

export function WorkspaceOverview() {
  const now = useNow();
  const activeAlerts = useAlerts({ status: "active", limit: PAGE });
  const rules = useAlertRules({ limit: PAGE });
  const services = useServices({ limit: PAGE });
  const apps = useApplications({ limit: PAGE });
  const nodes = useInfraNodes({ limit: PAGE });
  const deployments = useDeployments({ limit: PAGE });
  const supportOverview = useSupportOverview();
  const openCases = useSupportCases({ open: true, limit: PAGE });

  // the activity window moves with the minute tick, so the feed keeps up without a reload
  const window24h = useMemo(() => {
    const to = new Date(Math.ceil(now / 60_000) * 60_000);
    return { from: new Date(to.getTime() - DAY_MS).toISOString(), to: to.toISOString() };
  }, [now]);
  // every kind, not a named list: a server older than `workflow_run` would 400 a list naming
  // it. SLA deadlines are dropped below — they are moments ahead, not things that happened.
  const activity = useCalendar(window24h);

  const ruleName = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rules.data?.items ?? []) m.set(r.id, r.name);
    return m;
  }, [rules.data]);

  // ── what is wrong, one row each ──────────────────────────────────────────
  const firing = useMemo(
    () =>
      (activeAlerts.data?.items ?? []).filter(
        (a) => !(a.silencedUntil && new Date(a.silencedUntil).getTime() > now),
      ),
    [activeAlerts.data, now],
  );
  const serviceItems = useMemo(() => services.data?.items ?? [], [services.data]);
  const appItems = useMemo(() => (apps.data?.items ?? []).filter((a) => !a.archivedAt), [apps.data]);
  const nodeItems = useMemo(() => nodes.data?.items ?? [], [nodes.data]);
  const caseItems = useMemo(() => openCases.data?.items ?? [], [openCases.data]);

  const attention = useMemo(() => {
    const out: AttentionItem[] = [];
    for (const s of serviceItems) {
      const st = statusTone(s.status);
      if (st !== "error" && st !== "warn") continue;
      out.push({
        key: `svc:${s.id}`,
        status: st,
        word: st === "error" ? "down" : "degraded",
        title: s.name,
        detail: [s.env, s.lastScrapeError ?? "monitored service"].filter(Boolean).join(" · "),
        since: s.lastScrapeAt,
        href: `/observe/${s.id}`,
        order: 0,
      });
    }
    for (const a of appItems) {
      if (a.status !== "failed") continue;
      out.push({
        key: `app:${a.id}`,
        status: "error",
        word: "failed",
        title: `${a.name} deploy failed`,
        detail: [a.lastEnvironment, a.version].filter(Boolean).join(" · ") || "application",
        since: a.updatedAt,
        href: `/apps/${a.id}/deployments`,
        order: 1,
      });
    }
    for (const a of firing) {
      const st: Status = a.status === "acknowledged" ? "warn" : a.severity === "critical" ? "error" : "warn";
      out.push({
        key: `alert:${a.id}`,
        status: st,
        word: a.status === "acknowledged" ? "acked" : "firing",
        title: ruleName.get(a.ruleId) ?? "Alert",
        detail: `${a.severity} · ${a.value} against ${a.threshold}`,
        since: a.triggeredAt,
        href: "/alerts",
        order: 2,
      });
    }
    for (const c of caseItems) {
      const breached = c.sla.resolution === "breached" || c.sla.firstResponse === "breached";
      const incident = c.type === "incident";
      if (!breached && !incident) continue;
      out.push({
        key: `case:${c.id}`,
        status: breached ? "error" : "warn",
        word: breached ? "breached" : "incident",
        title: `${c.key} ${c.title}`,
        detail: [
          c.priority,
          breached ? (c.sla.firstResponse === "breached" ? "first response overdue" : "resolution overdue") : "open incident",
        ].join(" · "),
        since: c.createdAt,
        href: `/support/cases/${c.id}`,
        order: 3,
      });
    }
    for (const n of nodeItems) {
      const st = nodeStatus(n.status);
      if (st !== "error" && st !== "warn") continue;
      out.push({
        key: `node:${n.id}`,
        status: st,
        word: st === "error" ? "offline" : n.status.toLowerCase(),
        title: n.name,
        detail: n.lastSeenAt ? `server · last seen ${ago(n.lastSeenAt)}` : "server · never seen",
        since: n.lastSeenAt,
        href: `/infrastructure/nodes/${n.id}`,
        order: 4,
      });
    }
    const t = (iso: string | null) => (iso ? new Date(iso).getTime() || 0 : 0);
    return out.sort((x, y) => RANK[x.status] - RANK[y.status] || x.order - y.order || t(y.since) - t(x.since));
  }, [serviceItems, appItems, firing, caseItems, nodeItems, ruleName]);

  const [showAll, setShowAll] = useState(false);
  const shownAttention = showAll ? attention : attention.slice(0, ATTENTION_SHOWN);

  // A source we could not read is not a source with nothing wrong in it.
  const attentionSources = [
    { label: "services", q: services },
    { label: "applications", q: apps },
    { label: "alerts", q: activeAlerts },
    { label: "support cases", q: openCases },
    { label: "servers", q: nodes },
  ];
  const attentionLoading = attentionSources.some((s) => s.q.isLoading);
  const unreadable = attentionSources.filter((s) => s.q.isError).map((s) => s.label);

  // ── the four numbers ─────────────────────────────────────────────────────
  const critical = firing.filter((a) => a.severity === "critical").length;
  const healthy = serviceItems.filter((s) => statusTone(s.status) === "ok").length;
  const down = serviceItems.filter((s) => statusTone(s.status) === "error").length;
  const degraded = serviceItems.length - healthy - down;

  const deployStats = useMemo(() => {
    const items = deployments.data?.items ?? [];
    const cutoff = now - 7 * DAY_MS;
    const inWindow = items.filter((d) => new Date(d.createdAt).getTime() >= cutoff);
    const bad = inWindow.filter((d) => d.status === "failed" || d.status === "rolled_back").length;
    // a full page that is entirely inside the window means there were more
    const full = inWindow.length === items.length && deployments.data?.nextCursor != null;
    return { count: inWindow.length, bad, full, rate: inWindow.length > 0 ? (bad / inWindow.length) * 100 : null };
  }, [deployments.data, now]);

  const so = supportOverview.data;

  // ── lists ────────────────────────────────────────────────────────────────
  const rankedApps = useMemo(() => {
    const order: Record<Application["status"], number> = { failed: 0, deploying: 1, healthy: 2, never_deployed: 3 };
    return [...appItems].sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
  }, [appItems]);

  const rankedServices = useMemo(
    () =>
      [...serviceItems].sort(
        (a, b) => RANK[statusTone(a.status)] - RANK[statusTone(b.status)] || a.name.localeCompare(b.name),
      ),
    [serviceItems],
  );

  const nodeCounts = useMemo(() => {
    const c = { ok: 0, warn: 0, error: 0, deploy: 0 };
    for (const n of nodeItems) {
      const st = nodeStatus(n.status);
      if (st in c) c[st as keyof typeof c] += 1;
    }
    return c;
  }, [nodeItems]);
  const rankedNodes = useMemo(
    () =>
      [...nodeItems].sort(
        (a, b) => RANK[nodeStatus(a.status)] - RANK[nodeStatus(b.status)] || a.name.localeCompare(b.name),
      ),
    [nodeItems],
  );

  const activityEntries = useMemo(
    () =>
      (activity.data?.entries ?? [])
        .filter((e) => e.kind !== "case_due")
        .sort((a, b) => new Date(b.start).getTime() - new Date(a.start).getTime())
        .slice(0, ACTIVITY_SHOWN),
    [activity.data],
  );
  const hiddenKinds = activity.data
    ? (Object.entries(activity.data.kinds) as [keyof typeof KIND_META, { allowed: boolean } | undefined][])
        .filter(([k, v]) => k !== "case_due" && v && !v.allowed)
        .map(([k]) => KIND_META[k].label.toLowerCase())
    : [];

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          What needs you now, then how applications, services and servers are doing.
        </p>
      </div>

      {/* The headline: every open problem as a row that opens it. */}
      <Frame
        crumbs={["Needs attention"]}
        description="Down services, failed deploys, firing alerts, overdue cases and offline servers, worst first."
      >
        {attentionLoading && attention.length === 0 ? (
          <ListSkeleton />
        ) : attention.length === 0 ? (
          <div className="flex items-center gap-3 px-2 py-3 text-sm">
            <CheckCircle2 className="size-4 shrink-0 text-ok" />
            <span className="text-foreground">
              {unreadable.length > 0 ? "Nothing needs you in what could be read." : "Nothing needs you right now."}
            </span>
          </div>
        ) : (
          <ul className="-mx-1 divide-y divide-border">
            {shownAttention.map((item) => (
              <AttentionRow key={item.key} item={item} />
            ))}
          </ul>
        )}
        {(attention.length > ATTENTION_SHOWN || unreadable.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
            <span className={cn(unreadable.length > 0 && "text-warn")}>
              {unreadable.length > 0 ? `Could not read ${unreadable.join(", ")}, so this list may be incomplete.` : ""}
            </span>
            {attention.length > ATTENTION_SHOWN && (
              <button type="button" onClick={() => setShowAll((v) => !v)} className="hover:text-foreground">
                {showAll ? "Show fewer" : `Show ${attention.length - ATTENTION_SHOWN} more`}
              </button>
            )}
          </div>
        )}
      </Frame>

      <KpiRow>
        <KpiTile
          label="Firing alerts"
          value={activeAlerts.isLoading ? <ValueSkeleton /> : activeAlerts.isError ? "—" : floor(firing.length, activeAlerts.data?.nextCursor != null)}
          status={activeAlerts.isError ? undefined : critical > 0 ? "error" : firing.length > 0 ? "warn" : "ok"}
          hint={critical > 0 ? `${critical} critical` : "none critical"}
        />
        <KpiTile
          label="Services healthy"
          value={
            services.isLoading ? <ValueSkeleton /> : services.isError ? "—" : serviceItems.length === 0 ? "—" : `${healthy}/${serviceItems.length}`
          }
          status={serviceItems.length === 0 ? undefined : down > 0 ? "error" : degraded > 0 ? "warn" : "ok"}
          hint={
            serviceItems.length === 0
              ? "no monitored services"
              : down + degraded === 0
                ? "all healthy"
                : [down > 0 ? `${down} down` : null, degraded > 0 ? `${degraded} degraded` : null].filter(Boolean).join(", ")
          }
        />
        <KpiTile
          label="Deploys, last 7 days"
          value={deployments.isLoading ? <ValueSkeleton /> : deployments.isError ? "—" : floor(deployStats.count, deployStats.full)}
          status={
            deployStats.rate === null ? undefined : deployStats.rate > 15 ? "error" : deployStats.rate > 5 ? "warn" : "ok"
          }
          hint={
            deployStats.rate === null
              ? "nothing shipped"
              : `${Math.round(deployStats.rate)}% failed or rolled back`
          }
        />
        <KpiTile
          label="Open support cases"
          value={supportOverview.isLoading ? <ValueSkeleton /> : supportOverview.isError || !so ? "—" : String(so.open)}
          status={!so ? undefined : so.slaBreached > 0 ? "error" : so.slaAtRisk > 0 ? "warn" : so.open > 0 ? "info" : "ok"}
          hint={
            !so
              ? "support not readable"
              : so.slaBreached > 0
                ? `${so.slaBreached} past SLA, ${so.unassigned} unassigned`
                : so.slaAtRisk > 0
                  ? `${so.slaAtRisk} close to SLA`
                  : `${so.unassigned} unassigned`
          }
        />
      </KpiRow>

      <div className="grid gap-3 lg:grid-cols-[1.5fr_1fr]">
        <Frame
          crumbs={["Applications"]}
          description="Each application and the version every environment is serving."
          right={<ViewAll href="/apps" total={rankedApps.length} shown={LIST_SHOWN} />}
        >
          <QueryState
            isLoading={apps.isLoading}
            isError={apps.isError}
            error={apps.error}
            isEmpty={rankedApps.length === 0}
            emptyTitle="No applications yet"
            emptyText="Connect a repository and deploy it from Applications."
            emptyAction={
              <Link href="/apps/new" className="text-xs text-foreground underline underline-offset-2">
                New application
              </Link>
            }
            onRetry={() => apps.refetch()}
          >
            <ul className="-mx-1">
              {rankedApps.slice(0, LIST_SHOWN).map((a) => {
                const st: Status = a.status === "never_deployed" ? "neutral" : a.status === "deploying" ? "deploy" : statusTone(a.status);
                const live = (a.liveEnvironments ?? []).map((e) => `${e.environment} ${e.version}`).join(", ");
                return (
                  <LinkRow
                    key={a.id}
                    href={`/apps/${a.id}`}
                    status={st}
                    name={a.name}
                    detail={[live || null, ago(a.lastDeployedAt)].filter(Boolean).join(" · ") || "not deployed yet"}
                    chip={a.status === "never_deployed" ? "new" : a.status}
                  />
                );
              })}
            </ul>
          </QueryState>
        </Frame>

        <Frame
          crumbs={["Services"]}
          description="Monitored services, worst first."
          right={<ViewAll href="/observe" total={rankedServices.length} shown={LIST_SHOWN} />}
        >
          <QueryState
            isLoading={services.isLoading}
            isError={services.isError}
            error={services.error}
            isEmpty={rankedServices.length === 0}
            emptyTitle="No monitored services"
            emptyText="Promote a detected service on Observe to track it."
            onRetry={() => services.refetch()}
          >
            <ul className="-mx-1">
              {rankedServices.slice(0, LIST_SHOWN).map((s) => (
                <LinkRow
                  key={s.id}
                  href={`/observe/${s.id}`}
                  status={statusTone(s.status)}
                  name={s.name}
                  detail={s.env}
                  chip={s.status}
                />
              ))}
            </ul>
          </QueryState>
        </Frame>
      </div>

      <div className="grid gap-3 lg:grid-cols-[1.5fr_1fr]">
        <Frame
          crumbs={["Recent activity"]}
          description="Deploys, workflow runs, alerts and support cases from the last 24 hours, newest first."
          right={
            <Link href="/activity" className="text-xs text-muted-foreground hover:text-foreground">
              Open activity
            </Link>
          }
        >
          <QueryState
            isLoading={activity.isLoading}
            isError={activity.isError}
            error={activity.error}
            isEmpty={activityEntries.length === 0}
            emptyTitle="A quiet day"
            emptyText="Nothing was deployed, run, raised or reported in the last 24 hours."
            onRetry={() => activity.refetch()}
          >
            <ul className="-mx-1">
              {activityEntries.map((e) => {
                const Icon: LucideIcon = KIND_META[e.kind].icon;
                const st = entryTone(e, now);
                const sub = entrySubtitle(e);
                return (
                  <li key={e.id}>
                    <Link
                      href={entryHref(e)}
                      className="flex h-10 items-center gap-3 rounded-md px-2 text-sm outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" aria-label={KIND_META[e.kind].noun} />
                      <span className="min-w-0 truncate text-foreground">{e.title}</span>
                      {sub && <span className="hidden min-w-0 truncate text-xs text-muted-foreground md:inline">{sub}</span>}
                      <span className="ml-auto whitespace-nowrap tabular-nums text-xs text-muted-foreground">{ago(e.start)}</span>
                      <StatusPill status={st} className="w-[74px] shrink-0 justify-center">
                        {entryStateWord(e, now)}
                      </StatusPill>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </QueryState>
          {hiddenKinds.length > 0 && (
            <p className="text-xs text-muted-foreground">Your role cannot see {hiddenKinds.join(" or ")}, so they are left out.</p>
          )}
        </Frame>

        <Frame
          crumbs={["Servers"]}
          description="Hosts running the Fleet Agent, worst first."
          right={<ViewAll href="/infrastructure" total={rankedNodes.length} shown={6} />}
        >
          <QueryState
            isLoading={nodes.isLoading}
            isError={nodes.isError}
            error={nodes.error}
            isEmpty={rankedNodes.length === 0}
            emptyTitle="No servers connected"
            emptyText="Install the agent on a host from Servers to see it here."
            onRetry={() => nodes.refetch()}
          >
            <>
              <StatusMix
                total={nodeItems.length}
                segments={[
                  { status: "ok", label: "online", value: nodeCounts.ok },
                  { status: "warn", label: "degraded", value: nodeCounts.warn },
                  { status: "deploy", label: "upgrading", value: nodeCounts.deploy },
                  { status: "error", label: "offline", value: nodeCounts.error },
                ]}
              />
              <ul className="-mx-1">
                {rankedNodes.slice(0, 6).map((n) => {
                  const st = nodeStatus(n.status);
                  return (
                    <LinkRow
                      key={n.id}
                      href={`/infrastructure/nodes/${n.id}`}
                      status={st}
                      name={n.name}
                      detail={st === "ok" ? `${n.runningContainerCount} containers` : n.lastSeenAt ? `seen ${ago(n.lastSeenAt)}` : "never seen"}
                      chip={n.status.toLowerCase()}
                    />
                  );
                })}
              </ul>
            </>
          </QueryState>
        </Frame>
      </div>
    </div>
  );
}
