"use client";

import { useEffect, useMemo } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { api, pageStream } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import { todayKey } from "@/lib/page-database/dates";
import { applyMutations, browserTimezone } from "@/lib/page-database/mutations";
import type {
  CreateDatabaseInput,
  DatabaseAction,
  DatabaseActionResult,
  DbAutomation,
  DbAutomationInput,
  CreateDbRowInput,
  Database,
  DatabaseQueryInput,
  DatabaseQueryResult,
  DbPropertyInput,
  DbRelatedPage,
  DbRow,
  DbRowDetail,
  DbViewInput,
  PatchDbPropertyInput,
  PatchDbRowInput,
  PatchDbViewInput,
} from "@/lib/api";
import { queryKeys } from "./queryKeys";

// Page databases (NOTION_STYLE M3). Every key for one database sits under
// queryKeys.pageDatabase(id), so "something changed" is one prefix
// invalidation. Rows are pages too: mutations that change what the sidebar
// shows (create, delete, rename, move) also invalidate the coarse ["pages"]
// prefix, matching usePages.ts.

const PAGES_PREFIX = ["pages"] as const;

/**
 * Prefix for every query/infinite-query result of one database. Built by hand
 * rather than via queryKeys.pageDatabaseQuery(id) — that trailing `undefined`
 * args slot would stop the partial key match.
 */
const queryPrefix = (databaseId: string) => [...queryKeys.pageDatabase(databaseId), "query"] as const;

type RowsData = InfiniteData<DatabaseQueryResult, string | undefined>;

/** Apply `fn` to one row wherever it is cached: every query page and its detail entry. */
function patchCachedRow(qc: QueryClient, databaseId: string, rowId: string, fn: (row: DbRow) => DbRow) {
  qc.setQueriesData<RowsData | DatabaseQueryResult>({ queryKey: queryPrefix(databaseId) }, (data) => {
    if (!data) return data;
    const mapPage = (page: DatabaseQueryResult) => ({
      ...page,
      items: page.items.map((r) => (r.id === rowId ? fn(r) : r)),
    });
    if ("pages" in data) return { ...data, pages: data.pages.map(mapPage) };
    return mapPage(data);
  });
  qc.setQueryData<DbRowDetail>(queryKeys.pageDatabaseRow(databaseId, rowId), (row) =>
    row ? { ...row, ...fn(row) } : row,
  );
}

/** Drop rows from every cached list of a database (optimistic archive). */
function removeCachedRows(qc: QueryClient, databaseId: string, rowIds: Set<string>) {
  qc.setQueriesData<RowsData | DatabaseQueryResult>({ queryKey: queryPrefix(databaseId) }, (data) => {
    if (!data) return data;
    const mapPage = (page: DatabaseQueryResult) => {
      const items = page.items.filter((r) => !rowIds.has(r.id));
      return { ...page, items, total: Math.max(0, page.total - (page.items.length - items.length)) };
    };
    if ("pages" in data) return { ...data, pages: data.pages.map(mapPage) };
    return mapPage(data);
  });
}

function invalidateDatabase(qc: QueryClient, databaseId: string) {
  return qc.invalidateQueries({ queryKey: queryKeys.pageDatabase(databaseId) });
}

// ── lookup / database ──────────────────────────────────────────────────────

/** Is this page a database host, a row of a database, or neither? */
export function useDatabaseLookup(pageId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.pageDatabaseLookup(pageId ?? ""),
    queryFn: () => api.pageDatabases.lookup(pageId!),
    enabled: Boolean(pageId),
    staleTime: 60_000,
  });
}

export function useDatabase(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.pageDatabase(id ?? ""),
    queryFn: () => api.pageDatabases.get(id!),
    enabled: Boolean(id),
  });
}

export function useCreateDatabase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateDatabaseInput) => api.pageDatabases.create(body),
    onSuccess: (db) => {
      qc.setQueryData(queryKeys.pageDatabase(db.id), db);
      qc.invalidateQueries({ queryKey: queryKeys.pageDatabaseLookup(db.pageId) });
      qc.invalidateQueries({ queryKey: PAGES_PREFIX });
    },
  });
}

/**
 * Legacy view block → real database. The server bumps every rewritten page's
 * version and sends it a `page.restored` frame, so open editors (this one
 * included) reload their document on their own; here we only refresh caches.
 */
export function useConvertToDatabase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (pageId: string) => api.pageDatabases.convert(pageId),
    onSuccess: (res) => {
      qc.setQueryData(queryKeys.pageDatabase(res.databaseId), res.database);
      qc.invalidateQueries({ queryKey: queryKeys.pageDatabaseLookup(res.pageId) });
      qc.invalidateQueries({ queryKey: PAGES_PREFIX });
    },
  });
}

export function useUpdateDatabase(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { inline?: boolean }) => api.pageDatabases.update(databaseId, body),
    onSuccess: (db) => qc.setQueryData(queryKeys.pageDatabase(databaseId), db),
  });
}

// ── properties ─────────────────────────────────────────────────────────────

export function useCreateProperty(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DbPropertyInput) => api.pageDatabases.properties.create(databaseId, body),
    onSuccess: () => invalidateDatabase(qc, databaseId),
  });
}

/**
 * Name/config edits are applied to the cached schema immediately so option
 * pickers show a freshly created option before the round trip finishes. Type
 * changes and removed options rewrite cells server-side, so rows refetch.
 */
export function useUpdateProperty(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ propertyId, body }: { propertyId: string; body: PatchDbPropertyInput }) =>
      api.pageDatabases.properties.update(databaseId, propertyId, body),
    onMutate: async ({ propertyId, body }) => {
      const key = queryKeys.pageDatabase(databaseId);
      await qc.cancelQueries({ queryKey: key, exact: true });
      const previous = qc.getQueryData<Database>(key);
      if (previous) {
        qc.setQueryData<Database>(key, {
          ...previous,
          properties: previous.properties.map((p) =>
            p.id === propertyId
              ? { ...p, name: body.name ?? p.name, type: body.type ?? p.type, config: body.config ?? p.config }
              : p,
          ),
        });
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(queryKeys.pageDatabase(databaseId), ctx.previous);
    },
    onSettled: () => invalidateDatabase(qc, databaseId),
  });
}

export function useDeleteProperty(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (propertyId: string) => api.pageDatabases.properties.remove(databaseId, propertyId),
    onSuccess: () => invalidateDatabase(qc, databaseId),
  });
}

// ── views ──────────────────────────────────────────────────────────────────

export function useCreateView(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DbViewInput) => api.pageDatabases.views.create(databaseId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.pageDatabase(databaseId), exact: true }),
  });
}

/**
 * Optimistic: column widths, visibility and saved filters should not wait for
 * the server. Rows refetch only when the saved filter/sorts changed — a
 * resize or visibility toggle does not change which rows a view returns.
 */
export function useUpdateView(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ viewId, body }: { viewId: string; body: PatchDbViewInput }) =>
      api.pageDatabases.views.update(databaseId, viewId, body),
    onMutate: async ({ viewId, body }) => {
      const key = queryKeys.pageDatabase(databaseId);
      await qc.cancelQueries({ queryKey: key, exact: true });
      const previous = qc.getQueryData<Database>(key);
      const before = previous?.views.find((v) => v.id === viewId);
      const rowsAffected =
        !before ||
        (body.config !== undefined &&
          (JSON.stringify(body.config.filter ?? null) !== JSON.stringify(before.config.filter ?? null) ||
            JSON.stringify(body.config.sorts ?? []) !== JSON.stringify(before.config.sorts ?? [])));
      if (previous) {
        qc.setQueryData<Database>(key, {
          ...previous,
          views: previous.views.map((v) =>
            v.id === viewId
              ? { ...v, name: body.name ?? v.name, type: body.type ?? v.type, config: body.config ?? v.config }
              : v,
          ),
        });
      }
      return { previous, rowsAffected };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(queryKeys.pageDatabase(databaseId), ctx.previous);
    },
    onSettled: (_d, _e, _v, ctx) => {
      qc.invalidateQueries({ queryKey: queryKeys.pageDatabase(databaseId), exact: true });
      if (ctx?.rowsAffected ?? true) qc.invalidateQueries({ queryKey: queryPrefix(databaseId) });
    },
  });
}

export function useDeleteView(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (viewId: string) => api.pageDatabases.views.remove(databaseId, viewId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.pageDatabase(databaseId), exact: true }),
  });
}

// ── rows ───────────────────────────────────────────────────────────────────

/**
 * Cursor-paginated rows for a view. `body` is the query minus the cursor — it
 * is part of the key, so a filter/sort/search/range change is a new list.
 * relatedPages from every loaded page are merged for relation cells.
 */
export function useDatabaseRows(
  databaseId: string | undefined,
  body: Omit<DatabaseQueryInput, "cursor">,
  options?: { enabled?: boolean },
) {
  const query = useInfiniteQuery({
    queryKey: queryKeys.pageDatabaseQuery(databaseId ?? "", { infinite: true, ...body }),
    queryFn: ({ pageParam }) => api.pageDatabases.query(databaseId!, { ...body, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: Boolean(databaseId) && (options?.enabled ?? true),
    // keep the previous rows on screen while a new filter/range loads
    placeholderData: (prev) => prev,
  });

  const pages = query.data?.pages;
  const { items, relatedPages } = useMemo(() => {
    const related: Record<string, DbRelatedPage> = {};
    for (const p of pages ?? []) Object.assign(related, p.relatedPages);
    return { items: pages?.flatMap((p) => p.items) ?? [], relatedPages: related };
  }, [pages]);

  return {
    ...query,
    items,
    relatedPages,
    total: pages?.[0]?.total ?? 0,
    loadMore: () => query.fetchNextPage(),
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
  };
}

/** One page of rows — relation pickers and other lookups that do not scroll. */
export function useDatabaseQuery(
  databaseId: string | undefined,
  body: DatabaseQueryInput,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.pageDatabaseQuery(databaseId ?? "", body),
    queryFn: () => api.pageDatabases.query(databaseId!, body),
    enabled: Boolean(databaseId) && (options?.enabled ?? true),
    placeholderData: (prev) => prev,
  });
}

export function useDatabaseRow(databaseId: string | undefined, rowId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.pageDatabaseRow(databaseId ?? "", rowId ?? ""),
    queryFn: () => api.pageDatabases.rows.get(databaseId!, rowId!),
    enabled: Boolean(databaseId && rowId),
  });
}

export function useCreateRow(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateDbRowInput) => api.pageDatabases.rows.create(databaseId, body),
    onSuccess: (row) => {
      qc.setQueryData(queryKeys.pageDatabaseRow(databaseId, row.id), row);
      invalidateDatabase(qc, databaseId);
      qc.invalidateQueries({ queryKey: PAGES_PREFIX });
    },
  });
}

/**
 * Optimistic cell/title edit: the row is patched in every cached list before
 * the request, rolled back by refetch on error. Only listed properties change,
 * matching the server's partial PATCH semantics.
 */
export function useUpdateRow(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ rowId, body }: { rowId: string; body: PatchDbRowInput }) =>
      api.pageDatabases.rows.update(databaseId, rowId, body),
    onMutate: async ({ rowId, body }) => {
      await qc.cancelQueries({ queryKey: queryPrefix(databaseId) });
      patchCachedRow(qc, databaseId, rowId, (row) => ({
        ...row,
        title: body.title ?? row.title,
        icon: body.icon === undefined ? row.icon : body.icon,
        properties: body.properties ? { ...row.properties, ...body.properties } : row.properties,
      }));
    },
    onSuccess: (row) => {
      qc.setQueryData(queryKeys.pageDatabaseRow(databaseId, row.id), row);
    },
    onSettled: (_row, _err, { rowId, body }) => {
      // the schema (and rowCount) cannot change from a cell edit — only rows refetch
      qc.invalidateQueries({ queryKey: queryPrefix(databaseId) });
      qc.invalidateQueries({ queryKey: queryKeys.pageDatabaseRow(databaseId, rowId) });
      // titles and icons show up in the page tree and the row page header
      if (body.title !== undefined || body.icon !== undefined) {
        qc.invalidateQueries({ queryKey: PAGES_PREFIX });
      }
    },
  });
}

/** Rows are pages: deleting one archives the page via the pages API. */
export function useDeleteRow(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rowId: string) => api.pages.remove(rowId),
    onSuccess: () => {
      invalidateDatabase(qc, databaseId);
      qc.invalidateQueries({ queryKey: PAGES_PREFIX });
    },
  });
}

/** Manual row order (views without sorts) — rows are reordered as child pages of the host. */
export function useMoveRow(database: Pick<Database, "id" | "pageId">) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ rowId, beforeId, afterId }: { rowId: string; beforeId?: string; afterId?: string }) =>
      api.pages.move(rowId, { parentId: database.pageId, beforeId, afterId }),
    onSuccess: () => {
      invalidateDatabase(qc, database.id);
      qc.invalidateQueries({ queryKey: PAGES_PREFIX });
    },
  });
}

// ── actions & automations ─────────────────────────────────────────────────

/**
 * POST /page-databases/:id/actions — bulk edits, quick actions, button blocks.
 * Fills in the browser timezone so `today` is the user's today. rowIds-targeted
 * updates and archives are applied to the cache immediately (dynamic values
 * are resolved locally the same way the server does); filter-targeted ones
 * just refetch.
 */
export function useRunDatabaseAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ databaseId, action }: { databaseId: string; action: DatabaseAction }): Promise<DatabaseActionResult> =>
      api.pageDatabases.runAction(databaseId, { action, timezone: browserTimezone() }),
    onMutate: async ({ databaseId, action }) => {
      if (action.type !== "updateRows" && action.type !== "archiveRows") return;
      const ids = action.target.rowIds;
      // a filter/view target is resolved server-side — the local cache cannot know which rows match
      if (!ids?.length || action.target.filter !== undefined || action.target.viewId !== undefined) return;
      await qc.cancelQueries({ queryKey: queryPrefix(databaseId) });
      if (action.type === "archiveRows") {
        removeCachedRows(qc, databaseId, new Set(ids));
        return;
      }
      const schema = qc.getQueryData<Database>(queryKeys.pageDatabase(databaseId));
      if (!schema) return;
      const ctx = { me: useAuthStore.getState().user?.id, today: todayKey(), now: new Date().toISOString() };
      for (const rowId of ids) {
        patchCachedRow(qc, databaseId, rowId, (row) => applyMutations(row, schema.properties, action.set, ctx) ?? row);
      }
    },
    onSettled: (_r, _e, { databaseId, action }) => {
      invalidateDatabase(qc, databaseId);
      const touchesPages =
        action.type !== "updateRows" || action.set.some((m) => m.propertyId === "title");
      if (touchesPages) qc.invalidateQueries({ queryKey: PAGES_PREFIX });
    },
  });
}

/** Undo for archiveRows: restore each row page from the trash. */
export function useRestoreRows(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rowIds: string[]) => Promise.all(rowIds.map((id) => api.pages.restore(id))),
    onSettled: () => {
      invalidateDatabase(qc, databaseId);
      qc.invalidateQueries({ queryKey: PAGES_PREFIX });
    },
  });
}

export function useAutomations(databaseId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.pageDatabaseAutomations(databaseId ?? ""),
    queryFn: () => api.pageDatabases.automations.list(databaseId!),
    enabled: Boolean(databaseId),
  });
}

export function useCreateAutomation(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DbAutomationInput) =>
      api.pageDatabases.automations.create(databaseId, { timezone: browserTimezone(), ...body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.pageDatabaseAutomations(databaseId) }),
  });
}

/** Optimistic, so the enable toggle flips instantly. */
export function useUpdateAutomation(databaseId: string) {
  const qc = useQueryClient();
  const key = queryKeys.pageDatabaseAutomations(databaseId);
  return useMutation({
    mutationFn: ({ automationId, body }: { automationId: string; body: Partial<DbAutomationInput> }) =>
      api.pageDatabases.automations.update(databaseId, automationId, body),
    onMutate: async ({ automationId, body }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<{ items: DbAutomation[] }>(key);
      if (previous) {
        qc.setQueryData<{ items: DbAutomation[] }>(key, {
          items: previous.items.map((a) => (a.id === automationId ? ({ ...a, ...body } as DbAutomation) : a)),
        });
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useDeleteAutomation(databaseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (automationId: string) => api.pageDatabases.automations.remove(databaseId, automationId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.pageDatabaseAutomations(databaseId) }),
  });
}

// ── realtime ───────────────────────────────────────────────────────────────

interface DatabaseChangedFrame {
  databaseId: string;
  kind: "rows" | "schema";
  rowIds?: string[];
}

/**
 * Listens for `database.changed` on the host page channel and refetches the
 * affected database. Opens its own EventSource (like usePageStream does) so a
 * database embedded on another page, or a row page's property panel, stays
 * live without the host page being open.
 */
export function useDatabaseStream(databaseId: string | undefined, hostPageId: string | undefined) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!databaseId || !hostPageId) return;
    let cancelled = false;
    let close: (() => void) | undefined;

    void (async () => {
      try {
        const handle = await pageStream(hostPageId, {
          events: {
            "database.changed": (event) => {
              let frame: DatabaseChangedFrame | null = null;
              try {
                frame = JSON.parse(event.data) as DatabaseChangedFrame;
              } catch {
                return;
              }
              if (!frame || frame.databaseId !== databaseId) return;
              if (frame.kind === "schema") {
                invalidateDatabase(qc, databaseId);
              } else {
                qc.invalidateQueries({ queryKey: queryPrefix(databaseId) });
                for (const rowId of frame.rowIds ?? []) {
                  qc.invalidateQueries({ queryKey: queryKeys.pageDatabaseRow(databaseId, rowId) });
                }
                // rowCount lives on the database payload
                qc.invalidateQueries({ queryKey: queryKeys.pageDatabase(databaseId), exact: true });
              }
            },
          },
        });
        if (cancelled) handle.close();
        else close = handle.close;
      } catch {
        // realtime is best-effort — every mutation already refetches over REST
      }
    })();

    return () => {
      cancelled = true;
      close?.();
    };
  }, [databaseId, hostPageId, qc]);
}
