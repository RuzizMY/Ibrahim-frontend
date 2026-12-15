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
import { Activity, BellRing, CheckCircle2, ChevronRight, EyeOff, LifeBuoy, Rocket, Server, type LucideIcon } from "lucide-react";
import { QueryState } from "@/components/api/QueryState";
import {
  DayBars,
  Frame,
  Legend,
  SegmentBar,
  StatCard,
  StatDetail,
  StatusDot,
  StatusMix,
  StatusPill,
  TickStrip,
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
import { useServiceSummaries, useServices } from "@/hooks/api/useObserve";
import { TIME_RANGE_LABEL, useTimeRange } from "@/lib/dashboard-range";
import type { ObserveRange } from "@/lib/api/endpoints/observe";
import { useSupportCases, useSupportOverview, useUpdateSupportCase } from "@/hooks/api/useSupport";
import { useAlertActions } from "@/components/alerts/useAlertActions";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import { useHiddenItems } from "@/lib/overview-snooze";
import { AppChartRows, CHART_ROWS, ServiceChartRows } from "@/components/overview/OverviewCharts";
import { KIND_META, entryHref, entryStateWord, entrySubtitle, entryTone, useNow } from "@/components/calendar/shared";
import type { Application } from "@/lib/api/endpoints/applications";
import { nodeStatus } from "@/lib/infra-format";
import { cn } from "@/lib/utils";

/** List routes are cursor-paginated: one page is a floor, and a full page says so ("100+"). */
const PAGE = 100;
const DAY_MS = 86_400_000;
const RANGE_MS: Record<ObserveRange, number> = {
  "15m": 15 * 60_000,
  "1h": 3_600_000,
  "6h": 6 * 3_600_000,
  "24h": DAY_MS,
  "7d": 7 * DAY_MS,
};
const NEW_SHOWN = 5;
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

const severityTone = (severity: string): Status =>
  severity === "critical" ? "error" : severity === "warning" ? "warn" : "info";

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

type AttentionKind = "alert" | "service" | "app" | "case" | "node";

/** The one thing a row can do without leaving the overview. */
type AttentionAction =
  | { kind: "link"; label: string; href: string }
  | { kind: "run"; label: string; run: () => Promise<unknown> | void };

interface AttentionItem {
  key: string;
  kind: AttentionKind;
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
  /**
   * NEW = somebody should look now; ONGOING = already known (acknowledged,
   * owned, or older than a day). Ongoing items fold away, so a problem the team
   * lives with does not sit at the top of the page every morning.
   */
  fresh: boolean;
  action?: AttentionAction;
}

const KIND_LABEL: Record<AttentionKind, string> = {
  alert: "alerts",
  service: "services",
  app: "failed deploys",
  case: "support cases",
  node: "servers",
};

/** The key a hide is stored under: the item AND when it started, so a new outage shows again. */
const hideKey = (item: AttentionItem) => `${item.key}@${item.since ?? ""}`;

function AttentionRow({
  item,
  onHide,
  hiddenUntil,
  onUnhide,
}: {
  item: AttentionItem;
  /** offered on Ongoing rows — known problems the reader can put away for a week */
  onHide?: () => void;
  /** set when the row is shown from the hidden list */
  hiddenUntil?: number;
  onUnhide?: () => void;
}) {
  const when = ago(item.since);
  const [busy, setBusy] = useState(false);
  const act = item.action;
  return (
    <li className="flex items-start gap-2 rounded-md px-2 py-2 transition-colors hover:bg-muted/40">
      <Link
        href={item.href}
        className="min-w-0 flex-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-2">
          <StatusPill status={item.status} className="w-[68px] shrink-0 justify-center">
            {item.word}
          </StatusPill>
          <span className="min-w-0 truncate text-sm font-medium text-foreground">{item.title}</span>
          {when && (
            <span className="ml-auto shrink-0 whitespace-nowrap tabular-nums text-[11px] text-muted-foreground">
              {when}
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate pl-[76px] text-xs text-muted-foreground">{item.detail}</span>
      </Link>
      {act &&
        (act.kind === "link" ? (
          <Link
            href={act.href}
            className="mt-0.5 inline-flex h-6 shrink-0 items-center rounded-md border border-border px-2 text-xs text-foreground transition-colors hover:bg-muted"
          >
            {act.label}
          </Link>
        ) : (
          <Button
            variant="outline"
            size="xs"
            className="mt-0.5 shrink-0"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await act.run();
              } finally {
                setBusy(false);
              }
            }}
          >
            {act.label}
          </Button>
        ))}
      {onHide && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
          title="Hide for 7 days (this browser only — nothing is acknowledged)"
          aria-label={`Hide ${item.title} for 7 days`}
          onClick={onHide}
        >
          <EyeOff className="size-3.5" />
        </Button>
      )}
      {onUnhide && (
        <Button
          variant="ghost"
          size="xs"
          className="mt-0.5 shrink-0 text-muted-foreground"
          title={hiddenUntil ? `Hidden until ${new Date(hiddenUntil).toLocaleString()}` : undefined}
          onClick={onUnhide}
        >
          Unhide
        </Button>
      )}
    </li>
  );
}

/**
 * "Needs you": NEW problems as rows with one action each, ONGOING ones folded
 * into one line. On a wide screen it is the right-hand column; on a narrow one
 * it sits above everything, capped at a few rows.
 */
function NeedsYou({
  items,
  loading,
  unreadable,
  filter,
  onClearFilter,
  hidden,
  onHide,
  onUnhide,
}: {
  items: AttentionItem[];
  loading: boolean;
  unreadable: string[];
  filter: AttentionKind | null;
  onClearFilter: () => void;
  /** hide key → hidden until (ms) */
  hidden: Record<string, number>;
  onHide: (key: string) => void;
  onUnhide: (key: string) => void;
}) {
  const [showAllNew, setShowAllNew] = useState(false);
  const [showOngoing, setShowOngoing] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const hiddenItems = items.filter((i) => hidden[hideKey(i)]);
  const visible = items.filter((i) => !hidden[hideKey(i)]);
  const fresh = visible.filter((i) => i.fresh);
  const ongoing = visible.filter((i) => !i.fresh);
  const shownNew = showAllNew ? fresh : fresh.slice(0, NEW_SHOWN);

  return (
    <Frame
      crumbs={["Needs you"]}
      description="New problems first, each with one thing you can do. Known ones fold into Ongoing."
      right={
        filter ? (
          <button type="button" onClick={onClearFilter} className="text-xs text-muted-foreground hover:text-foreground">
            Only {KIND_LABEL[filter]} · Clear
          </button>
        ) : undefined
      }
    >
      {loading && items.length === 0 ? (
        <ListSkeleton />
      ) : (
        <div className="space-y-2">
          {fresh.length === 0 ? (
            <div className="flex items-center gap-2 px-2 py-1.5 text-sm">
              <CheckCircle2 className="size-4 shrink-0 text-ok" />
              <span className="text-foreground">
                {unreadable.length > 0 ? "Nothing new in what could be read." : "Nothing new needs you."}
              </span>
            </div>
          ) : (
            <>
              <p className="px-2 text-xs font-medium text-foreground">
                New <span className="tabular-nums text-muted-foreground">· {fresh.length}</span>
              </p>
              <ul className="-mx-1 divide-y divide-border">
                {shownNew.map((item) => (
                  <AttentionRow key={item.key} item={item} />
                ))}
              </ul>
              {fresh.length > NEW_SHOWN && (
                <button
                  type="button"
                  onClick={() => setShowAllNew((v) => !v)}
                  className="px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  {showAllNew ? "Show fewer" : `Show ${fresh.length - NEW_SHOWN} more`}
                </button>
              )}
            </>
          )}

          {ongoing.length > 0 && (
            <div className="border-t border-border pt-2">
              <button
                type="button"
                aria-expanded={showOngoing}
                onClick={() => setShowOngoing((v) => !v)}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground"
              >
                <ChevronRight className={cn("size-3.5 transition-transform", showOngoing && "rotate-90")} />
                <span className="font-medium text-foreground">Ongoing</span>
                <span className="tabular-nums">· {ongoing.length}</span>
                <span className="ml-auto truncate">acknowledged, owned, or older than a day</span>
              </button>
              {showOngoing && (
                <ul className="-mx-1 mt-1 divide-y divide-border">
                  {ongoing.map((item) => (
                    <AttentionRow key={item.key} item={item} onHide={() => onHide(hideKey(item))} />
                  ))}
                </ul>
              )}
            </div>
          )}

          {hiddenItems.length > 0 && (
            <div className="border-t border-border pt-2">
              <button
                type="button"
                aria-expanded={showHidden}
                onClick={() => setShowHidden((v) => !v)}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground"
              >
                <ChevronRight className={cn("size-3.5 transition-transform", showHidden && "rotate-90")} />
                <EyeOff className="size-3.5" />
                <span>Hidden</span>
                <span className="tabular-nums">· {hiddenItems.length}</span>
                <span className="ml-auto truncate">for 7 days, in this browser</span>
              </button>
              {showHidden && (
                <ul className="-mx-1 mt-1 divide-y divide-border opacity-80">
                  {hiddenItems.map((item) => (
                    <AttentionRow
                      key={item.key}
                      item={item}
                      hiddenUntil={hidden[hideKey(item)]}
                      onUnhide={() => onUnhide(hideKey(item))}
                    />
                  ))}
                </ul>
              )}
            </div>
          )}

          {unreadable.length > 0 && (
            <p className="px-2 text-xs text-warn">
              Could not read {unreadable.join(", ")}, so this may be incomplete.
            </p>
          )}
        </div>
      )}
    </Frame>
  );
}

// ── page ─────────────────────────────────────────────────────────────────────

export function WorkspaceOverview() {
  const now = useNow();
  const activeAlerts = useAlerts({ status: "active", limit: PAGE });
  // acknowledged alerts are still open — they are Ongoing, not gone
  const ackedAlerts = useAlerts({ status: "acknowledged", limit: PAGE });
  const rules = useAlertRules({ limit: PAGE });
  const services = useServices({ limit: PAGE });
  const apps = useApplications({ limit: PAGE });
  const nodes = useInfraNodes({ limit: PAGE });
  const deployments = useDeployments({ limit: PAGE });
  const supportOverview = useSupportOverview();
  const openCases = useSupportCases({ open: true, limit: PAGE });
  const alertActions = useAlertActions();
  const updateCase = useUpdateSupportCase();
  const me = useAuthStore((st) => st.user);
  const workspaceId = useAuthStore((st) => st.activeWorkspaceId);
  const { hidden, hide, unhide } = useHiddenItems(workspaceId, now);

  // the topbar's window (DashboardRangePicker): services and the activity feed follow it
  const range = useTimeRange();
  const rangeLabel = TIME_RANGE_LABEL[range];
  // the activity window moves with the minute tick, so the feed keeps up without a reload
  const activityWindow = useMemo(() => {
    const to = new Date(Math.ceil(now / 60_000) * 60_000);
    return { from: new Date(to.getTime() - RANGE_MS[range]).toISOString(), to: to.toISOString() };
  }, [now, range]);
  // every kind, not a named list: a server older than `workflow_run` would 400 a list naming
  // it. SLA deadlines are dropped below — they are moments ahead, not things that happened.
  const activity = useCalendar(activityWindow);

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
  const acked = useMemo(() => ackedAlerts.data?.items ?? [], [ackedAlerts.data]);
  // A service's state over the CHOSEN window, not the stored one (always the scheduler's
  // own window): the same summary /observe reads, keyed alike, so both pages count the
  // same services as critical. The stored status stands in until a summary answers.
  const serviceRows = useMemo(() => services.data?.items ?? [], [services.data]);
  const summaries = useServiceSummaries(
    serviceRows.map((s) => s.id),
    { range },
  );
  const summaryStamp = summaries.map((q) => q.dataUpdatedAt).join(",");
  const serviceItems = useMemo(
    () =>
      serviceRows.map((s, i) => {
        const st = (summaries[i]?.data as { status?: unknown } | undefined)?.status;
        return typeof st === "string" && st ? { ...s, status: st } : s;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- useQueries hands back a fresh array every render
    [serviceRows, summaryStamp],
  );
  const appItems = useMemo(() => (apps.data?.items ?? []).filter((a) => !a.archivedAt), [apps.data]);
  const nodeItems = useMemo(() => nodes.data?.items ?? [], [nodes.data]);
  const caseItems = useMemo(() => openCases.data?.items ?? [], [openCases.data]);

  const { acknowledge } = alertActions;
  const { mutateAsync: assignCase } = updateCase;
  const attention = useMemo(() => {
    const recent = (iso: string | null | undefined) => !!iso && now - new Date(iso).getTime() < DAY_MS;
    const out: AttentionItem[] = [];
    for (const s of serviceItems) {
      const st = statusTone(s.status);
      if (st !== "error" && st !== "warn") continue;
      out.push({
        key: `svc:${s.id}`,
        kind: "service",
        status: st,
        word: st === "error" ? "down" : "degraded",
        title: s.name,
        detail: [s.env, s.lastScrapeError ?? "monitored service"].filter(Boolean).join(" · "),
        // the service records when it was last READ, not when it went down —
        // showing that as "since" would make a week-old outage read as 2 min old
        since: null,
        href: `/observe/${s.id}`,
        order: 0,
        // with no start time to age it by, a down service always counts as new
        fresh: true,
        action: { kind: "link", label: "Open", href: `/observe/${s.id}` },
      });
    }
    for (const a of appItems) {
      if (a.status !== "failed") continue;
      out.push({
        key: `app:${a.id}`,
        kind: "app",
        status: "error",
        word: "failed",
        title: `${a.name} deploy failed`,
        detail: [a.lastEnvironment, a.version].filter(Boolean).join(" · ") || "application",
        since: a.updatedAt,
        href: `/apps/${a.id}/deployments`,
        order: 1,
        fresh: recent(a.updatedAt),
        action: { kind: "link", label: "View logs", href: `/apps/${a.id}/logs?mode=technical` },
      });
    }
    for (const a of [...firing, ...acked]) {
      const isAcked = a.status === "acknowledged";
      out.push({
        key: `alert:${a.id}`,
        kind: "alert",
        status: isAcked ? "warn" : a.severity === "critical" ? "error" : "warn",
        word: isAcked ? "acked" : "firing",
        title: ruleName.get(a.ruleId) ?? "Alert",
        detail: `${a.severity} · measured ${a.value} against ${a.threshold}`,
        since: a.triggeredAt,
        href: `/alerts?alert=${a.id}`,
        order: 2,
        fresh: !isAcked && recent(a.triggeredAt),
        action: isAcked ? undefined : { kind: "run", label: "Acknowledge", run: () => acknowledge(a) },
      });
    }
    for (const c of caseItems) {
      const breached = c.sla.resolution === "breached" || c.sla.firstResponse === "breached";
      const incident = c.type === "incident";
      if (!breached && !incident) continue;
      const owned = !!c.assigneeId;
      out.push({
        key: `case:${c.id}`,
        kind: "case",
        status: breached ? "error" : "warn",
        word: breached ? "breached" : "incident",
        title: `${c.key} ${c.title}`,
        detail: [
          c.priority,
          breached ? (c.sla.firstResponse === "breached" ? "first response overdue" : "resolution overdue") : "open incident",
          owned ? (c.assigneeId === me?.id ? "yours" : "assigned") : "unassigned",
        ].join(" · "),
        since: c.createdAt,
        href: `/support/cases/${c.id}`,
        order: 3,
        // somebody owns it — it is known; nobody does — it needs a person now
        fresh: !owned,
        action:
          !owned && me
            ? {
                kind: "run",
                label: "Assign to me",
                run: async () => {
                  try {
                    await assignCase({ id: c.id, body: { assigneeId: me.id } });
                    toast.success(`${c.key} is yours.`);
                  } catch (err) {
                    toast.error(isApiError(err) ? err.message : "Could not assign the case.");
                  }
                },
              }
            : undefined,
      });
    }
    for (const n of nodeItems) {
      const st = nodeStatus(n.status);
      if (st !== "error" && st !== "warn") continue;
      out.push({
        key: `node:${n.id}`,
        kind: "node",
        status: st,
        word: st === "error" ? "offline" : n.status.toLowerCase(),
        title: n.name,
        detail: n.lastSeenAt ? `server · last seen ${ago(n.lastSeenAt)}` : "server · never seen",
        since: n.lastSeenAt,
        href: `/infrastructure/nodes/${n.id}`,
        order: 4,
        // offline since yesterday or longer is a known state, not news
        fresh: recent(n.lastSeenAt),
        action: { kind: "link", label: "Open", href: `/infrastructure/nodes/${n.id}` },
      });
    }
    const t = (iso: string | null) => (iso ? new Date(iso).getTime() || 0 : 0);
    return out.sort((x, y) => RANK[x.status] - RANK[y.status] || x.order - y.order || t(y.since) - t(x.since));
  }, [serviceItems, appItems, firing, acked, caseItems, nodeItems, ruleName, now, me, acknowledge, assignCase]);

  /** a KPI tile narrows "Needs you" to its kind; pressing it again clears */
  const [kindFilter, setKindFilter] = useState<AttentionKind | null>(null);
  const toggleKind = (k: AttentionKind) => setKindFilter((cur) => (cur === k ? null : k));
  const shownAttention = kindFilter ? attention.filter((i) => i.kind === kindFilter) : attention;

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

  // ── the five numbers ─────────────────────────────────────────────────────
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
    // one bar per calendar day, oldest first, today last
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const days = Array.from({ length: 7 }, (_, i) => {
      const start = startOfToday.getTime() - (6 - i) * DAY_MS;
      const inDay = inWindow.filter((d) => {
        const t = new Date(d.createdAt).getTime();
        return t >= start && t < start + DAY_MS;
      });
      const failed = inDay.filter((d) => d.status === "failed" || d.status === "rolled_back").length;
      return {
        label: i === 6 ? "Today" : new Date(start).toLocaleDateString(undefined, { weekday: "short" }),
        parts: [
          { status: "ok" as Status, value: inDay.length - failed },
          { status: "error" as Status, value: failed },
        ],
      };
    });
    const latest = inWindow[0] ?? null;
    return { count: inWindow.length, bad, full, days, latest, rate: inWindow.length > 0 ? (bad / inWindow.length) * 100 : null };
  }, [deployments.data, now]);

  const so = supportOverview.data;

  // the alert firing longest, critical before anything else
  const worstAlert =
    [...firing].sort(
      (a, b) =>
        Number(b.severity === "critical") - Number(a.severity === "critical") ||
        new Date(a.triggeredAt).getTime() - new Date(b.triggeredAt).getTime(),
    )[0] ?? null;
  // the most urgent priority that has open cases
  const topPriorityKey = (["P1", "P2", "P3", "P4"] as const).find((p) => (so?.byPriority?.[p] ?? 0) > 0);
  const topPriority = topPriorityKey ? { priority: topPriorityKey, count: so?.byPriority?.[topPriorityKey] ?? 0 } : null;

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

  // the deploy feed is one page: when its oldest row is still inside the 14-day
  // window and more exist, the early days of the per-app bars are incomplete
  const deployItems = deployments.data?.items ?? [];
  const oldestDeploy = deployItems.at(-1);
  const deployCapped =
    deployments.data?.nextCursor != null &&
    !!oldestDeploy &&
    new Date(oldestDeploy.createdAt).getTime() > now - 14 * DAY_MS;

  // ── the state of things (left column) ────────────────────────────────────
  const applicationsFrame = (
        <Frame
          crumbs={["Applications"]}
          description="Each application: how often it shipped in the last 14 days, and how fast it answers now."
          right={<ViewAll href="/apps" total={rankedApps.length} shown={CHART_ROWS} />}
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
            <AppChartRows apps={rankedApps} deployments={deployments.data?.items ?? []} capped={deployCapped} now={now} range={range} />
          </QueryState>
        </Frame>
  );
  const servicesFrame = (
        <Frame
          crumbs={["Services"]}
          description={`Monitored services, worst first, with their uptime over the ${rangeLabel}.`}
          right={<ViewAll href="/observe" total={rankedServices.length} shown={CHART_ROWS} />}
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
            <ServiceChartRows services={rankedServices} range={range} />
          </QueryState>
        </Frame>
  );
  const activityFrame = (
        <Frame
          crumbs={["Recent activity"]}
          description={`Deploys, workflow runs, alerts and support cases from the ${rangeLabel}, newest first.`}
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
            emptyText={`Nothing was deployed, run, raised or reported in the ${rangeLabel}.`}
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
  );
  const serversFrame = (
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
  );

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          The numbers, what needs you, then how applications, services and servers are doing.
        </p>
      </div>

      {/* The summary: each card is the number, the worst item behind it and the
          shape of the population — and narrows "Needs you" to its kind. */}
      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-5">
        <StatCard
          icon={<BellRing />}
          title="Firing alerts"
          subtitle={critical > 0 ? `${critical} critical` : "None critical"}
          value={activeAlerts.isLoading ? <ValueSkeleton /> : activeAlerts.isError ? "—" : floor(firing.length, activeAlerts.data?.nextCursor != null)}
          context={acked.length > 0 ? `+ ${acked.length} acknowledged` : undefined}
          badge={
            activeAlerts.isLoading || activeAlerts.isError
              ? null
              : critical > 0
                ? { status: "error", label: "critical" }
                : firing.length > 0
                  ? { status: "warn", label: "firing" }
                  : { status: "ok", label: "all clear" }
          }
          detail={
            worstAlert ? (
              <StatDetail label="Longest" aside={ago(worstAlert.triggeredAt)}>
                {ruleName.get(worstAlert.ruleId) ?? "Alert rule"}
              </StatDetail>
            ) : (
              <StatDetail label="Now">Nothing is firing</StatDetail>
            )
          }
          chart={<TickStrip items={[...firing.map((a) => severityTone(a.severity)), ...acked.map(() => "neutral" as Status)]} />}
          footer={
            <Legend
              keepZero
              items={[
                { status: "error", label: "critical", value: critical },
                { status: "warn", label: "warning", value: firing.length - critical - firing.filter((a) => a.severity === "info").length },
                { status: "info", label: "info", value: firing.filter((a) => a.severity === "info").length },
                { status: "neutral", label: "acknowledged", value: acked.length },
              ]}
            />
          }
          onClick={() => toggleKind("alert")}
          pressed={kindFilter === "alert"}
        />

        <StatCard
          icon={<Activity />}
          title="Services healthy"
          subtitle="Monitored services"
          value={services.isLoading ? <ValueSkeleton /> : services.isError || serviceItems.length === 0 ? "—" : healthy}
          context={serviceItems.length > 0 ? `of ${serviceItems.length}` : undefined}
          badge={
            serviceItems.length === 0
              ? null
              : down > 0
                ? { status: "error", label: `${down} down` }
                : degraded > 0
                  ? { status: "warn", label: "degraded" }
                  : { status: "ok", label: "healthy" }
          }
          detail={
            serviceItems.length === 0 ? (
              <StatDetail label="Now">No monitored services yet</StatDetail>
            ) : rankedServices[0] && statusTone(rankedServices[0].status) !== "ok" ? (
              <StatDetail label="Worst" aside={rankedServices[0].status}>
                {rankedServices[0].name}
              </StatDetail>
            ) : (
              <StatDetail label="Now">Every service is passing its checks</StatDetail>
            )
          }
          chart={<TickStrip items={rankedServices.map((sv) => statusTone(sv.status)).reverse()} />}
          footer={
            <Legend
              keepZero
              items={[
                { status: "ok", label: "healthy", value: healthy },
                { status: "warn", label: "degraded", value: degraded },
                { status: "error", label: "down", value: down },
              ]}
            />
          }
          onClick={() => toggleKind("service")}
          pressed={kindFilter === "service"}
        />

        <StatCard
          icon={<Rocket />}
          title="Deploys"
          subtitle="Last 7 days"
          value={deployments.isLoading ? <ValueSkeleton /> : deployments.isError ? "—" : floor(deployStats.count, deployStats.full)}
          context={deployStats.count > 0 ? `${deployStats.bad} failed` : undefined}
          badge={
            deployStats.rate === null
              ? null
              : {
                  status: deployStats.rate > 15 ? "error" : deployStats.rate > 5 ? "warn" : "ok",
                  label: `${Math.round(deployStats.rate)}% failed`,
                }
          }
          detail={
            deployStats.latest ? (
              <StatDetail label="Latest" aside={ago(deployStats.latest.createdAt)}>
                {deployStats.latest.version} → {deployStats.latest.environment}
              </StatDetail>
            ) : (
              <StatDetail label="Now">Nothing shipped this week</StatDetail>
            )
          }
          chart={<DayBars days={deployStats.days} />}
          footer={
            <Legend
              keepZero
              items={[
                { status: "ok", label: "shipped", value: deployStats.count - deployStats.bad },
                { status: "error", label: "failed or rolled back", value: deployStats.bad },
              ]}
            />
          }
          onClick={() => toggleKind("app")}
          pressed={kindFilter === "app"}
        />

        <StatCard
          icon={<LifeBuoy />}
          title="Open support cases"
          subtitle={so ? `${so.unassigned} unassigned` : "Support"}
          value={supportOverview.isLoading ? <ValueSkeleton /> : supportOverview.isError || !so ? "—" : so.open}
          badge={
            !so
              ? null
              : so.slaBreached > 0
                ? { status: "error", label: `${so.slaBreached} past SLA` }
                : so.slaAtRisk > 0
                  ? { status: "warn", label: "near SLA" }
                  : { status: "ok", label: "on track" }
          }
          detail={
            !so ? (
              <StatDetail label="Now">Support is not readable with your role</StatDetail>
            ) : topPriority ? (
              <StatDetail label="Most urgent" aside={`${topPriority.count} open`}>
                {topPriority.priority} cases
              </StatDetail>
            ) : (
              <StatDetail label="Now">No open cases</StatDetail>
            )
          }
          chart={
            so ? (
              <SegmentBar
                parts={[
                  { status: "error", value: so.slaBreached },
                  { status: "warn", value: so.slaAtRisk },
                  { status: "info", value: Math.max(0, so.open - so.slaBreached - so.slaAtRisk) },
                ]}
              />
            ) : undefined
          }
          footer={
            so ? (
              <Legend
                keepZero
                items={[
                  { status: "error", label: "past SLA", value: so.slaBreached },
                  { status: "warn", label: "near SLA", value: so.slaAtRisk },
                  { status: "info", label: "within SLA", value: Math.max(0, so.open - so.slaBreached - so.slaAtRisk) },
                ]}
              />
            ) : undefined
          }
          onClick={() => toggleKind("case")}
          pressed={kindFilter === "case"}
        />

        <StatCard
          icon={<Server />}
          title="Servers online"
          subtitle="Fleet Agent hosts"
          value={nodes.isLoading ? <ValueSkeleton /> : nodes.isError || nodeItems.length === 0 ? "—" : nodeCounts.ok}
          context={nodeItems.length > 0 ? `of ${nodeItems.length}` : undefined}
          badge={
            nodeItems.length === 0
              ? null
              : nodeCounts.error > 0
                ? { status: "error", label: `${nodeCounts.error} offline` }
                : nodeCounts.warn > 0
                  ? { status: "warn", label: "degraded" }
                  : { status: "ok", label: "all online" }
          }
          detail={
            nodeItems.length === 0 ? (
              <StatDetail label="Now">No servers connected yet</StatDetail>
            ) : rankedNodes[0] && nodeStatus(rankedNodes[0].status) !== "ok" ? (
              <StatDetail label="Worst" aside={rankedNodes[0].lastSeenAt ? `seen ${ago(rankedNodes[0].lastSeenAt)}` : "never seen"}>
                {rankedNodes[0].name}
              </StatDetail>
            ) : (
              <StatDetail label="Now">Every server is reporting</StatDetail>
            )
          }
          chart={<TickStrip items={rankedNodes.map((n) => nodeStatus(n.status)).reverse()} />}
          footer={
            <Legend
              keepZero
              items={[
                { status: "ok", label: "online", value: nodeCounts.ok },
                { status: "warn", label: "degraded", value: nodeCounts.warn },
                { status: "deploy", label: "upgrading", value: nodeCounts.deploy },
                { status: "error", label: "offline", value: nodeCounts.error },
              ]}
            />
          }
          onClick={() => toggleKind("node")}
          pressed={kindFilter === "node"}
        />
      </div>

      {/*
        Wide: the state of things on the left (2/3), "Needs you" on the right (1/3),
        held in view while the left scrolls. Narrow: "Needs you" comes first.
      */}
      <div className="grid items-start gap-3 @6xl:grid-cols-[minmax(0,2fr)_minmax(22rem,1fr)]">
        <div className="min-w-0 @6xl:sticky @6xl:top-0 @6xl:order-2 @6xl:max-h-[calc(100vh-7rem)] @6xl:overflow-y-auto">
          <NeedsYou
            items={shownAttention}
            loading={attentionLoading}
            unreadable={unreadable}
            filter={kindFilter}
            onClearFilter={() => setKindFilter(null)}
            hidden={hidden}
            onHide={hide}
            onUnhide={unhide}
          />
        </div>

        <div className="@container min-w-0 space-y-3 @6xl:order-1">
          <div className="grid gap-3 @4xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            {applicationsFrame}
            {servicesFrame}
          </div>
          {activityFrame}
          {serversFrame}
        </div>
      </div>
    </div>
  );
}
