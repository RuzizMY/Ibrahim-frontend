"use client";

// One attempt at shipping this application, on one page: what was shipped (the
// commit), how it went (its timeline), what the build proved (CI), what it
// printed (logs), and what else happened around it.
//
// `ref` is a deployment id — or, for an attempt that never got as far as a
// deployment (a failed build, a branch that deploys nowhere), the build's run id.
// Both open the same page; the deploy sections simply have nothing to show for
// the second kind, and say so.
//
// Nothing here is new data. Every section reads the row its own screen used to
// read: the deployment, the run, the app timeline filtered to this attempt, the
// build-log API, the CI verdict, and the application's story over the hour either
// side. So this page cannot disagree with them.

import { environmentFor } from "@/components/apps/ConfirmEnvironmentDialog";
import { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, CircleStop, Eraser, FileDiff, Loader2, RefreshCw, Rocket, ScrollText, Undo2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, FilterChips, Frame, Meta, Pill, StatusDot, StatusPill, statusTone, confirmEnvironmentAction, confirmAction, Skeleton } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { AppTabs } from "@/components/apps/AppTabs";
import { RunDetailPanel, RunStatusBadge, formatDuration } from "@/components/apps/BuildRuns";
import { CommitDiffSheet } from "@/components/apps/CommitDiffSheet";
import { CommitLine, runCommit } from "@/components/apps/CommitLine";
import { DeployTimeline, PhaseBadge } from "@/components/apps/DeployTimeline";
import { useOpenAttempt } from "@/components/apps/useOpenAttempt";
import { FailureCard } from "@/components/apps/FailureCard";
import { LiveBadge, SimpleLogView, TechnicalLogView, type BuildLogMode } from "@/components/apps/LogView";
import { Evidence, useLinkContext } from "@/components/apps/story/Evidence";
import { BuildCostCard } from "@/components/ci/BuildCostCard";
import { RunSummaryCard } from "@/components/ci/RunSummaryCard";
import { ShipVerdictCard } from "@/components/ci/ShipVerdictCard";
import {
  useAppFailure,
  useAppLogStream,
  useAppLogs,
  useAppStory,
  useAppTimeline,
  useAppTimelineStream,
  useApplication,
  useAppAttempt,
  useDeployApplication,
  useLiveDeployment,
} from "@/hooks/api/useApplications";
import { useAppScope } from "@/lib/app-context";
import { useCiRun } from "@/hooks/api/useCi";
import { useCancelDeployment, useRollbackDeployment } from "@/hooks/api/useDeployments";
import { useCancelRun, useRetryRun } from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";
import type { AppChange, StoryKind } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

/** What is worth knowing happened NEAR a deploy that the deploy itself did not do. */
const AROUND_KINDS: StoryKind[] = [
  "alert",
  "failure",
  "k8s_operation",
  "k8s_event",
  "edge_change",
  "storage_change",
  "security",
  "load_test",
];
const HOUR = 60 * 60 * 1000;

export default function DeploymentDetailPage({ params }: { params: Promise<{ id: string; ref: string }> }) {
  const { id, ref } = use(params);
  const [logMode, setLogMode] = useState<BuildLogMode>("simple");
  const [diffOpen, setDiffOpen] = useState(false);

  const app = useApplication(id).data;
  const openAttempt = useOpenAttempt(id);

  async function rollbackThis() {
    if (!deployment) return;
    const env = environmentFor(app?.environments, deployment.environment) ?? {
      name: deployment.environment,
      slot: deployment.environment,
    };
    const confirmEnvironment = await confirmEnvironmentAction(env, {
      title: `Roll back ${env.name}?`,
      description: `Starts a new deployment of the last version that was healthy before ${deployment.version}. Nothing is deleted — this attempt stays in the history.`,
      confirmLabel: "Roll back",
    });
    if (confirmEnvironment === null) return;
    rollback.mutate(
      { id: deployment.id, confirmEnvironment },
      {
        onSuccess: (started) => {
          toast.success("Rollback started");
          openAttempt({ deploymentId: started.id });
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Rollback failed"),
      },
    );
  }
  // The server resolves the ref — a deployment id or a build's run id — against
  // this application's rows, so an old link opens as well as a new one and a build
  // that deployed is never mistaken for one that did not.
  const attemptQuery = useAppAttempt(id, ref);
  const deployment = attemptQuery.data?.deployment ?? null;
  const isLive = !!attemptQuery.data?.live;
  const runId = attemptQuery.data?.runId ?? null;

  const runQuery = useCiRun(runId);
  const run = runQuery.data ?? null;
  const commit = run ? runCommit(run.commit) : null;

  const timelineQuery = useAppTimeline(attemptQuery.data ? id : null, {
    ...(deployment ? { deploymentId: deployment.id } : { runId: runId ?? ref }),
    limit: 300,
  });
  useAppTimelineStream(id);
  const attempts = timelineQuery.data?.attempts ?? [];

  const ownFailure = useAppFailure(id, deployment?.id ?? runId).data?.failure ?? null;
  // a build that shipped and THEN failed files its failure under the run alone;
  // one naming another deployment (a promotion shares the build) is not this attempt's
  const runFailure = useAppFailure(id, deployment && !ownFailure ? runId : null).data?.failure ?? null;
  const failure =
    ownFailure ?? (deployment && runFailure && !runFailure.deploymentId && deployment.status !== "healthy" ? runFailure : null);

  // deploy output — the build's own log is in the Build section
  const logsQuery = useAppLogs(deployment ? id : null, { mode: logMode, deploymentId: deployment?.id, limit: 2000 });
  const logs = logsQuery.data;
  useAppLogStream(id, logs?.channel ?? null, { mode: logMode, deploymentId: deployment?.id, limit: 2000 }, logMode === "technical" && !!logs?.live);

  // an hour either side of the attempt
  const startedAt = deployment?.createdAt ?? run?.createdAt ?? null;
  const endedAt = run?.finishedAt ?? attempts[0]?.finishedAt ?? startedAt;
  // plain values, not memoized: the same inputs give the same two strings, and
  // the query is keyed by them
  const span = startedAt
    ? {
        from: new Date(new Date(startedAt).getTime() - HOUR).toISOString(),
        to: new Date(new Date(endedAt ?? startedAt).getTime() + HOUR).toISOString(),
      }
    : null;
  const storyQuery = useAppStory(span ? id : null, span ?? undefined);
  const around = (storyQuery.data?.entries ?? []).filter((e) => AROUND_KINDS.includes(e.kind));
  const ctx = useLinkContext(id);

  const cancelDeploy = useCancelDeployment();
  const rollback = useRollbackDeployment();
  const cancelRun = useCancelRun();
  const retryRun = useRetryRun();
  const buildAgain = (noCache: boolean) => {
    if (!run) return;
    retryRun.mutate(
      { runId: run.id, noCache },
      {
        onSuccess: (started) => {
          toast.success(`Build #${started.number} started${noCache ? " without cache" : ""}`);
          openAttempt({ runId: started.id });
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Retry failed"),
      },
    );
  };
  // reversible, but slower and it replaces the saved caches: say so once
  const buildAgainWithoutCache = async () => {
    if (
      !(await confirmAction({
        title: "Build this commit again without cache?",
        description:
          "Reads no saved layers, downloads or Next.js build cache, so it is slower than a usual build. What it builds replaces those caches for the next build.",
        confirmLabel: "Build without cache",
      }))
    )
      return;
    buildAgain(true);
  };

  const sha = deployment?.commitSha ?? commit?.sha ?? null;
  const branch = deployment?.branch ?? commit?.branch ?? null;
  const message = deployment?.commitMessage ?? commit?.message ?? null;
  const change: AppChange | null = sha
    ? { sha, shortSha: sha.slice(0, 7), message: message ?? "", author: "", authorAvatar: null, at: null, url: "", run: null, deployed: !!deployment }
    : null;

  const deployInFlight = deployment?.status === "pending" || deployment?.status === "in_progress";
  const runInFlight = run?.status === "queued" || run?.status === "building";
  const loading = attemptQuery.isLoading || (!deployment && !!runId && runQuery.isLoading);
  const notFound = !loading && !deployment && !run;

  // Deploy THIS commit to the environment picked in the topbar — the same call and
  // the same confirm the list page used to offer on each commit row
  const deployM = useDeployApplication();
  const scope = useAppScope(id);
  const envs = app?.environments ?? [];
  const scopeEnv =
    envs.find((e) => e.id === scope.environmentId) ?? envs.find((e) => e.slot === "production") ?? envs[0] ?? null;
  const scopeLive = useLiveDeployment(id, scopeEnv, deployment ? [deployment] : []).live;
  const alreadyLiveThere = !!sha && !!scopeLive?.commitSha && scopeLive.commitSha === sha;
  const canDeploy = !!sha && !!scopeEnv && !!app?.projectId && !alreadyLiveThere;
  async function deployThis() {
    if (!sha || !scopeEnv) return;
    const now = scopeLive ? ` (${scopeLive.version})` : "";
    const confirmEnvironment = await confirmEnvironmentAction(scopeEnv, {
      title: `Deploy to ${scopeEnv.name}?`,
      description: `Builds commit ${sha.slice(0, 7)}${branch ? ` on ${branch}` : ""} and replaces what ${scopeEnv.name} is running now${now}.`,
      confirmLabel: "Deploy",
    });
    if (confirmEnvironment === null) return;
    deployM.mutate(
      {
        id,
        body: {
          environmentId: scopeEnv.id,
          sha,
          ...(branch ? { branch } : {}),
          ...(confirmEnvironment ? { confirmEnvironment } : {}),
        },
      },
      {
        onSuccess: (result) => {
          if (result.phase === "awaiting_approval") toast.info("Sent for approval");
          else toast.success("Deploy started");
          openAttempt(result);
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Deploy failed to start"),
      },
    );
  }

  const title = deployment
    ? `${deployment.version} → ${deployment.environment}`
    : run
      ? `Build #${run.number}`
      : "Deployment";

  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={id} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Link
            href={`/apps/${id}/deployments`}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            All deployments
          </Link>
          <h1 className="mt-1 truncate text-lg font-semibold tracking-tight tabular-nums">{title}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            {deployment && (
              <StatusPill status={statusTone(deployment.status)}>{deployment.status.replace("_", " ")}</StatusPill>
            )}
            {!deployment && run && <RunStatusBadge status={run.status} />}
            {run && (run.commit as { noCache?: boolean } | null)?.noCache && (
              <Pill title="This build read no saved cache — layers, downloads and the Next.js build cache were built again">no cache</Pill>
            )}
            {isLive && <StatusPill status="ok">live · {deployment!.environment}</StatusPill>}
            {attempts[0] && <PhaseBadge phase={attempts[0].phase} />}
            {startedAt && <span className="tabular-nums">{new Date(startedAt).toLocaleString()}</span>}
            {!deployment && run && !runInFlight && <span>Nothing was deployed from this build.</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {deployment && deployInFlight && (
            <Button
              variant="outline"
              size="sm"
              disabled={cancelDeploy.isPending}
              onClick={async () => {
                if (
                  !(await confirmAction({
                    title: `Cancel the deploy of ${deployment.version}?`,
                    description: `The deploy to ${deployment.environment} stops before it finishes.`,
                    confirmLabel: "Cancel deploy",
                  }))
                )
                  return;
                cancelDeploy.mutate(deployment.id, {
                  onSuccess: () => toast.success("Deployment canceled"),
                  onError: (err) => toast.error((err as Error).message),
                });
              }}
            >
              {cancelDeploy.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <CircleStop className="size-3.5" />}
              Cancel
            </Button>
          )}
          {!deployment && run && runInFlight && (
            <Button
              variant="outline"
              size="sm"
              disabled={cancelRun.isPending}
              onClick={() =>
                cancelRun.mutate(run.id, {
                  onSuccess: () => toast.success("Build canceled"),
                  onError: (err) => toast.error(isApiError(err) ? err.message : "Cancel failed"),
                })
              }
            >
              <CircleStop className="size-3.5" />
              Cancel build
            </Button>
          )}
          {run && !runInFlight && (
            <div className="flex items-center">
              <Button
                variant="outline"
                size="sm"
                className="rounded-r-none"
                disabled={retryRun.isPending}
                onClick={() => buildAgain(false)}
              >
                {retryRun.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                Build again
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label="More build actions"
                  disabled={retryRun.isPending}
                  className="inline-flex h-7 items-center justify-center rounded-r-md border border-l-0 border-border bg-background px-2 text-foreground outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <ChevronDown className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuItem onClick={() => void buildAgainWithoutCache()}>
                    <Eraser className="mr-2 size-4" />
                    Build again without cache…
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
          {runId && (
            <Button variant="ghost" size="sm" render={<Link href={`/apps/${id}/logs?runId=${runId}`} />}>
              <ScrollText className="size-3.5" />
              Logs
            </Button>
          )}
          {canDeploy && (
            <Button
              size="sm"
              className="cta"
              disabled={deployM.isPending || deployInFlight || runInFlight}
              onClick={() => void deployThis()}
            >
              {deployM.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
              Deploy to {scopeEnv!.name}
            </Button>
          )}
          {deployment && !isLive && !deployInFlight && (
            <Button variant="outline" size="sm" onClick={() => void rollbackThis()}>
              <Undo2 className="size-3.5" />
              Roll back to before this
            </Button>
          )}
        </div>
      </div>

      {loading && <Skeleton className="h-64 rounded-xl" />}

      {notFound && (
        <Frame crumbs={["Deployment"]}>
          <EmptyState
            icon={<Rocket />}
            title="No such deployment or build"
            description="Nothing with this id belongs to this application. The link may be for another application, or the record was removed."
            action={
              <Button variant="outline" size="sm" render={<Link href={`/apps/${id}/deployments`} />}>
                All deployments
              </Button>
            }
          />
        </Frame>
      )}

      {!loading && !notFound && (
        <>
          {failure && <FailureCard appId={id} failure={failure} environments={app?.environments} />}

          <div className="grid gap-5 @4xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            {/* ── What happened ── */}
            <div className="min-w-0 space-y-5">
              <Frame
                crumbs={["Timeline"]}
                description="Each step of this attempt, in the order it ran."
                empty={!timelineQuery.isLoading && !timelineQuery.isError && attempts.length === 0}
              >
                <QueryState
                  isLoading={timelineQuery.isLoading}
                  isError={timelineQuery.isError}
                  error={timelineQuery.error}
                  className="py-8"
                >
                  <DeployTimeline
                    attempts={attempts}
                    max={10}
                    labelLatest={false}
                    emptyText="No steps were recorded for this attempt."
                  />
                </QueryState>
              </Frame>

              {run ? (
                <Frame
                  crumbs={[`Build #${run.number}`]}
                  description="What the build ran, proved and produced."
                  right={<Meta parts={[formatDuration(run.durationMs)]} />}
                >
                  <RunDetailPanel run={run} embedded onRetried={(started) => openAttempt({ runId: started.id })} />
                </Frame>
              ) : (
                deployment && (
                  <Frame crumbs={["Build"]}>
                    <p className="text-[13px] text-muted-foreground">
                      No build is attached to this deployment. A rollback, a promotion and a version deployed by hand
                      all ship something that was built earlier.
                    </p>
                  </Frame>
                )
              )}

              {deployment && (
                <Frame
                  crumbs={["Deploy log"]}
                  description="What the deploy printed. Sentences first; switch to see every line."
                  right={
                    <>
                      <LiveBadge live={!!logs?.live} />
                      <FilterChips<BuildLogMode>
                        options={[
                          { value: "simple", label: "Simple" },
                          { value: "technical", label: "Technical" },
                        ]}
                        value={logMode}
                        onChange={setLogMode}
                        className="border-0 p-0 sm:p-0"
                      />
                    </>
                  }
                >
                  <QueryState
                    isLoading={logsQuery.isLoading}
                    isError={logsQuery.isError}
                    error={logsQuery.error}
                    onRetry={() => logsQuery.refetch()}
                    isEmpty={!logsQuery.isLoading && !logs?.sourceId}
                    emptyIcon={ScrollText}
                    emptyTitle="No deploy output"
                    emptyText="This deployment printed nothing, or its log is no longer kept."
                    className="py-8"
                  >
                    {logs &&
                      (logs.mode === "technical" ? (
                        <TechnicalLogView logs={logs} live={!!logs.live} />
                      ) : (
                        <SimpleLogView logs={logs} />
                      ))}
                  </QueryState>
                  <p className="text-xs text-muted-foreground">
                    What the app has printed since it went live is under{" "}
                    <Link href={`/apps/${id}/logs?mode=runtime`} className="text-foreground underline-offset-2 hover:underline">
                      Logs &amp; traces
                    </Link>
                    .
                  </p>
                </Frame>
              )}
            </div>

            {/* ── What it was, and what it proved ── */}
            <div className="min-w-0 space-y-5">
              <Frame crumbs={["Commit"]} description="The code this attempt shipped.">
                {sha || branch || message ? (
                  <div className="space-y-3">
                    <CommitLine branch={branch} sha={sha} message={message} />
                    {change && (
                      <Button variant="outline" size="sm" onClick={() => setDiffOpen(true)}>
                        <FileDiff className="size-3.5" />
                        View changes
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="text-[13px] text-muted-foreground">No commit is recorded for this attempt.</p>
                )}
                {deployment && (
                  <dl className="grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs">
                    <Fact label="Environment" value={deployment.environment} />
                    <Fact label="Version" value={deployment.version} />
                    <Fact label="Strategy" value={deployment.strategy} />
                    <Fact
                      label="Release"
                      value={
                        deployment.releaseId ? (
                          <Link href={`/apps/${id}/deployments?view=releases`} className="underline-offset-2 hover:underline">
                            open releases
                          </Link>
                        ) : (
                          "none"
                        )
                      }
                    />
                  </dl>
                )}
              </Frame>

              <Frame
                crumbs={["CI for this build"]}
                description="Whether this build was safe to ship, in sentences, and what it cost."
              >
                {!run ? (
                  <p className="text-[13px] text-muted-foreground">There is no build to judge.</p>
                ) : runInFlight ? (
                  <p className="text-[13px] text-muted-foreground">The verdict appears when the build finishes.</p>
                ) : (
                  <div className="space-y-3">
                    <ShipVerdictCard runId={run.id} />
                    <RunSummaryCard runId={run.id} />
                    <BuildCostCard runId={run.id} />
                  </div>
                )}
                <Link
                  href={`/apps/${id}/ci`}
                  className="inline-block text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  Trends across builds: flaky jobs, queue time, cost →
                </Link>
              </Frame>

              <Frame
                crumbs={["Around this deploy"]}
                description="Alerts, cluster actions and edge changes within an hour either side. Near in time, not proven cause."
                empty={!storyQuery.isLoading && !storyQuery.isError && around.length === 0}
              >
                <QueryState
                  isLoading={storyQuery.isLoading}
                  isError={storyQuery.isError}
                  error={storyQuery.error}
                  className="py-6"
                >
                  {around.length === 0 ? (
                    <p className="text-[13px] text-muted-foreground">Nothing else was recorded in that window.</p>
                  ) : (
                    <ul className="-mx-1">
                      {around.slice(0, 20).map((e) => (
                        <li
                          key={e.id}
                          className="flex min-h-9 items-start gap-3 border-b border-border px-1 py-2 text-xs last:border-b-0"
                        >
                          <span className="w-11 shrink-0 tabular-nums text-muted-foreground">
                            {new Date(e.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                          </span>
                          <StatusDot status={e.tone} className="mt-1.5" />
                          <div className="min-w-0 flex-1">
                            <Evidence link={e.link} ctx={ctx} className="text-foreground">
                              {e.title}
                            </Evidence>
                            {e.detail && <div className="mt-0.5 truncate text-muted-foreground">{e.detail}</div>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {around.length > 20 && (
                    <p className="text-xs text-muted-foreground">and {around.length - 20} more in that window</p>
                  )}
                </QueryState>
              </Frame>
            </div>
          </div>
        </>
      )}

      <CommitDiffSheet
        appId={id}
        change={change}
        liveSha={null}
        relation={isLive ? "live" : null}
        open={diffOpen}
        onOpenChange={setDiffOpen}
      />

    </div>
  );
}

function Fact({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 space-y-0.5", className)}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate tabular-nums text-foreground">{value}</dd>
    </div>
  );
}
