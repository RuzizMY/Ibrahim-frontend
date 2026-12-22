"use client";

// The New Application wizard's folder browser. Detection looks a bounded
// distance into a repository (the workspace globs, or two levels of folders,
// at most 60 of them); this is how somebody reaches the application it did not
// list — deeper, past the bound, or in a folder no rule recognizes — by walking
// the tree instead of typing a path from memory.

import { useState } from "react";
import { ChevronRight, Folder, FolderOpen, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRepoFolders } from "@/hooks/api/useApplications";
import { cn } from "@/lib/utils";

export function RepoFolderBrowser({
  connectionId,
  repo,
  gitRef,
  current,
  onPick,
}: {
  connectionId: string;
  repo: string;
  gitRef: string;
  /** the root directory picked now, highlighted where it is listed */
  current: string;
  onPick: (path: string) => void;
}) {
  const [path, setPath] = useState("");
  const q = useRepoFolders({ connectionId, repo, ref: gitRef, path });
  const segments = path ? path.split("/") : [];
  const folders = q.data?.folders ?? [];

  return (
    <div className="space-y-2 rounded-md border border-border bg-card p-2.5">
      <div className="flex min-w-0 items-center gap-1 text-xs">
        <button
          type="button"
          onClick={() => setPath("")}
          className={cn("shrink-0 rounded px-1 hover:bg-accent", path ? "text-muted-foreground" : "text-foreground")}
        >
          {repo.split("/")[1] ?? repo}
        </button>
        {segments.map((seg, i) => (
          <span key={i} className="flex min-w-0 items-center gap-1">
            <ChevronRight className="size-3 shrink-0 text-fg-subtle" />
            <button
              type="button"
              onClick={() => setPath(segments.slice(0, i + 1).join("/"))}
              className={cn(
                "truncate rounded px-1 hover:bg-accent",
                i === segments.length - 1 ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {seg}
            </button>
          </span>
        ))}
        <span className="flex-1" />
        <Button size="sm" variant="outline" className="h-7 shrink-0 text-xs" onClick={() => onPick(path)}>
          {path ? "Use this folder" : "Use repository root"}
        </Button>
      </div>

      <div className="max-h-64 overflow-y-auto">
        {q.isLoading ? (
          <div className="flex items-center gap-2 px-1 py-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Reading folders…
          </div>
        ) : q.error ? (
          <div className="px-1 py-2 text-xs text-error">Could not read this folder: {(q.error as Error).message}</div>
        ) : q.data && !q.data.supported ? (
          <div className="px-1 py-2 text-xs text-muted-foreground">
            This git provider cannot list folders. Type the folder in the field below.
          </div>
        ) : folders.length === 0 ? (
          <div className="px-1 py-2 text-xs text-muted-foreground">No folders inside — use this one or go back.</div>
        ) : (
          <ul className="divide-y divide-border">
            {folders.map((f) => {
              const name = f.split("/").pop() ?? f;
              const active = current === f;
              return (
                <li key={f} className="flex items-center gap-2 py-1">
                  <button
                    type="button"
                    onClick={() => setPath(f)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                    title={`Open ${f}`}
                  >
                    {active ? (
                      <FolderOpen className="size-3.5 shrink-0 text-foreground" />
                    ) : (
                      <Folder className="size-3.5 shrink-0 text-fg-subtle" />
                    )}
                    <span className={cn("truncate", active && "text-foreground")}>{name}</span>
                    <ChevronRight className="ml-auto size-3 shrink-0 text-fg-subtle" />
                  </button>
                  <Button size="sm" variant="ghost" className="h-6 shrink-0 px-2 text-xs" onClick={() => onPick(f)}>
                    Use
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
