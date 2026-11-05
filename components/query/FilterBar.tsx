"use client";

import { useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Filter, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  DATE_OPS,
  FILTER_OPS,
  IS_VALUES,
  OP_LABEL,
  formatDateValue,
  isoToLocalInput,
  localInputToIso,
  type FieldDef,
  type FilterOp,
  type SortDir,
} from "@/lib/query-filter";
import type { QueryFilterControl } from "@/hooks/useQueryFilters";

/**
 * Supabase-style column filter + sort bar, shared by the SQL / Mongo / ES
 * Discover pages. All state lives in useQueryFilters(); this component only
 * renders it.
 */
export function FilterBar({
  control,
  fields,
  className,
  emptyText = "No filters applied",
  dateInput = false,
}: {
  control: QueryFilterControl;
  /** Columns offered in the pickers — the page owns where these come from. */
  fields: FieldDef[];
  className?: string;
  emptyText?: string;
  /**
   * Edit a `date` field's value with a date + time picker (stored as an ISO instant).
   * Opt-in: only pages whose backend compares ISO strings correctly turn it on.
   */
  dateInput?: boolean;
}) {
  const {
    filters, sorts, applied, appliedSorts, activeCount,
    open, setOpen, openPanel,
    addFilter, patchFilter, removeFilter,
    addSort, patchSort, removeSort,
    apply, clear,
  } = control;

  const rootRef = useRef<HTMLDivElement>(null);

  // Close on outside click / Escape so host pages don't have to wire it up.
  useEffect(() => {
    if (!open) return;
    // A Select's popup is portalled to <body>: a press or Escape inside one
    // belongs to the panel, not outside it.
    const inSelectPopup = (target: EventTarget | null) =>
      target instanceof Element && target.closest('[data-slot="select-content"]') != null;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node) && !inSelectPopup(e.target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !inSelectPopup(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);

  const noChips = applied.length === 0 && appliedSorts.length === 0;

  const isDate = (column: string) =>
    dateInput && fields.find((c) => c.name === column)?.type === "date";
  // a picker answers "compared to this instant" — like / in / is keep their own inputs
  const usesPicker = (column: string, op: FilterOp) => isDate(column) && DATE_OPS.includes(op);

  return (
    <div className={cn("flex items-center gap-2 px-3 h-10 border-b border-border bg-card shrink-0", className)}>
      <div className="relative shrink-0" ref={rootRef}>
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs gap-1.5 border-border"
          onClick={(e) => {
            e.stopPropagation();
            if (open) setOpen(false);
            else openPanel();
          }}
        >
          <Filter className="size-3.5 text-fg-subtle" />
          Filter &amp; sort
          {activeCount > 0 && (
            <span className="ml-0.5 rounded bg-elev-3 text-foreground px-1.5 text-[11px] tabular-nums">
              {activeCount}
            </span>
          )}
        </Button>

        {open && (
          <div
            className="absolute left-0 top-full mt-1 z-40 w-[560px] max-w-[calc(100vw-2rem)] bg-card border border-border rounded-md shadow-2xl p-3"
            onClick={(e) => e.stopPropagation()}
          >
            {/* ── Filters ── */}
            <div className="flex items-center justify-between mb-2">
              <span className="tabular-nums text-[11px] text-fg-subtle">Filters</span>
              <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs gap-1" onClick={addFilter}>
                <Plus className="h-3 w-3" /> Add
              </Button>
            </div>
            {filters.length === 0 ? (
              <p className="text-xs text-fg-subtle px-1 pb-2">No filters on this view.</p>
            ) : (
              <div className="space-y-2">
                {filters.map((f) => (
                  <div key={f.id} className="flex items-center gap-1.5">
                    <Select
                      value={f.column || null}
                      onValueChange={(v) => {
                        const column = v ?? "";
                        // picking a date field starts at "from this instant", the usual question
                        if (isDate(column) && !isDate(f.column) && !DATE_OPS.includes(f.op)) {
                          patchFilter(f.id, { column, op: "gte", value: "" });
                        } else if (isDate(f.column) !== isDate(column)) {
                          patchFilter(f.id, { column, value: "" });
                        } else {
                          patchFilter(f.id, { column });
                        }
                      }}
                    >
                      <SelectTrigger size="sm" className="w-[38%] text-xs tabular-nums"><SelectValue placeholder="column…" /></SelectTrigger>
                      <SelectContent searchPlaceholder="Search columns…">
                        {fields.map((c) => (
                          <SelectItem key={c.name} value={c.name} className="text-xs">{c.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={f.op} onValueChange={(v) => v && patchFilter(f.id, { op: v as FilterOp })}>
                      <SelectTrigger size="sm" className="w-[32%] text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {FILTER_OPS.map((o) => (
                          <SelectItem key={o.op} value={o.op} className="text-xs">[{o.symbol}] {o.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {f.op === "is" ? (
                      <Select value={f.value || "NULL"} onValueChange={(v) => v && patchFilter(f.id, { value: v })}>
                        <SelectTrigger size="sm" className="flex-1 text-xs tabular-nums"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {IS_VALUES.map((v) => <SelectItem key={v} value={v} className="text-xs">{v}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : usesPicker(f.column, f.op) ? (
                      <Input
                        type="datetime-local"
                        step={1}
                        aria-label={`${f.column} date and time`}
                        className="h-7 flex-1 text-xs tabular-nums [color-scheme:light] dark:[color-scheme:dark]"
                        value={isoToLocalInput(f.value)}
                        onChange={(e) => patchFilter(f.id, { value: localInputToIso(e.target.value) })}
                        onKeyDown={(e) => e.key === "Enter" && apply()}
                      />
                    ) : (
                      <Input
                        className="h-7 text-xs tabular-nums flex-1"
                        placeholder={f.op === "in" ? "a, b, c" : f.op === "like" || f.op === "ilike" ? "%value%" : "value"}
                        value={f.value}
                        onChange={(e) => patchFilter(f.id, { value: e.target.value })}
                        onKeyDown={(e) => e.key === "Enter" && apply()}
                      />
                    )}
                    <button
                      className="text-fg-subtle hover:text-error shrink-0 px-0.5 transition-colors"
                      onClick={() => removeFilter(f.id)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* ── Sort ── */}
            <div className="flex items-center justify-between mt-3 mb-2 pt-2 border-t border-border">
              <span className="tabular-nums text-[11px] text-fg-subtle">Sort</span>
              <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs gap-1" onClick={addSort}>
                <Plus className="h-3 w-3" /> Add
              </Button>
            </div>
            {sorts.length === 0 ? (
              <p className="text-xs text-fg-subtle px-1 pb-2">No sort on this view.</p>
            ) : (
              <div className="space-y-2">
                {sorts.map((s) => (
                  <div key={s.id} className="flex items-center gap-1.5">
                    <Select value={s.column || null} onValueChange={(v) => patchSort(s.id, { column: v ?? "" })}>
                      <SelectTrigger size="sm" className="w-[38%] text-xs tabular-nums"><SelectValue placeholder="column…" /></SelectTrigger>
                      <SelectContent searchPlaceholder="Search columns…">
                        {fields.map((c) => (
                          <SelectItem key={c.name} value={c.name} className="text-xs">{c.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={s.dir} onValueChange={(v) => v && patchSort(s.id, { dir: v as SortDir })}>
                      <SelectTrigger size="sm" className="flex-1 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="asc" className="text-xs">ascending</SelectItem>
                        <SelectItem value="desc" className="text-xs">descending</SelectItem>
                      </SelectContent>
                    </Select>
                    <button
                      className="text-fg-subtle hover:text-error shrink-0 px-0.5 transition-colors"
                      onClick={() => removeSort(s.id)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-1.5 mt-3 pt-2 border-t border-border">
              <Button
                variant="ghost" size="sm" className="h-7 px-2 text-xs"
                onClick={clear}
                disabled={filters.length === 0 && sorts.length === 0}
              >
                Clear
              </Button>
              <Button size="sm" className="h-7 px-3 text-xs gap-1.5" onClick={apply}>
                <Check className="h-3.5 w-3.5" /> Apply
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Active chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {noChips ? (
          <span className="text-xs text-fg-subtle">{emptyText}</span>
        ) : (
          <>
            {applied.map((f) => (
              <span
                key={f.id}
                className="inline-flex items-center h-6 px-2 gap-1 rounded-md border border-border bg-elev-2 tabular-nums text-[11px] shrink-0"
              >
                <span className="text-fg-subtle">{f.column}</span>
                <span className="text-fg-subtle/80">{OP_LABEL[f.op]}</span>
                <span className="truncate max-w-[180px] text-foreground">
                  {f.op === "is"
                    ? (f.value || "NULL")
                    : usesPicker(f.column, f.op)
                      ? formatDateValue(f.value)
                      : f.value}
                </span>
                <button
                  className="text-fg-subtle hover:text-error ml-0.5 transition-colors"
                  onClick={(e) => { e.stopPropagation(); removeFilter(f.id); }}
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
            {appliedSorts.map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center h-6 px-2 gap-1 rounded-md border border-border bg-elev-2 tabular-nums text-[11px] shrink-0"
              >
                <ArrowUpDown className="size-3 text-fg-subtle" />
                <span className="text-foreground">{s.column}</span>
                {s.dir === "desc"
                  ? <ArrowDown className="size-3 text-fg-subtle" />
                  : <ArrowUp className="size-3 text-fg-subtle" />}
                <button
                  className="text-fg-subtle hover:text-error ml-0.5 transition-colors"
                  onClick={(e) => { e.stopPropagation(); removeSort(s.id); }}
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
