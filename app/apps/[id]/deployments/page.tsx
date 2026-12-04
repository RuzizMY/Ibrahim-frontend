"use client";

// PLAN_6 A2/A6 — the deployment history for one application (§13, §22).
//
// Two halves: the live timeline of recent attempts, and the version list every
// rollback is chosen from. Rollback calls the SHIPPED `POST /deployments/:id/
// rollback`, which creates a new deployment redeploying the previous version —
// there is no second rollback path.

import { use, useState } from "react";
import Link from "next/link";
import { CircleStop, HelpCircle, Loader2, Rocket, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow, Frame, Meta, StatusPill, statusTone } from "@/components/ops";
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
import { useCancelDeployment, useRollbackDeployment } from "@/hooks/api/useDeployments";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import type { AppEventPhase } from "@/lib/api/endpoints/applications";
import { useAuthStore } from "@/lib/auth-store";
import { liveByEnvironment } from "@/lib/app-live";
import { cn } from "@/lib/utils";
import { CommitLine } from "@/components/apps/CommitLine";

export default function ApplicationDeploymentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const [pendingRollback, setPendingRollback] = useState<Deployment | null>(null);

  const appQuery = useApplication(id);
  const timelineQuery = useAppTimeline(id, { limit: 300 });
  const deploymentsQuery = useApplicationDeployments(id, 50);
  const deployM = useDeployApplication();
  const rollbackM = useRollbackDeployment();
  const cancelM = useCancelDeployment();
  const failuresQuery = useAppFailures(id, 50);
  useAppTimelineStream(id);

  const app = appQuery.data;
  const timeline = timelineQuery.data;
  const deployments = deploymentsQuery.data?.items ?? [];
  const phase = timeline?.phase ?? "pending";
  // what each environment is serving — the newest HEALTHY deployment, not the
  // newest attempt, which may have failed and left the previous version running
  const live = liveByEnvironment(deployments);
  const current = live.get("production") ?? [...live.values()][0] ?? deployments[0];

  // A3 §14 — one classified explanation per failed attempt, so a version row can
  // say WHY it failed instead of only that it did
  const failures = failuresQuery.data?.items ?? [];
  const failureByDeployment = new Map(
    failures.filter((f) => f.deploymentId).map((f) => [f.deploymentId as string, f]),
  );
  const latestFailure = app?.status === "failed" || phase === "failed" ? (failures[0] ?? null) : null;

  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={id} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>{app?.name ?? "application"} · deployments</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Deployments</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">Every attempt, and what to roll back to.</p>
        </div>
        <div className="flex items-center gap-2">
          <PhaseBadge phase={phase} />
          <Button
            size="sm"
            className="cta"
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
            {deployM.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
            Deploy
          </Button>
        </div>
      </div>

      {latestFailure && (
        <FailureCard appId={id} failure={latestFailure} environments={app?.environments} />
      )}

      <Frame
        crumbs={[workspace?.slug ?? "workspace", "apps", app?.name ?? "application", "timeline"]}
        right={<Meta parts={["recent attempts", "newest first"]} />}
      >
        <QueryState
          isLoading={timelineQuery.isLoading}
          isError={timelineQuery.isError}
          error={timelineQuery.error}
          className="py-8"
        >
          <DeployTimeline attempts={timeline?.attempts ?? []} max={5} />
        </QueryState>
      </Frame>

      <Frame
        crumbs={[workspace?.slug ?? "workspace", "apps", app?.name ?? "application", "versions"]}
        right={deployments.length > 0 ? <Meta parts={[`${deployments.length} deployments`]} /> : undefined}
        bodyClassName="space-y-0 p-0 sm:p-0"
      >
        <p className="border-b border-border px-3 py-2.5 text-[11px] text-fg-subtle sm:px-4">
          Deployment records are immutable — rollback redeploys one of them. &quot;Live&quot; marks the version each
          environment is serving now.
        </p>
        <div className="p-3 sm:p-4">
          <QueryState
            isLoading={deploymentsQuery.isLoading}
            isError={deploymentsQuery.isError}
            error={deploymentsQuery.error}
            isEmpty={deployments.length === 0}
            emptyIcon={Rocket}
            emptyTitle="No deployments yet"
            className="py-8"
          >
            <ul className="-mx-1">
              {deployments.map((d) => {
                const isCurrent = live.get(d.environment)?.id === d.id;
                return (
                  <li
                    key={d.id}
                    className={cn(
                      "flex min-h-[52px] flex-wrap items-center gap-3 rounded-md border-b border-border px-2 py-2 text-[13px] transition-colors duration-200 last:border-b-0 hover:bg-elev-3",
                      isCurrent && "bg-elev-3",
                    )}
                  >
                    <StatusPill status={statusTone(d.status)} className="w-[74px] shrink-0 justify-center">
                      {d.status.replace("_", " ")}
                    </StatusPill>
                    <div className="min-w-0 flex-1">
                      <p className="flex min-w-0 items-center gap-2 text-xs">
                        <span className="truncate tabular-nums text-foreground">{d.version}</span>
                        <span className="text-fg-subtle">→</span>
                        <span className="truncate text-muted-foreground">{d.environment}</span>
                        {isCurrent && <StatusPill status="ok">live · {d.environment}</StatusPill>}
                        <PhaseBadge phase={(d as Deployment & { phase: AppEventPhase }).phase} />
                      </p>
                      <div className="mt-0.5 flex min-w-0 items-center gap-3 text-[11px] text-fg-subtle">
                        <span className="shrink-0 tabular-nums">{new Date(d.createdAt).toLocaleString()}</span>
                        <CommitLine branch={d.branch} sha={d.commitSha} message={d.commitMessage} />
                      </div>
                    </div>
                    <div className="flex max-w-full shrink-0 flex-wrap items-center gap-3 text-xs">
                      {failureByDeployment.has(d.id) && (
                        <Link
                          href={`/apps/${id}/logs?deploymentId=${d.id}`}
                          className="inline-flex items-center gap-1 text-error hover:underline"
                        >
                          <HelpCircle className="size-3" />
                          {failureByDeployment.get(d.id)!.what}
                        </Link>
                      )}
                      {(d.status === "pending" || d.status === "in_progress") && (
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={cancelM.isPending && cancelM.variables === d.id}
                          onClick={() =>
                            cancelM.mutate(d.id, {
                              onSuccess: () => toast.success(`Canceled ${d.version} → ${d.environment}`),
                              onError: (err) => toast.error((err as Error).message),
                            })
                          }
                        >
                          {cancelM.isPending && cancelM.variables === d.id ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <CircleStop className="size-3" />
                          )}
                          Cancel
                        </Button>
                      )}
                      {!isCurrent && d.status !== "pending" && d.status !== "in_progress" && (
                        <Button variant="outline" size="xs" onClick={() => setPendingRollback(d)}>
                          <Undo2 className="size-3" />
                          Roll back
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </QueryState>
        </div>
      </Frame>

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
            <Detail label="Branch" value={current.branch ?? "—"} />
            {current.commitMessage && <Detail label="Commit message" value={current.commitMessage.split("\n")[0]} />}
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
              <span className="tabular-nums text-foreground">{pendingRollback.version}</span>. Nothing is deleted — the current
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
                {rollbackM.isPending && <Loader2 className="size-3.5 animate-spin" />}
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
      <dt className="text-[11px] text-fg-subtle">{label}</dt>
      <dd className={cn("truncate", mono ? "tabular-nums text-foreground" : "text-muted-foreground")}>{value}</dd>
    </div>
  );
}
