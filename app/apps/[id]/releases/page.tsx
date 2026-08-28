"use client";

// PLAN_11 §21/§22 — Releases.
//
// A Deployment is a thing that HAPPENED; a Release is a thing that CAN happen
// again. This page is the second list: every immutable artifact this app's
// builds produced, what tests said about each one, and the one control that
// makes the distinction worth anything — promote the exact same release into
// another environment, without rebuilding it.
//
// Nothing here mints a version string. Promotion sends a `releaseId` and the
// server reads the version and commit off the release, so "the same artifact"
// is enforced rather than retyped.

import { use, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  CircleSlash,
  Container,
  GitCommitHorizontal,
  Loader2,
  Package,
  Rocket,
  ShieldCheck,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { AppTabs } from "@/components/apps/AppTabs";
import { TestSummaryBadge } from "@/components/apps/TestSummary";
import { ScanSummaryBadge, worstSeverity } from "@/components/apps/ScanSummary";
import { useApplication } from "@/hooks/api/useApplications";
import { useReleases, useRevokeRelease } from "@/hooks/api/usePipelines";
import { useTriggerDeploy } from "@/hooks/api/useDeployments";
import type { Release } from "@/lib/api/endpoints/pipelines";
import type { Environment } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const SLOT_LABEL: Record<string, string> = {
  dev: "Development",
  staging: "Staging",
  production: "Production",
};

export default function ApplicationReleasesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [promoting, setPromoting] = useState<Release | null>(null);
  const [revoking, setRevoking] = useState<Release | null>(null);
  const [target, setTarget] = useState<Environment>("production");

  const appQuery = useApplication(id);
  const app = appQuery.data;
  const releasesQuery = useReleases(app?.projectId ? { projectId: app.projectId, limit: 50 } : undefined);
  const deployM = useTriggerDeploy();
  const revokeM = useRevokeRelease();

  const releases = releasesQuery.data?.items ?? [];
  // slots this app actually has, so the picker never offers an environment that
  // has no target behind it
  const slots = (app?.environments ?? []).map((e) => e.slot as Environment);
  const environments: Environment[] = slots.length > 0 ? slots : ["staging", "production"];

  const promote = () => {
    if (!promoting || !app?.serviceId) return;
    deployM.mutate(
      { id: app.serviceId, environment: target, releaseId: promoting.id },
      {
        onSuccess: () => {
          toast.success(`Release #${promoting.number} deploying to ${SLOT_LABEL[target] ?? target}`);
          setPromoting(null);
        },
        onError: (err: unknown) =>
          toast.error(err instanceof Error ? err.message : "Could not start the deploy"),
      },
    );
  };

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

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Releases</h1>
        <p className="text-sm text-muted-foreground">
          Every successful build produces one. Promoting a release deploys that exact image again — it is never
          rebuilt for a second environment.
        </p>
      </div>

      {!app?.projectId ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <Package className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-medium">This application has no repository</p>
            <p className="text-xs text-muted-foreground">
              Releases come from builds. An application deployed from a container image you push yourself has
              no build to produce one.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Available releases</CardTitle>
            <CardDescription>Newest first — a release is immutable once created</CardDescription>
          </CardHeader>
          <CardContent>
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
              <div className="space-y-2">
                {releases.map((release) => (
                  <ReleaseRow
                    key={release.id}
                    appId={id}
                    release={release}
                    canPromote={Boolean(app?.serviceId)}
                    onPromote={() => {
                      setTarget(environments[environments.length - 1] ?? "production");
                      setPromoting(release);
                    }}
                    onRevoke={() => setRevoking(release)}
                  />
                ))}
              </div>
            </QueryState>
          </CardContent>
        </Card>
      )}

      {/* Promote — the whole point of the entity */}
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
            <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 p-3">
              <span className="text-muted-foreground">Version</span>
              <span className="font-mono">{promoting?.version}</span>
            </div>
            {promoting?.testSummary && (
              <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 p-3">
                <span className="text-muted-foreground">Tests</span>
                <TestSummaryBadge summary={promoting.testSummary} />
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-muted-foreground">Environment</label>
              <Select value={target} onValueChange={(v) => setTarget((v ?? "production") as Environment)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {environments.map((slot) => (
                    <SelectItem key={slot} value={slot}>
                      {SLOT_LABEL[slot] ?? slot}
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
            <Button size="sm" disabled={deployM.isPending} onClick={promote}>
              {deployM.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Rocket className="h-3.5 w-3.5" />
              )}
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
              {revokeM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}
              Revoke
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ReleaseRow({
  appId,
  release,
  canPromote,
  onPromote,
  onRevoke,
}: {
  appId: string;
  release: Release;
  canPromote: boolean;
  onPromote: () => void;
  onRevoke: () => void;
}) {
  const revoked = release.status === "revoked";
  // PLAN_11 R2 §12 — a release carrying criticals is visually distinct in the
  // list, not only once someone opens it. Deploying it stays possible; being
  // unable to see it at a glance is the part that was wrong.
  const critical = !revoked && (release.scanSummary?.critical ?? 0) > 0;
  return (
    <div
      className={cn(
        "flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3 text-xs",
        revoked ? "border-border/40 opacity-60" : critical ? "border-destructive/60 bg-destructive/5" : "border-border/60",
      )}
    >
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="border-primary/50 text-primary">
            #{release.number}
          </Badge>
          <span className="font-mono text-sm">{release.version}</span>
          {revoked ? (
            <Badge variant="outline" className="border-destructive text-destructive">
              <CircleSlash className="mr-1 h-3 w-3" />
              revoked
            </Badge>
          ) : (
            <Badge variant="outline" className="border-emerald-500 text-emerald-500">
              <CheckCircle2 className="mr-1 h-3 w-3" />
              available
            </Badge>
          )}
          {release.testSummary && <TestSummaryBadge summary={release.testSummary} />}
          {release.scanSummary && <ScanSummaryBadge summary={release.scanSummary} />}
          {release.signature && (
            <Badge variant="outline" className="border-emerald-500 text-emerald-500">
              <ShieldCheck className="mr-1 h-3 w-3" />
              signed
            </Badge>
          )}
        </div>

        {critical && (
          <p className="text-[11px] text-destructive">
            {release.scanSummary!.critical} critical finding
            {release.scanSummary!.critical === 1 ? "" : "s"} at build time
            {worstSeverity(release.scanSummary!) === "critical" ? " — review before promoting" : ""}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
          {release.shortSha && (
            <span className="inline-flex items-center gap-1">
              <GitCommitHorizontal className="h-3 w-3" />
              <span className="font-mono">{release.shortSha}</span>
              {release.branch && <span>on {release.branch}</span>}
            </span>
          )}
          <Link href={`/apps/${appId}/pipeline?run=${release.runId}`} className="hover:text-foreground hover:underline">
            from its build
          </Link>
          <span>{new Date(release.createdAt).toLocaleString()}</span>
        </div>

        {release.imageRef && (
          <div className="flex items-start gap-1.5 text-muted-foreground">
            <Container className="mt-0.5 h-3 w-3 shrink-0" />
            <span className="break-all font-mono">
              {release.imageRef}
              {release.imageDigest && (
                // the digest is the artifact's real identity; the tag is a name
                <span className="text-muted-foreground/60"> @ {release.imageDigest.slice(0, 19)}…</span>
              )}
            </span>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {!revoked && (
          <>
            <Button variant="outline" size="xs" disabled={!canPromote} onClick={onPromote}>
              <Rocket className="h-3 w-3" />
              Deploy
            </Button>
            <Button variant="ghost" size="xs" onClick={onRevoke}>
              <Ban className="h-3 w-3" />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
