"use client";

import { FileText } from "lucide-react";
import type { PropertySchema, ViewConfig, ViewRow } from "@/lib/blocknote/viewModel";

/** What every view body receives from the frame. */
export interface ViewBodyProps {
  config: ViewConfig;
  rows: ViewRow[];
  schema: PropertySchema;
  editable: boolean;
  onOpen: (rowId: string) => void;
  /** create a child page under the source, optionally pre-setting properties */
  onCreate: (properties?: Record<string, unknown>) => void;
  /** replace one row's properties (kanban drag); resolves once the list has refetched */
  onUpdateProperties: (row: ViewRow, properties: Record<string, unknown>) => Promise<unknown>;
}

export function RowIcon({ icon, className = "h-3.5 w-3.5" }: { icon: unknown; className?: string }) {
  const emoji =
    icon && typeof icon === "object" && (icon as { kind?: unknown }).kind === "emoji"
      ? String((icon as { value?: unknown }).value ?? "")
      : "";
  if (emoji) return <span className="shrink-0 text-sm leading-none">{emoji}</span>;
  return <FileText className={`${className} shrink-0 text-muted-foreground`} />;
}

export function EmptyRows({ editable }: { editable: boolean }) {
  return (
    <p className="px-3 py-6 text-center text-xs text-muted-foreground">
      No pages match this view.{editable ? " Use “New” to add one." : ""}
    </p>
  );
}
