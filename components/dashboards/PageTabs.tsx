"use client";

// PLAN_12 D3 §14 — pages.
//
// A dashboard is a list of pages and always has at least one, so a dashboard
// from before D3 shows a single "Overview" tab that behaves exactly as the old
// single grid did. The tab strip only becomes chrome worth its space once a
// second page exists or the reader is editing.

import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { DashboardPage } from "@/lib/api/endpoints/dashboards";
import { confirmAction } from "@/components/ops";

export interface PageTabsProps {
  pages: DashboardPage[];
  activePageId: string;
  editing: boolean;
  onSelect: (pageId: string) => void;
  onAdd: () => void;
  onRename: (pageId: string, name: string) => void;
  onRemove: (pageId: string) => void;
  onMove: (pageId: string, delta: number) => void;
}

export function PageTabs({
  pages,
  activePageId,
  editing,
  onSelect,
  onAdd,
  onRename,
  onRemove,
  onMove,
}: PageTabsProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");

  // One page and nothing to arrange: the strip would be a tab bar with one tab.
  if (pages.length <= 1 && !editing) return null;

  const commitRename = () => {
    if (renamingId && draftName.trim()) onRename(renamingId, draftName.trim());
    setRenamingId(null);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-2.5">
      {pages.map((page, index) => {
        const active = page.id === activePageId;
        return (
          <div
            key={page.id}
            className={cn(
              "group flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors duration-200",
              active ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
            )}
          >
            {renamingId === page.id ? (
              <Input
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") setRenamingId(null);
                }}
                className="h-6 w-32 text-xs"
              />
            ) : (
              <button
                type="button"
                onClick={() => onSelect(page.id)}
                onDoubleClick={() => {
                  if (!editing) return;
                  setRenamingId(page.id);
                  setDraftName(page.name);
                }}
                className="cursor-pointer"
                title={editing ? "Double-click to rename" : undefined}
              >
                {page.name}
              </button>
            )}

            {editing && active && (
              <span className="flex items-center gap-0.5">
                <button
                  type="button"
                  title="Move left"
                  disabled={index === 0}
                  onClick={() => onMove(page.id, -1)}
                  className="cursor-pointer text-fg-subtle hover:text-foreground disabled:opacity-30"
                >
                  <ChevronLeft className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Move right"
                  disabled={index === pages.length - 1}
                  onClick={() => onMove(page.id, 1)}
                  className="cursor-pointer text-fg-subtle hover:text-foreground disabled:opacity-30"
                >
                  <ChevronRight className="h-3 w-3" />
                </button>
                {pages.length > 1 && (
                  <button
                    type="button"
                    title="Delete this page and its panels"
                    onClick={() => {
                      void (async () => {
                        if (
                          await confirmAction({
                            title: `Delete page "${page.name}"?`,
                            description: `Its ${page.panels.length} panel(s) are removed with it.`,
                            confirmLabel: "Delete page",
                            tone: "danger",
                          })
                        ) {
                          onRemove(page.id);
                        }
                      })();
                    }}
                    className="cursor-pointer text-fg-subtle hover:text-error"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            )}
          </div>
        );
      })}

      {editing && (
        <button
          type="button"
          onClick={onAdd}
          className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-fg-subtle transition-colors duration-200 hover:text-foreground"
        >
          <Plus className="h-3.5 w-3.5" />
          Page
        </button>
      )}
    </div>
  );
}
