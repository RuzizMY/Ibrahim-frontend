"use client";

import { useState } from "react";
import { BookmarkPlus, History, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCreatePageVersion, usePageVersions, useRestorePageVersion } from "@/hooks/api/usePages";
import type { PageVersionSummary } from "@/lib/api";

const KIND_STYLE: Record<PageVersionSummary["kind"], string> = {
  auto: "border-border text-muted-foreground",
  manual: "border-primary text-primary",
  restore: "border-amber-500 text-amber-500",
};

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(iso).toLocaleDateString();
}

/** Rendered into the app's right-hand drawer via useLayoutStore().setRightPanel. */
export function VersionHistoryPanel({ pageId }: { pageId: string }) {
  const { data, isLoading, error } = usePageVersions(pageId, { limit: 50 });
  const createVersion = useCreatePageVersion();
  const restore = useRestorePageVersion();
  const [busyId, setBusyId] = useState<string | null>(null);

  const items = data?.items ?? [];

  return (
    <div className="space-y-4">
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        disabled={createVersion.isPending}
        onClick={() => createVersion.mutate({ id: pageId })}
      >
        <BookmarkPlus className="mr-2 h-3.5 w-3.5" />
        {createVersion.isPending ? "Saving…" : "Save a checkpoint"}
      </Button>

      {isLoading && <p className="text-xs text-muted-foreground">Loading history…</p>}
      {error && <p className="text-xs text-destructive">Could not load history.</p>}

      {!isLoading && items.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-10 text-center">
          <History className="h-6 w-6 text-muted-foreground" />
          <p className="text-sm font-medium">No history yet</p>
          <p className="text-xs text-muted-foreground">
            Snapshots are taken as you edit, and whenever a different person picks the page up.
          </p>
        </div>
      )}

      <ul className="space-y-2">
        {items.map((version) => (
          <li key={version.id} className="rounded-lg border border-border/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">v{version.version}</span>
              <Badge variant="outline" className={KIND_STYLE[version.kind]}>
                {version.kind}
              </Badge>
            </div>
            {version.label && <p className="mt-1 text-xs text-foreground">{version.label}</p>}
            <p className="mt-1 text-xs text-muted-foreground">
              {relativeTime(version.createdAt)} · {version.blockCount} blocks
            </p>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 h-7 px-2 text-xs"
              disabled={busyId === version.id}
              onClick={async () => {
                setBusyId(version.id);
                try {
                  // the server snapshots the pre-restore state first, so this is
                  // itself undoable — no confirmation dialog needed
                  await restore.mutateAsync({ id: pageId, versionId: version.id });
                } finally {
                  setBusyId(null);
                }
              }}
            >
              <RotateCcw className="mr-1.5 h-3 w-3" />
              {busyId === version.id ? "Restoring…" : "Restore"}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
