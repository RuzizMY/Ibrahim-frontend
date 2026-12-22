"use client";

// PLAN_12 D1 — the grid (§9).
//
// One component renders both modes. View mode is the same grid with every item
// static, so what a viewer sees is exactly what the editor arranged — a separate
// read-only layout would be a second source of truth about where a panel sits.

import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  ResponsiveGridLayout,
  useContainerWidth,
  type Layout,
  type ResponsiveLayouts,
} from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { cn } from "@/lib/utils";
import type { Panel } from "@/lib/api/endpoints/dashboards";

/** 12 columns at the widths a dashboard is arranged for; narrow screens stack. */
const COLS = { lg: 12, md: 12, sm: 6, xs: 4, xxs: 2 };
const BREAKPOINTS = { lg: 1200, md: 996, sm: 768, xs: 480, xxs: 0 };
const ROW_HEIGHT = 26;

export interface DashboardGridProps {
  panels: Panel[];
  editing: boolean;
  selectedId: string | null;
  onSelect: (panelId: string | null) => void;
  /** one call per finished gesture — the editor turns it into one undo step */
  onLayoutChange: (layouts: Record<string, Panel["layout"]>) => void;
  onGestureStart: () => void;
  renderPanel: (panel: Panel) => React.ReactNode;
  /** a panel the reader arrived FOR (a pinned widget's link) — scrolled to and flashed once */
  focusId?: string | null;
}

export function DashboardGrid({
  panels,
  editing,
  selectedId,
  onSelect,
  onLayoutChange,
  onGestureStart,
  renderPanel,
  focusId = null,
}: DashboardGridProps) {
  const { width, containerRef, mounted } = useContainerWidth();

  const focused = useRef<string | null>(null);
  const hasFocus = !!focusId && panels.some((panel) => panel.id === focusId);
  useEffect(() => {
    if (!mounted || !hasFocus || !focusId || focused.current === focusId) return;
    focused.current = focusId;
    // After the grid has placed its items — it positions them in its own effect.
    const frame = requestAnimationFrame(() => {
      const element = containerRef.current?.querySelector<HTMLElement>(`[data-panel-id="${CSS.escape(focusId)}"]`);
      if (!element) return;
      element.scrollIntoView({ block: "center", behavior: "smooth" });
      element.animate(
        [{ boxShadow: "0 0 0 2px var(--primary)" }, { boxShadow: "0 0 0 2px transparent" }],
        { duration: 2400, easing: "ease-out" },
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [mounted, hasFocus, focusId, containerRef]);

  const layouts = useMemo<ResponsiveLayouts<string>>(
    () => ({
      lg: panels.map((panel) => ({
        i: panel.id,
        x: panel.layout.x,
        y: panel.layout.y,
        w: panel.layout.w,
        h: panel.layout.h,
        minW: 2,
        minH: 4,
        static: !editing || panel.locked === true,
      })),
    }),
    [panels, editing],
  );

  const handleChange = useCallback(
    (current: Layout, all: ResponsiveLayouts<string>) => {
      if (!editing) return;
      // Only the widest breakpoint writes back. The narrow layouts the grid
      // derives are a rendering convenience, not an arrangement someone made —
      // saving them would rewrite a desktop dashboard because a phone opened it.
      const source = all.lg ?? current;
      const next: Record<string, Panel["layout"]> = {};
      let changed = false;
      for (const item of source) {
        const panel = panels.find((p) => p.id === item.i);
        if (!panel) continue;
        if (
          panel.layout.x !== item.x ||
          panel.layout.y !== item.y ||
          panel.layout.w !== item.w ||
          panel.layout.h !== item.h
        ) {
          changed = true;
        }
        next[item.i] = { x: item.x, y: item.y, w: item.w, h: item.h };
      }
      if (changed) onLayoutChange(next);
    },
    [editing, panels, onLayoutChange],
  );

  return (
    <div ref={containerRef} className="-mx-2">
      {mounted && (
        <ResponsiveGridLayout
          width={width}
          // The library's own CSS is unlayered, so the token repaint needs `!`:
          // teal drop placeholder on the frame radius, a subtle-grey resize corner.
          className={cn(
            "[&_.react-grid-placeholder]:rounded-xl! [&_.react-grid-placeholder]:bg-primary!",
            editing && "select-none",
          )}
          layouts={layouts}
          breakpoints={BREAKPOINTS}
          cols={COLS}
          rowHeight={ROW_HEIGHT}
          margin={[16, 16]}
          containerPadding={[8, 0]}
          dragConfig={{ enabled: editing, handle: ".panel-drag-handle" }}
          resizeConfig={{ enabled: editing }}
          onDragStart={onGestureStart}
          onResizeStart={onGestureStart}
          onLayoutChange={handleChange}
        >
          {panels.map((panel) => (
            <div
              key={panel.id}
              data-panel-id={panel.id}
              onMouseDownCapture={() => editing && onSelect(panel.id)}
              className={cn(
                "min-w-0 overflow-hidden rounded-xl",
                "[&>.react-resizable-handle]:bg-none! [&>.react-resizable-handle::after]:border-fg-subtle!",
                editing && "ring-1 ring-transparent transition-shadow",
                editing && selectedId === panel.id && "ring-2 ring-primary",
              )}
            >
              {renderPanel(panel)}
            </div>
          ))}
        </ResponsiveGridLayout>
      )}
    </div>
  );
}
