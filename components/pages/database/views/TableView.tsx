"use client";

import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { GripVertical, Plus } from "lucide-react";
import type { DbProperty } from "@/lib/api";
import { useDatabaseRows } from "@/hooks/api";
import { cn } from "@/lib/utils";
import { clampWidth } from "@/lib/page-database/board";
import { PropertyCell } from "../cells/PropertyCell";
import { RowActionsButton, RowContextMenu } from "../actions/RowActions";
import { useDbView, useRegisterRows, useRowActions } from "../context";
import { AddPropertyButton } from "../properties/AddPropertyButton";
import { PropertyEditor } from "../properties/PropertyEditor";
import { PROPERTY_TYPE_META } from "../properties/icons";
import { Popover } from "../ui/Popover";
import { EmptyRows, LoadMore, SelectCheckbox, TitleCell } from "./shared";
import { Skeleton } from "@/components/ops";

const DEFAULT_WIDTH = 180;
const TITLE_WIDTH = 280;
const GUTTER = 72;

/**
 * Spreadsheet view. The table scrolls inside its own box so the header can
 * stick; column widths live in view.config.propertyWidths (key "title" for
 * the title column) and are saved when a resize ends.
 */
export function TableView() {
  const { database, config, editable, inline, visible, queryBase, setConfig, selection } = useDbView();
  const actions = useRowActions();
  const rows = useDatabaseRows(database.id, { ...queryBase, limit: 100 });
  useRegisterRows(rows.items, rows.total);
  const allLoadedSelected =
    rows.items.length > 0 && (selection.all || rows.items.every((r) => selection.ids.has(r.id)));
  const someSelected = selection.all || selection.ids.size > 0;
  const [liveWidths, setLiveWidths] = useState<Record<string, number>>({});
  const [dragRow, setDragRow] = useState<string | null>(null);
  const [dropRow, setDropRow] = useState<string | null>(null);

  const widthOf = (id: string) =>
    liveWidths[id] ?? config.propertyWidths?.[id] ?? (id === "title" ? TITLE_WIDTH : DEFAULT_WIDTH);
  const manualOrder = editable && !(config.sorts?.length ?? 0);
  const filtered = Boolean(queryBase.search || config.filter);

  const startResize = (id: string, e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = widthOf(id);
    let latest = startW;
    const onMove = (ev: PointerEvent) => {
      latest = clampWidth(startW + ev.clientX - startX);
      setLiveWidths((w) => ({ ...w, [id]: latest }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (latest !== startW) setConfig({ propertyWidths: { ...config.propertyWidths, [id]: latest } });
      setLiveWidths((w) => {
        const rest = { ...w };
        delete rest[id];
        return rest;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const totalWidth = GUTTER + widthOf("title") + visible.reduce((n, p) => n + widthOf(p.id), 0) + (editable ? 44 : 0);

  return (
    <div className="flex flex-col">
      <div
        className={cn(
          "overflow-auto rounded-lg border border-border",
          inline ? "max-h-[28rem]" : "max-h-[calc(100vh-16rem)] min-h-40",
        )}
      >
        <table className="table-fixed border-separate border-spacing-0 text-[13px]" style={{ width: totalWidth }}>
          <colgroup>
            <col style={{ width: GUTTER }} />
            <col style={{ width: widthOf("title") }} />
            {visible.map((p) => (
              <col key={p.id} style={{ width: widthOf(p.id) }} />
            ))}
            {editable && <col style={{ width: 44 }} />}
          </colgroup>
          <thead className="sticky top-0 z-10 bg-elev-2">
            <tr>
              <th className="border-b border-border pl-2 text-left" aria-label="Select rows">
                {selection.enabled && (
                  <input
                    type="checkbox"
                    aria-label="Select all loaded rows"
                    className="h-3.5 w-3.5 cursor-pointer accent-primary"
                    checked={allLoadedSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someSelected && !allLoadedSelected;
                    }}
                    onChange={() => (allLoadedSelected ? selection.clear() : selection.setIds(rows.items.map((r) => r.id)))}
                  />
                )}
              </th>
              <HeaderCell label="Name" icon={PROPERTY_TYPE_META.text.icon} onResize={(e) => startResize("title", e)} />
              {visible.map((p) => (
                <PropertyHeader key={p.id} property={p} onResize={(e) => startResize(p.id, e)} />
              ))}
              {editable && (
                <th className="border-b border-border px-1 text-left">
                  <AddPropertyButton
                    database={database}
                    onCreated={(id) => {
                      if (config.visiblePropertyIds) setConfig({ visiblePropertyIds: [...config.visiblePropertyIds, id] });
                    }}
                    trigger={
                      <button
                        type="button"
                        aria-label="Add a property"
                        className="flex h-7 w-7 items-center justify-center rounded-md text-fg-subtle hover:bg-elev-3 hover:text-foreground"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    }
                  />
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.items.map((row, index) => {
              const selected = selection.isSelected(row.id);
              return (
                <RowContextMenu key={row.id} database={database} row={row} editable={editable}>
                  <tr
                    aria-selected={selection.enabled ? selected : undefined}
                    className={cn(
                      "group/row transition-colors hover:bg-elev-3",
                      selected && "bg-primary/5 hover:bg-primary/10",
                      dropRow === row.id && dragRow !== row.id && "outline outline-1 -outline-offset-1 outline-primary/60",
                      dragRow === row.id && "opacity-50",
                    )}
                    onDragOver={(e) => {
                      if (!dragRow) return;
                      e.preventDefault();
                      setDropRow(row.id);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragRow && dragRow !== row.id) {
                        const from = rows.items.findIndex((r) => r.id === dragRow);
                        actions.moveRow(dragRow, from > index ? { beforeId: row.id } : { afterId: row.id });
                      }
                      setDragRow(null);
                      setDropRow(null);
                    }}
                  >
                    <td className="border-b border-border">
                      <div className="flex items-center gap-0.5 pr-1 pl-2">
                        <SelectCheckbox
                          rowId={row.id}
                          label={row.title || "Untitled"}
                          className={cn(!someSelected && "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100")}
                        />
                        <div className="ml-auto flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 focus-within:opacity-100">
                          {manualOrder && (
                            <span
                              draggable
                              role="button"
                              aria-label="Drag to reorder"
                              tabIndex={-1}
                              className="cursor-grab text-fg-subtle"
                              onDragStart={(e) => {
                                setDragRow(row.id);
                                e.dataTransfer.effectAllowed = "move";
                                e.dataTransfer.setData("text/plain", row.id);
                              }}
                              onDragEnd={() => {
                                setDragRow(null);
                                setDropRow(null);
                              }}
                            >
                              <GripVertical className="h-3.5 w-3.5" />
                            </span>
                          )}
                          <RowActionsButton database={database} row={row} editable={editable} />
                        </div>
                      </div>
                    </td>
                    <td className="border-b border-r border-border p-0">
                      <TitleCell row={row} editable={editable} />
                    </td>
                    {visible.map((p) => (
                      <td key={p.id} className="h-9 border-b border-r border-border p-0 align-middle">
                        <PropertyCell
                          databaseId={database.id}
                          property={p}
                          schema={database.properties}
                          value={row.properties[p.id]}
                          relatedPages={rows.relatedPages}
                          editable={editable}
                          onChange={(value) => actions.updateCell(row.id, p.id, value)}
                        />
                      </td>
                    ))}
                    {editable && <td className="border-b border-border" />}
                  </tr>
                </RowContextMenu>
              );
            })}
          </tbody>
        </table>
        {!rows.isLoading && rows.items.length === 0 && <EmptyRows filtered={filtered} />}
        {rows.isLoading && <Skeleton className="m-2 h-24 rounded-sm" />}
        <LoadMore hasMore={rows.hasMore} loading={rows.isLoadingMore} onLoad={() => void rows.loadMore()} />
      </div>
      <div className="flex items-center justify-between px-1 py-1.5 text-xs text-fg-subtle">
        {editable ? (
          <button
            type="button"
            className="flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-elev-3 hover:text-foreground disabled:opacity-60"
            disabled={actions.creating}
            onClick={() => void actions.createRow()}
          >
            <Plus className="h-3.5 w-3.5" /> New
          </button>
        ) : (
          <span />
        )}
        <span className="text-[11px] tabular-nums">{rows.total} {rows.total === 1 ? "row" : "rows"}</span>
      </div>
    </div>
  );
}

function HeaderCell({
  label,
  icon: Icon,
  onResize,
}: {
  label: string;
  icon: (typeof PROPERTY_TYPE_META)["text"]["icon"];
  onResize: (e: ReactPointerEvent) => void;
}) {
  return (
    <th className="relative border-b border-r border-border px-2 py-1.5 text-left text-xs font-normal text-fg-subtle">
      <span className="flex items-center gap-1.5 truncate">
        <Icon className="h-3.5 w-3.5 shrink-0" />
        {label}
      </span>
      <ResizeHandle onPointerDown={onResize} label={label} />
    </th>
  );
}

function PropertyHeader({ property, onResize }: { property: DbProperty; onResize: (e: ReactPointerEvent) => void }) {
  const { database, editable, config, visible, setConfig } = useDbView();
  const [open, setOpen] = useState(false);
  const Icon = PROPERTY_TYPE_META[property.type].icon;
  const label = (
    <span className="flex min-w-0 items-center gap-1.5">
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{property.name}</span>
    </span>
  );
  return (
    <th className="relative border-b border-r border-border p-0 text-left text-xs font-normal text-fg-subtle">
      {editable ? (
        <Popover
          open={open}
          onOpenChange={setOpen}
          className="w-80"
          trigger={
            <button type="button" className="flex w-full items-center px-2 py-1.5 text-left hover:bg-elev-3 hover:text-foreground">
              {label}
            </button>
          }
        >
          <PropertyEditor
            database={database}
            property={property}
            onHide={() => {
              setOpen(false);
              const ids = config.visiblePropertyIds ?? visible.map((p) => p.id);
              setConfig({ visiblePropertyIds: ids.filter((id) => id !== property.id) });
            }}
            onDeleted={() => setOpen(false)}
          />
        </Popover>
      ) : (
        <span className="flex px-2 py-1.5">{label}</span>
      )}
      <ResizeHandle onPointerDown={onResize} label={property.name} />
    </th>
  );
}

function ResizeHandle({ onPointerDown, label }: { onPointerDown: (e: ReactPointerEvent) => void; label: string }) {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      onPointerDown={onPointerDown}
      className="absolute top-0 right-0 z-10 h-full w-1.5 cursor-col-resize touch-none hover:bg-primary/40"
    />
  );
}
