"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { GripHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

const HANDLE_PX = 12;
const KEY_STEP = 24;

function readStored(key: string | undefined): number | null {
  if (!key) return null;
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function writeStored(key: string | undefined, value: number) {
  if (!key) return;
  try {
    localStorage.setItem(key, String(Math.round(value)));
  } catch {
    // private window / blocked storage: the split still works, it just is not remembered
  }
}

/**
 * Editor-over-result split for the query consoles. The top pane owns a pixel height and the
 * bottom takes whatever is left, so dragging the handle trades height between the two.
 * `container` is the element both panes live in — the clamp keeps `minBottom` px for the
 * result, and re-applies when that element is resized so a shrinking window never pushes
 * the result off screen.
 */
export function useVerticalSplit({
  container,
  defaultSize,
  minTop = 64,
  minBottom = 120,
  storageKey,
}: {
  container: RefObject<HTMLElement | null>;
  defaultSize: number;
  minTop?: number;
  minBottom?: number;
  /** localStorage key; the size is remembered per console when given */
  storageKey?: string;
}) {
  const [size, setSize] = useState(defaultSize);
  // the remembered size is applied on the first observation, not in render:
  // localStorage does not exist on the server
  const restored = useRef(false);

  const clamp = (v: number) => {
    const total = container.current?.clientHeight ?? 0;
    const max = total > 0 ? Math.max(minTop, total - minBottom - HANDLE_PX) : Number.POSITIVE_INFINITY;
    return Math.min(max, Math.max(minTop, v));
  };
  const clampRef = useRef(clamp);
  useEffect(() => {
    clampRef.current = clamp;
  });

  // re-clamp whenever the container resizes, so a shrinking window never pushes the result off screen
  useEffect(() => {
    const el = container.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const stored = restored.current ? null : readStored(storageKey);
      restored.current = true;
      setSize((s) => clampRef.current(stored ?? s));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [container, storageKey]);

  const commit = (v: number) => {
    const next = clamp(v);
    setSize(next);
    writeStored(storageKey, next);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startSize = size;
    let last = size;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "row-resize";
    const move = (ev: PointerEvent) => {
      last = clamp(startSize + ev.clientY - startY);
      setSize(last);
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      writeStored(storageKey, last);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowUp") commit(size - KEY_STEP);
    else if (e.key === "ArrowDown") commit(size + KEY_STEP);
    else if (e.key === "Home") commit(minTop);
    else if (e.key === "End") commit(container.current?.clientHeight ?? size);
    else return;
    e.preventDefault();
  };

  const reset = () => commit(defaultSize);

  return { size, setSize: commit, reset, handleProps: { onPointerDown, onKeyDown, onDoubleClick: reset } };
}

/** The bar between the panes: a real 12px target, never a negative-margin hairline. */
export function SplitHandle({
  className,
  label = "Resize editor and result",
  ...handlers
}: {
  className?: string;
  label?: string;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onDoubleClick: () => void;
}) {
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      tabIndex={0}
      title="Drag to resize · double-click to reset · ↑/↓ with focus"
      {...handlers}
      style={{ height: HANDLE_PX }}
      className={cn(
        "group/split relative z-10 flex shrink-0 cursor-row-resize touch-none items-center justify-center bg-elev-2 outline-none transition-colors hover:bg-elev-3 focus-visible:bg-elev-3",
        className,
      )}
    >
      <GripHorizontal className="size-3 text-fg-subtle transition-colors group-hover/split:text-foreground group-focus-visible/split:text-foreground" />
    </div>
  );
}
