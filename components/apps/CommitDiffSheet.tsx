"use client";

// What a commit changed, read through the application's own git connection —
// the token stays on the server. Two questions, one sheet: "what is in this
// commit" and "what would deploying it change against what is live". The second
// is the one a deploy decision needs, and it runs in either direction: a commit
// newer than live ADDS changes, an older one takes them back out.

import { ChevronRight, ExternalLink, FileDiff, GitCommit } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EmptyState, FilterChips, Meta, Notice, StatusPill, type Status } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { useAppCommitDiff } from "@/hooks/api/useApplications";
import type { AppChange, CommitDiffFile } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

/** where `change` sits relative to the live commit in the listed history */
export type LiveRelation = "newer" | "older" | "live" | null;

type Mode = "commit" | "live";

const FILE_TONE: Record<CommitDiffFile["status"], Status> = {
  added: "ok",
  removed: "error",
  renamed: "info",
  modified: "warn",
};

const OMITTED: Record<NonNullable<CommitDiffFile["omitted"]>, string> = {
  too_large: "This file's diff is too large to show here.",
  binary: "Binary file — no text diff.",
  budget: "Not shown — this diff is already large. Open it on the provider to see the rest.",
};

/** a file opens by default while the drawn total stays readable */
const AUTO_OPEN_LINES = 2000;

export function CommitDiffSheet({
  appId,
  change,
  liveSha,
  relation,
  open,
  onOpenChange,
  initialMode = "commit",
}: {
  appId: string;
  change: AppChange | null;
  liveSha?: string | null;
  relation: LiveRelation;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialMode?: Mode;
}) {
  const canCompare = !!liveSha && !!change && relation !== "live" && relation !== null;
  const [mode, setMode] = useState<Mode>(initialMode);
  const effective: Mode = canCompare ? mode : "commit";

  // an older commit is compared the other way round: what live has that it lacks
  const rollback = effective === "live" && relation === "older";
  const head = effective === "commit" ? change?.sha : rollback ? liveSha : change?.sha;
  const base = effective === "commit" ? null : rollback ? change?.sha : liveSha;
  const query = useAppCommitDiff(open ? appId : null, head, base);
  const diff = query.data;

  const totals = useMemo(() => {
    let additions = 0;
    let deletions = 0;
    for (const f of diff?.files ?? []) {
      additions += f.additions ?? 0;
      deletions += f.deletions ?? 0;
    }
    return { additions, deletions };
  }, [diff]);

  const providerUrl = diff?.url || (effective === "commit" ? change?.url : "") || "";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-4xl data-[side=right]:sm:max-w-4xl">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle className="truncate">{change?.message.split("\n")[0] ?? "Changes"}</SheetTitle>
          <SheetDescription>
            {effective === "commit"
              ? "What this commit changed, against the commit before it."
              : rollback
                ? `Deploying ${change?.shortSha} takes out what live has and it does not — these changes go away.`
                : `What deploying ${change?.shortSha} adds on top of the version that is live now.`}
          </SheetDescription>
          {change && (
            <Meta className="mt-1" parts={[change.shortSha, change.author, change.at ? new Date(change.at).toLocaleString() : null]} />
          )}
        </SheetHeader>

        {canCompare && (
          <FilterChips<Mode>
            className="px-4 sm:px-6"
            value={effective}
            onChange={setMode}
            options={[
              { value: "commit", label: "This commit" },
              { value: "live", label: relation === "older" ? "Rollback from live" : "Compare with live" },
            ]}
          />
        )}

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <QueryState
            isLoading={query.isLoading}
            isError={query.isError}
            error={query.error}
            isEmpty={!!diff && diff.files.length === 0}
            emptyIcon={FileDiff}
            emptyTitle={effective === "live" ? "Nothing to change" : "No file changes"}
            emptyText={
              effective === "live"
                ? "The live version already contains everything in this commit."
                : "This commit changed no files (a merge or an empty commit)."
            }
            className="py-10"
          >
            {diff && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {diff.files.length} {diff.files.length === 1 ? "file" : "files"}
                    {diff.truncated && "+"}
                    {" · "}
                    <span className="text-ok">+{totals.additions}</span>{" "}
                    <span className="text-error">−{totals.deletions}</span>
                    {diff.commits != null && ` · ${diff.commits} ${diff.commits === 1 ? "commit" : "commits"}`}
                  </p>
                  {providerUrl && (
                    <Button
                      variant="outline"
                      size="xs"
                      render={<a href={providerUrl} target="_blank" rel="noreferrer" />}
                    >
                      <ExternalLink className="size-3.5" />
                      Open on provider
                    </Button>
                  )}
                </div>
                {diff.truncated && (
                  <Notice tone="info">
                    More files changed than the provider lists in one response — open it on the provider for the full list.
                  </Notice>
                )}
                <FileList files={diff.files} />
              </div>
            )}
          </QueryState>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function FileList({ files }: { files: CommitDiffFile[] }) {
  // open files in order until the drawn total gets long; the rest wait for a click
  const autoOpen = useMemo(() => {
    const out = new Set<string>();
    let lines = 0;
    for (const f of files) {
      if (!f.patch) continue;
      const n = f.patch.split("\n").length;
      if (lines + n > AUTO_OPEN_LINES) break;
      lines += n;
      out.add(f.path);
    }
    return out;
  }, [files]);

  if (files.length === 0) {
    return <EmptyState icon={<GitCommit />} title="No file changes" />;
  }
  return (
    <div className="space-y-2">
      {files.map((file) => (
        <FileDiffBlock key={`${file.previousPath ?? ""}→${file.path}`} file={file} defaultOpen={autoOpen.has(file.path)} />
      ))}
    </div>
  );
}

function FileDiffBlock({ file, defaultOpen }: { file: CommitDiffFile; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const hasBody = !!file.patch || !!file.omitted;
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <button
        type="button"
        onClick={() => hasBody && setOpen((o) => !o)}
        className={cn(
          "flex w-full items-center gap-2 px-3 py-2 text-left",
          hasBody && "hover:bg-muted/40",
          open && "border-b border-border",
        )}
      >
        <ChevronRight
          className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90", !hasBody && "invisible")}
        />
        <StatusPill status={FILE_TONE[file.status]} className="w-[66px] justify-center">
          {file.status}
        </StatusPill>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground" title={file.path}>
          {file.previousPath && file.previousPath !== file.path ? (
            <>
              <span className="text-muted-foreground">{file.previousPath} → </span>
              {file.path}
            </>
          ) : (
            file.path
          )}
        </span>
        <span className="shrink-0 text-xs tabular-nums">
          {file.additions != null && <span className="text-ok">+{file.additions}</span>}{" "}
          {file.deletions != null && <span className="text-error">−{file.deletions}</span>}
        </span>
      </button>
      {open &&
        (file.patch ? (
          <PatchView patch={file.patch} />
        ) : file.omitted ? (
          <p className="px-3 py-3 text-xs text-muted-foreground">{OMITTED[file.omitted]}</p>
        ) : null)}
    </div>
  );
}

type PatchLine = { kind: "hunk" | "add" | "del" | "ctx" | "note"; text: string; oldNo: number | null; newNo: number | null };

function parsePatch(patch: string): PatchLine[] {
  const out: PatchLine[] = [];
  let oldNo = 0;
  let newNo = 0;
  for (const text of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (hunk) {
      oldNo = Number(hunk[1]);
      newNo = Number(hunk[2]);
      out.push({ kind: "hunk", text, oldNo: null, newNo: null });
    } else if (text.startsWith("+")) {
      out.push({ kind: "add", text, oldNo: null, newNo: newNo++ });
    } else if (text.startsWith("-")) {
      out.push({ kind: "del", text, oldNo: oldNo++, newNo: null });
    } else if (text.startsWith("\\")) {
      out.push({ kind: "note", text, oldNo: null, newNo: null });
    } else {
      out.push({ kind: "ctx", text, oldNo: oldNo++, newNo: newNo++ });
    }
  }
  return out;
}

const ROW_TONE: Record<PatchLine["kind"], string> = {
  hunk: "bg-info/10 text-info",
  add: "bg-ok/10",
  del: "bg-error/10",
  ctx: "",
  note: "text-muted-foreground italic",
};

function PatchView({ patch }: { patch: string }) {
  const lines = useMemo(() => parsePatch(patch), [patch]);
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full border-collapse font-mono text-[12px] leading-5">
        <tbody>
          {lines.map((line, i) => (
            <tr key={i} className={ROW_TONE[line.kind]}>
              <td className="w-10 select-none px-2 text-right tabular-nums text-muted-foreground/70">{line.oldNo ?? ""}</td>
              <td className="w-10 select-none border-r border-border px-2 text-right tabular-nums text-muted-foreground/70">
                {line.newNo ?? ""}
              </td>
              <td className="whitespace-pre px-3 text-foreground">
                <span className={cn(line.kind === "add" && "text-ok", line.kind === "del" && "text-error", line.kind === "hunk" && "text-info")}>
                  {line.text.slice(0, 1)}
                </span>
                {line.kind === "hunk" ? <span className="text-info">{line.text.slice(1)}</span> : line.text.slice(1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
