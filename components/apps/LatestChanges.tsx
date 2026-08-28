"use client";

// PLAN_6 A7 §12 — "Latest changes".
//
// The one Git surface a non-DevOps user needs: what changed, who changed it, and
// whether it made it out. Branches, diffs and pull requests stay under Advanced;
// this list answers "is my change live yet" and nothing else.

import { GitCommit, Rocket, ScrollText } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { useAppChanges } from "@/hooks/api/useApplications";
import { cn } from "@/lib/utils";

const STAGE_TONE: Record<string, string> = {
  ready: "bg-emerald-500",
  success: "bg-emerald-500",
  error: "bg-destructive",
  failed: "bg-destructive",
  running: "bg-amber-500 animate-pulse",
  building: "bg-amber-500 animate-pulse",
  queued: "bg-muted-foreground/40",
  skipped: "bg-muted-foreground/30",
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
}: {
  appId: string;
  environmentId?: string;
  onDeploy?: (sha: string) => void;
  deploying?: boolean;
}) {
  const query = useAppChanges(appId, { environmentId, limit: 8 });
  const items = query.data?.items ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Latest changes</CardTitle>
        <CardDescription>Commits on this environment&apos;s branch, and how far each one got</CardDescription>
      </CardHeader>
      <CardContent>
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
          <div className="space-y-2">
            {items.map((change) => (
              <div
                key={change.sha}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-sm">{change.message.split("\n")[0]}</p>
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-mono">{change.shortSha}</span>
                    <span>{change.author}</span>
                    {change.at && <span>{relative(change.at)}</span>}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {/* per-stage checkmarks — the run this commit produced */}
                  <div className="flex items-center gap-1">
                    {(change.run?.stages ?? []).map((stage) => (
                      <span
                        key={stage.name}
                        title={`${stage.name}: ${stage.status}`}
                        className={cn("h-2 w-2 rounded-full", STAGE_TONE[stage.status] ?? "bg-muted-foreground/40")}
                      />
                    ))}
                    {!change.run && (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        not built
                      </Badge>
                    )}
                  </div>
                  {change.deployed && (
                    <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                      shipped
                    </Badge>
                  )}
                  {change.run && (
                    <Button variant="ghost" size="xs" render={<Link href={`/apps/${appId}/logs?runId=${change.run.id}`} />}>
                      <ScrollText className="h-3.5 w-3.5" />
                      Logs
                    </Button>
                  )}
                  {onDeploy && (
                    <Button variant="outline" size="xs" disabled={deploying} onClick={() => onDeploy(change.sha)}>
                      <Rocket className="h-3.5 w-3.5" />
                      Deploy this
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </QueryState>
      </CardContent>
    </Card>
  );
}
