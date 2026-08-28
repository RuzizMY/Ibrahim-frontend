// Dashboard CRUD, panel data, sharing, annotations; plus public shared-dashboard reads.
import { get, post, patch, del } from "../client";
import type { FieldTimeRange, ListQuery, Page, TimeRange } from "../types";

export type VariableSource =
  | { type: "static"; values: string[] }
  | { type: "query"; sourceId: string; query: string };

export interface VariableDef {
  name: string;
  label?: string;
  source: VariableSource;
  defaultValue?: unknown;
}

export interface PanelLayout {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Panel {
  id: string;
  title?: string;
  vizId?: string;
  inline?: Record<string, unknown>;
  layout: PanelLayout;
  timeOverride?: TimeRange;
}

export interface Dashboard {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  tags: string[];
  variables: VariableDef[];
  panels: Panel[];
  refreshInterval: number | null;
  timeRange: TimeRange;
  shared: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDashboardInput {
  name: string;
  description?: string;
  tags?: string[];
  variables?: VariableDef[];
  panels?: Panel[];
  refreshInterval?: number | null;
  timeRange?: TimeRange;
}

export type UpdateDashboardInput = Partial<CreateDashboardInput>;

export interface PanelData {
  fields: unknown[];
  rows: unknown[];
}

export interface SharedDashboard {
  id: string;
  name: string;
  description: string;
  tags: string[];
  variables: { name: string; label: string; defaultValue?: unknown; values: string[] }[];
  panels: Panel[];
  refreshInterval: number | null;
  timeRange: TimeRange;
}

export const dashboards = {
  list: (query?: ListQuery & { tag?: string }) => get<Page<Dashboard>>("/dashboards", { query }),
  get: (id: string) => get<Dashboard>(`/dashboards/${id}`),
  create: (body: CreateDashboardInput) => post<Dashboard>("/dashboards", { body }),
  update: (id: string, body: UpdateDashboardInput) => patch<Dashboard>(`/dashboards/${id}`, { body }),
  remove: (id: string) => del<void>(`/dashboards/${id}`),
  panelData: (
    id: string,
    panelId: string,
    body?: { variables?: Record<string, unknown>; timeRange?: FieldTimeRange },
  ) => post<PanelData>(`/dashboards/${id}/panels/${panelId}/data`, { body: body ?? {} }),
  annotations: (id: string, query: { from: string; to: string }) =>
    get<{ items: unknown[] }>(`/dashboards/${id}/annotations`, { query }),
  share: (id: string) => post<{ url: string; token: string }>(`/dashboards/${id}/share`),
  export: (id: string, body: { format: "png" }) =>
    post<unknown>(`/dashboards/${id}/export`, { body }),

  // Public shared-dashboard reads (root-mounted, token is the capability) --------
  shared: {
    get: (token: string) =>
      get<SharedDashboard>(`/shared/dashboards/${token}`, { rootMounted: true, workspaceId: null }),
    panelData: (
      token: string,
      panelId: string,
      body?: { variables?: Record<string, unknown>; timeRange?: FieldTimeRange },
    ) =>
      post<PanelData>(`/shared/dashboards/${token}/panels/${panelId}/data`, {
        body: body ?? {},
        rootMounted: true,
        workspaceId: null,
      }),
  },
};
