"use client";

// PLAN_12 D1 + D3 — studio editing state (§9, §14).
//
// One rule holds the whole thing together: the dashboard JSON is the document.
// Every edit produces a new document, undo/redo is a stack of documents, and the
// autosave writes whatever the current document is. Nothing edits a panel in
// place, so nothing can drift out of what a reload would rebuild.
//
// D3 makes the document a list of PAGES. Panel operations act on the active
// page; the server derives the flat `panels` projection from what we send, so
// there is still exactly one definition of a panel.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUpdateDashboard } from "@/hooks/api/useDashboards";
import { isApiError } from "@/lib/api";
import { toast } from "@/components/api/toast";
import type {
  Dashboard,
  DashboardFilter,
  DashboardPage,
  Panel,
} from "@/lib/api/endpoints/dashboards";

const AUTOSAVE_DELAY_MS = 900;
/** `DashboardGrid`'s widest breakpoint — the one layout that is written back. */
const GRID_COLUMNS = 12;
const MAX_HISTORY = 50;

export type PanelDraft = Omit<Panel, "id">;

export interface DashboardEditor {
  /** the document being edited — the server's copy until something changes it */
  draft: Dashboard | null;
  pages: DashboardPage[];
  activePageId: string;
  setActivePage: (pageId: string) => void;
  /** the active page's panels */
  panels: Panel[];
  filters: DashboardFilter[];
  setFilters: (filters: DashboardFilter[]) => void;
  /** ids the server has actually stored, so a brand-new panel does not fetch 404s */
  savedPanelIds: Set<string>;
  dirty: boolean;
  saving: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** snapshot before a multi-event gesture (drag, resize) */
  pushHistory: () => void;
  undo: () => void;
  redo: () => void;
  selectedId: string | null;
  select: (panelId: string | null) => void;
  selected: Panel | null;
  updatePanel: (panelId: string, patch: Partial<Panel>) => void;
  updateLayouts: (layouts: Record<string, Panel["layout"]>) => void;
  addPanel: (panel: PanelDraft) => string;
  /**
   * Add several panels as ONE edit. A template puts four panels on the page,
   * and four calls to `addPanel` would be four undo steps and four autosaves
   * for what the reader did once.
   */
  addPanels: (panels: PanelDraft[]) => void;
  duplicatePanel: (panelId: string) => void;
  removePanel: (panelId: string) => void;
  copyPanel: (panelId: string) => void;
  pastePanel: () => void;
  hasClipboard: boolean;
  addPage: () => void;
  renamePage: (pageId: string, name: string) => void;
  removePage: (pageId: string) => void;
  movePage: (pageId: string, delta: number) => void;
  /** flush the debounce — used when leaving edit mode */
  saveNow: () => Promise<void>;
}

const clonePanel = (panel: Panel): Panel => JSON.parse(JSON.stringify(panel)) as Panel;

/** Place a panel under everything already on the page. */
export function nextFreeRow(panels: Panel[]): number {
  return panels.reduce((bottom, panel) => Math.max(bottom, panel.layout.y + panel.layout.h), 0);
}

/**
 * The document always has at least one page. A dashboard from before D3 arrives
 * with its panels in `panels` and no pages at all; the server compiles that into
 * one page, and this is the same compilation for the moment a response has not
 * been re-fetched yet.
 */
export function pagesOf(document: Dashboard | null): DashboardPage[] {
  if (!document) return [];
  if (document.pages && document.pages.length > 0) {
    return [...document.pages].sort((a, b) => a.order - b.order);
  }
  return [{ id: "overview", name: "Overview", order: 0, panels: document.panels ?? [] }];
}

export function useDashboardEditor(server: Dashboard | undefined, editing: boolean): DashboardEditor {
  const update = useUpdateDashboard();

  const [draft, setDraft] = useState<Dashboard | null>(server ?? null);
  const [past, setPast] = useState<Dashboard[]>([]);
  const [future, setFuture] = useState<Dashboard[]>([]);
  const [dirty, setDirty] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<Panel | null>(null);
  const [activePageId, setActivePageId] = useState<string>("");

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Dashboard | null>(null);
  // The live document, readable outside a state updater. Every mutation reads
  // this and writes a new document — React's updater callbacks stay pure, so
  // StrictMode's double invocation cannot push history twice or double-save.
  const current = useRef<Dashboard | null>(server ?? null);
  current.current = draft;
  // Panels the server is known to hold. A new panel joins it once a save lands.
  const [savedPanelIds, setSavedPanelIds] = useState<Set<string>>(new Set());

  // Adopt the server's copy whenever it changes and we have nothing unsaved.
  useEffect(() => {
    if (!server) return;
    setSavedPanelIds(new Set(pagesOf(server).flatMap((page) => page.panels.map((p) => p.id))));
    if (dirty) return;
    setDraft(server);
  }, [server, dirty]);

  const pages = useMemo(() => pagesOf(draft), [draft]);

  // Keep the active page pointing at one that exists — deleting the open page,
  // or opening a dashboard for the first time, both land here.
  useEffect(() => {
    if (pages.length === 0) return;
    if (!pages.some((page) => page.id === activePageId)) setActivePageId(pages[0]!.id);
  }, [pages, activePageId]);

  const flush = useCallback(async () => {
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    try {
      // Pages are the truth; the server derives the flat `panels` from them.
      await update.mutateAsync({
        id: next.id,
        body: { pages: pagesOf(next), filters: next.filters ?? [] },
      });
      setSavedPanelIds(new Set(pagesOf(next).flatMap((page) => page.panels.map((p) => p.id))));
      // Only declare the document clean if nothing was edited while this write
      // was in flight. Clearing it unconditionally would let the refetch below
      // adopt the server's older copy and drop that edit.
      if (!pending.current) setDirty(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the dashboard");
    }
  }, [update]);

  const scheduleSave = useCallback(
    (next: Dashboard) => {
      pending.current = next;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
    },
    [flush],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  /**
   * The single mutation path. `history: false` is for a drag, where one gesture
   * fires many layout changes and only the gesture belongs on the undo stack —
   * the grid pushes history itself when the drag starts.
   */
  const apply = useCallback(
    (mutate: (document: Dashboard) => Dashboard, opts: { history?: boolean } = {}) => {
      const document = current.current;
      if (!document) return;
      const next = mutate(document);
      if (next === document) return;
      if (opts.history !== false) {
        setPast((stack) => [...stack.slice(-MAX_HISTORY), document]);
        setFuture([]);
      }
      current.current = next;
      setDraft(next);
      setDirty(true);
      scheduleSave(next);
    },
    [scheduleSave],
  );

  /**
   * Snapshot the document without changing it. A drag fires many layout events
   * but is one edit, so the grid marks the start of the gesture and the events
   * themselves are applied with `history: false`.
   */
  const pushHistory = useCallback(() => {
    const document = current.current;
    if (!document) return;
    setPast((stack) => [...stack.slice(-MAX_HISTORY), document]);
    setFuture([]);
  }, []);

  /** Every page edit goes through here, so `pages` is normalized in one place. */
  const setPages = useCallback(
    (mutate: (pages: DashboardPage[]) => DashboardPage[], opts?: { history?: boolean }) =>
      apply((document) => {
        const next = mutate(pagesOf(document)).map((page, index) => ({ ...page, order: index }));
        return { ...document, pages: next, panels: next.flatMap((page) => page.panels) };
      }, opts),
    [apply],
  );

  /** Panel edits act on the page the reader has open, and only that one. */
  const setPanels = useCallback(
    (mutate: (panels: Panel[]) => Panel[], opts?: { history?: boolean }) =>
      setPages(
        (pages) => pages.map((page) => (page.id === activePageId ? { ...page, panels: mutate(page.panels) } : page)),
        opts,
      ),
    [setPages, activePageId],
  );

  const setFilters = useCallback(
    (filters: DashboardFilter[]) => apply((document) => ({ ...document, filters })),
    [apply],
  );

  /** Move one document between the two stacks — undo and redo are the same move. */
  const travel = useCallback(
    (
      from: Dashboard[],
      setFrom: (next: Dashboard[]) => void,
      setTo: (push: (stack: Dashboard[]) => Dashboard[]) => void,
      take: "last" | "first",
    ) => {
      const target = take === "last" ? from[from.length - 1] : from[0];
      const document = current.current;
      if (!target || !document) return;
      setFrom(take === "last" ? from.slice(0, -1) : from.slice(1));
      setTo((stack) =>
        take === "last" ? [document, ...stack].slice(0, MAX_HISTORY) : [...stack, document].slice(-MAX_HISTORY),
      );
      current.current = target;
      setDraft(target);
      setDirty(true);
      scheduleSave(target);
    },
    [scheduleSave],
  );

  const undo = useCallback(() => travel(past, setPast, setFuture, "last"), [past, travel]);
  const redo = useCallback(() => travel(future, setFuture, setPast, "first"), [future, travel]);

  const addPanel = useCallback(
    (panel: PanelDraft): string => {
      const id = crypto.randomUUID();
      setPanels((panels) => [
        ...panels,
        { ...panel, id, layout: { ...panel.layout, y: nextFreeRow(panels) } },
      ]);
      setSelectedId(id);
      return id;
    },
    [setPanels],
  );

  const addPanels = useCallback(
    (drafts: PanelDraft[]) => {
      if (drafts.length === 0) return;
      setPanels((panels) => {
        const next = [...panels];
        // Packed left-to-right across the 12-column grid and wrapped when a
        // panel no longer fits, so a template arrives as a LAYOUT rather than
        // one column of panels the reader then has to arrange by hand.
        let rowTop = nextFreeRow(next);
        let cursorX = 0;
        let rowHeight = 0;
        for (const draft of drafts) {
          const w = Math.min(draft.layout.w, GRID_COLUMNS);
          if (cursorX + w > GRID_COLUMNS) {
            rowTop += rowHeight;
            cursorX = 0;
            rowHeight = 0;
          }
          next.push({
            ...draft,
            id: crypto.randomUUID(),
            layout: { ...draft.layout, w, x: cursorX, y: rowTop },
          });
          cursorX += w;
          rowHeight = Math.max(rowHeight, draft.layout.h);
        }
        return next;
      });
      setSelectedId(null);
    },
    [setPanels],
  );

  const duplicatePanel = useCallback(
    (panelId: string) =>
      setPanels((panels) => {
        const source = panels.find((p) => p.id === panelId);
        if (!source) return panels;
        const copy = { ...clonePanel(source), id: crypto.randomUUID() };
        copy.title = `${source.title ?? "Panel"} copy`;
        copy.layout = { ...copy.layout, y: nextFreeRow(panels) };
        return [...panels, copy];
      }),
    [setPanels],
  );

  const removePanel = useCallback(
    (panelId: string) => {
      setPanels((panels) => panels.filter((p) => p.id !== panelId));
      setSelectedId((current) => (current === panelId ? null : current));
    },
    [setPanels],
  );

  const copyPanel = useCallback(
    (panelId: string) => {
      const source = pagesOf(current.current)
        .flatMap((page) => page.panels)
        .find((p) => p.id === panelId);
      if (source) setClipboard(clonePanel(source));
    },
    [],
  );

  const pastePanel = useCallback(() => {
    if (!clipboard) return;
    setPanels((panels) => [
      ...panels,
      {
        ...clonePanel(clipboard),
        id: crypto.randomUUID(),
        layout: { ...clipboard.layout, y: nextFreeRow(panels) },
      },
    ]);
  }, [clipboard, setPanels]);

  const updatePanel = useCallback(
    (panelId: string, patch: Partial<Panel>) =>
      setPanels((panels) => panels.map((p) => (p.id === panelId ? { ...p, ...patch } : p))),
    [setPanels],
  );

  /** One write for a whole drag/resize gesture. */
  const updateLayouts = useCallback(
    (layouts: Record<string, Panel["layout"]>) =>
      setPanels(
        (panels) =>
          panels.map((panel) => (layouts[panel.id] ? { ...panel, layout: layouts[panel.id]! } : panel)),
        { history: false },
      ),
    [setPanels],
  );

  // ── pages ──────────────────────────────────────────────────────────────────

  const addPage = useCallback(() => {
    const id = crypto.randomUUID().slice(0, 8);
    setPages((pages) => [...pages, { id, name: `Page ${pages.length + 1}`, order: pages.length, panels: [] }]);
    setActivePageId(id);
  }, [setPages]);

  const renamePage = useCallback(
    (pageId: string, name: string) =>
      setPages((pages) => pages.map((page) => (page.id === pageId ? { ...page, name } : page))),
    [setPages],
  );

  const removePage = useCallback(
    (pageId: string) =>
      setPages((pages) => {
        // The last page never goes: a dashboard with no pages has nowhere to
        // put the next panel, and the server would compile one back anyway.
        if (pages.length <= 1) return pages;
        return pages.filter((page) => page.id !== pageId);
      }),
    [setPages],
  );

  const movePage = useCallback(
    (pageId: string, delta: number) =>
      setPages((pages) => {
        const index = pages.findIndex((page) => page.id === pageId);
        const target = index + delta;
        if (index < 0 || target < 0 || target >= pages.length) return pages;
        const next = [...pages];
        const [moved] = next.splice(index, 1);
        next.splice(target, 0, moved!);
        return next;
      }),
    [setPages],
  );

  // Undo/redo and clipboard shortcuts, edit mode only.
  useEffect(() => {
    if (!editing) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      if (event.key === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if ((event.key === "z" && event.shiftKey) || event.key === "y") {
        event.preventDefault();
        redo();
      } else if (event.key === "c" && selectedId) {
        copyPanel(selectedId);
      } else if (event.key === "v") {
        pastePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, undo, redo, copyPanel, pastePanel, selectedId]);

  const panels = useMemo(
    () => pages.find((page) => page.id === activePageId)?.panels ?? pages[0]?.panels ?? [],
    [pages, activePageId],
  );
  const selected = useMemo(
    () => panels.find((panel) => panel.id === selectedId) ?? null,
    [panels, selectedId],
  );

  return {
    draft,
    pages,
    activePageId: pages.some((page) => page.id === activePageId) ? activePageId : (pages[0]?.id ?? ""),
    setActivePage: setActivePageId,
    panels,
    filters: draft?.filters ?? [],
    setFilters,
    savedPanelIds,
    dirty,
    saving: update.isPending,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    pushHistory,
    undo,
    redo,
    selectedId,
    select: setSelectedId,
    selected,
    updatePanel,
    updateLayouts,
    addPanel,
    addPanels,
    duplicatePanel,
    removePanel,
    copyPanel,
    pastePanel,
    hasClipboard: clipboard !== null,
    addPage,
    renamePage,
    removePage,
    movePage,
    saveNow: async () => {
      if (timer.current) clearTimeout(timer.current);
      await flush();
    },
  };
}
