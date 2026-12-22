// Dashboard panels pinned as floating widgets.
//
// A pin is a reader's own arrangement, not part of the dashboard: two people
// watching the same panel want it in different corners, and one of them
// unpinning it must not unpin it for the other. So it lives in this browser,
// beside the active-workspace choice, and never reaches the server.

import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * When a pin's figure stops being fine. `above` suits a count of things gone
 * wrong (drift, errors); `below` suits a rate that should stay high.
 */
export interface PinThresholds {
  direction: "above" | "below";
  warn: number | null;
  critical: number | null;
}

export type PinLevel = "ok" | "warn" | "critical";

/**
 * The worst threshold the value has reached, or null when none is set — a pin
 * nobody gave a threshold has no opinion, and must not read as "ok".
 */
export function pinLevel(value: number | null, thresholds: PinThresholds | undefined): PinLevel | null {
  if (!thresholds || (thresholds.warn === null && thresholds.critical === null)) return null;
  if (value === null || Number.isNaN(value)) return null;
  const reached = (limit: number | null) =>
    limit !== null && (thresholds.direction === "above" ? value >= limit : value <= limit);
  if (reached(thresholds.critical)) return "critical";
  if (reached(thresholds.warn)) return "warn";
  return "ok";
}

export interface PinnedPanel {
  /** a pin names a dashboard, and a dashboard belongs to one workspace */
  workspaceId: string;
  dashId: string;
  panelId: string;
  /** the panel's title when it was pinned — shown before any data arrives */
  title: string;
  /** top-left in viewport px once dragged; null ⇒ the default stack on the right */
  position: { x: number; y: number } | null;
  thresholds?: PinThresholds;
}

interface PinnedPanelsStore {
  pins: PinnedPanel[];
  pin: (panel: Omit<PinnedPanel, "position" | "thresholds">) => void;
  unpin: (dashId: string, panelId: string) => void;
  move: (dashId: string, panelId: string, position: { x: number; y: number }) => void;
  setThresholds: (dashId: string, panelId: string, thresholds: PinThresholds) => void;
}

const same = (pin: PinnedPanel, dashId: string, panelId: string) => pin.dashId === dashId && pin.panelId === panelId;

/** More than this and the widgets stop being a glance and start being a second dashboard. */
export const MAX_PINNED_PANELS = 8;

export const usePinnedPanels = create<PinnedPanelsStore>()(
  persist(
    (set) => ({
      pins: [],
      pin: (panel) =>
        set((state) =>
          state.pins.some((p) => same(p, panel.dashId, panel.panelId))
            ? state
            : { pins: [...state.pins, { ...panel, position: null }] },
        ),
      unpin: (dashId, panelId) => set((state) => ({ pins: state.pins.filter((p) => !same(p, dashId, panelId)) })),
      move: (dashId, panelId, position) =>
        set((state) => ({ pins: state.pins.map((p) => (same(p, dashId, panelId) ? { ...p, position } : p)) })),
      setThresholds: (dashId, panelId, thresholds) =>
        set((state) => ({ pins: state.pins.map((p) => (same(p, dashId, panelId) ? { ...p, thresholds } : p)) })),
    }),
    { name: "ibrahim-pinned-panels" },
  ),
);
