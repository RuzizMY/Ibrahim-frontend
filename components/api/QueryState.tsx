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
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Loading…</p>
      </Centered>
    );
  }

  if (isError) {
    const message = isApiError(error)
      ? error.message
      : error instanceof Error
        ? error.message
        : "Something went wrong.";
    return (
      <Centered className={className}>
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10">
          <AlertCircle className="h-5 w-5 text-destructive" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">Could not load this</p>
          <p className="max-w-sm text-sm text-muted-foreground">{message}</p>
        </div>
        {onRetry && (
          <button
            onClick={onRetry}
            className="mt-1 text-sm text-primary hover:underline"
          >
            Try again
          </button>
        )}
      </Centered>
    );
  }

  if (isEmpty) {
    return (
      <Centered className={className}>
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-muted">
          <EmptyIcon className="h-5 w-5 text-muted-foreground" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">{emptyTitle}</p>
          {emptyText && <p className="max-w-sm text-sm text-muted-foreground">{emptyText}</p>}
        </div>
        {emptyAction}
      </Centered>
    );
  }

  return <>{children}</>;
}
