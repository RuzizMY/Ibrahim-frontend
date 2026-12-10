// docs/ANALYTICS.md — real-user monitoring for one application.
// R0: the public `rum_` key, per-app settings, limits + usage (the Install page).
// R2: reads over `ibrahim-rum*` — Overview, Pages, Errors, Sessions, one session.
// R4: session replay — settings (admin), the audited manifest + grant, segment bytes.
// Every read needs a time range; the server refuses one wider than its RUM ceiling (30d).
import { del, get, patch, post, requestStream } from "../client";
import type { AppKind } from "./applications";

export interface RumKey {
  id: string;
  applicationId: string;
  name: string;
  /** public — it sits in the customer's page source */
  key: string;
  origins: string[];
  createdBy: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface RumLimit {
  /** null = unlimited */
  value: number | null;
  source: "default" | "application";
}

export interface RumUsageDay {
  day: string;
  events: number;
  bots: number;
  invalid: number;
  duplicates: number;
  refused: Partial<Record<string, number>>;
  wouldRefuse: Partial<Record<string, number>>;
  /** R4 */
  replaySessions?: number;
  replayBytes?: number;
}

export interface RumSetup {
  applicationId: string;
  storeAvailable: boolean;
  ingestEndpoint: string;
  keys: RumKey[];
  settings: { queryAllowList: string[] | null; defaultQueryAllowList: string[] };
  limits: { eventsPerDay: RumLimit; eventsPerSecond: RumLimit; enforced: boolean };
  retention: string | null;
  usage: RumUsageDay[];
  /** R4 — absent on a server older than R4 */
  replay?: RumReplaySettings;
}

export type RumReplayViewerRole = "admin" | "editor";

export interface RumReplaySettings {
  enabled: boolean;
  sampleRate: number;
  onErrorSampleRate: number;
  allowUnmask: boolean;
  viewerRole: RumReplayViewerRole;
  storageAvailable: boolean;
  /** may THIS caller watch recordings of this application */
  canView: boolean;
  retentionDays: number;
  limits: { sessionsPerDay: RumLimit; bytesPerDay: RumLimit; sessionMaxBytes: number; sessionMaxMs: number };
}

export interface RumReplaySettingsPatch {
  enabled?: boolean;
  sampleRate?: number;
  onErrorSampleRate?: number;
  allowUnmask?: boolean;
  viewerRole?: RumReplayViewerRole;
}

export interface RumReplaySegment {
  seq: number;
  bytes: number;
  enc: "gzip" | "none";
  at: string;
  final: boolean;
}

/** what opening a recording returns — reading it is audited server-side */
export interface RumReplayManifest {
  sessionId: string;
  /** short-lived, bound to this person + session; the only way to fetch a segment */
  grant: string;
  grantExpiresInSeconds: number;
  segments: RumReplaySegment[];
  /** seq numbers the browser never delivered — marked in the player, never spliced over */
  gaps: number[];
  /** why recording ended early: duration · size · quota · hidden */
  stopped: string | null;
  totalBytes: number;
}

export interface RumScopeQuery {
  /** `now-24h` or an ISO instant — required by the server */
  from: string;
  to?: string;
  env?: string;
  version?: string;
}

interface RumRead {
  range: { from: string; to: string };
  timedOut: boolean;
  partial: boolean;
}

export type RumVitalName = "LCP" | "INP" | "CLS" | "FCP" | "TTFB";

export interface RumVital {
  name: RumVitalName;
  p75: number | null;
  samples: number;
  good: number;
  needsImprovement: number;
  poor: number;
}

export interface RumOverview extends RumRead {
  interval: string;
  totals: {
    events: number;
    sessions: number;
    pageViews: number;
    errors: number;
    sessionsWithError: number;
    users: number;
  };
  /** null with no sessions — never 0% */
  errorRate: number | null;
  vitals: RumVital[];
  series: { t: string; pageViews: number; sessions: number; errors: number }[];
  /** R3: each version joined to the deployment that shipped it (null = not deployed through Ibrahim) */
  versions: RumVersionSeen[];
  /** R3: deployments inside the window; `available: false` = the read failed, never "none" */
  deployments:
    | { available: false; items: [] }
    | { available: true; environment: "dev" | "staging" | "production" | null; linked: boolean; items: RumDeployMarker[] };
  environments: string[];
}

export interface RumVersionSeen {
  version: string;
  firstSeen: string;
  sessions: number;
  deploymentId: string | null;
  deployedAt: string | null;
  environment: string | null;
  releaseId: string | null;
  /** first seen by a real user − deployed; negative = seen while the rollout was finishing */
  lagMs: number | null;
}

export interface RumDeployMarker {
  id: string;
  version: string;
  commitSha: string;
  environment: string;
  status: string;
  releaseId: string | null;
  at: string;
  /** the RUM version it matched, when real users ran it in the window */
  rumVersion: string | null;
}

export interface RumSlowLoad {
  at: string;
  sessionId: string;
  path: string | null;
  vital: "LCP" | "TTFB";
  valueMs: number;
  rating: string | null;
  version: string | null;
  /** the trace of the HTML response — only when the server sends Server-Timing: traceparent */
  traceId: string | null;
}

export interface RumSessionCase {
  id: string;
  number: number;
  title: string;
  status: string;
  linkedAt: string;
}

export interface RumPageRow {
  path: string;
  views: number;
  sessions: number;
  medianDurationMs: number | null;
  errors: number;
  lcpP75: number | null;
  inpP75: number | null;
  clsP75: number | null;
}

export interface RumErrorGroup {
  group: string;
  type: string | null;
  count: number;
  sessions: number;
  firstSeen: string | null;
  lastSeen: string | null;
  versions: string[];
  pages: string[];
  sample: {
    message: string | null;
    stack: string | null;
    source: string | null;
    path: string | null;
    sessionId: string | null;
    at: string | null;
    browser: string | null;
  } | null;
}

export interface RumSessionRow {
  id: string;
  start: string | null;
  end: string | null;
  durationMs: number | null;
  views: number;
  errors: number;
  actions: number;
  userId: string | null;
  version: string | null;
  env: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  country: string | null;
  entryPath: string | null;
  lcpMaxMs: number | null;
  /** R4 */
  hasReplay?: boolean;
  replaySegments?: number;
}

export interface RumSessionsQuery extends RumScopeQuery {
  hasError?: boolean;
  slowLcp?: boolean;
  userId?: string;
  path?: string;
  limit?: number;
  hasReplay?: boolean;
}

export interface RumTimelineEvent {
  id: string;
  at: string;
  type: "page_view" | "view_end" | "action" | "error" | "vital" | "resource" | "identify" | "session_end" | string;
  name?: string;
  clockSkewed?: boolean;
  page?: { path?: string; route?: string; query?: string; referrer?: string };
  view?: { duration_ms: number };
  action?: { target: string };
  error?: { message: string; group?: string; type?: string; stack?: string; source?: string };
  vital?: { name: string; value: number; rating?: string };
  resource?: { url: string; method?: string; status?: number; duration_ms: number; kind?: string };
  traceId?: string;
  spanId?: string;
  userId?: string;
  props?: Record<string, unknown>;
}

export interface RumSessionDetail {
  id: string;
  timedOut: boolean;
  partial: boolean;
  truncated: boolean;
  context: {
    version: string | null;
    env: string | null;
    device: string | null;
    browser: string | null;
    browserVersion: string | null;
    os: string | null;
    country: string | null;
  };
  events: RumTimelineEvent[];
  /** R3: support cases filed from this session; `allowed: false` without support access */
  cases: { allowed: boolean; items: RumSessionCase[] };
  /** R4 — counted from replay_segment events; `canView` is this caller's permission */
  replay?: { segments: number; bytes: number; canView: boolean };
}

const base = (appId: string) => `/applications/${encodeURIComponent(appId)}/rum`;

const scopeQ = (q: RumScopeQuery) => ({ from: q.from, to: q.to, env: q.env, version: q.version });

/** One application on the workspace-wide Real users page (`GET /rum/apps`). */
export interface RumAppSummary {
  id: string;
  name: string;
  slug: string;
  /** absent on a server older than the field */
  kind?: AppKind;
  /** has a live (unrevoked) rum_ key */
  installed: boolean;
  sessions: number;
  pageViews: number;
  errors: number;
  sessionsWithError: number;
  /** null with no sessions — never 0% */
  errorRate: number | null;
  vitals: { name: "LCP" | "INP" | "CLS"; p75: number | null; samples: number }[];
  lastSeen: string | null;
}

export const rum = {
  /** every application this caller can see, with its RUM numbers over the window */
  workspaceApps: (q: { from: string; to?: string; env?: string }) =>
    get<RumRead & { truncated: boolean; items: RumAppSummary[] }>("/rum/apps", { query: q }),
  setup: (appId: string) => get<RumSetup>(base(appId)),
  createKey: (appId: string, body: { name?: string; origins: string[] }) =>
    post<RumKey>(`${base(appId)}/keys`, { body }),
  updateKey: (appId: string, keyId: string, body: { name?: string; origins?: string[] }) =>
    patch<RumKey>(`${base(appId)}/keys/${encodeURIComponent(keyId)}`, { body }),
  revokeKey: (appId: string, keyId: string) => del<RumKey>(`${base(appId)}/keys/${encodeURIComponent(keyId)}`),
  updateSettings: (appId: string, body: { queryAllowList: string[] | null }) =>
    patch<{ queryAllowList: string[] | null; defaultQueryAllowList: string[] }>(`${base(appId)}/settings`, { body }),

  overview: (appId: string, q: RumScopeQuery) => get<RumOverview>(`${base(appId)}/overview`, { query: scopeQ(q) }),
  pages: (appId: string, q: RumScopeQuery & { limit?: number }) =>
    get<RumRead & { items: RumPageRow[] }>(`${base(appId)}/pages`, { query: { ...scopeQ(q), limit: q.limit } }),
  errors: (appId: string, q: RumScopeQuery & { limit?: number }) =>
    get<RumRead & { total: number; items: RumErrorGroup[] }>(`${base(appId)}/errors`, {
      query: { ...scopeQ(q), limit: q.limit },
    }),
  sessions: (appId: string, q: RumSessionsQuery) =>
    get<RumRead & { items: RumSessionRow[] }>(`${base(appId)}/sessions`, {
      query: {
        ...scopeQ(q),
        limit: q.limit,
        hasError: q.hasError ? "true" : undefined,
        slowLcp: q.slowLcp ? "true" : undefined,
        userId: q.userId || undefined,
        path: q.path || undefined,
        hasReplay: q.hasReplay ? "true" : undefined,
      },
    }),
  slowLoads: (appId: string, q: RumScopeQuery & { limit?: number }) =>
    get<RumRead & { items: RumSlowLoad[]; withTrace: number }>(`${base(appId)}/slow-loads`, {
      query: { ...scopeQ(q), limit: q.limit },
    }),
  session: (appId: string, sessionId: string, q: RumScopeQuery) =>
    get<RumSessionDetail>(`${base(appId)}/sessions/${encodeURIComponent(sessionId)}`, { query: scopeQ(q) }),

  updateReplay: (appId: string, body: RumReplaySettingsPatch) =>
    patch<Omit<RumReplaySettings, "storageAvailable" | "canView" | "retentionDays" | "limits">>(`${base(appId)}/replay`, { body }),
  /** opens the recording: audited, returns the segment list and a view grant */
  replayManifest: (appId: string, sessionId: string) =>
    get<RumReplayManifest>(`${base(appId)}/sessions/${encodeURIComponent(sessionId)}/replay`),
  /** one segment's stored bytes, exactly as the browser uploaded them */
  replaySegment: async (appId: string, sessionId: string, seq: number, grant: string) => {
    const res = await requestStream(`${base(appId)}/sessions/${encodeURIComponent(sessionId)}/replay/${seq}`, {
      query: { view: grant },
      headers: { Accept: "application/octet-stream" },
    });
    // the encoding is read off the bytes (gzip magic), not a header a cross-origin read may hide
    return res.arrayBuffer();
  },
};

// ---- R5: traffic (replaces the retired analytics_events counter) ------------------------------

/**
 * `GET /applications/:id/rum/traffic` — the Traffic tab's questions answered from RUM page
 * views. Sessions, not visitors: RUM keeps no cross-visit id, so "unique visitors" is not a
 * number it can give. `bounce` (0–1) is null with no sessions or past 10 000 sessions.
 */
export interface RumTraffic extends RumRead {
  sessions: number;
  pageViews: number;
  bounce: number | null;
  series: Array<{ day: string; sessions: number; pageViews: number }>;
  pages: Array<{ path: string; pageViews: number; sessions: number }>;
  referrers: Array<{ host: string; sessions: number }>;
  devices: Array<{ type: string; sessions: number }>;
  countries: Array<{ country: string; sessions: number }>;
}

export const rumTraffic = {
  get: (appId: string, q: RumScopeQuery) => get<RumTraffic>(`${base(appId)}/traffic`, { query: scopeQ(q) }),
};
