"use client";

// A dashboard drawn for a reader with no session — the signed embed and the
// public share link. Both hand the server a token instead of a cookie, and both
// get panels already reduced to what DRAWS them, so the frame is given a
// fetcher and a resolved display config and never reaches for an endpoint that
// would need credentials this reader does not have.

import { useMemo, useState } from "react";
import { DashboardFilterBar } from "@/components/dashboards/DashboardFilterBar";
import { DashboardGrid } from "@/components/dashboards/DashboardGrid";
import { PageTabs } from "@/components/dashboards/PageTabs";
import { PanelFrame } from "@/components/dashboards/PanelFrame";
import type {
  CompareMode,
  GraphMapping,
  VizPanelConfig,
  VizType,
} from "@/lib/viz-types";
import type {
  DashboardFilter,
  EmbeddedPanel,
  FilterOptions,
  Panel,
  PanelData,
  PanelDataBody,
} from "@/lib/api/endpoints/dashboards";

export interface ReadOnlyDashboardProps {
  dashboardId: string;
  pages: { id: string; name: string; order: number; panels: EmbeddedPanel[] }[];
  filters: (DashboardFilter & { locked?: boolean })[];
  hideFilters?: boolean;
  loadOptions: (filterId: string) => Promise<FilterOptions>;
  fetchData: (panelId: string, body: PanelDataBody) => Promise<PanelData>;
}

/** Must be rendered inside a `DashboardInteractionProvider` for the same filters. */
export function ReadOnlyDashboard({
  dashboardId,
  pages,
  filters,
  hideFilters,
  loadOptions,
  fetchData,
}: ReadOnlyDashboardProps) {
  const [chosenPageId, setChosenPageId] = useState<string | null>(null);

  // Derived, not stored: the open page is the one that was clicked if it still
  // exists, else the first. Nothing to keep in step, nothing to correct.
  const activePageId = pages.some((page) => page.id === chosenPageId)
    ? chosenPageId!
    : (pages[0]?.id ?? "");
  const page = pages.find((p) => p.id === activePageId) ?? pages[0];

  const lockedIds = useMemo(
    () => filters.filter((filter) => filter.locked).map((filter) => filter.id),
    [filters],
  );

  return (
    <>
      <PageTabs
        pages={pages as never}
        activePageId={activePageId}
        editing={false}
        onSelect={setChosenPageId}
        onAdd={() => {}}
        onRename={() => {}}
        onRemove={() => {}}
        onMove={() => {}}
      />

      {!hideFilters && (
        <DashboardFilterBar
          dashboardId={dashboardId}
          filters={filters}
          pageId={activePageId}
          lockedIds={lockedIds}
          loadOptions={loadOptions}
        />
      )}

      <DashboardGrid
        panels={(page?.panels ?? []).map(toPanel)}
        editing={false}
        selectedId={null}
        onSelect={() => {}}
        onLayoutChange={() => {}}
        onGestureStart={() => {}}
        renderPanel={(panel) => {
          const source = (page?.panels ?? []).find((p) => p.id === panel.id);
          return (
            <PanelFrame
              dashId={dashboardId}
              panel={panel}
              editing={false}
              readOnly
              saved
              display={source?.display ? toDisplay(source.display) : undefined}
              fetchData={(body) => fetchData(panel.id, body)}
            />
          );
        }}
      />
    </>
  );
}

/** The grid takes the studio's panel shape; a token-served panel carries no binding. */
function toPanel(panel: EmbeddedPanel): Panel {
  return {
    id: panel.id,
    title: panel.title,
    layout: panel.layout,
    locked: true,
    inline: {},
  };
}

function toDisplay(display: NonNullable<EmbeddedPanel["display"]>) {
  return {
    type: display.type as VizType,
    xKey: display.xKey,
    seriesKeys: display.seriesKeys,
    compare: display.compare as CompareMode,
    graph: (display.graph ?? undefined) as GraphMapping | undefined,
    config: display.config as VizPanelConfig,
    pageable: display.pageable,
  };
}
