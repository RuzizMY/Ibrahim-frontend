"use client";

// A failed attempt in two lines: which deployment, which commit, what went wrong.
// The full explanation — why, the fix, the logs — is the FailureCard, and it lives
// on the attempt's own page only. Every other screen shows this and links there.

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusDot, StatusPill } from "@/components/ops";
import { CommitLine, runCommit } from "@/components/apps/CommitLine";
import { environmentFor } from "@/components/apps/ConfirmEnvironmentDialog";
import { attemptHref } from "@/components/apps/useOpenAttempt";
import { useAppAttempt } from "@/hooks/api/useApplications";
import { useCiRun } from "@/hooks/api/useCi";
import type { AppEnvironment, AppFailure } from "@/lib/api/endpoints/applications";

export function FailureNotice({
  appId,
  failure,
  environments,
}: {
  appId: string;
  failure: AppFailure;
  environments?: AppEnvironment[];
}) {
  const href = attemptHref(appId, failure);
  // by id, so an attempt older than the page's list is still named
  const attempt = useAppAttempt(appId, failure.deploymentId ?? failure.runId).data;
  const deployment = attempt?.deployment ?? null;
  // a build that deployed nothing: the run is the only thing that knows its commit
  const run = useCiRun(attempt && !deployment ? attempt.runId : null).data;
  const commit = run ? runCommit(run.commit) : null;

  const title = deployment
    ? `${deployment.version} → ${environmentFor(environments, deployment.environment)?.name ?? deployment.environment} failed`
    : run
      ? `Build #${run.number} failed`
      : "Deployment failed";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5 text-[13px] shadow-xs">
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <StatusDot status="error" className="mt-1.5" />
        <div className="min-w-0 space-y-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="min-w-0 truncate font-medium tabular-nums text-foreground">{title}</span>
            <CommitLine
              branch={deployment?.branch ?? commit?.branch}
              sha={deployment?.commitSha ?? commit?.sha}
              message={deployment?.commitMessage ?? commit?.message}
            />
            {failure.resolvedAt && <StatusPill status="neutral">fix applied</StatusPill>}
          </div>
          <p className="truncate text-xs text-muted-foreground" title={failure.what}>
            {failure.what}
          </p>
        </div>
      </div>
      {href && (
        <Button variant="outline" size="sm" render={<Link href={href} />}>
          Details
          <ArrowRight className="size-3.5" />
        </Button>
      )}
    </div>
  );
}
