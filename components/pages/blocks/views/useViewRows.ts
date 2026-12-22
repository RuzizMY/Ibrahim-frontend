"use client";

import { useMemo } from "react";
import { useAuthStore } from "@/lib/auth-store";
import {
  applyFilters,
  readPropertySchema,
  sortRows,
  type PropertySchema,
  type ViewConfig,
  type ViewRow,
} from "@/lib/blocknote/viewModel";
import { usePage, usePages } from "@/hooks/api/usePages";

/** The list endpoint's page-size ceiling; an M1 view is a small, in-memory thing. */
const ROW_LIMIT = 200;

export interface ViewRows {
  /** the page whose children are the rows */
  sourceId: string;
  rows: ViewRow[];
  schema: PropertySchema;
  isLoading: boolean;
  error: unknown;
  /** more children exist than one request returns */
  truncated: boolean;
}

/**
 * Rows for an M1 view block: the source page's non-archived children, filtered
 * and sorted client-side per the block's config. The source page's own
 * `properties.schema` (if any) supplies option order for lanes and sorting.
 */
export function useViewRows(config: ViewConfig, hostPageId: string): ViewRows {
  const sourceId = config.sourcePageId || hostPageId;
  const userId = useAuthStore((s) => s.user?.id ?? null);

  const list = usePages(sourceId ? { parentId: sourceId, limit: ROW_LIMIT } : undefined);
  const source = usePage(sourceId || undefined);

  const schema = useMemo(() => readPropertySchema(source.data?.properties), [source.data?.properties]);

  const rows = useMemo(() => {
    if (!sourceId) return [];
    const all: ViewRow[] = (list.data?.items ?? [])
      .filter((p) => !p.archivedAt)
      .map((p) => ({
        id: p.id,
        title: p.title,
        icon: p.icon,
        properties: p.properties ?? {},
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      }));
    const filtered = applyFilters(all, config.filters, { userId });
    return sortRows(filtered, config.sortBy, config.sortDirection, schema);
  }, [sourceId, list.data, config.filters, config.sortBy, config.sortDirection, schema, userId]);

  return {
    sourceId,
    rows,
    schema,
    isLoading: Boolean(sourceId) && list.isLoading,
    error: list.error,
    truncated: Boolean(list.data?.nextCursor),
  };
}
