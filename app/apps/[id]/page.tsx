"use client";

// PLAN_6 A0 — application overview. The §32 default disclosure: what it is, where
// it deploys, what happened last. The deep tools (pipeline runs, deploy targets,
// k8s) are one click away under Advanced, never rebuilt here.

import { use, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Boxes,
  CircleSlash,
  GitBranch,
  Loader2,
  Rocket,
  ScrollText,
  Settings2,
  TriangleAlert,
  Zap,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { AppTabs } from "@/components/apps/AppTabs";
import { BranchPicker, DEFAULT_BRANCH } from "@/components/apps/BranchPicker";
import { ApprovalBanner } from "@/components/apps/ApprovalBanner";
import { LatestChanges } from "@/components/apps/LatestChanges";
import { DeployTimeline, PhaseBadge, isInFlight } from "@/components/apps/DeployTimeline";
import { FailureCard } from "@/components/apps/FailureCard";
import {
  useAppApprovals,
  useAppFailure,
  useAppTimeline,
  useAppTimelineStream,
  useApplication,
  useApplicationDeployments,
  useDeployApplication,
} from "@/hooks/api/useApplications";
import type { AppStatus } from "@/lib/api/endpoints/applications";
import type { DeploymentStatus } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const STATUS_META: Record<AppStatus, { dot: string; label: string; text: string }> = {
  healthy: { dot: "bg-emerald-500", label: "Running", text: "text-emerald-500" },
  deploying: { dot: "bg-amber-500 animate-pulse", label: "Deploying", text: "text-amber-500" },
  failed: { dot: "bg-destructive", label: "Failed", text: "text-destructive" },
  never_deployed: { dot: "bg-muted-foreground/40", label: "Not deployed", text: "text-muted-foreground" },
};

const DEPLOY_BADGE: Record<DeploymentStatus, string> = {
  healthy: "border-emerald-500 text-emerald-500",
  in_progress: "border-amber-500 text-amber-500",
  pending: "border-amber-500 text-amber-500",
  unhealthy: "border-destructive text-destructive",
  failed: "border-destructive text-destructive",
  rolled_back: "border-muted-foreground text-muted-foreground",
};

export default function ApplicationOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [environmentId, setEnvironmentId] = useState<string | undefined>(undefined);
  // A2 — which branch Deploy builds. DEFAULT_BRANCH sends no `branch` at all,
  // which is what makes the server's own default (the project's default branch)
  // reachable from the picker instead of being shadowed by it.
  const [branch, setBranch] = useState<string>(DEFAULT_BRANCH);
  const appQuery = useApplication(id);
  const deploymentsQuery = useApplicationDeployments(id, 10);
  const timelineQuery = useAppTimeline(id);
  const deployM = useDeployApplication();
  // live: events land on `app:<id>` and are pushed into the cached timeline
  useAppTimelineStream(id);
  // A3: the newest explanation, if the app is currently broken
  const failureQuery = useAppFailure(id, "latest");
  // A7: a gated environment answers Deploy with a request, not a deployment
  const approvalsQuery = useAppApprovals(id, 10);

  const app = appQuery.data;
  const status = STATUS_META[app?.status ?? "never_deployed"];
  const deployments = deploymentsQuery.data?.items ?? [];
  const timeline = timelineQuery.data;
  const phase = timeline?.phase ?? "pending";
  const busy = deployM.isPending || isInFlight(phase);
  // only surface the explanation while the app is actually broken — a solved
  // failure belongs in the history, not at the top of a healthy app
  const failure =
    app?.status === "failed" || phase === "failed" ? (failureQuery.data?.failure ?? null) : null;

  // §16 — Deploy provisions against the environment's deploy target, so an app
  // whose production environment has none can only fail. Saying so here beats a
  // `target_required` toast on a button that looked ready.
  const environments = app?.environments ?? [];
  const deployEnvironment = environments.find((e) => e.slot === "production") ?? environments[0] ?? null;
  const needsTarget = !!app && !app.serviceId && !!deployEnvironment && !deployEnvironment.targetId;

  // no argument = the app's production environment, which is the whole point of
  // the button; an explicit id deploys one environment from its own row
  const deploy = (envId?: string, sha?: string) => {
    setEnvironmentId(envId);
    // a commit deploys itself: sending a branch beside a sha would only mislabel
    // the build when the two disagree
    const ref = sha ? { sha } : branch !== DEFAULT_BRANCH ? { branch } : {};
    deployM.mutate(
      { id, body: { ...(envId ? { environmentId: envId } : {}), ...ref } },
      {
        onSuccess: (result) =>
          // A7 — a gated environment turns this into a request; saying "Deploy
          // started" there would be a lie the banner immediately contradicts
          result.phase === "awaiting_approval"
            ? toast.info("Sent for approval — approve it below to release")
            : toast.success("Deploy started"),
        onError: (err) => toast.error(err instanceof Error ? err.message : "Deploy failed to start"),
      },
    );
  };

  return (
    <div className="p-6 space-y-6">
      <Link
        href="/apps"
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Applications
      </Link>

      <AppTabs appId={id} />

      <QueryState
        isLoading={appQuery.isLoading}
        isError={appQuery.isError}
        error={appQuery.error}
        onRetry={() => appQuery.refetch()}
      >
        {app && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-3">
                  <h1 className="text-2xl font-semibold tracking-tight">{app.name}</h1>
                  <span className="inline-flex items-center gap-2">
                    <span className={cn("h-2 w-2 rounded-full", status.dot)} />
                    <span className={cn("text-xs", status.text)}>{status.label}</span>
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {app.repo?.repo ?? app.description ?? app.slug}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="capitalize">
                  {app.kind}
                </Badge>
                {/* PLAN_9 N7 — scoped to this application: the drawer reads its
                    failures, timeline and build log itself */}
                <ExplainWithAssistant
                  scope={{ kind: "application", id: app.id, label: app.name }}
                  seed={app.status === "failed" ? "Why did the last deploy fail?" : undefined}
                />
                <Button variant="outline" size="sm" render={<Link href={`/apps/${app.id}/logs`} />}>
                  <ScrollText className="h-3.5 w-3.5" />
                  Logs
                </Button>
                {app.projectId && (
                  <BranchPicker
                    projectId={app.projectId}
                    defaultBranch={app.repo?.defaultBranch}
                    value={branch}
                    onChange={setBranch}
                    disabled={busy}
                  />
                )}
                <Button size="sm" disabled={busy || needsTarget} onClick={() => deploy()}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
                  {app.status === "never_deployed" ? "Deploy" : "Redeploy"}
                </Button>
              </div>
            </div>

            {needsTarget && deployEnvironment && (
              <Card className="border-amber-500/40 bg-amber-500/5">
                <CardContent className="flex flex-wrap items-start justify-between gap-3 p-4">
                  <div className="flex items-start gap-2 text-xs">
                    <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span className="text-muted-foreground">
                      <span className="text-foreground">{deployEnvironment.name} has nowhere to run.</span>{" "}
                      Pick the cluster, host or platform this deploys onto — a deploy target — and Deploy
                      works from then on.
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    render={<Link href={`/apps/${app.id}/environment`} />}
                  >
                    Pick a deploy target
                  </Button>
                </CardContent>
              </Card>
            )}

            {/* A7 §11 — a release waiting on a person comes before everything */}
            <ApprovalBanner
              appId={app.id}
              approvals={approvalsQuery.data?.items ?? []}
              environments={app.environments}
            />

            {/* A3 §14 — when the last attempt failed, the explanation comes
                BEFORE the timeline. A beginner should read a sentence, not
                scroll a stack trace, and never have to find the log page. */}
            {failure && (
              <FailureCard appId={app.id} failure={failure} environments={app.environments} />
            )}

            {/* A2 §13 — what it is doing right now */}
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
                <div>
                  <CardTitle className="text-sm">Activity</CardTitle>
                  <CardDescription>Build, package and deploy, live</CardDescription>
                </div>
                <PhaseBadge phase={phase} />
              </CardHeader>
              <CardContent>
                <QueryState
                  isLoading={timelineQuery.isLoading}
                  isError={timelineQuery.isError}
                  error={timelineQuery.error}
                  className="py-8"
                >
                  <DeployTimeline
                    attempts={timeline?.attempts ?? []}
                    max={1}
                    emptyText="Press Deploy and this fills in as it happens."
                  />
                </QueryState>
                {(timeline?.attempts.length ?? 0) > 1 && (
                  <div className="pt-3">
                    <Link
                      href={`/apps/${app.id}/deployments`}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      See all deployments →
                    </Link>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Source + build config, as reviewed. A1 fills detection in; until
                then an app created by hand shows what it does not know yet. */}
            <div className="grid gap-4 md:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Source</CardTitle>
                  <CardDescription>
                    {app.projectId ? "Connected repository" : "No repository connected yet"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {app.repo ? (
                    <>
                      <div className="font-mono text-xs">{app.repo.repo}</div>
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <GitBranch className="h-3.5 w-3.5" />
                        {branch === DEFAULT_BRANCH ? app.repo.defaultBranch : branch}
                        {app.repo.framework && <span className="ml-2 font-mono">{app.repo.framework}</span>}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Connect a repository to build and deploy from source.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Last deployment</CardTitle>
                  <CardDescription>
                    {app.lastDeployedAt ? new Date(app.lastDeployedAt).toLocaleString() : "Never deployed"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <div className="font-mono text-xs">
                    {app.commitSha ? app.commitSha.slice(0, 7) : app.version ?? "—"}
                  </div>
                  {app.lastEnvironment && (
                    <div className="text-xs text-muted-foreground">to {app.lastEnvironment}</div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Build configuration</CardTitle>
                  <CardDescription>Used when this application is provisioned</CardDescription>
                </CardHeader>
                <CardContent className="space-y-1 text-xs">
                  <ConfigRow label="Build" value={app.config.buildCommand} />
                  <ConfigRow label="Start" value={app.config.startCommand} />
                  <ConfigRow label="Port" value={app.config.port ? String(app.config.port) : null} />
                  <ConfigRow label="Root" value={app.config.rootDir} />
                </CardContent>
              </Card>
            </div>

            {/* Environments */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Environments</CardTitle>
                <CardDescription>
                  Which branch deploys automatically. A manual Deploy uses the branch picked above
                  {branch === DEFAULT_BRANCH ? "" : ` — currently ${branch}`}.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {(app.environments ?? []).map((env) => (
                  <div
                    key={env.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-sm">{env.name}</span>
                      <Badge variant="outline" className="text-[10px] uppercase">
                        {env.slot}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <GitBranch className="h-3.5 w-3.5" />
                        {env.branchPattern}
                      </span>
                      {env.autoDeploy ? (
                        <span className="text-emerald-500">auto-deploy</span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <CircleSlash className="h-3 w-3" />
                          manual
                        </span>
                      )}
                      {env.requiresApproval && <span className="text-amber-500">needs approval</span>}
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={busy && environmentId === env.id}
                        onClick={() => deploy(env.id)}
                      >
                        Deploy
                      </Button>
                    </div>
                  </div>
                ))}
                {(app.environments ?? []).length === 0 && (
                  <p className="text-xs text-muted-foreground">No environments configured.</p>
                )}
              </CardContent>
            </Card>

            {/* A7 §12 — what changed, and whether it is live */}
            <LatestChanges
              appId={app.id}
              environmentId={app.environments?.find((e) => e.slot === "production")?.id}
              onDeploy={(sha) => deploy(undefined, sha)}
              deploying={busy}
            />

            {/* Recent deployments — read straight off the shipped deployments table */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Recent deployments</CardTitle>
                <CardDescription>
                  {app.serviceId ? "Newest first" : "Nothing deploys this application yet"}
                </CardDescription>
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
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3 text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <Badge variant="outline" className={DEPLOY_BADGE[d.status]}>
                            {d.status}
                          </Badge>
                          <span className="font-mono">{d.version}</span>
                          <span className="text-muted-foreground">{d.environment}</span>
                        </div>
                        <span className="text-muted-foreground">
                          {new Date(d.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </QueryState>
              </CardContent>
            </Card>

            {/* §32 — the dense tools stay reachable, one hop away, unchanged */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Advanced</CardTitle>
                <CardDescription>The full operator surfaces for this application</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!app.projectId}
                  render={<Link href={`/apps/${app.id}/pipeline`} />}
                >
                  <Zap className="h-3.5 w-3.5" />
                  Pipeline &amp; builds
                </Button>
                {/* PLAN_13 — the deploy service is this application's, so its editor
                    is this application's Environment tab and not a workspace page
                    listing everybody's services. */}
                <Button variant="outline" size="sm" render={<Link href={`/apps/${app.id}/environment`} />}>
                  <Rocket className="h-3.5 w-3.5" />
                  Where &amp; how it runs
                </Button>
                <Button variant="outline" size="sm" render={<Link href="/kubernetes" />}>
                  <Boxes className="h-3.5 w-3.5" />
                  Kubernetes
                </Button>
                <Button variant="outline" size="sm" render={<Link href="/infrastructure" />}>
                  <Settings2 className="h-3.5 w-3.5" />
                  Infrastructure
                </Button>
              </CardContent>
            </Card>
          </div>
        )}
      </QueryState>
    </div>
  );
}

function ConfigRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="truncate font-mono">{value || "—"}</span>
    </div>
  );
}
