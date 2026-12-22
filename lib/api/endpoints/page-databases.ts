import { get, patch, post, del } from "../client";
import type { PageIcon } from "./pages";

// Notion-style page databases (NOTION_STYLE.md milestone 3). A database is
// hosted by a page and every row is a child page of the host, so deleting or
// reordering a row goes through the existing pages endpoints
// (`api.pages.remove` / `api.pages.move` with `parentId: database.pageId`).
//
// Mirrors ibrahim-service src/modules/page-databases/schemas.ts.

export const DB_PROPERTY_TYPES = [
  "text",
  "number",
  "select",
  "multiSelect",
  "status",
  "date",
  "person",
  "checkbox",
  "url",
  "email",
  "phone",
  "relation",
  "rollup",
] as const;
export type DbPropertyType = (typeof DB_PROPERTY_TYPES)[number];

export const DB_VIEW_TYPES = ["table", "board", "calendar", "timeline", "list", "gallery"] as const;
export type DbViewType = (typeof DB_VIEW_TYPES)[number];

export const DB_OPTION_COLORS = [
  "default",
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
] as const;
export type DbOptionColor = (typeof DB_OPTION_COLORS)[number];

export const DB_ROLLUP_FUNCTIONS = [
  "count",
  "countValues",
  "countEmpty",
  "countNotEmpty",
  "sum",
  "average",
  "min",
  "max",
  "earliest",
  "latest",
  "percentChecked",
  "showOriginal",
] as const;
export type DbRollupFunction = (typeof DB_ROLLUP_FUNCTIONS)[number];

export type DbStatusGroup = "todo" | "inProgress" | "complete";

export interface DbSelectOption {
  /** Stable id — cells store it, so renaming an option never rewrites rows. Client-generated. */
  id: string;
  name: string;
  color: DbOptionColor;
  /** status only: which group the option belongs to */
  group?: DbStatusGroup;
}

export type DbNumberFormat = "number" | "percent" | "currency" | "integer";

export interface DbPropertyConfig {
  /** select, multiSelect, status */
  options?: DbSelectOption[];
  /** number */
  format?: DbNumberFormat;
  currency?: string;
  /** date */
  includeTime?: boolean;
  /** relation: target database id */
  databaseId?: string;
  /** rollup */
  relationPropertyId?: string;
  targetPropertyId?: string;
  function?: DbRollupFunction;
}

export interface DbProperty {
  id: string;
  name: string;
  type: DbPropertyType;
  config: DbPropertyConfig;
  position: string;
}

export const DB_FILTER_OPERATORS = [
  "equals",
  "notEquals",
  "contains",
  "notContains",
  "startsWith",
  "endsWith",
  "in",
  "notIn",
  "greaterThan",
  "greaterThanOrEqual",
  "lessThan",
  "lessThanOrEqual",
  "before",
  "after",
  "onOrBefore",
  "onOrAfter",
  "withinPastDays",
  "withinNextDays",
  "isEmpty",
  "isNotEmpty",
] as const;
export type DbFilterOperator = (typeof DB_FILTER_OPERATORS)[number];

/** `property` is a property id, or a pseudo-property: `title`, `createdAt`, `updatedAt`. */
export interface DbFilterCondition {
  property: string;
  operator: DbFilterOperator;
  value?: unknown;
}
export type DbFilterGroup = { and: DbFilterNode[] } | { or: DbFilterNode[] };
export type DbFilterNode = DbFilterCondition | DbFilterGroup;

export interface DbSort {
  property: string;
  direction: "asc" | "desc";
}

export interface DbViewConfig {
  filter?: DbFilterNode | null;
  sorts?: DbSort[];
  /** board lanes (select/status/person/checkbox) */
  groupByPropertyId?: string | null;
  /** calendar / timeline */
  datePropertyId?: string | null;
  /** timeline bar end; falls back to the date cell's own `end` */
  endDatePropertyId?: string | null;
  /** absent = every property visible */
  visiblePropertyIds?: string[];
  /** keyed by property id, or "title" for the title column; 40–1200 px */
  propertyWidths?: Record<string, number>;
  showCover?: boolean;
}

export interface DbView {
  id: string;
  name: string;
  type: DbViewType;
  config: DbViewConfig;
  position: string;
}

export interface Database {
  id: string;
  pageId: string;
  inline: boolean;
  /** title / icon / parentId come from the host page */
  title: string;
  icon: unknown;
  parentId: string | null;
  properties: DbProperty[];
  views: DbView[];
  rowCount: number;
}

/** Date cell value. `start`/`end` are `YYYY-MM-DD` or ISO datetimes. */
export interface DbDateCell {
  start: string;
  end?: string | null;
}

export interface DbRow {
  /** the row's page id — open it at /pages/:id */
  id: string;
  title: string;
  icon: unknown;
  position: string;
  /** keyed by property id; see the contract for per-type value shapes */
  properties: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  lastEditedBy: string | null;
}

/** A relation target row, resolved so cells can render titles without a fetch per id. */
export interface DbRelatedPage {
  id: string;
  title: string;
  icon: unknown;
}

export interface DbRowDetail extends DbRow {
  relatedPages: Record<string, DbRelatedPage>;
}

export interface DatabaseLookup {
  database: { id: string } | null;
  row: { databaseId: string } | null;
}

export interface DbPropertyInput {
  name: string;
  type: DbPropertyType;
  config?: DbPropertyConfig;
}

export interface DbViewInput {
  name: string;
  type: DbViewType;
  config?: DbViewConfig;
}

export interface CreateDatabaseInput {
  /** turn an existing page into a database host; otherwise a new page is created */
  pageId?: string;
  parentId?: string | null;
  title?: string;
  icon?: PageIcon | null;
  inline?: boolean;
  properties?: DbPropertyInput[];
  views?: DbViewInput[];
}

export interface PatchDbPropertyInput {
  name?: string;
  type?: DbPropertyType;
  config?: DbPropertyConfig;
  beforeId?: string;
  afterId?: string;
}

export interface PatchDbViewInput {
  name?: string;
  type?: DbViewType;
  config?: DbViewConfig;
  beforeId?: string;
  afterId?: string;
}

export interface DbQueryRange {
  propertyId?: string;
  endPropertyId?: string;
  /** ISO date or datetime */
  from: string;
  to: string;
}

export interface DatabaseQueryInput {
  /** start from a saved view's filter/sorts; the fields below override it */
  viewId?: string;
  filter?: DbFilterNode | null;
  sorts?: DbSort[];
  /** calendar/timeline window: rows whose date range overlaps [from, to] */
  range?: DbQueryRange;
  search?: string;
  /** default 100, max 500 */
  limit?: number;
  cursor?: string;
}

export interface DatabaseQueryResult {
  items: DbRow[];
  nextCursor: string | null;
  total: number;
  relatedPages: Record<string, DbRelatedPage>;
}

export interface CreateDbRowInput {
  title?: string;
  icon?: PageIcon | null;
  properties?: Record<string, unknown>;
  beforeId?: string;
  afterId?: string;
}

export interface PatchDbRowInput {
  title?: string;
  icon?: PageIcon | null;
  /** partial — only listed properties change; `null` clears a cell */
  properties?: Record<string, unknown>;
}

export interface ConvertToDatabaseResult {
  databaseId: string;
  pageId: string;
  rows: number;
  properties: number;
  views: Array<{ id: string; name: string; type: DbViewType }>;
  /** pages whose legacy view blocks were rewritten (they get a `page.restored` frame) */
  rewrittenPages: Array<{ id: string; version: number }>;
  database: Database;
}

// ── actions & automations (contract §4) ─────────────────────────────────────

/** Resolved server-side: `me` = acting user, `creator` = row creator, `today`±offsetDays (in `timezone`), `now`. */
export interface DbDynamicValue {
  $: "me" | "creator" | "today" | "now";
  offsetDays?: number;
}

export const DB_MUTATION_OPS = ["set", "clear", "add", "remove", "toggle", "increment"] as const;
export type DbMutationOp = (typeof DB_MUTATION_OPS)[number];

/** One property change. `propertyId` may be the pseudo-property `"title"` (op set, string value). */
export interface DbMutation {
  propertyId: string;
  /** default "set" */
  op?: DbMutationOp;
  value?: unknown;
}

/** At least one of rowIds / filter / viewId. The server resolves at most 1000 rows (409 too_many_rows). */
export interface DbActionTarget {
  rowIds?: string[];
  filter?: DbFilterNode | null;
  viewId?: string;
}

export type DatabaseAction =
  | { type: "updateRows"; target: DbActionTarget; set: DbMutation[] }
  | { type: "createRow"; title?: string; set?: DbMutation[] }
  | { type: "duplicateRows"; target: DbActionTarget }
  | { type: "archiveRows"; target: DbActionTarget };

export type DatabaseActionResult =
  | { type: "updateRows"; updated: number; rowIds: string[] }
  | { type: "createRow"; row: DbRowDetail }
  | { type: "duplicateRows"; created: string[] }
  | { type: "archiveRows"; archived: number; rowIds: string[] };

export type DbAutomationTrigger =
  | { type: "rowCreated" }
  | { type: "propertyChanged"; propertyId: string; /** fire only when the new value equals / contains this */ to?: unknown };

export interface DbAutomation {
  id: string;
  name: string;
  enabled: boolean;
  trigger: DbAutomationTrigger;
  /** the row must match this after the change */
  condition: DbFilterNode | null;
  actions: DbMutation[];
  timezone: string | null;
  runCount: number;
  lastRunAt: string | null;
  lastError: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DbAutomationInput {
  name: string;
  enabled?: boolean;
  trigger: DbAutomationTrigger;
  condition?: DbFilterNode | null;
  actions: DbMutation[];
  timezone?: string | null;
}

export const pageDatabases = {
  lookup: (pageId: string) => get<DatabaseLookup>("/page-databases/lookup", { query: { pageId } }),

  create: (body: CreateDatabaseInput) => post<Database>("/page-databases", { body }),
  /** Upgrade a page read by legacy (M1) view blocks into a real database, in place. */
  convert: (pageId: string) => post<ConvertToDatabaseResult>("/page-databases/convert", { body: { pageId } }),
  get: (id: string) => get<Database>(`/page-databases/${id}`),
  update: (id: string, body: { inline?: boolean }) => patch<Database>(`/page-databases/${id}`, { body }),

  properties: {
    create: (id: string, body: DbPropertyInput) =>
      post<DbProperty>(`/page-databases/${id}/properties`, { body }),
    update: (id: string, propertyId: string, body: PatchDbPropertyInput) =>
      patch<DbProperty>(`/page-databases/${id}/properties/${propertyId}`, { body }),
    remove: (id: string, propertyId: string) =>
      del<void>(`/page-databases/${id}/properties/${propertyId}`),
  },

  views: {
    create: (id: string, body: DbViewInput) => post<DbView>(`/page-databases/${id}/views`, { body }),
    update: (id: string, viewId: string, body: PatchDbViewInput) =>
      patch<DbView>(`/page-databases/${id}/views/${viewId}`, { body }),
    /** 409 `last_view` when it is the only view */
    remove: (id: string, viewId: string) => del<void>(`/page-databases/${id}/views/${viewId}`),
  },

  query: (id: string, body: DatabaseQueryInput) =>
    post<DatabaseQueryResult>(`/page-databases/${id}/query`, { body }),

  /** Bulk/quick/button actions. Always pass the browser's IANA `timezone` so `today` means the user's today. */
  runAction: (id: string, body: { action: DatabaseAction; timezone?: string }) =>
    post<DatabaseActionResult>(`/page-databases/${id}/actions`, { body }),

  automations: {
    list: (id: string) => get<{ items: DbAutomation[] }>(`/page-databases/${id}/automations`),
    create: (id: string, body: DbAutomationInput) =>
      post<DbAutomation>(`/page-databases/${id}/automations`, { body }),
    update: (id: string, automationId: string, body: Partial<DbAutomationInput>) =>
      patch<DbAutomation>(`/page-databases/${id}/automations/${automationId}`, { body }),
    remove: (id: string, automationId: string) =>
      del<void>(`/page-databases/${id}/automations/${automationId}`),
  },

  rows: {
    create: (id: string, body: CreateDbRowInput) =>
      post<DbRowDetail>(`/page-databases/${id}/rows`, { body }),
    get: (id: string, rowId: string) => get<DbRowDetail>(`/page-databases/${id}/rows/${rowId}`),
    update: (id: string, rowId: string, body: PatchDbRowInput) =>
      patch<DbRowDetail>(`/page-databases/${id}/rows/${rowId}`, { body }),
  },
};
