"use client";

// PLAN_6 A7 §12 — "Latest changes".
//
// The one Git surface a non-DevOps user needs: what changed, who changed it, and
// whether it made it out. A row opens its diff (CommitDiffSheet) — the commit by
// itself, or against what is live, which is the question "Deploy this" asks.
//
// Read top to bottom it answers "what is live, and what is waiting": a pinned
// Serving now strip, then the branch split at the live commit — "Not live yet"
// above it, "Older" below. Green means LIVE and nothing else here: a passed build
// is a neutral chip, because a build that passed may never have deployed.

import { Check, FileDiff, GitBranch, GitCommit, Rocket, ScrollText, SquareArrowOutUpRight } from "lucide-react";
import Link from "next/link";
import { Fragment, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AppChange, AppEnvironment } from "@/lib/api/endpoints/applications";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import { Meta, Pill, StatusPill, Widget, type Status } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { useAppChanges } from "@/hooks/api/useApplications";
import { ago } from "@/lib/app-live";
import { CommitDiffSheet, type LiveRelation } from "./CommitDiffSheet";
import { ServingNow, newerThanLive } from "./ServingNow";
import { cn } from "@/lib/utils";

const FAILED = /^(error|failed|failure)$/;
const RUNNING = /^(running|building|deploying|in_progress)$/;
const WAITING = /^(queued|pending|waiting)$/;
const CANCELED = /^(canceled|cancelled)$/;

// a passed job is quiet grey: the dots show the SHAPE of the run, the chip says
// how it ended, and colour is spent only where something needs a look
function dotClass(status: string): string {
  if (FAILED.test(status)) return "bg-error";
  if (RUNNING.test(status)) return "bg-deploy";
  if (WAITING.test(status) || status === "skipped" || CANCELED.test(status)) return "bg-fg-subtle/25";
  return "bg-muted-foreground/45";
}

/** How the commit's build ended, in words — the dots alone are colour-only. */
function buildResult(run: AppChange["run"]): { label: string; tone: Status | null; title: string } {
  if (!run) return { label: "not built", tone: null, title: "No build ran for this commit" };
  const failed = run.stages.find((s) => FAILED.test(s.status));
  if (failed) return { label: `failed at ${failed.name}`, tone: "error", title: `Build #${run.number} failed at ${failed.name}` };
  if (FAILED.test(run.status)) return { label: "build failed", tone: "error", title: `Build #${run.number} failed` };
  if (RUNNING.test(run.status) || WAITING.test(run.status) || run.stages.some((s) => RUNNING.test(s.status))) {
    return { label: "building", tone: "deploy", title: `Build #${run.number} is running` };
  }
  if (CANCELED.test(run.status)) return { label: "canceled", tone: null, title: `Build #${run.number} was canceled` };
  return { label: "build passed", tone: null, title: `Build #${run.number} passed — this says nothing about where it runs` };
}

export function LatestChanges({
  appId,
  environmentId,
  environments,
  onEnvironmentChange,
  branch,
  onDeploy,
  deploying,
  live,
  served,
  showServing = true,
}: {
  appId: string;
  environmentId?: string;
  /** offered as a picker when there is more than one */
  environments?: AppEnvironment[];
  onEnvironmentChange?: (environmentId: string) => void;
  /** a branch picked to deploy — listed instead of the environment's own */
  branch?: string;
  /** the deployment this environment is serving right now, when the caller knows it */
  live?: Deployment | null;
  /** every commit this environment has served — "was live" reads it */
  served?: Set<string>;
  /** the pinned Serving now strip — off where the page already says what runs (environment lanes) */
  showServing?: boolean;
  /** the branch is the one the server listed, so the build is labelled with it */
  onDeploy?: (sha: string, branch: string | null) => void;
  deploying?: boolean;
}) {
  const query = useAppChanges(appId, { environmentId, limit: 8, ...(branch ? { branch } : {}) });
  const items = query.data?.items ?? [];
  const listedBranch = query.data?.branch ?? null;
  const environment = environments?.find((e) => e.id === environmentId) ?? null;
  const liveSha = live?.commitSha || null;
  const [viewing, setViewing] = useState<{ change: AppChange; mode: "commit" | "live" } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  // newest first; a live commit not in the listed page is older than all of it —
  // unless live came from another branch, when "newer" means nothing
  const drift = newerThanLive(live ?? null, query.data ? { items, branch: listedBranch } : undefined);
  const otherBranch = !!drift && "otherBranch" in drift;
  const liveIndex = liveSha ? items.findIndex((c) => c.sha === liveSha) : -1;
  const relationOf = (index: number): LiveRelation =>
    !liveSha || otherBranch
      ? null
      : index === liveIndex
        ? "live"
        : liveIndex === -1 || index < liveIndex
          ? "newer"
          : "older";
  const openDiff = (change: AppChange, mode: "commit" | "live") => {
    setViewing({ change, mode });
    setSheetOpen(true);
  };

  // where a section label goes: before the first newer commit and right after live
  const sectioned = !!liveSha && !otherBranch;
  const newerCount = sectioned ? (liveIndex === -1 ? items.length : liveIndex) : 0;
  const sectionBefore = (index: number): string | null => {
    if (!sectioned) return null;
    if (index === 0 && newerCount > 0) return `Not live yet · ${newerCount}${liveIndex === -1 ? "+" : ""}`;
    if (liveIndex >= 0 && index === liveIndex + 1) return "Older";
    return null;
  };

  return (
    <Widget title="Latest changes" icon={<GitCommit />} meta={items.length > 0 ? `${items.length} commits` : undefined}>
      <div className="-mt-2 mb-3 flex flex-wrap items-center justify-between gap-2">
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
            </>
          ) : (
            <>Commits on this environment&apos;s branch</>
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

      {showServing && live !== undefined && (
        <ServingNow
          appId={appId}
          environment={environment}
          live={live}
          changes={query.data ? { items, branch: listedBranch } : undefined}
          className="mb-2"
        />
      )}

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
          {items.map((change, index) => {
            const relation = relationOf(index);
            const isLive = !!liveSha && change.sha === liveSha;
            // the server's answer, at any age; the page's own list only on an older server
            const wasLive = !isLive && (change.servedHere ?? !!served?.has(change.sha));
            const result = buildResult(change.run);
            const section = sectionBefore(index);
            return (
              <Fragment key={change.sha}>
                {section && (
                  <li aria-hidden className="px-2 pt-3 pb-1 text-xs text-muted-foreground tabular-nums">
                    {section}
                  </li>
                )}
                <li
                  aria-current={isLive ? "true" : undefined}
                  className={cn(
                    "relative flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-b border-border py-2 pr-1 pl-2.5 last:border-b-0",
                    isLive && "rounded-md border-transparent bg-elev-2",
                  )}
                >
                  {isLive && <span aria-hidden className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-ok" />}
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => openDiff(change, "commit")}
                      className={cn(
                        "block max-w-full truncate text-left text-[13px] text-foreground hover:underline",
                        isLive && "font-medium",
                      )}
                      title="See what this commit changed"
                    >
                      {change.message.split("\n")[0]}
                    </button>
                    <Meta
                      className="block truncate"
                      parts={[change.shortSha, change.author, change.at ? ago(change.at) : null]}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {/* the run this commit produced: shape in dots, outcome in words */}
                    <span className="flex items-center gap-1.5" title={result.title}>
                      {(change.run?.stages ?? []).length > 0 && (
                        <span aria-hidden className="flex items-center gap-0.5">
                          {change.run!.stages.map((stage) => (
                            <span
                              key={stage.name}
                              title={`${stage.name}: ${stage.status}`}
                              className={cn("size-1.5 rounded-full", dotClass(stage.status))}
                            />
                          ))}
                        </span>
                      )}
                      {result.tone ? (
                        <StatusPill status={result.tone}>{result.label}</StatusPill>
                      ) : (
                        <Pill>
                          {result.label === "build passed" && <Check className="size-3" />}
                          {result.label}
                        </Pill>
                      )}
                    </span>

                    {/* where it runs — "live" is the one being served; "was live"
                        a healthy deploy of this environment that has since been replaced */}
                    <span className="w-[74px]">
                      {isLive ? (
                        <StatusPill status="ok" className="w-full justify-center">
                          live
                        </StatusPill>
                      ) : wasLive ? (
                        <Pill
                          className="w-full justify-center"
                          title={`${environment?.name ?? "This environment"} served this earlier — not the version running now`}
                        >
                          was live
                        </Pill>
                      ) : null}
                    </span>

                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => openDiff(change, relation === "newer" ? "live" : "commit")}
                      title={relation === "newer" ? "What deploying this adds over live" : "What this commit changed"}
                    >
                      <FileDiff className="size-3.5" />
                      {relation === "newer" ? "Compare with live" : "Changes"}
                    </Button>
                    {change.run && (
                      // the attempt page: build, deploy log and timeline for this commit's run
                      <Button
                        variant="ghost"
                        size="xs"
                        render={<Link href={`/apps/${appId}/deployments/${change.run.id}`} />}
                        title="Open this build and its deployment"
                      >
                        <SquareArrowOutUpRight className="size-3.5" />
                        Details
                      </Button>
                    )}
                    {change.run && (
                      <Button variant="ghost" size="xs" render={<Link href={`/apps/${appId}/logs?runId=${change.run.id}`} />}>
                        <ScrollText className="size-3.5" />
                        Logs
                      </Button>
                    )}
                    {onDeploy && !isLive && (
                      <Button variant="outline" size="xs" disabled={deploying} onClick={() => onDeploy(change.sha, listedBranch)}>
                        <Rocket className="size-3.5" />
                        Deploy this
                      </Button>
                    )}
                  </div>
                </li>
              </Fragment>
            );
          })}
        </ul>
      </QueryState>
      <CommitDiffSheet
        key={viewing ? `${viewing.change.sha}:${viewing.mode}` : "none"}
        appId={appId}
        change={viewing?.change ?? null}
        liveSha={otherBranch ? null : liveSha}
        relation={viewing ? relationOf(items.findIndex((c) => c.sha === viewing.change.sha)) : null}
        initialMode={viewing?.mode}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
      />
    </Widget>
  );
}
