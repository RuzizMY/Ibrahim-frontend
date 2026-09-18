"use client";

import { useState } from "react";
import { FileText, Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { PageIcon } from "@/lib/api";
import { usePageSearch, usePages } from "@/hooks/api/usePages";
import { cn } from "@/lib/utils";

export interface PickedPage {
  id: string;
  title: string;
}

interface Candidate {
  id: string;
  title: string;
  icon: PageIcon | null;
}

/**
 * Pick a page to link to. Empty query lists recently updated pages; typing
 * switches to full-text search. The page being edited is excluded.
 */
export function LinkedPagePicker({
  open,
  onOpenChange,
  onPick,
  excludeId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (page: PickedPage) => void;
  excludeId?: string;
}) {
  const [term, setTerm] = useState("");
  const [active, setActive] = useState(0);
  const search = usePageSearch(term, { limit: 20 });
  const recent = usePages({ limit: 20 });

  const source: Candidate[] = term.trim() ? (search.data?.items ?? []) : (recent.data?.items ?? []);
  const items = source.filter((p) => p.id !== excludeId);

  const close = (next: boolean) => {
    if (!next) {
      setTerm("");
      setActive(0);
    }
    onOpenChange(next);
  };

  const pick = (c: Candidate) => {
    close(false);
    onPick({ id: c.id, title: c.title || "Untitled" });
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-xl p-0">
        <DialogTitle className="sr-only">Link to a page</DialogTitle>
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <Input
            autoFocus
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              setActive(0);
            }}
            placeholder="Link to a page…"
            className="border-0 bg-transparent focus-visible:ring-0"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => Math.min(i + 1, items.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter" && items[active]) {
                e.preventDefault();
                pick(items[active]!);
              }
            }}
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-2">
          {!term.trim() && items.length > 0 && (
            <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">Recently updated</p>
          )}
          {items.length === 0 && (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">
              {term.trim() ? `No pages match “${term}”.` : "No pages yet."}
            </p>
          )}
          {items.map((c, i) => (
            <button
              key={c.id}
              type="button"
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(c)}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm",
                i === active ? "bg-accent" : "hover:bg-accent/50",
              )}
            >
              <span className="shrink-0 text-base leading-none">
                {c.icon?.kind === "emoji" ? c.icon.value : <FileText className="h-4 w-4 text-muted-foreground" />}
              </span>
              <span className="truncate text-foreground">{c.title || "Untitled"}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
