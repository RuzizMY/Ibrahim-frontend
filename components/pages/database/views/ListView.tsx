"use client";

import { Plus } from "lucide-react";
import { useDatabaseRows } from "@/hooks/api";
import { isEmptyValue } from "@/lib/page-database/format";
import { CellValue } from "../cells/CellValue";
import { RowIcon } from "../cells/chips";
import { useDbView, useRegisterRows, useRowActions } from "../context";
import { SelectableCard } from "./SelectableCard";
import { EmptyRows, LoadMore } from "./shared";

/** One line per row: title on the left, visible property values trailing on the right. */
export function ListView() {
  const { database, config, editable, visible, queryBase } = useDbView();
  const actions = useRowActions();
  const rows = useDatabaseRows(database.id, { ...queryBase, limit: 100 });
  useRegisterRows(rows.items, rows.total);

  return (
    <div className="flex flex-col">
      <ul className="divide-y divide-border/40">
        {rows.items.map((row) => (
          <SelectableCard key={row.id} row={row} as="li" className="flex items-center gap-3 rounded-sm px-1 py-1.5 pr-14 hover:bg-muted/30">
            <button
              type="button"
              onClick={() => actions.openRow(row.id)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium hover:underline"
            >
              <RowIcon icon={row.icon} />
              <span className="truncate">{row.title || "Untitled"}</span>
            </button>
            <div className="hidden max-w-[60%] items-center gap-3 overflow-hidden text-xs text-muted-foreground sm:flex">
              {visible
                .filter((p) => p.type === "rollup" || !isEmptyValue(row.properties[p.id]))
                .map((p) => (
                  <span key={p.id} className="flex min-w-0 shrink items-center" title={p.name}>
                    <CellValue property={p} value={row.properties[p.id]} schema={database.properties} relatedPages={rows.relatedPages} />
                  </span>
                ))}
            </div>
          </SelectableCard>
        ))}
      </ul>
      {!rows.isLoading && rows.items.length === 0 && <EmptyRows filtered={Boolean(queryBase.search || config.filter)} />}
      <LoadMore hasMore={rows.hasMore} loading={rows.isLoadingMore} onLoad={() => void rows.loadMore()} />
      {editable && <NewRowButton />}
    </div>
  );
}

function NewRowButton() {
  const actions = useRowActions();
  return (
    <button
      type="button"
      disabled={actions.creating}
      onClick={() => void actions.createRow()}
      className="mt-1 flex w-fit items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
    >
      <Plus className="h-3.5 w-3.5" /> New
    </button>
  );
}
