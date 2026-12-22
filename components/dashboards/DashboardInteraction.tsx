"use client";

// PLAN_12 D3 — the interaction bus (§13, §15, §16).
//
// One piece of state for everything a reader does to a dashboard without
// editing it: the filter controls' values, the marks they clicked on one panel
// that narrow the others, and how deep each panel is drilled. It is deliberately
// NOT part of the editor's document — none of it is saved, and a reload puts
// the dashboard back the way its author arranged it.
//
// Everything here is a REQUEST, never a result. The values travel to the server
// on each panel's data call, where the stored definitions decide what they
// actually mean; nothing in this file can widen what a panel may read.

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type {
  CrossFilter,
  DashboardFilter,
  FilterValue,
  Panel,
} from "@/lib/api/endpoints/dashboards";
import type { VizPanelConfig } from "@/lib/viz-types";

/** A cross-filter carries who emitted it and who it was aimed at. */
export interface ActiveCrossFilter extends CrossFilter {
  sourcePanelId: string;
  /** resolved from the SOURCE panel's config at emit time */
  targets: "all" | string[];
  label: string;
}

export interface DrillState {
  level: number;
  path: CrossFilter[];
}

export interface DashboardInteractionValue {
  filterValues: Record<string, FilterValue>;
  setFilterValue: (filterId: string, value: FilterValue) => void;
  resetFilters: () => void;
  crossFilters: ActiveCrossFilter[];
  emitCrossFilter: (source: { panelId: string; config: VizPanelConfig }, click: CrossFilter) => void;
  clearCrossFilters: () => void;
  removeCrossFilter: (index: number) => void;
  /** what this panel should send: everyone else's clicks that were aimed at it */
  crossFiltersFor: (panel: Panel, config: VizPanelConfig) => CrossFilter[];
  drill: Record<string, DrillState>;
  drillDown: (panelId: string, click: CrossFilter) => void;
  /** pop back to a level; 0 is the panel as its author saved it */
  drillTo: (panelId: string, level: number) => void;
}

const DashboardInteractionContext = createContext<DashboardInteractionValue | null>(null);

export function useDashboardInteraction(): DashboardInteractionValue {
  const value = useContext(DashboardInteractionContext);
  if (!value) throw new Error("useDashboardInteraction must be used inside DashboardInteractionProvider");
  return value;
}

/** Filter defaults, so a dashboard opens showing what its author intended. */
function initialValues(filters: DashboardFilter[]): Record<string, FilterValue> {
  const out: Record<string, FilterValue> = {};
  for (const filter of filters) {
    if (filter.defaultValue !== undefined && filter.defaultValue !== null) {
      out[filter.id] = filter.defaultValue;
    }
  }
  return out;
}

export function DashboardInteractionProvider({
  filters,
  children,
}: {
  filters: DashboardFilter[];
  children: React.ReactNode;
}) {
  const [filterValues, setFilterValues] = useState<Record<string, FilterValue>>(() =>
    initialValues(filters),
  );
  const [crossFilters, setCrossFilters] = useState<ActiveCrossFilter[]>([]);
  const [drill, setDrill] = useState<Record<string, DrillState>>({});

  const setFilterValue = useCallback((filterId: string, value: FilterValue) => {
    setFilterValues((current) => ({ ...current, [filterId]: value }));
    // Changing a filter re-frames the whole page; a click made against the old
    // frame would keep narrowing rows that are no longer on screen.
    setCrossFilters([]);
  }, []);

  const resetFilters = useCallback(() => {
    setFilterValues(initialValues(filters));
    setCrossFilters([]);
    setDrill({});
  }, [filters]);

  const emitCrossFilter = useCallback(
    (source: { panelId: string; config: VizPanelConfig }, click: CrossFilter) => {
      const emit = source.config.interaction?.emit ?? "all";
      if (emit === "none") return;
      setCrossFilters((current) => {
        // Clicking the same field twice replaces rather than stacks: two values
        // for one column would be an AND that matches nothing.
        const rest = current.filter(
          (existing) => !(existing.sourcePanelId === source.panelId && existing.field === click.field),
        );
        return [
          ...rest,
          {
            ...click,
            sourcePanelId: source.panelId,
            targets: emit,
            label: `${click.field}: ${Array.isArray(click.value) ? click.value.join(", ") : String(click.value)}`,
          },
        ];
      });
    },
    [],
  );

  const clearCrossFilters = useCallback(() => setCrossFilters([]), []);
  const removeCrossFilter = useCallback(
    (index: number) => setCrossFilters((current) => current.filter((_, i) => i !== index)),
    [],
  );

  const crossFiltersFor = useCallback(
    (panel: Panel, config: VizPanelConfig): CrossFilter[] => {
      if (config.interaction?.receive === false) return [];
      return crossFilters
        // A panel is never narrowed by its own click: the mark it emitted is
        // already the row it is showing.
        .filter((cf) => cf.sourcePanelId !== panel.id)
        .filter((cf) => cf.targets === "all" || cf.targets.includes(panel.id))
        .map(({ field, value }) => ({ field, value }));
    },
    [crossFilters],
  );

  const drillDown = useCallback((panelId: string, click: CrossFilter) => {
    setDrill((current) => {
      const state = current[panelId] ?? { level: 0, path: [] };
      return { ...current, [panelId]: { level: state.level + 1, path: [...state.path, click] } };
    });
  }, []);

  const drillTo = useCallback((panelId: string, level: number) => {
    setDrill((current) => {
      if (level <= 0) {
        const { [panelId]: _dropped, ...rest } = current;
        return rest;
      }
      const state = current[panelId] ?? { level: 0, path: [] };
      return { ...current, [panelId]: { level, path: state.path.slice(0, level) } };
    });
  }, []);

  const value = useMemo<DashboardInteractionValue>(
    () => ({
      filterValues,
      setFilterValue,
      resetFilters,
      crossFilters,
      emitCrossFilter,
      clearCrossFilters,
      removeCrossFilter,
      crossFiltersFor,
      drill,
      drillDown,
      drillTo,
    }),
    [
      filterValues,
      setFilterValue,
      resetFilters,
      crossFilters,
      emitCrossFilter,
      clearCrossFilters,
      removeCrossFilter,
      crossFiltersFor,
      drill,
      drillDown,
      drillTo,
    ],
  );

  return (
    <DashboardInteractionContext.Provider value={value}>{children}</DashboardInteractionContext.Provider>
  );
}
