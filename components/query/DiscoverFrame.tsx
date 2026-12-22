"use client";

import type { ReactNode } from "react";

import { useDataSource } from "@/hooks/api/useDataSources";
import { cn } from "@/lib/utils";

/**
 * Full-height window chrome for the explorer pages (`/logs`, `/events`, and ES · SQL ·
 * Mongo Discover). The ops `Frame`, minus its body padding: an explorer fills the frame
 * edge to edge and scrolls inside itself, so the body is a flex column, not a padded stack.
 *
 * Only the last crumb is drawn — the topbar breadcrumb already says the rest.
 */
export function DiscoverFrame({
  crumbs,
  right,
  children,
  className,
}: {
  crumbs: ReactNode[];
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-0 flex-1 flex-col p-3 pt-0", className)}>
      <div className="surface-highlight flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-1 tabular-nums text-xs sm:h-9 sm:flex-nowrap sm:gap-3 sm:py-0">
          <span className="flex shrink-0 gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-elev-3" />
            <span className="size-2.5 rounded-full bg-elev-3" />
            <span className="size-2.5 rounded-full bg-elev-3" />
          </span>
          <span className="min-w-0 truncate text-muted-foreground">{crumbs[crumbs.length - 1]}</span>
          {right && <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2 sm:shrink-0 sm:flex-nowrap">{right}</div>}
        </div>
        {children}
      </div>
    </div>
  );
}

/** A data source's name for a crumb — the id until it resolves, never a blank. */
export function useSourceCrumb(sourceId: string | null | undefined) {
  const { data } = useDataSource(sourceId ?? "");
  return data?.name ?? sourceId ?? "";
}
