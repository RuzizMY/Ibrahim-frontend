"use client";

// PLAN_6 A2/A6 — every attempt at shipping one application (§13, §22), as ONE
// list. A row is a deployment, or a build that never became one (it failed, or
// its branch deploys nowhere) — leaving those out would make a failed build
// invisible. A row opens the attempt's own page: commit, timeline, build, CI,
// logs. There is no separate timeline page and no separate builds list.
//
// Rollback calls the SHIPPED `POST /deployments/:id/rollback`, which creates a
// new deployment redeploying the previous version — there is no second path.

import { Suspense, use, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowUpFromLine, ChevronDown, ChevronRight, CircleStop, Eraser, FlaskConical, Hammer, Loader2, Rocket, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Frame, Meta, Notice, PageHeader, Pill, StatusPill, confirmEnvironmentAction, statusTone } from "@/components/ops";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { environmentFor } from "@/components/apps/ConfirmEnvironmentDialog";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { PhaseBadge, isInFlight } from "@/components/apps/DeployTimeline";
import { BuildBranchDialog, RunStatusBadge, timeAgo } from "@/components/apps/BuildRuns";
import { AppTabs } from "@/components/apps/AppTabs";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import { useOpenAttempt } from "@/components/apps/useOpenAttempt";
import { FailureNotice } from "@/components/apps/FailureNotice";
import {
  useAppFailures,
  useAppTimeline,
  useAppTimelineStream,
  useApplication,
  useApplicationDeployments,
  useLiveDeployment,
  useDeployApplication,
} from "@/hooks/api/useApplications";
import { useCancelDeployment, useRollbackDeployment } from "@/hooks/api/useDeployments";
import { useProjectRuns } from "@/hooks/api/usePipelines";
import type { PipelineRun } from "@/lib/api/endpoints/pipelines";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import type { AppEventPhase } from "@/lib/api/endpoints/applications";
import { liveByEnvironment, servedShas } from "@/lib/app-live";
import { useAppScope } from "@/lib/app-context";
import { LatestChanges } from "@/components/apps/LatestChanges";
import { BranchPicker, DEFAULT_BRANCH, isGlob } from "@/components/apps/BranchPicker";
import { usePromotion } from "@/components/apps/Promotion";
import { EnvironmentLanes } from "@/components/apps/EnvironmentLanes";
import { ReleaseList } from "@/components/apps/ReleaseList";
import { cn } from "@/lib/utils";
import { CommitLine, runCommit } from "@/components/apps/CommitLine";

export default function ApplicationDeploymentsPage({ params }: { params: Promise<{ id: string }> }) {
  // `?view=` is read with useSearchParams, which needs a Suspense boundary
  return (
    <Suspense>
      <DeploymentsPage params={params} />
    </Suspense>
  );
}

/** History = every attempt; Releases = every artifact. Both sit under the lanes. */
type View = "history" | "releases";

function DeploymentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const view: View = search.get("view") === "releases" ? "releases" : "history";
  const setView = (next: View) => {
    const q = new URLSearchParams(search.toString());
    if (next === "history") q.delete("view");
    else q.set("view", next);
    router.replace(q.size ? `${pathname}?${q}` : pathname, { scroll: false });
  };
  const [buildOpen, setBuildOpen] = useState(false);

  const appQuery = useApplication(id);
  const timelineQuery = useAppTimeline(id, { limit: 300 });
  const deploymentsQuery = useApplicationDeployments(id, 50);
  const deployM = useDeployApplication();
  const openAttempt = useOpenAttempt(id);
  const promotion = usePromotion(id);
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
  // at any age — the list is only the newest 50, and a quiet environment's live
  // deploy can be older than all of them
  const scopeLive = useLiveDeployment(id, scopeEnv, deployments).live;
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

  // Every action on this page that changes what an environment runs asks first.
  // Production asks for its name typed back; the server checks the same thing.
  async function deploy(pick: { sha?: string; branch?: string | null; noCache?: boolean } = {}) {
    if (!scopeEnv) return;
    const now = scopeLive ? ` (${scopeLive.version})` : "";
    const envBranch = scopeEnv.branchPattern && !isGlob(scopeEnv.branchPattern) ? scopeEnv.branchPattern : null;
    // "Deploy latest" asks WHICH branch inside the same confirm: the environment's
    // own by default, any other one when somebody needs to ship it here. The
    // picker writes into this variable; the dialog resolves after the last pick.
    let chosen = DEFAULT_BRANCH;
    const what = pick.sha
      ? `commit ${pick.sha.slice(0, 7)}${pick.branch ? ` on ${pick.branch}` : ""}`
      : "the latest commit on the branch below";
    const confirmEnvironment = await confirmEnvironmentAction(scopeEnv, {
      title: pick.noCache ? `Deploy to ${scopeEnv.name} without cache?` : `Deploy to ${scopeEnv.name}?`,
      description: pick.noCache
        ? `Builds ${what} from nothing — no saved layers, downloads or Next.js build cache — and replaces what ${scopeEnv.name} is running now${now}. Slower than a usual build; what it builds becomes the cache for the next one.`
        : `Builds ${what} and replaces what ${scopeEnv.name} is running now${now}.`,
      details:
        !pick.sha && app?.projectId ? (
          <DeployBranchField
            projectId={app.projectId}
            environmentName={scopeEnv.name}
            environmentBranch={envBranch ?? app.repo?.defaultBranch ?? null}
            ownsBranch={!!envBranch}
            onChange={(b) => (chosen = b)}
          />
        ) : undefined,
      confirmLabel: pick.noCache ? "Deploy without cache" : "Deploy",
    });
    if (!pick.sha && chosen !== DEFAULT_BRANCH) pick = { ...pick, branch: chosen };
    if (confirmEnvironment === null) return;
    deployM.mutate(
      {
        id,
        body: {
          environmentId: scopeEnv.id,
          ...(pick.sha ? { sha: pick.sha } : {}),
          ...(pick.branch ? { branch: pick.branch } : {}),
          ...(pick.noCache ? { noCache: true } : {}),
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

  async function rollback(d: Deployment) {
    const env = environmentFor(app?.environments, d.environment) ?? { name: d.environment, slot: d.environment };
    const confirmEnvironment = await confirmEnvironmentAction(env, {
      title: `Roll back ${env.name}?`,
      description: `Starts a new deployment of the last version that was healthy before ${d.version}. Nothing is deleted — the current version stays in the history.`,
      confirmLabel: "Roll back",
    });
    if (confirmEnvironment === null) return;
    rollbackM.mutate(
      { id: d.id, confirmEnvironment },
      {
        onSuccess: (started) => {
          toast.success("Rollback started");
          openAttempt({ deploymentId: started.id });
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Rollback failed"),
      },
    );
  }

  async function cancel(d: Deployment) {
    const env = environmentFor(app?.environments, d.environment);
    const ok = await confirmEnvironmentAction(env ?? { name: d.environment, slot: "" }, {
      title: `Cancel the deploy of ${d.version}?`,
      description: `Stops the rollout to ${d.environment}. Check the environment afterwards — roll back if it was left half-updated.`,
      confirmLabel: "Cancel deploy",
    });
    if (ok === null) return;
    cancelM.mutate(d.id, {
      onSuccess: () => toast.success(`Canceled ${d.version} → ${d.environment}`),
      onError: (err) => toast.error((err as Error).message),
    });
  }

  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={id} />

      <PageHeader
        title="Deployments"
        description="What runs where, what is waiting to ship, and every attempt and release behind it."
        empty={!deploymentsQuery.isLoading && deployments.length === 0}
        actions={
        <div className="flex flex-wrap items-center gap-2">
          <PhaseBadge phase={phase} />
          <div className="flex items-center">
            <Button
              size="sm"
              className="cta rounded-r-none"
              disabled={deployM.isPending || isInFlight(phase) || !scopeEnv}
              onClick={() => void deploy()}
            >
              {deployM.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
              Deploy{scopeEnv ? ` to ${scopeEnv.name}` : ""}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="More deploy actions"
                className="inline-flex h-7 items-center justify-center rounded-r-md border-l border-brand-foreground/25 bg-brand px-2 text-brand-foreground outline-none transition-colors hover:bg-brand/90 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronDown className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuItem
                  disabled={deployM.isPending || isInFlight(phase) || !scopeEnv}
                  onClick={() => void deploy()}
                >
                  <Rocket className="mr-2 size-4" />
                  Deploy latest to {scopeEnv?.name ?? "…"}
                </DropdownMenuItem>
                {app?.projectId && (
                  <DropdownMenuItem
                    disabled={deployM.isPending || isInFlight(phase) || !scopeEnv}
                    onClick={() => void deploy({ noCache: true })}
                  >
                    <Eraser className="mr-2 size-4" />
                    Deploy latest without cache…
                  </DropdownMenuItem>
                )}
                {app?.projectId && (
                  <DropdownMenuItem onClick={() => setBuildOpen(true)}>
                    <FlaskConical className="mr-2 size-4" />
                    Test a branch…
                  </DropdownMenuItem>
                )}
                {promotion.candidate && (
                  <DropdownMenuItem disabled={promotion.busy} onClick={() => void promotion.promote()}>
                    <ArrowUpFromLine className="mr-2 size-4" />
                    Promote {promotion.candidate.from.name} to {promotion.candidate.to.name}…
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={!scopeLive || isInFlight(phase)}
                  onClick={() => scopeLive && void rollback(scopeLive)}
                >
                  <Undo2 className="mr-2 size-4" />
                  {scopeLive ? `Roll back ${scopeEnv?.name ?? scopeLive.environment}…` : "Nothing live to roll back"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        }
      />

      {/* what each environment runs now, and the one move forward from it */}
      {app && (
        <EnvironmentLanes
          appId={id}
          projectId={app.projectId}
          environments={app.environments ?? []}
          listed={deployments}
          selectedId={scopeEnv?.id}
          onRollback={(d) => void rollback(d)}
        />
      )}

      {latestFailure && (
        <FailureNotice appId={id} failure={latestFailure} environments={app?.environments} />
      )}

      {/* A7 §12 — commits on the environment's branch, each deployable on its own
          (moved here from the overview: picking a commit is a deploy decision) */}
      {app && (
        <LatestChanges
          appId={id}
          environmentId={scopeEnv?.id}
          environments={app.environments}
          live={scopeLive}
          showServing={false}
          served={servedShas(deployments, scopeEnv)}
          onDeploy={(sha, shaBranch) => void deploy({ sha, branch: shaBranch })}
          deploying={deployM.isPending || isInFlight(phase)}
        />
      )}

      {/* History · Releases — one list of what happened, one of what can be shipped again */}
      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Deployments view" className="flex overflow-hidden rounded-md border border-border">
          {(
            [
              ["history", "History"],
              ["releases", "Releases"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn(
                "px-3 py-1.5 text-xs transition-colors",
                view === v ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-fg-subtle">
          {view === "history"
            ? "Every attempt to ship, newest first — open one for its build, timeline and logs."
            : "Every build's artifact — tests, scans, signature — to deploy again exactly as built, or revoke."}
        </p>
      </div>

      {view === "releases" ? (
        <ReleaseList appId={id} />
      ) : (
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
                  // the newest failure is already said at the top of the page
                  why={row.d.id === latestFailure?.deploymentId ? null : (failureByDeployment.get(row.d.id)?.what ?? null)}
                  canceling={cancelM.isPending && cancelM.variables === row.d.id}
                  onCancel={() => void cancel(row.d)}
                  onRollback={() => void rollback(row.d)}
                />
              ) : (
                <BuildRow key={row.run.id} appId={id} run={row.run} />
              ),
            )}
          </ul>
        </QueryState>
      </Frame>
      )}

      {/* §2.7 — the same disclosure pattern as Scaling: the simple list above,
          and the rows it is a rendering OF underneath. Nothing new is fetched. */}
      {view === "history" && current && (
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
            <button type="button" onClick={() => setView("releases")} className="text-xs text-primary hover:underline">
              Releases for this application
            </button>
          )}
        </AdvancedSection>
      )}

      {app?.projectId && (
        <BuildBranchDialog
          projectId={app.projectId}
          defaultBranch={app.repo?.defaultBranch}
          environments={app.environments}
          open={buildOpen}
          onOpenChange={setBuildOpen}
          onStarted={(run) => openAttempt({ runId: run.id })}
        />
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
    <li className={cn(rowClass, isCurrent && "bg-elev-2")} aria-current={isCurrent ? "true" : undefined}>
      {/* the one green mark in this list: what users of this environment get now */}
      {isCurrent && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-ok" />}
      <RowLink href={`/apps/${appId}/deployments/${d.id}`} label={`Open deployment ${d.version} to ${d.environment}`} />
      {/* a healthy deployment a newer one replaced is history, not "healthy" in green */}
      {isCurrent ? (
        <StatusPill status="ok" className="w-[84px] shrink-0 justify-center" title={`What ${d.environment} serves right now`}>
          live
        </StatusPill>
      ) : d.status === "healthy" ? (
        <Pill
          className="w-[84px] shrink-0 justify-center"
          title={`Went live, then a newer deployment to ${d.environment} replaced it`}
        >
          replaced
        </Pill>
      ) : (
        <StatusPill status={statusTone(d.status)} className="w-[84px] shrink-0 justify-center">
          {d.status.replace("_", " ")}
        </StatusPill>
      )}
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 flex-wrap items-center gap-2">
          <Rocket className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate text-sm font-medium tabular-nums text-foreground">{d.version}</span>
          <span className="text-muted-foreground">→ {d.environment}</span>
          {/* the step it is on, only while it is still going — once it ends, the
              status column already says how */}
          {inFlight && <PhaseBadge phase={(d as Deployment & { phase: AppEventPhase }).phase} />}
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

/**
 * The branch "Deploy latest" builds, asked inside the deploy confirm. Defaults to
 * the environment's own branch (sending none, so the server's fallback applies);
 * another branch ships here once and leaves the environment's setting alone.
 */
function DeployBranchField({
  projectId,
  environmentName,
  environmentBranch,
  ownsBranch,
  onChange,
}: {
  projectId: string;
  environmentName: string;
  environmentBranch: string | null;
  /** false when the environment names a pattern and the repository default stands in */
  ownsBranch: boolean;
  onChange: (branch: string) => void;
}) {
  const [branch, setBranch] = useState(DEFAULT_BRANCH);
  const other = branch !== DEFAULT_BRANCH && branch !== environmentBranch;
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Branch</p>
      <BranchPicker
        projectId={projectId}
        defaultBranch={environmentBranch}
        defaultSuffix={ownsBranch ? environmentName : "default"}
        value={branch}
        onChange={(next) => {
          setBranch(next);
          onChange(next);
        }}
        className="h-8 w-full justify-start text-xs [&>[data-slot=select-value]]:flex-1 [&>[data-slot=select-value]]:text-left"
      />
      {other && (
        <Notice tone="warn">
          {environmentName} normally deploys {environmentBranch ?? "its own branch"}. This ships {branch} once and
          leaves that setting alone — the next deploy of {environmentBranch ?? "its branch"} replaces it.
        </Notice>
      )}
    </div>
  );
}
