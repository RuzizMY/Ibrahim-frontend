"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { rangeBetween } from "@/lib/page-database/mutations";
import type { RowSelection } from "./context";

/**
 * Selection state for bulk actions. Lives in DatabaseView (above the view
 * renderers) so the floating bar can read it; views only toggle and report
 * their loaded rows. Esc clears, unless focus is in a text field.
 */
export function useRowSelection(enabled: boolean): RowSelection {
  const [ids, setIdsState] = useState<ReadonlySet<string>>(() => new Set());
  const [all, setAll] = useState(false);
  const [loaded, setLoaded] = useState<{ ids: string[]; total: number }>({ ids: [], total: 0 });
  const anchor = useRef<string | null>(null);

  const clear = useCallback(() => {
    setIdsState(new Set());
    setAll(false);
    anchor.current = null;
  }, []);

  const count = all ? loaded.total : ids.size;
  useEffect(() => {
    if (!enabled || count === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      // the Escape that closes an open popover/menu/dialog should not also drop the selection
      if (el?.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      clear();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled, count, clear]);

  const registerRows = useCallback((next: string[], total: number) => {
    setLoaded((prev) =>
      prev.total === total && prev.ids.length === next.length && prev.ids.every((id, i) => id === next[i])
        ? prev
        : { ids: next, total },
    );
  }, []);

  return useMemo<RowSelection>(
    () => ({
      enabled,
      ids,
      all,
      loaded,
      isSelected: (rowId) => enabled && (all || ids.has(rowId)),
      toggle: (rowId, opts) => {
        if (!enabled) return;
        // leaving "all matching" mode: materialize what is loaded, then toggle
        const base = new Set(all ? loaded.ids : ids);
        if (opts?.range && anchor.current) {
          for (const id of rangeBetween(loaded.ids, anchor.current, rowId)) base.add(id);
        } else if (base.has(rowId)) base.delete(rowId);
        else base.add(rowId);
        anchor.current = rowId;
        setAll(false);
        setIdsState(base);
      },
      setIds: (next) => {
        setAll(false);
        setIdsState(new Set(next));
      },
      selectAllMatching: () => setAll(true),
      clear,
      registerRows,
    }),
    [enabled, ids, all, loaded, clear, registerRows],
  );
}
