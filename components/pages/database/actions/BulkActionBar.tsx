"use client";

import { useState } from "react";
import { ChevronLeft, Copy, PencilLine, Trash2, X } from "lucide-react";
import type { DbActionTarget, DbMutation, DbProperty } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { isMutable } from "@/lib/page-database/mutations";
import { useDbView } from "../context";
import { PROPERTY_TYPE_META } from "../properties/icons";
import { Popover } from "../ui/Popover";
import { byPosition } from "../viewDefaults";
import { QuickSetPanel } from "./QuickSetPanel";
import { useDatabaseActions } from "./useDatabaseActions";

/**
 * Floating bar for the current selection: set a property, duplicate, delete
 * (with Undo). "All N matching" targets the view's effective filter instead
 * of ids, so it covers rows that are not loaded yet. Editors only.
 */
export function BulkActionBar({ searching }: { searching: boolean }) {
  const { database, selection, effectiveFilter } = useDbView();
  const actions = useDatabaseActions(database);
  const [setOpen, setSetOpen] = useState(false);
  const [property, setProperty] = useState<DbProperty | null>(null);

  const count = selection.all ? selection.loaded.total : selection.ids.size;
  if (!selection.enabled || count === 0) return null;

  const target = (): DbActionTarget =>
    selection.all ? { filter: effectiveFilter } : { rowIds: [...selection.ids] };
  const apply = async (set: DbMutation[]) => {
    setSetOpen(false);
    setProperty(null);
    await actions.update(target(), set);
  };
  const mutable = [...database.properties].sort(byPosition).filter((p) => isMutable(p.type));
  // search is not part of the filter, so "all matching" would over-reach while searching
  const canSelectAll = !selection.all && !searching && selection.loaded.total > count;

  return (
    <div
      role="toolbar"
      aria-label="Bulk actions"
      className="fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-xl border border-border bg-popover px-2 py-1.5 text-sm text-popover-foreground shadow-xl"
    >
      <span className="px-2 font-medium tabular-nums">
        {selection.all ? `All ${count} matching` : `${count} selected`}
      </span>
      {canSelectAll && (
        <Button variant="ghost" size="xs" onClick={selection.selectAllMatching}>
          Select all {selection.loaded.total}
        </Button>
      )}
      <div className="mx-1 h-5 w-px bg-border" />

      <Popover
        open={setOpen}
        onOpenChange={(open) => {
          setSetOpen(open);
          if (!open) setProperty(null);
        }}
        side="top"
        className="w-72"
        trigger={
          <Button variant="ghost" size="sm" disabled={actions.pending}>
            <PencilLine /> Set property
          </Button>
        }
      >
        {property ? (
          <div className="flex flex-col gap-1">
            <button
              type="button"
              className="flex items-center gap-1 px-1 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setProperty(null)}
            >
              <ChevronLeft className="h-3.5 w-3.5" /> {property.name}
            </button>
            <QuickSetPanel databaseId={database.id} property={property} onApply={(set) => void apply(set)} />
          </div>
        ) : (
          <ul className="flex flex-col">
            {mutable.map((p) => {
              const Icon = PROPERTY_TYPE_META[p.type].icon;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setProperty(p)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-elev-3 focus-visible:bg-muted focus-visible:outline-none"
                  >
                    <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="truncate">{p.name}</span>
                  </button>
                </li>
              );
            })}
            {mutable.length === 0 && <li className="px-2 py-1 text-xs text-muted-foreground">No editable properties.</li>}
          </ul>
        )}
      </Popover>

      <Button variant="ghost" size="sm" disabled={actions.pending} onClick={() => void actions.duplicate(target())}>
        <Copy /> Duplicate
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="text-error hover:text-error"
        disabled={actions.pending}
        onClick={async () => {
          const result = await actions.archive(target());
          if (result) selection.clear();
        }}
      >
        <Trash2 /> Delete
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Clear selection (Esc)" onClick={selection.clear}>
        <X />
      </Button>
    </div>
  );
}
