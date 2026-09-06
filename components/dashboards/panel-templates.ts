// Ready-made panel sets a reader can drop onto a dashboard whole.
//
// A template is a LIST OF PANELS, not a dashboard: it is applied to whatever
// dashboard is open, on whatever page is open, so "Delivery health" can be
// added beside charts somebody already built rather than being a separate
// object that competes with them. That is also why these live in code next to
// the panels they name — a table would mean migrating the JSON every time a
// rollup gains an option.
//
// Every panel in every template is a `platform` panel, so a template needs no
// dataset and works in a workspace on its first day. Dataset-backed templates
// are the dashboard templates under "New dashboard", which bind to a schema.

import type { PlatformPanelId } from "@/lib/viz-types";
import { PLATFORM_PANEL_CATALOG } from "@/components/viz/panels/platform/rollups";
import type { PanelDraft } from "./useDashboardEditor";

export interface PanelTemplate {
  id: string;
  label: string;
  description: string;
  panels: PlatformPanelId[];
}

export const PANEL_TEMPLATES: PanelTemplate[] = [
  {
    id: "services",
    label: "Services",
    description: "Health across every monitored service, and the SLO posture of the worst one.",
    panels: ["service-health", "service-focus"],
  },
  {
    id: "delivery",
    label: "Delivery",
    description: "What shipped, what failed, and the apps installed behind it.",
    panels: ["deployments", "app-installs"],
  },
  {
    id: "automation",
    label: "Automation",
    description: "Workflow run outcomes, success rate and what is in flight.",
    panels: ["workflow-kpis", "workflow-runs"],
  },
  {
    id: "support",
    label: "Support",
    description: "Open cases, what is unassigned, and SLA pressure.",
    panels: ["support-inbox", "support-sla"],
  },
  {
    id: "infrastructure",
    label: "Infrastructure",
    description: "Where things run — applications, the agent fleet and the clusters behind them.",
    panels: ["app-health", "fleet-nodes", "k8s-clusters"],
  },
  {
    id: "operations",
    label: "Operations overview",
    description: "One panel from each area — the shape of the built-in first page.",
    panels: ["service-health", "deployments", "workflow-kpis", "support-inbox"],
  },
];

/**
 * A platform panel, ready for `addPanel`. The inline shape is the backend's
 * `createVizSchema`: `queryMode: "static"` because nothing here resolves
 * through the planner, and the rollup id inside `config.platform`.
 */
export function platformPanelDraft(id: PlatformPanelId, title?: string): PanelDraft {
  const def = PLATFORM_PANEL_CATALOG[id];
  const name = title?.trim() || def.label;
  return {
    title: name,
    inline: {
      name,
      description: def.hint,
      type: "platform",
      queryMode: "static",
      xKey: "",
      seriesKeys: [],
      compare: "overlay",
      graph: null,
      config: { platform: { panel: id } },
      query: null,
    },
    layout: { x: 0, y: 0, ...def.layout },
  };
}

export function templateDrafts(template: PanelTemplate): PanelDraft[] {
  return template.panels.map((id) => platformPanelDraft(id));
}
