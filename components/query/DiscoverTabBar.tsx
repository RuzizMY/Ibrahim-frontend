"use client";

import { useEffect, useRef } from "react";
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
  const stripRef = useRef<HTMLDivElement>(null);

  // Keep the active tab in view when the strip overflows (narrow screens, many
  // tabs). Scrolls the strip only — never the page.
  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!strip || !el) return;
    const s = strip.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    if (e.left < s.left) strip.scrollLeft -= s.left - e.left;
    else if (e.right > s.right) strip.scrollLeft += e.right - s.right;
  }, [activeId, tabs.length]);

  return (
    <div
      ref={stripRef}
      className="flex min-w-0 items-center gap-1 px-2 h-9 border-b border-border bg-card shrink-0 overflow-x-auto max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden"
    >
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
              "group flex max-md:shrink-0 items-center gap-1.5 h-7 pl-2 pr-1 rounded-md text-xs cursor-pointer select-none whitespace-nowrap transition-colors duration-200",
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
                // no hover on touch — keep the close button visible below md
                active ? "opacity-70" : "opacity-0 group-hover:opacity-100 max-md:opacity-70",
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
