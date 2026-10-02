"use client";

// PLAN_6 A7 §12 — "Latest changes".
//
// The one Git surface a non-DevOps user needs: what changed, who changed it, and
// whether it made it out. Branches, diffs and pull requests stay under Advanced;
// this list answers "is my change live yet" and nothing else.

import { GitCommit, Rocket, ScrollText } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Meta, Pill, StatusPill, Widget, statusBgClass, statusTone } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { useAppChanges } from "@/hooks/api/useApplications";
import { cn } from "@/lib/utils";

const STAGE_TONE: Record<string, string> = {
  ready: "bg-ok",
  success: "bg-ok",
  error: "bg-error",
  failed: "bg-error",
  running: "bg-deploy animate-pulse-dot",
  building: "bg-deploy animate-pulse-dot",
  queued: "bg-fg-subtle/40",
  skipped: "bg-fg-subtle/30",
};

const relative = (iso: string | null): string => {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
};

export function LatestChanges({
  appId,
  environmentId,
  onDeploy,
  deploying,
  liveSha,
}: {
  appId: string;
  environmentId?: string;
  /** the commit this environment is serving right now, when the caller knows it */
  liveSha?: string | null;
  onDeploy?: (sha: string) => void;
  deploying?: boolean;
}) {
  const query = useAppChanges(appId, { environmentId, limit: 8 });
  const items = query.data?.items ?? [];

  return (
    <Widget title="Latest changes" icon={<GitCommit />} meta={items.length > 0 ? `${items.length} commits` : undefined}>
      <p className="-mt-2 mb-2 text-[11px] text-fg-subtle">
        Commits on this environment&apos;s branch, and how far each one got
      </p>
        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          isEmpty={items.length === 0}
          emptyIcon={GitCommit}
          emptyTitle="No commits yet"
          emptyText="Push to the branch this environment deploys and it shows up here."
          className="py-8"
        >
          <ul className="-mx-1">
            {items.map((change) => (
              <li
                key={change.sha}
                className="flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-b border-border px-1 py-2 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] text-foreground">{change.message.split("\n")[0]}</p>
                  <Meta
                    className="block truncate"
                    parts={[change.shortSha, change.author, change.at ? relative(change.at) : null]}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {/* per-stage checkmarks — the run this commit produced */}
                  <div className="flex items-center gap-1">
                    {(change.run?.stages ?? []).map((stage) => (
                      <span
                        key={stage.name}
                        title={`${stage.name}: ${stage.status}`}
                        className={cn("size-1.5 rounded-full", STAGE_TONE[stage.status] ?? statusBgClass(statusTone(stage.status)))}
                      />
                    ))}
                    {!change.run && (
                      <Pill className="px-2 py-0 text-[11px]">not built</Pill>
                    )}
                  </div>
                  {/* "shipped" only says this commit's run finished; "live" says it
                      is the one being served. Green is kept for the second. */}
                  {liveSha && change.sha === liveSha ? (
                    <StatusPill status="ok" className="w-[74px] justify-center">
                      live
                    </StatusPill>
                  ) : (
                    change.deployed && (
                      <Pill className="w-[74px] justify-center px-2 py-0 text-[11px]" title="Built and deployed earlier — not the version being served now">
                        shipped
                      </Pill>
                    )
                  )}
                  {change.run && (
                    <Button variant="ghost" size="xs" render={<Link href={`/apps/${appId}/logs?runId=${change.run.id}`} />}>
                      <ScrollText className="size-3.5" />
                      Logs
                    </Button>
                  )}
                  {onDeploy && (
                    <Button variant="outline" size="xs" disabled={deploying} onClick={() => onDeploy(change.sha)}>
                      <Rocket className="size-3.5" />
                      Deploy this
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </QueryState>
    </Widget>
  );
}
