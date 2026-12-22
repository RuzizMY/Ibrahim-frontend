"use client";

// Saved views for the telemetry explorers (`/logs` → Advanced): a "Saved" menu and a
// Save button beside the query bar. A view restores what was on screen — the query
// text, every filter with its operator, the picked columns and the window — which is
// more than the Elasticsearch saved-search menu can (it keeps eq/neq filters only).
// Saving under an existing name overwrites that view, after asking.

import { useState } from "react";
import { ChevronDown, Inbox, Save, Trash2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useDeleteTelemetryView, useSaveTelemetryView, useTelemetrySavedViews } from "@/hooks/api/useTelemetry";
import type { SavedViewSignal, TelemetrySavedView } from "@/lib/api/endpoints/telemetry";
import { isApiError } from "@/lib/api/errors";
import { newFilter, type FilterCond, type FilterOp } from "@/lib/query-filter";

/** What a view captures — the explorer hands its current state in and takes a view back out. */
export interface ExplorerViewState {
  query: string;
  filters: FilterCond[];
  columns: string[];
  range: { from: string | null; to: string | null };
}

export function SavedViewsMenu({
  signal,
  current,
  onLoad,
}: {
  signal: SavedViewSignal;
  current: ExplorerViewState;
  onLoad: (view: ExplorerViewState) => void;
}) {
  const views = useTelemetrySavedViews(signal);
  const save = useSaveTelemetryView();
  const remove = useDeleteTelemetryView(signal);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const items = views.data?.items ?? [];
  const active = items.find((v) => v.id === activeId) ?? null;

  const open = (v: TelemetrySavedView) => {
    setActiveId(v.id);
    onLoad({
      query: v.query,
      filters: v.filters.map((f) => ({ ...newFilter(f.column, f.op as FilterOp), value: f.value })),
      columns: v.columns,
      range: { from: v.range.from, to: v.range.to },
    });
    toast.info(`Opened "${v.name}"`);
  };

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const existing = items.find((v) => v.name.toLowerCase() === trimmed.toLowerCase());
    if (
      existing &&
      !(await confirmAction({
        title: `Replace the view "${existing.name}"?`,
        description: "It will open with what is on screen now instead.",
        confirmLabel: "Replace",
      }))
    )
      return;
    try {
      const view = await save.mutateAsync({
        id: existing?.id,
        signal,
        name: existing?.name ?? trimmed,
        query: current.query,
        // a filter still being typed (no column) is not part of the search
        filters: current.filters.filter((f) => f.column).map(({ column, op, value }) => ({ column, op, value })),
        columns: current.columns,
        range: { from: current.range.from ?? "now-24h", to: current.range.to },
      });
      setActiveId(view.id);
      setNaming(false);
      toast.success(`Saved "${view.name}"`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the view");
    }
  };

  const onDelete = async (v: TelemetrySavedView) => {
    try {
      await remove.mutateAsync(v.id);
      if (activeId === v.id) setActiveId(null);
      toast.success(`Deleted "${v.name}"`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not delete the view");
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="inline-flex h-10 max-w-48 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-elev-2 px-4 text-sm font-medium text-foreground outline-none transition-colors select-none hover:bg-elev-3 focus-visible:ring-1 focus-visible:ring-ring">
          <span className="truncate">{active ? active.name : "Saved"}</span>
          <ChevronDown className="ml-2 size-4 shrink-0 text-fg-subtle" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel>Saved views</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-2 py-6 text-center text-fg-subtle">
              <Inbox className="size-5" />
              <span className="text-xs">
                {views.isLoading ? "Loading…" : "No saved views yet. Save keeps the query, filters, columns and time range."}
              </span>
            </div>
          ) : (
            items.map((v) => (
              <DropdownMenuItem key={v.id} onClick={() => open(v)} className="flex items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate">{v.name}</span>
                  <span className="block truncate text-[11px] text-fg-subtle">
                    {[v.query || null, v.filters.length ? `${v.filters.length} filter${v.filters.length === 1 ? "" : "s"}` : null, v.range.from]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Delete ${v.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void onDelete(v);
                  }}
                  className="shrink-0 text-fg-subtle transition-colors hover:text-error"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        variant="outline"
        className="h-10 shrink-0"
        onClick={() => {
          setName(active?.name ?? current.query.slice(0, 60));
          setNaming(true);
        }}
      >
        <Save className="mr-2 size-4" />
        Save
      </Button>

      <Dialog open={naming} onOpenChange={setNaming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Save this view</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="space-y-3"
          >
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Checkout errors" maxLength={120} />
            <p className="text-xs text-muted-foreground">
              Keeps the query, {current.filters.filter((f) => f.column).length} filter
              {current.filters.filter((f) => f.column).length === 1 ? "" : "s"}, the picked columns and the time range.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNaming(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!name.trim() || save.isPending}>
                Save view
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
