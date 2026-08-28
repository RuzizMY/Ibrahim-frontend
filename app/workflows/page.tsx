"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Workflow,
  Plus,
  Play,
  Pause,
  Settings2,
  ArrowRight,
  Activity,
  Calendar,
  Trash2,
  ListChecks,
  History,
  Gauge,
} from "lucide-react";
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
import { RUN_STATUS_STYLE, RUN_STRIP_FILL, formatDuration } from "@/components/workflow/run-format";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  Workflow as WorkflowType,
  WorkflowTrigger,
  WorkflowSource,
  WorkflowAction,
  RunStatus,
  RunStripEntry,
} from "@/lib/api/endpoints/workflows";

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
    return <span className="text-xs text-muted-foreground">No runs yet</span>;
  }
  return (
    <div className="flex items-center gap-0.5">
      {[...runs].reverse().map((r) => (
        <button
          key={r.id}
          title={`${r.status} · ${new Date(r.createdAt).toLocaleString()} · ${formatDuration(r.durationMs)}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpen(r.id);
          }}
          className={cn(
            "h-4 w-1.5 rounded-[1px] transition-transform hover:scale-y-125",
            RUN_STRIP_FILL[r.status] ?? "bg-muted-foreground/40",
          )}
        />
      ))}
    </div>
  );
}

export default function WorkflowsPage() {
  const router = useRouter();
  const [tab, setTab] = useState("workflows");

  const q = useWorkflows();
  const workflows = q.data?.items ?? [];

  const metrics = useWorkflowsMetrics();
  const strips = useWorkflowRunStrips(30);
  const runsQ = useAllWorkflowRuns({ limit: 50 });
  const runs = runsQ.data?.items ?? [];

  const deleteM = useDeleteWorkflow();
  const setEnabledM = useSetWorkflowEnabled();
  const runM = useRunWorkflow();

  async function handleToggle(wf: WorkflowType) {
    try {
      await setEnabledM.mutateAsync({ id: wf.id, enabled: wf.status !== "active" });
      toast.success(wf.status === "active" ? "Workflow paused" : "Workflow resumed");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to update workflow");
    }
  }

  async function handleRun(wf: WorkflowType) {
    try {
      const res = await runM.mutateAsync({ id: wf.id, dryRun: true });
      toast.success(`Run ${res.status}`);
      router.push(`/workflows/runs/${res.runId}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to run workflow");
    }
  }

  async function handleDelete(wf: WorkflowType) {
    if (!window.confirm(`Delete workflow "${wf.name}"?`)) return;
    try {
      await deleteM.mutateAsync(wf.id);
      toast.success("Workflow deleted");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete workflow");
    }
  }

  const m = metrics.data;
  const successRate = m ? `${(m.successRate * 100).toFixed(1)}%` : "—";

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-background p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Workflows</h1>
          <p className="text-muted-foreground mt-1">
            Task graphs on a schedule, a webhook or an alert. Alert rules live under Monitoring.
          </p>
        </div>
        <Button onClick={() => router.push("/workflows/new")}>
          <Plus className="mr-2 h-4 w-4" />
          Create Workflow
        </Button>
      </div>

      {/* Real numbers — these were hardcoded before W0. */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Active Workflows</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{m?.activeWorkflows ?? "—"}</div>
            <p className="text-xs text-muted-foreground mt-1">of {m?.workflows ?? 0} total</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Runs (24h)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{m?.runs24h ?? "—"}</div>
            <p className="text-xs text-muted-foreground mt-1">{m?.runningCount ?? 0} in flight</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Success Rate (24h)</CardTitle>
          </CardHeader>
          <CardContent>
            <div
              className={cn(
                "text-3xl font-bold",
                m && m.successRate < 0.9 ? "text-amber-500" : "text-emerald-500",
              )}
            >
              {successRate}
            </div>
            <p className="text-xs text-muted-foreground mt-1">{m?.errorCount ?? 0} failed</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Avg Duration</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{formatDuration(m?.avgDurationMs)}</div>
            <p className="text-xs text-muted-foreground mt-1">per run, last 24h</p>
          </CardContent>
        </Card>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v ?? "workflows")} className="flex-1 min-h-0">
        <TabsList>
          <TabsTrigger value="workflows">
            <ListChecks className="mr-2 h-4 w-4" />
            Workflows
          </TabsTrigger>
          <TabsTrigger value="runs">
            <History className="mr-2 h-4 w-4" />
            Runs
          </TabsTrigger>
          {/* W4 — pools throttle across workflows, so they live beside them, not inside one */}
          <TabsTrigger value="pools">
            <Gauge className="mr-2 h-4 w-4" />
            Pools
          </TabsTrigger>
        </TabsList>

        <TabsContent value="workflows" className="space-y-4 mt-4">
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
            {workflows.map((workflow) => (
              <Card key={workflow.id} className="hover:border-primary/50 transition-colors">
                <CardContent className="p-6">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-lg">{workflow.name}</h3>
                        <Badge
                          variant={workflow.status === "active" ? "default" : "secondary"}
                          className={
                            workflow.status === "active"
                              ? "bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 shadow-none"
                              : ""
                          }
                        >
                          {workflow.status}
                        </Badge>
                        {workflow.tasks && workflow.tasks.length > 0 && (
                          <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
                            DAG · {workflow.tasks.length} tasks
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground">{workflow.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={setEnabledM.isPending}
                        onClick={() => handleToggle(workflow)}
                      >
                        {workflow.status === "active" ? (
                          <Pause className="mr-2 h-4 w-4" />
                        ) : (
                          <Play className="mr-2 h-4 w-4" />
                        )}
                        {workflow.status === "active" ? "Pause" : "Resume"}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={runM.isPending}
                        onClick={() => handleRun(workflow)}
                      >
                        <Play className="mr-2 h-4 w-4" />
                        Test Run
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => router.push(`/workflows/${workflow.id}/edit`)}
                      >
                        <Settings2 className="mr-2 h-4 w-4" />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={deleteM.isPending}
                        onClick={() => handleDelete(workflow)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>

                  <div className="mt-6 flex items-center gap-4 text-sm bg-muted/50 p-3 rounded-md border border-border">
                    <div className="flex-1 min-w-0">
                      <span className="text-muted-foreground text-xs uppercase font-semibold tracking-wider block mb-1">
                        Trigger
                      </span>
                      <span className="font-medium truncate block">{triggerLabel(workflow.trigger)}</span>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <span className="text-muted-foreground text-xs uppercase font-semibold tracking-wider block mb-1">
                        Source
                      </span>
                      <span className="font-medium truncate block">{sourceLabel(workflow.source)}</span>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <span className="text-muted-foreground text-xs uppercase font-semibold tracking-wider block mb-1">
                        Action
                      </span>
                      <span className="font-medium truncate block">{actionLabel(workflow)}</span>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center gap-6 text-xs text-muted-foreground">
                    <div className="flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      Updated: {new Date(workflow.updatedAt).toLocaleString()}
                    </div>
                    <div className="flex items-center gap-1">
                      <Activity className="h-3.5 w-3.5" />
                      Trigger:
                      <span className="ml-1">{workflow.trigger.type}</span>
                    </div>
                    <div className="ml-auto flex items-center gap-2">
                      <span className="uppercase tracking-wider">Last runs</span>
                      <RunStrip
                        runs={strips.data?.items?.[workflow.id] ?? []}
                        onOpen={(runId) => router.push(`/workflows/runs/${runId}`)}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </QueryState>
        </TabsContent>

        <TabsContent value="runs" className="mt-4">
          <Card>
            <CardContent className="p-0">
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
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Workflow</TableHead>
                      <TableHead>Trigger</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Duration</TableHead>
                      <TableHead>Started</TableHead>
                      <TableHead>Error</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {runs.map((run) => (
                      <TableRow
                        key={run.id}
                        className="cursor-pointer"
                        onClick={() => router.push(`/workflows/runs/${run.id}`)}
                      >
                        <TableCell className="font-medium">{run.workflowName ?? run.workflowId}</TableCell>
                        <TableCell className="text-muted-foreground font-mono text-xs">{run.trigger}</TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={RUN_STATUS_STYLE[run.status as RunStatus] ?? "border-border"}
                          >
                            {run.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{formatDuration(run.durationMs)}</TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {run.startedAt ? new Date(run.startedAt).toLocaleString() : "—"}
                        </TableCell>
                        <TableCell className="max-w-xs truncate text-xs text-destructive">
                          {run.error ?? ""}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </QueryState>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="pools" className="mt-4">
          <PoolsPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
