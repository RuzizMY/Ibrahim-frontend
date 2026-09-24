// Dashboard CRUD, panel data, sharing, annotations; plus public shared-dashboard reads.
import { get, post, patch, del } from "../client";
import type { FieldTimeRange, ListQuery, Page, TimeRange } from "../types";
import type { VizPageRequest } from "./visualizations";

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

/**
 * PLAN_12 D3 §12 — a filter's DEFINITION. A request sends `{ [id]: value }` and
 * nothing else: the field, the operator and the scope are read from here on the
 * server, which is what stops a crafted request from widening a filter's reach.
 */
export type FilterKind =
  | "dropdown"
  | "multi_select"
  | "checkbox"
  | "radio"
  | "search"
  | "date_range"
  | "number_range"
  | "slider";

export type FilterScope =
  | { type: "dashboard" }
  | { type: "page"; pageId: string }
  | { type: "panels"; panelIds: string[] };

export type FilterValue =
  | string
  | number
  | boolean
  | Array<string | number>
  | { from?: string | number; to?: string | number }
  | null;

export interface DashboardFilter {
  id: string;
  label: string;
  kind: FilterKind;
  /** absent on a shared dashboard — the binding stays server-side */
  datasetId?: string;
  field?: string;
  scope: FilterScope;
  defaultValue?: FilterValue;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  valueSource?: "distinct" | "static";
  values?: string[];
}

export interface FilterOptions {
  kind: FilterKind;
  values?: Array<string | number>;
  min?: string | number;
  max?: string | number;
}

/** PLAN_12 D3 §13 — a mark the reader clicked, on its way to another panel. */
export interface CrossFilter {
  field: string;
  value: string | number | boolean | Array<string | number>;
}

export interface Panel {
  id: string;
  title?: string;
  vizId?: string;
  inline?: Record<string, unknown>;
  layout: PanelLayout;
  timeOverride?: TimeRange;
  /** PLAN_12 D1 — locked panels are pinned in the studio grid */
  locked?: boolean;
}

/** PLAN_12 D3 §14 — a dashboard is a list of pages; a pre-D3 one compiles to one. */
export interface DashboardPage {
  id: string;
  name: string;
  order: number;
  panels: Panel[];
}

// ── PLAN_12 D4 §17 — per-dashboard sharing ─────────────────────────────────

/** Effective access is the workspace role intersected with the grant. */
export type DashboardAccess = "view" | "edit" | "admin";

export interface DashboardGrant {
  id: string;
  dashboardId: string;
  subjectType: "user" | "workspace";
  subjectId: string;
  access: DashboardAccess;
  createdBy: string | null;
  createdAt: string;
}

export interface CreateGrantInput {
  subjectType: "user" | "workspace";
  subjectId: string;
  access: DashboardAccess;
}

// ── PLAN_12 D4 §18 — signed embedding ──────────────────────────────────────

export interface EmbedOptions {
  hideToolbar?: boolean;
  hideFilters?: boolean;
  theme?: "dark" | "light" | "auto";
  logoUrl?: string;
  /** values the viewer cannot change */
  lockedFilters?: Record<string, FilterValue>;
}

export interface DashboardEmbed {
  id: string;
  dashboardId: string;
  name: string;
  options: EmbedOptions;
  revokedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  /** where the host points its iframe; the token rides in the fragment */
  url: string;
}

/** The signing key comes back once, at creation, the way an API token does. */
export interface CreatedEmbed extends DashboardEmbed {
  signingKey: string;
}

/** A panel as an embedded viewer sees it: what draws it, never where it comes from. */
export interface EmbeddedPanel {
  id: string;
  title?: string;
  layout: PanelLayout;
  locked?: boolean;
  timeOverride?: TimeRange;
  display: {
    type: string;
    xKey: string;
    seriesKeys: string[];
    compare: string;
    graph: unknown;
    config: Record<string, unknown>;
    pageable: boolean;
  } | null;
}

export interface EmbeddedDashboard {
  id: string;
  name: string;
  description: string;
  variables: { name: string; label: string; defaultValue?: unknown; values: string[] }[];
  pages: { id: string; name: string; order: number; panels: EmbeddedPanel[] }[];
  filters: (DashboardFilter & { locked?: boolean })[];
  refreshInterval: number | null;
  timeRange: TimeRange;
  options: EmbedOptions;
}

export interface Dashboard {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  tags: string[];
  variables: VariableDef[];
  /** the flattened view of `pages`, kept for anything that predates them */
  panels: Panel[];
  /** always at least one page — the server compiles the legacy shape */
  pages: DashboardPage[];
  filters: DashboardFilter[];
  refreshInterval: number | null;
  timeRange: TimeRange;
  shared: boolean;
  /**
   * PLAN_12 D6 — the version share links and embeds serve. null ⇒ never
   * published, and external readers get the live row, which is what every link
   * that worked before D6 keeps doing. Members always see the live row.
   */
  publishedVersion: number | null;
  /** PLAN_12 D4 — what the caller holds on this dashboard, after role ∩ grant */
  access?: DashboardAccess;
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
  pages?: DashboardPage[];
  filters?: DashboardFilter[];
  refreshInterval?: number | null;
  timeRange?: TimeRange;
}

export type UpdateDashboardInput = Partial<CreateDashboardInput>;

export interface PanelData {
  fields: unknown[];
  rows: unknown[];
  elapsedMs?: number;
  /** PLAN_12 D2 — present only when the panel carries a query model */
  rowCount?: number;
  truncated?: boolean;
  fromCache?: boolean;
  /** PLAN_12 D3 — which dashboard filters reached this panel, and which did not */
  filtersApplied?: string[];
  filtersSkipped?: { filterId: string; reason: string }[];
}

/** What a panel asks for beyond its stored definition. */
export interface PanelDataBody {
  variables?: Record<string, unknown>;
  timeRange?: FieldTimeRange;
  page?: VizPageRequest;
  filters?: Record<string, FilterValue>;
  crossFilters?: CrossFilter[];
  /** a LEVEL INDEX into the panel's stored hierarchy, plus what was clicked */
  drill?: { level: number; path: CrossFilter[] };
}

export interface SharedDashboard {
  id: string;
  name: string;
  description: string;
  tags: string[];
  variables: { name: string; label: string; defaultValue?: unknown; values: string[] }[];
  panels: Panel[];
  /** panels reduced to what draws them — the reader has no session to resolve a saved viz */
  pages: { id: string; name: string; order: number; panels: EmbeddedPanel[] }[];
  filters: DashboardFilter[];
  refreshInterval: number | null;
  timeRange: TimeRange;
}

// ── PLAN_12 D6 §25 — versions ───────────────────────────────────────────────

export interface DashboardVersion {
  id: string;
  dashboardId: string;
  version: number;
  status: "draft" | "published" | "archived";
  note: string;
  createdBy: string | null;
  createdAt: string;
  definition?: unknown;
}

/** A structural diff — what moved and what changed, never a JSON hunk. */
export interface DashboardDiff {
  fields: { key: string; from: unknown; to: unknown }[];
  pages: { added: string[]; removed: string[]; renamed: { id: string; from: string; to: string }[] };
  panels: {
    added: { id: string; title: string; page: string }[];
    removed: { id: string; title: string; page: string }[];
    changed: { id: string; title: string; changes: string[] }[];
    moved: { id: string; from: string; to: string }[];
  };
  filters: { added: string[]; removed: string[]; changed: string[] };
}

// ── PLAN_12 D6 §24 — templates ──────────────────────────────────────────────

export interface TemplateRole {
  key: string;
  label: string;
  description: string;
  kind: "dimension" | "metric";
  required: boolean;
  semanticType?: string;
}

export interface DashboardTemplate {
  key: string;
  name: string;
  description: string;
  category: string;
  roles: TemplateRole[];
}

export const dashboardTemplates = {
  list: () => get<{ items: DashboardTemplate[] }>("/dashboard-templates"),
  instantiate: (key: string, body: { datasetId: string; bindings: Record<string, string>; name?: string }) =>
    post<Dashboard>(`/dashboard-templates/${key}/instantiate`, { body }),
};

export const dashboards = {
  list: (query?: ListQuery & { tag?: string }) => get<Page<Dashboard>>("/dashboards", { query }),
  get: (id: string) => get<Dashboard>(`/dashboards/${id}`),
  create: (body: CreateDashboardInput) => post<Dashboard>("/dashboards", { body }),
  update: (id: string, body: UpdateDashboardInput) => patch<Dashboard>(`/dashboards/${id}`, { body }),
  remove: (id: string) => del<void>(`/dashboards/${id}`),
  panelData: (id: string, panelId: string, body?: PanelDataBody) =>
    post<PanelData>(`/dashboards/${id}/panels/${panelId}/data`, { body: body ?? {} }),
  /** §12 — the distinct values (or the bounds) a filter control offers */
  filterValues: (id: string, filterId: string) =>
    get<FilterOptions>(`/dashboards/${id}/filters/${filterId}/values`),
  annotations: (id: string, query: { from: string; to: string }) =>
    get<{ items: unknown[] }>(`/dashboards/${id}/annotations`, { query }),
  share: (id: string) => post<{ url: string; token: string }>(`/dashboards/${id}/share`),

  // PLAN_12 D4 §17 — who this dashboard is shared with
  grants: {
    list: (id: string) => get<{ items: DashboardGrant[] }>(`/dashboards/${id}/grants`),
    create: (id: string, body: CreateGrantInput) =>
      post<DashboardGrant>(`/dashboards/${id}/grants`, { body }),
    remove: (id: string, grantId: string) => del<void>(`/dashboards/${id}/grants/${grantId}`),
  },

  // PLAN_12 D4 §18 — signed embeds
  embeds: {
    list: (id: string) => get<{ items: DashboardEmbed[] }>(`/dashboards/${id}/embeds`),
    create: (id: string, body: { name: string; options?: EmbedOptions }) =>
      post<CreatedEmbed>(`/dashboards/${id}/embeds`, { body }),
    update: (id: string, embedId: string, body: { name?: string; options?: EmbedOptions }) =>
      patch<DashboardEmbed>(`/dashboards/${id}/embeds/${embedId}`, { body }),
    /** revoking drops the key, so every token already minted stops verifying */
    revoke: (id: string, embedId: string) => del<void>(`/dashboards/${id}/embeds/${embedId}`),
    /** a short-lived token so the studio can preview the embed as a viewer sees it */
    previewToken: (id: string, embedId: string, body?: { ttlSeconds?: number }) =>
      post<{ token: string; expiresIn: number }>(
        `/dashboards/${id}/embeds/${embedId}/preview-token`,
        { body: body ?? {} },
      ),
  },

  /**
   * PLAN_12 D6 §25 — history.
   *
   * A version is cut deliberately (snapshot / publish / before a restore), not
   * on the studio's autosave, so the list is the states somebody meant to keep.
   */
  versions: {
    list: (id: string) =>
      get<{ items: DashboardVersion[]; publishedVersion: number | null }>(`/dashboards/${id}/versions`),
    get: (id: string, version: number) =>
      get<DashboardVersion & { definition: unknown }>(`/dashboards/${id}/versions/${version}`),
    create: (id: string, body?: { note?: string }) =>
      post<DashboardVersion>(`/dashboards/${id}/versions`, { body: body ?? {} }),
    /** `to` may be "current" — the live row, which is usually what a reviewer wants */
    diff: (id: string, from: number, to: number | "current") =>
      get<{ from: number; to: number | "current"; diff: DashboardDiff }>(
        `/dashboards/${id}/versions/${from}/diff/${to}`,
      ),
    /** records the current state first, so a rollback is itself undoable */
    restore: (id: string, version: number, body?: { note?: string }) =>
      post<Dashboard>(`/dashboards/${id}/versions/${version}/restore`, { body: body ?? {} }),
  },

  /** Publishing decides what people OUTSIDE the workspace see; members keep the live row. */
  publish: (id: string, body?: { note?: string }) =>
    post<DashboardVersion>(`/dashboards/${id}/publish`, { body: body ?? {} }),
  unpublish: (id: string) => del<Dashboard>(`/dashboards/${id}/publish`),

  // Embedded reads (root-mounted, the signature is the capability) -------------
  embedded: {
    get: (token: string) =>
      get<EmbeddedDashboard>("/embed/dashboards", {
        query: { token },
        rootMounted: true,
        workspaceId: null,
      }),
    panelData: (token: string, panelId: string, body?: PanelDataBody) =>
      post<PanelData>(`/embed/dashboards/panels/${panelId}/data`, {
        body: { ...(body ?? {}), token },
        rootMounted: true,
        workspaceId: null,
      }),
    filterValues: (token: string, filterId: string) =>
      post<FilterOptions>(`/embed/dashboards/filters/${filterId}/values`, {
        body: { token },
        rootMounted: true,
        workspaceId: null,
      }),
  },
  // PLAN_12 §2.1 — dashboard export was removed from the product; the route is gone.

  // Public shared-dashboard reads (root-mounted, token is the capability) --------
  shared: {
    get: (token: string) =>
      get<SharedDashboard>(`/shared/dashboards/${token}`, { rootMounted: true, workspaceId: null }),
    panelData: (token: string, panelId: string, body?: PanelDataBody) =>
      post<PanelData>(`/shared/dashboards/${token}/panels/${panelId}/data`, {
        body: body ?? {},
        rootMounted: true,
        workspaceId: null,
      }),
    filterValues: (token: string, filterId: string) =>
      get<FilterOptions>(`/shared/dashboards/${token}/filters/${filterId}/values`, {
        rootMounted: true,
        workspaceId: null,
      }),
  },
};
