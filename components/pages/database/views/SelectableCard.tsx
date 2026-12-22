"use client";

import type { HTMLAttributes, ReactNode } from "react";
import type { DbRow } from "@/lib/api";
import { cn } from "@/lib/utils";
import { RowActionsButton, RowContextMenu } from "../actions/RowActions";
import { useDbView } from "../context";
import { SelectCheckbox, useCardSelect } from "./shared";

/**
 * A row rendered as a card or list line with the shared affordances: hover
 * checkbox and ⌘/Ctrl/Shift-click selection, a "⋯" quick-action menu, and
 * the same menu on right-click. Extra element props (drag handlers…) pass through.
 */
export function SelectableCard({
  row,
  as = "article",
  className,
  children,
  ...rest
}: {
  row: DbRow;
  as?: "article" | "li";
  className?: string;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "children" | "className">) {
  const { database, editable } = useDbView();
  const { selected, anySelected, onClickCapture } = useCardSelect(row.id);
  const Tag = as;
  const label = row.title || "Untitled";

  return (
    <RowContextMenu database={database} row={row} editable={editable}>
      <Tag
        {...rest}
        aria-selected={editable ? selected : undefined}
        onClickCapture={onClickCapture}
        className={cn("group/card relative", selected && "ring-2 ring-primary/60", className)}
      >
        <div className="absolute top-1.5 right-1.5 z-[1] flex items-center gap-1">
          <SelectCheckbox
            rowId={row.id}
            label={label}
            className={cn(!anySelected && "opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100")}
          />
          <RowActionsButton
            database={database}
            row={row}
            editable={editable}
            className="h-5 w-5 opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
          />
        </div>
        {children}
      </Tag>
    </RowContextMenu>
  );
}
