"use client";

// docs/ANALYTICS.md R2 — what every Real users view is filtered by.
//
// The TIME RANGE is the application's shared context bar range (lib/app-context.ts), so
// moving it on Health or Logs moves it here too. The environment and version are NOT the
// context bar's: RUM's `app.env` / `app.version` are whatever the page's `rum.js` snippet
// says (`data-env`, `data-version`), which need not match an Application environment's
// slot — so they are filters of their own, picked from what the data actually contains,
// kept per application for the browser session and shared by the RUM views.

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useAppScope } from "@/lib/app-context";
import type { RumScopeQuery } from "@/lib/api/endpoints/rum";
import type { AppKind } from "@/lib/api/endpoints/applications";

interface RumFilter {
  env?: string;
  version?: string;
}

interface RumFilterStore {
  filters: Record<string, RumFilter>;
  set: (appId: string, patch: RumFilter) => void;
}

export const useRumFilterStore = create<RumFilterStore>()(
  persist(
    (set) => ({
      filters: {},
      set: (appId, p) => set((s) => ({ filters: { ...s.filters, [appId]: { ...(s.filters[appId] ?? {}), ...p } } })),
    }),
    { name: "ibrahim-rum-filter", storage: createJSONStorage(() => sessionStorage) },
  ),
);

const EMPTY: RumFilter = {};

export function useRumFilter(appId: string): RumFilter {
  return useRumFilterStore((s) => s.filters[appId] ?? EMPTY);
}

/** The query every RUM read sends: `now-<range>` from the context bar, plus env/version. */
export function useRumScope(appId: string): RumScopeQuery & { rangeLabel: string } {
  const { range } = useAppScope(appId);
  const f = useRumFilter(appId);
  return { from: `now-${range}`, env: f.env, version: f.version, rangeLabel: range };
}

/**
 * Whether an application of this kind can produce real-user data. RUM comes from
 * `rum.js` running in a page, so an API or a worker never can; `docker` / `k8s`
 * may or may not serve a site, so they are `maybe` (decided by whether a RUM key exists).
 * Unknown (older server, still loading) reads as `maybe`.
 */
export function rumApplies(kind: AppKind | undefined): "yes" | "maybe" | "no" {
  if (kind === "web" || kind === "static") return "yes";
  if (kind === "api" || kind === "worker") return "no";
  return "maybe";
}
