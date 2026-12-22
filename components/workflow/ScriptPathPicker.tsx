"use client";

// Picking the script a task runs, instead of typing it.
//
// A path typed from memory is wrong for one of three boring reasons — a typo, a
// stale directory, or the wrong host — and today every one of them surfaces as a
// 127 at 3am. Browsing uses the file listing PLAN_2 P6 already built, so this
// adds no new host capability: `file-list` is a signed, allowlisted command, and
// a node that does not permit it simply cannot be browsed.
//
// Every listing is a real command against a live host, so nothing here is
// speculative: the browser reads a directory only when it is open and pointed at
// one, and the check runs when asked.

import { useState } from "react";
import { ArrowUp, Check, File as FileIcon, Folder, FolderOpen, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useNodeFiles } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import type { FileEntry } from "@/lib/api/endpoints/infra";
import { Pill } from "@/components/ops";

const parentOf = (path: string): string => {
  const trimmed = path.replace(/\/+$/, "");
  const cut = trimmed.lastIndexOf("/");
  return cut <= 0 ? "/" : trimmed.slice(0, cut);
};

const basenameOf = (path: string): string => path.replace(/\/+$/, "").split("/").pop() ?? "";

const joinPath = (dir: string, name: string): string => `${dir.replace(/\/+$/, "")}/${name}`;

/** A path the task can be checked at: relative ones only resolve against a cwd. */
function absolutePath(value: string, cwd: string | undefined): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/")) return trimmed;
  if (!cwd?.trim()) return null;
  return joinPath(cwd.trim(), trimmed.replace(/^\.\//, ""));
}

function formatSize(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** What a check concluded. `unknown` is "we have not looked", not "it is fine". */
type CheckState =
  | { state: "unknown" }
  | { state: "checking" }
  | { state: "found"; entry: FileEntry }
  | { state: "wrong-type"; entry: FileEntry }
  | { state: "missing"; dir: string; truncated: boolean }
  | { state: "error"; message: string };

export function ScriptPathPicker({
  nodeId,
  cwd,
  value,
  onChange,
}: {
  /** the exact host this task targets; absent for a role tag or a container */
  nodeId?: string;
  cwd?: string;
  value: string;
  onChange: (path: string) => void;
}) {
  const [browsing, setBrowsing] = useState(false);
  const [check, setCheck] = useState<CheckState>({ state: "unknown" });

  const resolved = absolutePath(value, cwd);
  // enabled:false — this query only ever runs from the button
  const listing = useNodeFiles(nodeId ?? "", resolved ? parentOf(resolved) : "/", false);

  async function runCheck() {
    if (!nodeId || !resolved) return;
    setCheck({ state: "checking" });
    try {
      const result = await listing.refetch({ throwOnError: true });
      const data = result.data;
      if (!data) {
        setCheck({ state: "error", message: "The host returned no listing." });
        return;
      }
      const name = basenameOf(resolved);
      const entry = data.items.find((item) => item.name === name);
      if (!entry) {
        setCheck({ state: "missing", dir: parentOf(resolved), truncated: data.truncated });
      } else if (entry.type === "dir") {
        setCheck({ state: "wrong-type", entry });
      } else {
        setCheck({ state: "found", entry });
      }
    } catch (err) {
      setCheck({
        state: "error",
        message: isApiError(err) ? err.message : err instanceof Error ? err.message : "The host could not be read.",
      });
    }
  }

  const commit = (next: string) => {
    onChange(next);
    setCheck({ state: "unknown" });
  };

  return (
    <div className="space-y-2">
      <Label className="text-xs">Script path</Label>
      <div className="flex gap-2">
        <Input
          value={value}
          onChange={(e) => commit(e.target.value)}
          placeholder={cwd ? "jobs/sync.py" : "/srv/api/jobs/sync.py"}
          className="h-8 text-xs"
        />
        <Button
          variant="outline"
          size="sm"
          className="h-8 shrink-0"
          disabled={!nodeId}
          onClick={() => setBrowsing(true)}
        >
          <FolderOpen className="size-3.5" />
          Browse
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-8 shrink-0"
          disabled={!nodeId || !resolved || check.state === "checking"}
          onClick={runCheck}
        >
          {check.state === "checking" ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Check
        </Button>
      </div>

      {!nodeId && (
        <p className="text-[11px] text-fg-subtle">
          Browsing reads one host. Pick a specific host under &ldquo;Runs on&rdquo; to browse and check — a role
          tag or a container image has no single filesystem to look at.
        </p>
      )}
      {nodeId && !resolved && value.trim() && (
        <p className="text-[11px] text-fg-subtle">
          Relative to the executor&apos;s working directory — set one under &ldquo;Runs on&rdquo; to check this
          path, or make it absolute.
        </p>
      )}

      {check.state === "found" && (
        <p className="tabular-nums text-[11px] text-ok">
          Found · {check.entry.type === "link" ? "symlink" : "file"}
          {check.entry.mode ? ` · ${check.entry.mode}` : ""}
          {check.entry.size !== null ? ` · ${formatSize(check.entry.size)}` : ""}
        </p>
      )}
      {check.state === "wrong-type" && (
        <p className="text-[11px] text-error">That path is a directory, not a script.</p>
      )}
      {check.state === "missing" && (
        <p className="text-[11px] text-error">
          Not in {check.dir} on this host.
          {check.truncated ? " The listing was truncated, so it may be further down a very large directory." : ""}
        </p>
      )}
      {check.state === "error" && <p className="text-[11px] text-error">{check.message}</p>}

      {browsing && nodeId && (
        <BrowseDialog
          nodeId={nodeId}
          startAt={resolved ? parentOf(resolved) : (cwd?.trim() || "/")}
          onClose={() => setBrowsing(false)}
          onPick={(path) => {
            commit(path);
            setBrowsing(false);
          }}
        />
      )}
    </div>
  );
}

/**
 * A read-only twin of the node file browser: no upload, no delete, no preview.
 * A picker that could also destroy a file on the host would be a different tool.
 */
function BrowseDialog({
  nodeId,
  startAt,
  onClose,
  onPick,
}: {
  nodeId: string;
  startAt: string;
  onClose: () => void;
  onPick: (path: string) => void;
}) {
  const [dir, setDir] = useState(startAt || "/");
  const listing = useNodeFiles(nodeId, dir);
  const items = listing.data?.items ?? [];
  const dirs = items.filter((i) => i.type === "dir").sort((a, b) => a.name.localeCompare(b.name));
  const files = items.filter((i) => i.type !== "dir").sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold tracking-tight">Pick a script</DialogTitle>
          <DialogDescription>
            Each directory is one signed <code className="font-mono text-xs">file-list</code> command on the host, so a
            node whose policy withholds it cannot be browsed here.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            disabled={dir === "/"}
            onClick={() => setDir(parentOf(dir))}
          >
            <ArrowUp className="size-4" />
          </Button>
          <Input
            value={dir}
            onChange={(e) => setDir(e.target.value)}
            className="h-8 text-xs"
          />
        </div>

        <ScrollArea className="h-72 rounded-lg border border-border bg-elev-2">
          {listing.isFetching && (
            <div className="flex items-center gap-2 p-3 text-xs text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" />
              Reading {dir} on the host…
            </div>
          )}
          {listing.isError && !listing.isFetching && (
            <div className="flex items-start gap-2 p-3 text-xs text-error">
              <X className="mt-0.5 size-3.5 shrink-0" />
              <span>{isApiError(listing.error) ? listing.error.message : "The host could not be read."}</span>
            </div>
          )}
          {!listing.isFetching && !listing.isError && items.length === 0 && (
            <p className="p-3 text-xs text-fg-subtle">Nothing here.</p>
          )}
          <div className="divide-y divide-border">
            {dirs.map((entry) => (
              <button
                key={entry.name}
                className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-foreground transition-colors duration-200 hover:bg-elev-3"
                onClick={() => setDir(joinPath(dir, entry.name))}
              >
                <Folder className="size-3.5 shrink-0 text-fg-subtle" />
                <span className="truncate tabular-nums">{entry.name}</span>
              </button>
            ))}
            {files.map((entry) => (
              <button
                key={entry.name}
                className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-muted-foreground transition-colors duration-200 hover:bg-elev-3"
                onClick={() => onPick(joinPath(dir, entry.name))}
              >
                <FileIcon className="size-3.5 shrink-0 text-fg-subtle" />
                <span className="truncate tabular-nums">{entry.name}</span>
                <span className="ml-auto shrink-0 tabular-nums text-[11px] text-fg-subtle">
                  {entry.mode ?? ""} {formatSize(entry.size)}
                </span>
                {entry.type === "link" && (
                  <Pill className="shrink-0 px-2 py-0 text-[11px]">link</Pill>
                )}
              </button>
            ))}
          </div>
        </ScrollArea>

        {listing.data?.truncated && (
          <p className="text-[11px] text-warn">
            This directory was truncated — type the path directly if what you want is not listed.
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => onPick(dir)} disabled={dir === "/"}>
            <Check className="size-3.5" />
            Use this path
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
