"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Segmented filter row above a list. Active = elev-3 fill + fg; inactive =
 * no fill, fg-subtle. No border, no underline.
 */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  right,
  className,
}: {
  options: { value: T; label: ReactNode; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2.5 sm:px-4", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors duration-200",
              active ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
            )}
          >
            {o.label}
            {o.count != null && <span className="text-[11px] tabular-nums text-fg-subtle">{o.count}</span>}
          </button>
        );
      })}
      {right && <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}
