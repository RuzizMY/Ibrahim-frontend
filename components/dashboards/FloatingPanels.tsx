"use client";

// Pinned panels, floating over the shell.
//
// A panel worth watching should not need its dashboard open. A pin is a chip —
// a title and the one figure the panel comes down to, never the chart — that
// follows the reader across the product. Click it for a quick view (the first
// rows, and the actions: open the panel, refresh, unpin); drag it anywhere.
//
// It asks the same route the panel itself asks, so a pin can never show a
// reader rows the dashboard would not.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, GripVertical, Loader2, PinOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, isApiError } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import { pinLevel, usePinnedPanels, type PinLevel, type PinnedPanel, type PinThresholds } from "@/lib/pinned-panels";
import { cn } from "@/lib/utils";
import { toVizDataset } from "@/lib/viz-adapt";
import { formatValue } from "@/lib/viz-format";
import { ValueSkeleton } from "@/components/ops";

/** A pin re-asks on its own; a federated join is not something to run every few seconds. */
const REFRESH_MS = 5 * 60_000;
/** Pointer travel before a press is a drag rather than a click. */
const DRAG_THRESHOLD = 4;
const PREVIEW_ROWS = 5;
const PREVIEW_COLUMNS = 4;
const EDGE = 8;
/** The default stack: down the right edge, clear of the topbar. */
const STACK_TOP = 88;
const STACK_STEP = 48;

const NO_THRESHOLDS: PinThresholds = { direction: "above", warn: null, critical: null };

const LEVEL_DOT: Record<PinLevel, string> = { ok: "bg-ok", warn: "bg-warn", critical: "bg-destructive" };
const LEVEL_TEXT: Record<PinLevel, string> = { ok: "text-foreground", warn: "text-warn", critical: "text-destructive" };
const LEVEL_BORDER: Record<PinLevel, string> = {
  ok: "border-border",
  warn: "border-warn/60",
  critical: "border-destructive/60",
};

/** An empty box clears the threshold; anything that is not a number is ignored. */
const parseLimit = (raw: string): number | null | undefined => {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
};

export function FloatingPanels() {
  const workspaceId = useAuthStore((state) => state.activeWorkspaceId);
  const pins = usePinnedPanels((state) => state.pins);
  const mine = pins.filter((pin) => pin.workspaceId === workspaceId);
  return (
    <>
      {mine.map((pin, index) => (
        <FloatingPanel key={`${pin.dashId}:${pin.panelId}`} pin={pin} index={index} />
      ))}
    </>
  );
}

function FloatingPanel({ pin, index }: { pin: PinnedPanel; index: number }) {
  const move = usePinnedPanels((state) => state.move);
  const unpin = usePinnedPanels((state) => state.unpin);
  const setThresholds = usePinnedPanels((state) => state.setThresholds);
  const thresholds = pin.thresholds ?? NO_THRESHOLDS;

  const dataQuery = useQuery({
    queryKey: ["pinned-panel", pin.dashId, pin.panelId],
    queryFn: () => api.dashboards.panelData(pin.dashId, pin.panelId, {}),
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
    retry: false,
  });

  const dataset = useMemo(
    () =>
      dataQuery.data
        ? toVizDataset({ id: pin.panelId, label: pin.title, sourceId: "", query: "" }, dataQuery.data)
        : null,
    [dataQuery.data, pin.panelId, pin.title],
  );

  // What the panel comes down to: its figure when it is one row with a
  // measure, otherwise how many rows it holds — which, for a list of things
  // that need attention, is the figure.
  // `value` is the same figure as a number — what a threshold is compared to.
  const figure = useMemo(() => {
    if (!dataset) return null;
    const metric = dataset.fields.find((field) => field.kind === "metric");
    if (dataset.rows.length === 1 && metric) {
      const raw = dataset.rows[0]![metric.key];
      const value = typeof raw === "number" ? raw : Number(raw);
      return { text: formatValue(raw, { field: metric }), value: Number.isFinite(value) ? value : null };
    }
    const count = dataQuery.data?.rowCount ?? dataset.rows.length;
    return {
      text: `${count.toLocaleString()}${dataQuery.data?.truncated ? "+" : ""} row${count === 1 ? "" : "s"}`,
      value: count,
    };
  }, [dataset, dataQuery.data]);
  const headline = figure?.text ?? null;
  // Stale numbers keep their colour while a refresh is in flight; a failed read has none.
  const level = dataQuery.isError ? null : pinLevel(figure?.value ?? null, pin.thresholds);

  const gone = isApiError(dataQuery.error) && dataQuery.error.status === 404;

  const containerRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ pointerX: number; pointerY: number; left: number; top: number; dragging: boolean } | null>(null);
  const [dragPosition, setDragPosition] = useState<{ x: number; y: number } | null>(null);
  const [open, setOpen] = useState(false);
  // Which way the quick view opens, decided from where the chip sits when clicked.
  const [placement, setPlacement] = useState({ alignRight: true, above: false });

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    press.current = { pointerX: event.clientX, pointerY: event.clientY, left: rect.left, top: rect.top, dragging: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const state = press.current;
    if (!state) return;
    const dx = event.clientX - state.pointerX;
    const dy = event.clientY - state.pointerY;
    if (!state.dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    state.dragging = true;
    setOpen(false);
    setDragPosition({ x: state.left + dx, y: state.top + dy });
  };

  const onPointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    const state = press.current;
    press.current = null;
    if (!state) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    const rect = containerRef.current?.getBoundingClientRect();
    if (state.dragging) {
      if (rect) {
        // Stored inside the viewport, so a pin dropped half off-screen is still reachable.
        move(pin.dashId, pin.panelId, {
          x: Math.min(Math.max(rect.left, EDGE), window.innerWidth - rect.width - EDGE),
          y: Math.min(Math.max(rect.top, EDGE), window.innerHeight - rect.height - EDGE),
        });
      }
      setDragPosition(null);
      return;
    }
    if (rect) {
      setPlacement({
        alignRight: rect.left + rect.width / 2 > window.innerWidth / 2,
        above: rect.top > window.innerHeight * 0.6,
      });
    }
    setOpen((prev) => !prev);
  };

  const position = dragPosition ?? pin.position;
  // A stored position is clamped again at render: the window may be smaller
  // than the one the pin was dropped in.
  const style: React.CSSProperties = position
    ? {
        left: `clamp(${EDGE}px, ${position.x}px, calc(100vw - 12rem))`,
        top: `clamp(${EDGE}px, ${position.y}px, calc(100vh - 3rem))`,
      }
    : { right: 16, top: STACK_TOP + index * STACK_STEP };

  const previewFields = dataset?.fields.slice(0, PREVIEW_COLUMNS) ?? [];
  const previewRows = dataset?.rows.slice(0, PREVIEW_ROWS) ?? [];
  const updatedAt = dataQuery.dataUpdatedAt
    ? new Date(dataQuery.dataUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <div ref={containerRef} className="fixed z-30" style={style}>
      <button
        type="button"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          press.current = null;
          setDragPosition(null);
        }}
        aria-expanded={open}
        title="Click for a quick view · drag to move"
        className={cn(
          "surface-highlight flex max-w-64 touch-none select-none items-center gap-2 rounded-full border bg-card py-1.5 pr-3 pl-1.5 text-xs shadow-lg outline-none transition-colors duration-200 hover:border-border-strong focus-visible:ring-1 focus-visible:ring-ring",
          level ? LEVEL_BORDER[level] : "border-border",
          dragPosition ? "cursor-grabbing" : "cursor-grab",
        )}
      >
        <GripVertical className="size-3.5 shrink-0 text-fg-subtle" />
        <span
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            // With a threshold the dot is the STATUS; without one it only says the read worked.
            dataQuery.isError ? "bg-fg-subtle" : level ? LEVEL_DOT[level] : "bg-ok",
            dataQuery.isFetching && "animate-pulse",
          )}
        />
        <span className="min-w-0 truncate text-muted-foreground">{pin.title}</span>
        <span className={cn("shrink-0 font-medium tabular-nums", level ? LEVEL_TEXT[level] : "text-foreground")}>
          {dataQuery.isLoading ? <ValueSkeleton /> : dataQuery.isError ? "unavailable" : headline}
        </span>
      </button>

      {open && (
        <div
          className={cn(
            "surface-highlight absolute w-80 max-w-[calc(100vw-1rem)] space-y-3 rounded-xl border border-border bg-card p-3.5 text-[13px] shadow-xl animate-in fade-in duration-150",
            placement.alignRight ? "right-0" : "left-0",
            placement.above ? "bottom-full mb-2" : "top-full mt-2",
          )}
        >
          <div>
            <p className="truncate text-xs font-medium text-foreground">{pin.title}</p>
            <p className="text-[11px] text-fg-subtle">
              {dataQuery.isError
                ? gone
                  ? "This panel no longer exists."
                  : isApiError(dataQuery.error)
                    ? dataQuery.error.message
                    : "The panel's data could not be read."
                : updatedAt
                  ? `Updated ${updatedAt}${dataQuery.data?.fromCache ? " · from cache" : ""}`
                  : "Loading…"}
            </p>
          </div>

          {dataset && !dataQuery.isError && (
            <>
              <p className={cn("text-2xl font-semibold tabular-nums", level ? LEVEL_TEXT[level] : "text-foreground")}>
                {headline}
              </p>
              {previewRows.length > 0 && dataset.rows.length > 1 && (
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="border-b border-border text-left text-fg-subtle">
                        {previewFields.map((field) => (
                          <th key={field.key} className="max-w-28 truncate px-2 py-1 font-normal">
                            {field.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.map((row, rowIndex) => (
                        <tr key={rowIndex} className="border-b border-border/60 last:border-0">
                          {previewFields.map((field) => (
                            <td key={field.key} className="max-w-28 truncate px-2 py-1 tabular-nums">
                              {formatValue(row[field.key], { field })}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {dataset.rows.length > PREVIEW_ROWS && (
                <p className="text-[11px] text-fg-subtle">
                  First {PREVIEW_ROWS} of {dataset.rows.length.toLocaleString()} — open the panel for the rest.
                </p>
              )}
            </>
          )}

          {!gone && (
            <div className="space-y-1.5">
              <p className="text-[11px] text-fg-subtle">Colour the chip when the figure is</p>
              <div className="grid grid-cols-3 gap-2">
                <Select
                  value={thresholds.direction}
                  onValueChange={(v) =>
                    setThresholds(pin.dashId, pin.panelId, { ...thresholds, direction: v === "below" ? "below" : "above" })
                  }
                >
                  <SelectTrigger className="h-7 w-full text-[11px]">
                    <SelectValue>{(value) => (value === "below" ? "at or below" : "at or above")}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="above">at or above</SelectItem>
                    <SelectItem value="below">at or below</SelectItem>
                  </SelectContent>
                </Select>
                {(["warn", "critical"] as const).map((key) => (
                  <Input
                    key={key}
                    inputMode="decimal"
                    defaultValue={thresholds[key] ?? ""}
                    onChange={(e) => {
                      const limit = parseLimit(e.target.value);
                      if (limit !== undefined) setThresholds(pin.dashId, pin.panelId, { ...thresholds, [key]: limit });
                    }}
                    placeholder={key === "warn" ? "amber at" : "red at"}
                    aria-label={key === "warn" ? "Amber threshold" : "Red threshold"}
                    className={cn("h-7 text-[11px]", key === "warn" ? "placeholder:text-warn/70" : "placeholder:text-destructive/70")}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {!gone && (
              <Button
                size="sm"
                render={<Link href={`/dashboards?id=${pin.dashId}&panel=${pin.panelId}`} />}
                onClick={() => setOpen(false)}
              >
                <ExternalLink className="mr-2 size-3.5" />
                Open panel
              </Button>
            )}
            {!gone && (
              <Button variant="outline" size="sm" disabled={dataQuery.isFetching} onClick={() => dataQuery.refetch()}>
                {dataQuery.isFetching ? (
                  <Loader2 className="mr-2 size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 size-3.5" />
                )}
                Refresh
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => unpin(pin.dashId, pin.panelId)}>
              <PinOff className="mr-2 size-3.5" />
              Unpin
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
