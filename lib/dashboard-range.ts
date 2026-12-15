"use client";

// The window the dashboard pages measure over — `/`, `/observe`, `/observe/[id]`.
// Picked ONCE, in the topbar (`DashboardRangePicker`), and read by every page that
// draws a windowed number, so a service's status on the overview and on the
// services list is computed over the same window and the two counts agree.
// Kept per browser and mirrored into `?range=` by the picker, so a link opens
// on the window it was sent with.

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { ObserveRange } from "@/lib/api/endpoints/observe";

export const TIME_RANGES: ObserveRange[] = ["15m", "1h", "6h", "24h", "7d"];
export const DEFAULT_TIME_RANGE: ObserveRange = "1h";

export const TIME_RANGE_LABEL: Record<ObserveRange, string> = {
  "15m": "last 15 minutes",
  "1h": "last hour",
  "6h": "last 6 hours",
  "24h": "last 24 hours",
  "7d": "last 7 days",
};

export function isTimeRange(v: unknown): v is ObserveRange {
  return typeof v === "string" && (TIME_RANGES as string[]).includes(v);
}

/** Pages whose numbers follow the topbar window — the topbar shows the picker only here. */
export function pathUsesDashboardRange(pathname: string): boolean {
  return pathname === "/" || pathname === "/observe" || /^\/observe\/[^/]+$/.test(pathname);
}

interface TimeRangeStore {
  range: ObserveRange;
  setRange: (r: ObserveRange) => void;
}

export const useTimeRangeStore = create<TimeRangeStore>()(
  persist(
    (set) => ({
      range: DEFAULT_TIME_RANGE,
      setRange: (r) => set({ range: r }),
    }),
    {
      name: "ibrahim-time-range",
      storage: createJSONStorage(() => localStorage),
      // a stored value from an older build that no longer names a range reads as the default
      merge: (persisted, current) => {
        const r = (persisted as Partial<TimeRangeStore> | undefined)?.range;
        return { ...current, range: isTimeRange(r) ? r : DEFAULT_TIME_RANGE };
      },
    },
  ),
);

/** The current dashboard window. */
export function useTimeRange(): ObserveRange {
  return useTimeRangeStore((s) => s.range);
}
