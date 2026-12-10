"use client";

// docs/CI_GAPS.md G10 — jobs that run on the workspace's own Fleet Agent hosts,
// and docs/CI_GAPS.md G11 — what a cloud needs to trust this platform's tokens.
//
// A placed job runs as a dual-control `run-script`, so an admin approves it ahead
// of time, pinned to what it runs: editing the job revokes the approval and the
// next build fails closed until somebody reads it again.

import { Check, Cloud, Cpu, Loader2, Undo2 } from "lucide-react";
import { confirmAction, Frame, Notice, StatusPill } from "@/components/ops";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/api/toast";
import { useApprovePlacement, usePipelineOidc, useProjectPlacements, useRevokePlacement } from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import type { PlacedJob } from "@/lib/api/endpoints/pipelines";

const where = (job: PlacedJob): string => {
  const host = job.placement.node ? `host ${job.placement.node}` : `a host tagged ${job.placement.label}`;
  const how = job.placement.container ? `in ${job.runsOn}` : "directly on the host";
  const gpus = job.placement.gpus ? ` · GPUs: ${job.placement.gpus}` : "";
  return `${host}, ${how}${gpus}`;
};

/** Renders nothing when the pipeline places no job — there is nothing to decide. */
export function HostJobsCard({ projectId, appName }: { projectId: string; appName: string }) {
  const placementsQ = useProjectPlacements(projectId);
  const approve = useApprovePlacement(projectId);
  const revoke = useRevokePlacement(projectId);
  const role = useAuthStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.role);
  const isAdmin = role === "admin" || role === "owner";
  const jobs = placementsQ.data?.data ?? [];
  if (jobs.length === 0) return null;

  return (
    <Frame crumbs={[appName, "settings", "Your hosts"]} bodyClassName="space-y-3">
      <div>
        <p className="flex items-center gap-2 text-xs font-medium text-foreground">
          <Cpu className="size-4 text-fg-subtle" /> Jobs on your hosts
        </p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          These jobs run on your own Fleet Agent machines through the signed command channel. Each needs an admin&apos;s
          approval — not the pipeline&apos;s creator — and changing the job withdraws it.
        </p>
      </div>
      {jobs.map((job) => {
        const state = !job.approval ? "not approved" : job.approval.current ? "approved" : "changed since approval";
        return (
          <div key={job.jobId} className="space-y-2 rounded-lg border border-border bg-elev-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-foreground">{job.name}</span>
              <StatusPill status={job.approval?.current ? "ok" : "warn"}>{state}</StatusPill>
              <span className="text-[11px] text-muted-foreground">{where(job)}</span>
              {isAdmin && (
                <div className="ml-auto flex gap-2">
                  {job.approval && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={revoke.isPending}
                      onClick={async () => {
                        if (
                          !(await confirmAction({
                            title: `Withdraw the approval for ${job.name}?`,
                            description: `Builds that reach ${job.name} fail until an admin approves it again.`,
                            confirmLabel: "Withdraw",
                          }))
                        )
                          return;
                        revoke.mutate(job.jobId, {
                          onSuccess: () => toast.success(`Approval for ${job.name} withdrawn`),
                          onError: (err) => toast.error(isApiError(err) ? err.message : "Could not withdraw"),
                        });
                      }}
                    >
                      <Undo2 className="size-3.5" /> Withdraw
                    </Button>
                  )}
                  {!job.approval?.current && (
                    <Button
                      size="sm"
                      disabled={approve.isPending}
                      onClick={async () => {
                        if (
                          !(await confirmAction({
                            title: `Approve ${job.name} to run on your hosts?`,
                            description: `Lets its ${job.steps.length} step${job.steps.length === 1 ? "" : "s"} run as written on ${where(job)}, on every build until the job changes.`,
                            confirmLabel: "Approve as written",
                            tone: "danger",
                            typed: job.name,
                          }))
                        )
                          return;
                        approve.mutate(job.jobId, {
                          onSuccess: () => toast.success(`${job.name} may run on your hosts`),
                          onError: (err) => toast.error(isApiError(err) ? err.message : "Could not approve"),
                        });
                      }}
                    >
                      {approve.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                      Approve as written
                    </Button>
                  )}
                </div>
              )}
            </div>
            <ol className="list-decimal space-y-0.5 pl-5 font-mono text-[11px] text-muted-foreground">
              {job.steps.map((step, i) => (
                <li key={i} className="truncate">
                  {step}
                </li>
              ))}
            </ol>
          </div>
        );
      })}
      {!isAdmin && jobs.some((j) => !j.approval?.current) && (
        <Notice tone="warn">Builds of these jobs fail until a workspace admin approves them here.</Notice>
      )}
    </Frame>
  );
}

/** G11 — the values an AWS / GCP / Azure trust policy asks for. */
export function OidcIssuerCard() {
  const oidcQ = usePipelineOidc();
  const info = oidcQ.data;
  if (!info) return null;
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-xs font-medium text-foreground">
        <Cloud className="size-4 text-fg-subtle" /> Cloud identity (OIDC)
      </p>
      <p className="text-[13px] text-muted-foreground">
        A job with <code className="font-mono">oidc: true</code> gets a short-lived token in{" "}
        <code className="font-mono">IBRAHIM_OIDC_TOKEN</code>, so it can deploy to the cloud without a stored key. Register
        this issuer as an identity provider, then trust subjects like{" "}
        <code className="font-mono">repo:org/name:environment:production</code>.
      </p>
      {!info.enabled && <Notice tone="warn">OIDC tokens are turned off on this deployment.</Notice>}
      {info.enabled && !info.publiclyReachable && (
        <Notice tone="warn">
          The issuer is not a public https address, so no cloud can fetch its keys. Set PUBLIC_URL to the address the
          internet reaches this platform on.
        </Notice>
      )}
      <CopyBlock label="Issuer" text={info.issuer} />
      <CopyBlock label="AWS provider URL" text={info.providerUrl} />
      <CopyBlock label="Default audience" text={info.defaultAudience} />
      <p className="text-[11px] text-muted-foreground">
        Tokens live {Math.round(info.ttlSeconds / 60)} minutes. Pull requests from forks never get one.
      </p>
    </div>
  );
}
