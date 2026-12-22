# Querying Across Sources — Federation, DuckDB, Iceberg

Reference for one question: **how does a chart join data that lives in two different places?**
A Postgres table against an Elasticsearch index. An uploaded CSV against a production
database. A Parquet file on S3 against a Google Sheet.

This is an architecture note, not a plan. It states where the platform is, the three tiers
that answer the question, what each tier costs, and the decision rule for picking one. It
is deliberately opinionated about what *not* to build, in the manner of `PLAN_12_IMPLT.md` §2.

> **Status — Tier B shipped.** `analytics/duck.ts` (the DuckDB broker) and
> `analytics/federate.ts` (the splitter) replaced `rows.ts`; §2 below describes the
> platform as it was when the choice was made, §7 what was actually built and why it
> differs where it differs. Tier C is not started and §4's verdict on it stands.

---

## 1. The layer map

The words in this space get used interchangeably and they are not interchangeable. Four
distinct layers, and every product name belongs to exactly one of them:

| Layer | What it does | Examples |
|---|---|---|
| **Query engine** | Runs SQL. Joins, aggregates, windows. | DuckDB · Trino · Spark · ClickHouse · Postgres |
| **Table format** | Metadata over a pile of files: schema, snapshots, partitions, ACID commits | **Iceberg** · Delta Lake · Hudi |
| **File format** | The actual bytes on disk | **Parquet** · ORC · Avro · CSV |
| **Storage** | Where bytes live | S3 · R2 · MinIO · local disk |

**Iceberg and DuckDB are not alternatives.** Iceberg is layer 2, DuckDB is layer 1, and
DuckDB *reads* Iceberg. Choosing Iceberg does not answer "what runs the query"; choosing
DuckDB does not answer "how are the files organized". A "data lake" is layers 2–4 with no
engine at all — files plus metadata, inert until something queries them.

### What Iceberg actually buys

A directory of Parquet files is already queryable. Iceberg adds the things a *table* has
that a *directory* does not:

- **ACID commits** — a writer swaps one metadata pointer, so a reader never sees a
  half-written table.
- **Snapshots and time travel** — query the table as of last Tuesday; roll back a bad load.
- **Schema evolution by column ID** — rename or drop a column with no file rewrite. Parquet
  alone cannot rename, because the name *is* the identity.
- **Hidden partitioning** — the engine prunes by date without the query naming a partition
  column.
- **Concurrent writers** — optimistic concurrency on the metadata tree.

It also *requires* a catalog (REST, Glue, Nessie, Polaris) to answer "where is the current
metadata", which is a service to run and a thing to back up.

If there is one writer, no updates, no deletes and no history requirement, Iceberg buys
nothing over plain Parquet.

### What DuckDB actually buys

An embedded, vectorized, columnar OLAP engine. In-process library, no server, no cluster —
SQLite's deployment model with a column store and a real optimizer.

- Full SQL: joins, window functions, CTEs, `percentile_cont`, `date_trunc`.
- Reads Parquet, CSV and JSON directly off disk or S3 with no load step.
- Spills to disk past its memory limit rather than failing.
- Extensions for `iceberg`, `delta`, `httpfs`, `postgres_scanner`, `mysql_scanner`.
- Ceiling is **one machine**. A large machine goes a very long way, but it is one.

---

## 2. Where the platform is today

Analytics reads all funnel through one entry point, `analytics/execute.ts` →
`runAnalyticsQuery`. A query is planned once (`plan.ts`, resolving every field name against
the D0 semantic layer and applying D5 policies), then dispatched to one of **three
compilers** based on the dataset's source kind:

| Dataset source | Compiler | Where aggregation happens |
|---|---|---|
| `connection` → postgres/mysql | `analytics/sql.ts` | in the customer database, via `query-proxy` |
| `connection` → elasticsearch | `analytics/es.ts` | in Elasticsearch, as aggregations |
| `file` · `object_storage` · `google_drive` | `analytics/rows.ts` | **in this process**, over materialized rows |

Joins today work in exactly one case: both datasets on the **same** connection, compiled
into one `FROM … LEFT JOIN (subquery)` statement by `sql.ts`. Everything else refuses,
explicitly and by name:

- `execute.ts` → `loadJoinQueries` throws `cross_source_join` — *"joins must stay inside
  one source"*.
- `rows.ts` throws `join_unsupported` — *"a join needs both sides to live in one database"*.
- `es.ts` refuses joins outright, because Elasticsearch has none.

`rows.ts` also refuses **calculated expressions**, for a stated reason worth repeating:
evaluating SQL expressions over JavaScript objects would mean writing a second expression
engine whose answers differ from the database's. That refusal is correct, and it is also
the ceiling on every non-connection dataset.

Two facts matter for anything built next:

1. **`dataset_joins` already stores a `targetDatasetId` with no same-source constraint.**
   The refusal lives in `execute.ts` at run time, not in the schema. Federation therefore
   needs **no migration** — it needs the refusal replaced with an implementation.
2. **Row ceilings refuse rather than truncate** (`DATASET_FILE_MAX_ROWS`, default 500,000).
   A chart drawn from the first N rows is a wrong answer, not a partial one. Every tier
   below must keep that rule.

---

## 3. The three tiers

A cross-source join has to execute *somewhere*. There are only three somewheres, and the
tiers are those three, in order of what they cost to operate.

### Tier A — Federation in this process

Split a multi-source plan into per-source **subplans**, push each down to the engine that
already knows how to aggregate it, and join the results in the broker.

```
plan.ts        one AnalyticsQuery
   ↓ split by source
subplan A → sql.ts  → query-proxy → Postgres   ──┐
subplan B → es.ts   → query-proxy → ES         ──┤→ broker joins → final agg → rows
subplan C → rows.ts → uploaded Parquet         ──┘
```

**Pushdown is the whole game.** Each subplan carries down every filter it can, projects only
the join keys and the columns actually used, and pre-aggregates wherever the join grain
allows. What crosses the wire is a result set, not a table.

**What to build**

- `analytics/federate.ts` — the splitter and the broker.
- `plan.ts`: tag each resolved field with its dataset → source, and emit `subplans[]` when
  more than one source appears.
- `execute.ts`: replace the `cross_source_join` throw with a dispatch into the federator;
  keep the single-source path exactly as it is.
- A **materialization ceiling per side** — reuse `DATASET_FILE_MAX_ROWS`. Refuse past it.
- Extend `rows.ts` with hash join + the final aggregation pass.

**What it costs**: RAM, and a growing hand-written engine. The join, the null semantics and
the aggregation all become code you maintain and that must match Postgres's answers.

**Verdict**: correct as an interface, unsatisfying as an implementation — which is what
Tier B fixes.

### Tier B — DuckDB as the broker

Same architecture as Tier A. Different broker: DuckDB replaces `rows.ts` as the local
execution engine.

| `rows.ts` today | with DuckDB |
|---|---|
| joins refused | joins, including cross-source |
| calculated expressions refused | real SQL expressions |
| percentile / median hand-implemented | native `percentile_cont` |
| memory ceiling → hard refusal | spills to disk; ceiling far higher |
| Parquet through `hyparquet` in JS | native reader, an order of magnitude faster |
| — | Iceberg and Delta readable via extension |

The semantics argument is the strong one. `sql.ts` targets a PostgreSQL dialect, and
`rows.ts` hand-matched its behaviour: three-valued NULL logic, `date_trunc` buckets with
Monday weeks, `percentile_cont` interpolation, case-sensitive `LIKE`, `SUM` of nothing is
`NULL`. DuckDB's dialect is PostgreSQL-shaped, so those semantics stop being a thing that is
re-implemented and start being a thing that is inherited — and stay matched as the surface
grows.

**What DuckDB must not do**

- **Never sit in front of `query-proxy`.** Connection-backed datasets keep pushing down.
  Routing them through DuckDB would pull whole tables over the wire and discard the
  read-only transaction, the `statement_timeout` and the LIMIT wrap that make `query-proxy`
  safe to point at a customer database.
- **No `postgres_scanner` / `mysql_scanner`.** Same reason, plus it would be a second code
  path reaching a customer's database — which `PLAN_12_IMPLT.md` §2 refuses on principle.
- DuckDB is the **broker only**: files, object storage, Drive, and joining subplan results
  the platform fetched itself.

**Security — the constraint that shapes the implementation.** DuckDB can read local files
and, with `httpfs`, arbitrary URLs. The shipped object-storage rule is that a caller names a
bucket and a key and *never a host*; a DuckDB instance where any caller-supplied string
reaches `read_parquet()` breaks that rule and turns an analytics query into local file read
and SSRF. Therefore:

- SQL is **compiled from the plan**, exactly as `sql.ts` compiles it. No caller string is
  ever concatenated into a statement.
- `SET enable_external_access = false`. No `httpfs`. No `INSTALL` or `LOAD` at run time —
  extensions are baked into the image.
- Data enters as **registered Arrow or temp tables** the platform fetched through the
  existing readers, never as a path or URL inside SQL.

**Operational cost**

- Native addon (`@duckdb/node-api`), ~50–100 MB, architecture-specific container images.
- A large join competes with the Fastify event loop. Run it in the BullMQ worker, or bound
  it hard: concurrency limit, `SET memory_limit`, `SET threads`. A dashboard panel must not
  be able to OOM the API.

**What to build**

- `analytics/duck.ts` — the fourth compiler, replacing `executeOverRows`.
- Dispatch in `execute.ts` where `rows.ts` is chosen today.
- Pooled DuckDB instances with per-query memory and thread limits, in the worker process.
- Keep the row ceiling as a materialization bound per side; refuse past it.
- Delete `rows.ts` once `analytics-plan` and `dataset-files` tests pass against DuckDB —
  its refusals become answers, and the tests are the proof they are the *same* answers.

No migration. `dataset_joins` already exists and already permits a cross-source target.

### Tier C — An Iceberg lake

Not federation. This is ELT: copy the sources into tables the platform owns, and query
those instead.

```
Postgres ─┐
MySQL    ─┤ workflow (schedule / CDC) → Parquet + Iceberg metadata on S3 → engine
ES       ─┘                                        ↑ catalog (REST / Glue / Nessie)
```

**When it is the answer**: a side is too big to materialize into one process; queries must
not load production databases; history is needed (last quarter's numbers as they were, not
as the source has since been edited); schemas drift over years; many concurrent readers.

**What it costs**: an ingestion pipeline per source, a catalog service, compaction and
snapshot-expiry jobs, and freshness measured in minutes-to-hours instead of live. It also
does not remove the engine question — DuckDB still reads Iceberg at moderate scale, and
Trino or Spark only becomes necessary once one node cannot scan it.

**What already exists here**: the workflow engine (schedules, retries, DataRef spill to
object storage), S3-compatible storage, and `object_storage` as a dataset source kind. A
lake table is, from the dataset's point of view, an `object_storage` source that a workflow
writes. Iceberg proper would be a new source kind and a catalog dependency.

---

## 4. Recommendation

**Decide on one question: does a user need to join across two sources?**

- **No** → build nothing. `rows.ts` refusing honestly is a correct product. DuckDB is a
  native dependency purchased for nothing.
- **Yes** → build **Tier B directly**. Tier A is Tier B with a worse broker; doing A first
  means writing a join engine that B deletes. The only reason to do A alone is if a native
  dependency is genuinely unacceptable in the deployment.
- **Iceberg** → not yet, and possibly never. It answers a problem the platform does not
  have: nothing in Ibrahim *writes* analytical tables, and `object_storage` datasets are
  read-only files somebody dropped. Revisit when a workflow starts producing tables that
  need history and concurrent writers.

Order: **DuckDB first, Iceberg later or never.**

---

## 5. What to refuse

In the spirit of `PLAN_12_IMPLT.md` §2 — decisions already made, recorded so they are not
re-litigated:

- **No second path to a customer database.** `query-proxy` is the only one. No
  `postgres_scanner`, no direct driver in the analytics module.
- **No approximation.** A join whose sides were truncated to fit memory returns wrong
  numbers that look right. Refuse with the reason, as `rows.ts` and `es.ts` already do.
- **No caller string reaching the engine.** The planner resolves every field name; a request
  carries values, never structure (D3's rule) — and never a path, host or SQL fragment.
- **No Trino / Spark cluster** until a real query fails on a single node. Both are a
  standing operational commitment for a capacity nobody has yet demonstrated needing.
- **No new query language.** Everything remains an `AnalyticsQuery` planned by `plan.ts`, so
  D5 row and column policies, the result cache and the execution log apply unchanged to
  whatever executes it.

---

## 6. Build checklist

**Tier B (DuckDB broker) — no migration**

- [x] `analytics/duck.ts`: plan → DuckDB SQL, compiled from the plan only
- [x] One bounded instance per process (not a worker pool — see §7); `memory_limit`,
      `threads`, a concurrency gate, a per-query interrupt on timeout
- [x] `enable_external_access = false` + `lock_configuration = true` at startup; no
      extension autoload/autoinstall; nothing loaded at run time
- [x] Data in as per-connection TEMP tables through the appender, typed per column
- [x] Splitting happens in `federate.ts` over the plan, not in `plan.ts` (see §7)
- [x] `execute.ts`: `cross_source_join` refusal replaced with `needsBroker` dispatch
- [x] Per-side materialization ceiling (`DATASET_FILE_MAX_ROWS`; 10k for an ES side);
      refused past it as `side_too_large`
- [x] `rows.ts` suite ported to `test/analytics-duck.test.ts`, identical answers asserted;
      `rows.ts` deleted
- [x] Frontend: `components/analytics/DatasetJoinsPanel.tsx` on `/datasets/[id]` → Fields;
      an inline refusal notice in the query explorer

**Tier C (Iceberg) — only after Tier B is in production**

- [ ] Catalog choice and deployment (REST / Nessie / Glue)
- [ ] A workflow action that writes an Iceberg table from a source
- [ ] `iceberg` source kind on `datasets.source` (the union is jsonb — additive)
- [ ] Compaction and snapshot-expiry schedules
- [ ] Freshness surfaced in the UI: a lake dataset is *as of* a time, and must say so

---

## 7. What was built (Tier B, as shipped)

Recorded where it departs from §3 so the departures are decisions, not drift.

- **One instance, in the API process, bounded — not a worker pool.** §3 offered "the
  BullMQ worker, or bound it hard". A worker would have meant carrying every result set
  back over Redis for a synchronous panel render. Bound it is: `ANALYTICS_DUCKDB_MEMORY_MB`
  (spills to `ANALYTICS_DUCKDB_TEMP_DIR`, default the OS temp dir), `ANALYTICS_DUCKDB_THREADS`,
  `ANALYTICS_DUCKDB_CONCURRENCY` (a gate in front of the instance; the rest wait in order)
  and `ANALYTICS_DUCKDB_TIMEOUT_MS` (a `connection.interrupt()`, surfaced as `broker_timeout`).
- **Lockdown is two statements, not two create options.** DuckDB refuses
  `enable_external_access=false` together with `temp_directory` at create time, so the
  instance is created with the temp dir and then the first connection runs
  `SET enable_external_access = false; SET lock_configuration = true`. Both are global
  options; after the lock no connection can turn access back on. A test asserts both the
  refusal to read a path and the refusal to unlock.
- **The split lives in `federate.ts`, not `plan.ts`.** The planner already resolves every
  field to a table alias (`_ds` or `_jN`); a side IS a dataset, so the splitter reads the
  plan's joins rather than the planner emitting a second structure. `needsBroker` is the
  one rule: a non-connection primary, any join off Elasticsearch, or any join target that
  is not on the primary's own connection.
- **Pushdown is the primary's filters and time range** (`compileSideSql`): everything that
  names only the primary's own columns travels down as a bound `WHERE` over the dataset's
  subquery; a filter that reaches into a join alias stays in the broker. A join target is
  read as its query says. Connection sides come out through `query-proxy`'s stream path,
  which gained bound `params` for it — the `execute` path caps at 10k rows and a side may
  legitimately be larger. Elasticsearch sides cannot page past 10k without a scroll, so
  that is their ceiling, and `hits.total` decides the refusal.
- **Rows go in through the appender as TEMP tables**, typed by the whole column (the
  `datasets/files` rule restated for driver rows): DOUBLE, BOOLEAN, TIMESTAMP or VARCHAR.
  Filter values are bent to the column's type, never the column to the value, and join
  keys of differing types are cast on one side — which is what keeps DuckDB from raising a
  conversion error over a comparison the old executor would have answered.
- **Output matches the SQL path**: `date_trunc` cast back to TIMESTAMP and serialized as an
  ISO instant, BIGINT to a JS number when safe, DECIMAL to a double, `NULLS LAST` in both
  directions, one row past the limit fetched so `truncated` is an observation.
- **Not done, deliberately:** `plan.ts` is untouched; the D5 policy of a JOIN TARGET is not
  applied (the same-source path never applied it either — a join reads the target's query
  as its author wrote it); no per-side result cache beyond the shipped file parse cache.
