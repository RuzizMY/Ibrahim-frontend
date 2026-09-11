"use client";

/**
 * The one results grid every Discover screen draws — SQL, Mongo, Elasticsearch
 * and the telemetry log explorer.
 *
 * It owns the CHROME (dense `text-xs` table, sticky header, sticky left gutter
 * with row number · select checkbox · expand icon, row hover/selection states)
 * and nothing else: what a cell CONTAINS is a per-column render prop, because a
 * SQL cell is an editable input with dirty shading, a Mongo cell is a JSON
 * fragment and an ES summary cell is the whole `_source`. Folding those into
 * one renderer would be a switch on the source type in the middle of the grid.
 *
 * Expanding a row is the gutter icon, never the row: a click on the row is how
 * somebody selects the text in a cell.
 */

import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { PanelRightOpen } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

export interface GridColumn<T> {
  /** Stable key — also the default header text. */
  key: string;
  header?: ReactNode;
  headerClassName?: string;
  cellClassName?: string | ((row: T, index: number) => string | undefined);
  render: (row: T, index: number) => ReactNode;
  onHeaderClick?: (e: MouseEvent<HTMLTableCellElement>) => void;
  onHeaderContextMenu?: (e: MouseEvent<HTMLTableCellElement>) => void;
  onCellDoubleClick?: (row: T, index: number, e: MouseEvent<HTMLTableCellElement>) => void;
}

export interface ResultGridProps<T> {
  columns: GridColumn<T>[];
  rows: T[];
  rowId: (row: T, index: number) => string;

  /** Pass both to show the select gutter. Selection means whatever the caller
   *  says it means — bulk delete in SQL, export scope in Mongo / ES. */
  selected?: Set<string>;
  onSelectedChange?: (next: Set<string>) => void;

  /** Omit to hide the expand icon (a view with no detail drawer). */
  onExpand?: (row: T, index: number) => void;
  expandedId?: string | null;

  /** Extra gutter buttons, revealed on row hover (SQL's edit-in-panel). */
  rowActions?: (row: T, index: number) => ReactNode;

  rowClassName?: (row: T, index: number) => string | undefined;
  rowStyle?: (row: T, index: number) => CSSProperties | undefined;
  onRowClick?: (row: T, index: number, e: MouseEvent<HTMLTableRowElement>) => void;
  onRowContextMenu?: (row: T, index: number, e: MouseEvent<HTMLTableRowElement>) => void;

  /** Offset of the first row, so a paged view numbers 51, 52, … not 1, 2, …. */
  startIndex?: number;
  /** Wrap in the standard scroll container. Off when the caller owns scrolling. */
  scroll?: boolean;
  className?: string;
}

export function ResultGrid<T>({
  columns,
  rows,
  rowId,
  selected,
  onSelectedChange,
  onExpand,
  expandedId,
  rowActions,
  rowClassName,
  rowStyle,
  onRowClick,
  onRowContextMenu,
  startIndex = 0,
  scroll = true,
  className,
}: ResultGridProps<T>) {
  const selectable = !!selected && !!onSelectedChange;
  const ids        = rows.map((r, i) => rowId(r, i));
  const allChecked = selectable && ids.length > 0 && ids.every((id) => selected!.has(id));

  // The gutter is sized for what it actually holds, so a read-only grid does not
  // reserve room for a checkbox it will never draw.
  const gutter = selectable ? (rowActions ? "w-24" : "w-20") : rowActions ? "w-16" : "w-12";

  const toggle = (id: string) => {
    const next = new Set(selected!);
    next.has(id) ? next.delete(id) : next.add(id);
    onSelectedChange!(next);
  };

  const table = (
    <table className="w-full text-xs border-collapse" style={{ minWidth: "max-content" }}>
      <thead className="sticky top-0 z-10">
        <tr className="bg-card border-b border-border/50">
          <th className={cn(gutter, "border-r border-border/40 bg-muted/30 sticky left-0 z-10 text-center px-2 py-1.5")}>
            {selectable && (
              <input
                type="checkbox"
                className="h-3 w-3 accent-primary"
                aria-label="Select all rows on this page"
                checked={allChecked}
                onChange={(e) => onSelectedChange!(e.target.checked ? new Set(ids) : new Set())}
              />
            )}
          </th>
          {columns.map((col) => (
            <th
              key={col.key}
              className={cn(
                "border-r border-border/40 bg-muted/20 text-left font-medium whitespace-nowrap px-2 py-1.5 select-none",
                (col.onHeaderClick || col.onHeaderContextMenu) && "cursor-pointer hover:bg-muted/40",
                col.headerClassName,
              )}
              onClick={col.onHeaderClick}
              onContextMenu={col.onHeaderContextMenu}
            >
              {col.header ?? <span className="font-mono">{col.key}</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => {
          const id  = ids[i];
          const sel = selectable && selected!.has(id);
          return (
            <tr
              key={id}
              className={cn(
                "group border-b border-border/25",
                sel || expandedId === id ? "bg-primary/10" : "hover:bg-muted/20",
                rowClassName?.(row, i),
              )}
              style={rowStyle?.(row, i)}
              onClick={onRowClick ? (e) => onRowClick(row, i, e) : undefined}
              onContextMenu={onRowContextMenu ? (e) => onRowContextMenu(row, i, e) : undefined}
            >
              <td className={cn(gutter, "border-r border-border/40 bg-muted/10 sticky left-0 px-2 h-8")}>
                <div className="flex items-center gap-1 justify-center">
                  {selectable && (
                    <input
                      type="checkbox"
                      className="h-3 w-3 accent-primary shrink-0"
                      aria-label="Select this row"
                      checked={sel}
                      onChange={() => toggle(id)}
                      onClick={(e) => e.stopPropagation()}
                    />
                  )}
                  <span className="text-[10px] text-muted-foreground/40 tabular-nums w-5 text-right">
                    {startIndex + i + 1}
                  </span>
                  {onExpand && (
                    <button
                      type="button"
                      title="Expand this row"
                      className={cn(
                        "shrink-0 transition-colors",
                        expandedId === id ? "text-primary" : "text-muted-foreground/40 hover:text-primary",
                      )}
                      onClick={(e) => { e.stopPropagation(); onExpand(row, i); }}
                    >
                      <PanelRightOpen className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {rowActions?.(row, i)}
                </div>
              </td>
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={cn(
                    "border-r border-border/25 px-2 h-8 max-w-[240px] overflow-hidden whitespace-nowrap",
                    typeof col.cellClassName === "function" ? col.cellClassName(row, i) : col.cellClassName,
                  )}
                  onDoubleClick={col.onCellDoubleClick ? (e) => col.onCellDoubleClick!(row, i, e) : undefined}
                >
                  {col.render(row, i)}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return scroll ? <ScrollArea className={cn("flex-1 min-h-0", className)}>{table}</ScrollArea> : table;
}
