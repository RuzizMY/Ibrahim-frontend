"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Filter row above a list (Lucent): the active chip is a solid --brand
 * segment with white text (same as an active tab); inactive chips are bare text. Counts
 * ride beside the label in tabular figures.
 */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  right,
  className,
  size = "sm",
}: {
  options: { value: T; label: ReactNode; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  right?: ReactNode;
  className?: string;
  /** `md` = 32px chips, the height of the search and selects in a `ListToolbar` */
  size?: "sm" | "md";
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2 sm:px-4", className)}>
      {/* Often used as a page's tab row: on a phone the chips scroll sideways on
          one line rather than wrapping into a block of tabs. */}
      <div className="flex min-w-0 items-center gap-1.5 max-md:max-w-full max-md:overflow-x-auto max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden">
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(o.value)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-sm transition-colors duration-150",
                size === "md" ? "h-8 px-2.5" : "h-7",
                active
                  ? "border-brand bg-brand font-medium text-brand-foreground shadow-xs"
                  : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              {o.label}
              {o.count != null && (
                <span className={cn("text-xs tabular-nums", active ? "text-brand-foreground/75" : "text-muted-foreground")}>
                  {o.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {right && <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}
