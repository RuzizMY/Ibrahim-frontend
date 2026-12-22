"use client";

// Remediation (PLAN_2 P4, P8): self-healing policies, their execution log, the
// workspace kill-switch, and maintenance windows.
//
// The kill-switch sits at the top of the page rather than behind a tab. It is the
// control an operator reaches for when something is going wrong, and the moment
// they need it is the moment they should not be hunting for it.

import { useState } from "react";
import Link from "next/link";
import {
  Activity,
  CalendarClock,
  Loader2,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  DayBars,
  Frame,
  Legend,
  Meta,
  PageHeader,
  Panel,
  StatCard,
  StatDetail,
  StatusPill,
  TickStrip,
  confirmAction,
  type Status,
  ValueSkeleton,
} from "@/components/ops";
import { ExecutionDetail } from "@/components/remediation/ExecutionDetail";
import { confirmRunPolicy } from "@/components/remediation/confirm-run";
import {
  KillSwitchPanel,
  StatusBadge,
} from "@/components/remediation/KillSwitch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useInfraNodes } from "@/hooks/api/useInfra";
import {
  useCreateWindow,
  useDeletePolicy,
  useDeleteWindow,
  useMaintenanceWindows,
  useRemediationExecutions,
  useRemediationPolicies,
  useRemediationStream,
  useRunPolicy,
} from "@/hooks/api/useRemediation";
import { isApiError } from "@/lib/api";
import type {
  ExecutionStatus,
  RemediationPolicy,
  RemediationTarget,
  RemediationTrigger,
} from "@/lib/api/endpoints/remediation";
import { useAuthStore, useWorkspaceSlug } from "@/lib/auth-store";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Policy mode as a state chip: disabled · shadow (logs only) · live (issues commands). */
function ModePill({ policy }: { policy: RemediationPolicy }) {
  const [status, label] = !policy.enabled
    ? (["neutral", "disabled"] as const)
    : policy.dryRun
      ? (["info", "shadow"] as const)
      : (["warn", "live"] as const);
  return (
    <StatusPill status={status} className="w-[74px] justify-center">
      {label}
    </StatusPill>
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** a policy's mode as a state — the same tones ModePill uses */
const policyMode = (p: RemediationPolicy): Status =>
  !p.enabled ? "neutral" : p.dryRun ? "info" : "warn";

const RUN_STATUS: Record<ExecutionStatus, Status> = {
  succeeded: "ok",
  failed: "error",
  escalated: "warn",
  running: "deploy",
  skipped: "neutral",
};

function relTime(iso: string | null): string {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return "—";
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

const triggerLabel = (t: RemediationTrigger): string => {
  switch (t.kind) {
    case "alert":
      return `alert ${t.on}`;
    case "metric":
      return "metric condition";
    case "schedule":
      return `schedule ${t.cron}`;
    case "manual":
      return "manual";
  }
};

const targetLabel = (t: RemediationTarget): string => {
  switch (t.kind) {
    case "node":
      return `${t.nodeIds.length} node${t.nodeIds.length === 1 ? "" : "s"}`;
    case "roleTag":
      return `tags: ${t.tags.join(", ")}`;
    case "all":
      return "all nodes";
  }
};

export default function RemediationPage() {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const { setRightPanel } = useLayoutStore();
  const workspaceSlug = useWorkspaceSlug();

  const policies = useRemediationPolicies();
  const executions = useRemediationExecutions({ limit: 50 });
  const windows = useMaintenanceWindows();
  const nodes = useInfraNodes();
  const runPolicy = useRunPolicy();
  const deletePolicy = useDeletePolicy();

  useRemediationStream(workspaceId);
  /** the clock the "this week" bars are drawn against — read once, not per render */
  const [now] = useState(() => Date.now());

  const nodeName = (id: string) =>
    nodes.data?.items.find((n) => n.id === id)?.name ?? `${id.slice(0, 8)}…`;
  const policyName = (id: string) =>
    policies.data?.items.find((p) => p.id === id)?.name ?? `${id.slice(0, 8)}…`;

  async function run(policy: RemediationPolicy) {
    if (!(await confirmRunPolicy(policy))) return;
    try {
      const res = await runPolicy.mutateAsync({ id: policy.id });
      toast.success(
        res.enqueued === 0
          ? "No online node matched this policy's target"
          : `Queued on ${res.enqueued} node${res.enqueued === 1 ? "" : "s"}`,
      );
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to run the policy");
    }
  }

  async function remove(policy: RemediationPolicy) {
    if (
      !(await confirmAction({
        title: `Delete policy ${policy.name}?`,
        description: "It stops running automatically. Its execution history is kept.",
        confirmLabel: "Delete policy",
        tone: "danger",
      }))
    )
      return;
    try {
      await deletePolicy.mutateAsync(policy.id);
      toast.success("Policy deleted");
    } catch (err) {
      toast.error(
        isApiError(err) ? err.message : "Failed to delete the policy",
      );
    }
  }

  const policyItems = policies.data?.items ?? [];
  const executionItems = executions.data?.items ?? [];
  const livePolicies = policyItems.filter((p) => p.enabled && !p.dryRun).length;
  const shadowPolicies = policyItems.filter((p) => p.enabled && p.dryRun).length;
  const failedRuns = executionItems.filter((e) => e.status === "failed").length;
  const skippedRuns = executionItems.filter((e) => e.status === "skipped").length;
  const windowItems = windows.data?.items ?? [];
  const openWindows = windowItems.filter((w) => w.open).length;
  const openWindow = windowItems.find((w) => w.open) ?? null;
  const scheduledWindow = windowItems.find((w) => w.enabled) ?? null;
  const disabledPolicies = policyItems.filter((p) => !p.enabled).length;
  const lastFired =
    policyItems
      .filter((p) => p.lastTriggeredAt)
      .sort(
        (a, b) =>
          new Date(b.lastTriggeredAt!).getTime() -
          new Date(a.lastTriggeredAt!).getTime(),
      )[0] ?? null;
  const widestLive =
    policyItems
      .filter((p) => p.enabled && !p.dryRun)
      .sort((a, b) => b.maxNodes - a.maxNodes)[0] ?? null;
  const runCount = (status: ExecutionStatus) =>
    executionItems.filter((e) => e.status === status).length;
  // oldest → newest, so the strip reads left to right like a timeline
  const byStart = [...executionItems].sort(
    (a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime(),
  );
  const runTicks = byStart.map((e) => RUN_STATUS[e.status]);
  const lastFailure =
    [...byStart].reverse().find((e) => e.status === "failed") ?? null;
  // live (non-shadow) runs on each of the last 7 days
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const liveRuns = executionItems.filter((e) => !e.dryRun);
  const liveRunsWeek = { ok: 0, failed: 0 };
  const liveRunDays = Array.from({ length: 7 }, (_, i) => {
    const start = startOfToday - (6 - i) * DAY_MS;
    const inDay = liveRuns.filter((e) => {
      const t = new Date(e.startedAt).getTime();
      return t >= start && t < start + DAY_MS;
    });
    const ok = inDay.filter((e) => e.status === "succeeded").length;
    const failed = inDay.filter((e) => e.status === "failed").length;
    liveRunsWeek.ok += ok;
    liveRunsWeek.failed += failed;
    return {
      label:
        i === 6
          ? "Today"
          : new Date(start).toLocaleDateString(undefined, { weekday: "short" }),
      parts: [
        { status: "ok" as Status, value: ok },
        { status: "error" as Status, value: failed },
      ],
    };
  });

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Auto-Fix"
        description="Rules that fix a problem on your Fleet Agents nodes without waiting for a human."
        empty={!policies.isLoading && policyItems.length === 0}
        actions={
          /* the one brand CTA on this screen */
          <Button className="cta" render={<Link href="/remediation/policies/new" />}>
            <Plus className="mr-2 size-4" />
            New policy
          </Button>
        }
      />

      <KillSwitchPanel />

      {/* Each card: the number, the one policy / run / window worth opening,
          and the shape behind it — colours as the tables below use them. */}
      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-4">
        <StatCard
          icon={<ShieldCheck />}
          title="Policies"
          subtitle={`${shadowPolicies} in shadow mode`}
          value={policies.isLoading ? <ValueSkeleton /> : policies.isError ? "—" : policyItems.length}
          context={policies.isError ? "not loaded" : `${livePolicies + shadowPolicies} enabled`}
          badge={
            policies.isLoading || policies.isError
              ? null
              : policyItems.length > 0
                ? { status: "ok", label: "set up" }
                : { status: "neutral", label: "none yet" }
          }
          detail={
            lastFired ? (
              <StatDetail label="Last fired" aside={relTime(lastFired.lastTriggeredAt)}>
                {lastFired.name}
              </StatDetail>
            ) : policyItems.length > 0 ? (
              <StatDetail label="Last fired">never</StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={policyItems.map(policyMode)} />}
          footer={
            policyItems.length ? (
              <Legend
                items={[
                  { status: "warn", label: "live", value: livePolicies },
                  { status: "info", label: "shadow", value: shadowPolicies },
                  { status: "neutral", label: "disabled", value: disabledPolicies },
                ]}
              />
            ) : (
              <span>No policies yet</span>
            )
          }
        />
        <StatCard
          icon={<Zap />}
          title="Live policies"
          subtitle="issue real commands"
          value={policies.isLoading ? <ValueSkeleton /> : policies.isError ? "—" : livePolicies}
          context={policies.isError ? "not loaded" : `of ${policyItems.length}`}
          badge={
            policies.isLoading || policies.isError
              ? null
              : livePolicies > 0
                ? { status: "warn", label: "acting on hosts" }
                : { status: "neutral", label: "none live" }
          }
          detail={
            widestLive ? (
              <StatDetail label="Widest" aside={`up to ${widestLive.maxNodes} node${widestLive.maxNodes === 1 ? "" : "s"}`}>
                {widestLive.name}
              </StatDetail>
            ) : undefined
          }
          chart={<DayBars days={liveRunDays} />}
          footer={
            liveRunsWeek.ok + liveRunsWeek.failed > 0 ? (
              <>
                <Legend
                  items={[
                    { status: "ok", label: "succeeded", value: liveRunsWeek.ok },
                    { status: "error", label: "failed", value: liveRunsWeek.failed },
                  ]}
                />
                <span className="ml-auto">live runs this week</span>
              </>
            ) : (
              <span>No live runs this week</span>
            )
          }
        />
        <StatCard
          icon={<Activity />}
          title="Failed runs"
          subtitle={`${skippedRuns} skipped by a guard · last ${executionItems.length}`}
          value={executions.isLoading ? <ValueSkeleton /> : executions.isError ? "—" : failedRuns}
          context={executions.isError ? "not loaded" : `of ${executionItems.length} recent`}
          badge={
            executions.isLoading || executions.isError
              ? null
              : failedRuns > 0
                ? { status: "error", label: "failing" }
                : executionItems.length > 0
                  ? { status: "ok", label: "none failed" }
                  : { status: "neutral", label: "no runs" }
          }
          detail={
            lastFailure ? (
              <StatDetail label="Latest" aside={relTime(lastFailure.startedAt)}>
                {policyName(lastFailure.policyId)}
                <span className="text-muted-foreground"> on {nodeName(lastFailure.nodeId)}</span>
              </StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={runTicks} />}
          footer={
            executionItems.length ? (
              <Legend
                keepZero
                items={[
                  { status: "error", label: "failed", value: failedRuns },
                  { status: "ok", label: "succeeded", value: runCount("succeeded") },
                  { status: "warn", label: "escalated", value: runCount("escalated") },
                  { status: "deploy", label: "running", value: runCount("running") },
                  { status: "neutral", label: "skipped", value: skippedRuns },
                ]}
              />
            ) : (
              <span>Nothing has run yet</span>
            )
          }
        />
        <StatCard
          icon={<CalendarClock />}
          title="Maintenance open"
          subtitle={openWindows > 0 ? "automated runs paused" : "no window open"}
          value={windows.isLoading ? <ValueSkeleton /> : windows.isError ? "—" : openWindows}
          context={windows.isError ? "not loaded" : `of ${windowItems.length} window${windowItems.length === 1 ? "" : "s"}`}
          badge={
            windows.isLoading || windows.isError
              ? null
              : openWindows > 0
                ? { status: "warn", label: "runs paused" }
                : { status: "neutral", label: "closed" }
          }
          detail={
            openWindow ? (
              <StatDetail label="Open" aside={`${Math.round(openWindow.durationSeconds / 360) / 10}h long`}>
                {openWindow.name}
              </StatDetail>
            ) : scheduledWindow ? (
              <StatDetail label="Scheduled" aside={scheduledWindow.cron}>
                {scheduledWindow.name}
              </StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={windowItems.map((w) => (w.open ? "warn" : w.enabled ? "ok" : "neutral"))} />}
          footer={
            windowItems.length ? (
              <Legend
                items={[
                  { status: "warn", label: "open", value: openWindows },
                  { status: "ok", label: "scheduled", value: windowItems.filter((w) => w.enabled && !w.open).length },
                  { status: "neutral", label: "disabled", value: windowItems.filter((w) => !w.enabled && !w.open).length },
                ]}
              />
            ) : (
              <span>No maintenance windows</span>
            )
          }
        />
      </div>

      <Tabs defaultValue="policies">
        <TabsList>
          <TabsTrigger value="policies">Policies</TabsTrigger>
          <TabsTrigger value="executions">Executions</TabsTrigger>
          <TabsTrigger value="windows">Maintenance</TabsTrigger>
        </TabsList>

        {/* ---- policies ---- */}
        <TabsContent value="policies">
          <Frame
            crumbs={[workspaceSlug, "auto-fix", "Policies"]}
            description="What each rule watches for and the action it takes."
            empty={!policies.isLoading && !policies.isError && policyItems.length === 0}
            right={<Meta parts={[`${policyItems.length} policies`]} />}
            bodyClassName="p-0 sm:p-0 space-y-0"
          >
            <p className="px-3 py-2.5 text-[13px] text-muted-foreground sm:px-4">
              A policy in shadow mode logs everything it would have done and
              issues nothing.
            </p>
            <QueryState
              isLoading={policies.isLoading}
              isError={policies.isError}
              error={policies.error}
              isEmpty={policies.data?.items.length === 0}
              emptyIcon={ShieldCheck}
              emptyTitle="No remediation policies"
              emptyText="A policy watches an alert rule and runs an ordered set of commands on the hosts it names. New policies start in shadow mode."
              onRetry={() => void policies.refetch()}
            >
              <div className="border-t border-border">
                <Table className="table-roomy">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">name</TableHead>
                      <TableHead>trigger</TableHead>
                      <TableHead>target</TableHead>
                      <TableHead className="text-right">steps</TableHead>
                      <TableHead>mode</TableHead>
                      <TableHead>last run</TableHead>
                      <TableHead className="pr-4 text-right">actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {policies.data?.items.map((p) => (
                      <TableRow key={p.id} className={cn(!p.enabled && "opacity-60")}>
                        <TableCell className="pl-4">
                          <Link
                            href={`/remediation/policies/${p.id}`}
                            className="text-sm font-medium text-foreground hover:text-primary"
                          >
                            {p.name}
                          </Link>
                          {p.description && (
                            <p className="max-w-xs truncate text-xs text-muted-foreground">
                              {p.description}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {triggerLabel(p.trigger)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {targetLabel(p.target)}
                          <span className="text-fg-subtle">
                            {" "}
                            · max {p.maxNodes}
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                          {p.steps.length}
                          {p.escalation?.length
                            ? ` + ${p.escalation.length} esc`
                            : ""}
                        </TableCell>
                        <TableCell>
                          <ModePill policy={p} />
                        </TableCell>
                        <TableCell className="tabular-nums text-[11px] text-fg-subtle">
                          {relTime(p.lastTriggeredAt)}
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          <div className="flex items-center justify-end gap-0.5">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title="Run now"
                              onClick={() => run(p)}
                              disabled={runPolicy.isPending}
                            >
                              <Play className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title="Delete"
                              className="hover:bg-error/12 hover:text-error"
                              onClick={() => remove(p)}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </QueryState>
          </Frame>
        </TabsContent>

        {/* ---- executions ---- */}
        <TabsContent value="executions">
          <Frame
            crumbs={[workspaceSlug, "auto-fix", "Executions"]}
            description="Every time a rule acted, and whether the fix held."
            empty={!executions.isLoading && !executions.isError && executionItems.length === 0}
            right={<Meta parts={["newest first", `${executionItems.length} runs`]} />}
            bodyClassName="p-0 sm:p-0 space-y-0"
          >
            <p className="px-3 py-2.5 text-[13px] text-muted-foreground sm:px-4">
              Every run, including the ones a guard refused — a skipped row
              names the guard.
            </p>
            <QueryState
              isLoading={executions.isLoading}
              isError={executions.isError}
              error={executions.error}
              isEmpty={executions.data?.items.length === 0}
              emptyIcon={Activity}
              emptyTitle="Nothing has run yet"
              emptyText="Policy runs land here, including the ones a guard refused."
              onRetry={() => void executions.refetch()}
            >
              <ul className="border-t border-border px-1.5 py-1.5 sm:px-2.5">
                {executions.data?.items.map((e) => (
                  <li key={e.id} className="border-b border-border last:border-b-0">
                    <button
                      type="button"
                      className="flex min-h-[52px] w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors duration-200 hover:bg-elev-3"
                      onClick={() =>
                        setRightPanel(
                          "Execution",
                          <ExecutionDetail executionId={e.id} />,
                        )
                      }
                    >
                      <StatusBadge status={e.status} className="shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 truncate text-foreground">
                          <span className="truncate">{policyName(e.policyId)}</span>
                          {e.dryRun && <StatusPill status="info">shadow</StatusPill>}
                        </p>
                        <Meta
                          className="block truncate"
                          parts={[
                            nodeName(e.nodeId),
                            e.skipReason ??
                              e.error ??
                              `${e.commandIds.length} command(s)`,
                          ]}
                        />
                      </div>
                      <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">
                        {relTime(e.startedAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </QueryState>
          </Frame>
        </TabsContent>

        {/* ---- maintenance windows ---- */}
        <TabsContent value="windows">
          <MaintenanceWindows workspaceSlug={workspaceSlug} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function MaintenanceWindows({ workspaceSlug }: { workspaceSlug: string }) {
  const windows = useMaintenanceWindows();
  const create = useCreateWindow();
  const remove = useDeleteWindow();

  const [name, setName] = useState("");
  const [cron, setCron] = useState("0 2 * * *");
  const [timezone, setTimezone] = useState("UTC");
  const [hours, setHours] = useState(2);

  async function add() {
    if (!name.trim()) {
      toast.error("Name is required");
      return;
    }
    try {
      await create.mutateAsync({
        name: name.trim(),
        cron,
        timezone,
        durationSeconds: Math.max(60, Math.round(hours * 3600)),
      });
      toast.success("Window created");
      setName("");
    } catch (err) {
      toast.error(
        isApiError(err) ? err.message : "Failed to create the window",
      );
    }
  }

  return (
    <Frame
      crumbs={[workspaceSlug, "auto-fix", "Maintenance windows"]}
      description="Periods when no rule is allowed to act."
      empty={!windows.isLoading && !windows.isError && (windows.data?.items.length ?? 0) === 0}
      right={<Meta parts={[`${windows.data?.items.length ?? 0} windows`]} />}
    >
      <p className="text-[13px] text-muted-foreground">
        While a window is open, automated runs against hosts in its scope are
        skipped and logged. Commands you issue by hand are unaffected.
      </p>
      <Panel title="New window" icon={<CalendarClock />}>
        <div className="grid gap-3 md:grid-cols-5">
          <div className="space-y-1.5 md:col-span-2">
            <Label className="text-[11px] font-normal text-fg-subtle">Name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nightly patching"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Cron</Label>
            <Input
              value={cron}
              onChange={(e) => setCron(e.target.value)}
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Timezone</Label>
            <Input
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Hours</Label>
            <div className="flex gap-2">
              <Input
                type="number"
                min={0.5}
                step={0.5}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value) || 1)}
                className="tabular-nums"
              />
              <Button onClick={add} disabled={create.isPending} aria-label="Add window">
                {create.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
              </Button>
            </div>
          </div>
        </div>
      </Panel>

      <QueryState
        isLoading={windows.isLoading}
        isError={windows.isError}
        error={windows.error}
        isEmpty={windows.data?.items.length === 0}
        emptyIcon={CalendarClock}
        emptyTitle="No maintenance windows"
        emptyText="Automated runs are never paused until you define one."
        onRetry={() => void windows.refetch()}
      >
        <div className="overflow-hidden rounded-lg border border-border">
          <Table className="table-roomy">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">name</TableHead>
                <TableHead>schedule</TableHead>
                <TableHead className="text-right">duration</TableHead>
                <TableHead>scope</TableHead>
                <TableHead>state</TableHead>
                <TableHead className="pr-4 text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {windows.data?.items.map((w) => (
                <TableRow key={w.id}>
                  <TableCell className="pl-4 text-sm font-medium text-foreground">{w.name}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    <code className="font-mono">{w.cron}</code>{" "}
                    <span className="text-fg-subtle">{w.timezone}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                    {(w.durationSeconds / 3600).toFixed(1)}h
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {targetLabel(w.scope)}
                  </TableCell>
                  <TableCell>
                    {w.open ? (
                      <StatusPill status="warn" className="w-[74px] justify-center">
                        open now
                      </StatusPill>
                    ) : (
                      <StatusPill status="neutral" className="w-[74px] justify-center">
                        closed
                      </StatusPill>
                    )}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="hover:bg-error/12 hover:text-error"
                      onClick={async () => {
                        if (
                          !(await confirmAction({
                            title: `Delete maintenance window ${w.name}?`,
                            description: w.open
                              ? `The window is open now: Auto-Fix resumes on ${targetLabel(w.scope)} immediately.`
                              : `Auto-Fix will no longer pause on ${targetLabel(w.scope)} during this window.`,
                            confirmLabel: "Delete window",
                            tone: "danger",
                          }))
                        )
                          return;
                        remove.mutate(w.id);
                      }}
                      aria-label="Delete window"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </QueryState>
    </Frame>
  );
}
