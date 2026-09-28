"use client";

import type { ReactElement, ReactNode, RefObject } from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { cn } from "@/lib/utils";

/**
 * Thin popover over @base-ui (components/ui has no popover yet). Either pass a
 * `trigger` element, or control `open` and position against an `anchor` —
 * table cells use the latter so the cell itself stays a plain focusable button.
 */
export function Popover({
  open,
  onOpenChange,
  trigger,
  anchor,
  side = "bottom",
  align = "start",
  sideOffset = 4,
  className,
  children,
  nativeTrigger = true,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactElement;
  anchor?: RefObject<Element | null>;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  className?: string;
  children: ReactNode;
  /** false when `trigger` is not a <button> (e.g. a div cell) */
  nativeTrigger?: boolean;
}) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={(next) => onOpenChange?.(next)}>
      {trigger && <PopoverPrimitive.Trigger render={trigger} nativeButton={nativeTrigger} />}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner
          className="isolate z-50 outline-none"
          side={side}
          align={align}
          sideOffset={sideOffset}
          anchor={anchor}
        >
          <PopoverPrimitive.Popup
            className={cn(
              "max-h-(--available-height) w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none",
              className,
            )}
          >
            {children}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
