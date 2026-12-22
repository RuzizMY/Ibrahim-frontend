// Server-side query proxy — the browser never talks to a data source directly.
import { del, get, post, put } from "../client";
import type { FieldTimeRange } from "../types";

/** One allow-listed egress target: a hostname, an IP literal or an IPv4 CIDR block. */
export interface EgressEntry {
  id: string;
  host: string;
  createdBy: string | null;
  createdAt: string;
}

export interface EsSearchInput {
  index: string;
  query?: unknown;
  from?: number;
  size?: number;
  sort?: unknown;
  timeRange?: FieldTimeRange;
}

export interface EsConsoleInput {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  body?: Record<string, unknown>;
}

export interface EsHistogramInput {
  index: string;
  query?: unknown;
  interval: string;
  timeRange: FieldTimeRange;
}

/** One index's editable settings, as the backend reads them back flat from ES. */
export interface EsIndexSettings {
  index: string;
  isDataStreamBacking: boolean;
  aliases: string[];
  createdAt: string | null;
  uuid: string | null;
  /** static — only _split / _shrink / reindex can change it */
  numberOfShards: number | null;
  numberOfReplicas: number | null;
  autoExpandReplicas: string | null;
  refreshInterval: string;
  lifecycleName: string | null;
  lifecycleRolloverAlias: string | null;
  maxResultWindow: number | null;
  totalFieldsLimit: number | null;
  totalShardsPerNode: number | null;
  translogDurability: string | null;
  translogSyncInterval: string | null;
  defaultPipeline: string | null;
  priority: number | null;
  delayedTimeout: string | null;
  searchSlowlogQueryWarn: string | null;
  indexingSlowlogWarn: string | null;
  blocksRead: boolean;
  blocksWrite: boolean;
  blocksReadOnly: boolean;
  blocksMetadata: boolean;
}

/** Only dynamic settings — the backend allowlist rejects anything else. */
export interface EsIndexSettingsPatch {
  numberOfReplicas?: number;
  autoExpandReplicas?: string | null;
  refreshInterval?: string;
  lifecycleName?: string | null;
  lifecycleRolloverAlias?: string | null;
  maxResultWindow?: number;
  totalFieldsLimit?: number;
  totalShardsPerNode?: number | null;
  translogDurability?: "request" | "async";
  translogSyncInterval?: string;
  defaultPipeline?: string | null;
  priority?: number | null;
  delayedTimeout?: string;
  searchSlowlogQueryWarn?: string | null;
  indexingSlowlogWarn?: string | null;
  blocksRead?: boolean;
  blocksWrite?: boolean;
  blocksReadOnly?: boolean;
  blocksMetadata?: boolean;
}

export interface EsIlmPolicy {
  name: string;
  phases: string[];
  modifiedAt: string | null;
}

/** Retention of one data stream — set on the stream, so it survives rollover. */
export interface EsDataStreamRetention {
  dataStream: string;
  template: string | null;
  /** Elastic-managed template: a stack upgrade can reinstall it */
  templateManaged: boolean;
  system: boolean;
  backingIndices: number;
  esVersion: string | null;
  /** data stream lifecycle exists (Elasticsearch ≥ 8.14) */
  dslSupported: boolean;
  minDslVersion: string;
  /** what enforces retention today */
  mechanism: "dsl" | "ilm" | "none";
  /** what a write would use */
  writeMechanism: "dsl" | "ilm";
  /** null = kept forever */
  retention: string | null;
  ilmPolicy: string | null;
  ilmPolicyOwned: boolean;
}

export interface EsDataStreamRetentionResult extends EsDataStreamRetention {
  applied: { mechanism: "dsl" | "ilm"; policy?: string; template?: string };
  warnings: string[];
}

export type EsIndexActionKind =
  | "refresh"
  | "flush"
  | "clear_cache"
  | "forcemerge"
  | "open"
  | "close"
  | "rollover"
  | "split"
  | "shrink";

export interface EsIndexActionInput {
  action: EsIndexActionKind;
  index: string;
  maxNumSegments?: number;
  onlyExpungeDeletes?: boolean;
  alias?: string;
  target?: string;
  shards?: number;
}

export interface SqlExecuteInput {
  query: string;
  params?: unknown[];
  maxRows?: number;
  timeoutMs?: number;
}

export type SqlStatement = {
  type: "insert" | "update" | "delete";
  schema: string;
  table: string;
  values?: Record<string, unknown>;
  where?: Record<string, unknown>;
};

export interface MongoFindInput {
  collection: string;
  filter?: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, unknown>;
  limit?: number;
  skip?: number;
}

export interface MongoAggregateInput {
  collection: string;
  pipeline: Record<string, unknown>[];
}

export interface MongoUpdateInput {
  collection: string;
  filter: Record<string, unknown>;
  set?: Record<string, unknown>;
  unset?: string[];
}

export interface MongoUpdateResult {
  matched: number;
  modified: number;
  elapsedMs: number;
}

export interface HttpRequestInput {
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
}

export const query = {
  es: {
    search: (sourceId: string, body: EsSearchInput) =>
      post<unknown>(`/query/es/${sourceId}/search`, { body }),
    console: (sourceId: string, body: EsConsoleInput) =>
      post<unknown>(`/query/es/${sourceId}/console`, { body }),
    indices: (sourceId: string) => get<{ items: unknown[] }>(`/query/es/${sourceId}/indices`),
    fields: (sourceId: string, index: string) =>
      get<{ items: string[] }>(`/query/es/${sourceId}/fields`, { query: { index } }),
    indexMeta: (sourceId: string, index: string) =>
      get<{
        shards: number | null;
        refreshInterval: string;
        fieldCount: number;
        lifecyclePolicy: string | null;
      }>(
        `/query/es/${sourceId}/index-meta`,
        { query: { index } },
      ),
    health: (sourceId: string) => get<unknown>(`/query/es/${sourceId}/health`),
    searchStats: (sourceId: string) =>
      get<{
        queryTotal: number;
        queryTimeMs: number;
        avgQueryLatencyMs: number;
        fetchTotal: number;
        fetchTimeMs: number;
        avgFetchLatencyMs: number;
      }>(`/query/es/${sourceId}/search-stats`),
    histogram: (sourceId: string, body: EsHistogramInput) =>
      post<{ items: unknown[] }>(`/query/es/${sourceId}/histogram`, { body }),
    indexSettings: (sourceId: string, index: string) =>
      get<{ items: EsIndexSettings[] }>(`/query/es/${sourceId}/index-settings`, {
        query: { index },
      }),
    updateIndexSettings: (sourceId: string, index: string, settings: EsIndexSettingsPatch) =>
      put<{ acknowledged: boolean; applied: Record<string, unknown> }>(
        `/query/es/${sourceId}/index-settings`,
        { body: { index, settings } },
      ),
    ilmPolicies: (sourceId: string) =>
      get<{ items: EsIlmPolicy[] }>(`/query/es/${sourceId}/ilm-policies`),
    /** `name` is the data stream or one of its `.ds-` backing indices */
    dataStreamRetention: (sourceId: string, name: string) =>
      get<EsDataStreamRetention>(`/query/es/${sourceId}/data-stream-retention`, {
        query: { name },
      }),
    /** retention: an ES duration ("30d"), or null to keep forever */
    updateDataStreamRetention: (sourceId: string, name: string, retention: string | null) =>
      put<EsDataStreamRetentionResult>(`/query/es/${sourceId}/data-stream-retention`, {
        body: { name, retention },
      }),
    indexAction: (sourceId: string, body: EsIndexActionInput) =>
      post<{ action: EsIndexActionKind; result: unknown }>(
        `/query/es/${sourceId}/index-action`,
        { body },
      ),
  },
  sql: {
    execute: (sourceId: string, body: SqlExecuteInput) =>
      post<unknown>(`/query/sql/${sourceId}/execute`, { body }),
    mutate: (sourceId: string, body: { statements: SqlStatement[] }) =>
      post<{ applied: number; [key: string]: unknown }>(`/query/sql/${sourceId}/mutate`, { body }),
  },
  mongo: {
    find: (sourceId: string, body: MongoFindInput) =>
      post<unknown>(`/query/mongo/${sourceId}/find`, { body }),
    aggregate: (sourceId: string, body: MongoAggregateInput) =>
      post<unknown>(`/query/mongo/${sourceId}/aggregate`, { body }),
    update: (sourceId: string, body: MongoUpdateInput) =>
      post<MongoUpdateResult>(`/query/mongo/${sourceId}/update`, { body }),
  },
  http: {
    request: (sourceId: string, body: HttpRequestInput) =>
      post<unknown>(`/query/http/${sourceId}/request`, { body }),
  },
  /**
   * §22.4 egress allow-list — the hosts this workspace has opted back in for
   * SERVER-side fetches. The guard refuses private and loopback targets by
   * default; an entry here is how a service on the operator's own machine or LAN
   * becomes reachable from the proxy (which, unlike the browser, is not subject
   * to the target's CORS headers). Adding and removing are admin-only.
   */
  egress: {
    list: () => get<{ items: EgressEntry[] }>("/egress-allowlist"),
    allow: (host: string) => post<EgressEntry>("/egress-allowlist", { body: { host } }),
    revoke: (id: string) => del<void>(`/egress-allowlist/${id}`),
  },
};
