"use client";

// The registry's `platform` entry.
//
// It draws no data of its own: it reads `config.platform.panel` and hands the
// job to one of the rollups, exactly the way `RechartsPanel` hands a chart type
// to recharts. That indirection is the point — the dashboard core never learns
// what a "service health" panel is, and a new rollup is one entry in the
// catalog rather than a case in a switch the grid has to pass through.

import { PLATFORM_PANEL_CATALOG, isPlatformPanelId } from "./platform/rollups";
import { PanelUnavailable } from "./platform/shared";
import type { PanelRenderProps } from "../panel-types";

export function PlatformPanel({ config, height }: PanelRenderProps) {
  const options = config.platform ?? {};
  const id = options.panel;

  // A panel whose id this build does not ship draws nothing. Rendering an empty
  // chart instead would present "we cannot draw this" as "there is no data".
  if (!isPlatformPanelId(id)) {
    return <PanelUnavailable height={height} label="This panel names a rollup this version does not have" />;
  }

  const { Component } = PLATFORM_PANEL_CATALOG[id];
  return <Component height={height} options={{ range: options.range, serviceId: options.serviceId }} />;
}
