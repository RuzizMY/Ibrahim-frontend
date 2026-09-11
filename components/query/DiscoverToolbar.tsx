"use client";

/**
 * The dense toolbar strip every Discover screen wears above its results. Shell
 * plus a few named parts, not a configuration object: what sits in a SQL
 * toolbar (Add row · Apply · page size) and what sits in a Mongo one
 * (Basic/Advanced) have nothing in common but the strip they sit on.
 */

import type { ComponentType, ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function DiscoverToolbar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-1.5 px-3 h-10 border-b border-border/40 bg-card shrink-0", className)}>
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
    <span className="text-xs text-muted-foreground flex items-center gap-1 shrink-0 font-mono min-w-0">
      <Icon className="h-3.5 w-3.5 mr-0.5 shrink-0" />
      {segments.map((s, i) => (
        <span key={`${s}-${i}`} className="flex items-center gap-1 min-w-0">
          {i > 0 && <ChevronRight className="h-3 w-3 mx-0.5 shrink-0" />}
          <span className={cn("truncate", i === segments.length - 1 && "text-foreground font-semibold")}>{s}</span>
        </span>
      ))}
      {badge && (
        <Badge variant="outline" className="text-[10px] font-mono shrink-0 ml-1">
          {badge}
        </Badge>
      )}
    </span>
  );
}

export function ToolbarDivider() {
  return <div className="w-px h-4 bg-border/50 mx-1" />;
}

export function ToolbarSpacer() {
  return <div className="flex-1" />;
}

export function ToolbarCount({ children }: { children: ReactNode }) {
  return (
    <Badge variant="outline" className="text-xs border-border/50 font-mono shrink-0 h-6 tabular-nums">
      {children}
    </Badge>
  );
}
