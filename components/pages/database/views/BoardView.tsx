"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { DbRow } from "@/lib/api";
import { useDatabaseRows } from "@/hooks/api";
import { cn } from "@/lib/utils";
import {
  GROUPABLE_TYPES,
  lanesFor,
  lanesOfValue,
  valueForLaneMove,
  valueForNewInLane,
} from "@/lib/page-database/board";
import { OptionPill, RowIcon } from "../cells/chips";
import { useDbView, useRegisterRows, useRowActions } from "../context";
import { useWorkspaceMembers } from "../useWorkspaceMembers";
import { MiniSelect } from "../ui/MiniSelect";
import { CardProperties } from "./CardProperties";
import { SelectableCard } from "./SelectableCard";
import { EmptyRows, LoadMore } from "./shared";

/**
 * Kanban lanes from the group-by property. Dragging a card to another lane
 * PATCHes that one cell (native HTML5 drag — @dnd-kit is not a dependency).
 */
export function BoardView() {
  const { database, config, editable, visible, queryBase, setConfig } = useDbView();
  const actions = useRowActions();
  const { members } = useWorkspaceMembers();
  const rows = useDatabaseRows(database.id, { ...queryBase, limit: 200 });
  useRegisterRows(rows.items, rows.total);
  const [drag, setDrag] = useState<{ rowId: string; fromLane: string } | null>(null);
  const [overLane, setOverLane] = useState<string | null>(null);

  const groupable = database.properties.filter((p) => GROUPABLE_TYPES.includes(p.type));
  const groupBy = groupable.find((p) => p.id === config.groupByPropertyId) ?? null;
  const lanes = groupBy ? lanesFor(groupBy, members) : [];

  // plain computation — the React Compiler memoizes this component
  const byLane = new Map<string, DbRow[]>(lanes.map((l) => [l.id, []]));
  if (groupBy) {
    const ids = new Set(lanes.map((l) => l.id));
    for (const row of rows.items) {
      for (const lane of lanesOfValue(groupBy, row.properties[groupBy.id], ids)) byLane.get(lane)?.push(row);
    }
  }

  if (!groupBy) {
    return (
      <div className="flex flex-col items-start gap-2 rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
        <p>
          {groupable.length
            ? "Choose a property to group the board by."
            : "A board groups rows by a select, status, person or checkbox property — add one first."}
        </p>
        {editable && groupable.length > 0 && (
          <MiniSelect
            ariaLabel="Group board by"
            value={null}
            placeholder="Group by…"
            options={groupable.map((p) => ({ value: p.id, label: p.name }))}
            onChange={(groupByPropertyId) => setConfig({ groupByPropertyId })}
            className="w-48"
          />
        )}
      </div>
    );
  }

  const cardProps = visible.filter((p) => p.id !== groupBy.id);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-3 overflow-x-auto pb-2">
        {lanes.map((lane) => {
          const cards = byLane.get(lane.id) ?? [];
          return (
            <section
              key={lane.id}
              aria-label={lane.label}
              className={cn(
                "flex w-64 shrink-0 flex-col gap-1.5 rounded-lg bg-muted/25 p-1.5",
                overLane === lane.id && drag?.fromLane !== lane.id && "ring-2 ring-primary/50",
              )}
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOverLane(lane.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverLane(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setOverLane(null);
                if (!drag || drag.fromLane === lane.id) return setDrag(null);
                const row = rows.items.find((r) => r.id === drag.rowId);
                if (row) {
                  actions.updateCell(row.id, groupBy.id, valueForLaneMove(groupBy, row.properties[groupBy.id], drag.fromLane, lane.id));
                }
                setDrag(null);
              }}
            >
              <header className="flex items-center justify-between gap-2 px-1">
                <span className="flex min-w-0 items-center gap-1.5">
                  <OptionPill name={lane.label} color={lane.color} />
                  <span className="text-xs text-muted-foreground">{cards.length}</span>
                </span>
                {editable && (
                  <button
                    type="button"
                    aria-label={`New row in ${lane.label}`}
                    className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => {
                      const v = valueForNewInLane(groupBy, lane.id);
                      void actions.createRow(v === undefined ? {} : { [groupBy.id]: v });
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
              </header>
              {cards.map((row) => (
                <SelectableCard
                  key={`${lane.id}:${row.id}`}
                  row={row}
                  draggable={editable}
                  onDragStart={(e) => {
                    setDrag({ rowId: row.id, fromLane: lane.id });
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", row.id);
                  }}
                  onDragEnd={() => {
                    setDrag(null);
                    setOverLane(null);
                  }}
                  className={cn(
                    "rounded-md border border-border/60 bg-card p-2 pr-12 shadow-xs",
                    editable && "cursor-grab active:cursor-grabbing",
                    drag?.rowId === row.id && "opacity-50",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => actions.openRow(row.id)}
                    className="flex w-full min-w-0 items-center gap-1.5 text-left text-sm font-medium hover:underline"
                  >
                    <RowIcon icon={row.icon} />
                    <span className="truncate">{row.title || "Untitled"}</span>
                  </button>
                  <CardProperties row={row} properties={cardProps} schema={database.properties} relatedPages={rows.relatedPages} />
                </SelectableCard>
              ))}
              {editable && (
                <button
                  type="button"
                  className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => {
                    const v = valueForNewInLane(groupBy, lane.id);
                    void actions.createRow(v === undefined ? {} : { [groupBy.id]: v });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> New
                </button>
              )}
            </section>
          );
        })}
      </div>
      {!rows.isLoading && rows.items.length === 0 && <EmptyRows filtered={Boolean(queryBase.search || config.filter)} />}
      <LoadMore hasMore={rows.hasMore} loading={rows.isLoadingMore} onLoad={() => void rows.loadMore()} />
    </div>
  );
}
