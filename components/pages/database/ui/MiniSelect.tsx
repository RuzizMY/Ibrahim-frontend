"use client";

import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A compact labelled select on a native <select>. Most of these live inside
 * popovers (filter rows, property settings); a native control cannot be
 * mistaken for an "outside press" by the surrounding popover, and it brings
 * keyboard and screen-reader behaviour for free.
 */
export function MiniSelect<T extends string>({
  value,
  onChange,
  options,
  placeholder = "Select…",
  ariaLabel,
  className,
  disabled,
}: {
  value: T | null | undefined;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
}) {
  const known = value != null && options.some((o) => o.value === value);
  return (
    <span className={cn("relative inline-flex min-w-0", className)}>
      <select
        aria-label={ariaLabel}
        disabled={disabled}
        value={known ? value : ""}
        onChange={(e) => {
          if (e.target.value) onChange(e.target.value as T);
        }}
        className="h-7 w-full min-w-0 appearance-none truncate rounded-md border border-input bg-transparent py-0 pr-6 pl-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50 dark:bg-input/30 dark:[color-scheme:dark]"
      >
        {!known && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-1.5 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
    </span>
  );
}
