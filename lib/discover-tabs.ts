import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Which Discover surface a tab belongs to. Each keeps its own independent strip. */
export type DiscoverSurface = "es" | "sql" | "mongo";

export interface DiscoverTab {
  /** `${sourceId}::${index}` — stable, so re-opening the same target refocuses. */
  id: string;
  sourceId: string;
  sourceType: string;
  /** ES index pattern · SQL `schema.table` · Mongo collection. */
  index: string;
}

/** Tabs stay mounted (hidden) to preserve their local state, so cap the count. */
const MAX_TABS = 10;

export const tabId = (sourceId: string, index: string) => `${sourceId}::${index}`;

interface DiscoverTabsStore {
  tabs: Record<DiscoverSurface, DiscoverTab[]>;
  active: Record<DiscoverSurface, string | null>;
  openTab: (surface: DiscoverSurface, tab: Omit<DiscoverTab, "id">) => void;
  /**
   * Point the ACTIVE tab at another target (the topbar's "show a different table
   * here"). Already open elsewhere → that tab is focused instead; no tab yet →
   * opens one. The replaced tab's local state goes with it, as it would on close.
   */
  replaceActive: (surface: DiscoverSurface, tab: Omit<DiscoverTab, "id">) => void;
  closeTab: (surface: DiscoverSurface, id: string) => void;
  closeOthers: (surface: DiscoverSurface, id: string) => void;
  setActive: (surface: DiscoverSurface, id: string) => void;
}

export const useDiscoverTabs = create<DiscoverTabsStore>()(
  persist(
    (set) => ({
      tabs: { es: [], sql: [], mongo: [] },
      active: { es: null, sql: null, mongo: null },

  openTab: (surface, tab) =>
    set((st) => {
      const id = tabId(tab.sourceId, tab.index);
      const existing = st.tabs[surface];
      // Already open → focus it. Never duplicate, never remount (that would
      // throw away the tab's columns / paging / dirty rows).
      const next = existing.some((t) => t.id === id)
        ? existing
        : [...existing, { ...tab, id }].slice(-MAX_TABS);
      if (next === existing && st.active[surface] === id) return st;
      return {
        tabs: { ...st.tabs, [surface]: next },
        active: { ...st.active, [surface]: id },
      };
    }),

  replaceActive: (surface, tab) =>
    set((st) => {
      const id = tabId(tab.sourceId, tab.index);
      const existing = st.tabs[surface];
      const activeId = st.active[surface];
      if (existing.some((t) => t.id === id)) {
        return { active: { ...st.active, [surface]: id } };
      }
      const at = existing.findIndex((t) => t.id === activeId);
      const next =
        at === -1
          ? [...existing, { ...tab, id }].slice(-MAX_TABS)
          : existing.map((t, i) => (i === at ? { ...tab, id } : t));
      return {
        tabs: { ...st.tabs, [surface]: next },
        active: { ...st.active, [surface]: id },
      };
    }),

  closeTab: (surface, id) =>
    set((st) => {
      const next = st.tabs[surface].filter((t) => t.id !== id);
      const wasActive = st.active[surface] === id;
      return {
        tabs: { ...st.tabs, [surface]: next },
        active: {
          ...st.active,
          [surface]: wasActive ? (next[next.length - 1]?.id ?? null) : st.active[surface],
        },
      };
    }),

  closeOthers: (surface, id) =>
    set((st) => ({
      tabs: { ...st.tabs, [surface]: st.tabs[surface].filter((t) => t.id === id) },
      active: { ...st.active, [surface]: id },
    })),

  setActive: (surface, id) => set((st) => ({ active: { ...st.active, [surface]: id } })),
    }),
    {
      name: "discover-tabs-store",
      version: 1,
    }
  )
);
