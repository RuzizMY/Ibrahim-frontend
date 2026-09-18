"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ExternalLink } from "lucide-react";
import type { DbRow } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { RowIcon } from "../cells/chips";
import { useDbView, useRowActions } from "../context";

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

/** Selection checkbox for a row/card; shift-click extends the range from the last toggled row. */
export function SelectCheckbox({ rowId, label, className }: { rowId: string; label: string; className?: string }) {
  const { selection } = useDbView();
  if (!selection.enabled) return null;
  const checked = selection.isSelected(rowId);
  return (
    <input
      type="checkbox"
      aria-label={`Select ${label}`}
      checked={checked}
      onChange={() => {}}
      onClick={(e) => {
        e.stopPropagation();
        selection.toggle(rowId, { range: e.shiftKey });
      }}
      className={cn("h-3.5 w-3.5 cursor-pointer accent-primary", className)}
    />
  );
}

/**
 * Card selection by modifier click: ⌘/Ctrl-click toggles, Shift-click extends
 * a range. Runs in the capture phase so the card's own "open" click never
 * fires for a selecting click.
 */
export function useCardSelect(rowId: string) {
  const { selection } = useDbView();
  return {
    selected: selection.isSelected(rowId),
    anySelected: selection.all || selection.ids.size > 0,
    onClickCapture: (e: MouseEvent<HTMLElement>) => {
      if (!selection.enabled || !(e.metaKey || e.ctrlKey || e.shiftKey)) return;
      e.preventDefault();
      e.stopPropagation();
      selection.toggle(rowId, { range: e.shiftKey });
    },
  };
}

export function EmptyRows({ filtered }: { filtered: boolean }) {
  return (
    <p className="px-3 py-6 text-center text-sm text-muted-foreground">
      {filtered ? "No rows match this view’s filters." : "No rows yet."}
    </p>
  );
}
