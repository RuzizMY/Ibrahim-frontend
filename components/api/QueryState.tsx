"use client";

// Shared list/detail state wrapper: renders one of loading → error → empty → data.
// Use around any hook-backed view so the four branches aren't re-hand-rolled.
//
//   <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error}
//               isEmpty={items.length === 0} emptyTitle="No data sources">
//     {items.map(...)}
//   </QueryState>

import type { ReactNode } from "react";
import { AlertCircle, Inbox, Loader2, type LucideIcon } from "lucide-react";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { ModuleRestricted } from "@/components/teams/ModuleRestricted";

interface QueryStateProps {
  isLoading: boolean;
  isError?: boolean;
  error?: unknown;
  isEmpty?: boolean;
  /** Custom skeleton to render while loading (falls back to a spinner). */
  skeleton?: ReactNode;
  emptyIcon?: LucideIcon;
  emptyTitle?: string;
  emptyText?: string;
  /** The way out of the empty state — a create button, usually. */
  emptyAction?: ReactNode;
  onRetry?: () => void;
  className?: string;
  children: ReactNode;
}

function Centered({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 py-16 text-center", className)}>
      {children}
    </div>
  );
}

export function QueryState({
  isLoading,
  isError,
  error,
  isEmpty,
  skeleton,
  emptyIcon: EmptyIcon = Inbox,
  emptyTitle = "Nothing here yet",
  emptyText,
  emptyAction,
  onRetry,
  className,
  children,
}: QueryStateProps) {
  if (isLoading) {
    if (skeleton) return <>{skeleton}</>;
    return (
      <Centered className={className}>
        <Loader2 className="size-5 animate-spin text-fg-subtle" />
        <p className="text-[13px] text-muted-foreground">Loading…</p>
      </Centered>
    );
  }

  if (isError) {
    // docs/TEAMS.md — a restricted module is a sentence about access, not a failure
    if (isApiError(error) && error.code === "module_restricted") {
      return <ModuleRestricted module={error.details?.module as string | undefined} className={cn("py-16", className)} />;
    }
    const message = isApiError(error)
      ? error.message
      : error instanceof Error
        ? error.message
        : "Something went wrong.";
    return (
      <EmptyState
        className={cn("py-16", className)}
        icon={<AlertCircle className="text-error" />}
        title="Could not load this"
        description={message}
        action={
          onRetry && (
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onRetry}>
              Try again
            </Button>
          )
        }
      />
    );
  }

  if (isEmpty) {
    return (
      <EmptyState
        className={cn("py-16", className)}
        icon={<EmptyIcon />}
        title={emptyTitle}
        description={emptyText}
        action={emptyAction}
      />
    );
  }

  return <>{children}</>;
}
