"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { usePageSearch } from "@/hooks/api/usePages";
import { cn } from "@/lib/utils";

/**
 * The snippet arrives with <mark> delimiters and no other markup — server-side
 * `plain_text` is derived from text nodes only. It is still rendered as React
 * nodes rather than innerHTML: a stored-XSS bug should require more than one
 * mistake to become exploitable.
 */
function Snippet({ snippet }: { snippet: string }) {
  const parts = snippet.split(/(<mark>|<\/mark>)/g);
  let marked = false;
  return (
    <span className="text-xs text-muted-foreground">
      {parts.map((part, i) => {
        if (part === "<mark>") {
          marked = true;
          return null;
        }
        if (part === "</mark>") {
          marked = false;
          return null;
        }
        return marked ? (
          <mark key={i} className="rounded-sm bg-primary/20 text-foreground">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        );
      })}
    </span>
  );
}

export function PageSearchDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [term, setTerm] = useState("");
  const [active, setActive] = useState(0);
  const { data, isFetching } = usePageSearch(term, { limit: 20 });

  const items = data?.items ?? [];

  useEffect(() => setActive(0), [term]);
  useEffect(() => {
    if (!open) setTerm("");
  }, [open]);

  const go = (id: string) => {
    onOpenChange(false);
    router.push(`/pages/${id}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl p-0">
        <DialogTitle className="sr-only">Search pages</DialogTitle>

        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <Input
            autoFocus
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search pages…"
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
                go(items[active]!.id);
              }
            }}
          />
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {term && !isFetching && items.length === 0 && (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">
              No pages match “{term}”.
            </p>
          )}
          {!term && (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">
              Search titles and page content.
            </p>
          )}

          {items.map((hit, i) => (
            <button
              key={hit.id}
              type="button"
              onMouseEnter={() => setActive(i)}
              onClick={() => go(hit.id)}
              className={cn(
                "flex w-full items-start gap-2 rounded-md px-2 py-2 text-left transition-colors",
                i === active ? "bg-elev-3 text-foreground" : "hover:bg-elev-3",
              )}
            >
              <span className="mt-0.5 shrink-0 text-base leading-none">
                {hit.icon?.kind === "emoji" ? (
                  hit.icon.value
                ) : (
                  <FileText className="h-4 w-4 text-fg-subtle" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] text-foreground">
                  {hit.title || "Untitled"}
                </span>
                {hit.snippet && <Snippet snippet={hit.snippet} />}
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
