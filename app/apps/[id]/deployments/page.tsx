"use client";

// PLAN_6 A2/A6 — every attempt at shipping one application (§13, §22), as ONE
// list. A row is a deployment, or a build that never became one (it failed, or
// its branch deploys nowhere) — leaving those out would make a failed build
// invisible. A row opens the attempt's own page: commit, timeline, build, CI,
// logs. There is no separate timeline page and no separate builds list.
//
// Rollback calls the SHIPPED `POST /deployments/:id/rollback`, which creates a
// new deployment redeploying the previous version — there is no second path.

import { use, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronRight, CircleStop, Hammer, Loader2, Rocket, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Frame, Meta, StatusPill, statusTone } from "@/components/ops";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { PhaseBadge, isInFlight } from "@/components/apps/DeployTimeline";
import { BuildBranchControl, RunStatusBadge, timeAgo } from "@/components/apps/BuildRuns";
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
import { useProjectRuns } from "@/hooks/api/usePipelines";
import type { PipelineRun } from "@/lib/api/endpoints/pipelines";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import type { AppEventPhase } from "@/lib/api/endpoints/applications";
import { liveByEnvironment } from "@/lib/app-live";
import { useAppScope } from "@/lib/app-context";
import { LatestChanges } from "@/components/apps/LatestChanges";
import { cn } from "@/lib/utils";
import { CommitLine, runCommit } from "@/components/apps/CommitLine";

export default function ApplicationDeploymentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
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
  const scope = useAppScope(id);
  const envs = app?.environments ?? [];
  const scopeEnv =
    envs.find((e) => e.id === scope.environmentId) ?? envs.find((e) => e.slot === "production") ?? envs[0] ?? null;
  const current = live.get("production") ?? [...live.values()][0] ?? deployments[0];

  // A3 §14 — one classified explanation per failed attempt, so a version row can
  // say WHY it failed instead of only that it did
  const failures = failuresQuery.data?.items ?? [];
  const failureByDeployment = new Map(
    failures.filter((f) => f.deploymentId).map((f) => [f.deploymentId as string, f]),
  );
  const latestFailure = app?.status === "failed" || phase === "failed" ? (failures[0] ?? null) : null;

  // builds that did not become a deployment — the other kind of attempt
  const runsQuery = useProjectRuns(app?.projectId ?? "", { limit: 50 });
  const deploymentItems = deploymentsQuery.data?.items;
  const runItems = runsQuery.data?.items;
  const rows = useMemo(() => {
    const ds = deploymentItems ?? [];
    const deployedRuns = new Set(ds.map((d) => d.run?.id).filter(Boolean));
    const buildOnly = (runItems ?? []).filter((r) => !deployedRuns.has(r.id));
    const all: Attempt[] = [
      ...ds.map((d) => ({ kind: "deployment" as const, at: d.createdAt, d })),
      ...buildOnly.map((run) => ({ kind: "build" as const, at: run.createdAt, run })),
    ];
    return all.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [deploymentItems, runItems]);
  const buildCount = rows.filter((r) => r.kind === "build").length;

  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={id} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Deployments</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Every attempt at shipping this application. Open one to see its commit, timeline, build and logs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PhaseBadge phase={phase} />
          {app?.projectId && (
            <BuildBranchControl
              projectId={app.projectId}
              defaultBranch={app.repo?.defaultBranch}
              onStarted={(run) => router.push(`/apps/${id}/deployments/${run.id}`)}
            />
          )}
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
        crumbs={["Attempts"]}
        description="Newest first. “Live” marks the version each environment is serving now."
        right={
          rows.length > 0 ? (
            <Meta
              parts={[
                `${deployments.length} deployment${deployments.length === 1 ? "" : "s"}`,
                buildCount > 0 ? `${buildCount} build${buildCount === 1 ? "" : "s"} that deployed nothing` : null,
              ]}
            />
          ) : undefined
        }
        bodyClassName="space-y-0 p-0 sm:p-0"
      >
        <QueryState
          isLoading={deploymentsQuery.isLoading}
          isError={deploymentsQuery.isError}
          error={deploymentsQuery.error}
          isEmpty={rows.length === 0}
          emptyIcon={Rocket}
          emptyTitle="Nothing has been shipped yet"
          emptyText="Press Deploy and the first attempt appears here."
          className="py-10"
        >
          <ul>
            {rows.map((row) =>
              row.kind === "deployment" ? (
                <DeploymentRow
                  key={row.d.id}
                  appId={id}
                  d={row.d}
                  isCurrent={live.get(row.d.environment)?.id === row.d.id}
                  why={failureByDeployment.get(row.d.id)?.what ?? null}
                  canceling={cancelM.isPending && cancelM.variables === row.d.id}
                  onCancel={() =>
                    cancelM.mutate(row.d.id, {
                      onSuccess: () => toast.success(`Canceled ${row.d.version} → ${row.d.environment}`),
                      onError: (err) => toast.error((err as Error).message),
                    })
                  }
                  onRollback={() => setPendingRollback(row.d)}
                />
              ) : (
                <BuildRow key={row.run.id} appId={id} run={row.run} />
              ),
            )}
          </ul>
        </QueryState>
      </Frame>

      {/* A7 §12 — commits on the environment's branch, each deployable on its own
          (moved here from the overview: picking a commit is a deploy decision) */}
      {app && (
        <LatestChanges
          appId={id}
          environmentId={scopeEnv?.id}
          environments={app.environments}
          liveSha={scopeEnv ? (live.get(scopeEnv.slot)?.commitSha ?? null) : null}
          onDeploy={(sha, shaBranch) =>
            deployM.mutate(
              { id, body: { ...(scopeEnv ? { environmentId: scopeEnv.id } : {}), sha, ...(shaBranch ? { branch: shaBranch } : {}) } },
              {
                onSuccess: (result) =>
                  result.phase === "awaiting_approval"
                    ? toast.info("Sent for approval")
                    : toast.success("Deploy started"),
                onError: (err) => toast.error(err instanceof Error ? err.message : "Deploy failed to start"),
              },
            )
          }
          deploying={deployM.isPending || isInFlight(phase)}
        />
      )}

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

type Attempt =
  | { kind: "deployment"; at: string; d: Deployment }
  | { kind: "build"; at: string; run: PipelineRun };

const rowClass =
  "group relative flex min-h-[60px] flex-wrap items-center gap-3 border-b border-border px-3 py-3 text-[13px] transition-colors duration-200 last:border-b-0 hover:bg-muted/40 sm:px-4";

/** The whole row is the link; the buttons sit above it. */
function RowLink({ href, label }: { href: string; label: string }) {
  return <Link href={href} aria-label={label} className="absolute inset-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />;
}

function DeploymentRow({
  appId,
  d,
  isCurrent,
  why,
  canceling,
  onCancel,
  onRollback,
}: {
  appId: string;
  d: Deployment;
  isCurrent: boolean;
  /** the classified reason it failed, when there is one */
  why: string | null;
  canceling: boolean;
  onCancel: () => void;
  onRollback: () => void;
}) {
  const inFlight = d.status === "pending" || d.status === "in_progress";
  return (
    <li className={cn(rowClass, isCurrent && "bg-muted/30")}>
      <RowLink href={`/apps/${appId}/deployments/${d.id}`} label={`Open deployment ${d.version} to ${d.environment}`} />
      <StatusPill status={statusTone(d.status)} className="w-[84px] shrink-0 justify-center">
        {d.status.replace("_", " ")}
      </StatusPill>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 flex-wrap items-center gap-2">
          <Rocket className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate text-sm font-medium tabular-nums text-foreground">{d.version}</span>
          <span className="text-muted-foreground">→ {d.environment}</span>
          {isCurrent && <StatusPill status="ok">live</StatusPill>}
          <PhaseBadge phase={(d as Deployment & { phase: AppEventPhase }).phase} />
        </p>
        <div className="mt-1 flex min-w-0 items-center gap-3 text-xs text-muted-foreground">
          <span className="shrink-0 tabular-nums" title={new Date(d.createdAt).toLocaleString()}>
            {timeAgo(d.createdAt)}
          </span>
          <CommitLine branch={d.branch} sha={d.commitSha} message={d.commitMessage} />
        </div>
        {why && <p className="mt-1 truncate text-xs text-error">{why}</p>}
      </div>
      <div className="relative z-10 flex shrink-0 items-center gap-2">
        {inFlight && (
          <Button variant="outline" size="xs" disabled={canceling} onClick={onCancel}>
            {canceling ? <Loader2 className="size-3 animate-spin" /> : <CircleStop className="size-3" />}
            Cancel
          </Button>
        )}
        {!isCurrent && !inFlight && (
          <Button variant="outline" size="xs" onClick={onRollback}>
            <Undo2 className="size-3" />
            Roll back
          </Button>
        )}
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground opacity-50 transition-opacity group-hover:opacity-100" aria-hidden />
    </li>
  );
}

/** A build that did not become a deployment — still an attempt, still openable. */
function BuildRow({ appId, run }: { appId: string; run: PipelineRun }) {
  const c = runCommit(run.commit);
  const running = run.status === "queued" || run.status === "building";
  return (
    <li className={rowClass}>
      <RowLink href={`/apps/${appId}/deployments/${run.id}`} label={`Open build ${run.number}`} />
      <RunStatusBadge status={run.status} className="w-[84px] shrink-0 justify-center" />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 flex-wrap items-center gap-2">
          <Hammer className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-sm font-medium tabular-nums text-foreground">Build #{run.number}</span>
          <span className="text-muted-foreground">
            {running ? "in progress" : run.status === "error" ? "failed, nothing deployed" : "nothing deployed"}
          </span>
        </p>
        <div className="mt-1 flex min-w-0 items-center gap-3 text-xs text-muted-foreground">
          <span className="shrink-0 tabular-nums" title={new Date(run.createdAt).toLocaleString()}>
            {timeAgo(run.createdAt)}
          </span>
          {c && <CommitLine branch={c.branch} sha={c.sha} message={c.message} />}
        </div>
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground opacity-50 transition-opacity group-hover:opacity-100" aria-hidden />
    </li>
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
