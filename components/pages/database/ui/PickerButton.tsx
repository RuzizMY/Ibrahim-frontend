"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover } from "./Popover";

/** A select-like button that opens a picker popover (options, people, rows). */
export function PickerButton({
  label,
  ariaLabel,
  children,
  className,
}: {
  label: ReactNode;
  ariaLabel: string;
  /** the picker; receives `close` so single-choice pickers can dismiss */
  children: (close: () => void) => ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          aria-label={ariaLabel}
          className={cn(
            "flex h-7 w-full min-w-0 items-center justify-between gap-1 rounded-md border border-input bg-transparent px-1.5 text-left text-xs outline-none focus-visible:border-ring dark:bg-input/30",
            className,
          )}
        >
          {label ?? <span className="text-muted-foreground">Select…</span>}
          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
        </button>
      }
    >
      {children(() => setOpen(false))}
    </Popover>
  );
}
