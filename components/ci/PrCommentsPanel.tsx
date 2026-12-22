"use client";

// docs/CI.md — the build summary on the pull request it was built for. On by
// default for every pipeline; the switch is per pipeline because the comment is
// public on that repository. One comment per PR, edited on every build. A post
// the provider refused is listed with its reason — a read-only token says so
// here instead of failing quietly.

import { ExternalLink, GitPullRequest, KeyRound, RefreshCw } from "lucide-react";
import { toast } from "@/components/api/toast";
import { Notice, Panel, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { useCheckCiToken, useCiPrComments, usePostCiPrComment, useUpdateCiProjectSettings } from "@/hooks/api/useCi";
import { useProjects } from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";
import { timeAgo } from "./shared";

export function PrCommentsPanel({ projectId, canWrite }: { projectId?: string; canWrite: boolean }) {
  const data = useCiPrComments();
  const projects = useProjects({ limit: 100 });
  const update = useUpdateCiProjectSettings();
  const check = useCheckCiToken();
  const repost = usePostCiPrComment();

  const disabled = new Set(data.data?.disabledProjects ?? []);
  const pipelines = (projects.data?.items ?? []).filter((p) => !projectId || p.id === projectId);
  const comments = (data.data?.items ?? []).filter((c) => !projectId || c.projectId === projectId);

  async function toggle(id: string, name: string, next: boolean) {
    try {
      await update.mutateAsync({ projectId: id, prComments: next });
      toast.success(next ? `${name} will comment on its pull requests` : `${name} will stop commenting on pull requests`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save");
    }
  }

  async function checkToken(id: string) {
    try {
      const res = await check.mutateAsync(id);
      if (res.verdict === "ok") toast.success(`Token for ${res.login} can write comments`);
      else if (res.verdict === "missing") toast.error(`Token for ${res.login} cannot write comments — ${res.hint}`);
      else if (res.verdict === "error") toast.error(res.error ?? "The provider refused the token");
      else toast.info(`${res.login ? `Signed in as ${res.login}. ` : ""}This provider does not list a token's permissions — the first comment is the real check. ${res.hint ?? ""}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not check the token");
    }
  }

  async function retry(runId: string) {
    try {
      const res = await repost.mutateAsync(runId);
      if (res.outcome === "posted") toast.success("Posted");
      else toast.error(res.reason ?? `Not posted (${res.outcome})`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not post");
    }
  }

  return (
    <Panel
      title="Pull request comments"
      description="After every build of a pull request, its summary is written as one comment on that PR and edited on the next push."
      icon={<GitPullRequest />}
      className="lg:col-span-2"
    >
      <div className="space-y-3">
        <Notice tone="info">
          On for every pipeline unless turned off here. The comment is public on the repository, and posting needs a git
          token that can write: GitHub <code className="font-mono">repo</code> or Pull requests: write, GitLab{" "}
          <code className="font-mono">api</code>, Bitbucket Pull requests: write.
        </Notice>

        {pipelines.length === 0 ? (
          <p className="text-xs text-muted-foreground">No pipelines yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {pipelines.map((p) => {
              const on = !disabled.has(p.id);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium text-foreground">{p.name}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{p.repo}</span>
                  </span>
                  <StatusPill status={on ? "ok" : "info"} className="w-[54px] justify-center">
                    {on ? "on" : "off"}
                  </StatusPill>
                  <Button size="sm" variant="ghost" disabled={!canWrite || check.isPending} onClick={() => checkToken(p.id)}>
                    <KeyRound /> Check token
                  </Button>
                  <Button size="sm" variant="outline" disabled={!canWrite || update.isPending} onClick={() => toggle(p.id, p.name, !on)}>
                    {on ? "Turn off" : "Turn on"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-foreground">Latest posts</div>
          {comments.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nothing posted yet. The first comment appears when a build triggered by a pull request finishes.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {comments.map((c) => (
                <li key={c.id} className="space-y-1 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill status={c.status === "posted" ? "ok" : "error"} className="w-[60px] justify-center">
                      {c.status}
                    </StatusPill>
                    {c.prUrl ? (
                      <a href={c.prUrl} target="_blank" rel="noreferrer" className="font-medium text-foreground hover:underline">
                        PR #{c.prNumber}
                      </a>
                    ) : (
                      <span className="font-medium text-foreground">PR #{c.prNumber}</span>
                    )}
                    {!projectId && <span className="text-muted-foreground">{c.applicationName ?? c.projectName}</span>}
                    <span className="tabular-nums text-muted-foreground">build #{c.lastRunNumber}</span>
                    <span className="text-muted-foreground">{timeAgo(c.updatedAt)}</span>
                    <span className="ml-auto flex items-center gap-1">
                      {c.commentUrl && (
                        <a href={c.commentUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-info hover:underline">
                          Comment <ExternalLink className="size-3" />
                        </a>
                      )}
                      {c.status === "failed" && (
                        <Button size="sm" variant="ghost" disabled={!canWrite || repost.isPending} onClick={() => retry(c.lastRunId)}>
                          <RefreshCw /> Post again
                        </Button>
                      )}
                    </span>
                  </div>
                  {c.status === "failed" && (
                    <p className="text-error">
                      {c.errorKind === "permission"
                        ? `The git token can read this repository but not comment on it — ${c.permissionHint ?? "give it write access to pull requests"}.`
                        : c.error}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Panel>
  );
}

