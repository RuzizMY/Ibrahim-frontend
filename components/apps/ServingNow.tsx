"use client";

// "Serving now" — which commit the topbar's environment is running, said once,
// in the same words on the overview and above Latest changes.
//
// Live is the newest HEALTHY deployment of the environment (lib/app-live.ts), not
// the newest row and not the newest green build: a failed deploy leaves the old
// version running, and a build that passed may never have deployed anywhere.
// Green is kept for this one meaning.

import { GitBranch } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { AppChange, AppEnvironment } from "@/lib/api/endpoints/applications";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import { ago } from "@/lib/app-live";
import { cn } from "@/lib/utils";

/** How far the listed branch has moved past live — null when it cannot be said. */
export function newerThanLive(
  live: Deployment | null,
  changes: { items: AppChange[]; branch: string | null } | undefined,
): { count: number; capped: boolean } | { otherBranch: string } | null {
  if (!live || !changes || changes.items.length === 0) return null;
  const index = changes.items.findIndex((c) => c.sha === live.commitSha);
  if (index >= 0) return { count: index, capped: false };
  // live was built from another branch (a picked branch, a rollback): counting
  // this branch's commits against it would be a number about nothing
  if (live.branch && changes.branch && live.branch !== changes.branch) return { otherBranch: changes.branch };
  // older than every listed commit — at least that many are not live
  return { count: changes.items.length, capped: true };
}

export function ServingNow({
  appId,
  environment,
  live,
  changes,
  action,
  className,
}: {
  appId: string;
  environment: AppEnvironment | null;
  live: Deployment | null;
  /** the environment's branch, newest first — what "N newer" counts against */
  changes?: { items: AppChange[]; branch: string | null };
  /** one trailing control (a link to Latest changes, a Deploy button) */
  action?: ReactNode;
  className?: string;
}) {
  const shell = cn(
    "relative flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 overflow-hidden rounded-lg border border-border bg-card py-2.5 pr-3 pl-4 surface-highlight",
    className,
  );

  if (!live) {
    return (
      <div className={shell} role="status">
        <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-border-strong" />
        <p className="text-[13px] text-muted-foreground">
          {environment ? `${environment.name} is not serving a deployed commit yet.` : "Pick an environment to see what it serves."}
        </p>
        {action}
      </div>
    );
  }

  const shortSha = live.commitSha ? live.commitSha.slice(0, 7) : null;
  const subject = live.commitMessage?.split("\n")[0] ?? live.version;
  const when = live.finishedAt ?? live.startedAt ?? live.createdAt;
  const drift = newerThanLive(live, changes);

  return (
    <div className={shell} role="status" aria-label={`${environment?.name ?? live.environment} is serving ${shortSha ?? live.version}`}>
      {/* the one green mark on the page: this is what users get */}
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-ok" />

      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex min-w-0 items-baseline gap-2 text-[13px]">
          <span className="shrink-0 text-muted-foreground">
            {environment ? `${environment.name} serves` : "Serving"}
          </span>
          {shortSha && (
            <Link
              href={`/apps/${appId}/deployments/${live.id}`}
              className="shrink-0 font-mono text-xs text-foreground hover:underline"
              title="Open this deployment"
            >
              {shortSha}
            </Link>
          )}
          <span className="truncate font-medium text-foreground" title={subject}>
            {subject}
          </span>
        </p>
        <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular-nums">
          {live.branch && (
            <span className="inline-flex items-center gap-1">
              <GitBranch className="size-3" />
              <span className="text-foreground">{live.branch}</span>
            </span>
          )}
          {live.branch && <span aria-hidden>·</span>}
          <span title={when ? new Date(when).toLocaleString() : undefined}>deployed {ago(when)}</span>
          {live.author?.name && <span>by {live.author.name}</span>}
          {drift && <span aria-hidden>·</span>}
          {drift && <DriftText drift={drift} />}
        </p>
      </div>

      {action}
    </div>
  );
}

function DriftText({ drift }: { drift: NonNullable<ReturnType<typeof newerThanLive>> }) {
  if ("otherBranch" in drift) return <span>not from {drift.otherBranch}, this environment&apos;s branch</span>;
  if (drift.count === 0) return <span>up to date</span>;
  return (
    <span className="text-foreground">
      {drift.count}
      {drift.capped ? "+" : ""} newer commit{drift.count === 1 && !drift.capped ? "" : "s"} not live yet
    </span>
  );
}
