"use client";

// One line saying which code something is: branch · short sha · commit message.
// Used wherever a build or deployment is listed, so "I deployed feature-x to
// staging" can be checked against what actually shipped.

import { GitBranch, GitCommitHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

export interface RunCommit {
  sha?: string;
  shortSha?: string;
  message?: string;
  branch?: string | null;
}

/** `PipelineRun.commit` is jsonb on the wire — read the fields it carries, if any. */
export function runCommit(commit: unknown): RunCommit | null {
  if (!commit || typeof commit !== "object") return null;
  const c = commit as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return {
    sha: str(c.sha),
    shortSha: str(c.shortSha),
    message: str(c.message),
    branch: str(c.branch) ?? null,
  };
}

export function CommitLine({
  branch,
  sha,
  message,
  className,
}: {
  branch?: string | null;
  sha?: string | null;
  message?: string | null;
  className?: string;
}) {
  const short = sha ? sha.slice(0, 7) : null;
  const firstLine = message?.split("\n")[0]?.trim() || null;
  if (!branch && !short && !firstLine) return null;
  return (
    <span className={cn("flex min-w-0 items-center gap-2 text-[11px] text-fg-subtle", className)}>
      {branch && (
        <span className="inline-flex shrink-0 items-center gap-1 text-muted-foreground" title={`branch ${branch}`}>
          <GitBranch className="size-3" />
          <span className="max-w-[140px] truncate">{branch}</span>
        </span>
      )}
      {short && (
        <span className="inline-flex shrink-0 items-center gap-1" title={sha ?? undefined}>
          <GitCommitHorizontal className="size-3" />
          <span className="tabular-nums">{short}</span>
        </span>
      )}
      {firstLine && (
        <span className="min-w-0 truncate" title={message ?? undefined}>
          {firstLine}
        </span>
      )}
    </span>
  );
}
