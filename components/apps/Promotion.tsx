"use client";

// Promote what staging runs to production — the SAME release (image), never a
// rebuild (PLAN_11 §22). One hook decides whether there is anything to promote,
// and the strip on the overview and the item in the Deployments menu both call
// it, so the two can never disagree about what "promote" would ship.
//
// The server applies every guard the Deploy button has: production's name typed
// back, the environment's approval gate (an approved request deploys the
// release's own build), and object access. A revoked release is refused there.

import { ArrowUpRight, GitCommit, Loader2, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusDot, confirmEnvironmentAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { ShipVerdictCard } from "@/components/ci/ShipVerdictCard";
import { useOpenAttempt } from "@/components/apps/useOpenAttempt";
import { isInFlight } from "@/components/apps/DeployTimeline";
import {
  useAppCommitDiff,
  useAppTimeline,
  useApplication,
  useApplicationDeployments,
  useDeployApplication,
} from "@/hooks/api/useApplications";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import { liveByEnvironment } from "@/lib/app-live";

export interface PromotionCandidate {
  from: AppEnvironment;
  to: AppEnvironment;
  /** what `from` serves now — carries the release to promote */
  source: Deployment & { releaseId: string };
  /** what `to` serves now, if anything */
  current: Deployment | null;
}

/**
 * The environment a promotion reads from: staging when the app has one, else
 * the nearest non-production environment that runs a release.
 */
function pickCandidate(environments: AppEnvironment[], deployments: Deployment[]): PromotionCandidate | null {
  const to = environments.find((e) => e.slot === "production");
  if (!to) return null;
  const live = liveByEnvironment(deployments);
  const sources = [...environments]
    .filter((e) => e.slot !== "production")
    .sort((a, b) => Number(b.slot === "staging") - Number(a.slot === "staging") || b.order - a.order);
  const current = live.get(to.slot) ?? null;
  for (const from of sources) {
    const source = live.get(from.slot);
    if (!source?.releaseId) continue;
    // already serving it (same release, or the same commit from another build)
    if (current && (current.releaseId === source.releaseId || (source.commitSha && current.commitSha === source.commitSha)))
      return null;
    return { from, to, source: source as Deployment & { releaseId: string }, current };
  }
  return null;
}

const SLOT_RANK: Record<string, number> = { dev: 0, staging: 1, production: 2 };

/** The app's environments in promotion order: dev → staging → production, then each one's own `order`. */
export function promotionOrder(environments: AppEnvironment[]): AppEnvironment[] {
  return [...environments].sort(
    (a, b) => (SLOT_RANK[a.slot] ?? 1) - (SLOT_RANK[b.slot] ?? 1) || a.order - b.order,
  );
}

/** Where a release in `env` is promoted to: the next environment in promotion order, or null at the end. */
export function nextEnvironment(environments: AppEnvironment[], env: AppEnvironment): AppEnvironment | null {
  const ordered = promotionOrder(environments);
  const i = ordered.findIndex((e) => e.id === env.id);
  return i >= 0 ? (ordered[i + 1] ?? null) : null;
}

/** `to` already runs what `source` would ship — the same release, or the same commit from another build. */
export function alreadyServes(current: Deployment | null, source: Deployment): boolean {
  return !!current && (current.releaseId === source.releaseId || (!!source.commitSha && current.commitSha === source.commitSha));
}

/**
 * The one way to promote: confirm (production asks for its name typed back), then
 * deploy the source's RELEASE to the target. The overview strip, the Deployments
 * menu and the environment lanes all call this.
 */
export function usePromoteAction(appId: string) {
  const phase = useAppTimeline(appId).data?.phase ?? "pending";
  const deployM = useDeployApplication();
  const openAttempt = useOpenAttempt(appId);
  // a deploy already running anywhere on the app waits for that one
  const busy = deployM.isPending || isInFlight(phase);

  const promote = async (candidate: PromotionCandidate) => {
    const { from, to, source } = candidate;
    const confirmEnvironment = await confirmEnvironmentAction(to, {
      title: `Promote ${source.version} to ${to.name}?`,
      description: candidate.current
        ? `Deploys the exact image ${from.name} is running — nothing is built again — and replaces ${candidate.current.version} on ${to.name}.`
        : `Deploys the exact image ${from.name} is running — nothing is built again. Nothing is live on ${to.name} yet.`,
      details: <PromoteSummary appId={appId} candidate={candidate} />,
      confirmLabel: "Promote",
    });
    if (confirmEnvironment === null) return;
    deployM.mutate(
      {
        id: appId,
        body: {
          environmentId: to.id,
          releaseId: source.releaseId,
          ...(confirmEnvironment ? { confirmEnvironment } : {}),
        },
      },
      {
        onSuccess: (result) => {
          if (result.phase === "awaiting_approval")
            toast.info(`Sent for approval — ${to.name} deploys ${source.version} once it is approved`);
          else toast.success(`Promoting ${source.version} from ${from.name} to ${to.name}`);
          openAttempt(result);
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Promotion failed to start"),
      },
    );
  };

  return { promote, busy, pending: deployM.isPending };
}

export function usePromotion(appId: string) {
  const app = useApplication(appId).data;
  const deployments = useApplicationDeployments(appId, 25).data?.items ?? [];
  const candidate = app ? pickCandidate(app.environments ?? [], deployments) : null;
  const action = usePromoteAction(appId);
  const promote = async () => {
    if (candidate) await action.promote(candidate);
  };
  return { candidate, promote, busy: action.busy, pending: action.pending };
}

/** The dialog body: what ships, what it adds over production, and whether it is safe. */
function PromoteSummary({ appId, candidate }: { appId: string; candidate: PromotionCandidate }) {
  const { source, current } = candidate;
  const diff = useAppCommitDiff(appId, source.commitSha || null, current?.commitSha || null);
  const files = diff.data?.files ?? [];
  const shown = files.slice(0, 6);
  return (
    <>
      {current && (
        <div className="rounded-md border border-border bg-elev-2 px-3 py-2 text-xs">
          {diff.isLoading ? (
            <span className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Reading what changed…
            </span>
          ) : diff.error ? (
            <span className="text-muted-foreground">Could not read the changes from the repository.</span>
          ) : (
            <>
              <div className="text-foreground">
                {diff.data?.commits != null
                  ? `${diff.data.commits} commit${diff.data.commits === 1 ? "" : "s"}, `
                  : ""}
                {files.length}
                {diff.data?.truncated ? "+" : ""} file{files.length === 1 ? "" : "s"} changed since {current.version}
              </div>
              {shown.map((f) => (
                <div key={f.path} className="truncate font-mono text-[11px] text-muted-foreground">
                  {f.path}
                </div>
              ))}
              {files.length > shown.length && (
                <div className="text-[11px] text-fg-subtle">and {files.length - shown.length} more</div>
              )}
              {diff.data?.url && (
                <a
                  href={diff.data.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  Open the full comparison <ArrowUpRight className="size-3" />
                </a>
              )}
            </>
          )}
        </div>
      )}
      {source.run?.id && <ShipVerdictCard runId={source.run.id} />}
    </>
  );
}

/** Overview strip — shown only while staging runs something production does not. */
export function PromoteStrip({ appId }: { appId: string }) {
  const { candidate, promote, busy, pending } = usePromotion(appId);
  if (!candidate) return null;
  const { from, to, source, current } = candidate;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5 text-[13px] shadow-xs">
      <div className="flex min-w-0 items-center gap-2">
        <StatusDot status="info" />
        <span className="min-w-0 text-foreground">
          {from.name} runs <span className="font-medium tabular-nums">{source.version}</span>
          {current ? (
            <span className="text-muted-foreground">
              {" "}
              — {to.name} is still on <span className="tabular-nums">{current.version}</span>
            </span>
          ) : (
            <span className="text-muted-foreground"> — nothing is live on {to.name} yet</span>
          )}
        </span>
        {source.commitMessage && (
          <span className="hidden min-w-0 items-center gap-1 truncate text-xs text-muted-foreground md:inline-flex">
            <GitCommit className="size-3.5 shrink-0" />
            <span className="truncate">{source.commitMessage.split("\n")[0]}</span>
          </span>
        )}
      </div>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void promote()}>
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
        Promote to {to.name}
      </Button>
    </div>
  );
}
