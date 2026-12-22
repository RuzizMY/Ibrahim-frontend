// Cloudflare connector (CLOUDFLARE.md C0–C2). A "Cloudflare connection" is a
// cloud_accounts row with provider='cloudflare' — created and deleted through
// `api.cloudAccounts.*`, exactly like AWS or DigitalOcean. This module is the
// Cloudflare-specific *surface* on top of that credential: what the token can do,
// and what the account owns.
//
// The API token never leaves the backend; nothing here sends or receives it.
import { del, get, patch, post, put } from "../client";

/** Thin account row — drives the nav gate and the account picker, nothing else. */
export interface CloudflareAccountRef {
  id: string;
  name: string;
  /** the Cloudflare account id from the cloud account's config */
  cfAccountId: string | null;
  status: "connected" | "error" | "unknown";
  statusMessage: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
}

/**
 * `unknown` is a real answer, not a loading state: Cloudflare has no
 * scope-introspection for scoped API tokens, so each capability is *measured*
 * with one cheap read. A write capability cannot be measured without writing,
 * and a capability whose phase has not shipped is not probed at all.
 */
export type ProbeState = "ok" | "denied" | "error" | "unknown";

export type CapabilityKey =
  | "account"
  | "zones"
  | "dns"
  | "zoneSettings"
  | "firewall"
  | "cachePurge"
  | "analytics"
  | "logs"
  | "healthChecks";

export interface CapabilityProbe {
  state: ProbeState;
  /** the Cloudflare token permission to grant when `denied` */
  permission: string;
  label: string;
  message: string | null;
}

export interface CloudflareCapabilities {
  accountId: string;
  cfAccountId: string;
  accountName: string | null;
  tokenValid: boolean;
  /** active | disabled | expired */
  tokenStatus: string | null;
  tokenError: string | null;
  zoneCount: number | null;
  /** zone the zone-level probes ran against; null = account-level only */
  probedZoneId: string | null;
  probes: Record<CapabilityKey, CapabilityProbe>;
  checkedAt: string;
}

export interface CfZone {
  id: string;
  name: string;
  /** active | pending | initializing | moved | deleted | deactivated */
  status: string;
  paused: boolean;
  type: string;
  plan: string;
  planId: string | null;
  nameServers: string[];
  originalNameServers: string[];
  /** seconds of development mode left; 0 = off */
  developmentMode: number;
  createdOn: string | null;
  activatedOn: string | null;
  modifiedOn: string | null;
  permissions: string[];
}

/** Cloudflare pages by page/per_page — this is a passthrough of a remote listing,
 *  not a cursor page over our own rows. */
export interface CfZonePage {
  items: CfZone[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface ListZonesQuery {
  page?: number;
  perPage?: number;
  search?: string;
  status?: string;
  refresh?: boolean;
}

// ── C1: DNS ───────────────────────────────────────────────────────────────

/** Types this API will write. Others list read-only rather than being half-editable. */
export const EDITABLE_DNS_TYPES = ["A", "AAAA", "CNAME", "TXT", "MX", "NS"] as const;
export type EditableDnsType = (typeof EDITABLE_DNS_TYPES)[number];

export interface CfDnsRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  /** 1 = automatic. Cloudflare forces 1 on proxied records. */
  ttl: number;
  proxied: boolean;
  /** whether Cloudflare can proxy this type at all (A / AAAA / CNAME) */
  proxiable: boolean;
  priority: number | null;
  comment: string | null;
  tags: string[];
  createdOn: string | null;
  modifiedOn: string | null;
  editable: boolean;
  /** set when the platform published this record for an application domain */
  managedBy: { appId: string; domainId: string; domain: string; acmeState: string } | null;
}

export interface CfDnsPage {
  items: CfDnsRecord[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface ListDnsQuery {
  page?: number;
  perPage?: number;
  type?: string;
  name?: string;
  search?: string;
  refresh?: boolean;
}

export interface CreateDnsInput {
  type: EditableDnsType;
  name: string;
  content: string;
  ttl?: number;
  proxied?: boolean;
  priority?: number;
  comment?: string;
}

export interface UpdateDnsInput extends Partial<CreateDnsInput> {
  /** proceed even though proxying breaks the app certificate's HTTP-01 renewal */
  acknowledgeProxyBreaksAcme?: boolean;
}

// ── C1: SSL ───────────────────────────────────────────────────────────────

export interface CfCertificatePack {
  id: string;
  type: string;
  status: string;
  hosts: string[];
  authority: string | null;
  validityDays: number | null;
  expiresOn: string | null;
  issuedOn: string | null;
  /** negative once expired */
  daysToExpiry: number | null;
}

/**
 * Cloudflare spreads this across four endpoints behind four permissions, so any
 * part can be `null` — meaning "this token cannot read it", named in `unavailable`.
 * Never render a null part as "none".
 */
export interface CfZoneSsl {
  zoneId: string;
  /** off | flexible | full | strict */
  mode: string | null;
  minTlsVersion: string | null;
  alwaysUseHttps: boolean | null;
  universalSslEnabled: boolean | null;
  certificatePacks: CfCertificatePack[] | null;
  verification: { hostname: string; status: string; method: string | null }[] | null;
  unavailable: { part: string; reason: string }[];
}

// ── C2: zone settings ─────────────────────────────────────────────────────

export type SettingKind = "toggle" | "enum" | "number";
export type SettingGroup = "cache" | "performance" | "security";

export interface CfZoneSetting {
  id: string;
  label: string;
  group: SettingGroup;
  kind: SettingKind;
  help: string;
  options?: { value: string; label: string }[];
  allowedNumbers?: number[];
  /** true when turning this off/down weakens security — needs an acknowledgement */
  securitySensitive?: boolean;
  value: string | number | null;
  /** Cloudflare's own flag: false when the zone's plan does not include this setting */
  editable: boolean;
  modifiedOn: string | null;
  /** structured value this API refuses to write (HSTS) — shown, not edited */
  readOnly: boolean;
  /** development_mode only: seconds until it switches itself back off */
  timeRemaining?: number;
}

export interface SettingWrite {
  id: string;
  value: string | number;
}

/** Settings are written one at a time, so a partial apply is a real outcome. */
export interface SettingWriteResult {
  applied: SettingWrite[];
  failed: { id: string; message: string }[];
}

export interface PatchSettingsInput {
  items: SettingWrite[];
  acknowledgeInsecure?: boolean;
}

// ── C2: cache purge ───────────────────────────────────────────────────────

export type PurgeScope = "everything" | "files" | "hosts" | "tags" | "prefixes";

export interface PurgeInput {
  scope: PurgeScope;
  values?: string[];
  /** required for `everything` — it sends every request straight to the origin */
  confirmPurgeEverything?: boolean;
}

export interface PurgeResult {
  scope: PurgeScope;
  count: number;
  message: string;
}

// ── C3: analytics + threats ───────────────────────────────────────────────

export const ANALYTICS_RANGES = ["1h", "6h", "24h", "7d", "30d"] as const;
export type CfAnalyticsRange = (typeof ANALYTICS_RANGES)[number];

export type CfAnalyticsDimension =
  | "time"
  | "status"
  | "country"
  | "path"
  | "host"
  | "referer"
  | "cache";

export interface CfAnalyticsPoint {
  ts: string;
  requests: number;
  bytes: number;
}

export interface CfAnalyticsBucket {
  key: string;
  label: string;
  requests: number;
  bytes: number;
  /** share of the window's requests, 0–1 */
  share: number;
}

export interface CfAnalyticsSummary {
  requests: number;
  bytes: number;
  cachedRequests: number;
  uncachedRequests: number;
  /** 0–1; null when the window had no traffic */
  cacheHitRatio: number | null;
}

/**
 * Every number here has already been un-sampled server-side. `sampled` says
 * Cloudflare estimated rather than counted — surface it, do not hide it.
 */
export interface CfZoneAnalytics {
  zoneId: string;
  plan: string;
  /** the hostname these numbers are narrowed to; null = the whole zone */
  host: string | null;
  /** the range actually served — may be narrower than the one asked for */
  range: CfAnalyticsRange;
  dimension: CfAnalyticsDimension;
  granularity: "minute" | "hour" | "day";
  since: string;
  until: string;
  /** the plan's retention forced a narrower window */
  clamped: {
    requested: CfAnalyticsRange;
    granted: CfAnalyticsRange;
    retentionDays: number;
    plan: string;
  } | null;
  /** minute buckets asked for, hourly served — 1-minute granularity is Enterprise */
  granularityClamped: boolean;
  sampled: boolean;
  sampleInterval: number | null;
  summary: CfAnalyticsSummary;
  series: CfAnalyticsPoint[] | null;
  breakdown: CfAnalyticsBucket[] | null;
  truncated: boolean;
  /**
   * Cloudflare would not group by this dimension on this dataset or plan. The
   * summary is still real — only the slice is missing, and this says why. Never
   * render it as "no traffic".
   */
  breakdownUnavailable: string | null;
}

export interface AnalyticsQuery {
  range?: CfAnalyticsRange;
  dimension?: CfAnalyticsDimension;
  limit?: number;
  /** narrow every number to one hostname inside the zone (an app's domain) */
  host?: string;
  refresh?: boolean;
}

export const THREAT_FACETS = ["action", "rule", "country", "host", "source"] as const;
export type CfThreatFacet = (typeof THREAT_FACETS)[number];

export interface CfThreatBucket {
  key: string;
  label: string;
  count: number;
  share: number;
}

export interface CfThreatEvent {
  ts: string;
  action: string;
  /** which Cloudflare product acted: waf, firewallCustom, ratelimit, … */
  source: string;
  ruleId: string | null;
  clientIp: string;
  country: string | null;
  host: string | null;
  path: string | null;
  method: string | null;
  userAgent: string | null;
  rayId: string | null;
}

export interface CfZoneThreats {
  zoneId: string;
  plan: string;
  range: CfAnalyticsRange;
  since: string;
  until: string;
  clamped: CfZoneAnalytics["clamped"];
  filters: { action?: string; ruleId?: string; country?: string; host?: string };
  total: number;
  facets: Record<CfThreatFacet, CfThreatBucket[]>;
  /** null unless `mode: "raw"` — the per-request read is the expensive one */
  events: CfThreatEvent[] | null;
  truncated: boolean;
}

export interface ThreatsQuery {
  range?: CfAnalyticsRange;
  mode?: "grouped" | "raw";
  limit?: number;
  action?: string;
  ruleId?: string;
  country?: string;
  host?: string;
  refresh?: boolean;
}

export interface CfWorkerStats {
  scriptName: string;
  requests: number;
  errors: number;
  /** 0–1 */
  errorRate: number;
  /** microseconds — Cloudflare's own unit */
  cpuTimeP50: number | null;
  cpuTimeP99: number | null;
  subrequests: number;
}

// ── C4: firewall (ruleset engine) ─────────────────────────────────────────

export const RULE_PHASES = [
  "http_request_firewall_custom",
  "http_ratelimit",
  "http_request_firewall_managed",
] as const;
export type CfRulePhaseId = (typeof RULE_PHASES)[number];

/** `execute` is absent deliberately: deploying a managed ruleset is not created here. */
export const RULE_ACTIONS = [
  "block",
  "challenge",
  "js_challenge",
  "managed_challenge",
  "log",
  "skip",
] as const;
export type CfRuleAction = (typeof RULE_ACTIONS)[number];

export interface CfManagedOverrides {
  enabled?: boolean;
  action?: string;
  categories?: { category: string; action?: string; enabled?: boolean }[];
  rules?: { id: string; action?: string; enabled?: boolean }[];
}

export interface CfRule {
  id: string;
  version: string | null;
  action: string;
  expression: string;
  description: string | null;
  enabled: boolean;
  ref: string | null;
  lastUpdated: string | null;
  /**
   * Opaque, and it must be echoed back on a save: a phase write replaces every
   * rule, so a field dropped on the client is a field deleted in Cloudflare.
   */
  actionParameters: Record<string, unknown> | null;
  ratelimit: Record<string, unknown> | null;
  /** managed phase only: the Cloudflare ruleset this `execute` rule deploys */
  managed: {
    rulesetId: string;
    rulesetName: string | null;
    overrides: CfManagedOverrides | null;
  } | null;
  /** enabled, blocking, and matching every request — the outage shape */
  blocksEverything: boolean;
}

export interface CfRulePhase {
  phase: CfRulePhaseId;
  label: string;
  description: string;
  rulesetId: string | null;
  /** send this back as `expectedVersion`; a mismatch is a 409, never a merge */
  version: string | null;
  lastUpdated: string | null;
  exists: boolean;
  /** false for the managed phase — overrides only */
  replaceable: boolean;
  rules: CfRule[];
  /** set when the phase could not be read at all */
  unavailable: string | null;
}

export interface RuleWrite {
  /** absent for a new rule */
  id?: string;
  action: CfRuleAction;
  expression: string;
  description?: string | null;
  enabled?: boolean;
  ref?: string | null;
  actionParameters?: Record<string, unknown> | null;
  ratelimit?: Record<string, unknown> | null;
}

export interface RuleDiff {
  added: { id: string | null; action: string; expression: string }[];
  removed: { id: string; action: string; expression: string }[];
  changed: { id: string; fields: string[]; before: string; after: string }[];
  reordered: boolean;
}

export interface ReplacePhaseInput {
  rules: RuleWrite[];
  expectedVersion?: string;
  /** proceed with a rule that blocks or challenges every request */
  acknowledgeBlocksEverything?: boolean;
}

export interface PatchRuleInput {
  enabled?: boolean;
  action?: CfRuleAction;
  expression?: string;
  description?: string | null;
  /** managed phase only */
  overrides?: CfManagedOverrides;
  acknowledgeBlocksEverything?: boolean;
}

// ── C4: IP access rules ───────────────────────────────────────────────────

export const ACCESS_MODES = [
  "block",
  "challenge",
  "js_challenge",
  "managed_challenge",
  "whitelist",
] as const;
export type CfAccessMode = (typeof ACCESS_MODES)[number];

export const ACCESS_TARGETS = ["ip", "ip6", "ip_range", "asn", "country"] as const;
export type CfAccessTarget = (typeof ACCESS_TARGETS)[number];

export interface CfAccessRule {
  id: string;
  mode: string;
  target: string;
  value: string;
  notes: string | null;
  createdOn: string | null;
  modifiedOn: string | null;
  /** zone | account — an account-scoped rule shows here but is not editable here */
  scope: string;
  editable: boolean;
}

export interface CreateAccessRuleInput {
  mode: CfAccessMode;
  target: CfAccessTarget;
  value: string;
  notes?: string;
  /** proceed with a rule matching the address you are connecting from */
  acknowledgeSelfBlock?: boolean;
}

export interface ListAccessRulesQuery {
  page?: number;
  perPage?: number;
  mode?: string;
  target?: string;
  search?: string;
  refresh?: boolean;
}

const base = (accountId: string) => `/cloudflare/accounts/${accountId}`;

export const cloudflare = {
  /** Connected Cloudflare accounts in the active workspace. */
  accounts: () => get<{ items: CloudflareAccountRef[] }>("/cloudflare/accounts"),

  /** Measure what the stored token can do. Pass a zone to include zone-level probes. */
  verify: (accountId: string, query?: { zoneId?: string; refresh?: boolean }) =>
    get<CloudflareCapabilities>(`${base(accountId)}/verify`, { query }),

  zones: (accountId: string, query?: ListZonesQuery) =>
    get<CfZonePage>(`${base(accountId)}/zones`, { query }),

  zone: (accountId: string, zoneId: string, query?: { refresh?: boolean }) =>
    get<CfZone>(`${base(accountId)}/zones/${zoneId}`, { query }),

  dns: {
    list: (accountId: string, zoneId: string, query?: ListDnsQuery) =>
      get<CfDnsPage>(`${base(accountId)}/zones/${zoneId}/dns`, { query }),
    create: (accountId: string, zoneId: string, body: CreateDnsInput) =>
      post<CfDnsRecord>(`${base(accountId)}/zones/${zoneId}/dns`, { body }),
    update: (accountId: string, zoneId: string, recordId: string, body: UpdateDnsInput) =>
      patch<CfDnsRecord>(`${base(accountId)}/zones/${zoneId}/dns/${recordId}`, { body }),
    remove: (accountId: string, zoneId: string, recordId: string) =>
      del<void>(`${base(accountId)}/zones/${zoneId}/dns/${recordId}`),
  },

  ssl: (accountId: string, zoneId: string, query?: { refresh?: boolean }) =>
    get<CfZoneSsl>(`${base(accountId)}/zones/${zoneId}/ssl`, { query }),

  settings: {
    get: (accountId: string, zoneId: string, query?: { refresh?: boolean }) =>
      get<{ items: CfZoneSetting[] }>(`${base(accountId)}/zones/${zoneId}/settings`, { query }),
    update: (accountId: string, zoneId: string, body: PatchSettingsInput) =>
      patch<SettingWriteResult>(`${base(accountId)}/zones/${zoneId}/settings`, { body }),
  },

  purge: (accountId: string, zoneId: string, body: PurgeInput) =>
    post<PurgeResult>(`${base(accountId)}/zones/${zoneId}/purge`, { body }),

  /** One GraphQL document per call: the window summary plus the requested slice. */
  analytics: (accountId: string, zoneId: string, query?: AnalyticsQuery) =>
    get<CfZoneAnalytics>(`${base(accountId)}/zones/${zoneId}/analytics`, { query }),

  threats: (accountId: string, zoneId: string, query?: ThreatsQuery) =>
    get<CfZoneThreats>(`${base(accountId)}/zones/${zoneId}/threats`, { query }),

  workers: (accountId: string, query?: { range?: CfAnalyticsRange; limit?: number }) =>
    get<{ range: CfAnalyticsRange; since: string; until: string; items: CfWorkerStats[] }>(
      `${base(accountId)}/workers/analytics`,
      { query },
    ),

  rules: {
    list: (accountId: string, zoneId: string, query?: { refresh?: boolean }) =>
      get<{ zoneId: string; phases: CfRulePhase[] }>(`${base(accountId)}/zones/${zoneId}/rules`, {
        query,
      }),
    /** Replaces the whole phase — send every rule, in order, plus `expectedVersion`. */
    replace: (accountId: string, zoneId: string, phase: CfRulePhaseId, body: ReplacePhaseInput) =>
      put<{ phase: CfRulePhase; diff: RuleDiff }>(
        `${base(accountId)}/zones/${zoneId}/rules/${phase}`,
        { body },
      ),
    patch: (
      accountId: string,
      zoneId: string,
      phase: CfRulePhaseId,
      ruleId: string,
      body: PatchRuleInput,
    ) => patch<CfRulePhase>(`${base(accountId)}/zones/${zoneId}/rules/${phase}/${ruleId}`, { body }),
  },

  accessRules: {
    list: (accountId: string, zoneId: string, query?: ListAccessRulesQuery) =>
      get<{ items: CfAccessRule[]; page: number; perPage: number; total: number; totalPages: number }>(
        `${base(accountId)}/zones/${zoneId}/access-rules`,
        { query },
      ),
    create: (accountId: string, zoneId: string, body: CreateAccessRuleInput) =>
      post<CfAccessRule>(`${base(accountId)}/zones/${zoneId}/access-rules`, { body }),
    remove: (accountId: string, zoneId: string, ruleId: string) =>
      del<void>(`${base(accountId)}/zones/${zoneId}/access-rules/${ruleId}`),
  },
};
