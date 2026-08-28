# PLAN_7 — Implementation Plan (Telemetry Platform: logs · traces · host metrics from our own agent)

> **Source of vision:** [PLAN_7.md](./PLAN_7.md)
> **Backend:** `../../backend-service/ibrahim-service` — spec `Backend.md`, plans `PLAN.md` + `plans/00..17`, API `API_IBRAHIM.md`
> **Related:** [PLAN_2_IMPLT.md](./PLAN_2_IMPLT.md) (the agent + command channel this plan extends), [PLAN_5_IMPLT.md](./PLAN_5_IMPLT.md) (k8s), [PLAN_6_IMPLT.md](./PLAN_6_IMPLT.md) (applications)
> **Tenancy backlog:** [MULTI_TENANT.md](./MULTI_TENANT.md) — every isolation, quota and billing item this plan deliberately defers
> **Status:** **T0–T6 shipped.** PLAN_7 v1 is complete.
>
> PLAN_7 as written is a from-scratch observability SaaS. Measured against what ships today, roughly
> **two thirds of it already exists** — Fastify backend, ES event store, agent with signed command
> channel, host metrics, container discovery, alerting, dashboards, ES Discover, k8s read model.
> What does not exist is a **telemetry data plane we own**: today every log and metric surface either
> queries the *customer's* Elasticsearch/Prometheus through the query proxy, or reads a build/deploy
> log out of the event store. There is no log ingestion, no trace signal, and no collector under our
> control on the host.
>
> This plan builds exactly that, and nothing else.

---

## 0. Ground rules — extend, do not fork

| Rule | Meaning |
|---|---|
| **One event store** | `esClient` in [`src/events/index.ts`](../../backend-service/ibrahim-service/src/events/index.ts) is the only telemetry store. New signals are new **datastreams beside the shipped ones**, registered in the same `DATASTREAMS` array. No OpenSearch, no Tempo, no Prometheus TSDB, no second cluster. |
| **One metric store** | Host and app metrics keep landing in `ibrahim-metrics` with the shipped `{ workspaceId, serviceId, metric, value, labels }` shape (`infra/service.ts:116`). OTel metrics are normalized *into* that shape — they do not get their own store. |
| **One agent binary** | `agent/ibrahim-agent.mjs` stays the control plane: enrollment, ed25519 envelope verification, WSS channel, terminal, file transfer are untouched. Fluent Bit and the OpenTelemetry Collector are **child processes it supervises**, not a replacement for it. |
| **One query proxy, unchanged** | `/query/es/*`, `/query/sql/*`, `/query/mongo/*` and the pages on them (`/elasticsearch/*`, `/sql/*`, `/mongo/*`) keep pointing at customer-owned sources forever. Platform telemetry gets its **own** read API; it is never exposed as a `data_sources` row. |
| **No new tenancy model** | v1 is flat: `workspaceId` scopes everything, exactly as today. No `organizations`, no `projects` table. See §4 — the tenant *fields on telemetry* are the hard requirement; the hierarchy rows are cosmetic and deferred. |
| **No ALTER on shipped tables** | `infra_nodes`, `infra_node_policy`, `monitored_services`, `applications` keep their columns. New tables point *to* them. The one exception is additive-only: the agent heartbeat payload gains a `collectors` field (jsonb already free-form). |
| **Tenant fields are server-stamped** | The ingest path resolves `workspaceId` and `nodeId` from the authenticated agent token and **overwrites** whatever the client sent (PLAN_7 §32). A client-supplied tenant id is discarded, never trusted. |
| **Ingest must not be able to take down the API** | Ingest is its own Fastify entrypoint over the same codebase, writing to a BullMQ queue. An ES outage degrades ingest to a queue backlog, never a 500 on `/applications` (PLAN_7 §22, NFR 7.3). |

If a phase below cannot be built without breaking one of these, the phase is wrong — split it.

---

## 1. Where we already are

Measured against PLAN_7, not against ambition.

| PLAN_7 § | Today | Location |
|---|---|---|
| §4 Frontend stack | **Done** — Next 15 · TS · TanStack · Zustand. *(Material UI + ECharts rejected: base-ui/shadcn + Recharts is the shipped system)* | [CLAUDE.md](./CLAUDE.md) |
| §5 Backend stack | **Done** — TS · Fastify 5 · Zod · modular monolith + BullMQ workers, exactly the recommended shape | `src/app.ts`, `src/worker.ts` |
| §6 Postgres metadata | **Done** minus `projects`/`billing` — workspaces, members, api_tokens, dashboards, alert rules, notification channels, audit logs | `db/schema/*.ts` |
| §7 Log storage | **Partial** — ES is there and bootstrapped with datastream templates, but **no log datastream and no log ingest** | `events/index.ts:51` |
| §8 Metrics | **Partial** — `ibrahim-metrics` datastream + range/step aggregation query helpers; Prometheus/PromQL exist only as *scrape drivers against customer servers* | `infra/service.ts:116`, `observe/drivers.ts:275` |
| §9 Traces | **Missing entirely.** No `trace_id`, no span store, no waterfall | — |
| §10–12 Agent, identity, rotation | **Done** — one-time join token → long-lived agent token, node keypair, ed25519-signed envelopes, per-node action allowlist, credential rotation | `agent/ibrahim-agent.mjs`, `infra/protocol.ts`, `infra_node_policy` |
| §11 Collect host metrics + containers | **Done** — cpu/mem/net/disk from `/proc`, container stats from the docker socket, pushed on interval | `agent:235-329`, `POST /infra/agent/ingest` |
| §11 Collect logs / traces, buffer offline, remote config | **Missing** — logs exist only as an ephemeral SSE stream for one in-flight request (`docker logs -f`, `journalctl -f`), no persistence, no local buffer, no config document | `agent:338-376` |
| §13 Install flow | **Done** — create node → `joinToken` → agent registers → status flips online | `infra/routes.ts` |
| §14 Kubernetes | **Partial** — full read model, operations, RBAC, shell (PLAN_5 K0–K3); **no telemetry DaemonSet, no k8s metadata on telemetry** | `modules/k8s/` |
| §15 Docker | **Done** for discovery/stats/actuation; log collection missing | `agent:298-329` |
| §17 Windows | **Missing** — agent is Linux/Docker only, `run-powershell` unimplemented | — |
| §20 Ingestion gateway | **Partial** — `POST /infra/agent/ingest` is a metrics-only gateway: node-token auth, heartbeat-first, best-effort ES write. No OTLP, no logs, no queue, no backpressure | `infra/routes.ts:209` |
| §21 Queue | **Done as infrastructure** — BullMQ + Redis is the shipped worker spine; the ingest path just does not use it yet | `src/queue/` |
| §23 Normalization | **Missing** | — |
| §24 Navigation | **Done** — Monitoring · Infrastructure · Kubernetes · Dashboards · Integrations · Settings sections exist; only **Logs** and **Traces** entries are absent | `components/layout/Sidebar.tsx:162` |
| §25 Overview | **Done** | `app/page.tsx`, `modules/overview/` |
| §26 Logs UI | **Exists, pointed elsewhere** — 907-line `DiscoverView` with query bar, field list, filters, sorts, histogram, saved searches, doc drawer, tabs. Bound to `api.query.es.*` (customer clusters) | `app/elasticsearch/discover/DiscoverView.tsx` |
| §27 Trace UI | **Missing** — but the workflow-run Gantt is a reuse candidate for the waterfall | `app/workflows/runs/[runId]` |
| §28 Infrastructure UI | **Done, exceeds** — node drawer with metrics, containers, files, terminal, commands, policy, priority | `app/infrastructure/` |
| §29 Service discovery | **Partial** — `monitored_services` are created by hand or from a template; nothing derives a service from observed telemetry | `db/schema/observe.ts:28` |
| §30 Alerts | **Done, exceeds PLAN_7.** Conditions: metric · es · sql · http · k8s · workflow. Channels: telegram · slack · email_smtp · resend · bearer webhook. Ack/silence shipped. **Out of scope for this plan** | `modules/alerts/` |
| §31 Agent health | **Done** — status enum, `lastSeenAt`, staleness sweep, reported `agentVersion`. Missing only collector-level detail | `infra_nodes` |
| §32 Security | **Done** — vault, audit, RBAC, per-token rate limit, SSRF guard, 404-not-403 | `lib/vault.ts`, `lib/audit.ts`, `plugins/auth.ts` |
| §36–37 Remote config + self-update | **Partial** — config today means *commands + node policy*; no desired-state document, no agent self-update | `infra/command-service.ts` |
| §38 Self-observability | **Partial** — health module + own event store; no internal dashboards | `modules/health/` |

**Structural gap:** every telemetry surface in the product reads something *someone else* collected.
There is no path from "a line was written to `/var/log/app.log` on an enrolled host" to "that line is
searchable in Ibrahim". That path is T0–T2, and it blocks everything else in this plan.

---

## 2. Deliberate non-goals

Removed on purpose. Each is either already shipped, already tracked elsewhere, or explicitly out of
scope for v1. Do not reintroduce them into a phase without a decision recorded in §8.

| PLAN_7 § | Call |
|---|---|
| §7 OpenSearch | **Stripped.** Existing Elasticsearch, existing `esClient`, existing datastream bootstrap. |
| §9 Tempo | **Stripped.** Spans are ES documents. The read API is an abstraction, so a dedicated trace store can be swapped in later without touching the frontend (PLAN_7 §55.20). |
| §8 Prometheus / VictoriaMetrics / Mimir as *our* store | **Stripped.** `ibrahim-metrics` is the store. The shipped `prometheus`/`promql` scrape drivers keep working for customers who run their own. |
| §30 Alerts | **Out of scope.** Alerting is shipped and richer than PLAN_7 asks. No new condition kind, no new channel, no evaluator change in this plan. |
| §45–47 Retention · quotas · sampling · metering · billing | **Out of scope.** No ILM policy, no `usage_events`, no plan limits, no invoice data. Tracked in [MULTI_TENANT.md](./MULTI_TENANT.md) T1.6 / T2.4. |
| §33 Org → Project → Environment hierarchy | **Out of scope.** v1 is flat (see §4). No `organizations`, no `projects` table, no per-project members. |
| §3.5 / §9 tenant *isolation* hardening (index-per-tenant, per-tenant retention, RLS) | **Out of scope.** Field-scoped like every other datastream today. This is [MULTI_TENANT.md](./MULTI_TENANT.md) #9/#12 + T2.3 and is a tenancy decision, not a telemetry one. |
| §35 SAML / external IdP | **Out of scope.** Email/password + OIDC already ship (`auth/oidc.ts`). |
| §40 Monorepo restructure | **Rejected.** Two repos, already shipped, working. |
| §4 Material UI · ECharts | **Rejected.** Contradicts the shipped design system. |
| §43 Quarkus / Litestar demo apps | **Trimmed to one.** A single Node demo emitting JSON logs + OTLP traces + host load is enough to prove framework independence in CI. |

---

## 3. Module layout

One new backend module, one new agent subsystem, two new frontend route trees.

```
backend-service/ibrahim-service/src/
  events/index.ts                  EDIT — register ibrahim-logs + ibrahim-traces datastreams (additive)
  db/schema/telemetry.ts           NEW — telemetry_collectors, telemetry_services
  ingest.ts                        NEW — second Fastify entrypoint (ingest only), shares plugins
  modules/telemetry/
    routes.ts                      read API: /telemetry/logs/*, /telemetry/traces/*, /telemetry/services
    ingest-routes.ts               write API: /telemetry/logs, OTLP /v1/{logs,traces,metrics}
    schemas.ts                     zod — batch envelopes, search inputs, collector config
    normalize.ts                   T0 — any input shape → the §4 canonical document
    parsers.ts                     T0 — docker/journald/syslog/nginx/plain → structured fields
    store.ts                       T0 — bulk write + the ES search/aggregation helpers
    queue.ts                       T0 — BullMQ producer + bulk-flush worker
    collectors.ts                  T1 — desired-state config doc: render, version, diff, serve
    render/fluentbit.ts            T1 — collector config → fluent-bit .conf
    render/otelcol.ts              T1 — collector config → otelcol yaml
    traces.ts                      T3 — trace assembly, waterfall shape, service-edge rollup
    discovery.ts                   T4 — observed service.name rollup → telemetry_services
    scheduling.ts                  BullMQ: discovery flush, collector-status sweep
  modules/observe/
    drivers.ts                     EDIT — add the `telemetry` scrape driver (T4)
    schemas.ts                     EDIT — add `type: "telemetry"` to scrapeSchema (T4)
  modules/infra/
    routes.ts                      EDIT — GET /infra/agent/telemetry-config, collectors in heartbeat (T1)

backend-service/ibrahim-service/agent/
  ibrahim-agent.mjs                EDIT — collector supervisor subsystem (T1)

website/ibrahim/
  app/logs/page.tsx                T2 — platform log explorer
  app/traces/page.tsx              T3 — trace list
  app/traces/[traceId]/page.tsx    T3 — waterfall + span detail + correlated logs
  components/telemetry/            LogTable, LogDocDrawer, TraceWaterfall, SpanDetail, CollectorStatus,
                                   LogSourceEditor, AddDataWizard
  app/elasticsearch/discover/DiscoverView.tsx   EDIT — accept a query driver prop (T2, see below)
  hooks/api/useTelemetry.ts        T2
  lib/api/endpoints/telemetry.ts   T2
```

---

## 4. The telemetry contract

This is the one hard requirement of the plan. Everything else is UI over it.

**Canonical document** — OpenTelemetry semantic conventions, written to `ibrahim-logs`:

```jsonc
{
  "@timestamp":  "2026-08-18T04:11:02.481Z",
  // ---- tenant fields: SERVER-STAMPED from the agent token, never read from the payload
  "workspaceId": "…",           // keyword — the only isolation key in v1
  "nodeId":      "…",           // keyword — enrolled infra_nodes.id
  // ---- correlation: accepted from the payload, validated
  "appId":       "…",           // keyword, nullable — set when a log source is bound to an Application
  "environment": "production",  // keyword — deployment.environment
  "trace_id":    "…",           // keyword, nullable
  "span_id":     "…",           // keyword, nullable
  // ---- identity
  "service.name":    "payment-service",
  "service.version": "1.2.3",
  "host.name":       "server-01",
  "container.name":  "payment",
  "container.image": "company/payment:1.4.2",
  "k8s.cluster.name": "…", "k8s.namespace.name": "…", "k8s.pod.name": "…", "k8s.container.name": "…",
  // ---- payload
  "severity":  "ERROR",         // keyword, normalized to the OTel severity set
  "body":      "…",             // match_only_text — the message
  "source":    "file|journald|docker|otlp|windows_event",
  "sourcePath": "/opt/payment/logs/app.log",
  "attributes": { … }           // flattened — everything the parser extracted but did not map
}
```

| Rule | Enforcement |
|---|---|
| **Tenant fields are resolved, not received** | `ingest-routes.ts` deletes `workspaceId`/`nodeId` from every incoming document and re-stamps them from `authAgent(req)`. A batch carrying a foreign id is not an error — the field is simply discarded. |
| **`appId`/`environment` are correlation, not authorization** | They come from the collector config, are validated against the workspace, and a bad value narrows a search — it can never widen one across tenants. |
| **Unknown fields survive** | Anything the parser cannot map goes to `attributes` (flattened). Dropping user fields silently is worse than an ugly document. |
| **Severity is normalized once, at ingest** | `TRACE·DEBUG·INFO·WARN·ERROR·FATAL`. The raw value is kept at `attributes.rawSeverity`. |
| **The hierarchy is cosmetic** | Org/Project rows are not created. A "project" in the PLAN_7 sense is a `service.name` + `environment` pair, derived from telemetry (T4). If a project entity is ever wanted, it is a grouping row over these fields — not a re-tagging migration. |

`ibrahim-traces` carries the same tenant + identity block plus
`trace_id · span_id · parent_span_id · name · kind · startTime · endTime · durationMs · status · statusMessage · attributes`.

Metrics carry **no new shape**: OTel metric points are mapped onto the shipped
`{ workspaceId, serviceId, metric, value, labels }` document in `ibrahim-metrics`, with `serviceId`
set to the node id (host metrics) or the discovered service id (app metrics), so every shipped chart,
range query and `observe` panel keeps working untouched.

---

## 5. Data model

Two tables, both in a new `db/schema/telemetry.ts`, both following shipped conventions (uuid v7 `id()`,
`createdAt()`/`updatedAt()`, workspace-scoped index, jsonb validated by zod at the route layer).

| Table | Phase | Purpose |
|---|---|---|
| `telemetry_collectors` | T1 | Desired state for one node's data plane. `workspaceId`, `nodeId` (unique), `sources` jsonb (`[{ id, kind: file\|journald\|docker\|windows_event, path, format, serviceName, environment, appId, multiline }]`), `otlp` jsonb (`{ enabled, grpcPort, httpPort }`), `resource` jsonb (static attributes), `version` int (bumped on every write), `desiredHash`, `appliedVersion`, `appliedAt`, `status` (`pending·applied·failed`), `lastError`. |
| `telemetry_services` | T4 | Rollup of what has actually been observed. `workspaceId`, `name` (`service.name`), `environment`, `signals` jsonb (`{ logs, metrics, traces }` last-seen timestamps), `nodeIds` jsonb, `firstSeenAt`, `lastSeenAt`, `monitoredServiceId` (nullable → `monitored_services.id` once promoted). Unique on `(workspaceId, name, environment)`. |

**Not created:** organizations, projects, environments, agents, api_keys, dashboards, alerts,
alert_rules, notification_channels, audit_logs, billing — PLAN_7 §6 lists them; every one either
already exists or is a declared non-goal.

---

## 6. Phases

Ordered for **shortest path to a log line on screen**, not for completeness. T0–T2 is the demo and
the thing that makes the product different. T3–T4 are the depth. T5–T6 are reach and onboarding.

```
T0 ─► T1 ─► T2 ─┬─► T3
                └─► T4 ─► T5 ─► T6
```

---

### T0 — Telemetry spine: ingest → queue → Elasticsearch

**Goal:** a `curl` with an agent token puts a searchable, correctly-tenanted document in ES.

- **Datastreams.** Add `ibrahim-logs` and `ibrahim-traces` to the `DATASTREAMS` array in
  `events/index.ts` with explicit mappings — every identity field `keyword`, `body` as
  `match_only_text`, `attributes` as `flattened`, `durationMs` as `double`. The shipped
  `bootstrapEventStore()` already makes template creation idempotent and non-fatal when ES is down.
- **Ingest entrypoint.** `src/ingest.ts` — a second Fastify instance sharing plugins, config, redis
  and the ES client, with **only** the ingest routes registered. Same process in dev
  (`INGEST_INLINE=1`), separate process in prod. This satisfies PLAN_7 §34 without a new repo or a
  new deployment model.
- **Auth.** Reuse `authAgent()` (sha256 of the agent token → node row). Add a second accepted
  credential: a workspace API token with an `ingest` scope, for applications that ship OTLP directly
  with no agent on the host. Both resolve to `{ workspaceId, nodeId|null }`; nothing else is trusted.
- **Routes** (`ingest-routes.ts`):
  - `POST /telemetry/logs` — JSON array or NDJSON batch, gzip accepted.
  - `POST /v1/logs`, `POST /v1/traces`, `POST /v1/metrics` — OTLP. **JSON first, protobuf second**
    (both collectors can be told to emit `otlphttp/json`, so protobuf is an optimization, not a gate).
  - All return `202` on enqueue with `{ accepted, dropped }`.
- **Queue.** BullMQ `telemetry-ingest`, one job per batch, worker bulk-writes with `refresh: false`.
  Backpressure: when queue depth crosses `TELEMETRY_QUEUE_MAX`, respond `429` with `Retry-After` —
  the agent-side buffer (T1) is what makes that safe. An ES outage becomes a growing queue and a
  warning on `/health`, never a 5xx on the main API.
- **Normalization** (`normalize.ts` + `parsers.ts`): OTLP resource/scope attributes → the §4 field
  set; severity mapping; timestamp coercion (ns/ms/ISO, reject > 24h skew into a `_late` flag rather
  than dropping); JSON-body auto-detect; parsers for docker json-file, journald, syslog RFC5424,
  nginx combined, and plain text.
- **Self-observability** (§38): ingest rate, batch size, queue depth, bulk latency, dropped count
  emitted through the shipped metric path so they show up on an internal dashboard for free.

**Non-disruption check:** `POST /infra/agent/ingest` behaves exactly as before — heartbeat-first,
metrics best-effort. T0 adds a path beside it; it does not reroute it.

**Done when:** `curl -H "Authorization: Bearer <agentToken>" -d @batch.json …/v1/logs` is followed by
that document appearing in `ibrahim-logs` with server-stamped `workspaceId`/`nodeId`, and stopping ES
turns the same call into a queued 202 instead of an error.

**Shipped.** `ibrahim-logs` + `ibrahim-traces` datastreams (`events/index.ts`), `src/ingest.ts`
entrypoint (`npm run ingest`, `INGEST_PORT` 4318, inline on the API while `INGEST_INLINE` is on),
`modules/telemetry/{ingest-routes,normalize,parsers,store,queue}.ts`, the `telemetry-ingest` BullMQ
queue + `--role telemetry` worker, and the `ingest:telemetry` token scope. Deviations worth knowing:
the skew flag is `late` (not `_late`) so no field collides with an ES metadata name, and a
far-future timestamp is additionally clamped to ingest time — leaving it would push every
"last 15 minutes" view past the real data. Acceptance lives in `test/telemetry.test.ts`.

---

### T1 — Agent data plane: hybrid control-plane + supervised collectors

**Goal:** the shipped agent gains a data plane it manages but did not write.

**Division of labour — this is the whole design decision:**

| Concern | Owner |
|---|---|
| Enrollment, identity, token rotation, ed25519 envelope verification, WSS channel, commands, terminal, file transfer, host metric heartbeat | **`ibrahim-agent.mjs` (control plane) — unchanged** |
| Tailing files, journald, docker logs, OTLP receive, batching, retry, disk buffering, k8s metadata enrichment | **Fluent Bit + OpenTelemetry Collector (data plane) — supervised child processes** |
| Rendering their config, validating it, restarting them, reporting their health, rolling back a bad config | **Agent supervisor subsystem (new)** |

- **Desired-state config.** `GET /infra/agent/telemetry-config` (agent-token auth) returns
  `{ version, hash, sources, otlp, resource }` from `telemetry_collectors`. The agent compares `hash`
  on every heartbeat and on the `telemetry-apply` command (instant path over the WSS channel).
- **Render + validate + apply + roll back.** `render/fluentbit.ts` and `render/otelcol.ts` produce the
  config server-side (so the UI can show exactly what will run); the agent writes them to
  `/etc/ibrahim/collectors/`, validates (`fluent-bit --dry-run -c …`, `otelcol validate --config …`),
  restarts the child, and **keeps the last-good config** on failure (PLAN_7 §36). A failed apply is
  reported, not retried into a crash loop.
- **Binaries.** `IBRAHIM_COLLECTOR_DIR` points at operator-provided binaries, or the agent downloads a
  pinned release tarball and verifies its sha256 before first use. No package manager assumption.
- **Buffering** (PLAN_7 §22): Fluent Bit `storage.type filesystem` with a bounded `storage.path`,
  OTel `file_storage` extension + `sending_queue`. Bounded on disk — a week-long outage drops the
  oldest, it does not fill the customer's root volume.
- **Health.** The heartbeat payload gains `collectors: [{ name, running, pid, restarts, configVersion,
  bufferBytes, recordsShipped, recordsDropped, lastError }]`, surfaced on the node row and in the node
  drawer. PLAN_7 §31's `queue_size` / `last_successful_upload` come from here.
- **Policy.** `telemetry-apply` is added to the action catalog in `infra/protocol.ts` and gated by
  `infra_node_policy.allowedActions` like every other action. It carries no shell body and no path
  outside `/etc/ibrahim/collectors`, so it is **not** a dual-control action.

**Non-disruption check:** an agent that cannot start a collector still heartbeats, still accepts
commands, still serves a terminal. The data plane failing must never cost the control plane.

**Done when:** adding a file source in the API causes that host's `/var/log/*.log` to appear in
`ibrahim-logs` within one interval, and the node drawer shows both collectors running with a buffer
size and a config version.

**Shipped.** `telemetry_collectors` table, `modules/telemetry/collectors.ts` +
`render/{fluentbit,otelcol}.ts`, `PUT|GET /telemetry/collectors/:nodeId` (+ `/rendered`, `/apply`),
`GET /infra/agent/telemetry-config`, the `telemetry-apply` action, the optional `collectors` block on
the heartbeat (HTTP **and** WSS), and the agent's supervisor subsystem. Frontend: a **Collectors** tab
on the node drawer (`components/telemetry/CollectorStatus.tsx`) showing per-collector running state,
config version drift, buffer size, shipped/dropped counts, restarts and the rendered config behind an
Advanced disclosure. Deviations worth knowing: the desired hash is taken over the RENDERED bytes, so a
cosmetic edit that renders identically costs the fleet nothing while a change to the renderer itself
rolls out on the next heartbeat; the agent token is never written to a config file (both renderers
reference `${IBRAHIM_AGENT_TOKEN}` from the child environment); Fluent Bit tails RAW lines with no
`Parser`, leaving `parsers.ts` the single structuring implementation; a `docker` source tails every
container on the host, because narrowing to one needs the `container.*` enrichment T5 adds. Editing
sources from the UI is still T6's wizard — T1's tab is read-only apart from **Reapply config**.

---

### T2 — Logs UI

**Goal:** the log explorer the product already has, pointed at telemetry we own.

- **Read API** (`routes.ts`), shaped to mirror `api.query.es.*` so the frontend reuse is mechanical:
  - `POST /telemetry/logs/search` — `{ q, filters, sorts, from, to, offset, limit }` → hits + total
  - `POST /telemetry/logs/histogram` — date histogram over the same query
  - `GET  /telemetry/logs/fields` — the field list, from the datastream mapping (not sampled docs)
  - `GET  /telemetry/logs/facets` — top values for `severity · service.name · host.name ·
    container.name · k8s.namespace.name · nodeId`
  - Every query is `workspaceId`-filtered in the service layer. No route accepts an index name.
- **`DiscoverView` refactor — the only frontend risk in this plan.** The 907-line component hardcodes
  `api.query.es.*` and a `sourceId`. Extract a `driver` prop
  (`{ search, histogram, fields, savedSearches? }`) with the ES-proxy driver as the default, and add a
  platform-telemetry driver beside it. **Do not fork the file** — a second copy diverges within a
  month, and the saved-search, tab and filter behaviour is exactly what we want to inherit.
- **`/logs` page.** Discover with the telemetry driver, plus a telemetry-specific doc drawer:
  parsed fields · raw JSON · host/container/pod chips · **View Trace** when `trace_id` is present
  (routes to T3, hidden until then).
- **Live tail.** SSE over the shipped realtime hub: channel `telemetry-logs:<workspaceId>`, authorizer
  registered next to the built-ins in `realtime/routes.ts:108`. The ingest worker publishes a sampled
  stream (capped lines/sec) — the tail is a view, never the durable path.
- **Entry points.** Sidebar → Monitoring → **Logs**. Node drawer gains a **Logs** tab prefiltered by
  `nodeId`. Application pages keep their build/deploy logs (PLAN_6 A3) and gain a runtime-logs tab
  filtered by `appId` once a source is bound to an app.

**Non-disruption check:** `/elasticsearch/discover` renders and behaves identically after the driver
refactor. That is the acceptance test for the refactor, and it should be written before it.

**Done when:** a user searches `severity:ERROR service.name:payment-service` on `/logs`, sees the
histogram, opens a document, and tails it live.

**Shipped.** Read API in `modules/telemetry/search.ts` (`/telemetry/logs/search · histogram · fields ·
facets`) plus the SSE tail on `telemetry-logs:<workspaceId>`, published sampled by the ingest worker
(`tail.ts`, capped by `TELEMETRY_TAIL_MAX_PER_SECOND`). Frontend: `DiscoverView` now takes a `driver`
prop (`lib/discover-driver.ts` — `esDiscoverDriver` is the default and reproduces the shipped
behaviour, `telemetryDiscoverDriver` is the new one), `/logs`, `components/telemetry/LogsExplorer.tsx`
+ `LogDocDrawer.tsx`, and a **Logs** tab on the node drawer scoped to that host. Deviations worth
knowing: the driver takes the *structured* query (text, filters, sorts, range) and compiles it itself,
rather than receiving pre-compiled Elasticsearch DSL — that is what keeps the read API storage-agnostic
(D1) instead of leaking DSL into a public route. The Console and Health tabs moved out of `DiscoverView`
into the ES discover page, since they were always Elasticsearch-specific. An unparseable query bar entry
returns `400 invalid_query` rather than zero hits, because silently returning nothing reads as "no such
logs". Live-tail rows are prepended to page 1 only. The refactor's acceptance test — the ES driver still
producing byte-identical request bodies — is `lib/discover-driver.test.ts`.

---

### T3 — Traces

**Goal:** the signal Ibrahim has never had, and the correlation that makes logs worth more.

- **Ingest** is already there from T0 (`/v1/traces` → `ibrahim-traces`); T3 is assembly and UI.
- **`traces.ts`:**
  - `POST /telemetry/traces/search` → trace summaries (`traceId`, root service + operation, start,
    `durationMs`, `spanCount`, `errorCount`, services touched), built with a `terms` aggregation on
    `trace_id` plus `top_hits` for the root span.
  - `GET /telemetry/traces/:traceId` → all spans, assembled into a parent/child tree with orphan spans
    reparented to the root rather than dropped (a partial trace is normal, not an error).
  - `GET /telemetry/traces/:traceId/logs` → correlated logs, and the reverse lookup from a log doc.
  - `GET /telemetry/traces/service-edges` → `parent.service.name → child.service.name` counts with
    error rate and p95, over a time range.
- **UI.** `/traces` list (filter by service, operation, min duration, errors only, time range) and
  `/traces/[traceId]` waterfall: proportional span bars, depth indentation, span detail panel
  (attributes, status, events) and the correlated log list inline. Check the workflow-run Gantt in
  `app/workflows/runs/[runId]` first — if its bar/timeline primitive is generic, reuse it.
- **Service map.** Feed `service-edges` into the shipped `/topology` page as a third source beside
  Designer and Live VPC. This is a data source, not a new graph renderer.
- **Demo app.** One Node service in `agent/demo/` emitting JSON logs + OTLP traces + load, used by the
  integration test in T3's acceptance.

**Done when:** the demo app produces a trace whose waterfall renders across two services, a log line
links to its trace, and a span lists the log lines emitted inside it.

**Shipped.** `modules/telemetry/traces.ts` (`/telemetry/traces/search · :traceId · :traceId/logs ·
service-edges · operations`), `/traces` + `/traces/[traceId]`, `components/telemetry/TraceWaterfall.tsx`
+ `SpanDetail.tsx`, **View Trace** on a log document, and the service map as a third mode on the shipped
topology canvas beside Designer and Live VPC. Demo app: `agent/demo/ibrahim-demo.mjs` — two services,
real HTTP between them, W3C `traceparent` propagated, all three signals exported. Deviations worth
knowing: the workflow-run Gantt was checked first and is welded to run/task shapes, so the waterfall is
its own ~120-line list renderer — but the service map reuses the topology canvas's ReactFlow rather than
adding a second graph renderer, exactly as the plan asks. Span-tree assembly (orphan reparenting, cycle
guard, depth/offset stamping) lives server-side in `assembleTrace` so it is testable without ES. The
service map joins parent→child in memory over a bounded recent window — Elasticsearch cannot join a span
to its parent — and the response reports `sampled`/`truncated` rather than implying full coverage.

---

### T4 — Service discovery + Observe integration

**Goal:** stop asking users to register what we can already see, and reuse the shipped monitoring UI
rather than building a second one.

- **Discovery** (`discovery.ts`): the ingest worker writes `(service.name, environment, signal, nodeId)`
  into a Redis set per flush window; `scheduling.ts` drains it every 30s and upserts
  `telemetry_services`. **Never one Postgres write per document** (PLAN_7 §44).
- `GET /telemetry/services` → detected services with signal freshness, node count and
  `monitoredServiceId`. `/observe` gains a **Detected** section above the monitored list.
- **Promotion in one click.** `POST /telemetry/services/:id/monitor` creates a `monitored_services`
  row with a new scrape type:

  ```jsonc
  { "type": "telemetry",
    "service": "payment-service",
    "environment": "production",
    "intervalSeconds": 60,
    "mapping": {
      "errorRate":  { "from": "logs",    "expr": "rate(severity>=ERROR)" },
      "p95Latency": { "from": "traces",  "expr": "p95(durationMs)" },
      "throughput": { "from": "traces",  "expr": "count()" },
      "cpu":        { "from": "metrics", "expr": "avg(system.cpu.utilization)" }
    } }
  ```

- **Driver.** Add `type: "telemetry"` to `scrapeSchema` (`observe/schemas.ts:156`) and a matching
  branch in `runScrape` (`observe/drivers.ts:275`). It queries **our** datastreams instead of a remote
  Prometheus and returns the same `MetricPoint[]`. Everything downstream — the scraper worker, SLO
  evaluation, `computedStatus`, the `/observe/[id]` panel builder, dashboards — then works with **no
  further change**, because they all consume `MetricPoint`.
- **Blocker — the environment enum must be widened first.** `observeEnvEnum` is
  `['production', 'staging']` ([`db/schema/observe.ts:22`](../../backend-service/ibrahim-service/src/db/schema/observe.ts)),
  mirrored by `OBSERVE_ENVIRONMENTS` in `observe/schemas.ts:305`. Telemetry `environment` is free
  text out of the collector config — `development`, `qa`, `prod`, whatever the user typed. Promoting
  a detected `development` service therefore fails on insert today. **Fix: widen the enum**
  (`ALTER TYPE ibrahim.observe_env ADD VALUE 'development'`, then `'other'`) and widen
  `OBSERVE_ENVIRONMENTS` to match. `ADD VALUE` is additive and non-breaking — every shipped row and
  every existing filter keeps working. Normalization at ingest maps the common aliases
  (`prod`→`production`, `dev`→`development`, `stg`/`stage`→`staging`) and anything unrecognised to
  `other`, with the raw string preserved on the document so a search for it still hits.
  *Rejected alternative:* mapping unknown envs onto `staging` and hiding the true value inside
  `scrape.environment` — that gives env two sources of truth and silently mislabels a service on
  every shipped panel, dashboard and status rollup.
- No new monitoring UI is built in this phase. That is the point of doing it this way.

**Non-disruption check:** the four shipped scrape types are untouched; `telemetry` is a fifth branch
in a discriminated union.

**Done when:** a service that has only ever sent telemetry appears under Detected, one click promotes
it, and the shipped SLO/panel screens render its error rate and p95 without a line of new UI.

**Shipped.** `db/schema/telemetry.ts` gains `telemetry_services` (migration `0026`, which also widens
`observe_env` — the blocker above, fixed as specced rather than worked around);
`modules/telemetry/discovery.ts` (Redis window + flush + promotion) and `scheduling.ts` (a
`telemetry-discovery` repeatable job every `TELEMETRY_DISCOVERY_INTERVAL_MS`, default 30s);
`GET /telemetry/services`, `POST /telemetry/services/:id/monitor`, `DELETE /telemetry/services/:id`;
the `telemetry` scrape variant plus its expression language in `observe/telemetry-expr.ts` and the
driver in `observe/telemetry-driver.ts`; `components/telemetry/DetectedServices.tsx` above the
monitored list on `/observe`. Deviations worth knowing:

- **The ingest window suppresses per process as well as per flush.** A Redis `HSET` per document
  would have moved the write amplification from Postgres to Redis rather than removing it, so a
  service on one signal reaches Redis at most once per interval.
- **The default mapping is chosen from the signals observed, not fixed.** A logs-only service maps
  `requests`/`errors` off log volume; only a traced one maps them off spans. The plan's example
  mapping used the names `errorRate`/`p95Latency`/`throughput`, which no shipped screen reads — the
  reserved keys (`requests`, `errors`, `latency`, `cpu`, `memory`) are what `getSummary` and
  `computeStatus` look up, and using anything else would have made "the shipped SLO screens work with
  no new UI" false. A traces-only default on a logs-only service is worse than wrong: it writes no
  `requests` points at all, and the uptime denominator reads that silence as downtime.
- **A promoted service arrives with panels**, built from its own mapping (`defaultDashboardForScrape`)
  rather than a template — one click has to produce something worth looking at, and nobody who never
  opened the panel builder is going to open it now.
- **`rate()` over an empty window returns no point**, not 0: painting a service healthy on the
  strength of its own silence is the failure mode this whole plan exists to remove.
- **Expressions are validated at write time** (`scrapeSchema`), so `p95(duraiton)` is a 400 on the
  request rather than an empty chart an hour later.
- **`/observe`'s Detected section renders nothing when empty.** An onboarding card on every workspace
  that has not enrolled a host yet is noise, not guidance.

---

### T5 — Kubernetes · Docker · Windows packaging

**Goal:** the same data plane on the three environments we do not yet cover.

- **Helm chart** (`deploy/helm/ibrahim-agent/`): DaemonSet running the agent as supervisor with
  Fluent Bit and the OTel Collector, `ServiceAccount` + read-only `ClusterRole` (pods, namespaces,
  nodes, events), `ConfigMap` for the rendered collector config, `Secret` for the join token,
  tolerations for control-plane nodes. One `helm install` with a join token, mirroring the shipped
  Linux enrollment exactly.
- **k8s enrichment**: `k8sattributes` processor on the collector fills `k8s.cluster.name`,
  `k8s.namespace.name`, `k8s.pod.name`, `k8s.container.name`, labels and annotations. Cluster name is
  bound at enrollment so it matches the `k8s_clusters` row from PLAN_5 K0 — the log explorer and the
  cluster page must agree on the identifier or the correlation is worthless.
- **Docker**: a one-line `docker run` with the docker socket mounted; container discovery already
  works, this adds container log tailing with `container.*` metadata.
- **Windows**: agent runs as a Windows Service; Fluent Bit's Windows build covers Event Log and IIS;
  `run-powershell` (specced in PLAN_2 §6.1, unimplemented) lands here since the supervisor needs it.
  **Ship last, and behind a feature flag** (PLAN_7 §55.18) — Linux/k8s is where the users are.

**Done when:** `helm install` on a cluster makes every pod's logs searchable on `/logs` with working
`k8s.*` facets, and the cluster name matches the PLAN_5 cluster row.

**Shipped.** `deploy/helm/ibrahim-agent/` (DaemonSet · ServiceAccount · read-only ClusterRole ·
join-token Secret · ConfigMap · NOTES · README), `deploy/docker/` (the agent image carrying
fluent-bit + otelcol-contrib, and the `docker run` one-liner), `deploy/windows/`
(`install-agent.ps1` + README). Plane side: `telemetry_collectors` gains `platform` and `clusterId`
(migration `0027`), `POST /infra/agent/register` accepts `platform`/`clusterName`/`environment`/
`resource` and binds them, the fluent-bit renderer gains the `kubernetes` input + filter and the
otelcol renderer gains `k8sattributes`, `normalize.ts` translates the filter's metadata into the §4
identity block, and `enrich.ts` joins Docker container names in. Agent: platform auto-detection,
host-procfs indirection, Windows metrics/service actions, and `run-powershell` — the last unimplemented
PLAN_2 §3.4 action. Deviations worth knowing:

- **Enrollment seeds a source; it is not a wizard.** A DaemonSet already knows it wants every
  container on its node, so `helm install` ends with logs arriving rather than with a form. Bare VMs
  and Windows hosts are *not* seeded: there is no honest default for "which file did you mean", and
  guessing there ships the wrong thing rather than nothing. Re-enrollment never re-seeds — restoring
  a source somebody deleted would be the worst kind of helpful.
- **The platform is reported, never requested.** A `PUT /telemetry/collectors/:nodeId` claiming
  `platform: kubernetes` is ignored in favour of what the host said at enrollment; the alternative is
  pod enrichment rendered for a machine that has no pods.
- **Container logs use Fluent Bit's `kubernetes` filter, not `k8sattributes`.** The plan named one
  processor for both signals, but logs never pass through the collector in this design (T1: two
  tailers over one file is how a line ships twice). So logs are enriched by the filter and OTLP by
  `k8sattributes` — same fields, two paths, each where the data actually flows. The tag and
  `Kube_Tag_Prefix` have to agree or the logs arrive with no `k8s.*` facets at all, which is the one
  failure this phase exists to avoid; there is a test on exactly that pair.
- **Service name comes from pod labels, not from config.** `serviceName` became optional for
  `kubernetes`/`docker` sources — one name per node would label every pod on it identically. The
  labels are also what makes T4 discovery light up for a cluster with no configuration at all.
- **A pod label `environment` beats the environment chosen at install time**, because it is the more
  specific statement about that workload.
- **Docker container names are joined in the WORKER**, from the agent's own heartbeat: a json-file
  line carries only the container id, and putting a database read in the HTTP ingest path is what the
  queue exists to prevent.
- **In-cluster OTLP binds the node, not loopback** — the only place the shipped loopback-only rule is
  relaxed, because in Kubernetes the sender is a different pod. It takes two deliberate switches
  (`ibrahim.otlp.enabled` for the hostPort, OTLP receive on the node's config) and is off by default.
- **Windows is gated at the door.** `AGENT_WINDOWS_ENABLED=0` (the default) makes a Windows
  enrollment a `400 windows_agent_disabled` rather than a silent enrollment that collects nothing.
  Network throughput is *not* reported there — no cheap counter without procfs, and a fabricated
  zero would read as a healthy idle link.

---

### T6 — "Add data" onboarding

**Goal:** PLAN_7 §56's first milestone, end to end, in under five minutes, without editing a config file.

- **Wizard** (`components/telemetry/AddDataWizard.tsx`), entered from `/infrastructure` and from an
  empty `/logs`: pick **Linux · Docker · Kubernetes · Direct OTLP** → the install command with a
  one-time join token (the shipped `POST /infra/nodes` path) → a live "waiting for first telemetry"
  state that flips to "receiving" on the first document, driven by the existing SSE channel.
- **Log source editor** (`LogSourceEditor.tsx`): name · path glob · format · service name ·
  environment · optional application binding → writes `telemetry_collectors.sources` and bumps
  `version`, which the agent picks up on its next heartbeat. Shows the rendered collector config
  behind an **Advanced** disclosure (PLAN_7 §48: hide the implementation, never lock it away).
- **Direct OTLP page**: endpoint URL + a scoped ingest token for apps that ship telemetry without an
  agent, with copy-paste `OTEL_EXPORTER_OTLP_*` environment variables.
- **Collector health** on the node drawer: per-collector running state, buffer size, records shipped,
  last error, and a **Reapply config** button issuing `telemetry-apply`.

**Done when:** a fresh Ubuntu VM goes from "+ Add data" to searchable CPU, memory, disk and
`/var/log` lines on screen, with no file edited by hand.

**What shipped**

| Surface | Where |
|---|---|
| Wizard — Linux · Docker · Kubernetes · Direct OTLP, install command, two-stage waiting state | `components/telemetry/AddDataWizard.tsx`, entered from `/infrastructure` → **Add data** and from an empty `/logs` |
| Log source editor — name · path glob · format · service · environment · app binding | `components/telemetry/LogSourceEditor.tsx`, mounted in the node drawer's Collectors tab |
| Direct OTLP — endpoint URLs, a scoped `ingest:telemetry` token, `OTEL_EXPORTER_OTLP_*` block | `components/telemetry/DirectOtlpSetup.tsx` (the wizard's fourth path) |
| Collector health + **Reapply config** | `components/telemetry/CollectorStatus.tsx` — shipped in T1, unchanged apart from becoming editable |
| `GET /telemetry/ingest` — the OTLP endpoints, read from the plane | `src/modules/telemetry/routes.ts` |

**Decisions taken here**

- **The waiting state is two stages, not one spinner.** "The agent connected" and "telemetry
  arrived" fail for different reasons — a wrong token never connects, a wrong mount connects and
  ships nothing — and one spinner throws away the only signal that separates them.
- **The arrival check polls; the SSE tail is not enough on its own.** The tail is sampled and
  only carries what arrives while the page is open, so a host that shipped its first batch during
  the copy-paste would never light up. Polling stops the moment something lands.
- **The OTLP endpoint is read from the plane, not derived from `API_ORIGIN`.** Ingest is its own
  entrypoint (D5); in a split deployment it is a different host from the API the UI calls, and a
  derived URL would be wrong exactly where it matters.
- **`OTEL_EXPORTER_OTLP_PROTOCOL=http/json` is in the copy block.** T0 refuses OTLP/protobuf on
  purpose; an SDK left on its `http/protobuf` default fails at the first export, which reads as a
  network fault to whoever wired it up.
- **A never-configured host shows the form, not an empty box.** T1 rendered `version === 0` as an
  empty state, which is the normal state right after enrollment and the one moment the fix — one
  form — has to be reachable.
- **The ingest token is `ingest:telemetry` and nothing else.** Write-only by design: a leaked
  exporter token can add documents, never read one.
- **"Enroll node" stays beside "Add data".** They are different jobs: recording a host with its
  cloud metadata in the registry, versus getting data flowing from one. Folding the first into the
  wizard would put four fields nobody onboarding needs in front of everyone.

**Known gap — CLOSED (fleet enrollment, migration `0028`).** A join token is consumed by the
first agent that uses it (`registerAgent` nulls `joinTokenHash`), so a Helm DaemonSet across N
nodes needed N tokens. `infra_fleet_tokens` is the reusable credential that mints a node row per
registration: `POST|GET /infra/fleet-tokens`, `POST /infra/fleet-tokens/:id/revoke`, a second
branch in `registerAgent` routing on the `ibrfleet_` prefix, and a **One host / Fleet of hosts**
choice in the wizard (Kubernetes defaults to fleet) plus a revoke panel on `/infrastructure`.
Decisions worth knowing:

- **The agent did not change.** The node is named from `resource["host.name"]`, which every
  shipped agent already sends at registration (T5's `selfResource()`). A credential change that
  needed a fleet-wide agent rollout to take effect would be the wrong shape for the exact problem
  it exists to solve.
- **Re-registration reclaims, it does not duplicate.** Matched on `(workspaceId, fleetTokenId,
  name)` and enforced by a unique index, so a wiped state file, a re-image or a restarted
  container gets its row back instead of leaving a graveyard of offline duplicates. Reclaim also
  spends no budget — a crash-looping agent would otherwise drain `maxUses` in a morning.
- **`maxUses` is claimed by a conditional `UPDATE … WHERE uses < max_uses`, not a read-then-write.**
  The whole point is an autoscaling group booting at once, which is precisely when every concurrent
  registration reads the same under-budget count and passes.
- **Admin, not editor.** A fleet token is strictly more powerful than the node-create it replaces
  and outlives the person who made it.
- **Revoke, never delete.** The nodes it enrolled point back at the row, and how a host got into
  the registry is the first question asked about an unexpected one. Revoking stops new enrollments
  only; hosts already enrolled hold their own agent tokens and keep reporting.
- **The wizard's fleet waiting state watches `uses`, not a node row.** There is no node to poll
  until a host boots. Its stage-2 arrival check is workspace-wide and says so, rather than
  inventing a `nodeId` filter that would answer about the wrong hosts.

---

## 7. What each phase does *not* touch

A running list, because the value of this plan is mostly in what it leaves alone.

| Surface | Guarantee |
|---|---|
| `/query/*` + `/elasticsearch/*` + `/sql/*` + `/mongo/*` | Unchanged behaviour. Only `DiscoverView` changes, and only to gain a driver seam with the current behaviour as its default. |
| `POST /infra/agent/ingest`, commands, terminal, files, policy, priority | Unchanged. T1 adds a config endpoint and a heartbeat field beside them. |
| `modules/alerts/*` | Not opened in this plan. |
| `monitored_services` table | No ALTER. T4 adds a fifth variant to a jsonb-validated union. |
| `ibrahim-events`, `ibrahim-metrics`, `ibrahim-workflow-runs`, `ibrahim-pipeline-runs` | Untouched mappings. Two new datastreams beside them. |
| Applications, pipelines, deployments, k8s, workflows | Read-only consumers of the new signals at most. |

---

## 8. Decision register

Recorded so a later phase does not silently reverse one.

| # | Decision | Rationale | Revisit when |
|---|---|---|---|
| D1 | Elasticsearch stores logs **and** spans; no Tempo | One cluster already operated, already bootstrapped, already backed by a query layer. A span is a document with a duration. | Trace volume makes ES cost or query latency the bottleneck — the read API is the abstraction that makes the swap cheap. |
| D2 | `ibrahim-metrics` stays the only metric store | Every shipped chart, range helper and observe panel already consumes its shape. Adding Prometheus means two stores and two query languages for one signal. | A customer needs PromQL over *our* data (they can already point the shipped promql driver at their own). |
| D3 | Hybrid agent: ours supervises Fluent Bit + OTel | Rewriting tailing, buffering, k8s enrichment and OTLP receive is years of other people's bug fixes. Replacing our agent with theirs throws away signed commands, terminal, files and policy. | Never for v1. |
| D4 | Flat tenancy — `workspaceId` only | The hard requirement is tenant fields *on telemetry*, and T0 stamps them server-side. An org/project hierarchy is rows and UI over fields we will already have. | A customer needs per-project members or budgets — then it is a grouping table, not a migration. |
| D5 | Ingest is a separate entrypoint, same codebase | Satisfies "do not mix CRUD and ingestion" without a microservice, a second repo or a second deploy pipeline. | Ingest needs independent scaling — it already can, it is a separate process. |
| D6 | No alerts, retention, quotas or billing in this plan | Alerting ships and is richer than PLAN_7 asks; the rest are tenancy/commercial decisions tracked in MULTI_TENANT.md. | Before external signup, per MULTI_TENANT T1.6 / T2.3 / T2.4. |
| D7 | `DiscoverView` gains a driver, is not forked | 907 lines of query bar, filters, sorts, histogram, saved searches and tabs. A fork diverges within a month. | Never. |
| D8 | `observe_env` is widened, not worked around | Telemetry environments are free text; forcing them into `production\|staging` mislabels services on every shipped panel. `ADD VALUE` is additive, so widening costs one migration and breaks nothing. | Only if env becomes a free-text column, which would cost the enum's validation for no gain in v1. |

---

## 9. Definition of done for PLAN_7 v1

```
Fresh Ubuntu host
        ↓
"+ Add data" → copy install command (one-time join token)
        ↓
Agent enrolls, starts Fluent Bit + OTel Collector from plane-issued config
        ↓
CPU · memory · disk        →  ibrahim-metrics   (shipped charts, unchanged)
/var/log + journald + docker →  ibrahim-logs      (searchable on /logs)
App OTLP spans             →  ibrahim-traces    (waterfall on /traces)
        ↓
service.name auto-detected → one click → monitored_services
        ↓
Shipped SLO, panels, dashboards and alerts work over it with no new UI
```

Everything above is v1. Kubernetes and Windows (T5) and the polish of T6 are the same pipeline on
more surfaces, not a different architecture — which was PLAN_7's whole point.
