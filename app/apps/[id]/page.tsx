"use client";

// The application overview, in priority order: what it is and whether it runs
// (header), anything blocking a release, health as numbers, what needs a look,
// what just happened beside whether the release can be trusted, then the few
// facts that say what this app is. Everything else — commits to deploy, the full
// deployment list, environments, build and run settings, the service map — lives
// on its own page in the sidebar, one click away, and is not repeated here.

import { use, useState } from "react";
import Link from "next/link";
import { Loader2, Rocket, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmEnvironmentAction } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { OwnerChip } from "@/components/teams/OwnerChip";
import { AppTabs } from "@/components/apps/AppTabs";
import { BranchPicker, DEFAULT_BRANCH, environmentForBranch, isGlob } from "@/components/apps/BranchPicker";
import { ApprovalBanner } from "@/components/apps/ApprovalBanner";
import { isInFlight } from "@/components/apps/DeployTimeline";
import { FailureNotice } from "@/components/apps/FailureNotice";
import { useOpenAttempt } from "@/components/apps/useOpenAttempt";
import { PromoteStrip } from "@/components/apps/Promotion";
import { FrameworkMark, frameworkOf } from "@/components/apps/FrameworkMark";
import { useAppRunStatus } from "@/components/apps/app-status";
import {
  OverviewActivity,
  OverviewAttention,
  OverviewChecks,
  OverviewFacts,
  OverviewFooter,
  OverviewHealth,
} from "@/components/apps/overview/OverviewPanels";
import {
  useAppApprovals,
  useAppFailure,
  useAppTimeline,
  useAppTimelineStream,
  useApplication,
  useAppChanges,
  useApplicationDeployments,
  useLiveDeployment,
  useDeployApplication,
} from "@/hooks/api/useApplications";
import { ServingNow } from "@/components/apps/ServingNow";
import { useAppContextStore, useAppScope } from "@/lib/app-context";

export default function ApplicationOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  // A2 — which branch Deploy builds. DEFAULT_BRANCH sends no `branch` at all,
  // which is what makes the server's own default (the project's default branch)
  // reachable from the picker instead of being shadowed by it.
  const [branch, setBranch] = useState<string>(DEFAULT_BRANCH);
  // ONE environment for the whole page: the context bar's. Deploy, Latest changes,
  // "Live in …" and a new domain all follow it — a second picker per panel was four
  // answers to one question, and they disagreed.
  const scope = useAppScope(id);
  const setScopeEnvironment = useAppContextStore((s) => s.setEnvironment);
  const appQuery = useApplication(id);
  const deploymentsQuery = useApplicationDeployments(id, 25);
  const timelineQuery = useAppTimeline(id);
  const run = useAppRunStatus(id);
  const deployM = useDeployApplication();
  const openAttempt = useOpenAttempt(id);
  // live: events land on `app:<id>` and are pushed into the cached timeline
  useAppTimelineStream(id);
  // A3: the newest explanation, if the app is currently broken
  const failureQuery = useAppFailure(id, "latest");
  // A7: a gated environment answers Deploy with a request, not a deployment
  const approvalsQuery = useAppApprovals(id, 10);

  const app = appQuery.data;
  const deployments = deploymentsQuery.data?.items ?? [];
  const timeline = timelineQuery.data;
  const phase = timeline?.phase ?? "pending";
  // until the timeline lands, `phase` is a placeholder — show a spinner rather
  // than a status that flips once the real one arrives
  const settling = timelineQuery.isLoading;
  const busy = deployM.isPending || settling || isInFlight(phase);
  // only surface the explanation while the app is actually broken — a solved
  // failure belongs in the history, not at the top of a healthy app
  const failure =
    !settling && (phase === "failed" || (app?.status === "failed" && !isInFlight(phase)))
      ? (failureQuery.data?.failure ?? null)
      : null;

  // §16 — Deploy provisions against the environment's deploy target, so an app
  // whose production environment has none can only fail. Saying so here beats a
  // `target_required` toast on a button that looked ready.
  const environments = app?.environments ?? [];
  const deployEnvironment =
    environments.find((e) => e.id === scope.environmentId) ??
    environments.find((e) => e.slot === "production") ??
    environments[0] ??
    null;
  // picking a branch an environment deploys (staging → Staging) moves the button
  // to that environment; a branch nobody names leaves the choice where it was
  const pickBranch = (next: string) => {
    setBranch(next);
    if (next === DEFAULT_BRANCH) return;
    const match = environmentForBranch(environments, next);
    if (match && match.id !== deployEnvironment?.id) {
      setScopeEnvironment(id, match.id);
      setSeenEnvId(match.id);
    }
  };
  // switching environment in the context bar builds ITS branch — a branch chosen
  // for another environment would otherwise ride along into this one
  const [seenEnvId, setSeenEnvId] = useState<string | undefined>(deployEnvironment?.id);
  if (deployEnvironment?.id !== seenEnvId) {
    setSeenEnvId(deployEnvironment?.id);
    if (seenEnvId !== undefined) setBranch(DEFAULT_BRANCH);
  }
  // what Deploy builds when no branch is picked: the environment's own branch,
  // or the repository default when that is a glob (the server's same fallback)
  const envBranch =
    deployEnvironment && deployEnvironment.branchPattern && !isGlob(deployEnvironment.branchPattern)
      ? deployEnvironment.branchPattern
      : null;
  const deployBranch = envBranch ?? app?.repo?.defaultBranch ?? null;
  // what the topbar's environment serves, and how far its branch has moved past
  // it — the same query Latest changes makes, so the two share one cache entry
  // (read at any age: the list above is only the newest 25)
  const serving = useLiveDeployment(id, deployEnvironment, deployments);
  const servingLive = serving.live;
  const changesQuery = useAppChanges(app?.repo ? id : null, { environmentId: deployEnvironment?.id, limit: 8 });
  const needsTarget = !!app && !app.serviceId && !!deployEnvironment && !deployEnvironment.targetId;

  const deploy = async (envId?: string) => {
    const ref = branch !== DEFAULT_BRANCH ? { branch } : {};
    // ask first — production asks for its name typed back (the server checks it too)
    const env = environments.find((e) => e.id === envId) ?? deployEnvironment ?? null;
    const building = branch !== DEFAULT_BRANCH ? branch : deployBranch;
    const confirmEnvironment = await confirmEnvironmentAction(env, {
      title: env ? `Deploy to ${env.name}?` : "Deploy?",
      description: `Builds the latest commit${building ? ` on ${building}` : ""} and replaces what ${env?.name ?? "the environment"} is running now.`,
      confirmLabel: "Deploy",
    });
    if (confirmEnvironment === null) return;
    deployM.mutate(
      { id, body: { ...(envId ? { environmentId: envId } : {}), ...ref, ...(confirmEnvironment ? { confirmEnvironment } : {}) } },
      {
        onSuccess: (result) => {
          // A7 — a gated environment turns this into a request; saying "Deploy
          // started" there would be a lie the banner immediately contradicts
          if (result.phase === "awaiting_approval") toast.info("Sent for approval — approve it below to release");
          else toast.success("Deploy started");
          openAttempt(result);
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Deploy failed to start"),
      },
    );
  };



  return (
    <div className="@container w-full space-y-4 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={id} />

      <QueryState
        isLoading={appQuery.isLoading}
        isError={appQuery.isError}
        error={appQuery.error}
        onRetry={() => appQuery.refetch()}
      >
        {app && (
          <div className="space-y-4">
            {/* 0 — what it is, whether it runs, and the one action */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                {frameworkOf(app)?.mark && (
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-elev-2 text-foreground"
                    title={frameworkOf(app)!.name}
                  >
                    <FrameworkMark app={app} className="size-5" />
                  </span>
                )}
                <h1 className="truncate text-2xl font-semibold tracking-tight">{app.name}</h1>
                {/* run state is the topbar's (● running beside the app switcher) */}
                <OwnerChip resourceType="application" resourceId={app.id} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {app.projectId && (
                  <BranchPicker
                    projectId={app.projectId}
                    defaultBranch={deployBranch}
                    defaultSuffix={envBranch && deployEnvironment ? deployEnvironment.name : "default"}
                    value={branch}
                    onChange={pickBranch}
                    disabled={busy}
                  />
                )}
                {/* the one brand CTA on this screen */}
                <Button size="sm" className="cta" disabled={busy || needsTarget} onClick={() => void deploy(deployEnvironment?.id)}>
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
                  {servingLive ? "Redeploy" : "Deploy"}
                  {environments.length > 1 && deployEnvironment ? ` to ${deployEnvironment.name}` : ""}
                </Button>
              </div>
            </div>

            {/* 0b — which commit users are getting right now (topbar environment) */}
            {!deploymentsQuery.isLoading && !serving.isLoading && (
              <ServingNow
                appId={app.id}
                environment={deployEnvironment}
                live={servingLive}
                changes={changesQuery.data ? { items: changesQuery.data.items, branch: changesQuery.data.branch ?? null } : undefined}
                action={
                  app.repo ? (
                    <Button variant="ghost" size="xs" render={<Link href={`/apps/${app.id}/deployments`} />}>
                      Latest changes
                    </Button>
                  ) : undefined
                }
              />
            )}

            {/* 1 — anything standing between this app and a release */}
            {needsTarget && deployEnvironment && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/15 bg-warn/10 px-3.5 py-2.5 text-[13px]">
                <span className="flex items-center gap-2 text-foreground">
                  <TriangleAlert className="size-3.5 shrink-0 text-warn" />
                  {deployEnvironment.name} has no deploy target yet.
                </span>
                <Button variant="outline" size="sm" render={<Link href={`/apps/${app.id}/environment`} />}>
                  Pick a target
                </Button>
              </div>
            )}
            <ApprovalBanner appId={app.id} approvals={approvalsQuery.data?.items ?? []} environments={app.environments} />
            {/* staging runs a release production does not — promote that image, never a rebuild */}
            <PromoteStrip appId={app.id} />
            {failure && <FailureNotice appId={app.id} failure={failure} environments={app.environments} />}

            {/* 2 — health, as numbers */}
            <OverviewHealth appId={app.id} />

            {/* 3 — only when something needs a look */}
            <OverviewAttention appId={app.id} shownFailureId={failure?.id} />

            {/* 4 — what just happened · can the release be trusted */}
            <div className="grid gap-4 lg:grid-cols-2">
              <OverviewActivity appId={app.id} />
              <OverviewChecks appId={app.id} />
            </div>

            {/* 5 — what this app is */}
            <OverviewFacts appId={app.id} environment={deployEnvironment} />

            <OverviewFooter appId={app.id} />
          </div>
        )}
      </QueryState>
    </div>
  );
}
