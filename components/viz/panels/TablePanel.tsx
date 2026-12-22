"use client";

// PLAN_12 D2 — the table panel.
//
// Two modes, one component. When the panel carries a query model the server
// pages and sorts it (`controls`), so a table over a million rows fetches
// twenty; without one there is nothing to page THROUGH — the raw dataset query
// already returned everything the source would give — so it sorts and pages
// what it holds and says which it is doing. Cell formatting comes from the
// semantic layer, so a currency column is a currency column in every panel.

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { formatValue } from "@/lib/viz-format";
import type { PanelRenderProps } from "@/components/viz/panel-types";
import type { VizField } from "@/lib/viz-types";
import { PanelMessage } from "./shared";

const DEFAULT_PAGE_SIZE = 20;

export function TablePanel({ dataset, config, height, controls, onMarkClick }: PanelRenderProps) {
  const table = config.table ?? {};
  const pageSize = controls?.pageSize ?? table.pageSize ?? DEFAULT_PAGE_SIZE;

  // Local state is the fallback path only; with `controls` the server owns both.
  const [localSort, setLocalSort] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);
  const [localOffset, setLocalOffset] = useState(0);

  const columns = useMemo<VizField[]>(() => {
    if (!dataset) return [];
    const chosen = table.columns ?? [];
    if (chosen.length === 0) return dataset.fields;
    // A configured column that the query stopped returning is dropped, not
    // rendered as a column of dashes.
    return chosen.map((key) => dataset.fields.find((f) => f.key === key)).filter((f): f is VizField => !!f);
  }, [dataset, table.columns]);

  const sort = controls ? controls.sort : localSort;

  const rows = useMemo(() => {
    if (!dataset) return [];
    if (controls) return dataset.rows; // the server already sorted and paged
    const source = [...dataset.rows];
    if (sort) {
      const dir = sort.direction === "asc" ? 1 : -1;
      source.sort((a, b) => {
        const left = a[sort.key];
        const right = b[sort.key];
        if (typeof left === "number" && typeof right === "number") return (left - right) * dir;
        return String(left ?? "").localeCompare(String(right ?? "")) * dir;
      });
    }
    return source.slice(localOffset, localOffset + pageSize);
  }, [dataset, controls, sort, localOffset, pageSize]);

  if (!dataset) return <PanelMessage text="No data yet." height={height} />;
  if (columns.length === 0) return <PanelMessage text="This query returned no columns." height={height} />;

  const total = dataset.rows.length;
  const offset = controls ? controls.offset : localOffset;
  const hasMore = controls ? controls.hasMore : offset + pageSize < total;
  const canBack = offset > 0;

  const onSort = (key: string) => {
    if (controls) {
      controls.onSort(key);
      return;
    }
    setLocalSort((current) =>
      current?.key === key
        ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "desc" },
    );
    setLocalOffset(0);
  };

  const goto = (next: number) => (controls ? controls.onOffset(next) : setLocalOffset(next));

  return (
    <div className="flex h-full flex-col" style={{ minHeight: 80 }}>
      <div className="min-h-0 flex-1 overflow-auto">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-elev-2">
            <TableRow>
              {columns.map((column) => (
                <TableHead
                  key={column.key}
                  onClick={() => onSort(column.key)}
                  className={cn(
                    "cursor-pointer select-none whitespace-nowrap text-[11px] font-normal text-fg-subtle transition-colors hover:text-foreground",
                    column.kind === "metric" && "text-right",
                  )}
                >
                  <span className="inline-flex items-center gap-1">
                    {column.label}
                    {sort?.key === column.key &&
                      (sort.direction === "asc" ? (
                        <ArrowUp className="size-3" />
                      ) : (
                        <ArrowDown className="size-3" />
                      ))}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => (
              <TableRow
                key={index}
                // Clicking a row filters by its first DIMENSION: the metrics on
                // the row are the answer, not the thing being asked about.
                onClick={() => {
                  const dimension = columns.find((c) => c.kind === "dimension");
                  const value = dimension ? row[dimension.key] : undefined;
                  if (dimension && (typeof value === "string" || typeof value === "number")) {
                    onMarkClick?.({ field: dimension.key, value });
                  }
                }}
                className={cn(
                  "border-border",
                  table.striped && index % 2 === 1 && "bg-elev-2/60",
                  onMarkClick && "cursor-pointer",
                )}
              >
                {columns.map((column, ci) => (
                  <TableCell
                    key={column.key}
                    className={cn(
                      "text-xs",
                      // First column is the row's name; the rest are its values.
                      ci === 0 ? "text-foreground" : "text-muted-foreground",
                      table.wrap ? "whitespace-normal" : "max-w-[280px] truncate whitespace-nowrap",
                      column.kind === "metric" && "text-right tabular-nums",
                    )}
                  >
                    {formatValue(row[column.key], { field: column, override: config.format })}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {rows.length === 0 && <PanelMessage text="No rows." height={80} />}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border pt-2 tabular-nums text-[11px] text-fg-subtle">
        <span className="truncate">
          {controls?.loading ? (
            <span className="inline-flex items-center gap-1">
              <Loader2 className="size-3 animate-spin" /> loading
            </span>
          ) : (
            <>
              rows {offset + 1}–{offset + rows.length}
              {!controls && ` of ${total}`}
              {!controls && hasMore && " (from what the dataset returned)"}
            </>
          )}
        </span>
        <span className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canBack}
            onClick={() => goto(Math.max(offset - pageSize, 0))}
            className="cursor-pointer rounded-md border border-border p-1 text-muted-foreground transition-colors duration-200 hover:border-border-strong hover:bg-elev-3 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="size-3" />
          </button>
          <button
            type="button"
            disabled={!hasMore}
            onClick={() => goto(offset + pageSize)}
            className="cursor-pointer rounded-md border border-border p-1 text-muted-foreground transition-colors duration-200 hover:border-border-strong hover:bg-elev-3 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="size-3" />
          </button>
        </span>
      </div>
    </div>
  );
}
