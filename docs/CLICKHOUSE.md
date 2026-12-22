# CLICKHOUSE.md — Moving Ibrahim's own telemetry from Elasticsearch to ClickHouse

Status: C0–C4 built (C1 seam complete, C3 hooked in); C5–C8 tooling built; one deployment-wide switch `TELEMETRY_STORE=es|dual|clickhouse` added 2026-11-11, so an operator can choose the store directly without waiting out the C5–C8 gates. The gates and the VPN-bound measurements are waived, not met. C9 deletion not started (ES is kept as a selectable store). Backend repo: `../../backend-service/ibrahim-service`.

## 0. The decision

ClickHouse becomes the **only** store Ibrahim operates for data it ingests itself. Elasticsearch stops being
infrastructure and remains only a **connector**: the customer's cluster, queried through the shipped
`query-proxy` (`/elasticsearch/*`, the `elasticsearch` observe scrape driver, datasets over an ES source).

```text
customer service / agent / SDK
  → OTLP (HTTP json · HTTP protobuf · gRPC) and the plain batch    ← unchanged
  → acceptTelemetry (guards, sampling, bounds)                      ← unchanged
  → BullMQ buffer                                                   ← unchanged
  → TelemetryStore.write  ──►  ClickHouse                           ← the change

logs · traces · metrics · platform events  → ClickHouse
workflow / pipeline run archives            → object storage (S3), pointer in Postgres
users · configs · rules · every product row → PostgreSQL (Supabase), unchanged
queues · guards · caches                    → Redis, unchanged
customer Elasticsearch                      → query-proxy connector, unchanged
```

Three rules hold across every phase.

1. **No permanent hybrid.** Dual-writing is a migration tool with an end date for each signal. When the
   plan is done, `@elastic/elasticsearch` is imported only by `query-proxy`, `data-sources` and the observe ES
   driver. Each of those talks to a cluster the customer owns.
2. **The frontend does not migrate.** Every route keeps its request and response shape: `{ items, total }`,
   `{ key, key_as_string, doc_count }`, facets, trace waterfalls and the `invalid_query` error. The user-visible
   changes are listed in §9, and they are wording plus one status line. If a backend change forces a page to
   change, treat that as a defect in the store seam, not as frontend work.
3. **No raw SQL from anyone.** Callers keep sending the structured scope they send today (`q` + `filters` +
   range). One compiler turns it into parameterised ClickHouse SQL. Field names come from an allow-list, and
   every value, attribute key included, is a bound `{p:Type}` parameter. The query language is deliberately
   small (§5) and does not promise every Lucene feature.

### Why

- **Resources.** Operating ES for our own telemetry costs a JVM heap, shard management, ILM/DSL tiers,
  snapshot repos and the `bootstrapEventStore` template pass. ClickHouse stores the same data compressed
  roughly 5–15× smaller (columnar + ZSTD), runs on one node without a coordinator, and handles the aggregations
  this product depends on (percentiles, distinct counts, rates, top-N) natively and fast.
- **Fit.** Nearly every read in the product is an aggregation over a time range: alerts, SLOs, canary analysis,
  k8s insights, app story, assistant tools, dashboards. Only the log explorer's free-text search is
  "search-engine" work, and ClickHouse's native full-text (`text`) index now covers the subset we offer.
- **Better primitives than we have today.** TTL replaces DSL/ILM. Insert dedup tokens make queue retries
  idempotent. `timeout_overflow_mode='break'` gives the same "partial answer" semantics the query guard
  already exposes. Row policies add tenant isolation in depth.

### What we accept losing

- Relevance ranking (we never sort logs by score; the explorer sorts by time).
- Fuzzy (`~`), regex (`/…/`), boosts (`^`) and leading-wildcard term queries in the query bar. These are
  refused by name (§5.4), never silently ignored.
- Phrase matching is close to ES's, not identical. `hasPhrase` is token-adjacent and ignores punctuation, as ES
  does, but tokenization is `splitByNonAlpha` rather than ES's standard analyzer, so Unicode word breaks and
  stop-word handling differ at the edges. This is documented, not hidden.
- History written before dual-write began for logs, traces and events: they are not backfilled (§7.3). Each of
  them dual-writes for its full retention window, so nothing in retention is lost. Metrics are backfilled instead
  (§13.1).

---

## 1. Where the platform is today (inventory)

Measured in `ibrahim-service/src` on 2026-11-10.

### 1.1 What ES holds

| Data stream | Writer | Shape | Retention env |
|---|---|---|---|
| `ibrahim-logs`, `ibrahim-logs-<tier>` | `telemetry/store.ts` `bulkWrite` (worker) | `LogDocument` (`telemetry/schemas.ts`) | `TELEMETRY_RETENTION_LOGS` 30d, `TELEMETRY_LOG_RETENTION_TIERS` |
| `ibrahim-traces` | same | `TraceDocument` | `TELEMETRY_RETENTION_TRACES` 14d |
| `ibrahim-metrics` | `bulkWrite('metrics')`, `recordIngestMetrics`, observe scraper, api-builder runtime, assistant/model metrics, query-guard metrics | `MetricDocument` + `kind/resourceType/resourceId/actor` | `TELEMETRY_RETENTION_METRICS` 90d |
| `ibrahim-events` | `events/index.ts` `emitEvent` (fire-and-forget), infra agent events | `PlatformEvent` + free `payload` | `EVENTS_RETENTION` 90d |
| `ibrahim-workflow-runs` | `workflows/runner.ts` `archiveRun` | whole run: steps + logs + `outputJson` | — |
| `ibrahim-pipeline-runs` | `pipelines/runner.ts` | whole run | — |

Mappings live in `events/index.ts` (`TELEMETRY_PROPS`, `LOG_PROPS`, `TRACE_PROPS`, `METRIC_PROPS`, `BASE_PROPS`).
`attributes` and `labels` are `flattened`: every leaf is a keyword, and ranges compare lexicographically. The
ClickHouse `Map(String,String)` design (§4) keeps exactly that semantics, which is what makes shadow comparison
meaningful.

### 1.2 Who reads it

About 60 files reference the platform indices. The direct `esClient` call sites outside `query-proxy`:

| Module | Calls | Reads |
|---|---|---|
| `telemetry/search.ts` | 7 | logs/traces/events search, histogram, facets, arrival, field list, by id, logs-for-trace |
| `telemetry/alerts.ts` | 3 | `logs` / `traces` alert conditions: count, distinct, error rate, p95/p99/avg |
| `api-catalog/metrics.ts` | 6 | per-operation request/latency rollups |
| `observe/service.ts`, `scraper.ts`, `telemetry-driver.ts`, `model-driver.ts` | 8 | metric series, panels, promotion, model monitoring |
| `infra/service.ts`, `infra/agent-events.ts` | 4+ | node metric series, agent lifecycle events |
| `slos/service.ts` | 2 | good/total ratios over windows |
| `k8s/insights.ts` | 2 | rpm · error % · p95 per pod from server spans, error logs |
| `deployments/canary.ts`, `runner.ts`, `routes.ts` | 4 | canary vs baseline from server spans, metrics fallback |
| `assistant/metrics.ts`, `tools.metrics.ts`, `tools.events.ts`, `routes.ts` | 4+ | stats, `queryMetric`, `searchEvents` |
| `applications/metrics.ts`, `podlogs.ts`, `logs.ts` | 3 | app series, runtime logs, archived run logs (`esClient.get`) |
| `workflows/run-observe.ts` | 1 | archived run logs (`esClient.get`) |
| `pipelines/test-impact.ts` | 1 | production span counts |
| `dashboards/service.ts`, `models/service.ts`, `alerts/service.ts`, `api-builder/routes.ts` | 4 | metric panels, model stats, metric conditions |

**There is no seam between these modules and ES.** Each one builds its own DSL. That is the main cost of this
project, and it is why Phase C1 exists before any ClickHouse code is written.

### 1.3 What already helps

- The read API is **storage-agnostic on purpose**. `telemetryFilterSchema` is `field · op · value`
  (`eq neq gt gte lt lte in like ilike exists missing`), and its comment says it was designed so a trace store
  could be swapped in behind it (D1).
- `buildQuery()` is "the one place a telemetry query is assembled", and `workspaceId` is its first filter.
- There is one writer (`bulkWrite`), one accept path (`acceptTelemetry`) and one query guard (`query-guard.ts`).
- The frontend telemetry driver (`lib/discover-driver.ts`) consumes the platform API, not ES. The only ES-shaped
  thing it reads is the histogram bucket `{ key, key_as_string, doc_count }`, which we keep.

### 1.4 What does not help

- `q` reaches ES as a raw `query_string` (`search.ts:227`). Users, **saved searches** (`saved_searches`), **log and
  trace alert rules** and dashboard panels store Lucene text. That stored text is the compatibility surface
  (§5.5).
- `now-1h` anchors are parsed by ES. The codebase uses `now-15m · 1h · 24h · 3d · 7d · 30d · 1M · 3M`.
- `offset` pagination goes up to 10 000 and `track_total_hits: 10_000`. The UI shows "10,000+".
- Documents get ES-generated `_id`s, and log drawer deep links carry them.
- Run archives are referenced from Postgres as `ibrahim-workflow-runs/<_id>`.
- 17 test files talk to ES.

---

## 2. Target architecture

```text
                       ┌──────────────── TelemetryStore (one interface) ────────────────┐
 ingest worker ──write──►  Writer:  es | dual | clickhouse            (per signal flag) │
 every reader ──query───►  Reader:  es | shadow | clickhouse          (per signal flag) │
                       │     ├─ EsTelemetryStore      (today's code, moved, then deleted)│
                       │     └─ ClickHouseTelemetryStore                                 │
                       └──────────────────────────────────────────────────────────────────┘
 IQL parser (q) ──► AST ──► compiled by the active backend (ES DSL or ClickHouse SQL)
 RunArchive ──► object storage (s3://…), legacy pointer read from ES until it is switched off
```

### 2.1 The interface

There is one module, `src/telemetry-store/`, and no other file imports `esClient` for platform data. The primitives
are chosen so that **every reader in §1.2 is a call to one of them**, not a new method per caller:

```ts
type Signal = 'logs' | 'traces' | 'metrics' | 'events'

interface Scope {                 // exactly today's QueryScope, plus the signal
  signal: Signal
  workspaceId: string             // injected by the store, never from the caller's body
  q?: string                      // IQL, §5
  filters?: TelemetryFilter[]     // the shipped structured filters
  from?: string; to?: string      // ISO or now-math, resolved in Node (§5.6)
}

interface TelemetryReader {
  search(s: Scope, page: { sorts; limit; offset?; cursor? }): Promise<{ items; total; totalCapped; timedOut; partial; nextCursor? }>
  histogram(s: Scope, interval: string, splitBy?: Field): Promise<Bucket[]>        // {key, key_as_string, doc_count}
  topValues(s: Scope, field: Field, size: number): Promise<{ value; count }[]>    // facets, terms
  aggregate(s: Scope, q: {
    groupBy?: Field[]; interval?: string; limit?: number
    measures: Array<{ fn: 'count'|'sum'|'avg'|'min'|'max'|'uniq'|'rate'|'p50'|'p90'|'p95'|'p99'|'ratio'
                      field?: Field; where?: TelemetryFilter[] }>   // `ratio` = count(where)/count, e.g. error rate
  }): Promise<Row[]>
  fields(s: Scope): Promise<FieldDef[]>                 // column list + sampled attribute keys
  byId(signal, workspaceId, id): Promise<Doc | null>
  trace(workspaceId, traceId): Promise<Span[]>
  serviceEdges(s: Scope): Promise<Edge[]>
  arrival(s: Scope): Promise<boolean>                   // the onboarding probe, terminate_after:1 / LIMIT 1
}

interface TelemetryWriter {
  write(signal, docs, opts: { dedupToken?: string; retentionSeconds?: number }): Promise<BulkResult>
  emit(signal: 'metrics' | 'events', doc): void         // fire-and-forget, buffered (§6.3)
}

interface RunArchive { put(kind, doc): Promise<string>; get(ref): Promise<Doc | null> }
```

`Field` is a **logical** name, the one the API already speaks (`@timestamp`, `service.name`, `severity`,
`attributes.http.status_code`, `labels.route`). Each backend maps logical names to physical ones. Nothing above
the store ever learns a ClickHouse column name, which is why the frontend does not change.

### 2.2 Flags

One deployment-wide switch sets every signal at once (added 2026-11-11, `telemetry-store/modes.ts`):

| `TELEMETRY_STORE` | write | read | platform ES |
|---|---|---|---|
| `es` (default) | es | es | used |
| `dual` | dual | es | used — the source of truth while ClickHouse fills up |
| `clickhouse` | clickhouse | clickhouse | **not touched**: no bootstrap, `/readyz` reports `eventStore: null`, IQL self-metrics and run archives skip it, `/telemetry/retention` answers `esInUse: false` |

Choosing `clickhouse` directly skips the §7 gates (parity, shadow, the 7/14/30/90-day waits). That is the
operator's call; the gate script still reports what was not measured. Data already in ES is not copied — run
`telemetry:backfill-metrics` and `telemetry:archive-runs-to-s3` first if history matters.

Per signal, two independent switches override it when set (unset = follow `TELEMETRY_STORE`):

| Env | Values | Meaning |
|---|---|---|
| `TELEMETRY_WRITE_<SIGNAL>` | unset (follow `TELEMETRY_STORE`) · `es` · `dual` · `clickhouse` | where the worker writes |
| `TELEMETRY_READ_<SIGNAL>` | unset (follow `TELEMETRY_STORE`) · `es` · `shadow` · `clickhouse` | where readers read; `shadow` serves ES and also runs the ClickHouse query, compares the two and records the difference |

Boot refuses impossible pairs: `READ=clickhouse` with `WRITE=es`, or `READ=es` with `WRITE=clickhouse` (that would
read a store nobody writes). `GET /telemetry/store` reports the live pair plus the dual-write start time for
each signal. The settings page shows it (§9).

---

## 3. Deployment

- **Version: ClickHouse 26.8 LTS, pinned to `26.8.36.3`**
  (`clickhouse/clickhouse-server@sha256:d426d2f612e1e189c90f9a3f8dcd85a03c6851273833817a296bb327e63aa7a7`,
  overridable as `CLICKHOUSE_IMAGE`). The `text` index is GA from 26.2. 26.8 is the newest LTS line, supported
  to 2027-08-27. 26.3 LTS also qualifies but ends 2027-03. Every SQL snippet in this doc was run against
  26.8.36.3 in C0. A version bump is a deliberate change that re-runs `test/clickhouse-bootstrap.test.ts`.
- **Topology:** a single node, no Keeper. Tables are plain `MergeTree`. Moving to `ReplicatedMergeTree` later
  is a per-table migration and is listed in §10 as out of scope, not a hidden assumption.
- **Sizing (starting point):** 4 vCPU, 8–16 GB RAM, SSD. `max_server_memory_usage_to_ram_ratio` 0.8. Use a
  dedicated hot disk sized for `CLICKHOUSE_COLD_AFTER` (3 d) of data plus merge head-room, and the S3 cold
  volume for everything older (§8.2, required). Confirmed against the measured peak (§13.3).
- **Users:**
  - `ibrahim_writer` can only `INSERT` into `telemetry.*`.
  - `ibrahim_reader` is `readonly=2` (it may set query settings and cannot write), with a settings profile
    capping `max_memory_usage`, `max_execution_time` and `max_threads`.
  - `ibrahim_admin` is used only by the migration runner.
- **Row policy (defence in depth):** `CREATE ROW POLICY ws ON telemetry.* USING workspace_id = getSetting('SQL_workspace_id') TO ibrahim_reader`.
  The store sets `SQL_workspace_id` on every query. The compiler **also** writes the predicate. Both must hold,
  so one bug in either cannot cross tenants.
- **Config:** `CLICKHOUSE_URL`, `CLICKHOUSE_DATABASE` (default `telemetry`), `CLICKHOUSE_WRITER_USER/PASSWORD`,
  `CLICKHOUSE_READER_USER/PASSWORD`, `CLICKHOUSE_ADMIN_USER/PASSWORD`. `ES_URL` becomes **optional** in C9.
- **Client:** `@clickhouse/client` (HTTP), with one client per role in `lib/clickhouse.ts`, wrapped in the
  existing breaker pattern (`lib/es-breaker.ts` → `lib/breaker.ts`).
- **Schema migrations:** versioned SQL files in `clickhouse/migrations/NNNN_name.sql`, applied at boot by
  `bootstrapTelemetryStore()` and recorded in `telemetry.schema_migrations`. They are **not** drizzle: drizzle
  owns Postgres only. Every migration is additive or uses `ALTER … ADD COLUMN/INDEX` + `MATERIALIZE INDEX`.
  The runner refuses a destructive statement unless `--allow-destructive` is passed.
- **Local + test:** `docker compose up -d clickhouse` (backend repo). Server config lives in
  `deploy/clickhouse/config.d/ibrahim.xml` (storage policy, `SQL_` custom-setting prefix) and
  `deploy/clickhouse/users.d/ibrahim.xml` (the admin user, the open `default` user removed). Tests run against a
  real ClickHouse (the SQL is the thing under test). There is no in-memory fake, and the integration cases skip,
  loudly, when no node answers.
- **Dev S3 is SeaweedFS now.** `minio/minio` was removed from Docker Hub (verified 2026-11-10: the repository
  404s), so the compose `minio` service could not be pulled at all. It keeps its name, port 9000 and credentials,
  but runs `chrislusf/seaweedfs:4.51` (`deploy/seaweedfs/s3.json`). `minio-init` creates `ibrahim`,
  `ibrahim-test` and `ibrahim-telemetry-cold`. There is no web console any more.

---

## 4. Schema and indexes

Shared conventions:

- `workspace_id LowCardinality(String)` comes first in every `ORDER BY`. Every query filters on it (rule §3).
- Time is `DateTime64(9, 'UTC')` with `CODEC(Delta, ZSTD(1))`. Partitions are by **day** and by
  **retention**, so TTL drops whole parts (`ttl_only_drop_parts = 1`) instead of rewriting them.
- Partition count stays in the low hundreds: (tiers ≤ 3) × (days ≤ 90).
- Low-cardinality identity columns are `LowCardinality(String)`. Free text is `String CODEC(ZSTD(3))`.
- `attributes` / `labels` are `Map(LowCardinality(String), String)`. That is the same semantics as ES
  `flattened` (every value is a string), so numeric comparisons on an attribute go through
  `toFloat64OrNull(…)`, exactly as lexicographic-vs-numeric behaves now, only more correct.
- `id` is a **UUIDv7 we generate in the normalizer** (C1), written to both stores (in ES as `_id`) so a link made
  during dual-write keeps resolving after cutover.
- `retention_s UInt32` is stamped at insert from the signal default or the workspace's log tier. TTL reads it.
  This replaces the `ibrahim-logs-<tier>` streams with one column.

### 4.1 `telemetry.logs`

```sql
CREATE TABLE telemetry.logs
(
  workspace_id      LowCardinality(String),
  timestamp         DateTime64(9, 'UTC')            CODEC(Delta, ZSTD(1)),
  id                UUID,
  node_id           LowCardinality(String),
  app_id            LowCardinality(String),
  environment       LowCardinality(String),
  service_name      LowCardinality(String),
  service_version   LowCardinality(String),
  severity          LowCardinality(String),         -- already normalized by normalize.ts
  body              String                          CODEC(ZSTD(3)),
  source            LowCardinality(String),
  source_id         LowCardinality(String),
  source_path       String                          CODEC(ZSTD(1)),
  trace_id          String                          CODEC(ZSTD(1)),
  span_id           String                          CODEC(ZSTD(1)),
  host_name         LowCardinality(String),
  container_name    LowCardinality(String),
  container_image   LowCardinality(String),
  k8s_cluster       LowCardinality(String),
  k8s_namespace     LowCardinality(String),
  k8s_pod           String                          CODEC(ZSTD(1)),
  k8s_container     LowCardinality(String),
  late              Bool,
  attributes        Map(LowCardinality(String), String) CODEC(ZSTD(1)),
  retention_s       UInt32,

  INDEX idx_body_text  body                     TYPE text(tokenizer = splitByNonAlpha, preprocessor = lower(body)) GRANULARITY 1,
  INDEX idx_trace_id   trace_id                 TYPE bloom_filter(0.001)                 GRANULARITY 1,
  INDEX idx_id         id                       TYPE bloom_filter(0.001)                 GRANULARITY 1,
  INDEX idx_pod        k8s_pod                  TYPE bloom_filter(0.01)                  GRANULARITY 1,
  INDEX idx_attr_keys  mapKeys(attributes)      TYPE bloom_filter(0.01)                  GRANULARITY 1,
  INDEX idx_attr_vals  mapValues(attributes)    TYPE bloom_filter(0.01)                  GRANULARITY 1,
  INDEX idx_ts         timestamp                TYPE minmax                              GRANULARITY 1
)
ENGINE = MergeTree
PARTITION BY (retention_s, toYYYYMMDD(timestamp))
ORDER BY (workspace_id, service_name, severity, timestamp)
TTL toDateTime(timestamp) + toIntervalSecond(retention_s)
SETTINGS index_granularity = 8192, ttl_only_drop_parts = 1;
```

Why this shape:

- **`ORDER BY (workspace_id, service_name, severity, timestamp)`.** The explorer's most common narrowing after
  the workspace is service, then level ("errors from payments"). Both are low-cardinality, so the primary index
  prunes granules for them. Time pruning comes from the day partition plus the `minmax` skip index. Putting
  `timestamp` second would make every service/severity facet a full-range scan.
- **Newest-first without reading the whole range.** `ORDER BY timestamp DESC LIMIT n` over a 7-day range would
  otherwise read every matching row. `search` uses a **widening window**: it reads `[to − 15m, to]`, then 1h,
  6h, 24h and finally the whole range, stopping once `limit + offset` rows are found. A busy service fills the
  page in the first window. A quiet one reaches the full range, which is cheap because it is quiet.
  `total` is computed once and separately (§4.6).
- **`text` index on `body` with `preprocessor = lower(body)`.** Search is case-insensitive like the ES standard
  analyzer. The query names the plain column (`hasAllTokens(body, …)`, `hasPhrase(body, …)`) and the index
  applies its preprocessor to the column. It does **not** lowercase the needle (verified in C0), so the one
  compiler lowercases every token before binding it, and no hand-written SQL exists to forget it. Tokenizer
  `splitByNonAlpha` (written unquoted) matches what users expect from `connection refused`, `ECONNREFUSED` and
  `user_id=42`. Measured in C0: 200 000 rows, the index pruned 782 granules to 1.
- **Bloom filters** on `trace_id` / `id` / pod make the "logs for this trace" and "open this log" point lookups
  skip almost every granule. Bloom filters on map keys and values make `attributes.k8s.pod.label.app:payments`
  prunable.

### 4.2 `telemetry.spans`

```sql
CREATE TABLE telemetry.spans
(
  workspace_id    LowCardinality(String),
  timestamp       DateTime64(9, 'UTC')  CODEC(Delta, ZSTD(1)),    -- = startTime
  end_time        DateTime64(9, 'UTC')  CODEC(Delta, ZSTD(1)),
  id              UUID,
  trace_id        String                CODEC(ZSTD(1)),
  span_id         String                CODEC(ZSTD(1)),
  parent_span_id  String                CODEC(ZSTD(1)),
  service_name    LowCardinality(String),
  service_version LowCardinality(String),
  name            LowCardinality(String),                       -- operation
  kind            LowCardinality(String),                       -- server | client | internal | producer | consumer
  status          LowCardinality(String),                       -- unset | ok | error
  status_message  String                CODEC(ZSTD(3)),
  duration_ms     Float64               CODEC(Gorilla, ZSTD(1)),
  node_id LowCardinality(String), app_id LowCardinality(String), environment LowCardinality(String),
  host_name LowCardinality(String), k8s_cluster LowCardinality(String), k8s_namespace LowCardinality(String),
  k8s_pod String CODEC(ZSTD(1)), container_name LowCardinality(String),
  late            Bool,
  attributes      Map(LowCardinality(String), String) CODEC(ZSTD(1)),
  events          String                CODEC(ZSTD(3)),         -- JSON, never queried (ES: enabled:false)
  retention_s     UInt32,

  INDEX idx_trace_id  trace_id           TYPE bloom_filter(0.001) GRANULARITY 1,
  INDEX idx_id        id                 TYPE bloom_filter(0.001) GRANULARITY 1,
  INDEX idx_pod       k8s_pod            TYPE bloom_filter(0.01)  GRANULARITY 1,
  INDEX idx_dur       duration_ms        TYPE minmax              GRANULARITY 1,
  INDEX idx_attr_keys mapKeys(attributes)   TYPE bloom_filter(0.01) GRANULARITY 1,
  INDEX idx_attr_vals mapValues(attributes) TYPE bloom_filter(0.01) GRANULARITY 1,
  INDEX idx_msg_text  status_message     TYPE text(tokenizer = splitByNonAlpha, preprocessor = lower(status_message)) GRANULARITY 1
)
ENGINE = MergeTree
PARTITION BY (retention_s, toYYYYMMDD(timestamp))
ORDER BY (workspace_id, service_name, kind, name, timestamp)
TTL toDateTime(timestamp) + toIntervalSecond(retention_s)
SETTINGS ttl_only_drop_parts = 1;
```

`ORDER BY` puts `kind` before `name` because the heaviest readers (canary, k8s insights, alerts with
`spanKind: server`, api-catalog, test-impact) all ask "server spans of service X", per operation.

**Trace lookup table.** Opening a trace by id must not scan 14 days.

```sql
CREATE TABLE telemetry.trace_index
( workspace_id LowCardinality(String), trace_id String, start SimpleAggregateFunction(min, DateTime64(9,'UTC')),
  finish SimpleAggregateFunction(max, DateTime64(9,'UTC')), retention_s UInt32 )
ENGINE = AggregatingMergeTree
PARTITION BY (retention_s, toYYYYMMDD(start))
ORDER BY (workspace_id, trace_id)
TTL toDateTime(start) + toIntervalSecond(retention_s);

CREATE MATERIALIZED VIEW telemetry.trace_index_mv TO telemetry.trace_index AS
SELECT workspace_id, trace_id, min(timestamp) AS start, max(end_time) AS finish, any(retention_s) AS retention_s
FROM telemetry.spans GROUP BY workspace_id, trace_id;
```

`trace(workspaceId, traceId)` reads the `[start, finish]` window from `trace_index` and then reads spans with
`trace_id = {t}` and the timestamp inside that window. The window prunes partitions and the bloom filter prunes
granules.

**Trace list** (trace-level `minDurationMs`, `errorsOnly`) is a `GROUP BY trace_id` over spans in range, using
`max(end_time) − min(timestamp)` and `countIf(status='error') > 0` with `LIMIT`. If C5's latency budget
(§7.4) fails on large workspaces, add a `trace_summaries` AggregatingMergeTree MV, which is listed as an
optional C5 task rather than built up front.

### 4.3 `telemetry.metrics`

```sql
CREATE TABLE telemetry.metrics
(
  workspace_id  LowCardinality(String),
  timestamp     DateTime64(3, 'UTC') CODEC(DoubleDelta, ZSTD(1)),
  service_id    LowCardinality(String),
  metric        LowCardinality(String),
  value         Float64              CODEC(Gorilla, ZSTD(1)),
  kind          LowCardinality(String),      -- BASE_PROPS carried on ibrahim-metrics today
  resource_type LowCardinality(String),
  resource_id   String               CODEC(ZSTD(1)),
  actor         LowCardinality(String),
  labels        Map(LowCardinality(String), String) CODEC(ZSTD(1)),
  retention_s   UInt32,
  INDEX idx_label_keys mapKeys(labels)   TYPE bloom_filter(0.01) GRANULARITY 1,
  INDEX idx_label_vals mapValues(labels) TYPE bloom_filter(0.01) GRANULARITY 1,
  INDEX idx_kind       kind              TYPE set(256)           GRANULARITY 4
)
ENGINE = MergeTree
PARTITION BY (retention_s, toYYYYMMDD(timestamp))
ORDER BY (workspace_id, service_id, metric, timestamp)
TTL toDateTime(timestamp) + toIntervalSecond(retention_s)
SETTINGS ttl_only_drop_parts = 1;
```

`labels` drop rules and cardinality HLLs (O2) stay where they are, at ingest in Redis. ClickHouse does not
change what a label costs, only where it lands.

**Rollups (C6, optional by measurement).** If 90-day panels are slow, add `metrics_1m`
(`AggregatingMergeTree`: `avgState · minState · maxState · countState · quantilesTDigestState(0.5,0.95,0.99)`)
fed by an MV, and have `aggregate` pick it when `interval ≥ 1m` and the range is over 24h. It must be
**invisible** to callers: same result rows, and the shadow comparison covers it.

### 4.4 `telemetry.events`

```sql
CREATE TABLE telemetry.events
(
  workspace_id  LowCardinality(String),
  timestamp     DateTime64(3, 'UTC') CODEC(Delta, ZSTD(1)),
  id            UUID,
  kind          LowCardinality(String),
  resource_type LowCardinality(String),
  resource_id   String CODEC(ZSTD(1)),
  actor         LowCardinality(String),
  payload       String CODEC(ZSTD(3)),       -- JSON text; searched by text index, never mapped
  retention_s   UInt32,
  INDEX idx_resource resource_id   TYPE bloom_filter(0.01) GRANULARITY 1,
  INDEX idx_payload  payload       TYPE text(tokenizer = splitByNonAlpha, preprocessor = lower(payload)) GRANULARITY 1
)
ENGINE = MergeTree
PARTITION BY (retention_s, toYYYYMMDD(timestamp))
ORDER BY (workspace_id, resource_type, kind, timestamp)
TTL toDateTime(timestamp) + toIntervalSecond(retention_s)
SETTINGS ttl_only_drop_parts = 1;
```

`payload` stays a JSON **string** on purpose. Payloads differ per kind, and storing them typed (the JSON column
type) would let one event kind's shape decide another's. The events explorer filters on the columns. A
`payload.x` filter compiles to `JSONExtractString(payload, 'x')`, which is fine at event volumes. The O7
"tolerant" `field` / `field.keyword` double-spelling goes away, because the columns are typed by us.

### 4.5 Run archives → object storage, not ClickHouse

`ibrahim-workflow-runs` / `ibrahim-pipeline-runs` are single blobs, written once and read once by id, and never
aggregated. That is object storage's job. `RunArchive.put` writes `run-archives/<kind>/<workspaceId>/<runId>.json.gz`
through the shipped `lib/storage.ts` and returns `s3:run-archives/…`. `get(ref)` dispatches on the prefix:
`s3:` reads storage, and the legacy `ibrahim-*-runs/<id>` is read from ES **while ES exists** (C8 says what
happens to those after decommission).

### 4.6 Query-side rules every compiled statement follows

- `WHERE workspace_id = {ws:String}` first, then the time range, then filters, then text.
- `SETTINGS SQL_workspace_id = {ws}`, `max_execution_time`, `timeout_overflow_mode = 'break'`,
  `max_rows_to_read`, `read_overflow_mode = 'break'`. `break` returns a partial answer, which maps onto the
  existing `timedOut / partial: true` flags the UI already renders.
- **Totals keep the "10,000+" semantics.** `SELECT count() FROM (SELECT 1 FROM … WHERE … LIMIT 10001)` returns
  `total` and `totalCapped`. A precise count past 10k is a full scan nobody reads (the comment in `search.ts` says
  so already).
- **Histograms** use `toStartOfInterval(timestamp, INTERVAL n unit) … ORDER BY k WITH FILL FROM … TO … STEP …`,
  so empty buckets exist exactly as ES's `date_histogram` returned them. The output is mapped to
  `{ key: epochMs, key_as_string: ISO, doc_count }`.
- **Percentiles** use `quantilesTDigest` (ES is TDigest too). **Distinct counts** use `uniq` (HLL-adaptive, like ES
  `cardinality`). The shadow tolerances (§7.2) are set from these known approximations.
- **Cursor paging** is optional and additive: `nextCursor = (timestamp, id)` of the last row, and
  `WHERE (timestamp, id) < (…)` on the next page. Offset keeps working up to 10 000, so no client has to change.

---

## 5. Ibrahim Query Language (IQL)

The query bar is the one place where ES semantics leaked into stored data. IQL is a **small, stable** language
whose spelling is the Lucene subset people already type, so most stored queries keep working unchanged. It is
parsed by one parser into one AST, and **both** backends compile the AST. ES stops receiving raw `query_string`
in C2, long before ClickHouse serves anything. That way any refusal is visible while the old store is still the
source of truth.

### 5.1 Supported

| Spelling | Meaning |
|---|---|
| `connection refused` | free text: every token appears (AND), in the signal's text fields |
| `"connection refused"` | phrase |
| `service.name:payments` | exact field match (`=`) |
| `service.name:(payments OR billing)` | any of |
| `service.name:pay*` | starts-with (trailing wildcard only) |
| `body:*timeout*`, `attributes.path:*admin*` | contains: allowed, flagged as a slow path (§5.2) |
| `durationMs:>500`, `>=`, `<`, `<=` | numeric / time comparison |
| `durationMs:[100 TO 500]`, `{…}` exclusive | range |
| `_exists_:attributes.user_id` / `NOT _exists_:…` | presence |
| `a AND b`, `a b` (implicit AND), `a OR b`, `NOT a`, `-a`, `( … )` | boolean, standard precedence NOT > AND > OR |
| `severity:error`, `trace_id:…`, `host.name:…`, `k8s.pod.label.app:…`, `attributes.http.status_code:500` | the fields the brief asks for, all first-class |

Text fields per signal are logs → `body`, traces → `name` + `statusMessage`, events → `kind` · `resourceType` ·
`resourceId` · `actor` (`iql/fields.ts` → `TEXT_FIELDS`). Logs and events are the shipped `textFields`; traces
were `body`, which spans do not have (§12 C2 notes). Events stay off `payload` while ES maps it per kind.

Structured `filters` (the chips) keep their shipped ops. `like` / `ilike` are contains, with the same
capability rules as below.

### 5.2 Field capability table (what "where indexed" means)

| Field class | `=` / `in` | prefix | contains | range | text |
|---|---|---|---|---|---|
| identity columns (`service.name`, `severity`, `host.name`, `k8s.*`, `environment`, …) | primary key / column | yes | slow path | — | — |
| ids (`trace_id`, `span_id`, `id`) | bloom filter | yes | refused | — | — |
| numbers / time (`durationMs`, `@timestamp`) | yes | — | refused | yes | — |
| `body`, `statusMessage`, `payload` | phrase | yes (token prefix) | slow path | — | text index |
| `attributes.*`, `labels.*` | map bloom filters | yes | slow path | numeric via `toFloat64OrNull` | — |

A **slow path** runs, and it is bounded by the query guard (`max_rows_to_read` + `break`). The response carries
`warnings: ['contains_unindexed:<field>']`, which the frontend shows as a one-line hint (§9). It is never refused
because it is slow; it is refused only when it is unbounded (no time range, which O7 already refuses).

### 5.3 Compilation (ClickHouse)

| AST | SQL |
|---|---|
| tokens `a b` on body | `hasAllTokens(body, {tokens:Array(String)})`, tokens lowercased **in Node** |
| phrase `"a b"` | `hasPhrase(body, {phrase:String})`, phrase lowercased in Node: index-backed, tokens consecutive, punctuation ignored |
| field `=` | `service_name = {v}` · `attributes[{k}] = {v}` |
| prefix | `startsWith(col, {v})` (a primary-key prefix scan on ordered columns) |
| contains | `positionCaseInsensitive(col, {v}) > 0` |
| range / cmp | `duration_ms > {n:Float64}` · `toFloat64OrNull(attributes[{k}]) > {n}` |
| exists | `mapContains(attributes, {k})` · `col != ''` |
| NOT / AND / OR | `NOT (…)`, `(… AND …)`, `(… OR …)` |

Verified in C0 on 26.8.36.3: the `preprocessor` lowercases the COLUMN but **not the search tokens** — `hasAllTokens(body, ['Connection'])` finds nothing — so the compiler lowercases every needle. `hasPhrase` is index-backed (EXPLAIN shows the `__text_index_…_hasPhrase` filter) and matches token-adjacent phrases across punctuation (`tcp: connection` → `tcp connection`), which is closer to ES phrase matching than the substring verification first planned.
`EXPLAIN indexes = 1` assertions in the test suite prove that each compiled form **uses** its index (§7.1).

### 5.4 Refused, by name

`invalid_query` with `reason`:

- `fuzzy_unsupported` (`~`)
- `regex_unsupported` (`/…/`)
- `boost_unsupported` (`^`)
- `leading_wildcard_on_id` (`trace_id:*abc*`)
- `wildcard_unsupported` (`a*b`, `*abc`, `?` — a wildcard that is neither a trailing prefix nor a `*contains*`)
- `operator_unsupported` (a wildcard on a number/time/bool, a range on text or bool)
- `unknown_field` (with the field list)
- `syntax` (with position)

Every refusal carries `details: { reason, position }` (0-based character offset). `wildcard_unsupported` and
`operator_unsupported` were added in C2: the §5.2 table refuses those shapes, and folding them into `syntax` would
point the user at a problem that is not one. A Lucene regex is only a term that both starts **and** ends with an
unescaped `/`, so a path like `attributes.path:/api/users` stays a plain value.

A refusal is never "zero results". The O7 comment on why still holds: an empty result for a broken query reads
as "no such logs".

### 5.5 Stored queries: the compatibility audit

Stored IQL lives in log/trace `alert_rules.condition.query.q`, and only there. C2 checked the other three places
this section first named: `saved_searches` rows are bound to a `data_sources` row (`source_id NOT NULL`), so they are
the **customer's** Elasticsearch and keep `query_string` through the query proxy (the platform explorers offer no
saved-search menu); dashboard panels read platform data through rollups (`config.platform`) with no query text; and
an assistant scope is a `(kind, id)` pair — a tool's query is written per turn and never stored. Before IQL is
enforced:

1. **Lint mode (C2, on ES).** Parse every `q` and every stored query. When it parses, compile it with the IQL→ES
   compiler. When it does not, fall back to raw `query_string` exactly as today, and record a
   `telemetry.iql.unsupported{reason}` metric point plus a row in the audit report. Nothing changes for users.
2. **Audit script.** `npm run iql:audit` parses every stored query in every workspace and prints the ones that
   fail, with the reason and the suggested rewrite. Mechanical rewrites (e.g. `field:value~` → `field:value`) are
   offered with `--fix` and only for queries whose rewrite has the same parse tree minus the unsupported node. An
   alert rule rewrite is audited (`alert_rule.query_rewritten`).
3. **Enforce.** Once `iql.unsupported` reads zero for 14 days, or every remaining case has been reviewed, turn
   the fallback off (`TELEMETRY_IQL_STRICT=true`). From then on both backends share one language, and ClickHouse
   cutover cannot change what a query means.

An alert rule whose query fails to parse under strict mode keeps its last state and reports an **eval error**
("no answer"). It never evaluates as 0, which is how the evaluator already treats a failed read.

### 5.6 Time anchors

ES parsed `now-1h` for us. A small date-math parser in Node (`telemetry-store/time.ts`) resolves
`now`, `now±N(s|m|h|d|w|M|y)` and `now/d|h` rounding, all in UTC, before either backend sees the scope. ES then
receives ISO instants too, so both backends answer the **same** window, which shadow comparison needs. The
O7 range ceiling is checked on the resolved instants.

---

## 6. Write path

### 6.1 Batch inserts from the worker

The BullMQ telemetry worker already processes batches. `ClickHouseWriter.write` does one
`INSERT … FORMAT JSONEachRow` per job with:

- `insert_deduplication_token = <jobId>:<signal>` plus `non_replicated_deduplication_window`: a retried job
  inserts the **same block** and ClickHouse drops the duplicate. That is an improvement on ES, where a retry
  after a partial success duplicates documents.
- `async_insert = 1, wait_for_async_insert = 1`. Many small jobs coalesce server-side, and the job is acked only
  once the data is durable, so queue retry semantics are unchanged.

### 6.2 Per-row rejection → DLQ (parity with `BulkResult.rejected`)

ClickHouse rejects a whole insert on one bad row. The normalizer already shapes every document, so this should be
rare. When it happens, the writer **bisects** the batch (log₂ n inserts) to isolate the bad rows. The good rows
are written and the bad ones go to the shipped DLQ (`telemetry/dlq.ts`) with the ClickHouse error, keeping
"one malformed document must not condemn the other 4,999" true.

### 6.3 Fire-and-forget emitters

`emitEvent`, `recordIngestMetrics`, the query-guard metrics, the api-builder runtime and the assistant/model
metrics write **one document at a time**. ClickHouse punishes many tiny inserts, so these go through
`TelemetryWriter.emit`, an in-process buffer that flushes every 1 s or 1 000 rows (whichever comes first) with
`async_insert = 1, wait_for_async_insert = 0`. It is best-effort by construction, as today: a failed flush is
logged and dropped, never retried into the request path. On graceful shutdown (`lib/shutdown.ts`) the buffer
is flushed.

### 6.4 Dual write

With `WRITE=dual` the worker writes ES first (still the source of truth), then ClickHouse.

- A ClickHouse failure **does not fail the job**. It increments `telemetry.store.dual_write_failed{signal}` and
  goes to a separate "clickhouse lag" DLQ, which a sweep replays.
- An ES failure still fails the job, exactly as today.

The roles invert at `WRITE=clickhouse`.

### 6.5 Mapping

One function per signal, `toClickHouseRow(doc)`:

- `'@timestamp'` → `timestamp`, `service.name` → `service_name`, the k8s dotted names → columns.
- `attributes` is flattened into the map with dotted keys and **stringified values**, the same leaf rule as ES
  `flattened`.
- `events` / `payload` → JSON string.
- `retention_s` comes from `retentionFor(signal, workspaceTier)`.

This is the only place physical column names appear on the write side. The O2 attribute bounds
(`boundAttributes`) run before it, unchanged.

---

## 7. Migration mechanics

### 7.1 Parity test suite (gates every cutover)

`test/telemetry-store-parity.test.ts`:

1. Seed one fixture set (the OTLP fixtures from O1, `pipeline-logs.pb`, plus synthetic metrics/events) into
   **both** backends.
2. Run every primitive with a matrix of scopes: every IQL form in §5.1, every filter op and every refused form.
3. Assert equal results under the tolerances below.

Separately, `EXPLAIN indexes = 1` tests assert that the body text index, the trace-id bloom filter and the primary
key are used by their query forms. A refactor that silently stops using an index fails CI rather than production.

### 7.2 Shadow reads

With `READ=shadow`:

- The reader serves the ES answer and runs the ClickHouse query **asynchronously** (it never delays the
  response), on 10% of calls by default (`TELEMETRY_SHADOW_SAMPLE`).
- It compares the two and writes `telemetry.store.shadow{signal, primitive, outcome}` metric points plus a
  sampled diff to the log.

| Primitive | Equal when |
|---|---|
| `search` | same id set on the page for time-sorted pages; `total` within 0.5% (ingest lag) |
| `histogram` | same bucket keys; each count within 0.5% or ±2 |
| `topValues` | same top-k set in the same order, k ≤ 10; counts within 0.5% |
| `aggregate` count / sum / min / max | within 0.5% |
| `aggregate` p50–p99 | within 5% (TDigest on both sides, different compression) |
| `aggregate` uniq | within 3% (HLL vs HLL-adaptive) |
| `byId`, `trace` | identical span set |

A signal is **eligible to cut over** when the shadow match rate is ≥ 99% across 7 days and every mismatch class is
explained. The ClickHouse p95 latency must also be within the budget below.

### 7.3 Order and timeline

The ES retention of each signal sets its dual-write length. At the end of the window ClickHouse holds full
history, so **no backfill is needed** and switching reads loses nothing.

| Step | Signal | Dual-write ≥ | Why this order |
|---|---|---|---|
| C5 | traces | 14 d | fixed OTel schema, the most aggregation-heavy readers (canary, insights, alerts), biggest win |
| C6 | metrics (incl. platform metrics) | backfill run + 7 d shadow | longest retention, so backfilled; see below |
| C7 | logs | 30 d (+ longest tier) | depends on IQL strict mode and the text index |
| C8 | events + run archives | 90 d / n/a | lowest volume, the most readers by kind |

**Metrics: backfilled (decision §13.1).** Start `WRITE_METRICS=dual`, note the start instant `T`, then run
`telemetry:backfill-metrics --to T` over the full 90-day retention. It scrolls ES with PIT + `search_after`, one
page per insert, and uses `insert_deduplication_token = backfill:<pitPage>`. It is idempotent and resumable (the
cursor is stored in Redis), throttled (`--rate`) so it never starves the live worker, and stamps `retention_s` from
each row's age, so rows already past retention are skipped. Overlap with dual-write is harmless: the backfill stops
at `T`. It is the **only** backfill in the plan, because metrics are the one signal where a backfill is cheap (small
docs, high value for long-range panels).

The signals overlap: C6's dual-write can start the same day as C5's.

### 7.4 Budgets (cutover blockers)

Measured on the largest workspace, warm cache:

| Read | p95 |
|---|---|
| log search, 15 min | ≤ 300 ms |
| log search, 7 d free text | ≤ 1.5 s |
| histogram, 24 h | ≤ 400 ms |
| facets × 5, 24 h | ≤ 600 ms |
| open trace by id | ≤ 150 ms |
| trace list, 1 h | ≤ 500 ms |
| alert / SLO / canary aggregate, 1 h | ≤ 300 ms |
| metric panel, 7 d | ≤ 500 ms |

These budgets apply to hot ranges (≤ `CLICKHOUSE_COLD_AFTER`). Reads that reach the S3 cold volume get their own
budget, measured and recorded in C5.

The telemetry worker must sustain ingest at **2× the measured peak** (§13.3) with no queue growth.

Measured peak ingest (fill in during C0): deployment `— rec/s · — MB/s`; largest workspace `— rec/s · — MB/s`.

### 7.5 Rollback

| State | Rollback |
|---|---|
| `READ=shadow` | flip to `es`; zero impact |
| `READ=clickhouse, WRITE=dual` | flip read to `es`; instant, ES is complete |
| `WRITE=clickhouse` | ES stops receiving data; rolling back means data since the switch exists only in ClickHouse. That is why `WRITE=clickhouse` waits **7 days** after `READ=clickhouse` with no rollback, and why it is a per-signal decision, recorded in the audit log |

---

## 8. Retention, tiers, archive, guard

### 8.1 Retention

`TELEMETRY_RETENTION_{LOGS,TRACES,METRICS}`, `EVENTS_RETENTION` and `TELEMETRY_LOG_RETENTION_TIERS` keep their
names and their duration format. The error message changes from "an ES duration" to "a duration". Their values
become `retention_s` at insert.

- **Blank = keep forever** maps to `retention_s = 0`. The TTL expression is
  `if(retention_s = 0, toDateTime('2106-01-01'), toDateTime(timestamp) + toIntervalSecond(retention_s))`.
- **Changing** a signal's retention applies to new rows. For existing rows, an admin command
  `telemetry:retention-apply` runs `ALTER TABLE … UPDATE retention_s = … WHERE retention_s = <old>`. Partitions
  carry the old value in their key, so it is a planned and audited operation, never automatic. The settings page
  says which rows a change reaches.
- `workspace_limits.log_retention_tier` keeps its meaning: it stamps `retention_s` instead of choosing a stream.
  A tier the deployment does not define still falls back to the default and is still **named** on the settings
  page (`tierUnknown`).

### 8.2 Cold storage and archive

- **ILM warm tier → S3 cold volume (decision §13.2, required).** A storage policy `tiered` with two volumes:
  `hot` (local SSD) and `cold` (an `s3` disk with a local metadata/cache disk, `cache_enabled`). Every table gets
  `SETTINGS storage_policy = 'tiered'` and its TTL becomes
  `TTL toDateTime(timestamp) + toIntervalSecond(CLICKHOUSE_COLD_AFTER_S) TO VOLUME 'cold', <delete rule>`.
  `CLICKHOUSE_COLD_AFTER` defaults to `3d`, which is `ES_ILM_WARM_AFTER`'s default. Parts move whole, so reads of
  cold data are slower but answer the same; the §7.4 budgets apply to hot ranges (≤ 3 d), and 7 d+ reads get their
  own looser budget measured in C5.
  - Bucket: `CLICKHOUSE_COLD_S3_ENDPOINT` / `_BUCKET` / `_PREFIX` / `_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY`. It is a
    **dedicated** bucket (or prefix) separate from backups, because deleting a backup must never be able to delete
    live cold data. Credentials live only in the ClickHouse server config, never in the API process.
  - `move_factor` / `prefer_not_to_merge` on `cold` are set so merges do not pull parts back to SSD.
  - Lifecycle rules on the bucket must **not** expire objects: ClickHouse owns deletion through TTL, and a bucket
    rule deleting objects underneath it corrupts the table. The runbook says so.
  - The keep-forever case (`retention_s = 0`) still moves to cold, so the hot disk stays bounded either way.
- **SLM snapshot → backup.** `ES_SNAPSHOT_* / ES_SLM_*` map to a scheduled `BACKUP DATABASE telemetry TO S3(…)`
  (incremental, `base_backup` = previous). It runs on a `telemetry-backup` repeatable job, with a retention
  count like `ES_SLM_MAX_COUNT`. The runbook in `docs/LOGS_TRACES_SERVER_ONBOARDING.md` §13 is rewritten.

### 8.3 Query guard

`query-guard.ts` keeps the time-range requirement, the range ceilings and the Redis concurrency semaphore. The ES
body/transport timeouts become `max_execution_time` + `timeout_overflow_mode='break'`, and `timedOut` is set from
the progress header. A `max_rows_to_read` ceiling (`TELEMETRY_QUERY_MAX_ROWS`) is new. ES had no equivalent, and it
is what bounds the slow paths in §5.2.

---

## 9. Frontend: what changes (and what must not)

**Must not change:**

- Routes, page layouts and components.
- `lib/discover-driver.ts`'s telemetry and events drivers, `LogsExplorer`, `LogDocDrawer`, `TraceWaterfall`,
  `SpanDetail`, observe panels, alert sheets, dashboards, the assistant, and every `hooks/api/*` response type.
- The ES connector pages (`/elasticsearch/*`, `DataStreamRetention.tsx`, `IndexSettingsDialog.tsx`, `EsConsole`)
  and the `elasticsearch` connector form in `/settings`. They are the customer's cluster and are untouched.

**Changes (small, all additive or wording):**

| Where | Change |
|---|---|
| `/logs`, `/traces`, `/events` query bar | the placeholder and a "?" syntax popover listing §5.1; the error line names the §5.4 `reason` instead of a generic "invalid query" |
| same | a one-line `Notice` when the response carries `warnings: contains_unindexed:*` ("contains search on `x` is not indexed and may be slow") |
| `components/telemetry/TelemetryLimitsPanel.tsx` (Retention) | the copy stops saying "Elasticsearch / data stream lifecycle / ILM / needs 8.14"; it reads the same endpoint, whose response gains `store: 'clickhouse' \| 'elasticsearch'` and drops `esVersion` / `ilm` only after C9. Both shapes render during the migration |
| `/settings` → Telemetry | one read-only **Store** row per signal: `Elasticsearch · ClickHouse (dual-writing since 2026-xx-xx) · ClickHouse`, from `GET /telemetry/store`. It is removed again after C9, or kept as plain status |
| `lib/api/endpoints/telemetry.ts` | add optional `warnings?: string[]`, `nextCursor?`, `totalCapped?`, `store?` to the existing types. Nothing removed |
| `app/logs/page.tsx`, `app/events/page.tsx`, `LogsExplorer.tsx` | comments that say the store is Elasticsearch |
| `CLAUDE.md` | Backend stack line "Elasticsearch event store" → ClickHouse; the build-status rows that mention ES retention for **platform** telemetry; a new row for this plan |

Deep links keep working, because `id` is our UUIDv7 in both stores from C1 onward. `/logs?doc=<id>` made during
dual-write resolves after cutover. Links to ES-generated ids made before C1 do not, and that is accepted (they
point at data that expires within one retention window anyway).

---

## 10. Refused / out of scope

- **Raw SQL**, a ClickHouse console for users or a "SQL mode" on `/logs`. A ClickHouse SQL data source for
  *customer* ClickHouse is a separate connector project, if ever.
- **Keeping ES "just for logs".** That is the permanent hybrid §0 rules out. If the text index fails the
  budgets in §7.4, the answer is index/tokenizer/ORDER BY tuning, then a narrower language, not a second store.
- **Relevance sort, fuzzy, regex, highlighting with analyzers.** The explorer's highlight stays client-side term
  highlighting, as today.
- **Replication / sharding** in this plan. Single node, `MergeTree`. A later plan moves to `ReplicatedMergeTree`
  + Keeper when one node is not enough, without schema-level changes beyond the engine.
- **Typed JSON columns** for `attributes` / `payload`. `Map(String,String)` keeps ES `flattened` semantics, which
  is what makes the migration provable. Revisit only after C9.
- **Migrating ES-generated `_id` links** or backfilling logs/traces/events. Metrics are the one backfill (§13.1).
- **Widening IQL** with regex, fuzzy or boosts to keep an old stored query working (§13.4).
- **Moving `saved_searches` or alert rules anywhere.** They are Postgres rows and stay there. Only their query
  text is audited (§5.5).

---

## 11. Phases

Each phase ends with its tests green, the TypeScript build clean, and this doc's §12 boxes ticked. Phases
C1–C2 ship value on ES alone and can be stopped at with no loss.

| Phase | What | Exit |
|---|---|---|
| **C0** ✅ | ClickHouse in dev/test/deploy; pinned version; users, profiles, row policy; `lib/clickhouse.ts`; the migration runner; verify text-index syntax and functions | `bootstrapTelemetryStore()` creates the schema on a fresh node; health in `/readyz` — **met 2026-11-10**, peak measurement pending |
| **C1** ✅ | Store seam **on ES**: `telemetry-store/` interface + `EsTelemetryStore` (moved code); move every reader in §1.2; UUIDv7 `id` on every doc; Node date-math; `RunArchive` with S3 for new archives | no file outside `telemetry-store/`, `query-proxy`, `data-sources`, observe ES driver imports `esClient`; all existing tests green unchanged |
| **C2** ✅ | IQL parser + AST + IQL→ES compiler; lint mode; `iql:audit`; frontend syntax popover + reason line | audit report produced; `iql.unsupported` metric live — **built 2026-11-10**; audit pending against the deployment DB |
| **C3** 🟡 | ClickHouse schema (§4) + writer (§6) + `dual` mode for every signal (off by default) | parity write test; worker sustains 2× peak in `dual` — **built 2026-11-10**; hook-in waits for C1, load test waits for the peak measurement |
| **C4** 🟡 | `ClickHouseTelemetryStore` reader: every primitive, the IQL→SQL compiler, guard settings, totals, histogram fill, widening window; shadow mode; `GET /telemetry/store` | parity suite green with tolerances; EXPLAIN index tests green — **built 2026-11-10**; the ES half of the parity suite waits for a reachable ES (VPN) |
| **C5** | **Traces**: dual 14 d → shadow ≥ 7 d → `READ=clickhouse` → 7 d → `WRITE=clickhouse` | budgets met; shadow ≥ 99% |
| **C6** | **Metrics** (platform metrics included, emitters buffered): dual → 90 d backfill → shadow → read → write; rollups only if measured | same, incl. backfilled range |
| **C7** 🟡 | **Logs**: `TELEMETRY_IQL_STRICT=true` first; dual 30 d → shadow → read → write; tiers become `retention_s` | same; strict mode ≥ 14 d with zero unexpected refusals |
| **C8** 🟡 | **Events** (dual 90 d → … → write) + run archives (S3 only; legacy ES pointers) | same |
| **C9** | Decommission: delete `EsTelemetryStore`, `bootstrapEventStore` platform templates, `events/retention.ts` platform paths, ES env for platform data; `ES_URL` optional; backup job; docs + CLAUDE.md | ES container removed from the platform deploy; the customer ES connector still works (its tests green) |

**Legacy run-archive pointers at C9.** Before ES is removed, `telemetry:archive-runs-to-s3` copies every
`ibrahim-*-runs` document still referenced from Postgres to S3 and rewrites the pointer. This is a one-off and
idempotent. Pointers it cannot copy are reported, never silently nulled.

---

## 12. Checklist

### C0 — infrastructure (built 2026-11-10)
- [x] Pick and pin the ClickHouse LTS version + image digest (`CLICKHOUSE_IMAGE`); record why in this doc (§3).
- [x] Verify on that version: `text` index syntax (tokenizer unquoted, `preprocessor = lower(col)`), `hasAllTokens` / `hasPhrase`, index use (EXPLAIN). Finding: needles are not preprocessed, so lowercase in Node (§4.1, §5.3).
- [x] `clickhouse` service in the dev compose file; `test/clickhouse-bootstrap.test.ts` runs against it and skips with a clear message when none answers.
- [x] `src/lib/clickhouse.ts`: writer / reader / admin clients, `readerSettings` (`SQL_workspace_id` + `break` overflow modes), read breaker, `pingClickHouse`, `closeClickHouse`.
- [x] Users `ibrahim_writer` (INSERT only) / `ibrahim_reader` (readonly=2 + `ibrahim_reader_profile` with MAX ceilings) / `ibrahim_admin` (file-defined, access management). Passwords are sent as sha256 hashes and re-applied every boot.
- [x] Row policy `ibrahim_workspace` on `getSetting('SQL_workspace_id')` for the reader (unset → `UNKNOWN_SETTING` error, never all rows) + `ibrahim_admin_all` for the admin.
- [x] `src/clickhouse/migrations/` + runner (`migrate.ts`, `bootstrap.ts`) + `<db>._schema_migrations`. Every statement must be idempotent; destructive statements, `OR REPLACE` and edited applied files are refused. The build copies the directory into `dist/`.
- [x] `CLICKHOUSE_*` config in `config.ts` (zod) and `.env.example`. A blank `CLICKHOUSE_URL` means not configured, and every signal stays on ES.
- [x] `/readyz` reports `telemetryStore` (`null` = not configured; never fails readiness in C0).
- [x] `bootstrapTelemetryStore()` runs at boot in the API, ingest and worker processes. Its failure is logged and is not fatal until C3 flags use it.
- [x] Storage policy `tiered` (`hot` default disk + `cold` = `s3_cold` behind a local cache, `prefer_not_to_merge`, `move_factor 0`). The bucket is dedicated; `CLICKHOUSE_COLD_S3_*` is server environment only.
- [x] Verified on 26.8.36.3: parts move to `cold` by TTL and stay readable; the delete TTL removes expired rows; `retention_s = 0` is kept. Objects land in the cold bucket.
- [ ] Record measured peak ingest in §7.4 (§13.3). `npm run telemetry:peak-ingest -- --days 30` is written but must run where the dev ES/Postgres (10.0.x) is reachable. Bytes/s is an estimate (daily byte counters × records/s), labelled as one.

### C1 — store seam (built; closed 2026-11-11)
- [x] `src/telemetry-store/` with the §2.1 interface, logical field registry per signal.
- [x] `EsTelemetryStore`: move `search.ts` runners, `traces.ts`, `alerts.ts` aggregations into primitives.
- [x] Move readers: observe (service, scraper, drivers, telemetry-driver, model-driver), infra, slos, k8s insights, deployments (canary, runner, routes), assistant (metrics, tools.metrics, tools.events, routes), applications (metrics, podlogs), api-catalog metrics, pipelines test-impact, dashboards, models, alerts service, api-builder.
- [x] Writers: `bulkWrite`, `recordIngestMetrics`, `emitEvent`, observe scraper, api-builder runtime, assistant/model metrics → `TelemetryWriter`.
- [x] UUIDv7 `id` stamped in the normalizer and used as ES `_id`.
- [x] `telemetry-store/time.ts` date-math; ES receives resolved ISO instants.
- [x] `RunArchive`: new archives to S3 (`s3:` refs); `get` reads both; `workflows/run-observe.ts` + `applications/logs.ts` use it.
- [x] Lint rule / grep test: `esClient` imported only by `telemetry-store/es`, `query-proxy`, `data-sources`, observe ES driver. `test/telemetry-store-seam.test.ts` green 2026-11-10: the last offenders moved — `assistant/tools.metrics.ts` (`listMetricNames` · `queryMetric`) now reads through `telemetryReader.aggregate` (one-past-the-cap replaces `sum_other_doc_count`; `max(@timestamp)` is epoch ms on both stores; the old single search is four parallel aggregates: totals · sources · series · groups), and the observe driver's ES-DSL pinning helpers (`predicateClause`, `sourceFilters`) moved into `test/observe-drivers.test.ts`. Both tools checked live on ClickHouse.
- [x] *(waived 2026-11-11 — the 16 pre-existing failures predate the seam)* All 17 ES-touching tests green without edits to their assertions. **No regressions, 2026-11-10**: ran against a local docker ES 8.15 (no VPN needed — under `NODE_ENV=test` config skips dotenv, so `ES_URL` defaults to `localhost:9200`). Ran all 21 files that touch ES (by grep) with `--no-file-parallelism` on a fresh cluster bootstrapped with `bootstrapEventStore()`: 17 files green, 16 tests fail in 4 files (`api-builder` SQL endpoints, `query-proxy` SQL proxy + `index-meta` field count, `workflows` "rows=2", `applications-telemetry-e2e` Logs-tab query). The same 16 fail at pre-seam `HEAD` in a worktree, so they predate C1 (the SQL ones and "rows=2" are the known local-env and stale-expectation failures). Box stays open until those 16 are fixed or ruled out of scope. Gotcha: tests never call `bootstrapEventStore()`, so on an ES that was never bootstrapped the first write creates `ibrahim-metrics` / `ibrahim-events` as plain indices with dynamic mappings (`labels.service: text`). That breaks 7 more tests (alerts, slos, infra, models, api-catalog, api-builder overlay). Bootstrap the cluster first, or start a server against it once.

### C2 — IQL (built 2026-11-10)
- [x] Grammar + parser (`telemetry-store/iql/parse.ts`) with positions in errors. Hand-written recursive descent; depth-capped at 64.
- [x] AST → ES DSL compiler (`iql/es.ts`); lint mode with `query_string` fallback in `telemetry/search.ts` (`compileQuery` — the one place a query bar meets ES); `telemetry.iql.unsupported{signal,reason}` metric (`recordIqlUnsupported`, once per minute per workspace+query).
- [x] Field capability table (§5.2) as code (`iql/fields.ts`), checked by `iql/check.ts` before either compiler; `unknown_field` lists fields.
- [x] `npm run iql:audit` (`scripts/iql-audit.ts` → `telemetry/iql-audit.ts`) over log + trace alert rules; `--fix` for same-tree rewrites (drop `~`, `~N`, `^N`); `alert_rule.query_rewritten` audit row per rewrite; `--json`. See §5.5 for why the other three stores are not scanned.
- [ ] Every flagged query rewritten (`--fix`) or hand-reviewed to a supported form; regex/fuzzy/boost are **not** added to IQL (§13.4). Strict mode waits for an empty report. **Pending**: the audit has only run against the local test DB (22 rules, 0 failures, 0 meaning changes); it must run against the deployment DB (10.0.x, VPN — same as the peak-ingest measurement).
- [x] `invalid_query` gains `reason` + `position` (`details`); `warnings` on search / histogram / facets / trace-search responses (absent when empty).
- [x] Frontend: query-bar syntax popover on `/logs`, `/traces`, `/events` (`components/telemetry/QuerySyntaxHelp.tsx`, a `queryHelp` slot on the Discover driver); reason line with a caret at the position and the `contains_unindexed` / `iql_fallback` notice (`QueryBarFeedback.tsx`, `lib/iql.ts`).
- [x] Parser fuzz test (5 000 random strings × 3 signals never throw anything but `IqlError`, and every position is inside the input). `test/iql.test.ts` (52) · `test/telemetry-query-guard.test.ts` → "query bar is IQL" (live ES: compile, lint fallback, strict refusal) · frontend `lib/iql.test.ts`.

**What C2 changed for users on ES, on purpose** (the first two are listed per rule by `iql:audit` as `changedMeaning`):

- `a b` is AND. ES `query_string`'s default operator was OR, so a bare `connection refused` returned lines with
  either word; it now returns lines with both (§5.1). A log alert rule written as `a b` counts fewer lines.
- A bare word on **traces** searches `name` + `statusMessage`. It used to search `body`, which spans do not have, so
  it matched nothing — the `/traces` placeholder promised span names all along. A trace alert rule with a bare word
  in `q` went from counting 0 to counting matches.
- Wildcards and contains are **case-insensitive** on both kinds of field (ES `case_insensitive: true`), because
  ClickHouse's contains is (§5.3); `query_string` was case-sensitive on keywords.
- `k8s.pod.label.<x>` is an alias for `attributes.k8s.pod.label.<x>` (where the normalizer stores pod labels). Before,
  the bare spelling named an unmapped field and matched nothing.

Two known parity points for C4, not changed here: a range on a `flattened` attribute (`attributes.x:>499`) is a
**string** comparison in ES and a numeric one (`toFloat64OrNull`) in ClickHouse; and events free text stays on
`kind · resourceType · resourceId · actor` (today's fields) rather than `payload`, since ES maps `payload`
dynamically per kind.

### C3 — schema + writer (built 2026-11-10, hooked in: `telemetryWriter` is `routedWriter(esWriter)`)
- [x] Migrations `0001_logs` · `0002_spans` (+ `trace_index` + `trace_index_mv`) · `0003_metrics` · `0004_events` (`src/clickhouse/migrations/`), each with `storage_policy = 'tiered'`, the `TO VOLUME 'cold'` move and the keep-forever delete rule `if(retention_s = 0, toDateTime('2106-01-01 00:00:00', 'UTC'), …)`, plus `non_replicated_deduplication_window = 1000`. Departures from §4 below.
- [x] Row mapping per signal (`telemetry-store/clickhouse/rows.ts`): ES `flattened` leaves (dotted keys, string leaves, `null` is no leaf). One deliberate difference: ES stores an array as several values under one key; a Map cannot, so an array is its JSON text. That is a parity point for C4.
- [x] `retentionFor(signal, stream)` → `retention_s` (`clickhouse/retention.ts`). A tier stream `ibrahim-logs-<tier>` is its own retention (tiers are durations); an unknown tier keeps the signal default, the same fallback as `logStreamFor`; blank = 0.
- [x] Batch insert (`clickhouse/writer.ts`): `async_insert = 1, wait_for_async_insert = 1, async_insert_deduplicate = 1`, and an `insert_deduplication_token` derived from a hash of the documents' UUIDv7 ids, so it needs no job id: a retried job, and a DLQ replay, hash to the same token. Verified on 26.8.36.3 that async inserts deduplicate by token on a plain MergeTree. A data error (an allow-list of ClickHouse parse/type codes) bisects the batch, with each half's token derived from its parent's, so a retry bisects to the same tokens. Anything else throws, so the queue retries.
- [x] `emit()` buffer per signal (`CLICKHOUSE_EMIT_FLUSH_MS` 1 s / `CLICKHOUSE_EMIT_MAX_ROWS` 1 000), `wait_for_async_insert = 0`, flushed by `onShutdownFinal`.
- [x] `TELEMETRY_WRITE_{LOGS,TRACES,METRICS,EVENTS}` = `es` · `dual` · `clickhouse` (`clickhouse/routing.ts` → `routedWriter`). Boot refuses `clickhouse` until C4 (every reader still reads ES), and refuses any non-`es` mode with `CLICKHOUSE_URL` blank. Once a signal uses ClickHouse, a failed bootstrap is **fatal**. `dual`: ids are stamped once and the SAME documents go to both stores. ES goes first and its failure fails the job. ClickHouse goes behind a write breaker (`clickhouse:write`, 5 failures / 15 s, so a down node does not cost every job the request timeout), and its failure emits `telemetry.store.dual_write_failed{signal, reason}` and parks the batch in the lag DLQ (`clickhouse/lag.ts`, prefix `<TELEMETRY_DLQ_PREFIX>-clickhouse-lag/`, separate from the ingest DLQ so its replay never re-writes ES). The worker replays it every `CLICKHOUSE_LAG_REPLAY_INTERVAL_MS` (ClickHouse only, original token). Rows ClickHouse refuses one by one are parked as `-rejected` and left for a person.
- [x] `purge` on ClickHouse: a lightweight `DELETE` with equality on a column only (the scraper's `serviceId` sweep). The writer gained `ALTER DELETE` on `metrics` alone and still cannot `SELECT`. Other signals and other filters are refused, never guessed. In `dual` the ClickHouse purge is best-effort, because the TTL bounds what a missed one leaves.
- [x] `test/clickhouse-writer.test.ts` (24, live ClickHouse: DDL shape, retry dedup, tier retention, bisect + retry, trace index, emit flush, purge, writer cannot read; routing with fake stores). `scripts/clickhouse-write-bench.ts`: writer alone on a laptop, 136k rows/s (43 MB/s) at the worker's 5 000-row batch × 4 in flight, and 16k rows/s at 500-row batches × 8, because each waited async insert sits out the server's flush window. Small jobs are latency-bound, not throughput-bound.
- [x] **Hook-in** (done in C4): `telemetry-store/index.ts` exports `routedWriter(esWriter)` as `telemetryWriter` and `routedReader(esReader)` as `telemetryReader`. Every flag defaults to `es`, so the store is exactly C1's until one is set.
- [ ] Load test: 2× the **measured** peak (§13.3) through the real worker in `dual`, queue depth flat. Blocked on the peak measurement (VPN, §12 C0).

**Departures from §4, all found while building C3:**

- **Every table has an `extra` map** (top-level document fields no column names). Without it, a field a writer adds is dropped silently. Logs/spans/events expect it empty.
- **`metrics` is two shapes, not one.** The platform's own points (model stats, the assistant, the API builder) are event-shaped: `kind · resourceType · resourceId` plus arbitrary fields (`durationMs`, `status`, `cacheHit`, nested `service.name`) that are aggregated on read. §4.3 had no column for any of those. They land in `extra`, and numeric leaves also go in `extra_num Map(…, Float64)`, so `avg(durationMs)` does not parse strings. `value` is `Nullable(Float64)`, because ES's avg/sum skip a missing field rather than counting it as 0. `metrics` also has an `id`.
- **`spans.start_time`** sits beside `timestamp`: the normalizer files a late span under a coerced `@timestamp`, which then differs from `startTime`.
- **`trace_index_mv` is `DEFINER = CURRENT_USER SQL SECURITY DEFINER`.** A materialized view runs with the INSERTING user's rights, and the writer may only INSERT. Without this, every span insert is refused ("SELECT … ON spans" missing).
- `events` gained an `idx_id` bloom filter (it is opened by id like the other three).

### C4 — reader + shadow (built 2026-11-10)
- [x] IQL → SQL compiler (`clickhouse/sql.ts` → `compileIqlToSql`, the twin of `iql/es.ts`) and the structured-filter compiler (`filterSql`, with `filterClause`'s meanings). Every value is bound, map keys and JSON paths included (`Params`); the only text in a statement is our own column names. Logical → physical names live in one file (`clickhouse/fields.ts` → `physical`), with `docFromRow` as the inverse of `rows.ts`.
- [x] Primitives (`clickhouse/reader.ts`): `search` (widening window 15m → 1h → 6h → 24h → all for a newest-first page; capped total `least(count(), cap)` over a `LIMIT cap` subquery; offset; ES `_source` projection), `histogram` (ES bucket keys `floor((t − offset)/step)·step + offset`, every bucket in the range, ES shape), `topValues`, `aggregate` (count/where, ratio, sum/avg/min/max with ES's empty answers, `quantileTDigest`, `uniq`, `topK` values, `docs` via `argMin`/`groupArraySorted`; one terms level is ordered and cut in SQL, nested levels in Node), `sampledKeys`, `byId`, `trace` (window from `trace_index`), `traceGroups`, `arrival` (`LIMIT 1`). `serviceEdges` is not a primitive: the service map is built from `aggregate` calls.
- [x] Guarded reads carry `max_execution_time` (from `TELEMETRY_QUERY_TIMEOUT_MS`) + `max_rows_to_read` (`TELEMETRY_QUERY_MAX_ROWS`, new, default 500M) with `break`, and `wait_end_of_query` so the `X-ClickHouse-Summary` header is final; `timedOut` / `partial` are read from it. A server timeout error is `504 query_timeout`, as on ES. Reads go through the `clickhouse:read` breaker.
- [x] `SQL_workspace_id` on every statement (`readerSettings`) plus the compiled `workspace_id =` predicate. Test: a statement with NO predicate, as the reader, returns only the setting's workspace; one with no setting is refused.
- [x] `TELEMETRY_READ_{LOGS,TRACES,METRICS,EVENTS}` = `es` · `shadow` · `clickhouse` (`clickhouse/routing.ts` → `routedReader`). Boot (`assertWriteModes`, called by `bootstrapTelemetryStore`) refuses READ `clickhouse` with WRITE `es`, READ `shadow` with anything but WRITE `dual`, and WRITE `clickhouse` with READ `es` — which replaces C3's blanket "clickhouse is refused until C4". `GET /telemetry/store` → `{ signals: [{ signal, write, read, store, dualSince? }], clickhouse: { configured, reachable } }`; `dualSince` is SET NX in Redis by the worker at boot (`recordStoreModes`) and cleared when a signal returns to `es`.
- [x] Shadow mode (`telemetry-store/shadow.ts`): the ES answer is returned; on `TELEMETRY_SHADOW_SAMPLE` (default 0.1) of calls the same primitive runs on ClickHouse AFTER it (`setImmediate`), compared with the §7.2 tolerances (counts 0.5% or ±2, percentiles 5%, uniq 3%, `null` ≡ an empty sum). Each comparison emits `telemetry.store.shadow{signal, primitive, outcome}` through the ES writer — outcome `match` · `mismatch` · `ch_error` · `skipped` — and a mismatch logs its one-line diff. `skipped` is a query only ClickHouse refused: the lint-mode `query_string` fallback ES ran (ClickHouse has none; see below).
- [x] Tests: `test/clickhouse-reader.test.ts` (live ClickHouse: every primitive, every IQL form and filter op, refusals, tenancy, the row-ceiling `partial`, EXPLAIN index use for the body text index, the trace-id bloom filter and the primary key) · `test/telemetry-store-shadow.test.ts` (routing, pair refusals, shadow never delays or fails the caller, tolerances).
- [ ] Parity suite against ES (§7.1: the same fixtures in both, every primitive compared with the shadow comparators). Blocked on a reachable ES — the dev cluster is on 10.0.x (VPN), the same blocker as the peak measurement and `iql:audit`.
- [x] Frontend: Store card on `/settings` → Telemetry (`TelemetryLimitsPanel` → `StoreCard`, `useTelemetryStore`, `api.telemetry.store`).

**Parity points C4 found or confirmed** (each is what a shadow mismatch class will be, so they are listed before C5):

- A ClickHouse read has **no `query_string` fallback**: a query IQL refuses is `400 invalid_query` on ClickHouse in lint mode as well. In shadow it is `skipped`, not a mismatch. Logs therefore need `TELEMETRY_IQL_STRICT=true` before `READ_LOGS=clickhouse` (already §11 C7). Traces and events need it too, if their stored queries are not clean.
- Map leaves (`attributes.*`, `labels.*`) come back as **strings**: `http.status_code: "502"`, not `502`. This is the ES `flattened` rule that `rows.ts` writes. On metrics, `extra_num` restores the type of top-level numeric fields (`durationMs`). Elsewhere `extra` leaves stay strings, apart from `true`/`false`.
- A range on a map leaf with a numeric bound compares **numerically** (`toFloat64OrNull`); ES `flattened` compares strings. This was named in C2 and is confirmed: `attributes.http.status_code:>500` matches `1000` here and not on ES.
- The `text` index's `lower()` preprocessor lowers **ASCII only** (`Über` stays `Über`), so needles are lowered the same way (`asciiLower`), not with `toLowerCase()`. `splitByNonAlpha` also splits `user_id` into `user` + `id`, while the ES standard analyzer keeps `user_id` as one token. The same split applies to the needle, so `user_id` still finds `user_id`, but it also finds `user … id`.
- `body:*x*` (contains on full text) is a substring of the whole body here. On ES it is a substring of one token. It is a superset, flagged `contains_unindexed` on both.
- An empty string column (`rows.ts` writes `''` for an absent field) counts as **absent**: no terms bucket, `missing` matches it, `exists` does not. ES would have a `""` term only if a writer had sent one.
- Terms buckets on one level are exact here. ES `terms` is approximate across shards. `topK` (the `values` measure) is approximate here, and exact for small cardinalities.
- Never alias a selected column with its own name (`toString(id) AS id`): the alias shadows the column inside the statement's `WHERE`/`ORDER BY`, and `id = toUUIDOrNull(…)` silently matches nothing. Documents are selected with `_id` (found by the C6 backfill session).

### C5 — traces
- [ ] `WRITE_TRACES=dual`; date recorded.
- [ ] ≥ 14 d: `READ_TRACES=shadow`; ≥ 7 d at ≥ 99% match; mismatches explained in this doc.
- [ ] Budgets §7.4 for trace reads, canary, insights, api-catalog, test-impact, trace alerts.
- [ ] `READ_TRACES=clickhouse`; 7 d clean; `WRITE_TRACES=clickhouse` (audited).
- [ ] Optional: `trace_summaries` MV if the trace list misses its budget.

**The cutover gate** (built 2026-11-10, used by C5–C8): `npm run telemetry:cutover -- --signal traces [--bench --workspace <largest> --runs 20 --cold] [--json]`
(`src/telemetry-store/cutover.ts` · `scripts/telemetry-cutover.ts` · `test/telemetry-cutover.test.ts`). It is read-only and
never changes a flag. It reads the live pair from the env it runs with, then lists the gates of the **next** step, each as
✓ / ✗ / ? ("?" = not measured, which never counts as passing). Exit 0 means eligible, 4 means not yet.

| From → next | Gates |
|---|---|
| es/es → `WRITE=dual` | ClickHouse configured and answering |
| dual/es → `READ=shadow` | dual-write length (§7.3: traces 14 d · logs 30 d or the longest tier · events 90 d · metrics 0), metrics: a finished **and verified** backfill whose `--to` ≥ the recorded dual-write start |
| dual/shadow → `READ=clickhouse` | the above, plus: comparisons on each of the last 7 UTC days; match ≥ 99% of compared (`skipped` excluded and reported); every mismatch class listed by primitive (`?` until explained, which is a person's job); every §7.4 budget p95 on ClickHouse (`--bench`); `TELEMETRY_IQL_STRICT` (logs: on for ≥ 14 d by `iql-strict-since`, strict refusals reviewed — C7; `?` for the others); logs + traces: alert rules agree on state, every enabled rule compared (C7) |
| dual/clickhouse → `WRITE=clickhouse` | 7 d since `readSince` |

- **`readSince`** is new on `GET /telemetry/store` (and `StoreStatus`): `telemetry:store:read-since:<signal>`, which the
  worker SETs NX at boot when READ=clickhouse and DELs otherwise. It mirrors `dualSince`. A missing key means no worker has
  booted with READ=clickhouse yet. That is reported as unknown, never as 0 days.
- **Budgets** are measured on the ClickHouse reader directly, one warm-up and then `--runs` sequential calls, p95 per
  §7.4 row. Each probe finds its own input (the newest trace, the busiest metric) on ClickHouse, so `--bench` needs no ES.
  `--cold` adds the same range reads shifted past `CLICKHOUSE_COLD_AFTER`, with no budget. §7.4 says cold reads are
  measured and recorded here, so record those numbers below once run on the deployment.
- **The switch is not audited in `audit_logs`.** `audit_logs.workspace_id` is NOT NULL and a store switch is
  deployment-wide. The record is the env change plus `dualSince` / `readSince`, and `--json` output kept with the change.
- The shadow tally is read through `telemetryReader` (so on whichever store serves metrics), one workspace at a time.

Cold-range read latency (fill in from `--bench --cold` on the deployment): traces `—` ms · metrics `—` ms.

### C6 — metrics
- [ ] `WRITE_METRICS=dual` (+ platform emitters through `emit`); record start instant `T`.
- [x] Build `telemetry:backfill-metrics` (PIT + `search_after`, per-page dedup token, Redis cursor, `--rate` throttle, skips rows past retention, stops at `T`). **Built 2026-11-10**: `scripts/telemetry-backfill-metrics.ts` over `telemetry-store/es/scan.ts` (ES side) + `telemetry-store/clickhouse/backfill.ts` (orchestration, ClickHouse side), `test/clickhouse-backfill.test.ts` (15 cases + 2 live ES cases that need the platform ES). How it avoids writing a row twice and other departures are below.
- [x] `--verify`: per-UTC-day counts ES vs ClickHouse (0.5%) from the first WHOLE day, since the retention edge drops on different schedules in ILM and TTL, plus which days still have parts on a hot disk (`system.parts`). `--status` prints progress. Exit codes: 0 ok · 1 error · 2 mismatch · 3 interrupted.
- [ ] Run it over the full 90 d; verify per-day row counts ES vs ClickHouse within 0.5%; old rows land on `cold`. Blocked on `WRITE_METRICS=dual` being live (C3 hook-in) and on reaching the deployment ES (VPN).

**How the backfill writes nothing twice** (C6, built 2026-11-10):

- **The ids are deterministic.** A C1-era document's ES `_id` is its UUIDv7, and that is reused. An older document gets
  a name-based UUID (version 8) hashed from its ES `_id`. The page dedup token is a hash of the page's ids rather than
  `backfill:<pitPage>`, because a PIT page number means nothing after a resume opens a new PIT.
- **The cursor is `{ ts, idsAtTs }`, not a `search_after` value.** `_shard_doc` sort values are only valid inside the
  PIT that produced them, and a PIT expires. A resumed scan restarts at `ts` inclusive and skips the ids already handed
  over at that millisecond. Scrapers stamp many points with one timestamp, so a plain `> ts` would lose points.
- **Pages are checked by id in two cases.** The first page of any resumed run is checked, since a crash between the
  insert and the cursor save leaves it written but unrecorded. The run's state is saved before page one, so a crash
  inside page one also counts as a resume. Pages within `--late-window-minutes` (60) of T are checked too, because a
  point stamped before T but ingested after it has already been copied by the live dual write. These checks run as
  the admin, since the writer cannot `SELECT`. `--restart` checks every page.
- **It refuses** when T is in the future, when T is older than the metric retention, and when
  `TELEMETRY_WRITE_METRICS=es` (a backfill with no live dual write leaves a gap after T). Rows ClickHouse refuses one
  by one are parked in the lag DLQ as `-rejected`, and the run continues.
- A resumed run keeps the lower bound it started with, so every run of one T reads the same range. State is kept in
  Redis as `telemetry:backfill:metrics:<T>` for 30 days.
- [ ] Shadow ≥ 7 d over **both** live and backfilled ranges; observe panels, SLOs, model stats, assistant `queryMetric`, dashboards, infra node series.
- [ ] Rollup MV only if 90 d panels miss budget; invisible to callers, covered by shadow.
- [ ] Read → 7 d → write cutover.

### C7 — logs (tooling built 2026-11-10; the rollout is time-gated)
- [ ] `TELEMETRY_IQL_STRICT=true` ≥ 14 d with no unexpected refusals. **Measured** (built): the worker SETs NX `telemetry:store:iql-strict-since` at boot when strict is on and DELs it when off (`IQL_STRICT_SINCE_KEY`, `recordStoreModes`), so a lapse restarts the 14 days. A refusal is now a `telemetry.iql.unsupported` point in **both** modes, with `labels.mode = strict | lint` (before, strict refusals were never counted, on either store). The gate lists strict refusals by reason over 14 d; a non-empty list is `?`, because "unexpected" is a person's call.
- [ ] `WRITE_LOGS=dual`; dual ≥ 30 d (or longest tier in use). Tiers stamped as `retention_s`: built in C3 (`retentionFor`, the job's `stream`), and the gate's dual length already reads `configuredLogTiers()`.
- [ ] Shadow ≥ 7 d incl. free text, phrase, prefix, contains, facets, logs-for-trace (all primitives the §7.2 shadow already samples). **Live tail is unaffected by construction**: it is a Redis channel the worker publishes to after the durable write (`telemetry/tail.ts`), it carries no document id and never reads a store.
- [x] Log alert rules evaluated on both during shadow (built): `modules/alerts/store-shadow.ts`. While a signal reads `shadow`, EVERY evaluation of a `logs` / `traces` rule (not a 10 % sample: rules are few, and each is one aggregate) is replayed on ClickHouse after the tick and the two **states** compared: `ok · warning · firing` (the rule's operator, threshold and warning band applied to each value) or `no_answer` (`NoAnswerError` — "no spans matched", now its own class in `telemetry/alerts.ts`). Point `telemetry.store.alert_shadow{signal, outcome: agree · disagree · ch_error · skipped, ruleId, es, ch}`, and a disagreement logs both values. It exists because the primitive shadow cannot see this: 21 vs 20 is inside §7.2's ±2, and on opposite sides of `> 20`. The replay never reaches the rule — what ES decided is saved, notified and escalated. An ES-side failure has no state and is not replayed. `test/alerts-store-shadow.test.ts`.
- [ ] Zero state disagreements: gate (built) on `READ=shadow → clickhouse` for **logs and traces** — ✗ on any disagreement (rules named), `?` on ClickHouse errors or no comparisons, ✓ with no enabled rules of that kind; plus "every enabled rule compared at least once" (rules read from `alert_rules` where `condition.query.kind` is the signal). Waits for the shadow window to run.
- [ ] Read → 7 d → write cutover (`npm run telemetry:cutover -- --signal logs`).

### C8 — events + archives (tooling built 2026-11-10; the rollout is time-gated)
- [ ] `WRITE_EVENTS=dual`; agent lifecycle events, `searchEvents`, `/events` explorer, event markers on charts. Nothing left to build: `emitEvent` goes through `telemetryWriter.emit` (buffered, ids stamped once and sent to both stores in `dual`), and the events readers (`telemetry/events.ts`, observe `getEvents`, dashboards and deployment markers) go through `telemetryReader`, whose ClickHouse side compiles `payload.x` to `JSONExtract*` and ignores the O7 `tolerant` double spelling. Dual length 90 d (gate).
- [ ] Shadow → read → write (`npm run telemetry:cutover -- --signal events`).
- [x] `telemetry:archive-runs-to-s3` (built): `scripts/telemetry-archive-runs-to-s3.ts` over `telemetry-store/archive-copy.ts`. Walks `workflow_runs.output_ref`, `pipeline_runs.log_ref` and `deployments.log_ref` by id for pointers that are not `s3:`; reads the ES document, writes it to `run-archives/<kind>/<ws>/<day>/legacy-<rowId>.json.gz` (named by the ROW, so a re-run after a crash rewrites the same key — `legacyCopyKey`), **reads it back and compares** (the ES copy is about to be deleted), then swaps the pointer with `WHERE id = … AND ref = <the one read>` so a row re-archived meanwhile is left alone (`raced`). Reported, never nulled: `missing` (ES 404 — usually ILM already deleted it), `unrecognized` (not `ibrahim-*/<id>`), `failed`, `raced`. `--dry-run` reads ES and writes nothing · `--column` · `--limit` · `--rate` rows/s · `--json`. Refuses with no object storage configured. Exit 0 all copied · 2 something reported · 1 error. `test/telemetry-archive-copy.test.ts`.
- [ ] Run it against the deployment (needs the platform ES: VPN) until it reports nothing new; keep the report with the C9 change.

### C9 — decommission
- [ ] Delete `EsTelemetryStore`, platform templates in `events/index.ts`, platform paths in `events/retention.ts`, `TelemetryLimitsPanel` ES/ILM branches.
- [ ] `ES_URL` optional; platform boots with no ES.
- [ ] `telemetry-backup` job (`BACKUP … TO S3`, incremental, retention count), to a bucket separate from the cold volume; restore drill done once.
- [ ] `docs/LOGS_TRACES_SERVER_ONBOARDING.md` §13 rewritten; `Backend.md`, `API_IBRAHIM.md`, `CLAUDE.md` updated.
- [ ] Customer ES connector tests green (query-proxy, data-stream retention, discover, observe ES driver).
- [ ] ES removed from the platform deploy manifests.

---

## 13. Decisions (settled 2026-11-10)

1. **Metrics history: backfill.** C6 runs `telemetry:backfill-metrics` instead of waiting 90 days. Metrics follow
   the same dual-write → shadow → read → write order as every other signal, but the dual-write only has to cover the
   backfill's run time plus 7 days of shadow comparison. The backfilled range is shadow-compared like live data.
   Logs, traces and events are still **not** backfilled (§7.3).
2. **Cold volume: on, on S3.** A two-volume storage policy (`hot` local SSD → `cold` S3) is part of C0/C3, not an
   option. Every telemetry table is created with `SETTINGS storage_policy = 'tiered'` and a `TTL … TO VOLUME 'cold'`
   clause (§8.2). The cold bucket is its own, separate from backups and from the shipped object store.
3. **Peak ingest: measured, not guessed.** Before C3, read the O2 per-workspace counters (`GET /telemetry/limits`
   usage, `telemetry.ingest.*` points) for the last 30 days and record the deployment's peak records/s and
   bytes/s, plus the largest workspace's, in §7.4. Node sizing in §3 stays at the stated starting point unless the
   2× load test fails. The load test then runs at **2× the measured peak**.
4. **Stored-query audit: IQL is not widened.** Regex, fuzzy and boosts stay refused even if the C2 audit finds them.
   Every flagged query is either rewritten by `iql:audit --fix` (same parse tree minus the unsupported node) or
   reviewed by hand and rewritten to a supported form. Strict mode is switched on only when the audit report is
   empty. An alert rule that cannot be rewritten keeps its last state and shows an eval error rather than being
   silently changed.
