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
} from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { ExecutionDetail } from "@/components/remediation/ExecutionDetail";
import {
  KillSwitchPanel,
  StatusBadge,
} from "@/components/remediation/KillSwitch";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  RemediationPolicy,
  RemediationTarget,
  RemediationTrigger,
} from "@/lib/api/endpoints/remediation";
import { useAuthStore } from "@/lib/auth-store";
import { useLayoutStore } from "@/lib/store";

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

  const policies = useRemediationPolicies();
  const executions = useRemediationExecutions({ limit: 50 });
  const windows = useMaintenanceWindows();
  const nodes = useInfraNodes();
  const runPolicy = useRunPolicy();
  const deletePolicy = useDeletePolicy();

  useRemediationStream(workspaceId);

  const nodeName = (id: string) =>
    nodes.data?.items.find((n) => n.id === id)?.name ?? `${id.slice(0, 8)}…`;
  const policyName = (id: string) =>
    policies.data?.items.find((p) => p.id === id)?.name ?? `${id.slice(0, 8)}…`;

  async function run(policy: RemediationPolicy) {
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
      !confirm(`Delete policy "${policy.name}"? Its execution history is kept.`)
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

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Auto-Fix</h1>
          <p className="text-sm text-muted-foreground">
            Rules that fix a problem on your Fleet Agents nodes without waiting
            for a human.
          </p>
        </div>
        <Button render={<Link href="/remediation/policies/new" />}>
          <Plus className="mr-2 h-4 w-4" />
          New policy
        </Button>
      </div>

      <KillSwitchPanel />

      <Tabs defaultValue="policies">
        <TabsList>
          <TabsTrigger value="policies">Policies</TabsTrigger>
          <TabsTrigger value="executions">Executions</TabsTrigger>
          <TabsTrigger value="windows">Maintenance</TabsTrigger>
        </TabsList>

        {/* ---- policies ---- */}
        <TabsContent value="policies">
          <Card>
            <CardHeader>
              <CardTitle>Policies</CardTitle>
              <CardDescription>
                A policy in shadow mode logs everything it would have done and
                issues nothing.
              </CardDescription>
            </CardHeader>
            <CardContent>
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
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Trigger</TableHead>
                      <TableHead>Target</TableHead>
                      <TableHead>Steps</TableHead>
                      <TableHead>Mode</TableHead>
                      <TableHead>Last run</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {policies.data?.items.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>
                          <Link
                            href={`/remediation/policies/${p.id}`}
                            className="font-medium hover:underline"
                          >
                            {p.name}
                          </Link>
                          {p.description && (
                            <p className="text-xs text-muted-foreground">
                              {p.description}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {triggerLabel(p.trigger)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {targetLabel(p.target)}
                          <span className="text-muted-foreground">
                            {" "}
                            · max {p.maxNodes}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs">
                          {p.steps.length}
                          {p.escalation?.length
                            ? ` + ${p.escalation.length} esc`
                            : ""}
                        </TableCell>
                        <TableCell>
                          {!p.enabled ? (
                            <Badge variant="outline">disabled</Badge>
                          ) : p.dryRun ? (
                            <Badge
                              variant="outline"
                              className="border-primary text-primary"
                            >
                              shadow
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="border-amber-500 text-amber-500"
                            >
                              live
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {relTime(p.lastTriggeredAt)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Run now"
                            onClick={() => run(p)}
                            disabled={runPolicy.isPending}
                          >
                            <Play className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Delete"
                            onClick={() => remove(p)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </QueryState>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---- executions ---- */}
        <TabsContent value="executions">
          <Card>
            <CardHeader>
              <CardTitle>Executions</CardTitle>
              <CardDescription>
                Every run, including the ones a guard refused — a skipped row
                names the guard.
              </CardDescription>
            </CardHeader>
            <CardContent>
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
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Started</TableHead>
                      <TableHead>Policy</TableHead>
                      <TableHead>Node</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Detail</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {executions.data?.items.map((e) => (
                      <TableRow
                        key={e.id}
                        className="cursor-pointer"
                        onClick={() =>
                          setRightPanel(
                            "Execution",
                            <ExecutionDetail executionId={e.id} />,
                          )
                        }
                      >
                        <TableCell className="text-xs text-muted-foreground">
                          {relTime(e.startedAt)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {policyName(e.policyId)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {nodeName(e.nodeId)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <StatusBadge status={e.status} />
                            {e.dryRun && (
                              <Badge
                                variant="outline"
                                className="border-primary text-primary"
                              >
                                shadow
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-sm truncate text-xs text-muted-foreground">
                          {e.skipReason ??
                            e.error ??
                            `${e.commandIds.length} command(s)`}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </QueryState>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---- maintenance windows ---- */}
        <TabsContent value="windows">
          <MaintenanceWindows />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function MaintenanceWindows() {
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
    <Card>
      <CardHeader>
        <CardTitle>Maintenance windows</CardTitle>
        <CardDescription>
          While a window is open, automated runs against hosts in its scope are
          skipped and logged. Commands you issue by hand are unaffected.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-5">
          <div className="space-y-1 md:col-span-2">
            <Label>Name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nightly patching"
            />
          </div>
          <div className="space-y-1">
            <Label>Cron</Label>
            <Input
              value={cron}
              onChange={(e) => setCron(e.target.value)}
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label>Timezone</Label>
            <Input
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label>Hours</Label>
            <div className="flex gap-2">
              <Input
                type="number"
                min={0.5}
                step={0.5}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value) || 1)}
              />
              <Button onClick={add} disabled={create.isPending}>
                {create.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>
        </div>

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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Schedule</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Scope</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {windows.data?.items.map((w) => (
                <TableRow key={w.id}>
                  <TableCell className="font-medium">{w.name}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {w.cron}{" "}
                    <span className="text-muted-foreground">{w.timezone}</span>
                  </TableCell>
                  <TableCell className="text-xs">
                    {(w.durationSeconds / 3600).toFixed(1)}h
                  </TableCell>
                  <TableCell className="text-xs">
                    {targetLabel(w.scope)}
                  </TableCell>
                  <TableCell>
                    {w.open ? (
                      <Badge
                        variant="outline"
                        className="border-amber-500 text-amber-500"
                      >
                        open now
                      </Badge>
                    ) : (
                      <Badge variant="outline">closed</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => remove.mutate(w.id)}
                      aria-label="Delete window"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </QueryState>
      </CardContent>
    </Card>
  );
}
