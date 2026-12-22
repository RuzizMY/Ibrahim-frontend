"use client";

// PLAN_12 D2 — draw whatever a panel says it is.
//
// The one place a viz type becomes a component. Everything that renders a panel
// — the dashboard grid, the chart builder's preview, the saved-chart viewer —
// comes through here, so all three agree about what a "kpi" looks like and none
// of them carries a switch statement about it.

import { getVizType } from "./registry";
import type { PanelRenderProps } from "./panel-types";

export function PanelRenderer(props: PanelRenderProps) {
  const def = getVizType(props.type);
  const Component = def.Component;
  return <Component {...props} />;
}
