"use client";

import { useEffect, useRef, useState } from "react";
import { Ellipsis, ExternalLink, Trash2 } from "lucide-react";
import type { DbRow } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { RowIcon } from "../cells/chips";
import { useRowActions } from "../context";

/** Fetches the next cursor page when scrolled into view; a button as the keyboard/no-IO fallback. */
export function LoadMore({
  hasMore,
  loading,
  onLoad,
}: {
  hasMore: boolean;
  loading: boolean;
  onLoad: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onLoadRef = useRef(onLoad);
  useEffect(() => {
    onLoadRef.current = onLoad;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el || !hasMore || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) onLoadRef.current();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore]);

  if (!hasMore) return null;
  return (
    <div ref={ref} className="flex justify-center py-2">
      <Button variant="ghost" size="xs" disabled={loading} onClick={onLoad}>
        {loading ? "Loading…" : "Load more"}
      </Button>
    </div>
  );
}

/**
 * A row's title: click edits it in place for editors (Enter/blur saves,
 * Escape cancels); the "Open" affordance and viewers' click go to the row page.
 */
export function TitleCell({ row, editable, className }: { row: DbRow; editable: boolean; className?: string }) {
  const { rename, openRow } = useRowActions();
  const [draft, setDraft] = useState<string | null>(null);

  if (draft !== null) {
    return (
      <input
        autoFocus
        aria-label="Row title"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== row.title) rename(row.id, draft);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setDraft(null);
        }}
        className="h-full min-h-8 w-full rounded-sm bg-background px-2 text-sm font-medium outline-none ring-2 ring-ring/60"
      />
    );
  }

  return (
    <div className={cn("group/title flex h-full min-h-8 min-w-0 items-center gap-1.5 px-2", className)}>
      <RowIcon icon={row.icon} />
      <button
        type="button"
        className="min-w-0 flex-1 truncate text-left text-sm font-medium outline-none focus-visible:underline"
        onClick={() => (editable ? setDraft(row.title) : openRow(row.id))}
        title={row.title || "Untitled"}
      >
        {row.title || <span className="text-muted-foreground">Untitled</span>}
      </button>
      <Button
        variant="outline"
        size="xs"
        className="opacity-0 group-hover/title:opacity-100 focus-visible:opacity-100"
        onClick={() => openRow(row.id)}
        aria-label={`Open ${row.title || "Untitled"}`}
      >
        <ExternalLink /> Open
      </Button>
    </div>
  );
}

/** "…" menu for a row: open, delete (rows are pages — delete archives the page). */
export function RowMenu({ row, editable, className }: { row: DbRow; editable: boolean; className?: string }) {
  const { openRow, deleteRow } = useRowActions();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${row.title || "Untitled"}`} className={className} />
        }
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-40">
        <DropdownMenuItem onClick={() => openRow(row.id)}>
          <ExternalLink /> Open page
        </DropdownMenuItem>
        {editable && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => deleteRow(row.id)}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function EmptyRows({ filtered }: { filtered: boolean }) {
  return (
    <p className="px-3 py-6 text-center text-sm text-muted-foreground">
      {filtered ? "No rows match this view’s filters." : "No rows yet."}
    </p>
  );
}
