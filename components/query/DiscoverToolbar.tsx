"use client";

/**
 * The dense toolbar strip every Discover screen wears above its results. Shell
 * plus a few named parts, not a configuration object: what sits in a SQL
 * toolbar (Add row · Apply · page size) and what sits in a Mongo one
 * (Basic/Advanced) have nothing in common but the strip they sit on.
 */

import type { ComponentType, ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function DiscoverToolbar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap md:flex-nowrap items-center gap-1.5 px-3 min-h-10 py-1.5 md:py-0 md:h-10 border-b border-border bg-card shrink-0", className)}>
      {children}
    </div>
  );
}

/** `icon db › table` — the last segment is the thing you are looking at. */
export function ToolbarTitle({
  icon: Icon,
  segments,
  badge,
}: {
  icon: ComponentType<{ className?: string }>;
  segments: string[];
  badge?: string;
}) {
  return (
    <span className="text-xs text-fg-subtle flex items-center gap-1 shrink-0 tabular-nums min-w-0">
      <Icon className="size-3.5 mr-0.5 shrink-0 text-fg-subtle" />
      {segments.map((s, i) => (
        <span key={`${s}-${i}`} className="flex items-center gap-1 min-w-0">
          {i > 0 && <ChevronRight className="size-3 mx-0.5 shrink-0 text-fg-subtle/60" />}
          <span className={cn("truncate", i === segments.length - 1 && "text-foreground font-medium")}>{s}</span>
        </span>
      ))}
      {badge && (
        <span className="ml-1 inline-flex h-5 shrink-0 items-center rounded border border-border bg-elev-2 px-1.5 tabular-nums text-[11px] text-fg-subtle">
          {badge}
        </span>
      )}
    </span>
  );
}

export function ToolbarDivider() {
  return <div className="w-px h-4 bg-border mx-1 shrink-0" />;
}

export function ToolbarSpacer() {
  return <div className="flex-1" />;
}

export function ToolbarCount({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-6 shrink-0 items-center text-[11px] tabular-nums text-fg-subtle">
      {children}
    </span>
  );
}
