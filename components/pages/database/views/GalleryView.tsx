"use client";

import { Plus } from "lucide-react";
import { useDatabaseRows } from "@/hooks/api";
import { RowIcon } from "../cells/chips";
import { useDbView, useRowActions } from "../context";
import { CardProperties } from "./CardProperties";
import { EmptyRows, LoadMore, RowMenu } from "./shared";

/** Cards grid: title plus the visible properties' non-empty values. */
export function GalleryView() {
  const { database, config, editable, visible, queryBase } = useDbView();
  const actions = useRowActions();
  const rows = useDatabaseRows(database.id, { ...queryBase, limit: 100 });

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
        {rows.items.map((row) => (
          <article
            key={row.id}
            className="group/card relative flex flex-col rounded-lg border border-border/60 bg-card p-3 shadow-xs transition-colors hover:border-border"
          >
            <button
              type="button"
              onClick={() => actions.openRow(row.id)}
              className="flex min-w-0 items-center gap-2 text-left text-sm font-medium hover:underline"
            >
              <RowIcon icon={row.icon} className="text-base" />
              <span className="truncate">{row.title || "Untitled"}</span>
            </button>
            <CardProperties row={row} properties={visible} schema={database.properties} relatedPages={rows.relatedPages} />
            <RowMenu
              row={row}
              editable={editable}
              className="absolute top-2 right-2 opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100"
            />
          </article>
        ))}
        {editable && (
          <button
            type="button"
            disabled={actions.creating}
            onClick={() => void actions.createRow()}
            className="flex min-h-20 items-center justify-center gap-1 rounded-lg border border-dashed border-border/70 text-sm text-muted-foreground hover:bg-muted/40 hover:text-foreground"
          >
            <Plus className="h-4 w-4" /> New
          </button>
        )}
      </div>
      {!rows.isLoading && rows.items.length === 0 && <EmptyRows filtered={Boolean(queryBase.search || config.filter)} />}
      <LoadMore hasMore={rows.hasMore} loading={rows.isLoadingMore} onLoad={() => void rows.loadMore()} />
    </div>
  );
}
