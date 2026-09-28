import { create } from 'zustand';
import { ReactNode } from 'react';
import { type ApiRequest } from './api-collections';

interface LayoutStore {
  rightPanelContent: ReactNode | null;
  rightPanelTitle: string;
  /** Tailwind width class for the drawer; every open resets it to the default. */
  rightPanelWidth: string;
  setRightPanel: (title: string, content: ReactNode | null, options?: { width?: string }) => void;
  closeRightPanel: () => void;
  isRightPanelOpen: boolean;

  selectedSource: string | null;
  selectedSourceType: string | null;
  selectedIndex: string | null;
  setSelection: (source: string, type: string, index?: string) => void;

  selectedApiRequest: ApiRequest | null;
  setApiRequest: (req: ApiRequest | null) => void;

  /** Expansion state of the sidebar page tree, keyed by page id. */
  expandedPages: Record<string, boolean>;
  toggleExpandedPage: (pageId: string) => void;

  /**
   * The docked assistant (the logo button in the topbar). It is a separate flag
   * from `isRightPanelOpen` on purpose: the dock is non-modal and survives a page
   * opening its own detail drawer, so folding the two together would make one
   * close the other.
   */
  isAssistantDockOpen: boolean;
  toggleAssistantDock: () => void;
  closeAssistantDock: () => void;

  /** The sidebar as a slide-in drawer below `md` — the rail has no room on a phone. */
  isMobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
}

export const useLayoutStore = create<LayoutStore>()((set) => ({
  rightPanelContent: null,
  rightPanelTitle: "Details",
  rightPanelWidth: "w-[30rem]",
  setRightPanel: (title, content, options) =>
    set({
      rightPanelTitle: title,
      rightPanelContent: content,
      rightPanelWidth: options?.width ?? "w-[30rem]",
      isRightPanelOpen: true,
    }),
  closeRightPanel: () => set({ isRightPanelOpen: false }),
  isRightPanelOpen: false,

  selectedSource: null,
  selectedSourceType: null,
  selectedIndex: null,
  setSelection: (source, type, index) => set({ selectedSource: source, selectedSourceType: type, selectedIndex: index || null }),

  selectedApiRequest: null,
  setApiRequest: (req) => set({ selectedApiRequest: req }),

  expandedPages: {},
  toggleExpandedPage: (pageId) =>
    set((state) => ({ expandedPages: { ...state.expandedPages, [pageId]: !state.expandedPages[pageId] } })),

  isAssistantDockOpen: false,
  toggleAssistantDock: () => set((state) => ({ isAssistantDockOpen: !state.isAssistantDockOpen })),
  closeAssistantDock: () => set({ isAssistantDockOpen: false }),

  isMobileNavOpen: false,
  setMobileNavOpen: (open) => set({ isMobileNavOpen: open }),
}));
