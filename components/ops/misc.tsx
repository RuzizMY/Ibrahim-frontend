import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Fades the top and bottom of a scrolling list. */
export function EdgeFade({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("edge-fade relative overflow-hidden", className)} {...props} />;
}

/** Meta parts joined by a subtle middle dot: `DEP-4821 · 2m`. */
export function Meta({ parts, className }: { parts: ReactNode[]; className?: string }) {
  const shown = parts.filter((p) => p != null && p !== false && p !== "");
  return (
    <span className={cn("tabular-nums text-xs text-muted-foreground", className)}>
      {shown.map((p, i) => (
        <span key={i}>
          {i > 0 && " · "}
          {p}
        </span>
      ))}
    </span>
  );
}

/** Centered empty state on the grid backdrop. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative flex flex-col items-center justify-center overflow-hidden rounded-lg px-6 py-14 text-center", className)}>
      <div aria-hidden className="grid-backdrop pointer-events-none absolute inset-0" />
      <div className="relative flex flex-col items-center">
        {icon && (
          <div className="mb-3 flex size-10 items-center justify-center rounded-lg border-2 border-background bg-muted text-muted-foreground shadow-[0_1px_3px_0_rgba(0,0,0,0.14)] dark:border dark:border-border [&_svg]:size-5">
            {icon}
          </div>
        )}
        <p className="text-base font-semibold text-foreground">{title}</p>
        {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
        {action && <div className="mt-4">{action}</div>}
      </div>
    </div>
  );
}

/**
 * A header legend — `● Completed  ● In progress  ● Target` — for a card's `meta`
 * slot. `color` is any CSS colour, usually a chart token: `var(--chart-1)`.
 */
export function LegendDots({
  items,
  className,
}: {
  items: { label: ReactNode; color: string }[];
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", className)}>
      {items.map((it, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}
