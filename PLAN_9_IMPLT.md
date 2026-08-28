# PLAN_9 — Implementation Plan (Local LLM Operations Assistant)

> **Source of vision:** [PLAN_9.md](./PLAN_9.md)
> **Depends on:** the shipped model registry (`ollama` / `openai_compatible` sources, per-model `baseUrl`,
> provider catalog + probe), [PLAN_7_IMPLT.md](./PLAN_7_IMPLT.md) (logs/traces/metrics APIs — the assistant's
> primary tools), [WORKFLOW_DAG.md](./WORKFLOW_DAG.md), [PLAN_8_IMPLT.md](./PLAN_8_IMPLT.md), [MULTI_TENANT.md](./MULTI_TENANT.md) §5 (parked assistant, now homed here)
> **Status:** N0–N7 shipped — PLAN_9 v1 complete (chat drivers + capability flags; sessions, messages, settings,
> buffered and streamed turns; the read tool executor with citations; `embed()` + the document index + retrieval;
> metrics, per-tool-call audit, the kill switch and conversation retention; drafts, action requests and approved
> writes; scoped sessions — tool subset, scoped retrieval, a subject brief — and the contextual entry points).

---

## 0. Ground Rules

| Rule | Meaning |
|---|---|
| **One model registry** | The assistant's model is a `models` row with `source.kind === 'provider'`. No `assistant_models` table, no second credential store, no second endpoint field. |
| **One assistant** | Scope discriminator (`global` / `application` / `cluster` / `alert` / `page` …) selects retrieval recipe and default tools. No per-module copilots. |
| **The registry row is config, not the call path** | The assistant resolves provider + `baseUrl` + vaulted key from the registry, then calls a **chat** driver. It must not go through `POST /models/:id/predict` — see §2. |
| **Tools are the source of truth** | RAG explains docs and runbooks. Runtime facts come from telemetry/observe/alerts/workflows/deployments/models APIs. |
| **The assistant never gets its own authority** | Every tool runs the same workspace scoping + `requireRole`/`requireScope` the UI route runs. A mutating tool calls the existing endpoint's service function so its guards (dual control, kill-switch, drift check, approval) still fire. |
| **Egress guard is not optional** | Every call to a model endpoint — streaming included — goes through `assertModelEndpoint` (link-local refused, redirects re-checked). |
| **Secrets never enter a prompt** | Tool results are built from the existing serializers (`serializeSource` → `apiKey: { set: true }`), never raw rows. |

---

## 1. Existing Feature Map

| PLAN_9 need | Existing surface | Decision |
|---|---|---|
| Local model config (§6) | `models.source = { kind:'provider', provider:'ollama'\|'openai_compatible', modelId, baseUrl }` | Ships today. Reuse verbatim. |
| Provider probe (§6) | `POST /models/providers/test`, `GET /models/providers` | Reuse. Extend catalog with capability flags (N0). |
| `listModels` / `getModelStats` (§9.1) | `GET /models`, `GET /models/:id/stats` | Reuse as read tools. |
| Model stage filter (§21.3) | `models.registry.stage` (migration `0029`) | Reuse. |
| `enableModelApi` / `disableModelApi` (§9.3) | `POST /models/:id/{enable,disable}-api` | Reuse behind an action request. |
| `updateModelStage` (§9.3) | `PATCH /models/:id { registry }` | Works, but has **no approval record / promotion audit** — build once in the models module (PLAN_8 P5), not in the assistant. |
| Logs / traces / metrics tools (§9.1) | `POST /telemetry/logs/search`, `/logs/histogram`, `/logs/facets`, `/traces/search`, `GET /telemetry/traces/:traceId`, `GET /services/:id/metrics` | Reuse. Assistant calls the **service layer**, not HTTP-to-self. |
| Alerts tools | `GET /alerts`, `/alerts/:id`, `/alert-rules` | Reuse. |
| Data source tools | `GET /data-sources`, connector test | Reuse; the connection test is a `write`-guarded route — treat as a read tool only if the caller already holds editor. |
| Streaming (§7) | `src/modules/realtime/routes.ts` exports `openStream` + SSE plumbing | Reuse the SSE writer; the ticket flow is for `EventSource` — the assistant streams over `fetch` (§N2). |
| Audit (§17) | `writeAudit()` in `src/lib/audit.ts` | Reuse for every message, tool call, approval. |
| Assistant metrics (§15) | `ibrahim-metrics` index (`kind: 'model.predict'` pattern) | Shipped (N5): `assistant.message` + `assistant.tool_call`, read back by `GET /assistant/stats`. |
| Workspace assistant settings (§14) | **missing** | New table (N1). `workspaces.metadata` jsonb exists but is not a settings surface — do not overload it. |
| Embeddings (§11) | `embed()` on `PredictionDriver` | Shipped (N4): Ollama `/api/embed` (+ legacy fallback), OpenAI-compatible `/v1/embeddings`, Gemini `batchEmbedContents`. |
| Vector store (§11) | **missing** | `pgvector` 0.8.0 is *available but not installed* on the Supabase DB. `pg_trgm` 1.6 **is** installed → lexical fallback exists. |

---

## 2. The One Blocking Design Decision

`POST /models/:id/predict` is a single-shot prediction API and cannot carry the assistant:

| predict does | assistant needs |
|---|---|
| `primaryText()` collapses inputs into one user message | multi-turn `messages[]` + system prompt |
| `validateInputs()` rejects anything outside the model's declared `inputs` schema | free-form conversation |
| `mapOutputs()` flattens the reply onto declared `outputs` | raw content + structured tool calls |
| `stream: false` hardcoded | SSE token streaming |
| no tool/function calling | the tool loop is the product |
| returns no token usage | §15 wants input/output token counts |
| requires `apiEnabled` + `predict:models` + per-model RPS | using a model internally must not force-publish a public predict endpoint |
| `MODEL_PREDICT_TIMEOUT_MS` = 30 s | a local 8B on CPU exceeds that on long answers |

**Resolution:** add `chat()` and `embed()` beside `predict()` on `PredictionDriver` in
[drivers.ts](../../backend-service/ibrahim-service/src/modules/models/drivers.ts). One driver registry, one vault
credential, one egress guard, one provider catalog — two call shapes.

---

## 3. Table-Level Check

### 3.1 Existing tables

| Table | Change | Risk |
|---|---|---|
| `models`, `model_versions` | **none** | — |
| `workspaces`, `workspace_members`, `api_tokens` | **none** (a new scope string appends to the `TOKEN_SCOPES` array, not to the schema) | — |
| `audit_events` | none — assistant rows use the existing `resourceType` / `action` columns | — |
| everything else | none | — |

PLAN_9 is **purely additive at the table level**. No column of an existing table is modified, widened or dropped.

### 3.2 New tables

| Table | Phase | Notes |
|---|---|---|
| `assistant_sessions` | N1 | `workspaceId`, `title`, `mode`, `scope` jsonb, `modelId` → `models.id`, `createdBy`, timestamps. Index `(workspace_id, updated_at desc)`. |
| `assistant_messages` | N1 | `workspaceId`, `sessionId`, `role`, `content`, `citations` jsonb default `[]`, `tokensIn`/`tokensOut`, `createdAt`. Index `(session_id, created_at)`. |
| `assistant_settings` | N1 | one row per workspace: `defaultModelId`, `fallbackModelId`, `embeddingModelId`, `allowCloudModels`, `maxToolCallsPerTurn`, `maxContextChunks`, `enabled`. Unique on `workspace_id`. |
| `assistant_tool_calls` | N3 | `workspaceId`, `sessionId`, `messageId`, `name`, `input` jsonb, `output` jsonb, `status`, `risk`, `error`, `startedAt`, `finishedAt`. |
| `assistant_context_documents` | N4 | **Shipped** (migration `0032`): `workspaceId`, `source`, `path`, `title`, `content`, `chunkIndex`, `embedding vector`, `metadata` jsonb, `contentHash`, timestamps. One row per *chunk*; unique on `(workspaceId, path, chunkIndex)` so re-indexing upserts in place. |
| `assistant_action_requests` | N6 | **Shipped** (migration `0034`): `workspaceId`, `sessionId`, `toolCallId`, `tool`, `title`, `description`, `risk`, `proposedInput` jsonb, `status`, `result` jsonb, `error`, `reason`, `createdBy`, `decidedBy`, `decidedAt`, timestamps. |

Conventions to follow (they are enforced by the rest of the repo, not optional):
`pgSchema('ibrahim')`, `uuid v7` ids, `timestamp({ withTimezone: true, mode: 'string' })`, `workspaceId` on **every**
table including children (so a tenant filter never needs a join), one migration per phase via `npm run db:generate`.

### 3.3 Extension

`assistant_context_documents.embedding` needs `CREATE EXTENSION IF NOT EXISTS vector;` — available (0.8.0), not yet
installed. Pin the dimension to the chosen embedding model (`nomic-embed-text` → 768, `mxbai-embed-large` → 1024);
changing models later means a new column + reindex, so record the model id and dimension in
`assistant_settings.embeddingModelId` and store `metadata.dim` on every row.

Fallback if the extension is refused in an estate: `pg_trgm` is installed — ship N4 with lexical retrieval and swap the
scorer later. Retrieval quality drops; nothing else changes.

### 3.4 Scopes

`TOKEN_SCOPES` in `src/modules/api-tokens/routes.ts` is append-only. Add **one**: `write:assistant`
(sessions, messages, approvals). Reads ride the existing `read:*`. Do **not** add per-tool scopes — a tool's authority
comes from the endpoint it calls, not from the assistant.

---

## 4. Gap Register

| # | Gap | Where | Phase | Size |
|---|---|---|---|---|
| G1 | No chat call path — `predict` is the wrong shape (§2) | `models/drivers.ts` | N0 | M |
| G2 | Catalog does not say whether an endpoint supports tools / streaming / embeddings | `models/providers.ts` | N0 | S |
| G3 | Streaming bypasses `providerFetch`, so it silently loses the SSRF guard unless written deliberately | `models/drivers.ts` | N0/N2 | S but **security-critical** |
| G4 | 30 s predict timeout is too short for local generation | `config.ts` | N0 | XS |
| G5 | No workspace assistant settings surface | new table | N1 | S |
| G6 | `EventSource` cannot POST, and the existing ticket flow is built for `EventSource` | `lib/api/realtime.ts` | N2 | S |
| G7 | No tool registry / JSON-schema tool definitions | new module | N3 | L |
| G8 | Endpoints without native tool calling (llama.cpp server, older gateways) need a prompted-JSON fallback loop | assistant tool loop | N3 | M |
| G9 | No result clamping/redaction layer for tool output | assistant tool executor | N3 | M |
| G10 | ~~No embeddings driver~~ | `models/drivers.ts` | N4 | **shipped** |
| G11 | ~~`pgvector` not installed~~ | Supabase | N4 | **shipped** — migration `0032` runs `CREATE EXTENSION IF NOT EXISTS vector` |
| G12 | ~~Doc indexer (chunk, hash, re-index on change)~~ | `assistant/indexer.ts` + `assistant-index` queue | N4 | **shipped** |
| G13 | ~~No per-workspace kill-switch / retention control~~ | `assistant_settings` + routes | N5 | **shipped** — kill switch in N1, `retentionDays` + the sweep in N5 |
| G14 | ~~`updateModelStage` has no approval record~~ | `models/service.ts` → `promoteModelStage` | N6 | **shipped** — role gate on production/archived + an append-only `model.stage.promote` audit record |
| G15 | Deciding *which* model is "the assistant model" when several are registered | `assistant_settings.defaultModelId` + UI picker | N1 | S |

---

## 5. Phases

### N0 — Chat capability in the model registry *(no new tables)* — **SHIPPED**

**Backend**
- Extend `PredictionDriver`: `chat(ctx): Promise<ChatResult>` and optional `chatStream(ctx): AsyncIterable<ChatDelta>`;
  `ChatResult = { content, toolCalls?, usage? }`.
- Implement for `ollama` (`/api/chat`, `stream:false|true`, `tools` when present) and the OpenAI-compatible factory
  (`/v1/chat/completions`) — that covers `openai_compatible`, `groq`, `together`, `openrouter`, `deepseek`, `mistral`,
  `xai`, `openai`. Add `anthropic` (`/v1/messages`) and `gemini` for cloud fallback. Others: no chat, catalog says so.
- Streaming reads the response body as a stream; it **must** call `assertModelEndpoint` first (G3). Put the guard in one
  shared `openProviderStream()` so no future driver forgets it.
- `ProviderMeta` gains `supportsChat`, `supportsTools`, `supportsStreaming`, `supportsEmbeddings` (G2).
- New `ASSISTANT_CHAT_TIMEOUT_MS` (default 120 000) — do not reuse the predict timeout (G4).
- Reuse the vault credential and `resolveBaseUrl` untouched.

**Acceptance**
- A registry row with `provider:'ollama'` answers a two-message conversation with a system prompt through `chat()`.
- A model with `apiEnabled: false` still works for chat (no coupling to the public predict API).
- A `baseUrl` in link-local space is refused on both the buffered and the streaming path — asserted by test.

**As built** — `providerFetch` was split into a `providerRequest` that returns the raw `Response`, so the
buffered path and `openProviderStream()` share one guard and one redirect loop; there is no second place a
socket is opened. Chat drivers: `ollama` (NDJSON stream), the OpenAI-compatible factory (SSE, tool-call
fragments reassembled by `index`), `anthropic` (system hoisted out of `messages`, `tool_use` /
`input_json_delta` accumulation) and `gemini` (`alt=sse`, registered `supportsTools: false`). Capability flags
live in one `CAPABILITIES` map in `providers.ts` rather than on all 17 catalog entries, so a provider that
gains a driver flips one line. `ChatContext.signal` is threaded through for N2's abort handle.

---

### N1 — Sessions, messages, one non-streaming turn — **SHIPPED** (migration `0030`)

**Backend** — new module `src/modules/assistant/` (routes · service · schemas · tools later), appended to
`apiModules` in `src/modules/index.ts`.
- Tables `assistant_sessions`, `assistant_messages`, `assistant_settings`.
- `GET/POST/DELETE /assistant/sessions`, `GET/POST /assistant/sessions/:id/messages`,
  `GET/PUT /assistant/settings`.
- A turn: load session → build system prompt (§12) → last N messages → `driver.chat()` → persist assistant message +
  usage → `writeAudit('assistant.message')`.
- Model resolution: `assistant_settings.defaultModelId` → must be a provider model in the same workspace; reject
  `upload`/`path` sources with a clear error. `allowCloudModels: false` restricts to `selfHosted` providers from the
  catalog (G15).

**Frontend**
- `lib/api/endpoints/assistant.ts` (types exactly as PLAN_9 §8), export from `lib/api/index.ts`,
  `hooks/api/useAssistant.ts`, `queryKeys.assistantSessions/...`.
- `app/assistant/page.tsx` + `components/assistant/{AssistantShell,AssistantThread,AssistantComposer,AssistantModeSelect}.tsx`.
- Model picker in the assistant settings drawer, sourced from `useModels()` filtered to provider sources, showing the
  same self-hosted badge the model form uses.

**Acceptance** — a user picks a local Ollama model and holds a multi-turn conversation that survives reload; no tools yet.

**As built** — `write:assistant` added to `TOKEN_SCOPES`; reads ride `read:*`. The turn writes the user
message *before* the provider call, so a failed turn is retryable rather than lost. `assistant_settings.enabled`
is enforced from N1 by a plugin-scoped `preHandler` that exempts the settings routes (G13 early). `?stream=true`
returns `streaming_unavailable` rather than silently answering buffered. Model resolution refuses an
`upload`/`path` source (`not_a_provider_model`), a provider with no chat driver (`model_not_chat_capable`) and a
hosted provider while `allowCloudModels` is false (`cloud_model_blocked`). The prompt states outright that no
tools are connected yet, so the model is not invited to invent live state. Tests: `test/assistant.test.ts`.

---

### N2 — Streaming — **SHIPPED**

- `POST /assistant/sessions/:id/messages?stream=true` → `text/event-stream`, reusing the SSE writer style from
  `modules/realtime/routes.ts`. Events: `delta`, `message`, `error`, `done`.
- Frontend streams with `fetch` + `ReadableStream` reader (credentials included) rather than `EventSource`, because the
  turn is a POST with a body (G6). Keep an abort handle; cancel on unmount and on a "stop" button.
- Persist the partial message on client disconnect so a dropped stream is not a lost turn.

**Acceptance** — tokens appear progressively; aborting mid-stream leaves a coherent stored message.

**As built** — the SSE writer is hand-rolled in the assistant module rather than borrowed from the realtime
hub: this is a per-request stream with no channel, no fan-out and no replay. Frames are `message` (each
persisted row — the user's first, the reply last), `delta`, `error`, `done` (`{ latencyMs, aborted }`), plus
`: hb` keepalives on `REALTIME_HEARTBEAT_MS` so a silent local model does not look like a dead socket. Because
the headers are already out, a provider failure is an `error` frame, not a status code — the user message still
survives for a retry. Hang-up detection listens on **`reply.raw`**, not `req.raw`: fastify has already consumed
the JSON body, so the request's own `close` has gone by before the turn starts. On abort the turn keeps
running server-side long enough to persist what arrived, stamped `finishReason: 'aborted'` (nothing is stored
when not a single token made it). `runTurn` and `runTurnStreaming` share `prepareTurn`/`finishTurn`, so both
paths write the same rows. Frontend: `requestStream()` added beside `request()` in `lib/api/client.ts` (same
auth/workspace/idempotency handling, raw `Response` back), `streamAssistantMessage()` parses the frames, and
`useAssistantStream()` holds the in-flight text plus the abort handle — it settles on the refetched rows before
dropping the local echo, so the answer never blinks out between the last token and the refetch.

---

### N3 — Read-only tool executor — **SHIPPED** (migration `0031`)

- `assistant_tool_calls` table + tool registry: `{ name, description, risk, inputSchema (zod → JSON Schema), run(ctx, input) }`.
- V1 tool set (PLAN_9 §18): `listDataSources`, `getDataSourceStatus`, `searchLogs`, `searchTraces`, `getTrace`,
  `listServices`, `getServiceMetrics`, `listAlerts`, `getAlert`, `listModels`, `getModelStats`, `listDashboards`,
  `listWorkflows`. `listServices` was added after the fact: `getServiceMetrics` shipped without a way to enumerate
  services, so a model asked about services in general had to guess a name — and a guessed name is a not-found the
  user reads as the assistant seeing nothing. Every read that takes a subject now has a list beside it.
- Each `run()` calls the **service function** of the owning module with the caller's `workspaceId` and role — never
  HTTP-to-self, never raw SQL (G7).
- Executor duties (G9): clamp `limit` (`MAX_ASSISTANT_LOG_RESULTS = 100`), cap total tool output bytes per turn, cap
  tool calls per turn from `assistant_settings.maxToolCallsPerTurn`, strip known secret-bearing fields, truncate long
  strings with an explicit marker so the model knows it was truncated.
- Tool-calling loop: native `tools` for endpoints where `supportsTools` — otherwise a prompted-JSON protocol with
  one retry, then give up gracefully (G8).
- Text-written tool calls are read on **both** paths. `supportsTools` is a property of the endpoint, not of the model
  behind it: a local model served over a tool-capable API often writes the call as content instead of using the tool
  channel, and reproduces whichever shape it was trained on — `{"tool",…}`, `{"name","parameters"}`,
  `{"type":"function",…}`, `{"name","arguments":"<json string>"}` or `{"function":{…}}`. All five parse; on the native
  path a recovered call counts only if it names a tool the turn actually offers, and its text is dropped from the
  transcript rather than echoed back. Until this landed the reply was taken as the answer, so the user saw the raw
  JSON and "answered without reading any live data".
- Streaming holds back a round whose first non-whitespace character is `{` or a fence, and flushes it only once it
  turns out not to be a tool call — otherwise protocol JSON streams into the chat before anything can classify it.
- Schema example values (`your_app_name`, `service_name`, `<id>`) are refused as identifiers, with the matching list
  tool named in the failure: a model that does not know the subject guesses one from the description, and the
  not-found that follows reads as "it does not exist".
- Citations built from tool results (log doc id, trace id, alert id, model slug) with hrefs into the existing pages.

**Acceptance** — "which production model has the highest error rate?" returns an answer where every number came from a
recorded tool call, visible in the timeline, with links that open the model.

**As built** — `tools.ts` holds the twelve tools, `executor.ts` the loop and the guards. Two deviations from the
plan text, both deliberate:

- *Service functions where they exist, compact projections where they do not.* Single-object reads go through the
  owning module's loader (`loadAlert`, `loadSource`, `loadService`, `loadModelBySlugOrId`) and its serializer where
  one masks secrets (`serializeSource`, `serializeModel`); `modelStats` was **extracted from the models route into
  `models/service.ts`** so the tool and `GET /models/:id/stats` cannot drift. List tools read the owning module's
  table through drizzle and project six or so fields rather than reusing the routes' full serializers — those live
  in `routes.ts`, and a 40-field workflow object would spend the whole byte budget on two rows while telling the
  model less. No tool runs free-form SQL, and none goes HTTP-to-self.
- *Each tool declares both a zod input and a hand-written JSON Schema.* The schema is prompt surface: a small local
  model needs a short, well-described one, not a faithful projection of an internal type. zod validates whatever the
  model actually sends.

Guards (G9): arrays capped at `ASSISTANT_MAX_TOOL_RESULTS` (100) with an explicit "N more items omitted" entry,
strings cut at `ASSISTANT_TOOL_STRING_LIMIT` with a marker, credential-shaped keys replaced with `[redacted]`,
and a per-turn `ASSISTANT_MAX_TOOL_OUTPUT_BYTES` budget that truncates on bytes and says so. Calls per turn come
from `assistant_settings.maxToolCallsPerTurn`; **0 disables tools entirely** and the prompt reverts to the N1
"no tools connected" contract. When the budget runs out the transcript gets an explicit notice and the final
answer is produced without tools.

Fallback (G8): providers the catalog marks `supportsTools: false` get the tool catalogue rendered into the system
prompt plus a strict single-object JSON protocol, parsed with fenced-block tolerance, one corrective retry, then a
graceful give-up. Native endpoints stream their tool rounds (a preamble like "checking the logs" is worth showing);
prompted ones cannot, because whether a reply is an answer or a protocol message is only knowable once it is whole.

A failed tool — unknown name, invalid input, a module error — is handed back to the model as a result, not raised:
it can correct itself, and the failure is still recorded. Citations are built per tool from the real result and
deduped onto the message; the UI labels an answer with zero tool calls as unsourced.

---

### N4 — RAG over project docs — **SHIPPED**

- `CREATE EXTENSION vector` (G11) + `assistant_context_documents` (migration `0032`).
- `embed()` driver method beside `chat()`/`predict()` (G10): Ollama `/api/embed` with a `/api/embeddings` fallback for
  hosts older than 0.3.4, OpenAI-compatible `/v1/embeddings` (ordered by the reported `index`, not arrival), Gemini
  `batchEmbedContents`. Same vault credential, same `providerFetch`, same egress guard. A ragged or non-numeric vector
  is a 502 at the source rather than a row nobody can rank.
- Indexer (G12): `ASSISTANT_DOCS_DIR` names the roots (comma-separated — one deployment can index the service and the
  frontend repo), `*.md` anywhere plus `*.ts` under an `endpoints` folder. Headings are the primary chunk boundary and
  the heading trail is prepended to the chunk text, so a chunk is self-describing; oversized sections hard-wrap with
  overlap. Chunks are hashed, and a chunk is re-embedded only when its text moved **or** its vector came from a
  different embedding model. A `assistant-index` BullMQ job per workspace, triggered from the UI; run state lives in
  Redis (it is job progress, not data).
- Retrieval: top-K by cosine, K from `assistant_settings.maxContextChunks`, injected as a clearly-labelled context
  block the prompt is told to treat as *documentation, not live state* — and told explicitly that a tool result wins
  when the two disagree. Only the documents the answer marked `[doc:N]` become citations, so the citation list means
  "this is where it came from", not "retrieval ran".
- Fallback: no embedding model, an unreachable one, or a dimension mismatch each drop to Postgres full-text ranking
  (`websearch_to_tsquery`, core PG rather than `pg_trgm` — no extension has to be on the connection's `search_path`)
  and mark the result degraded with a reason the UI shows.
- The `embedding` column is deliberately dimensionless: the embedding model is a per-workspace setting, so a
  `vector(768)` typmod would pin the estate to one model. Every row carries `metadata.dim` and retrieval filters on it.
  The cost is no ivfflat/hnsw index — acceptable while each query is already scoped to one workspace's chunks.

**Acceptance** — "how does the workflow dual-control approval work?" answers from `WORKFLOW_DAG.md` with a citation; a
question about live state still prefers a tool result over a doc.

---

### N5 — Observability, audit, governance — **SHIPPED**

- `assistant.message` and `assistant.tool_call` documents into the shipped `ibrahim-metrics` datastream with
  `service.name = "ibrahim-assistant"`, latency, model id, provider, token counts, tool name, risk, error — and the
  turn's retrieval mode, so "why was that answer thin?" is a number rather than a guess. Same document shape
  `model.predict` already uses: one more `kind`, aggregated on read, no new index or template. Writes are
  fire-and-forget; a dead event store costs a metric, never a turn. `assistant.action_request` lands with N6.
- Audit rows: one `assistant.message` per turn (both the buffered and the streamed path go through one recorder — a
  turn that is only recorded when it happens to be buffered is not observability) **and one `assistant.tool_call` per
  call**, carrying the tool, its input, status, duration and the caller as actor.
- `GET /assistant/stats?range=1h|6h|24h|7d|30d` — turns, error rate, p50/p95 model latency, tokens, tool-call count,
  tool failure rate, a turns-per-bucket series, most-used tools with per-tool failures and p95, retrieval mix and
  per-model latency. Degrades to `available: false` with zeros when the event store cannot be read, so absence never
  renders as health.
- Kill switch (G13): unchanged from N1, plus `/assistant/stats` joins `/assistant/settings` on the exempt list — the
  first thing an admin does after disabling the assistant is look at why.
- `assistant_settings.retentionDays` (migration `0033`, 0 = keep forever) + a fleet retention sweep on the
  `assistant-jobs` queue: purges messages and tool calls past the window, drops the sessions that are left empty, and
  audits every purge that actually removed something. Workspaces that never set a window are not visited at all.
- **Deviation from the plan bullet:** the health surface is an aggregation route plus a right-panel view built from the
  Recharts primitives already in the app, *not* a row in the dashboards module. Dashboard panels resolve through a
  `datasets → sourceId` connector, and the platform's own event store is not a registered connector in a workspace —
  wiring one would mean handing every viewer a data source pointed at internal telemetry. `GET /models/:id/stats` and
  `GET /services/:id/metrics` are the shipped precedent for internal telemetry, and this follows them. No new charting
  stack was added, which is what the bullet was protecting.

**Acceptance** — an admin can disable the assistant workspace-wide and see requests/hour, tool failure rate and model
latency without instrumenting anything else.

---

### N6 — Drafts + action requests — **SHIPPED**

- `assistant_action_requests` (migration `0034`) + `GET /assistant/action-requests`, `GET /:id`,
  `POST /:id/approve`, `POST /:id/reject`.
- Draft tools (`draftAlertRule`, `draftDashboard`, `draftWorkflow`) run **in the turn**, because what they make is inert
  by construction: a disabled rule never evaluates, a paused workflow never schedules, a dashboard only draws. The model
  can be wrong and nothing happens.
- Write tools (`createAlertRule`, `createDashboard`, `createWorkflow`, `runWorkflow`, `enableModelApi`,
  `updateModelStage`) are **never executed by the executor**, whatever the model asked for: the call becomes an action
  request and the model is handed a `requires_approval` result telling it plainly that nothing changed. Approval calls
  the tool's `execute`, which calls the owning module's service function.
- **The extraction that makes that true.** Creation logic lived inside the HTTP routes, so "call the existing endpoint's
  service function" did not have a function to call. Each one was lifted out, with the route now calling it too:
  `alerts/create.ts` (`createAlertRule` + `validateRefs`), `dashboards/service.ts` (`createDashboard` +
  `validatePanelRefs`), `workflows/create.ts` (`createWorkflow` + `assertDag` + `validateRefs` +
  `assertMaterializePermission` + the two ref validators), `models/service.ts` (`setModelApiEnabled`,
  `promoteModelStage`). Each takes an actor, **re-reads the caller's role from the database** through the new
  `requireMemberRole` (a preHandler cannot guard a non-HTTP caller), and writes the module's own audit row — which is
  what gives an approved action the second audit trail the acceptance asks for.
- Approval gates, three of them and none is the request row: the route is editor-only; the request's own risk raises the
  floor (`dangerous` → admin); the module function re-checks. A request that outlived a role change fails at approval.
- A module refusal is a **decision that produced nothing**: the row goes `failed` with the message and the route answers
  409. A request marked approved that created nothing would be the worst of both records.
- G14 (the model-promotion record) is `promoteModelStage`: promoting to `production` or `archived` needs admin,
  `governance.approvalRequired` demands a note on a production promotion, and the from → to transition lands in
  `audit_logs`, which is append-only (§22.10) and mirrored to the event store. A dedicated table would duplicate that
  until PLAN_8 needs more of it.
- The tool catalogue is role-scoped: a viewer is offered reads only, and a session with no write path refuses a write
  call outright rather than silently downgrading it.

**Acceptance** — an approved "create alert rule" produces exactly the row the manual UI would, with two audit trails
(assistant intent + module action); a rejected one leaves nothing behind.

---

### N7 — Scoped sessions + contextual entry points — **SHIPPED** *(no new tables)*

- `scope` on the session drives retrieval recipe and default tool subset: `application` (PLAN_6 failure catalog,
  build logs, deploy timeline), `cluster` (PLAN_5 K1/K2 read model, RBAC-checked), `alert`, `service`, `page` (PLAN_3
  writing tools), `model`, `datasource`.
- Entry points: "Explain this" buttons on `/logs`, `/traces/[traceId]`, `/observe/[id]`, `/alerts`, `/apps/[id]`,
  `/models`, `/data-sources` — each opens the same assistant with a pre-filled scope, in the right panel via
  `useLayoutStore().setRightPanel`.

**Acceptance** — the app-scoped drawer and `/assistant` are the same session store, the same tools and the same audit.

**As built** — `scope.ts` is the only file that reads the `scope` column N1 has been storing, and it gives it exactly
three meanings, none of them a new authority:

- *A tool subset.* Every recipe names its tools plus a cross-cutting core (`searchLogs`, `listAlerts`,
  `listServices`, `getServiceMetrics`), and the result is **intersected with `toolsFor(role)`** — so a viewer in an alert drawer is
  offered the alert reads and not `createAlertRule`, exactly as on `/assistant`. The subset gates execution as well as
  offering: a model that names a tool this drawer does not have is told which ones it does, which is correctable,
  rather than being quietly handed it.
- *A retrieval recipe.* The question retrieves as before, and the subject gets a second, smaller pass
  (`retrieveForScope`). It is a separate query rather than extra words on the user's, because concatenation damages
  both paths — appended terms dilute an embedding, and `websearch_to_tsquery` **ANDs** them, so a thin lexical result
  would become no result.
- *A brief.* A scoped turn runs the scope's primary read first (`getApplication`, `getAlert`, `getCluster`, …) through
  the same `runTool` the loop uses, so it is redacted, clamped, recorded in `assistant_tool_calls`, cited and audited
  identically — and it costs one of the turn's tool calls, because it is one. It is pinned into the system prompt
  rather than injected as a `role: 'tool'` message: an OpenAI-compatible endpoint rejects a tool message that does not
  answer a preceding `tool_calls`. It repeats every turn on purpose — history replays only user and assistant
  messages, and a drawer whose subject changed state must not answer from the first turn's snapshot.

The scopes PLAN_6 and PLAN_5 named had no tools at all, so N7 added ten reads in two files beside `tools.ts`, one per
owning module and under the N3 rules (module loaders and serializers, compact projections, no HTTP-to-self, no SQL):
`tools.apps.ts` — `listApplications`, `getApplication`, `listAppFailures`, `getAppLogs`, `getAppTimeline`,
`listDeployments`; `tools.k8s.ts` — `listClusters`, `getCluster`, `listClusterResources`, `getResourceEvents`.

**On "RBAC-checked".** `k8s_role_bindings` gates *operations* through `assertOperationAllowed`; shipped k8s **reads**
are gated by workspace role plus `read:k8s` and are not namespace-scoped. The cluster tools inherit that exactly —
they read what the caller already reads in the UI — and the assistant offers no operation, so there is nothing here
for a binding to gate. If PLAN_5 later narrows reads per namespace, `tools.k8s.ts` changes with it rather than
inventing a second, weaker rule now.

New surface: `GET /assistant/scopes` (the recipes, role-aware), `GET /assistant/tools?scope=<kind>`,
`GET /assistant/sessions?scopeKind&scopeId` — which is what makes reopening a drawer *continue* its conversation
instead of stacking empty sessions — and `scope` on `PATCH /assistant/sessions/:id`, where re-pointing at another
subject of the same kind is allowed and changing the **kind** is a 409 (`scope_kind_immutable`): the kind selects the
tool set, so changing it would answer a thread's history under tools it never had.

Frontend: `AssistantScopePanel` in the right panel is the same hooks, the same streamed turn and the same
`SessionActionRequests` as the page — the drawer's link hands the session to `/assistant?session=<id>`, and a scoped
session shows its subject as a badge there. `ExplainWithAssistant` is the one entry point component, wired into the
seven pages the plan names plus `/kubernetes/clusters/[id]` (the scope with the most tools behind it). The button
passes only the scope — no page assembles a prompt or pre-bakes a description of its own data. Tests:
`test/assistant.test.ts` → *PLAN_9 N7*.

---

## 6. MVP Cut

`N0 → N1 → N2 → N3` is the smallest thing worth shipping: a local model, a real conversation, and answers grounded in
live platform data with visible tool calls. N4 makes it knowledgeable, N5 makes it operable, N6 makes it useful for
change. Do not start N6 before N5 — an approval flow with no audit dashboard is worse than no approval flow.

---

## 7. Risk Register

| Risk | Mitigation |
|---|---|
| Streaming path skips the egress guard | One shared `openProviderStream()` that asserts before opening; test asserts a link-local URL is refused on the stream path too |
| Assistant becomes a privilege-escalation route | Tools call module service functions with the caller's identity; no service-account path exists anywhere in the module |
| Small local models hallucinate state | Prompt contract (§12) + tool-result-only claims + citations; answers with zero tool calls are labelled as such in the UI |
| Endpoint cannot do tool calling and silently answers prose | Capability flags gate the model picker; prompted-JSON fallback with a hard failure message rather than a fake answer |
| Secrets reach a prompt through a tool result | Tools return serializer output, never raw rows; a redaction pass runs over every tool result before it enters the prompt |
| Doc RAG drifts from reality and out-argues live data | Context block is labelled documentation; prompt orders tool results above retrieved text |
| Token/latency cost of local models blows up a turn | Per-turn tool-call cap, output byte cap, `ASSISTANT_CHAT_TIMEOUT_MS`, abortable streams |
| Embedding dimension locked in too early | Record model + dim per row; a model change is a new column and a re-index, not a data loss |
| Cloud model leaks tenant context when someone flips the setting | `allowCloudModels` defaults false; the composer shows which provider will receive the context whenever the model is not `selfHosted` |

---

## 8. What PLAN_9 Must Not Do

Restating §4.2 as build constraints, because each one is cheap to violate accidentally:

- No `assistant_models` table, no assistant-side `baseUrl`/`apiKey` field.
- No second copilot per module — scope, not fork.
- No tool that runs free-form SQL, shell or kubectl.
- No mutating tool that writes a table directly instead of calling the owning module.
- No prompt, embedding or log line that carries a decrypted secret.
- No cross-workspace retrieval, including "shared" doc chunks.
