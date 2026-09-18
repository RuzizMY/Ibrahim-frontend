"use client";

import { createContext, useContext } from "react";
import { useRouter } from "next/navigation";
import type {
  Database,
  DatabaseQueryInput,
  DbFilterNode,
  DbProperty,
  DbView,
  DbViewConfig,
} from "@/lib/api";
import { useCreateRow, useDeleteRow, useMoveRow, useUpdateRow } from "@/hooks/api";

/** Everything a view renderer needs from the surrounding DatabaseView. */
export interface DatabaseViewContextValue {
  database: Database;
  view: DbView;
  /** the view's config with this viewer's unsaved filter/sort/visibility/width overrides applied */
  config: DbViewConfig;
  editable: boolean;
  /** embedded in another page (bounded height) rather than the host page body */
  inline: boolean;
  /** properties the view shows (title is always shown separately) */
  visible: DbProperty[];
  /** query body minus cursor/range — renderers add their own range */
  queryBase: Omit<DatabaseQueryInput, "cursor">;
  /** the filter the rows are currently filtered by (saved or local), for combining */
  effectiveFilter: DbFilterNode | null;
  /** persist a config change (editors) or keep it local (viewers) */
  setConfig: (change: Partial<DbViewConfig>) => void;
  reportError: (err: unknown) => void;
}

const Ctx = createContext<DatabaseViewContextValue | null>(null);

export const DatabaseViewProvider = Ctx.Provider;

export function useDbView(): DatabaseViewContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useDbView must be used inside <DatabaseView>");
  return v;
}

/** Row mutations bound to the current database, with errors routed to the view's banner. */
export function useRowActions() {
  const { database, reportError } = useDbView();
  const router = useRouter();
  const update = useUpdateRow(database.id);
  const create = useCreateRow(database.id);
  const remove = useDeleteRow(database.id);
  const move = useMoveRow(database);

  return {
    updateCell: (rowId: string, propertyId: string, value: unknown) =>
      update.mutate({ rowId, body: { properties: { [propertyId]: value } } }, { onError: reportError }),
    updateCells: (rowId: string, properties: Record<string, unknown>) =>
      update.mutate({ rowId, body: { properties } }, { onError: reportError }),
    rename: (rowId: string, title: string) => update.mutate({ rowId, body: { title } }, { onError: reportError }),
    createRow: async (properties?: Record<string, unknown>, opts?: { open?: boolean; afterId?: string }) => {
      try {
        const row = await create.mutateAsync({ properties: properties ?? {}, afterId: opts?.afterId });
        if (opts?.open) router.push(`/pages/${row.id}`);
        return row;
      } catch (err) {
        reportError(err);
        return undefined;
      }
    },
    deleteRow: (rowId: string) => remove.mutate(rowId, { onError: reportError }),
    moveRow: (rowId: string, target: { beforeId?: string; afterId?: string }) =>
      move.mutate({ rowId, ...target }, { onError: reportError }),
    openRow: (rowId: string) => router.push(`/pages/${rowId}`),
    creating: create.isPending,
  };
}
