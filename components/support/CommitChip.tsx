"use client";

import { GitCommitHorizontal } from "lucide-react";
import { segmentCommitTokens } from "@/lib/support/commit-token";
import { cn } from "@/lib/utils";

/**
 * What a commit token renders as.
 *
 * The values come from the `support_case_links` snapshot the server built when it
 * found the token — not from the text — so a chip shows what the server actually
 * read, and keeps showing it after the branch is force-pushed.
 */
export interface CommitSnapshot {
  shortSha?: string;
  message?: string;
  repo?: string;
  branch?: string | null;
  author?: string;
  at?: string | null;
  url?: string;
  runStatus?: string | null;
  degraded?: boolean;
}

/** Same colour vocabulary as a build's status badge, at chip scale. */
const DOT: Record<string, string> = {
  ready: "bg-emerald-500",
  building: "bg-amber-500",
  error: "bg-destructive",
  queued: "bg-muted-foreground",
  canceled: "bg-muted-foreground",
};

function Chip({ sha, snapshot }: { sha: string; snapshot?: CommitSnapshot }) {
  const shortSha = snapshot?.shortSha || sha.slice(0, 7);
  const title = [snapshot?.repo, snapshot?.message, snapshot?.author].filter(Boolean).join(" · ");
  const body = (
    <span
      title={title || shortSha}
      className={cn(
        "inline-flex items-center gap-1 rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 align-baseline font-mono text-[11px] text-foreground",
        snapshot?.url && "hover:border-border hover:bg-muted",
      )}
    >
      <GitCommitHorizontal className="h-3 w-3 text-muted-foreground" />
      {shortSha}
      {snapshot?.runStatus && (
        <span className={cn("h-1.5 w-1.5 rounded-full", DOT[snapshot.runStatus] ?? DOT.queued)} />
      )}
    </span>
  );

  // No snapshot yet — the link row has not landed, or the provider was down. Show
  // the short sha, never the raw token: rendering the scaffolding would defeat
  // the whole point of having a chip.
  if (!snapshot?.url) return body;
  return (
    <a href={snapshot.url} target="_blank" rel="noopener noreferrer">
      {body}
    </a>
  );
}

/**
 * A plain-text body with its commit tokens rendered as chips.
 *
 * Text segments are spans, so the container's `whitespace-pre-wrap` still governs
 * the layout exactly as it did when this was a single `<p>`.
 */
export function CommitTokenText({
  text,
  snapshots,
  className,
}: {
  text: string;
  /** keyed by `projectId:sha` — the link row's targetId */
  snapshots: Map<string, CommitSnapshot>;
  className?: string;
}) {
  const segments = segmentCommitTokens(text);
  return (
    <p className={className}>
      {segments.map((seg, i) =>
        seg.kind === "text" ? (
          <span key={i}>{seg.text}</span>
        ) : (
          <Chip key={i} sha={seg.sha} snapshot={snapshots.get(seg.targetId)} />
        ),
      )}
    </p>
  );
}
