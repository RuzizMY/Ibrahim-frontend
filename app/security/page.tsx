"use client";

// Security health — the landing screen of the security module. It answers the
// three questions somebody opening it actually has: is anything wrong, what
// should I do next, and how do I protect something new. The object model
// underneath (targets, plans, runs, findings, schedules, gates) is unchanged;
// this page only reads it and points at the screen that acts on it.
import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, ArrowRight, CalendarClock, ListChecks, ListTodo, Settings2, ShieldAlert, ShieldCheck, ShieldPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DayBars,
  Frame,
  Legend,
  PageHeader,
  Panel,
  SegmentBar,
  StatCard,
  StatDetail,
  StatusDot,
  TickStrip,
  type Status,
} from "@/components/ops";
import { useSecurityFindings, useSecurityRole, useSecuritySchedules, useSecurityTargets } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityFindingBrief, SecuritySeverity } from "@/lib/api/endpoints/security";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { ProtectAppDialog } from "@/components/security/ProtectAppDialog";
import { SEVERITIES, SEVERITY_RANK, SEVERITY_TONE, SEVERITY_WORD, SeverityPill, categoryPlain } from "@/components/security/shared";

const IMPORTANT = new Set(["critical", "high"]);

/** "2 days ago", for the last time anything was checked. */
function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return minutes <= 1 ? "just now" : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "in 3 hours", for the next scheduled check. */
function until(iso: string): string {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (minutes <= 1) return "due now";
  if (minutes < 60) return `in ${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "in an hour" : `in ${hours} hours`;
  const days = Math.round(hours / 24);
  return days === 1 ? "tomorrow" : `in ${days} days`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** one bar per tone — critical and high are both red, so they share a segment */
function toneParts(counts: Partial<Record<SecuritySeverity, number>>): { status: Status; value: number }[] {
  const byTone = new Map<Status, number>();
  for (const sev of SEVERITIES) byTone.set(SEVERITY_TONE[sev], (byTone.get(SEVERITY_TONE[sev]) ?? 0) + (counts[sev] ?? 0));
  return [...byTone].map(([status, value]) => ({ status, value }));
}

const linked = (href: string, node: ReactNode) => (
  <Link href={href} className="flex min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:flex-1">
    {node}
  </Link>
);

interface NextStep {
  key: string;
  tone: Status;
  title: string;
  detail: string;
  href?: string;
  onClick?: () => void;
  action: string;
}

export default function SecurityHealthPage() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const { canWrite, canApprove } = useSecurityRole();
  const [protecting, setProtecting] = useState(false);

  const targets = useSecurityTargets({ limit: 200 });
  const findings = useSecurityFindings({ status: "open", limit: 200 });
  const schedules = useSecuritySchedules({ limit: 200 });

  const live = useMemo(() => (targets.data?.items ?? []).filter((t) => t.approvalStatus !== "archived"), [targets.data]);
  const ready = live.filter((t) => t.approvalStatus === "approved");
  const drafts = live.filter((t) => t.approvalStatus === "draft");
  const neverChecked = ready.filter((t) => !t.lastRun);
  const open = useMemo(
    () => [...(findings.data?.items ?? [])].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.lastSeenAt.localeCompare(a.lastSeenAt)),
    [findings.data],
  );
  const important = open.filter((f) => IMPORTANT.has(f.severity));
  const regular = (schedules.data?.items ?? []).filter((s) => s.enabled);
  const lastChecked = live
    .map((t) => t.lastRun?.createdAt)
    .filter((d): d is string => !!d)
    .sort()
    .at(-1);
  const targetName = new Map(live.map((t) => [t.id, t.name]));
  const [now] = useState(() => Date.now());

  // per protected app: its worst open issue, or where it is in getting checked
  const worstByTarget = new Map<string, SecuritySeverity>();
  for (const f of open) if (!worstByTarget.has(f.targetId)) worstByTarget.set(f.targetId, f.severity);
  const targetState = (t: (typeof live)[number]): Status => {
    if (t.approvalStatus === "draft") return "info";
    const worst = worstByTarget.get(t.id);
    if (worst) return IMPORTANT.has(worst) ? "error" : "warn";
    if (t.openFindings > 0) return "warn";
    return t.lastRun ? "ok" : "neutral";
  };
  const targetStates = live.map(targetState);
  const countTargets = (s: Status) => targetStates.filter((x) => x === s).length;
  const lastRunTarget = live
    .filter((t) => t.lastRun)
    .sort((a, b) => b.lastRun!.createdAt.localeCompare(a.lastRun!.createdAt))[0];

  // open issues by severity, and when each was first seen this week
  const bySeverity: Partial<Record<SecuritySeverity, number>> = {};
  for (const f of open) bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
  const importantBySeverity = { critical: bySeverity.critical ?? 0, high: bySeverity.high ?? 0 };
  const newest = [...open].sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt))[0];
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const foundDays = Array.from({ length: 7 }, (_, i) => {
    const start = startOfToday - (6 - i) * DAY_MS;
    const counts: Partial<Record<SecuritySeverity, number>> = {};
    for (const f of open) {
      const t = Date.parse(f.firstSeenAt);
      if (t >= start && t < start + DAY_MS) counts[f.severity] = (counts[f.severity] ?? 0) + 1;
    }
    return {
      label: i === 6 ? "Today" : new Date(start).toLocaleDateString(undefined, { weekday: "short" }),
      parts: toneParts(counts),
    };
  });

  // schedules: did the last fire start a check
  const allSchedules = schedules.data?.items ?? [];
  const scheduleState = (sc: (typeof allSchedules)[number]): Status =>
    !sc.enabled ? "neutral" : sc.lastError ? "error" : sc.lastRunAt ? "ok" : "info";
  const scheduleStates = regular.map(scheduleState);
  const failedSchedule = regular.find((sc) => sc.lastError);
  const nextSchedule = regular
    .filter((sc) => sc.nextRunAt)
    .sort((a, b) => a.nextRunAt!.localeCompare(b.nextRunAt!))[0];
  const cards = "transition-colors hover:border-border-strong";

  const loading = targets.isLoading || findings.isLoading;
  const error = targets.error ?? findings.error;

  // the one sentence at the top: worst thing first
  const status: { tone: Status; label: string; sentence: string } =
    live.length === 0
      ? { tone: "info", label: "Get started", sentence: "Nothing is protected yet. Add an app you own and we will show you exactly what we check before anything runs." }
      : important.length > 0
        ? {
            tone: "error",
            label: "Needs attention",
            sentence: `${plural(important.length, "important issue")} need${important.length === 1 ? "s" : ""} a decision.`,
          }
        : open.length > 0
          ? { tone: "warn", label: "A few things to review", sentence: `${plural(open.length, "issue")} to look at — nothing marked important.` }
          : drafts.length > 0 && ready.length === 0
            ? { tone: "warn", label: "Waiting for approval", sentence: `${plural(drafts.length, "app")} need${drafts.length === 1 ? "s" : ""} an admin's approval before the first check.` }
            : { tone: "ok", label: "Looking good", sentence: "No issues are waiting for a decision." };
  const coverage =
    live.length === 0
      ? null
      : `${plural(ready.length, "protected app")}${lastChecked ? `, last checked ${ago(lastChecked)}` : ", not checked yet"}.`;

  const steps: NextStep[] = [];
  if (important.length > 0)
    steps.push({
      key: "important",
      tone: "error",
      title: `Review ${plural(important.length, "important issue")}`,
      detail: "Decide whether to fix, accept or dismiss each one.",
      href: "/security/findings",
      action: "Review",
    });
  if (drafts.length > 0)
    steps.push({
      key: "drafts",
      tone: "warn",
      title: canApprove ? `Approve ${plural(drafts.length, "app")} for checking` : `${plural(drafts.length, "app")} waiting for an admin`,
      detail: canApprove ? "Confirm each one is safe to check, then start its first check." : "A workspace admin has to confirm each one is safe to check.",
      href: drafts.length === 1 ? `/security/targets/${drafts[0].id}` : "/security/targets",
      action: canApprove ? "Approve" : "View",
    });
  if (neverChecked.length > 0)
    steps.push({
      key: "first",
      tone: "info",
      title: `Run the first check on ${neverChecked.length === 1 ? neverChecked[0].name : plural(neverChecked.length, "app")}`,
      detail: "A safe review reads the API description and sends nothing to the app.",
      href: neverChecked.length === 1 ? `/security/targets/${neverChecked[0].id}` : "/security/targets",
      action: "Start",
    });
  if (open.length > important.length)
    steps.push({
      key: "other",
      tone: "warn",
      title: `Look at ${plural(open.length - important.length, "other issue")}`,
      detail: "Lower-severity issues that still need a decision.",
      href: "/security/findings",
      action: "Review",
    });
  if (ready.length > 0 && regular.length === 0)
    steps.push({
      key: "schedule",
      tone: "info",
      title: "Set up automatic checks",
      detail: "Check your apps every week, or before each release, without remembering to.",
      href: "/security/schedules",
      action: "Set up",
    });

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Security health"
        description="See what needs attention and keep your apps protected with safe, approved checks."
        empty={!targets.isLoading && !targets.error && live.length === 0}
        actions={
          canWrite ? (
            <Button className="cta" onClick={() => setProtecting(true)}>
              <ShieldPlus className="mr-1.5 size-4" />
              Protect an app
            </Button>
          ) : undefined
        }
      />

      {error && <p className="text-xs text-error">{isApiError(error) ? error.message : "Could not load security health"}</p>}

      <section className="surface-highlight rounded-xl border border-border bg-card p-4 sm:p-5">
        {loading ? (
          <p className="text-xs text-fg-subtle">Loading…</p>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2">
                <StatusDot status={status.tone} />
                <span className="text-base font-semibold text-foreground">{status.label}</span>
              </div>
              <p className="text-[13px] text-muted-foreground">
                {status.sentence} {coverage}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {open.length > 0 ? (
                <Button render={<Link href="/security/findings" />}>
                  Review issues
                  <ArrowRight className="ml-1.5 size-4" />
                </Button>
              ) : live.length === 0 && canWrite ? (
                <Button onClick={() => setProtecting(true)}>
                  Protect your first app
                  <ArrowRight className="ml-1.5 size-4" />
                </Button>
              ) : null}
              {live.length > 0 && (
                <Button variant="outline" render={<Link href="/security/targets" />}>
                  View protected apps
                </Button>
              )}
            </div>
          </div>
        )}
      </section>

      {live.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-4">
          {linked(
            "/security/targets",
            <StatCard
              className={cards}
              icon={<ShieldCheck />}
              title="Protected apps"
              subtitle={drafts.length > 0 ? `${drafts.length} waiting for approval` : "ready to check"}
              value={String(ready.length)}
              context={`of ${live.length}`}
              badge={
                drafts.length > 0
                  ? { status: "info", label: `${drafts.length} waiting` }
                  : neverChecked.length > 0
                    ? { status: "neutral", label: `${neverChecked.length} not checked` }
                    : { status: "ok", label: "all checked" }
              }
              detail={
                lastRunTarget ? (
                  <StatDetail label="Last check" aside={ago(lastRunTarget.lastRun!.createdAt)}>
                    {lastRunTarget.name}
                  </StatDetail>
                ) : (
                  <StatDetail label="Last check">not checked yet</StatDetail>
                )
              }
              chart={<TickStrip items={targetStates} />}
              footer={
                <Legend
                  items={[
                    { status: "ok", label: "clean", value: countTargets("ok") },
                    { status: "error", label: "important issues", value: countTargets("error") },
                    { status: "warn", label: "other issues", value: countTargets("warn") },
                    { status: "info", label: "waiting", value: countTargets("info") },
                    { status: "neutral", label: "not checked", value: countTargets("neutral") },
                  ]}
                />
              }
            />,
          )}

          {linked(
            "/security/findings",
            <StatCard
              className={cards}
              icon={<ShieldAlert />}
              title="Important issues"
              subtitle="urgent or important"
              value={String(important.length)}
              context={`of ${open.length} open`}
              badge={important.length > 0 ? { status: "error", label: "needs a decision" } : { status: "ok", label: "none" }}
              detail={
                important[0] ? (
                  <StatDetail label="Worst" aside={targetName.get(important[0].targetId) ?? "Unknown app"}>
                    {important[0].title}
                  </StatDetail>
                ) : undefined
              }
              chart={
                <SegmentBar
                  parts={[
                    { status: "error", value: important.length },
                    { status: "neutral", value: open.length - important.length },
                  ]}
                />
              }
              footer={
                <Legend
                  keepZero
                  items={[
                    { status: "error", label: "critical", value: importantBySeverity.critical },
                    { status: "error", label: "high", value: importantBySeverity.high },
                    { status: "neutral", label: "less severe", value: open.length - important.length },
                  ]}
                />
              }
            />,
          )}

          {linked(
            "/security/findings",
            <StatCard
              className={cards}
              icon={<ListTodo />}
              title="Issues to resolve"
              subtitle="need a decision · found this week"
              value={String(open.length)}
              context="open"
              badge={open.length > 0 ? { status: "warn", label: "to review" } : { status: "ok", label: "all decided" }}
              detail={
                newest ? (
                  <StatDetail label="Newest" aside={ago(newest.firstSeenAt)}>
                    {newest.title}
                  </StatDetail>
                ) : undefined
              }
              chart={<DayBars days={foundDays} />}
              footer={
                open.length > 0 ? (
                  <Legend items={SEVERITIES.map((sev) => ({ status: SEVERITY_TONE[sev], label: sev, value: bySeverity[sev] ?? 0 }))} />
                ) : (
                  <span>No open issues</span>
                )
              }
            />,
          )}

          {linked(
            "/security/schedules",
            <StatCard
              className={cards}
              icon={<CalendarClock />}
              title="Automatic checks"
              subtitle={regular.length > 0 ? "running on a schedule" : "none set up yet"}
              value={String(regular.length)}
              context={allSchedules.length > regular.length ? `of ${allSchedules.length} enabled` : "enabled"}
              badge={
                failedSchedule
                  ? { status: "error", label: "last start failed" }
                  : regular.length > 0
                    ? { status: "ok", label: "on schedule" }
                    : ready.length > 0
                      ? { status: "warn", label: "not set up" }
                      : null
              }
              detail={
                failedSchedule ? (
                  <StatDetail label="Failed" aside={targetName.get(failedSchedule.targetId)}>
                    {failedSchedule.name}
                  </StatDetail>
                ) : nextSchedule ? (
                  <StatDetail label="Next" aside={until(nextSchedule.nextRunAt!)}>
                    {nextSchedule.name}
                  </StatDetail>
                ) : undefined
              }
              chart={<TickStrip items={scheduleStates} />}
              footer={
                regular.length > 0 ? (
                  <Legend
                    items={[
                      { status: "ok", label: "ran", value: scheduleStates.filter((x) => x === "ok").length },
                      { status: "error", label: "failed to start", value: scheduleStates.filter((x) => x === "error").length },
                      { status: "info", label: "not run yet", value: scheduleStates.filter((x) => x === "info").length },
                    ]}
                  />
                ) : (
                  <span>No checks on a schedule</span>
                )
              }
            />,
          )}
        </div>
      )}

      {steps.length > 0 && (
        <Frame crumbs={[slug, "security", "Do this next"]} bodyClassName="p-0 space-y-0 sm:p-0">
          <ul className="divide-y divide-border">
            {steps.map((step) => (
              <li key={step.key} className="flex items-center gap-3 px-3 py-3 sm:px-4">
                <StatusDot status={step.tone} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-foreground">{step.title}</p>
                  <p className="truncate text-xs text-fg-subtle">{step.detail}</p>
                </div>
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => (step.href ? router.push(step.href) : step.onClick?.())}>
                  {step.action}
                </Button>
              </li>
            ))}
          </ul>
        </Frame>
      )}

      <div>
        <p className="mb-2 text-[13px] font-medium text-foreground">What would you like to do?</p>
        <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-3">
          <GoalCard
            icon={<ShieldPlus />}
            title="Protect an app"
            description="Add an app you own and choose what we may safely check."
            onClick={canWrite ? () => setProtecting(true) : undefined}
            href={canWrite ? undefined : "/security/targets"}
          />
          <GoalCard icon={<ShieldAlert />} title="Review issues" description="Understand what was found and decide what to do." href="/security/findings" />
          <GoalCard icon={<CalendarClock />} title="Set up automatic checks" description="Keep checking on a schedule, or before each release." href="/security/schedules" />
        </div>
      </div>

      {open.length > 0 && (
        <Frame
          crumbs={[slug, "security", "Issues to resolve"]}
          bodyClassName="p-0 space-y-0 sm:p-0"
          right={
            <Link href="/security/findings" className="text-fg-subtle hover:text-foreground">
              All issues
            </Link>
          }
        >
          <ul className="divide-y divide-border">
            {open.slice(0, 5).map((f) => (
              <IssueRow key={f.id} finding={f} appName={targetName.get(f.targetId)} />
            ))}
          </ul>
        </Frame>
      )}

      <Panel title="Advanced tools" description="For troubleshooting and fine-tuning — you do not need these to stay protected.">
        <div className="grid grid-cols-1 gap-2 @xl:grid-cols-2 @4xl:grid-cols-4">
          <ToolLink href="/security/runs" icon={<ListChecks />} title="Check history" hint="Every check that ran" />
          <ToolLink href="/security/traffic" icon={<ArrowLeftRight />} title="Request history" hint="Captured and replayed requests" />
          <ToolLink href="/security/plans" icon={<ShieldCheck />} title="Check plans" hint="Exactly what a check tests" />
          <ToolLink href="/settings?tab=security" icon={<Settings2 />} title="Settings" hint="Engines and production access" />
        </div>
      </Panel>

      {protecting && <ProtectAppDialog onClose={() => setProtecting(false)} onSaved={(target) => router.push(`/security/targets/${target.id}`)} />}
    </div>
  );
}

function GoalCard({ icon, title, description, href, onClick }: { icon: React.ReactNode; title: string; description: string; href?: string; onClick?: () => void }) {
  const body = (
    <>
      <span className="flex size-8 items-center justify-center rounded-md bg-elev-2 text-muted-foreground [&_svg]:size-4">{icon}</span>
      <span className="mt-3 block text-[13px] font-medium text-foreground">{title}</span>
      <span className="mt-0.5 block text-xs text-fg-subtle">{description}</span>
    </>
  );
  const className = "surface-highlight block rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-border-strong";
  return onClick ? (
    <button type="button" onClick={onClick} className={className}>
      {body}
    </button>
  ) : (
    <Link href={href ?? "#"} className={className}>
      {body}
    </Link>
  );
}

function IssueRow({ finding, appName }: { finding: SecurityFindingBrief; appName?: string }) {
  const plain = categoryPlain(finding.category);
  return (
    <li>
      <Link href={`/security/findings?finding=${finding.id}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/40 sm:px-4">
        <SeverityPill severity={finding.severity} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] text-foreground">
            {SEVERITY_WORD[finding.severity]}: {finding.title}
          </p>
          <p className="truncate text-xs text-fg-subtle">
            {appName ?? "Unknown app"}
            {plain ? ` · ${plain}` : ""}
          </p>
        </div>
        <ArrowRight className="size-4 shrink-0 text-fg-subtle" />
      </Link>
    </li>
  );
}

function ToolLink({ href, icon, title, hint }: { href: string; icon: React.ReactNode; title: string; hint: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 rounded-md border border-border px-3 py-2 hover:bg-muted/40">
      <span className="text-fg-subtle [&_svg]:size-4">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[13px] text-foreground">{title}</span>
        <span className="block truncate text-[11px] text-fg-subtle">{hint}</span>
      </span>
    </Link>
  );
}
