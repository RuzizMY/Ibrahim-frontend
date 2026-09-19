"use client";

import { X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DiscoverTab } from "@/lib/discover-tabs";

/**
 * Horizontal tab strip shared by the ES / SQL / Mongo Discover pages.
 * Purely presentational — the host page owns the tab store.
 */
export function DiscoverTabBar({
  tabs,
  activeId,
  icon: Icon,
  onSelect,
  onClose,
}: {
  tabs: DiscoverTab[];
  activeId: string | null;
  icon: LucideIcon;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
}) {
  return (
    <div className="flex items-center gap-1 px-2 h-9 border-b border-border bg-card shrink-0 overflow-x-auto">
      {tabs.map((t) => {
        const active = t.id === activeId;
        return (
          <div
            key={t.id}
            role="tab"
            aria-selected={active}
            title={`${t.sourceId} / ${t.index}`}
            onClick={() => onSelect(t.id)}
            // Middle-click closes, matching editor/browser tab behaviour.
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                onClose(t.id);
              }
            }}
            className={cn(
              "group flex items-center gap-1.5 h-7 pl-2 pr-1 rounded-md text-xs cursor-pointer select-none whitespace-nowrap transition-colors duration-200",
              active
                ? "bg-elev-3 text-foreground"
                : "text-fg-subtle hover:text-foreground",
            )}
          >
            <Icon className={cn("size-3.5 shrink-0", active ? "text-primary" : "text-fg-subtle")} />
            <span className="tabular-nums max-w-[220px] truncate">{t.index}</span>
            <button
              aria-label={`Close ${t.index}`}
              onClick={(e) => {
                e.stopPropagation();
                onClose(t.id);
              }}
              className={cn(
                "shrink-0 rounded p-0.5 text-fg-subtle hover:text-error hover:bg-elev-2",
                active ? "opacity-70" : "opacity-0 group-hover:opacity-100",
              )}
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
