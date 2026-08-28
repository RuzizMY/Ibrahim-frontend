"use client";

// PLAN_6 A2/A6 — the deployment history for one application (§13, §22).
//
// Two halves: the live timeline of recent attempts, and the version list every
// rollback is chosen from. Rollback calls the SHIPPED `POST /deployments/:id/
// rollback`, which creates a new deployment redeploying the previous version —
// there is no second rollback path.

import { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft, HelpCircle, Loader2, Rocket, Undo2 } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { DeployTimeline, PhaseBadge, isInFlight } from "@/components/apps/DeployTimeline";
import { AppTabs } from "@/components/apps/AppTabs";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import { FailureCard } from "@/components/apps/FailureCard";
import {
  useAppFailures,
  useAppTimeline,
  useAppTimelineStream,
  useApplication,
  useApplicationDeployments,
  useDeployApplication,
} from "@/hooks/api/useApplications";
import { useRollbackDeployment } from "@/hooks/api/useDeployments";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import type { AppEventPhase } from "@/lib/api/endpoints/applications";
import type { DeploymentStatus } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const STATUS_TONE: Record<DeploymentStatus, string> = {
  healthy: "border-emerald-500 text-emerald-500",
  in_progress: "border-amber-500 text-amber-500",
  pending: "border-amber-500 text-amber-500",
  unhealthy: "border-destructive text-destructive",
  failed: "border-destructive text-destructive",
  rolled_back: "border-muted-foreground text-muted-foreground",
};

export default function ApplicationDeploymentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [pendingRollback, setPendingRollback] = useState<Deployment | null>(null);

  const appQuery = useApplication(id);
  const timelineQuery = useAppTimeline(id, { limit: 300 });
  const deploymentsQuery = useApplicationDeployments(id, 50);
  const deployM = useDeployApplication();
  const rollbackM = useRollbackDeployment();
  const failuresQuery = useAppFailures(id, 50);
  useAppTimelineStream(id);

  const app = appQuery.data;
  const timeline = timelineQuery.data;
  const deployments = deploymentsQuery.data?.items ?? [];
  const phase = timeline?.phase ?? "pending";
  const current = deployments.find((d) => d.id === app?.currentDeploymentId) ?? deployments[0];

  // A3 §14 — one classified explanation per failed attempt, so a version row can
  // say WHY it failed instead of only that it did
  const failures = failuresQuery.data?.items ?? [];
  const failureByDeployment = new Map(
    failures.filter((f) => f.deploymentId).map((f) => [f.deploymentId as string, f]),
  );
  const latestFailure = app?.status === "failed" || phase === "failed" ? (failures[0] ?? null) : null;

  return (
    <div className="p-6 space-y-6">
      <Link
        href={`/apps/${id}`}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {app?.name ?? "Application"}
      </Link>

      <AppTabs appId={id} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Deployments</h1>
          <p className="text-sm text-muted-foreground">Every attempt, and what to roll back to.</p>
        </div>
        <div className="flex items-center gap-2">
          <PhaseBadge phase={phase} />
          <Button
            size="sm"
            disabled={deployM.isPending || isInFlight(phase)}
            onClick={() =>
              deployM.mutate(
                { id },
                {
                  onSuccess: () => toast.success("Deploy started"),
                  onError: (err) => toast.error(err instanceof Error ? err.message : "Deploy failed to start"),
                },
              )
            }
          >
            {deployM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
            Deploy
          </Button>
        </div>
      </div>

      {latestFailure && (
        <FailureCard appId={id} failure={latestFailure} environments={app?.environments} />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Timeline</CardTitle>
          <CardDescription>Recent attempts, newest first</CardDescription>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={timelineQuery.isLoading}
            isError={timelineQuery.isError}
            error={timelineQuery.error}
            className="py-8"
          >
            <DeployTimeline attempts={timeline?.attempts ?? []} max={5} />
          </QueryState>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Versions</CardTitle>
          <CardDescription>Deployment records are immutable — rollback redeploys one of them</CardDescription>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={deploymentsQuery.isLoading}
            isError={deploymentsQuery.isError}
            error={deploymentsQuery.error}
            isEmpty={deployments.length === 0}
            emptyIcon={Rocket}
            emptyTitle="No deployments yet"
            className="py-8"
          >
            <div className="space-y-2">
              {deployments.map((d) => (
                <div
                  key={d.id}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-xs",
                    d.id === current?.id ? "border-primary/40 bg-primary/5" : "border-border/60"
                  )}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <Badge variant="outline" className={STATUS_TONE[d.status]}>
                      {d.status}
                    </Badge>
                    <span className="font-mono">{d.version}</span>
                    <span className="text-muted-foreground">{d.environment}</span>
                    {d.id === current?.id && (
                      <Badge variant="outline" className="border-primary/50 text-primary">
                        Current
                      </Badge>
                    )}
                    <PhaseBadge phase={(d as Deployment & { phase: AppEventPhase }).phase} />
                  </div>
                  <div className="flex items-center gap-3">
                    {failureByDeployment.has(d.id) && (
                      <Link
                        href={`/apps/${id}/logs?deploymentId=${d.id}`}
                        className="inline-flex items-center gap-1 text-destructive hover:underline"
                      >
                        <HelpCircle className="h-3 w-3" />
                        {failureByDeployment.get(d.id)!.what}
                      </Link>
                    )}
                    <span className="text-muted-foreground">{new Date(d.createdAt).toLocaleString()}</span>
                    {d.id !== current?.id && d.status !== "pending" && d.status !== "in_progress" && (
                      <Button variant="outline" size="xs" onClick={() => setPendingRollback(d)}>
                        <Undo2 className="h-3 w-3" />
                        Roll back
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </QueryState>
        </CardContent>
      </Card>

      {/* §2.7 — the same disclosure pattern as Scaling: the simple list above,
          and the rows it is a rendering OF underneath. Nothing new is fetched. */}
      {current && (
        <AdvancedSection description="What the current deployment actually points at">
          <dl className="grid gap-3 text-xs sm:grid-cols-2">
            <Detail label="Deployment id" value={current.id} mono />
            <Detail label="Deploy service id" value={current.serviceId} mono />
            <Detail
              label="Release"
              value={current.releaseId ?? "none — this version was deployed without a release record"}
              mono={!!current.releaseId}
            />
            <Detail label="Version / image tag" value={current.version} mono />
            <Detail label="Commit" value={current.commitSha ? current.commitSha.slice(0, 12) : "—"} mono />
            <Detail label="Strategy" value={current.strategy} />
          </dl>
          {app?.projectId && (
            <Link href={`/apps/${id}/releases`} className="text-xs text-primary hover:underline">
              Releases for this application →
            </Link>
          )}
        </AdvancedSection>
      )}

      {pendingRollback && (
        <Dialog open onOpenChange={(open) => !open && setPendingRollback(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Roll back {pendingRollback.environment}?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              This starts a new deployment of the last version that was healthy before{" "}
              <span className="font-mono">{pendingRollback.version}</span>. Nothing is deleted — the current
              version stays in the history.
            </p>
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setPendingRollback(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={rollbackM.isPending}
                onClick={() =>
                  rollbackM.mutate(pendingRollback.id, {
                    onSuccess: () => {
                      setPendingRollback(null);
                      toast.success("Rollback started");
                    },
                    onError: (err) => toast.error(err instanceof Error ? err.message : "Rollback failed"),
                  })
                }
              >
                {rollbackM.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Roll back
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** One label/value pair in an Advanced disclosure. */
function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={mono ? "truncate font-mono" : "truncate"}>{value}</dd>
    </div>
  );
}
