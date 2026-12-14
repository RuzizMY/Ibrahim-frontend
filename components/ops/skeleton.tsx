// Loading placeholders shaped like the content they stand in for. One block
// primitive (`Skeleton`) and a few compositions that mirror the kit's real
// surfaces — a KPI strip, a list, a table, a chart card, a whole page — so a
// screen keeps its layout while the API answers instead of collapsing to a
// spinner and jumping when the data lands.
//
// Colour is the nested-surface token (`bg-elev-2`), never a hue: a skeleton is
// not a state. The pulse stops under prefers-reduced-motion.

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { KpiRow } from "./kpi";

/**
 * The one placeholder block. Size it with classes (`h-4 w-24`, `size-8`).
 * Hidden from assistive tech, unless given an `aria-label` — then it is the
 * region's own "Loading …" announcement (`role="status"`, `aria-busy`).
 */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  const announced = props["aria-label"] != null;
  return (
    <div
      data-slot="skeleton"
      {...(announced ? { role: "status", "aria-busy": true } : { "aria-hidden": true })}
      className={cn("animate-pulse rounded-md bg-elev-2 motion-reduce:animate-none", className)}
      {...props}
    />
  );
}

/** A number still on its way — drop-in for a KPI `value` (replaces `"…"`). */
export function ValueSkeleton({ className }: { className?: string }) {
  return <Skeleton className={cn("inline-block h-[1em] w-12 align-middle", className)} />;
}

/** Wraps a block of placeholders so assistive tech hears one "Loading" instead of nothing. */
function Busy({ label = "Loading", className, children }: { label?: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={className}>
      {children}
    </div>
  );
}

// Varied widths read as text; identical bars read as a stripe pattern.
const WIDTHS = ["w-2/5", "w-3/5", "w-1/3", "w-1/2", "w-2/3", "w-1/4"];

/** Lines of text: the last one shorter, as a paragraph's is. */
export function TextSkeleton({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <Busy className={cn("space-y-2", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-3", i === lines - 1 && lines > 1 ? "w-2/5" : "w-full")} />
      ))}
    </Busy>
  );
}

/** A `KpiRow` of `count` tiles: label, value, hint. */
export function KpiRowSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <KpiRow className={className}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} role="status" aria-busy="true" aria-label="Loading" className="flex min-w-0 flex-col gap-2.5 p-4">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-6 w-16" />
          <Skeleton className="h-3 w-24" />
        </div>
      ))}
    </KpiRow>
  );
}

/** Rows of a list: a leading mark, a name + a muted line, a trailing chip. The `QueryState` default. */
export function ListSkeleton({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <Busy className={cn("divide-y divide-border", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-3">
          <Skeleton className="size-7 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className={cn("h-3.5", WIDTHS[i % WIDTHS.length])} />
            <Skeleton className={cn("h-3", WIDTHS[(i + 3) % WIDTHS.length], "opacity-60")} />
          </div>
          <Skeleton className="h-5 w-[74px] shrink-0" />
        </div>
      ))}
    </Busy>
  );
}

/** A table: a muted header row and `rows` body rows over `columns` cells. */
export function TableSkeleton({
  rows = 6,
  columns = 4,
  roomy = false,
  className,
}: {
  rows?: number;
  columns?: number;
  /** Match `<Table className="table-roomy">` (~50px rows). */
  roomy?: boolean;
  className?: string;
}) {
  const cols = Array.from({ length: columns }, (_, c) => c);
  return (
    <Busy className={cn("w-full overflow-hidden", className)}>
      <div className="flex h-10 items-center gap-4 border-b border-border px-4">
        {cols.map((c) => (
          <Skeleton key={c} className={cn("h-3 opacity-60", c === 0 ? "flex-[2]" : "flex-1")} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className={cn("flex items-center gap-4 border-b border-border px-4 last:border-b-0", roomy ? "h-[50px]" : "h-9")}>
          {cols.map((c) => (
            <div key={c} className={cn(c === 0 ? "flex-[2]" : "flex-1")}>
              <Skeleton className={cn("h-3", c === 0 ? WIDTHS[(r + 1) % WIDTHS.length] : WIDTHS[(r + c) % WIDTHS.length])} />
            </div>
          ))}
        </div>
      ))}
    </Busy>
  );
}

/** A `ChartCard`-shaped placeholder: title + headline, then a plot area of `height` px. */
export function ChartSkeleton({ height = 160, className }: { height?: number; className?: string }) {
  return (
    <Busy className={cn("surface-highlight flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-3 w-12" />
      </div>
      <Skeleton className="w-full rounded-lg" style={{ height }} />
    </Busy>
  );
}

/** A card with a title and a few lines — for panels whose shape is mostly text. */
export function CardSkeleton({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("surface-highlight space-y-4 rounded-xl border border-border bg-card p-4", className)}>
      <Skeleton className="h-4 w-1/3" />
      <TextSkeleton lines={lines} />
    </div>
  );
}

/**
 * A whole page while its route loads: heading, KPI strip, two charts, a table
 * in a tray. Same container and padding as a real page (`@container … p-3 sm:p-4`).
 */
export function PageSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("@container w-full space-y-5 p-3 sm:p-4", className)}>
      <div className="space-y-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-3.5 w-80 max-w-full opacity-60" />
      </div>
      <KpiRowSkeleton />
      <div className="grid gap-4 @3xl:grid-cols-2">
        <ChartSkeleton />
        <ChartSkeleton />
      </div>
      <div className="rounded-xl border border-border bg-muted/50 p-1.5">
        <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
          <TableSkeleton rows={6} columns={5} roomy />
        </div>
      </div>
    </div>
  );
}
