"use client";

import { useDeferredValue, useState } from "react";
import { useRouter } from "next/navigation";
import { LayoutTemplate, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { usePageTemplates } from "@/hooks/api/usePageTemplates";
import { cn } from "@/lib/utils";
import { TemplateCard } from "./TemplateCard";
import { TemplatePreviewPane } from "./TemplatePreviewPane";
import { categoryLabel } from "./shared";

/**
 * The template gallery: filter + grid on the left, preview + create on the
 * right. Creating navigates straight to the new root page, so the first thing
 * the user sees is the workspace they just built.
 */
export function TemplateGalleryDialog({
  open,
  onOpenChange,
  parentId = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** build the tree under this page; null = top level */
  parentId?: string | null;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const deferredQ = useDeferredValue(q.trim());

  const { data, isLoading, error } = usePageTemplates({
    q: deferredQ || undefined,
    category: category ?? undefined,
  });
  const items = data?.items ?? [];
  const categories = data?.categories ?? [];
  // the selection follows the list, so a re-captured version or a rename shows up
  const selected = items.find((t) => t.id === selectedId) ?? items[0] ?? null;

  const close = (next: boolean) => {
    if (!next) {
      setQ("");
      setCategory(null);
      setSelectedId(null);
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex h-[85vh] max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
        <div className="border-b border-border/60 px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <LayoutTemplate className="h-4 w-4 text-muted-foreground" />
            New from template
          </DialogTitle>
          <DialogDescription className="text-xs">
            Builds a ready-to-use page tree{parentId ? " under this page" : ""} — views, starter rows and all.
          </DialogDescription>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="flex max-h-[45%] min-w-0 flex-col border-b border-border/60 md:max-h-none md:w-[46%] md:border-r md:border-b-0">
            <div className="space-y-3 border-b border-border/60 p-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search templates…"
                  className="pl-8"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[null, ...categories].map((c) => (
                  <button
                    key={c ?? "all"}
                    type="button"
                    onClick={() => setCategory(c)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                      category === c
                        ? "border-primary/60 bg-primary/15 text-primary"
                        : "border-border/60 text-muted-foreground hover:bg-accent/40 hover:text-foreground",
                    )}
                  >
                    {c ? categoryLabel(c) : "All"}
                  </button>
                ))}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {isLoading && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="h-24 animate-pulse rounded-lg bg-muted/40" />
                  ))}
                </div>
              )}
              {error && <p className="text-sm text-destructive">Could not load templates.</p>}
              {!isLoading && !error && items.length === 0 && (
                <div className="flex flex-col items-center gap-2 py-12 text-center">
                  <LayoutTemplate className="h-8 w-8 text-muted-foreground" />
                  <p className="text-sm font-medium">No templates match</p>
                  <p className="text-sm text-muted-foreground">Try another search or category.</p>
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {items.map((t) => (
                  <TemplateCard
                    key={t.id}
                    template={t}
                    selected={selected?.id === t.id}
                    onSelect={() => setSelectedId(t.id)}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="min-h-0 min-w-0 flex-1">
            {selected ? (
              <TemplatePreviewPane
                key={selected.id}
                template={selected}
                parentId={parentId}
                onCreated={(rootId) => {
                  close(false);
                  router.push(`/pages/${rootId}`);
                }}
                onDeleted={() => setSelectedId(null)}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Pick a template to preview it.
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
