"use client";

// PLAN_11 §21/§22 — the release list, as the Deployments page's "Releases" view.
//
// A Deployment is a thing that HAPPENED; a Release is a thing that CAN happen
// again: every immutable artifact this app's builds produced, what tests and
// scans said about it, where it runs now, and the controls only a release has —
// deploy that exact artifact to any environment (never rebuilt), or revoke it.
//
// Nothing here mints a version string. Deploying sends a `releaseId` through
// `POST /applications/:id/deploy`, the same route and the same confirmation
// (production asks for its name typed back) as every other deploy.

import { useState } from "react";
import Link from "next/link";
import { Ban, Container, GitCommitHorizontal, Loader2, Package, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Frame, Meta, Pill, StatusPill, confirmEnvironmentAction } from "@/components/ops";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { TestSummaryBadge } from "@/components/apps/TestSummary";
import { ScanSummaryBadge, worstSeverity } from "@/components/apps/ScanSummary";
import { useOpenAttempt } from "@/components/apps/useOpenAttempt";
import { nextEnvironment, promotionOrder } from "@/components/apps/Promotion";
import { useApplication, useDeployApplication } from "@/hooks/api/useApplications";
import { useReleases, useRevokeRelease } from "@/hooks/api/usePipelines";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";
import type { Release } from "@/lib/api/endpoints/pipelines";
import { cn } from "@/lib/utils";

export function ReleaseList({ appId }: { appId: string }) {
  const [promoting, setPromoting] = useState<Release | null>(null);
  const [revoking, setRevoking] = useState<Release | null>(null);
  const [targetId, setTargetId] = useState<string>("");

  const app = useApplication(appId).data;
  const releasesQuery = useReleases(app?.projectId ? { projectId: app.projectId, limit: 50 } : undefined);
  const deployM = useDeployApplication();
  const openAttempt = useOpenAttempt(appId);
  const revokeM = useRevokeRelease();

  const releases = releasesQuery.data?.items ?? [];
  const environments = promotionOrder(app?.environments ?? []);
  const envOf = (slot: string) => environments.find((e) => e.slot === slot || e.name === slot);
  // which release each environment runs NOW — the server's newest healthy
  // deployment per environment (any age), carrying the release it deployed
  const servedBy = new Map<string, AppEnvironment[]>();
  for (const e of app?.liveEnvironments ?? []) {
    const env = envOf(e.environment);
    if (!e.releaseId || !env) continue;
    servedBy.set(e.releaseId, [...(servedBy.get(e.releaseId) ?? []), env]);
  }

  // the suggested target: the environment after the furthest one already running
  // it (dev → staging → production); the first environment when it runs nowhere
  const suggestFor = (release: Release): AppEnvironment | null => {
    const running = servedBy.get(release.id) ?? [];
    const furthest = [...running].sort((a, b) => environments.indexOf(b) - environments.indexOf(a))[0];
    return furthest ? (nextEnvironment(environments, furthest) ?? furthest) : (environments[0] ?? null);
  };

  const deploy = async () => {
    const release = promoting;
    const target = environments.find((e) => e.id === targetId);
    if (!release || !target) return;
    setPromoting(null);
    const confirmEnvironment = await confirmEnvironmentAction(target, {
      title: `Deploy release #${release.number} to ${target.name}?`,
      description: `Deploys ${release.imageRef ?? release.version} exactly as it was built — nothing is compiled again — and replaces what ${target.name} runs now.`,
      confirmLabel: "Deploy",
    });
    if (confirmEnvironment === null) return;
    deployM.mutate(
      {
        id: appId,
        body: { environmentId: target.id, releaseId: release.id, ...(confirmEnvironment ? { confirmEnvironment } : {}) },
      },
      {
        onSuccess: (result) => {
          if (result.phase === "awaiting_approval")
            toast.info(`Sent for approval — ${target.name} deploys release #${release.number} once it is approved`);
          else toast.success(`Release #${release.number} deploying to ${target.name}`);
          openAttempt(result);
        },
        onError: (err: unknown) => toast.error(err instanceof Error ? err.message : "Could not start the deploy"),
      },
    );
  };

  if (!app?.projectId) {
    return (
      <Frame crumbs={["Releases"]}>
        <EmptyState
          icon={<Package />}
          title="This application has no repository"
          description="Releases come from builds. An application deployed from a container image you push yourself has no build to produce one."
        />
      </Frame>
    );
  }

  return (
    <>
      <Frame
        crumbs={["Releases"]}
        description="Every successful build makes one. Deploying a release ships that exact image again — it is never rebuilt."
        empty={!releasesQuery.isLoading && !releasesQuery.isError && releases.length === 0}
        right={
          <Meta parts={[releases.length > 0 ? `${releases.length} releases` : null, "newest first", "immutable once created"]} />
        }
      >
        <QueryState
          isLoading={releasesQuery.isLoading}
          isError={releasesQuery.isError}
          error={releasesQuery.error}
          isEmpty={releases.length === 0}
          emptyIcon={Package}
          emptyTitle="No releases yet"
          emptyText="The next successful build will create one."
          className="py-8"
        >
          <ul className="-mx-1">
            {releases.map((release) => (
              <ReleaseRow
                key={release.id}
                appId={appId}
                release={release}
                servedIn={(servedBy.get(release.id) ?? []).map((e) => e.name)}
                canPromote={environments.length > 0}
                onPromote={() => {
                  setTargetId(suggestFor(release)?.id ?? "");
                  setPromoting(release);
                }}
                onRevoke={() => setRevoking(release)}
              />
            ))}
          </ul>
        </QueryState>
      </Frame>

      <Dialog open={Boolean(promoting)} onOpenChange={(open) => !open && setPromoting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deploy release #{promoting?.number}</DialogTitle>
            <DialogDescription>
              {promoting?.imageRef
                ? `Deploys ${promoting.imageRef} as it was built. Nothing is compiled again.`
                : "Deploys this release as it was built. Nothing is compiled again."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-elev-2 p-3">
              <span className="text-fg-subtle">Version</span>
              <span className="tabular-nums text-foreground">{promoting?.version}</span>
            </div>
            {promoting?.testSummary && (
              <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-elev-2 p-3">
                <span className="text-fg-subtle">Tests</span>
                <TestSummaryBadge summary={promoting.testSummary} />
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-fg-subtle">Environment</label>
              <Select value={targetId} onValueChange={(v) => setTargetId(v ?? "")}>
                <SelectTrigger>
                  <SelectValue placeholder="Pick an environment" />
                </SelectTrigger>
                <SelectContent>
                  {environments.map((env) => (
                    <SelectItem key={env.id} value={env.id}>
                      {env.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setPromoting(null)}>
              Cancel
            </Button>
            <Button size="sm" disabled={deployM.isPending || !targetId} onClick={() => void deploy()}>
              {deployM.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
              Deploy
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revoke — marks it undeployable; does not touch anything running */}
      <Dialog open={Boolean(revoking)} onOpenChange={(open) => !open && setRevoking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke release #{revoking?.number}?</DialogTitle>
            <DialogDescription>
              It stops being deployable from here on. Anything already running on it keeps running, and the
              image itself is untouched.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setRevoking(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={revokeM.isPending}
              onClick={() =>
                revoking &&
                revokeM.mutate(
                  { id: revoking.id },
                  {
                    onSuccess: () => {
                      toast.success(`Release #${revoking.number} revoked`);
                      setRevoking(null);
                    },
                    onError: (err: unknown) =>
                      toast.error(err instanceof Error ? err.message : "Could not revoke the release"),
                  },
                )
              }
            >
              {revokeM.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Ban className="size-3.5" />}
              Revoke
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ReleaseRow({
  appId,
  release,
  servedIn,
  canPromote,
  onPromote,
  onRevoke,
}: {
  appId: string;
  release: Release;
  /** environment names running this release right now */
  servedIn: string[];
  canPromote: boolean;
  onPromote: () => void;
  onRevoke: () => void;
}) {
  const revoked = release.status === "revoked";
  // PLAN_11 R2 §12 — a release carrying criticals is visually distinct in the
  // list, not only once someone opens it. Deploying it stays possible; being
  // unable to see it at a glance is the part that was wrong.
  const critical = !revoked && (release.scanSummary?.critical ?? 0) > 0;
  const live = servedIn.length > 0;
  return (
    <li
      aria-current={live ? "true" : undefined}
      className={cn(
        "relative flex flex-wrap items-start gap-3 rounded-md border-b border-border py-3 pr-2 pl-3 text-xs transition-colors duration-200 last:border-b-0 hover:bg-elev-3",
        live && "border-transparent bg-elev-2",
        revoked && !live && "opacity-60",
      )}
    >
      {/* green means running somewhere now — never merely "deployable" */}
      {live && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-ok" />}
      {revoked ? (
        <StatusPill status="error" className="mt-0.5 w-[74px] shrink-0 justify-center">
          revoked
        </StatusPill>
      ) : live ? (
        <StatusPill status="ok" className="mt-0.5 w-[74px] shrink-0 justify-center">
          live
        </StatusPill>
      ) : (
        <Pill className="mt-0.5 w-[74px] shrink-0 justify-center" title="Can be deployed — not running anywhere now">
          available
        </Pill>
      )}

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums text-fg-subtle">#{release.number}</span>
          <span className="tabular-nums text-[13px] font-medium text-foreground">{release.version}</span>
          {release.testSummary && <TestSummaryBadge summary={release.testSummary} />}
          {release.scanSummary && <ScanSummaryBadge summary={release.scanSummary} />}
          {release.signature && <Pill title="The image digest was signed at build time">signed</Pill>}
          {live && (
            <span className={cn("text-[11px]", revoked ? "text-warn" : "text-foreground")}>
              {revoked ? "still running in " : "running in "}
              {servedIn.join(" · ")}
            </span>
          )}
        </div>

        {critical && (
          <p className="tabular-nums text-[11px] text-error">
            {release.scanSummary!.critical} critical finding
            {release.scanSummary!.critical === 1 ? "" : "s"} at build time
            {worstSeverity(release.scanSummary!) === "critical" ? " — review before promoting" : ""}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-fg-subtle">
          {release.shortSha && (
            <span className="inline-flex items-center gap-1">
              <GitCommitHorizontal className="size-3" />
              <span className="tabular-nums text-muted-foreground">{release.shortSha}</span>
              {release.branch && <span>on {release.branch}</span>}
            </span>
          )}
          <Link href={`/apps/${appId}/deployments/${release.runId}`} className="hover:text-foreground hover:underline">
            from its build
          </Link>
          <span className="tabular-nums">{new Date(release.createdAt).toLocaleString()}</span>
        </div>

        {release.imageRef && (
          <div className="flex items-start gap-1.5 text-[11px] text-fg-subtle">
            <Container className="mt-0.5 size-3 shrink-0" />
            <span className="break-all tabular-nums">
              <span className="text-muted-foreground">{release.imageRef}</span>
              {release.imageDigest && (
                // the digest is the artifact's real identity; the tag is a name
                <span> @ {release.imageDigest.slice(0, 19)}…</span>
              )}
            </span>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {!revoked && (
          <>
            <Button variant="outline" size="xs" disabled={!canPromote} onClick={onPromote}>
              <Rocket className="size-3" />
              Deploy
            </Button>
            <Button variant="ghost" size="icon-xs" aria-label="Revoke release" onClick={onRevoke}>
              <Ban className="size-3" />
            </Button>
          </>
        )}
      </div>
    </li>
  );
}
