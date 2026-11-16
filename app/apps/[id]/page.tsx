"use client";

// PLAN_6 A0 — application overview. The §32 default disclosure: what it is, where
// it deploys, what happened last. The deep tools (pipeline runs, deploy targets,
// k8s) are one click away under Advanced, never rebuilt here.
//
// docs/APPS.md — the overview opens on a DECISION (verdict, what needs attention,
// delivery confidence, runtime, next step, service map) for the environment the
// context bar names; deploy activity and history follow it, not the other way round.

import { use, useState } from "react";
import { OwnerChip } from "@/components/teams/OwnerChip";
import Link from "next/link";
import {
  ArrowLeft,
  Boxes,
  CircleSlash,
  GitBranch,
  Loader2,
  Pencil,
  Rocket,
  ScrollText,
  Settings2,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Eyebrow,
  Frame,
  Meta,
  PanelHeader,
  Pill,
  StatusDot,
  StatusPill,
  Widget,
  statusTone,
  type Status,
} from "@/components/ops";
import { useAuthStore } from "@/lib/auth-store";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { AppTabs } from "@/components/apps/AppTabs";
import { BranchPicker, DEFAULT_BRANCH, environmentForBranch, isGlob } from "@/components/apps/BranchPicker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CommitLine } from "@/components/apps/CommitLine";
import { ApprovalBanner } from "@/components/apps/ApprovalBanner";
import { LatestChanges } from "@/components/apps/LatestChanges";
import { DeployTimeline, PhaseBadge, isInFlight } from "@/components/apps/DeployTimeline";
import { FailureCard } from "@/components/apps/FailureCard";
import { AppDecision } from "@/components/apps/story/AppDecision";
import { AppStoryTimeline } from "@/components/apps/story/AppStoryTimeline";
import {
  useAppApprovals,
  useAppFailure,
  useAppTimeline,
  useAppTimelineStream,
  useApplication,
  useApplicationDeployments,
  useDeployApplication,
  useUpdateApplication,
} from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { AppConfig, AppStatus } from "@/lib/api/endpoints/applications";
import { AppDomainsCard } from "@/components/apps/AppDomainsCard";
import { StartCommandRow, imageStepMessage } from "@/components/apps/StartCommand";
import { liveByEnvironment } from "@/lib/app-live";
import { cn } from "@/lib/utils";

const STATUS_META: Record<AppStatus, { tone: Status; label: string }> = {
  healthy: { tone: "ok", label: "running" },
  deploying: { tone: "deploy", label: "deploying" },
  failed: { tone: "error", label: "failed" },
  never_deployed: { tone: "neutral", label: "not deployed" },
};

export default function ApplicationOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [environmentId, setEnvironmentId] = useState<string | undefined>(undefined);
  // A2 — which branch Deploy builds. DEFAULT_BRANCH sends no `branch` at all,
  // which is what makes the server's own default (the project's default branch)
  // reachable from the picker instead of being shadowed by it.
  const [branch, setBranch] = useState<string>(DEFAULT_BRANCH);
  // which environment the header's Deploy button ships to; production until picked,
  // and moved by the branch picker when an environment names the chosen branch
  const [deployEnvId, setDeployEnvId] = useState<string | undefined>(undefined);
  // which environment "Latest changes" lists and deploys into; production until picked
  const [changesEnvId, setChangesEnvId] = useState<string | undefined>(undefined);
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const appQuery = useApplication(id);
  const deploymentsQuery = useApplicationDeployments(id, 25);
  const timelineQuery = useAppTimeline(id);
  const deployM = useDeployApplication();
  // live: events land on `app:<id>` and are pushed into the cached timeline
  useAppTimelineStream(id);
  // A3: the newest explanation, if the app is currently broken
  const failureQuery = useAppFailure(id, "latest");
  // A7: a gated environment answers Deploy with a request, not a deployment
  const approvalsQuery = useAppApprovals(id, 10);

  const app = appQuery.data;
  const deployments = deploymentsQuery.data?.items ?? [];
  // what each environment is serving right now — not the newest attempt, which
  // may have failed and left the previous version running
  const live = liveByEnvironment(deployments);
  const liveProduction = live.get("production") ?? null;
  const latest = deployments[0] ?? null;
  const timeline = timelineQuery.data;
  const phase = timeline?.phase ?? "pending";
  // until the timeline lands, `phase` is a placeholder — show a spinner rather
  // than a status that flips once the real one arrives
  const settling = timelineQuery.isLoading;
  const busy = deployM.isPending || settling || isInFlight(phase);
  // the rollup lags the live timeline (it reads deployment rows, refetched only on
  // a terminal event), so an attempt in flight wins over a stale "failed"
  const status = STATUS_META[isInFlight(phase) ? "deploying" : (app?.status ?? "never_deployed")];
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
    environments.find((e) => e.id === deployEnvId) ??
    environments.find((e) => e.slot === "production") ??
    environments[0] ??
    null;
  // picking a branch an environment deploys (staging → Staging) moves the button
  // to that environment; a branch nobody names leaves the choice where it was
  const pickBranch = (next: string) => {
    setBranch(next);
    if (next === DEFAULT_BRANCH) return;
    const match = environmentForBranch(environments, next);
    if (match) setDeployEnvId(match.id);
  };
  // picking an environment builds ITS branch — a branch chosen for another
  // environment would otherwise ride along into this one
  const pickEnvironment = (next: string) => {
    setDeployEnvId(next);
    setBranch(DEFAULT_BRANCH);
  };
  // what Deploy builds when no branch is picked: the environment's own branch,
  // or the repository default when that is a glob (the server's same fallback)
  const envBranch =
    deployEnvironment && deployEnvironment.branchPattern && !isGlob(deployEnvironment.branchPattern)
      ? deployEnvironment.branchPattern
      : null;
  const deployBranch = envBranch ?? app?.repo?.defaultBranch ?? null;
  const needsTarget = !!app && !app.serviceId && !!deployEnvironment && !deployEnvironment.targetId;

  // no argument = the app's production environment, which is the whole point of
  // the button; an explicit id deploys one environment from its own row
  const deploy = (envId?: string, sha?: string, shaBranch?: string | null) => {
    setEnvironmentId(envId);
    // a commit deploys itself; its branch rides along only when it is the one
    // the commit was listed from, so the build is labelled with where it came from
    const ref = sha
      ? { sha, ...(shaBranch ? { branch: shaBranch } : {}) }
      : branch !== DEFAULT_BRANCH
        ? { branch }
        : {};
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

  const crumbRoot = workspace?.slug ?? "workspace";

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <Link
        href="/apps"
        className="inline-flex items-center gap-1.5 text-xs text-fg-subtle transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" />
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
          <div className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-4 pb-3">
              <div className="min-w-0">
                <Eyebrow>delivery · application</Eyebrow>
                <div className="mt-1.5 flex items-center gap-3">
                  <h1 className="truncate text-2xl font-semibold tracking-tight">{app.name}</h1>
                  {settling ? (
                    <Loader2 className="size-4 animate-spin text-fg-subtle" aria-label="Loading status" />
                  ) : (
                    <StatusPill status={status.tone}>{status.label}</StatusPill>
                  )}
                </div>
                <p className="mt-1 truncate text-[13px] text-muted-foreground">
                  {app.repo?.repo ?? app.description ?? app.slug}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Pill className="px-2 py-0 text-[11px]">{app.kind}</Pill>
                {/* docs/TEAMS.md §8 — the team responsible for this application */}
                <OwnerChip resourceType="application" resourceId={app.id} />
                {/* PLAN_9 N7 — scoped to this application: the drawer reads its
                    failures, timeline and build log itself */}
                <ExplainWithAssistant
                  scope={{ kind: "application", id: app.id, label: app.name }}
                  seed={app.status === "failed" ? "Why did the last deploy fail?" : undefined}
                />
                <Button variant="outline" size="sm" render={<Link href={`/apps/${app.id}/logs`} />}>
                  <ScrollText className="size-3.5" />
                  Logs
                </Button>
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
                {environments.length > 1 && deployEnvironment && (
                  <Select
                    value={deployEnvironment.id}
                    disabled={busy}
                    onValueChange={(v) => v && pickEnvironment(v)}
                  >
                    <SelectTrigger size="sm" className="h-8 w-auto min-w-32 text-xs" aria-label="Environment to deploy to">
                      <SelectValue>{deployEnvironment.name}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {environments.map((env) => (
                        <SelectItem key={env.id} value={env.id}>
                          {env.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {/* The one brand CTA on this screen. */}
                <Button
                  size="sm"
                  className="cta"
                  disabled={busy || needsTarget}
                  onClick={() => deploy(deployEnvironment?.id)}
                >
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
                  {live.has(deployEnvironment?.slot ?? "") ? "Redeploy" : "Deploy"}
                  {environments.length > 1 && deployEnvironment ? ` to ${deployEnvironment.name}` : ""}
                </Button>
              </div>
            </div>

            {needsTarget && deployEnvironment && (
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-elev-2 px-3.5 py-3">
                <div className="flex items-start gap-2.5 text-xs">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warn" />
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
              </div>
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

            {/* docs/APPS.md — the decision first: is it OK, what changed, what next */}
            <AppDecision appId={app.id} appName={app.name} />

            {/* A2 §13 — what it is doing right now */}
            <Frame
              crumbs={[crumbRoot, app.slug, "activity"]}
              right={
                settling ? (
                  <Loader2 className="size-3.5 animate-spin text-fg-subtle" aria-label="Loading phase" />
                ) : (
                  <PhaseBadge phase={phase} />
                )
              }
            >
              <PanelHeader title="Activity" meta="build, package and deploy, live" />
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
                <div className="pt-1">
                  <Link
                    href={`/apps/${app.id}/deployments`}
                    className="text-xs text-fg-subtle transition-colors hover:text-foreground"
                  >
                    See all deployments →
                  </Link>
                </div>
              )}
            </Frame>

            {/* docs/APPS.md — the latest of the unified timeline; the whole story is a tab away */}
            <AppStoryTimeline appId={app.id} limit={8} crumbs={[crumbRoot, app.slug, "what changed"]} />

            {/* Source + build config, as reviewed. A1 fills detection in; until
                then an app created by hand shows what it does not know yet. */}
            <div className="grid gap-3 md:grid-cols-3">
              <Widget
                title="Source"
                icon={<GitBranch />}
                meta={app.projectId ? "connected repository" : "no repository yet"}
              >
                {app.repo ? (
                  <div className="space-y-1.5">
                    <div className="truncate text-xs text-foreground">{app.repo.repo}</div>
                    <Meta
                      className="block truncate"
                      parts={[`${app.repo.defaultBranch} (default)`, app.repo.framework]}
                    />
                    <div className="flex items-center gap-1 text-[11px] text-fg-subtle">
                      <GitBranch className="size-3" />
                      {branch !== DEFAULT_BRANCH ? (
                        <>
                          next deploy builds <span className="truncate text-foreground">{branch}</span> (this deploy only)
                        </>
                      ) : (
                        deployBranch && (
                          <>
                            Deploy builds <span className="truncate text-foreground">{deployBranch}</span>
                          </>
                        )
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Connect a repository to build and deploy from source.
                  </p>
                )}
              </Widget>

              <Widget
                title="Live in production"
                icon={<Rocket />}
                meta={
                  liveProduction
                    ? new Date(liveProduction.finishedAt ?? liveProduction.createdAt).toLocaleString()
                    : "nothing live yet"
                }
              >
                <div className="space-y-1.5">
                  {liveProduction ? (
                    <div className="flex items-center gap-2">
                      <StatusDot status="ok" />
                      {liveProduction.commitSha ? (
                        <CommitLine
                          branch={liveProduction.branch}
                          sha={liveProduction.commitSha}
                          message={liveProduction.commitMessage}
                          className="text-xs"
                        />
                      ) : (
                        <span className="truncate tabular-nums text-xs text-foreground">{liveProduction.version}</span>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">No healthy production deployment in recent history.</p>
                  )}
                  {/* the newest attempt is a different thing from what is serving */}
                  {latest && latest.id !== liveProduction?.id && (
                    <div className="text-[11px] text-fg-subtle">
                      Latest attempt: <span className="tabular-nums">{latest.version}</span> to {latest.environment} —{" "}
                      {latest.status.replace(/_/g, " ")}
                    </div>
                  )}
                </div>
              </Widget>

              <Widget title="Build configuration" icon={<Settings2 />} meta="used at provisioning">
                <div className="space-y-1 text-xs">
                  <ConfigRow label="Build" value={app.config.buildCommand} code />
                  <StartCommandRow app={app} />
                  <PortRow appId={app.id} config={app.config} />
                  <ConfigRow label="Root" value={app.config.rootDir} />
                </div>
              </Widget>
            </div>

            {/* the address people reach it on — shown and changeable here, with
                DNS records and SSL one hop away on the Domains tab */}
            <AppDomainsCard appId={app.id} provisioned={!!app.serviceId} environments={environments} />

            {/* Environments */}
            <Frame
              crumbs={[crumbRoot, app.slug, "environments"]}
              right={<Meta parts={[`${(app.environments ?? []).length} environments`]} />}
            >
              <p className="text-xs text-muted-foreground">
                Which branch deploys where — change it on{" "}
                <Link href={`/apps/${app.id}/environment`} className="text-foreground hover:underline">
                  Environments
                </Link>
                . Picking a branch above deploys it once
                {branch === DEFAULT_BRANCH ? "" : ` — currently ${branch}`}.
              </p>
              <ul className="-mx-1">
                {(app.environments ?? []).map((env) => (
                  <li
                    key={env.id}
                    className="flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-b border-border px-1 py-2 last:border-b-0"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <StatusDot status={env.autoDeploy ? "ok" : "neutral"} />
                      <span className="truncate text-[13px] text-foreground">{env.name}</span>
                      <Pill className="px-2 py-0 text-[11px]">{env.slot}</Pill>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-fg-subtle">
                      <span className="inline-flex items-center gap-1.5">
                        <GitBranch className="size-3" />
                        {env.branchPattern}
                      </span>
                      {env.autoDeploy ? (
                        <span className="text-ok">auto-deploy</span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <CircleSlash className="size-3" />
                          manual
                        </span>
                      )}
                      {env.requiresApproval && <span className="text-warn">needs approval</span>}
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={busy && environmentId === env.id}
                        onClick={() => deploy(env.id)}
                      >
                        Deploy
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              {(app.environments ?? []).length === 0 && (
                <p className="text-xs text-fg-subtle">No environments configured.</p>
              )}
            </Frame>

            {/* A7 §12 — what changed, and whether it is live */}
            {(() => {
              const changesEnv =
                environments.find((e) => e.id === changesEnvId) ?? deployEnvironment ?? undefined;
              return (
                <LatestChanges
                  appId={app.id}
                  environmentId={changesEnv?.id}
                  environments={environments}
                  onEnvironmentChange={setChangesEnvId}
                  branch={branch !== DEFAULT_BRANCH ? branch : undefined}
                  liveSha={changesEnv ? live.get(changesEnv.slot)?.commitSha : undefined}
                  onDeploy={(sha, shaBranch) => deploy(changesEnv?.id, sha, shaBranch)}
                  deploying={busy}
                />
              );
            })()}

            {/* Recent deployments — read straight off the shipped deployments table */}
            <Frame
              crumbs={[crumbRoot, app.slug, "deployments"]}
              right={<Meta parts={[app.serviceId ? "newest first" : "nothing deploys this application yet"]} />}
            >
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
                  {deployments.slice(0, 10).map((d) => (
                    <li
                      key={d.id}
                      className="flex h-9 items-center gap-3 border-b border-border px-1 text-xs last:border-b-0"
                    >
                      <StatusPill status={statusTone(d.status)} className="w-[74px] justify-center">
                        {d.status.replace(/_/g, " ")}
                      </StatusPill>
                      <span className="shrink-0 text-fg-subtle">{d.environment}</span>
                      {d.commitSha || d.branch ? (
                        <CommitLine branch={d.branch} sha={d.commitSha} message={d.commitMessage} className="flex-1" />
                      ) : (
                        <span className="min-w-0 flex-1 truncate tabular-nums text-foreground">{d.version}</span>
                      )}
                      {live.get(d.environment)?.id === d.id && (
                        <StatusPill status="ok">live · {d.environment}</StatusPill>
                      )}
                      <span className="ml-auto shrink-0 whitespace-nowrap tabular-nums text-[11px] text-fg-subtle">
                        {new Date(d.createdAt).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </QueryState>
            </Frame>

            {/* §32 — the dense tools stay reachable, one hop away, unchanged */}
            <Widget title="Advanced" icon={<Settings2 />}>
              <p className="-mt-2 mb-3 text-[11px] text-fg-subtle">The full operator surfaces for this application</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!app.projectId}
                  render={<Link href={`/apps/${app.id}/pipeline`} />}
                >
                  <Zap className="size-3.5" />
                  Pipeline &amp; builds
                </Button>
                {/* PLAN_13 — the deploy service is this application's, so its editor
                    is this application's Environment tab and not a workspace page
                    listing everybody's services. */}
                <Button variant="outline" size="sm" render={<Link href={`/apps/${app.id}/environment`} />}>
                  <Rocket className="size-3.5" />
                  Where &amp; how it runs
                </Button>
                {/* docs/APPS.md — the runtime views are scoped to THIS app's workload,
                    not the module front page where it would have to be searched for */}
                <Button variant="outline" size="sm" render={<Link href={`/apps/${app.id}/kubernetes`} />}>
                  <Boxes className="size-3.5" />
                  Kubernetes
                </Button>
                <Button variant="outline" size="sm" render={<Link href={`/apps/${app.id}/relations`} />}>
                  <Settings2 className="size-3.5" />
                  Relationships
                </Button>
              </div>
            </Widget>
          </div>
        )}
      </QueryState>
    </div>
  );
}

/**
 * Safe to correct after the first deploy: the next deploy moves the readiness
 * check and the Service to it, and the save rewrites the generated image step's
 * EXPOSE. The build command is edited on the Pipeline tab.
 */
function PortRow({ appId, config }: { appId: string; config: AppConfig }) {
  const update = useUpdateApplication();
  const [draft, setDraft] = useState<string | null>(null);
  const stored = config.port ? String(config.port) : "";

  if (draft === null) {
    return (
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-fg-subtle">Port</span>
        <span className="flex items-center gap-1.5">
          <span className="tabular-nums text-foreground">{stored || "—"}</span>
          <button
            type="button"
            aria-label="Change port"
            className="text-fg-subtle hover:text-foreground"
            onClick={() => setDraft(stored)}
          >
            <Pencil className="size-3" />
          </button>
        </span>
      </div>
    );
  }

  const port = Number(draft);
  const valid = Number.isInteger(port) && port >= 1 && port <= 65535;
  const save = async () => {
    if (!valid) return;
    try {
      // config is replaced whole by the PATCH, so the rest rides along
      const res = await update.mutateAsync({ id: appId, body: { config: { ...config, port } } });
      const msg = imageStepMessage(res.imageStep);
      if (msg.ok) toast.success(`Port set to ${port}. ${msg.text}`);
      else toast.error(msg.text);
      setDraft(null);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the port");
    }
  };

  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-fg-subtle">Port</span>
      <span className="flex items-center gap-1.5">
        <Input
          autoFocus
          inputMode="numeric"
          value={draft}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
            if (e.key === "Escape") setDraft(null);
          }}
          className="h-6 w-20 px-1.5 text-xs tabular-nums"
        />
        <Button size="sm" className="h-6 px-2 text-xs" disabled={!valid || update.isPending} onClick={() => void save()}>
          Save
        </Button>
        <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setDraft(null)}>
          Cancel
        </Button>
      </span>
    </div>
  );
}

function ConfigRow({ label, value, code }: { label: string; value?: string | null; code?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-fg-subtle">{label}</span>
      <span className={cn("truncate text-foreground", code ? "text-[11px] tabular-nums" : "tabular-nums")}>
        {value || "—"}
      </span>
    </div>
  );
}
