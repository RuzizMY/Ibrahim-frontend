"use client";

// PLAN_10 Phase 1 — support overview: queue health at a glance.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { AlarmClock, Inbox, LifeBuoy, Plus, TimerOff, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/api/QueryState";
import {
  DayBars,
  Frame,
  Legend,
  Meta,
  Panel,
  SegmentBar,
  StatCard,
  StatDetail,
  StatusDot,
  StatusMix,
  TickStrip,
  ValueSkeleton,
  type Status,
} from "@/components/ops";
import { useSupportCases, useSupportOverview } from "@/hooks/api/useSupport";
import {
  CaseFormSheet,
  CaseStatusBadge,
  PRIORITY_TONE,
  PriorityBadge,
  SLA_TONE,
  SlaBadge,
  STATUS_LABEL,
  STATUS_TONE,
  SupportHeader,
  timeAgo,
  useMemberNames,
  useWorkspaceSlug,
  worstSla,
} from "@/components/support/shared";
import type { CasePriority, CaseStatus, SlaClockState, SupportCase } from "@/lib/api/endpoints/support";
import { CASE_PRIORITIES } from "@/lib/api/endpoints/support";

const DAY_MS = 24 * 60 * 60 * 1000;
/** how many open cases the cards read to name the worst one and draw the shape */
const SAMPLE = 100;

/** the earliest due date among this case's clocks that are in `state` */
function dueIn(c: SupportCase, state: SlaClockState): string | null {
  const dues = [
    c.sla.firstResponse === state ? c.firstResponseDueAt : null,
    c.sla.resolution === state ? c.resolutionDueAt : null,
  ].filter((d): d is string => !!d);
  return dues.sort()[0] ?? null;
}

const linked = (href: string, node: ReactNode) => (
  <Link href={href} className="flex min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:flex-1">
    {node}
  </Link>
);

export default function SupportOverviewPage() {
  const overview = useSupportOverview();
  // newest open cases: the list below shows ten, the cards read the rest
  const recent = useSupportCases({ open: true, limit: SAMPLE });
  const oldestUnassigned = useSupportCases({ open: true, unassigned: true, limit: 1, order: "asc" });
  const names = useMemberNames();
  const [createOpen, setCreateOpen] = useState(false);

  const data = overview.data;
  const sample = recent.data?.items ?? [];
  const recentItems = sample.slice(0, 10);

  const slug = useWorkspaceSlug();
  const byStatus = Object.entries(data?.byStatus ?? {});
  const [now] = useState(() => Date.now());

  const cards = "transition-colors hover:border-border-strong";
  const loading = overview.isLoading;
  const num = (v: number | undefined) => (loading ? <ValueSkeleton /> : v == null ? "—" : String(v));
  const open = data?.open ?? 0;
  const sampleNote = sample.length >= SAMPLE ? `newest ${SAMPLE} open` : "open cases";

  // priority mix of the whole queue
  const priorityParts = CASE_PRIORITIES.map((p) => ({ status: PRIORITY_TONE[p], value: data?.byPriority?.[p] ?? 0 }));
  const topPriority = CASE_PRIORITIES.find((p) => (data?.byPriority?.[p] ?? 0) > 0);

  // SLA state of every sampled case
  const slaStates = sample.map((c) => worstSla(c));
  const slaCount = (s: SlaClockState) => slaStates.filter((x) => x === s).length;
  const atRiskNext = sample
    .map((c) => ({ c, due: dueIn(c, "at_risk") }))
    .filter((x): x is { c: SupportCase; due: string } => !!x.due)
    .sort((a, b) => a.due.localeCompare(b.due))[0];
  const breached = sample
    .map((c) => ({ c, due: dueIn(c, "breached") }))
    .filter((x): x is { c: SupportCase; due: string } => !!x.due)
    .sort((a, b) => a.due.localeCompare(b.due));
  const firstResponseBreaches = sample.filter((c) => c.sla.firstResponse === "breached").length;
  const resolutionBreaches = sample.filter((c) => c.sla.resolution === "breached").length;
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const breachDays = Array.from({ length: 7 }, (_, i) => {
    const start = startOfToday - (6 - i) * DAY_MS;
    return {
      label: i === 6 ? "Today" : new Date(start).toLocaleDateString(undefined, { weekday: "short" }),
      parts: [
        {
          status: "error" as Status,
          value: breached.filter((b) => {
            const t = Date.parse(b.due);
            return t >= start && t < start + DAY_MS;
          }).length,
        },
      ],
    };
  });
  const unassignedOldest = oldestUnassigned.data?.items[0];

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <SupportHeader
        title="Support"
        description="Cases, customers and SLA health for this workspace."
        actions={
          <Button size="sm" className="cta" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            New case
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-4">
        {linked(
          "/support/inbox",
          <StatCard
            className={cards}
            icon={<Inbox />}
            title="Open cases"
            subtitle="by priority"
            value={num(data?.open)}
            context="in the queue"
            badge={
              topPriority
                ? { status: PRIORITY_TONE[topPriority], label: `${data?.byPriority?.[topPriority] ?? 0} ${topPriority}` }
                : data
                  ? { status: "ok", label: "queue empty" }
                  : null
            }
            detail={
              recentItems[0] ? (
                <StatDetail label="Newest" aside={timeAgo(recentItems[0].createdAt)}>
                  <span className="text-muted-foreground tabular-nums">{recentItems[0].key}</span> {recentItems[0].title}
                </StatDetail>
              ) : undefined
            }
            chart={<SegmentBar parts={priorityParts} />}
            footer={
              open > 0 ? (
                <Legend items={CASE_PRIORITIES.map((p) => ({ status: PRIORITY_TONE[p], label: p, value: data?.byPriority?.[p] ?? 0 }))} />
              ) : (
                <span>Nothing in the queue</span>
              )
            }
          />,
        )}

        {linked(
          "/support/inbox",
          <StatCard
            className={cards}
            icon={<UserX />}
            title="Unassigned"
            subtitle="open with no owner"
            value={num(data?.unassigned)}
            context={data ? `of ${data.open} open` : undefined}
            badge={
              !data || data.open === 0
                ? null
                : data.unassigned > 0
                  ? { status: "warn", label: "needs an owner" }
                  : { status: "ok", label: "all owned" }
            }
            detail={
              unassignedOldest ? (
                <StatDetail label="Oldest" aside={timeAgo(unassignedOldest.createdAt)}>
                  <span className="text-muted-foreground tabular-nums">{unassignedOldest.key}</span> {unassignedOldest.title}
                </StatDetail>
              ) : undefined
            }
            chart={
              <SegmentBar
                parts={[
                  { status: "neutral", value: Math.max(0, open - (data?.unassigned ?? 0)) },
                  { status: "warn", value: data?.unassigned ?? 0 },
                ]}
              />
            }
            footer={
              <Legend
                keepZero
                items={[
                  { status: "warn", label: "unassigned", value: data?.unassigned ?? 0 },
                  { status: "neutral", label: "owned", value: Math.max(0, open - (data?.unassigned ?? 0)) },
                ]}
              />
            }
          />,
        )}

        {linked(
          "/support/inbox",
          <StatCard
            className={cards}
            icon={<AlarmClock />}
            title="SLA at risk"
            subtitle={`close to a target · SLA of the ${sampleNote}`}
            value={num(data?.slaAtRisk)}
            context={data ? `of ${data.open} open` : undefined}
            badge={data ? (data.slaAtRisk > 0 ? { status: "warn", label: "due soon" } : { status: "ok", label: "on track" }) : null}
            detail={
              atRiskNext ? (
                <StatDetail label="Due next" aside={timeAgo(atRiskNext.due)}>
                  <span className="text-muted-foreground tabular-nums">{atRiskNext.c.key}</span> {atRiskNext.c.title}
                </StatDetail>
              ) : undefined
            }
            chart={<TickStrip items={slaStates.map((s) => SLA_TONE[s])} />}
            footer={
              sample.length ? (
                <Legend
                  keepZero
                  items={[
                    { status: "warn", label: "at risk", value: slaCount("at_risk") },
                    { status: "ok", label: "on track", value: slaCount("ok") + slaCount("met") },
                    { status: "error", label: "breached", value: slaCount("breached") },
                    { status: "neutral", label: "no SLA", value: slaCount("none") },
                  ]}
                />
              ) : (
                <span>No open cases to time</span>
              )
            }
          />,
        )}

        {linked(
          "/support/inbox",
          <StatCard
            className={cards}
            icon={<TimerOff />}
            title="SLA breached"
            subtitle="past a target, by the day it passed"
            value={num(data?.slaBreached)}
            context={data ? `of ${data.open} open` : undefined}
            badge={data ? (data.slaBreached > 0 ? { status: "error", label: "breached" } : { status: "ok", label: "none" }) : null}
            detail={
              breached[0] ? (
                <StatDetail label="Most overdue" aside={timeAgo(breached[0].due)}>
                  <span className="text-muted-foreground tabular-nums">{breached[0].c.key}</span> {breached[0].c.title}
                </StatDetail>
              ) : undefined
            }
            chart={<DayBars days={breachDays} />}
            footer={
              <Legend
                keepZero
                items={[
                  { status: "error", label: "first response", value: firstResponseBreaches },
                  { status: "error", label: "resolution", value: resolutionBreaches },
                ]}
              />
            }
          />,
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Frame
          className="lg:col-span-2"
          crumbs={[slug, "support", "Open cases"]}
          right={<Meta parts={["newest first", <Link key="inbox" href="/support/inbox" className="hover:text-primary">inbox</Link>]} />}
        >
          <QueryState
            isLoading={recent.isLoading}
            isError={recent.isError}
            error={recent.error}
            isEmpty={recentItems.length === 0}
            emptyIcon={LifeBuoy}
            emptyTitle="No open cases"
            emptyText="Nothing in the queue. Create a case or connect a channel."
            onRetry={() => recent.refetch()}
          >
            <ul className="-mx-1">
              {recentItems.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/support/cases/${c.id}`}
                    className="group flex h-[52px] items-center gap-3 rounded-md px-2 transition-colors duration-200 hover:bg-elev-3"
                  >
                    <StatusDot status={STATUS_TONE[c.status] ?? "neutral"} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2">
                        <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">{c.key}</span>
                        <span className="truncate text-[13px] text-foreground transition-colors group-hover:text-primary">
                          {c.title}
                        </span>
                      </p>
                      <Meta
                        className="block truncate"
                        parts={[
                          timeAgo(c.createdAt),
                          c.assigneeId ? (names.get(c.assigneeId) ?? "assigned") : "unassigned",
                        ]}
                      />
                    </div>
                    <div className="hidden shrink-0 items-center gap-2 sm:flex">
                      <SlaBadge state={worstSla(c)} />
                      <PriorityBadge priority={c.priority} />
                    </div>
                    <CaseStatusBadge status={c.status} className="shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          </QueryState>
        </Frame>

        <div className="space-y-3">
          <Panel title="By status" meta={data ? `${data.open} open` : undefined}>
            {byStatus.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No open cases.</p>
            ) : (
              <StatusMix
                segments={byStatus.map(([status, count]) => ({
                  status: STATUS_TONE[status as CaseStatus] ?? "neutral",
                  label: (STATUS_LABEL[status as CaseStatus] ?? status).toLowerCase(),
                  value: count,
                }))}
              />
            )}
          </Panel>
          <Panel title="By priority">
            <ul className="divide-y divide-border">
              {CASE_PRIORITIES.map((p: CasePriority) => (
                <li key={p} className="flex h-8 items-center justify-between text-xs">
                  <PriorityBadge priority={p} />
                  <span className="tabular-nums text-foreground">{data?.byPriority?.[p] ?? 0}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      <CaseFormSheet open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
