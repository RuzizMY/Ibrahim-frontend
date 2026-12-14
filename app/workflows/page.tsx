"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Workflow,
  Plus,
  Play,
  Pause,
  Settings2,
  Trash2,
  History,
  CircleCheck,
  Timer,
} from "lucide-react";
import {
  DayBars,
  Frame,
  Legend,
  Meta,
  Pill,
  StatCard,
  StatDetail,
  StatusPill,
  TickStrip,
  TrendLine,
  statusTone,
  type Status,
  confirmAction,
} from "@/components/ops";
import { relativeTime } from "@/lib/infra-format";
import { PoolsPanel } from "@/components/workflow/PoolsPanel";
import {
  useWorkflows,
  useDeleteWorkflow,
  useSetWorkflowEnabled,
  useRunWorkflow,
  useWorkflowsMetrics,
  useWorkflowRunStrips,
  useAllWorkflowRuns,
} from "@/hooks/api/useWorkflows";
import { QueryState } from "@/components/api/QueryState";
import { formatDuration } from "@/components/workflow/run-format";
import { statusWord, taskTone } from "@/components/workflow/RunDag";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import type {
  Workflow as WorkflowType,
  WorkflowTrigger,
  WorkflowSource,
  WorkflowAction,
  RunStripEntry,
  WorkflowRunInput,
} from "@/lib/api/endpoints/workflows";

/** Run-strip squares: the status tone as a bar, in flight pulses. */
const STRIP_FILL: Record<Status, string> = {
  ok: "bg-ok",
  info: "bg-info",
  warn: "bg-warn",
  error: "bg-error",
  deploy: "bg-deploy animate-pulse",
  neutral: "bg-fg-subtle/40",
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TONE_RANK: Record<Status, number> = { error: 0, warn: 1, deploy: 2, info: 3, neutral: 4, ok: 5 };

type RunInputRow = {
  key: string;
  value: string;
};

const DEFAULT_RUN_INPUTS = ["input1", "input2"];

/** Every `ctx.input.<name>` the workflow's definition refers to, in first-seen order. */
function referencedRunInputs(wf: WorkflowType): string[] {
  const text = JSON.stringify([wf.tasks ?? wf.compiledTasks, wf.source, wf.transform, wf.action]) ?? "";
  const names = new Set<string>();
  for (const m of text.matchAll(/ctx\.input\.([A-Za-z_][A-Za-z0-9_]*)/g)) names.add(m[1]);
  return [...names];
}

// ── Display helpers: Workflow trigger/source/action are discriminated unions.
function triggerLabel(t: WorkflowTrigger): string {
  switch (t.type) {
    case "schedule":
      return `cron: ${t.cron}`;
    case "interval":
      return `every ${t.everySeconds}s`;
    case "webhook":
      return "webhook";
    case "alert":
      return `alert ${t.on}`;
    // W6 — fires when an upstream workflow's run settles, carrying its interval
    case "workflow":
      return `after workflow ${t.on}`;
    // PLAN_10 Phase 5 — a support domain event
    case "support":
      return `support ${t.event}${t.priority ? ` (${t.priority})` : ""}`;
  }
}

function sourceLabel(s: WorkflowSource): string {
  switch (s.type) {
    case "datasource":
      return `${s.sourceId} (${s.query.kind})`;
    case "saved_search":
      return `saved: ${s.savedSearchId}`;
    case "none":
      return "—";
  }
}

/** A DAG workflow has no single action — describe its graph instead. */
function actionLabel(wf: WorkflowType): string {
  const a: WorkflowAction | null = wf.action;
  if (!a) {
    const count = wf.tasks?.length ?? wf.compiledTasks?.length ?? 0;
    return `${count} task${count === 1 ? "" : "s"}`;
  }
  switch (a.type) {
    case "slack":
      return `Slack ${a.channel}`;
    case "email":
      return `Email → ${a.to.join(", ")}`;
    case "telegram":
      return "Telegram";
    case "webhook":
      return `Webhook ${a.url}`;
    case "index":
      return `Index ${a.index}`;
    case "k8s":
      return `K8s ${a.operation}`;
    case "node-command":
      return `Node ${a.action}`;
    default:
      return "action";
  }
}

/** Last 30 runs as squares — oldest left, newest right, click to open the run. */
function RunStrip({ runs, onOpen }: { runs: RunStripEntry[]; onOpen: (runId: string) => void }) {
  if (runs.length === 0) {
    return <span className="text-[11px] text-fg-subtle">No runs yet</span>;
  }
  return (
    <div className="flex items-center gap-[3px]">
      {[...runs].reverse().map((r) => (
        <button
          key={r.id}
          title={`${r.status} · ${new Date(r.createdAt).toLocaleString()} · ${formatDuration(r.durationMs)}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpen(r.id);
          }}
          className={cn(
            "h-4 w-1.5 rounded-[2px] transition-transform duration-200 hover:scale-y-125",
            STRIP_FILL[taskTone(r.status)],
          )}
        />
      ))}
    </div>
  );
}

export default function WorkflowsPage() {
  const router = useRouter();
  const [tab, setTab] = useState("workflows");
  const [runWorkflow, setRunWorkflow] = useState<WorkflowType | null>(null);
  const [runInputs, setRunInputs] = useState<RunInputRow[]>([]);

  const q = useWorkflows();
  const workflows = q.data?.items ?? [];

  const metrics = useWorkflowsMetrics();
  const strips = useWorkflowRunStrips(30);
  const runsQ = useAllWorkflowRuns({ limit: 50 });
  const runs = runsQ.data?.items ?? [];

  const [now] = useState(() => Date.now());

  const deleteM = useDeleteWorkflow();
  const setEnabledM = useSetWorkflowEnabled();
  const runM = useRunWorkflow();

  async function handleToggle(wf: WorkflowType) {
    const pausing = wf.status === "active";
    if (
      !(await confirmAction({
        title: pausing ? `Pause workflow "${wf.name}"?` : `Resume workflow "${wf.name}"?`,
        description: pausing
          ? "Its schedule and triggers stop starting runs until it is resumed."
          : "Its schedule and triggers start runs again.",
        confirmLabel: pausing ? "Pause" : "Resume",
      }))
    )
      return;
    try {
      await setEnabledM.mutateAsync({ id: wf.id, enabled: wf.status !== "active" });
      toast.success(wf.status === "active" ? "Workflow paused" : "Workflow resumed");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to update workflow");
    }
  }

  function openRunDialog(wf: WorkflowType) {
    setRunWorkflow(wf);
    const referenced = referencedRunInputs(wf);
    setRunInputs((referenced.length > 0 ? referenced : DEFAULT_RUN_INPUTS).map((key) => ({ key, value: "" })));
  }

  function updateRunInput(index: number, patch: Partial<RunInputRow>) {
    setRunInputs((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function buildRunInput(): WorkflowRunInput | null {
    const input: WorkflowRunInput = {};
    for (const row of runInputs) {
      const key = row.key.trim();
      if (!key) {
        toast.error("Input names are required");
        return null;
      }
      if (Object.prototype.hasOwnProperty.call(input, key)) {
        toast.error(`Input "${key}" is duplicated`);
        return null;
      }
      input[key] = row.value;
    }
    return input;
  }

  async function handleRun(dryRun: boolean) {
    if (!runWorkflow) return;
    const input = buildRunInput();
    if (!input) return;
    try {
      const res = await runM.mutateAsync({ id: runWorkflow.id, dryRun, input });
      toast.success(dryRun ? `Dry run ${res.status}` : `Run ${res.status}`);
      setRunWorkflow(null);
      router.push(`/workflows/runs/${res.runId}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to run workflow");
    }
  }

  async function handleDelete(wf: WorkflowType) {
    if (
      !(await confirmAction({
        title: `Delete workflow "${wf.name}"?`,
        description: "The workflow and its schedule are removed; it will not run again.",
        confirmLabel: "Delete workflow",
        tone: "danger",
      }))
    )
      return;
    try {
      await deleteM.mutateAsync(wf.id);
      toast.success("Workflow deleted");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete workflow");
    }
  }

  const m = metrics.data;
  const successRate = m ? (m.successRate * 100).toFixed(1) : "—";
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const ws = workspace?.slug ?? "workspace";

  // ── the evidence behind the header cards: the run feed + the per-workflow strips this page already loads
  const lastRunOf = (wf: WorkflowType) => strips.data?.items?.[wf.id]?.[0];
  const workflowTones = workflows
    .map((wf): Status => {
      const last = lastRunOf(wf);
      if (wf.status !== "active" && !(last && (last.status === "running" || last.status === "queued"))) return "neutral";
      if (!last) return "neutral";
      const t = taskTone(last.status);
      return t === "info" ? "deploy" : t === "warn" ? "neutral" : t;
    })
    .sort((a, b) => TONE_RANK[a] - TONE_RANK[b]);
  const wCount = (st: Status) => workflowTones.filter((t) => t === st).length;
  const failingWorkflows = workflows
    .map((wf) => ({ wf, last: lastRunOf(wf) }))
    .filter((x) => x.last && taskTone(x.last.status) === "error")
    .map((x) => ({ wf: x.wf, lastAt: x.last!.createdAt }))
    .sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt));
  const recent = runs.filter((r) => Date.parse(r.createdAt) >= now - DAY_MS);
  const runsCapped = runs.length > 0 && recent.length === runs.length && runs.length >= 50;
  const rCount = (st: Status) => recent.filter((r) => taskTone(r.status) === st).length;
  const allCount = (st: Status) => runs.filter((r) => taskTone(r.status) === st).length;
  const hourBars = Array.from({ length: 24 }, (_, i) => {
    const start = now - (24 - i) * HOUR_MS;
    const inHour = recent.filter((r) => {
      const ts = Date.parse(r.createdAt);
      return ts >= start && ts < start + HOUR_MS;
    });
    const n = (st: Status) => inHour.filter((r) => taskTone(r.status) === st).length;
    return {
      label: i === 0 ? "24h ago" : i === 23 ? "now" : "",
      parts: [
        { status: "error" as Status, value: n("error") },
        { status: "warn" as Status, value: n("warn") },
        { status: "deploy" as Status, value: n("deploy") + n("info") },
        { status: "ok" as Status, value: n("ok") },
      ],
    };
  });
  const latestRun = runs[0];
  const lastFailed = runs.find((r) => taskTone(r.status) === "error");
  const finished = [...runs].reverse().filter((r) => r.durationMs != null && r.status !== "running" && r.status !== "queued");
  const durations = finished.map((r) => r.durationMs as number);
  const slowestRun = finished.reduce<(typeof runs)[number] | null>(
    (b, r) => (!b || (r.durationMs ?? 0) > (b.durationMs ?? 0) ? r : b),
    null,
  );
  const slaBreached = recent.filter((r) => r.slaBreached).length;

  return (
    <div className="@container flex h-full flex-1 flex-col space-y-4 overflow-y-auto p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Workflows</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Task graphs on a schedule, a webhook or an alert. Alert rules live under Monitoring.
          </p>
        </div>
        <Button className="cta" size="sm" onClick={() => router.push("/workflows/new")}>
          <Plus className="size-3.5" />
          Create Workflow
        </Button>
      </div>

      {/* Real numbers — these were hardcoded before W0. */}
      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-4">
        <StatCard
          icon={<Workflow />}
          title="Active workflows"
          subtitle="running on their triggers"
          value={m?.activeWorkflows ?? "—"}
          context={m ? `of ${m.workflows} total` : undefined}
          badge={
            !m || m.workflows === 0
              ? null
              : failingWorkflows.length > 0
                ? { status: "error", label: `${failingWorkflows.length} last run failed` }
                : m.activeWorkflows === m.workflows
                  ? { status: "ok", label: "all active" }
                  : { status: "neutral", label: `${m.workflows - m.activeWorkflows} paused` }
          }
          detail={
            failingWorkflows[0] ? (
              <StatDetail label="Failing" aside={relativeTime(failingWorkflows[0].lastAt)}>
                {failingWorkflows[0].wf.name}
              </StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={workflowTones} />}
          footer={
            workflows.length ? (
              <Legend
                keepZero
                items={[
                  { status: "ok", label: "last run passed", value: wCount("ok") },
                  { status: "error", label: "last run failed", value: wCount("error") },
                  { status: "deploy", label: "running", value: wCount("deploy") },
                  { status: "neutral", label: "paused or idle", value: wCount("neutral") },
                ]}
              />
            ) : (
              <span>No workflows yet</span>
            )
          }
          onClick={() => setTab("workflows")}
        />

        <StatCard
          icon={<History />}
          title="Runs"
          subtitle="last 24 hours"
          value={m?.runs24h ?? "—"}
          context={m ? `${m.runningCount} in flight` : undefined}
          badge={m && m.runningCount > 0 ? { status: "deploy", label: `${m.runningCount} running` } : null}
          detail={
            latestRun ? (
              <StatDetail label="Latest" aside={relativeTime(latestRun.createdAt)}>
                {latestRun.workflowName ?? latestRun.workflowId}
                <span className="text-muted-foreground"> · {statusWord(latestRun.status)}</span>
              </StatDetail>
            ) : undefined
          }
          chart={<DayBars days={hourBars} />}
          footer={
            <>
              <Legend
                keepZero
                items={[
                  { status: "ok", label: "succeeded", value: rCount("ok") },
                  { status: "error", label: "failed", value: rCount("error") },
                  { status: "deploy", label: "in flight", value: rCount("deploy") + rCount("info") },
                  { status: "warn", label: "canceled", value: rCount("warn") },
                ]}
              />
              {runsCapped && <span className="ml-auto">newest {recent.length} runs</span>}
            </>
          }
          onClick={() => setTab("runs")}
        />

        <StatCard
          icon={<CircleCheck />}
          title="Success rate"
          subtitle="last 24 hours"
          value={m ? `${successRate}%` : "—"}
          context={m ? `${m.errorCount} failed` : undefined}
          badge={m && m.runs24h > 0 ? (m.successRate < 0.9 ? { status: "warn", label: "below 90%" } : { status: "ok", label: "healthy" }) : null}
          detail={
            lastFailed ? (
              <StatDetail label="Last failure" aside={relativeTime(lastFailed.createdAt)}>
                {lastFailed.workflowName ?? lastFailed.workflowId}
              </StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={[...runs].reverse().map((r) => taskTone(r.status))} />}
          footer={
            runs.length ? (
              <>
                <Legend
                  keepZero
                  items={[
                    { status: "error", label: "failed", value: allCount("error") },
                    { status: "ok", label: "succeeded", value: allCount("ok") },
                    { status: "warn", label: "canceled", value: allCount("warn") },
                  ]}
                />
                <span className="ml-auto">last {runs.length} runs</span>
              </>
            ) : (
              <span>No runs yet</span>
            )
          }
        />

        <StatCard
          icon={<Timer />}
          title="Avg duration"
          subtitle="per run, last 24h"
          value={formatDuration(m?.avgDurationMs)}
          context={slaBreached > 0 ? undefined : m ? "per run" : undefined}
          badge={slaBreached > 0 ? { status: "warn", label: `${slaBreached} over SLA` } : null}
          detail={
            slowestRun ? (
              <StatDetail label="Slowest" aside={formatDuration(slowestRun.durationMs)}>
                {slowestRun.workflowName ?? slowestRun.workflowId}
              </StatDetail>
            ) : undefined
          }
          chart={<TrendLine values={durations} />}
          footer={
            durations.length ? (
              <span className="tabular-nums">across the last {durations.length} finished runs</span>
            ) : (
              <span>No finished runs yet</span>
            )
          }
        />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v ?? "workflows")} className="min-h-0 flex-1">
        <TabsList>
          <TabsTrigger value="workflows">
            Workflows
          </TabsTrigger>
          <TabsTrigger value="runs">
            Runs
          </TabsTrigger>
          {/* W4 — pools throttle across workflows, so they live beside them, not inside one */}
          <TabsTrigger value="pools">
            Pools
          </TabsTrigger>
        </TabsList>

        <TabsContent value="workflows" className="mt-3">
          <Frame
            crumbs={[ws, "automation", "Workflows"]}
            description="Every workflow, what starts it and how its last run went."
            right={q.data ? <Meta parts={[`${workflows.length} workflow${workflows.length === 1 ? "" : "s"}`]} /> : undefined}
          >
            <QueryState
              isLoading={q.isLoading}
              isError={q.isError}
              error={q.error}
              isEmpty={workflows.length === 0}
              emptyIcon={Workflow}
              emptyTitle="No workflows yet"
              emptyText="Create your first workflow to automate tasks and alerts."
              onRetry={() => q.refetch()}
            >
              <ul className="-mx-1">
                {workflows.map((workflow) => (
                  <li
                    key={workflow.id}
                    className="rounded-md border-b border-border px-2 py-3 transition-colors duration-200 last:border-b-0 hover:bg-elev-3/50"
                  >
                    <div className="flex flex-col gap-3 md:flex-row md:items-center">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <StatusPill
                          status={statusTone(workflow.status)}
                          className="mt-0.5 w-[74px] shrink-0 justify-center"
                        >
                          {workflow.status}
                        </StatusPill>
                        <div className="min-w-0 flex-1">
                          <p className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-[13px] font-medium text-foreground">{workflow.name}</span>
                            {workflow.tasks && workflow.tasks.length > 0 && (
                              <Pill className="shrink-0 py-0 text-[11px] leading-5 tabular-nums">
                                DAG · {workflow.tasks.length} tasks
                              </Pill>
                            )}
                          </p>
                          {workflow.description && (
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">{workflow.description}</p>
                          )}
                          {/* trigger → source → action, in the meta voice */}
                          <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px] text-fg-subtle">
                            <span className="text-fg-subtle">Trigger</span>
                            <span className="truncate text-muted-foreground">{triggerLabel(workflow.trigger)}</span>
                            <span className="text-fg-subtle/60">→</span>
                            <span className="text-fg-subtle">Source</span>
                            <span className="truncate text-muted-foreground">{sourceLabel(workflow.source)}</span>
                            <span className="text-fg-subtle/60">→</span>
                            <span className="text-fg-subtle">Action</span>
                            <span className="truncate text-muted-foreground">{actionLabel(workflow)}</span>
                          </p>
                          <Meta
                            className="mt-0.5 block truncate"
                            parts={[
                              `Updated: ${new Date(workflow.updatedAt).toLocaleString()}`,
                              `Trigger: ${workflow.trigger.type}`,
                            ]}
                          />
                        </div>
                      </div>

                      <div className="flex min-w-0 shrink-0 items-center gap-2 overflow-x-auto pl-[86px] md:pl-0">
                        <span className="hidden text-[11px] text-fg-subtle lg:inline">Last runs</span>
                        <RunStrip
                          runs={strips.data?.items?.[workflow.id] ?? []}
                          onOpen={(runId) => router.push(`/workflows/runs/${runId}`)}
                        />
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1 pl-[86px] md:pl-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={setEnabledM.isPending}
                          onClick={() => handleToggle(workflow)}
                        >
                          {workflow.status === "active" ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                          {workflow.status === "active" ? "Pause" : "Resume"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={runM.isPending}
                          onClick={() => openRunDialog(workflow)}
                        >
                          <Play className="size-3.5" />
                          Run
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => router.push(`/workflows/${workflow.id}/edit`)}
                        >
                          <Settings2 className="size-3.5" />
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${workflow.name}`}
                          className="text-fg-subtle hover:text-error"
                          disabled={deleteM.isPending}
                          onClick={() => handleDelete(workflow)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </QueryState>
          </Frame>
        </TabsContent>

        <TabsContent value="runs" className="mt-3">
          <Frame
            crumbs={[ws, "automation", "Runs"]}
            description="Recent runs across every workflow, newest first."
            right={runsQ.data ? <Meta parts={[`${runs.length} most recent`]} /> : undefined}
          >
            <QueryState
              isLoading={runsQ.isLoading}
              isError={runsQ.isError}
              error={runsQ.error}
              isEmpty={runs.length === 0}
              emptyIcon={History}
              emptyTitle="No runs yet"
              emptyText="Runs appear here as soon as a workflow fires — manually, on schedule, or from a webhook."
              onRetry={() => runsQ.refetch()}
            >
              <ul className="-mx-1">
                {runs.map((run) => (
                  <li key={run.id} className="border-b border-border last:border-b-0">
                    <button
                      type="button"
                      onClick={() => router.push(`/workflows/runs/${run.id}`)}
                      className="flex h-[52px] w-full items-center gap-3 rounded-md px-2 text-left text-[13px] transition-colors duration-200 hover:bg-elev-3"
                    >
                      <StatusPill status={taskTone(run.status)} className="w-[74px] shrink-0 justify-center">
                        {statusWord(run.status)}
                      </StatusPill>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs text-foreground">{run.workflowName ?? run.workflowId}</p>
                        <Meta
                          className="block truncate"
                          parts={[run.trigger, run.startedAt ? new Date(run.startedAt).toLocaleString() : "—"]}
                        />
                      </div>
                      {run.error && (
                        <span className="hidden max-w-xs truncate text-[11px] text-error md:inline">{run.error}</span>
                      )}
                      <span className="w-16 shrink-0 text-right text-xs tabular-nums text-foreground">
                        {formatDuration(run.durationMs)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </QueryState>
          </Frame>
        </TabsContent>
        <TabsContent value="pools" className="mt-3">
          <PoolsPanel />
        </TabsContent>
      </Tabs>

      <Dialog open={!!runWorkflow} onOpenChange={(open) => !open && setRunWorkflow(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Run workflow</DialogTitle>
            <DialogDescription>
              These values are sent as <span className="font-mono text-xs">ctx.input</span> for this run.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="rounded-md border border-border bg-elev-2 px-3 py-2">
              <p className="truncate text-[13px] font-medium text-foreground">{runWorkflow?.name}</p>
              <p className="mt-0.5 text-[11px] text-fg-subtle">
                Reference each one as <span className="font-mono">{"{{ctx.input.<name>}}"}</span>.
              </p>
            </div>

            {runInputs.map((row, index) => (
              <div key={index} className="grid items-end gap-2 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto]">
                <div className="space-y-1.5">
                  <Label htmlFor={`workflow-run-input-key-${index}`}>Input name {index + 1}</Label>
                  <Input
                    id={`workflow-run-input-key-${index}`}
                    value={row.key}
                    placeholder={`input${index + 1}`}
                    onChange={(e) => updateRunInput(index, { key: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`workflow-run-input-value-${index}`}>Value {index + 1}</Label>
                  <Input
                    id={`workflow-run-input-value-${index}`}
                    value={row.value}
                    placeholder="Value for this run"
                    onChange={(e) => updateRunInput(index, { value: e.target.value })}
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove input ${index + 1}`}
                  onClick={() => setRunInputs((rows) => rows.filter((_, i) => i !== index))}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}

            <Button
              variant="outline"
              size="sm"
              onClick={() => setRunInputs((rows) => [...rows, { key: `input${rows.length + 1}`, value: "" }])}
            >
              <Plus className="size-3.5" />
              Add input
            </Button>
          </div>

          <DialogFooter>
            <Button variant="outline" disabled={runM.isPending} onClick={() => setRunWorkflow(null)}>
              Cancel
            </Button>
            <Button variant="outline" disabled={runM.isPending} onClick={() => handleRun(true)}>
              Dry run
            </Button>
            <Button className="cta" disabled={runM.isPending} onClick={() => handleRun(false)}>
              <Play className="size-3.5" />
              Run workflow
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
