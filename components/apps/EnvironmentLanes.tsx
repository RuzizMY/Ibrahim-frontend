"use client";

// "Where each version runs" — one lane per environment, in promotion order
// (dev → staging → production), each naming the release it serves NOW and the
// one action that moves things forward: promote it to the next environment, or
// on the last one, roll back.
//
// Live is read at any age (useLiveDeployment → the server's liveEnvironments),
// never from the page's list, so a quiet environment is still named correctly.
// Promotion goes through usePromoteAction — the same confirm and the same server
// guards as the overview strip, so the two cannot disagree about what ships.

import { ArrowUpFromLine, Undo2 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ops";
import { useLiveDeployment } from "@/hooks/api/useApplications";
import { useReleases } from "@/hooks/api/usePipelines";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import type { Release } from "@/lib/api/endpoints/pipelines";
import { ago } from "@/lib/app-live";
import { useAppContextStore } from "@/lib/app-context";
import { cn } from "@/lib/utils";
import { alreadyServes, nextEnvironment, promotionOrder, usePromoteAction } from "./Promotion";

export function EnvironmentLanes({
  appId,
  projectId,
  environments,
  listed,
  selectedId,
  onRollback,
}: {
  appId: string;
  projectId: string | null;
  environments: AppEnvironment[];
  /** the page's deployment list — a live row found there is not fetched again */
  listed: Deployment[];
  /** the context bar's environment, drawn as the selected lane */
  selectedId?: string;
  onRollback: (d: Deployment) => void;
}) {
  const releases = useReleases(projectId ? { projectId, limit: 50 } : undefined).data?.items ?? [];
  const action = usePromoteAction(appId);
  const ordered = promotionOrder(environments);
  if (ordered.length === 0) return null;

  return (
    <section aria-label="Where each version runs" className="overflow-hidden rounded-lg border border-border bg-card surface-highlight">
      <h2 className="border-b border-border px-3.5 py-2 text-xs text-muted-foreground">Where each version runs</h2>
      <ul>
        {ordered.map((env) => (
          <Lane
            key={env.id}
            appId={appId}
            env={env}
            next={nextEnvironment(environments, env)}
            last={env.id === ordered[ordered.length - 1]!.id}
            listed={listed}
            releases={releases}
            selected={env.id === selectedId}
            action={action}
            onRollback={onRollback}
          />
        ))}
      </ul>
    </section>
  );
}

function Lane({
  appId,
  env,
  next,
  last,
  listed,
  releases,
  selected,
  action,
  onRollback,
}: {
  appId: string;
  env: AppEnvironment;
  next: AppEnvironment | null;
  last: boolean;
  listed: Deployment[];
  releases: Release[];
  selected: boolean;
  action: ReturnType<typeof usePromoteAction>;
  onRollback: (d: Deployment) => void;
}) {
  const setEnvironment = useAppContextStore((s) => s.setEnvironment);
  const { live } = useLiveDeployment(appId, env, listed);
  const nextLive = useLiveDeployment(appId, next, listed).live;
  const release = live?.releaseId ? releases.find((r) => r.id === live.releaseId) : undefined;
  const subject = live?.commitMessage?.split("\n")[0];
  const when = live ? (live.finishedAt ?? live.startedAt ?? live.createdAt) : null;

  // only a release can be promoted (a manual version has no artifact to reuse),
  // and only when the next environment is not already running it
  const canPromote = !!live?.releaseId && !!next && !alreadyServes(nextLive, live);

  return (
    <li
      className={cn(
        "relative flex min-h-[52px] flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-border py-2.5 pr-3 pl-4 text-[13px] last:border-b-0",
        selected && "bg-elev-2",
      )}
    >
      {live && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-ok" />}

      {/* the name switches the page (and the topbar) to this environment */}
      <button
        type="button"
        onClick={() => setEnvironment(appId, env.id)}
        title={`Show ${env.name} across the page`}
        className="flex w-[120px] shrink-0 items-center gap-2 text-left font-medium text-foreground hover:underline"
      >
        <StatusDot status={live ? "ok" : "neutral"} />
        <span className="truncate">{env.name}</span>
      </button>

      {live ? (
        <Link
          href={`/apps/${appId}/deployments/${live.id}`}
          className="flex min-w-0 flex-1 items-baseline gap-2 hover:underline"
          title="Open this deployment"
        >
          <span className="shrink-0 tabular-nums text-foreground">
            {release ? `#${release.number} ` : ""}
            {live.version}
          </span>
          {subject && <span className="truncate text-muted-foreground">{subject}</span>}
        </Link>
      ) : (
        <span className="flex-1 text-muted-foreground">Nothing live yet</span>
      )}

      {live && (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums" title={when ? new Date(when).toLocaleString() : undefined}>
          {live.releaseId ? "" : "manual version · "}live {ago(when)}
        </span>
      )}

      <span className="flex shrink-0 items-center gap-2">
        {canPromote && (
          <Button
            variant="outline"
            size="xs"
            disabled={action.busy}
            onClick={() =>
              void action.promote({
                from: env,
                to: next!,
                source: live as Deployment & { releaseId: string },
                current: nextLive,
              })
            }
          >
            <ArrowUpFromLine className="size-3" />
            Promote to {next!.name}
          </Button>
        )}
        {last && live && (
          <Button variant="ghost" size="xs" disabled={action.busy} onClick={() => onRollback(live)}>
            <Undo2 className="size-3" />
            Roll back
          </Button>
        )}
      </span>
    </li>
  );
}
