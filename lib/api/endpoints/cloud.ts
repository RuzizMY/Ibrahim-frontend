// Cloud workspace (docs/CLOUD.md): the one-glance overview across every
// connected account, and the Vantage reference catalogue behind Compare & plan.
// Catalogue prices are PUBLIC LIST prices — never the organisation's bill; the
// bill stays on `api.cloudAccounts.cost*`.
import { del, get, patch, post, put } from "../client";
import type { CloudAccountProvider, CloudResource } from "./cloud-accounts";

export type CloudTone = "ok" | "warn" | "error" | "unknown";
export type CloudFindingArea = "reliability" | "cost" | "optimisation" | "freshness" | "connection";

export type CloudReviewStateName = "open" | "approved" | "assigned" | "scheduled" | "implemented" | "verified" | "dismissed";

/** The stored review decision on a finding. No row = nobody has looked at it yet. */
export interface CloudReviewState {
  state: CloudReviewStateName;
  assigneeId: string | null;
  note: string;
  snoozedUntil: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  scheduledFor: string | null;
  implementedAt: string | null;
  verifiedAt: string | null;
  estimatedMonthlySaving: number | null;
  realizedMonthlySaving: number | null;
  savingCurrency: string | null;
}

export interface CloudOverviewFinding {
  /** stable across recomputes — what a review is stored against */
  fingerprint: string;
  area: CloudFindingArea;
  severity: "error" | "warn" | "info";
  /** plain language — what a non-technical reader acts on */
  title: string;
  detail: string | null;
  /** the technical half: ids, regions, numbers */
  evidence: string[];
  accountId: string;
  accountName: string;
  provider: CloudAccountProvider;
  resourceId: string | null;
  source: string;
  observedAt: string;
  /** only ever from the provider's own recommendation */
  estimatedMonthlySaving: number | null;
  currency: string | null;
  review: CloudReviewState | null;
}

export interface CloudResourceProblem {
  id: string;
  name: string;
  type: string;
  region: string;
  status: string;
  tone: CloudTone;
  service: string | null;
}

export interface CloudAccountOverview {
  id: string;
  name: string;
  provider: CloudAccountProvider;
  status: string;
  statusMessage: string | null;
  lastCheckedAt: string | null;
  inventory: {
    state: "ok" | "error";
    error: string | null;
    readAt: string | null;
    total: number;
    /** before the view's filter */
    unfilteredTotal: number;
    byType: Record<string, number>;
    healthy: number;
    problems: CloudResourceProblem[];
  };
  cost: {
    state: "ok" | "error";
    error: string | null;
    currency: string | null;
    total: number | null;
    period: { from: string; to: string };
    /** `null` = the provider would not say, not zero */
    forecast: number | null;
    budgets: Array<{
      name: string;
      type: string;
      timeUnit: string;
      limit: number;
      actual: number;
      forecast: number | null;
      currency: string;
    }>;
  };
  signals: Array<{
    kind: string;
    resourceId: string;
    name: string;
    region: string;
    service: string;
    detail: string;
    estimatedMonthlySaving: number | null;
    currency: string | null;
  }>;
  /** what this connection cannot tell us */
  gaps: string[];
}

/** A view's filter. Environment · application · owner are tag filters. */
export interface CloudFilter {
  accountIds?: string[];
  regions?: string[];
  types?: string[];
  tags?: Array<{ key: string; value?: string }>;
  problemsOnly?: boolean;
}

export interface CloudOverview {
  headline: { state: "healthy" | "attention" | "unknown" | "empty"; text: string };
  counts: Record<CloudFindingArea, number>;
  findings: CloudOverviewFinding[];
  /** dismissed and still snoozed — never counted */
  dismissed: CloudOverviewFinding[];
  tagKeys: Array<{ key: string; values: string[] }>;
  filter: CloudFilter;
  accounts: CloudAccountOverview[];
  /** never summed across currencies */
  spend: Array<{ currency: string; total: number; forecast: number | null; accounts: number }>;
  generatedAt: string;
}

// --- reference catalogue ----------------------------------------------------

export type CatalogKind = "ec2" | "rds" | "azure" | "gcp";
export type CatalogState = "ready" | "stale" | "loading" | "missing" | "failed" | "disabled";

export interface CatalogStatus {
  kind: CatalogKind;
  state: CatalogState;
  source: string;
  fetchedAt: string | null;
  sourceLastModified: string | null;
  count: number;
  error: string | null;
}

/**
 * Hourly USD list price for one region × variant. The commitment columns mean
 * different things per provider — read `CatalogMeta.terms` for the exact
 * purchase assumption before labelling them.
 */
export interface CatalogPrice {
  onDemand: number | null;
  commit1y: number | null;
  commit3y: number | null;
  spot: number | null;
}

export interface CatalogTerms {
  onDemand: string;
  commit1y: string | null;
  commit3y: string | null;
  spot: string | null;
}

export interface CatalogRow {
  type: string;
  prettyName: string;
  family: string;
  vcpu: number;
  memoryGb: number;
  arch: string[];
  gpu: number;
  processor: string | null;
  network: string | null;
  generation: "current" | "previous";
  storage: string | null;
  burstable: boolean;
  price: CatalogPrice | null;
  monthlyOnDemand: number | null;
}

/** Every catalogue answer carries where it came from and when. */
export interface CatalogMeta {
  terms: CatalogTerms;
  source: string;
  fetchedAt: string;
  sourceLastModified: string | null;
  attribution: string;
  basis: "list_price";
  currency: "USD";
}

export interface CatalogFacets extends CatalogMeta {
  kind: CatalogKind;
  regions: string[];
  variants: string[];
  families: string[];
  defaultVariant: string;
  defaultRegion: string;
}

export interface CatalogInstancesQuery {
  region?: string;
  variant?: string;
  q?: string;
  minVcpu?: number;
  maxVcpu?: number;
  minMemoryGb?: number;
  maxMemoryGb?: number;
  arch?: string;
  family?: string;
  currentOnly?: "true" | "false";
  sort?: "price" | "vcpu" | "memory" | "type";
  limit?: number;
}

export interface CatalogAlternative {
  row: CatalogRow;
  relation: "equivalent" | "smaller";
  monthlySaving: number;
  savingPct: number;
  tradeoffs: string[];
}

export interface CatalogAlternatives extends CatalogMeta {
  kind: CatalogKind;
  region: string;
  variant: string;
  current: CatalogRow;
  purchaseOptions: Array<{ option: string; hourly: number; monthly: number; savingPct: number }>;
  alternatives: CatalogAlternative[];
  notes: string[];
}

export interface CatalogAlternativesQuery {
  type: string;
  region: string;
  variant?: string;
  engine?: string;
  multiAz?: "true" | "false";
  cpuPeakPct?: number;
  memPeakPct?: number;
  limit?: number;
}

// --- saved views + reviews + search -------------------------------------------

export type CloudTab = "overview" | "architecture" | "resources" | "costs" | "compare";

export interface CloudSavedView {
  id: string;
  name: string;
  description: string;
  tab: CloudTab;
  filters: CloudFilter;
  shared: boolean;
  createdBy: string | null;
  mine: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CloudSavedViewInput {
  name?: string;
  description?: string;
  tab?: CloudTab;
  filters?: CloudFilter;
  shared?: boolean;
}

export interface CloudReviewInput {
  state: CloudReviewStateName;
  assigneeId?: string | null;
  note?: string;
  snoozeDays?: number;
  scheduledFor?: string | null;
  estimatedMonthlySaving?: number | null;
  realizedMonthlySaving?: number | null;
  savingCurrency?: string | null;
  kind: string;
  title: string;
  accountId?: string | null;
  resourceId?: string | null;
}

export interface CloudReviewRow extends CloudReviewState {
  id: string;
  fingerprint: string;
  accountId: string | null;
  resourceId: string | null;
  kind: string;
  title: string;
}

export interface CloudSearchHit {
  accountId: string;
  accountName: string;
  provider: CloudAccountProvider;
  resource: CloudResource;
  matched: "name" | "id" | "type" | "region" | "tag";
}

/** A filter as the overview/search query string (`tags=env:prod,team`). */
export function filterQuery(f: CloudFilter | undefined): Record<string, string | undefined> {
  if (!f) return {};
  const csv = (xs?: string[]) => (xs && xs.length ? xs.join(",") : undefined);
  return {
    accounts: csv(f.accountIds),
    regions: csv(f.regions),
    types: csv(f.types),
    tags: csv(f.tags?.map((t) => (t.value != null && t.value !== "" ? `${t.key}:${t.value}` : t.key))),
  };
}

export const cloud = {
  overview: (filter?: CloudFilter, refresh?: boolean) =>
    get<CloudOverview>("/cloud/overview", { query: { ...filterQuery(filter), refresh: refresh ? "true" : undefined } }),
  search: (q: string, filter?: CloudFilter, limit = 50) =>
    get<{ items: CloudSearchHit[]; total: number; unreadable: Array<{ accountId: string; name: string; error: string }> }>(
      "/cloud/resources/search",
      { query: { q, limit, ...filterQuery(filter) } },
    ),
  views: {
    list: () => get<{ items: CloudSavedView[] }>("/cloud/views"),
    create: (body: CloudSavedViewInput & { name: string }) => post<CloudSavedView>("/cloud/views", { body }),
    update: (id: string, body: CloudSavedViewInput) => patch<CloudSavedView>(`/cloud/views/${id}`, { body }),
    remove: (id: string) => del<void>(`/cloud/views/${id}`),
  },
  recommendations: {
    list: (query?: { state?: CloudReviewStateName; assignee?: string }) =>
      get<{ items: CloudReviewRow[] }>("/cloud/recommendations", { query }),
    set: (fingerprint: string, body: CloudReviewInput) =>
      put<CloudReviewRow>(`/cloud/recommendations/${encodeURIComponent(fingerprint)}`, { body }),
  },
  catalog: {
    status: () => get<{ kinds: CatalogStatus[]; attribution: string }>("/cloud/catalog"),
    /** Admin — pulls the feeds on the server; answers immediately with the status. */
    refresh: (kind?: CatalogKind) => post<{ kinds: CatalogStatus[] }>("/cloud/catalog/refresh", { body: kind ? { kind } : {} }),
    facets: (kind: CatalogKind) => get<CatalogFacets>(`/cloud/catalog/${kind}/facets`),
    instances: (kind: CatalogKind, query?: CatalogInstancesQuery) =>
      get<CatalogMeta & { kind: CatalogKind; region: string; variant: string; items: CatalogRow[]; total: number }>(
        `/cloud/catalog/${kind}/instances`,
        { query },
      ),
    compare: (kind: CatalogKind, query: { region: string; variant?: string; types: string }) =>
      get<CatalogMeta & { kind: CatalogKind; region: string; variant: string; items: CatalogRow[]; missing: string[] }>(
        `/cloud/catalog/${kind}/compare`,
        { query },
      ),
    alternatives: (kind: CatalogKind, query: CatalogAlternativesQuery) =>
      get<CatalogAlternatives>(`/cloud/catalog/${kind}/alternatives`, { query }),
  },
};
