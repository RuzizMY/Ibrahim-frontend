import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ApiRequest } from "./api-collections";

/** Tabs stay mounted (hidden) to keep their response on screen, so cap the count. */
const MAX_TABS = 15;

interface ApiRequestTabsStore {
  /**
   * Each tab is the request as currently edited — unsaved changes included —
   * so a reload or a second browser tab picks up where the editor left off.
   */
  tabs: ApiRequest[];
  active: string | null;
  /** Already open → focus it, keeping its draft. */
  openTab: (req: ApiRequest) => void;
  /** Write editor state back into the tab's draft. */
  updateTab: (id: string, patch: Partial<ApiRequest>) => void;
  closeTab: (id: string) => void;
  closeOthers: (id: string) => void;
  setActive: (id: string) => void;
}

export const useApiRequestTabs = create<ApiRequestTabsStore>()(
  persist(
    (set) => ({
      tabs: [],
      active: null,

      openTab: (req) =>
        set((st) => {
          const exists = st.tabs.some((t) => t.id === req.id);
          if (exists && st.active === req.id) return st;
          return {
            tabs: exists ? st.tabs : [...st.tabs, req].slice(-MAX_TABS),
            active: req.id,
          };
        }),

      updateTab: (id, patch) =>
        set((st) => ({ tabs: st.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),

      closeTab: (id) =>
        set((st) => {
          const idx = st.tabs.findIndex((t) => t.id === id);
          const next = st.tabs.filter((t) => t.id !== id);
          // closing the active tab focuses its neighbour, as editors do
          const active =
            st.active === id ? (next[Math.min(idx, next.length - 1)]?.id ?? null) : st.active;
          return { tabs: next, active };
        }),

      closeOthers: (id) => set((st) => ({ tabs: st.tabs.filter((t) => t.id === id), active: id })),

      setActive: (id) => set({ active: id }),
    }),
    {
      name: "api-request-tabs-store",
      version: 1,
    }
  )
);
