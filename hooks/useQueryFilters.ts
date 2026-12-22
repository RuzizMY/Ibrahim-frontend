"use client";

import { useCallback, useMemo, useState } from "react";
import {
  newFilter,
  newSort,
  type AppliedQuery,
  type FieldDef,
  type FilterCond,
  type SortCond,
} from "@/lib/query-filter";

/**
 * Draft/applied state for the shared <FilterBar />.
 *
 * The draft is what the popover edits; `applied` is what a page sends to its
 * backend. Query-driven pages (Mongo / ES) put `applied` straight into the
 * TanStack query key. Imperative pages (SQL) use the `AppliedQuery` returned by
 * `apply()` / `removeFilter()` / `clear()`, because their own state update
 * hasn't landed yet at call time.
 */
export interface QueryFilterControl {
  filters: FilterCond[];
  sorts: SortCond[];
  applied: FilterCond[];
  appliedSorts: SortCond[];
  /** Filters + sorts actually in effect — handy for query keys. */
  appliedQuery: AppliedQuery;
  activeCount: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  openPanel: () => void;
  addFilter: () => void;
  patchFilter: (id: string, patch: Partial<FilterCond>) => void;
  removeFilter: (id: string) => AppliedQuery;
  addSort: () => void;
  patchSort: (id: string, patch: Partial<SortCond>) => void;
  removeSort: (id: string) => AppliedQuery;
  apply: () => AppliedQuery;
  clear: () => AppliedQuery;
  /** Replace draft + applied wholesale (restoring a saved search, deep link…). */
  load: (query: AppliedQuery) => AppliedQuery;
  /** Wipe draft *and* applied without firing onApply — use on context switch. */
  reset: () => void;
}

export interface UseQueryFiltersOptions {
  /**
   * Only used to pre-fill the column of a newly added row. Pages whose field
   * list is derived from query results (Mongo / ES) can omit it — <FilterBar />
   * takes the list it renders as a prop.
   */
  fields?: FieldDef[];
  /** Fired whenever the applied set changes (apply / remove chip / clear). */
  onApply?: (committed: AppliedQuery) => void;
}

export function useQueryFilters({ fields, onApply }: UseQueryFiltersOptions = {}): QueryFilterControl {
  const [filters, setFilters] = useState<FilterCond[]>([]);
  const [sorts, setSorts] = useState<SortCond[]>([]);
  const [applied, setApplied] = useState<FilterCond[]>([]);
  const [appliedSorts, setAppliedSorts] = useState<SortCond[]>([]);
  const [open, setOpen] = useState(false);

  const commit = useCallback(
    (nextFilters: FilterCond[], nextSorts: SortCond[]): AppliedQuery => {
      const committed: AppliedQuery = {
        filters: nextFilters.filter((f) => f.column),
        sorts: nextSorts.filter((s) => s.column),
      };
      setApplied(committed.filters);
      setAppliedSorts(committed.sorts);
      onApply?.(committed);
      return committed;
    },
    [onApply],
  );

  const firstCol = fields?.[0]?.name ?? "";

  const addFilter = useCallback(() => {
    setFilters((p) => [...p, newFilter(firstCol)]);
  }, [firstCol]);

  const patchFilter = useCallback((id: string, patch: Partial<FilterCond>) => {
    setFilters((p) => p.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }, []);

  const removeFilter = useCallback(
    (id: string) => {
      const next = filters.filter((f) => f.id !== id);
      setFilters(next);
      return commit(next, sorts);
    },
    [filters, sorts, commit],
  );

  const addSort = useCallback(() => {
    setSorts((p) => [...p, newSort(firstCol)]);
  }, [firstCol]);

  const patchSort = useCallback((id: string, patch: Partial<SortCond>) => {
    setSorts((p) => p.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }, []);

  const removeSort = useCallback(
    (id: string) => {
      const next = sorts.filter((s) => s.id !== id);
      setSorts(next);
      return commit(filters, next);
    },
    [filters, sorts, commit],
  );

  const apply = useCallback(() => {
    setOpen(false);
    return commit(filters, sorts);
  }, [filters, sorts, commit]);

  const clear = useCallback(() => {
    setFilters([]);
    setSorts([]);
    setOpen(false);
    return commit([], []);
  }, [commit]);

  const load = useCallback(
    (q: AppliedQuery) => {
      setFilters(q.filters);
      setSorts(q.sorts);
      setOpen(false);
      return commit(q.filters, q.sorts);
    },
    [commit],
  );

  const reset = useCallback(() => {
    setFilters([]);
    setSorts([]);
    setApplied([]);
    setAppliedSorts([]);
    setOpen(false);
  }, []);

  // Seed an empty row so the popover isn't blank the first time it opens.
  const openPanel = useCallback(() => {
    setOpen(true);
    setFilters((p) => (p.length === 0 && sorts.length === 0 ? [newFilter(firstCol)] : p));
  }, [firstCol, sorts.length]);

  const appliedQuery = useMemo<AppliedQuery>(
    () => ({ filters: applied, sorts: appliedSorts }),
    [applied, appliedSorts],
  );

  return {
    filters,
    sorts,
    applied,
    appliedSorts,
    appliedQuery,
    activeCount: applied.length + appliedSorts.length,
    open,
    setOpen,
    openPanel,
    addFilter,
    patchFilter,
    removeFilter,
    addSort,
    patchSort,
    removeSort,
    apply,
    clear,
    load,
    reset,
  };
}
