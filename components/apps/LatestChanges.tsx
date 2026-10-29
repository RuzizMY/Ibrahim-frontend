"use client";

// PLAN_6 A7 §12 — "Latest changes".
//
// The one Git surface a non-DevOps user needs: what changed, who changed it, and
// whether it made it out. A row opens its diff (CommitDiffSheet) — the commit by
// itself, or against what is live, which is the question "Deploy this" asks.

import { FileDiff, GitBranch, GitCommit, Rocket, ScrollText } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";
import { Meta, Pill, StatusPill, Widget, statusBgClass, statusTone } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { useAppChanges } from "@/hooks/api/useApplications";
import type { AppChange } from "@/lib/api/endpoints/applications";
import { CommitDiffSheet, type LiveRelation } from "./CommitDiffSheet";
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
  environments,
  onEnvironmentChange,
  branch,
  onDeploy,
  deploying,
  liveSha,
}: {
  appId: string;
  environmentId?: string;
  /** offered as a picker when there is more than one */
  environments?: AppEnvironment[];
  onEnvironmentChange?: (environmentId: string) => void;
  /** a branch picked to deploy — listed instead of the environment's own */
  branch?: string;
  /** the commit this environment is serving right now, when the caller knows it */
  liveSha?: string | null;
  /** the branch is the one the server listed, so the build is labelled with it */
  onDeploy?: (sha: string, branch: string | null) => void;
  deploying?: boolean;
}) {
  const query = useAppChanges(appId, { environmentId, limit: 8, ...(branch ? { branch } : {}) });
  const items = query.data?.items ?? [];
  const listedBranch = query.data?.branch ?? null;
  const environment = environments?.find((e) => e.id === environmentId) ?? null;
  const [viewing, setViewing] = useState<{ change: AppChange; mode: "commit" | "live" } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  // newest first; a live commit not in the listed page is older than all of it
  const liveIndex = liveSha ? items.findIndex((c) => c.sha === liveSha) : -1;
  const relationOf = (index: number): LiveRelation =>
    !liveSha ? null : index === liveIndex ? "live" : liveIndex === -1 || index < liveIndex ? "newer" : "older";
  const openDiff = (change: AppChange, mode: "commit" | "live") => {
    setViewing({ change, mode });
    setSheetOpen(true);
  };

  return (
    <Widget title="Latest changes" icon={<GitCommit />} meta={items.length > 0 ? `${items.length} commits` : undefined}>
      <div className="-mt-2 mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1 text-[11px] text-fg-subtle">
          {listedBranch ? (
            <>
              Commits on <GitBranch className="size-3" />
              <span className="text-foreground">{listedBranch}</span>
              {branch ? (
                " (picked above, this deploy only)"
              ) : environment ? (
                <>
                  {` (${environment.name}'s branch · `}
                  <Link
                    href={`/apps/${appId}/environment?env=${environment.slot}`}
                    className="text-foreground hover:underline"
                  >
                    change
                  </Link>
                  )
                </>
              ) : (
                ""
              )}
              , and how far each one got
            </>
          ) : (
            <>Commits on this environment&apos;s branch, and how far each one got</>
          )}
        </p>
        {environments && environments.length > 1 && onEnvironmentChange && (
          <Select value={environmentId ?? ""} onValueChange={(v) => v && onEnvironmentChange(v)}>
            <SelectTrigger size="sm" className="w-[160px]">
              <SelectValue>{environment ? `Deploy to ${environment.name}` : "Environment"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {environments.map((env) => (
                <SelectItem key={env.id} value={env.id}>
                  {env.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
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
            {items.map((change, index) => (
              <li
                key={change.sha}
                className="flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-b border-border px-1 py-2 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => openDiff(change, "commit")}
                    className="block max-w-full truncate text-left text-[13px] text-foreground hover:underline"
                    title="See what this commit changed"
                  >
                    {change.message.split("\n")[0]}
                  </button>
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
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => openDiff(change, relationOf(index) === "newer" ? "live" : "commit")}
                    title={relationOf(index) === "newer" ? "What deploying this adds over live" : "What this commit changed"}
                  >
                    <FileDiff className="size-3.5" />
                    Changes
                  </Button>
                  {change.run && (
                    <Button variant="ghost" size="xs" render={<Link href={`/apps/${appId}/logs?runId=${change.run.id}`} />}>
                      <ScrollText className="size-3.5" />
                      Logs
                    </Button>
                  )}
                  {onDeploy && (
                    <Button variant="outline" size="xs" disabled={deploying} onClick={() => onDeploy(change.sha, listedBranch)}>
                      <Rocket className="size-3.5" />
                      Deploy this
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </QueryState>
        <CommitDiffSheet
          key={viewing ? `${viewing.change.sha}:${viewing.mode}` : "none"}
          appId={appId}
          change={viewing?.change ?? null}
          liveSha={liveSha}
          relation={viewing ? relationOf(items.findIndex((c) => c.sha === viewing.change.sha)) : null}
          initialMode={viewing?.mode}
          open={sheetOpen}
          onOpenChange={setSheetOpen}
        />
    </Widget>
  );
}
