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
    <div className="flex items-stretch border-b border-border bg-card shrink-0 overflow-x-auto">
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
              "group flex items-center gap-1.5 h-9 pl-3 pr-2 text-xs cursor-pointer select-none whitespace-nowrap border-r border-border/60 border-b-2 transition-colors",
              active
                ? "border-b-primary bg-background text-foreground"
                : "border-b-transparent text-muted-foreground hover:bg-muted/50",
            )}
          >
            <Icon className={cn("h-3.5 w-3.5 shrink-0", active ? "text-primary" : "opacity-60")} />
            <span className="font-mono max-w-[220px] truncate">{t.index}</span>
            <button
              aria-label={`Close ${t.index}`}
              onClick={(e) => {
                e.stopPropagation();
                onClose(t.id);
              }}
              className={cn(
                "shrink-0 rounded p-0.5 text-muted-foreground hover:text-destructive hover:bg-muted",
                active ? "opacity-70" : "opacity-0 group-hover:opacity-100",
              )}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
