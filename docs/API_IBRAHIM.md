# Ibrahim Service — API Documentation

> Internal control-plane API for the Ibrahim platform: workspaces, data sources, query proxy,
> saved searches, observability, workflows, alerts, dashboards, pipelines (CI/CD + edge),
> deployments, an API builder, an ML model registry, state machines, an app marketplace, and
> infrastructure management.
>
> **Stack:** Fastify 5 · Drizzle ORM (Postgres) · Redis (sessions, rate-limit, idempotency, realtime) · Zod validation · BullMQ workers.

- **Base URL:** `/api/v1` (all endpoints below are under this prefix **unless marked "root-mounted"**).
- **OpenAPI spec:** `GET /api/v1/openapi.json` (generated live via `@fastify/swagger`).
- **Root-mounted (no `/api/v1` prefix):** health/ops (`/healthz`, `/readyz`, `/metrics`),
  shared dashboards (`/shared/dashboards/*`), and API-builder runtime endpoints (user-defined).

---

## 1. Authentication

Two credential types resolve into the same `req.auth` context (`onRequest` hook):

| Method | How | Carries |
|--------|-----|---------|
| **Session cookie** | `Cookie: ibrahim_sid=<sid>` (set by `/auth/login`, `/auth/register`, OIDC) | user identity; workspace role governs authorization |
| **API token** | `Authorization: Bearer ibr_<token>` | user identity **bound to one workspace** + a fixed **scope** set |

- Session cookies: `httpOnly`, `SameSite=Lax`, `Secure` in production. Sessions stored in Redis.
- API tokens: SHA-256 hashed at rest; support `expiresAt` and revocation; `lastUsedAt` updated best-effort.
- A token is valid for **exactly one workspace** — using it against a different `X-Workspace-Id` → `403`.

## 2. Workspace scoping

Almost every resource is workspace-scoped. Select the workspace with the header:

```
X-Workspace-Id: <workspace-id>
```

- Required on any route guarded by `requireRole(...)`. Missing it → `400 workspace_required`.
- Non-membership is reported as `404 not_found` (existence is not leaked).

## 3. Authorization (roles + scopes)

**Roles** (ascending): `viewer` < `editor` < `admin` < `owner`. Route guards state a *minimum* role.

**Scopes** apply to **API tokens only** (session auth is governed purely by role). Scope format is
`read:<domain>` / `write:<domain>`. Wildcards: `<domain>:*`, and `read:*` satisfies any `read:` scope.

Common per-module guard pairing (what "Auth" lines below reference):

| Guard | Role | Scope |
|-------|------|-------|
| `read`  | viewer | `read:<domain>` |
| `write` | editor | `write:<domain>` |
| `admin` | admin  | `write:<domain>` |

Domains: `connectors`, `alerts`, `workflows`, `pipelines`, `deployments`, `models`, `infra`,
`endpoints`, `apps`, `observe`, `dashboards`, plus the search/dataset/visualization domains per module.

## 4. Request conventions

- **Content type:** `application/json` for bodies (multipart for model/upload endpoints where noted).
- **Idempotency:** every mutating request (`POST`/`PUT`/`PATCH`/`DELETE`) accepts an
  `Idempotency-Key` header. Retries with the same key replay the original response (24h TTL).
  Same key + different payload → `409 idempotency_key_reuse`.
- **Rate limiting:** opt-in per route. API-token requests share one bucket per token; others key by IP.
  Login is throttled 10/min per `IP+email`.

## 5. Pagination

List endpoints are cursor-paginated.

- **Query:** `limit` (default `50`, max `200`), `cursor` (opaque, from previous page).
- **Response:** `{ "items": [...], "nextCursor": "<opaque>" | null }`.
- Cursor encodes `(createdAt, id)` of the last row; results are `(created_at, id)` descending.
- A malformed cursor → `400 invalid_cursor`.

## 6. Error envelope

All errors share one shape:

```json
{ "error": { "code": "string", "message": "human readable", "details": { } } }
```

| Status | Representative codes |
|--------|----------------------|
| 400 | `validation_error`, `bad_request`, `invalid_cursor`, `workspace_required` |
| 401 | `unauthorized` |
| 403 | `insufficient_role`, forbidden token workspace/scope |
| 404 | `not_found` |
| 409 | `idempotency_key_reuse`, `email_taken`, other conflict codes |
| 429 | `rate_limited` |
| 500 | `internal_error` |

`validation_error` responses include `details.issues` (Zod issue array).

---

# Endpoints

**Contents**

- **Identity & access:** [Authentication](#authentication) · [Workspaces](#workspaces) · [API Tokens](#api-tokens) · [Secrets](#secrets)
- **Data:** [Data Sources](#data-sources) · [Query Proxy](#query-proxy) · [Saved Searches](#saved-searches) · [Datasets](#datasets)
- **Visualization:** [Visualizations](#visualizations) · [Dashboards](#dashboards) · [Shared Dashboards](#shared-dashboards-public-mounted-at-root--no-apiv1-prefix)
- **Observability:** [Observe](#observe) · [Overview](#overview) · [Topology](#topology) · [Alerts](#alerts) · [Realtime](#realtime)
- **Automation:** [Workflows](#workflows) · [State Machines](#state-machines)
- **CI/CD & edge:** [Pipelines](#pipelines) · [Pipelines — Git](#pipelines--git) · [Pipelines — Edge/Analytics](#pipelines--edgeanalytics) · [Pipelines — Webhooks](#pipelines--webhooks)
- **Delivery:** [Deployments](#deployments) · [Apps (Marketplace)](#apps-marketplace)
- **API Builder:** [API Builder](#api-builder) · [Runtime endpoints](#api-builder--runtime-user-defined-endpoints)
- **ML:** [Models](#models)
- **Infra & ops:** [Infra](#infra) · [Cloud Accounts](#cloud-accounts) · [Health & Ops](#health--ops)

---

### Authentication

#### `POST /api/v1/auth/register`
Create a new user account plus a personal workspace (owner membership) and start a session.
- **Auth:** public/none
- **Path params:** none
- **Query:** none
- **Body:** `email` — string (email), `password` — string (8–200 chars), `name` — string (1–120 chars)
- **Response:** `201` `{ user: { id, email, name } }`
- **Notes:** Sets `ibrahim_sid` session cookie (httpOnly, sameSite=lax, secure in prod). Argon2id-hashes the password. Auto-creates a workspace named `"<name>'s workspace"` with the user as owner. Writes `auth.register` audit event. `409 email_taken` if the email already exists.

#### `POST /api/v1/auth/login`
Authenticate with email/password and start a session.
- **Auth:** public/none
- **Path params:** none
- **Query:** none
- **Body:** `email` — string (email), `password` — string (8–200 chars)
- **Response:** `200` `{ user: { id, email, name } }`
- **Notes:** Sets `ibrahim_sid` session cookie. Rate limited to 10 requests/minute keyed per `ip:email`. `401` on unknown user or bad password (same message, no user enumeration). Writes `auth.login` audit event against the user's first workspace membership (if any).

#### `POST /api/v1/auth/logout`
End the current session.
- **Auth:** public/none (acts on the `ibrahim_sid` cookie if present)
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** `200` `{ ok: true }`
- **Notes:** Destroys the Redis session for the cookie and clears the `ibrahim_sid` cookie. No-op safe if no session cookie is set.

#### `GET /api/v1/auth/me`
Return the authenticated user and all their workspace memberships.
- **Auth:** session only (`app.requireAuth`; also accepts a bearer token)
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** `200` `{ user: { id, email, name, avatarUrl }, workspaces: [{ id, name, slug, role }] }`
- **Notes:** `401` if the resolved user no longer exists.

#### `GET /api/v1/auth/oidc/:provider/start`
Begin an OIDC/OAuth2 login by redirecting to the provider's authorization URL.
- **Auth:** public/none
- **Path params:** `provider` — string, one of `google` (OIDC) or `github` (OAuth2)
- **Query:** none
- **Body:** none
- **Response:** `302` redirect to the provider's auth URL (with `client_id`, `redirect_uri`, `response_type=code`, `scope`, `state`)
- **Notes:** Generates a random `state`, stored in Redis (`oidc:state:<state>`) with 600s TTL. `404` if the provider is unknown; `400 provider_not_configured` if the provider's client id/secret env vars are unset.

#### `GET /api/v1/auth/oidc/:provider/callback`
Complete the OIDC/OAuth2 flow: exchange the code, upsert the user, start a session.
- **Auth:** public/none
- **Path params:** `provider` — string (`google` | `github`)
- **Query:** `code` — string (authorization code, required), `state` — string (CSRF state, required)
- **Body:** none
- **Response:** `302` redirect to `config.PUBLIC_URL`
- **Notes:** Validates `state` against the stored Redis value (single-use, via `getdel`). Exchanges the code for an access token, fetches the provider profile, then links by existing OAuth account → verified email → otherwise creates a new user (and a personal owner workspace). Sets `ibrahim_sid` session cookie. `400 oidc_invalid` if code/state missing; `401` on invalid state or failed token/userinfo exchange.

### Workspaces

Membership on workspace routes is checked against the workspace id in the path (not the `X-Workspace-Id` header). Non-members receive `404` (workspace existence is never leaked). Bearer tokens are rejected with `404` unless the token's workspace matches the path id.

#### `GET /api/v1/workspaces`
List the workspaces the caller belongs to.
- **Auth:** session only (`app.requireAuth`; bearer token also accepted)
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** `200` `{ items: [{ id, name, slug, role }] }`

#### `POST /api/v1/workspaces`
Create a new workspace with the caller as owner.
- **Auth:** session only (`app.requireAuth`)
- **Path params:** none
- **Query:** none
- **Body:** `name` — string (1–120 chars)
- **Response:** `201` `{ id, name, slug, role: 'owner' }`
- **Notes:** Slug is derived from the name and de-duplicated. Writes `workspace.create` audit event.

#### `DELETE /api/v1/workspaces/:id`
Delete a workspace.
- **Auth:** owner (membership on the path workspace, min role `owner`)
- **Path params:** `id` — string, workspace id
- **Query:** none
- **Body:** none
- **Response:** `204` no content
- **Notes:** Writes `workspace.delete` audit event. `404` for non-members; `403` for non-owner members.

#### `GET /api/v1/workspaces/:id/members`
List the members of a workspace.
- **Auth:** viewer (membership min role `viewer`)
- **Path params:** `id` — string, workspace id
- **Query:** none
- **Body:** none
- **Response:** `200` `{ items: [{ userId, email, name, role, createdAt }] }`
- **Notes:** `404` for non-members.

#### `POST /api/v1/workspaces/:id/members`
Add an existing user to a workspace by email.
- **Auth:** admin (membership min role `admin`)
- **Path params:** `id` — string, workspace id
- **Query:** none
- **Body:** `email` — string (email), `role` — enum `owner` | `admin` | `editor` | `viewer`
- **Response:** `201` `{ userId, role }`
- **Notes:** Granting the `owner` role requires the actor to be an owner (`403` otherwise). `404 user` if no user with that email exists; `409 already_member` if already a member. Writes `member.add` audit event.

#### `PATCH /api/v1/workspaces/:id/members/:userId`
Change a member's role.
- **Auth:** admin (membership min role `admin`)
- **Path params:** `id` — string, workspace id; `userId` — string, target user id
- **Query:** none
- **Body:** `role` — enum `owner` | `admin` | `editor` | `viewer`
- **Response:** `200` `{ userId, role }`
- **Notes:** Any change to or from the `owner` role requires the actor to be an owner (`403`). Demoting the last remaining owner is rejected with `409 last_owner`. `404 member` if the target is not a member. Writes `member.role_change` audit event (with `from`/`to`).

#### `DELETE /api/v1/workspaces/:id/members/:userId`
Remove a member, or leave the workspace yourself.
- **Auth:** viewer if removing yourself (self-leave); otherwise admin
- **Path params:** `id` — string, workspace id; `userId` — string, target user id
- **Query:** none
- **Body:** none
- **Response:** `204` no content
- **Notes:** Removing another owner requires the actor to be an owner (`403`). The last remaining owner cannot leave or be removed (`409 last_owner`). `404 member` if the target is not a member. Writes `member.remove` audit event (with `role`, `selfLeave`).

### API Tokens

All token-management routes are credential-class: they require role `admin` (via `app.requireRole('admin')`, resolved against `X-Workspace-Id`) **and** session authentication — a bearer API token cannot manage tokens (`403` if `req.auth.kind !== 'session'`).

#### `GET /api/v1/api-tokens`
List active (non-revoked) API tokens for the current workspace.
- **Auth:** admin + session only
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** `200` `{ items: [{ id, name, scopes, lastUsedAt, expiresAt, revokedAt, createdAt }] }`
- **Notes:** Never returns token plaintext or hashes. Scoped to the header-selected workspace.

#### `POST /api/v1/api-tokens`
Create a new API token and return its plaintext exactly once.
- **Auth:** admin + session only
- **Path params:** none
- **Query:** none
- **Body:** `name` — string (1–120 chars), `scopes` — non-empty array of enum (`read:*`, `write:workflows`, `run:workflows`, `write:connectors`, `read:alerts`, `write:alerts`, `run:pipelines`, `deploy:*`, `predict:models`, `invoke:apis`, `write:state-machines`, `write:infra`), `expiresAt` — ISO 8601 datetime string (optional)
- **Response:** `201` `{ id, name, scopes, lastUsedAt, expiresAt, revokedAt, createdAt, token }`
- **Notes:** `token` (prefix `ibr_`) is the plaintext, shown only in this response; only its SHA-256 hash is stored. Accepts `Idempotency-Key` header. Writes `token.create` audit event (with `name`, `scopes`).

#### `DELETE /api/v1/api-tokens/:id`
Revoke an API token.
- **Auth:** admin + session only
- **Path params:** `id` — string, token id
- **Query:** none
- **Body:** none
- **Response:** `204` no content
- **Notes:** Soft-revoke (sets `revokedAt`); scoped to the current workspace and only affects not-already-revoked tokens. `404` if no matching active token. Accepts `Idempotency-Key` header. Writes `token.revoke` audit event.

### Secrets

#### `POST /api/v1/secrets/:id/reveal`
Reveal the plaintext value of a stored secret.
- **Auth:** admin + session only (credential-class; bearer tokens rejected with `403`)
- **Path params:** `id` — string, secret id
- **Query:** none
- **Body:** none
- **Response:** `200` `{ id, ownerType, ownerId, key, value }`
- **Notes:** Scoped to the current (`X-Workspace-Id`) workspace. Fetches plaintext from the vault by the secret's owner/key. `404 secret` if the secret is not found in the workspace or the vault returns no value. Writes `secret.reveal` audit event (resourceType = the secret's owner type; metadata includes `secretId`, `key`). Accepts `Idempotency-Key` header.


---

### Data Sources

Connector CRUD, connection testing, and schema introspection. All paths mounted under `/api/v1`. Workspace-scoped (`X-Workspace-Id` required). Mutating requests accept `Idempotency-Key`.

Guards: `read` = `requireRole('viewer')` + `requireScope('read:connectors')`; `write` = `requireRole('editor')` + `requireScope('write:connectors')`.

Shared shapes:
- **Secrets (write):** `Record<string, string | null>` — PATCH semantics: absent key = keep, `null` = clear, string = replace. Keys validated against the connector type's declared `secretKeys`; unknown keys → 400 `unknown_secret_keys`.
- **Config:** `Record<string, unknown>`, re-validated against the per-type spec in the connector registry (each type has a strict zod object; e.g. `elasticsearch` requires `url`, `postgresql`/`mysql` require `host`/`database`/`username`, etc.). Values normalize to strings.
- **Source object (response):** `{ id, workspaceId, slug, name, type, category, status, statusMessage, lastCheckedAt, config, secrets, createdBy, createdAt, updatedAt }`. `secrets` is masked as `{ [key]: { set: boolean, secretId? } }` — plaintext never serialized.

#### `GET /api/v1/data-sources`
List data sources in the workspace (cursor-paginated).
- **Auth:** viewer + `read:connectors`
- **Path params:** none
- **Query:** `type` (string, optional), `status` (`connected` | `error` | `unknown`, optional), `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (string, optional)
- **Body:** none
- **Response:** `{ items: Source[], nextCursor: string | null }`

#### `POST /api/v1/data-sources`
Create a new data source.
- **Auth:** editor + `write:connectors`
- **Path params:** none
- **Query:** none
- **Body:** `slug` (string, 1–64, `^[a-z0-9][a-z0-9-]*$`), `name` (string, 1–120), `type` (enum of registered connector types), `config` (record, default `{}`), `secrets` (record of string|null, default `{}`)
- **Response:** 201, serialized Source
- **Notes:** `category` is derived from the registry (never client-supplied). Writes secret values to the vault (`applySecretWrites`). Writes audit `connector.create`. Best-effort schedules recurring health checks (`upsertHealthSchedule`). Duplicate slug → 409 `slug_taken`.

#### `GET /api/v1/data-sources/:id`
Fetch a single data source.
- **Auth:** viewer + `read:connectors`
- **Path params:** `id` (data source id)
- **Query:** none
- **Body:** none
- **Response:** serialized Source (404 if not in workspace)

#### `PATCH /api/v1/data-sources/:id`
Partially update a data source.
- **Auth:** editor + `write:connectors`
- **Path params:** `id`
- **Query:** none
- **Body:** all optional — `slug` (string, 1–64, slug regex), `name` (string, 1–120), `config` (record), `secrets` (record of string|null). `type` is rejected.
- **Response:** serialized Source
- **Notes:** `type` present in body → 400 `type_immutable`. `config` is merged with existing then re-validated. If config or any secret changes, `status` → `unknown`, `statusMessage` cleared, and the connection pool is invalidated (`invalidatePool`). Secret writes go to the vault. Writes audit `connector.update`. Duplicate slug → 409 `slug_taken`.

#### `DELETE /api/v1/data-sources/:id`
Delete a data source.
- **Auth:** editor + `write:connectors`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** 204 (no content)
- **Notes:** Refuses with 409 `source_in_use` (includes `dependents`) if referenced by other resources. Removes all vault secrets (`vault.removeAll`), invalidates the pool, removes the health schedule, writes audit `connector.delete`.

#### `POST /api/v1/data-sources/:id/test`
Test the connection of an existing (persisted) source.
- **Auth:** editor + `write:connectors`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** ping result `{ ok, message, ... }`
- **Notes:** Loads secrets from the vault and pings the connector. Persists fresh health: updates `status` (`connected`/`error`), `statusMessage`, and `lastCheckedAt`.

#### `POST /api/v1/data-sources/test`
Pre-save connection test — nothing persisted.
- **Auth:** editor + `write:connectors`
- **Path params:** none
- **Query:** none
- **Body:** `type` (enum of connector types), `config` (record, default `{}`), `secrets` (record of string, default `{}`)
- **Response:** ping result
- **Notes:** Validates secret keys and config against the type spec, then pings. No DB or vault writes.

#### `GET /api/v1/data-sources/:id/status`
Return current health status.
- **Auth:** viewer + `read:connectors`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ status, statusMessage, lastCheckedAt }`

#### `GET /api/v1/data-sources/:id/es/indices`
List Elasticsearch indices for the source.
- **Auth:** viewer + `read:connectors`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ items: string[] }`
- **Notes:** Requires `type === 'elasticsearch'` (else 400 `wrong_source_type`). Loads vault secrets and connects live; connect failure → 502 `connector_unreachable`.

#### `GET /api/v1/data-sources/:id/sql/schemas`
List SQL schemas for a Postgres/MySQL source.
- **Auth:** viewer + `read:connectors`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ items: [...] }`
- **Notes:** Requires `type` of `postgresql` or `mysql` (else 400 `wrong_source_type`). Live connection; failure → 502 `connector_unreachable`.

#### `GET /api/v1/data-sources/:id/sql/tables/:schema/:table`
Describe columns of a SQL table.
- **Auth:** viewer + `read:connectors`
- **Path params:** `id`, `schema`, `table`
- **Query:** none
- **Body:** none
- **Response:** table description
- **Notes:** Requires `postgresql` or `mysql` (else 400 `wrong_source_type`). Live connection; failure → 502 `connector_unreachable`.

#### `GET /api/v1/data-sources/:id/mongo/collections`
List MongoDB collections for the source.
- **Auth:** viewer + `read:connectors`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ items: [...] }`
- **Notes:** Requires `type === 'mongodb'` (else 400 `wrong_source_type`). Live connection; failure → 502 `connector_unreachable`.

### Query Proxy

Server-side query proxy — the browser never talks to a data source directly. All paths under `/api/v1`. Workspace-scoped. Mutating requests accept `Idempotency-Key`.

Guards: `read` = `requireRole('viewer')` + `requireScope('read:query')`; `write` = `requireRole('editor')` + `requireScope('write:query')`. Every route takes a `:sourceId` path param.

#### `POST /api/v1/query/es/:sourceId/search`
Run an Elasticsearch search.
- **Auth:** viewer + `read:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** `index` (string, min 1), `query` (unknown, optional), `from` (int ≥0, optional), `size` (int 0–10000, optional), `sort` (unknown, optional), `timeRange` (optional `{ field (string), from? (string), to? (string) }`)
- **Response:** ES search result (proxied)

#### `POST /api/v1/query/es/:sourceId/console`
Raw ES console passthrough.
- **Auth:** editor + `write:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** `method` (`GET` | `POST` | `PUT` | `DELETE`), `path` (string, min 1), `body` (record, optional)
- **Response:** raw ES response (proxied)
- **Notes:** If `consoleRequiresAdmin(method, path)` deems the call privileged, requires `memberRole` of `admin` or `owner` (else 403) and writes audit `query.es_console_admin`.

#### `GET /api/v1/query/es/:sourceId/indices`
List ES indices.
- **Auth:** viewer + `read:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** none
- **Response:** `{ items: [...] }`

#### `GET /api/v1/query/es/:sourceId/health`
ES cluster health.
- **Auth:** viewer + `read:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** none
- **Response:** health object (proxied)

#### `GET /api/v1/query/es/:sourceId/index-meta`
Index metadata for the dashboard cards.
- **Auth:** viewer + `read:query`
- **Path params:** `sourceId`
- **Query:** `index` (string, default `*`)
- **Body:** none
- **Response:** `{ shards, refreshInterval, fieldCount, lifecyclePolicy }`. `shards` (number | null) and `refreshInterval` (string, defaults `"1s"` — ES omits it when default) come from `indices.getSettings`; `fieldCount` (number) counts non-`_` mapped fields via `fieldCaps`; `lifecyclePolicy` (string | null) is `index.lifecycle.name`, null when no ILM policy is attached.
- **Notes:** For a wildcard/pattern `index`, `shards`/`refreshInterval`/`lifecyclePolicy` reflect the first matching index; `fieldCount` spans all matches.

#### `GET /api/v1/query/es/:sourceId/search-stats`
Cluster-wide average search latency for the dashboard latency card.
- **Auth:** viewer + `read:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** none
- **Response:** `{ queryTotal, queryTimeMs, avgQueryLatencyMs, fetchTotal, fetchTimeMs, avgFetchLatencyMs }`. Summed across nodes from `nodes.stats` (`indices.search`); `avgQueryLatencyMs = queryTimeMs / queryTotal` (0 when no searches), rounded to 0.1 ms. Same for fetch.
- **Notes:** Counters are cumulative since node start — this is a lifetime average, not a windowed rate. Not per-index (node stats aggregate all indices).

#### `POST /api/v1/query/es/:sourceId/histogram`
Date-histogram aggregation over ES.
- **Auth:** viewer + `read:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** `index` (string, min 1), `query` (unknown, optional), `interval` (string, min 1), `timeRange` (required `{ field (string), from? (string), to? (string) }`)
- **Response:** `{ items: [...] }`

#### `POST /api/v1/query/sql/:sourceId/execute`
Execute a read SQL query.
- **Auth:** viewer + `read:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** `query` (string, min 1), `params` (array, default `[]`), `maxRows` (int 1–MAX_ROWS_CAP, optional), `timeoutMs` (int 1–TIMEOUT_CAP_MS, optional)
- **Response:** query result set (proxied)

#### `POST /api/v1/query/sql/:sourceId/mutate`
Execute batched SQL mutations.
- **Auth:** editor + `write:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** `statements` (array, 1–50) of `{ type: 'insert' | 'update' | 'delete', schema (string 1–128), table (string 1–128), values? (record), where? (record) }`. Statement type is a closed enum — DDL is unrepresentable.
- **Response:** `{ applied, ... }`
- **Notes:** Writes audit `query.sql_mutate` with per-statement `{ type, schema, table }` and the applied count.

#### `POST /api/v1/query/mongo/:sourceId/find`
Mongo find query.
- **Auth:** viewer + `read:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** `collection` (string, min 1), `filter` (record, default `{}`), `projection` (record, optional), `sort` (record, optional), `limit` (int 1–MAX_ROWS_CAP, optional), `skip` (int ≥0, optional)
- **Response:** documents (proxied)

#### `POST /api/v1/query/mongo/:sourceId/aggregate`
Mongo aggregation pipeline.
- **Auth:** viewer + `read:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** `collection` (string, min 1), `pipeline` (array of records, min 1)
- **Response:** aggregation result (proxied)

#### `POST /api/v1/query/mongo/:sourceId/update`
Single-document update (Compass-style inline edit).
- **Auth:** editor + `write:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** `collection` (string, min 1), `filter` (record — typically `{ _id }`), `set` (record, optional), `unset` (array of string paths, optional). At least one of `set`/`unset` required.
- **Response:** `{ matched, modified, elapsedMs }`
- **Notes:** Requires `type === 'mongodb'`. Server builds `$set`/`$unset` — raw update operators are never accepted. `set` field names may not start with `$` (400 `invalid_field`) or be `_id` (400 `immutable_id`). A 24-hex-char `_id` is coerced to `ObjectId`. Runs `updateOne` (single doc). Writes audit `query.mongo_update` with `{ collection, matched, modified }`.

#### `POST /api/v1/query/http/:sourceId/request`
Proxy an HTTP request through a configured HTTP/bearer source.
- **Auth:** viewer + `read:query`
- **Path params:** `sourceId`
- **Query:** none
- **Body:** `method` (string, optional), `path` (string, optional), `headers` (record of string, optional), `query` (record of string, optional), `body` (unknown, optional)
- **Response:** upstream response (proxied)

### Saved Searches

Saved-search CRUD for Elasticsearch sources. All paths under `/api/v1`. Workspace-scoped. Mutating requests accept `Idempotency-Key`.

Guards: `read` = `requireRole('viewer')` + `requireScope('read:searches')`; `write` = `requireRole('editor')` + `requireScope('write:searches')`.

Saved-search object (response): `{ id, workspaceId, name, sourceId, indexPattern, queryLanguage, queryText, filters, columns, timeField, timeRange, createdBy, createdAt, updatedAt }`.

Shared body shapes:
- **filter:** `{ field (string min 1), value (string | number | boolean), negate? (boolean) }`
- **timeRange:** discriminated union on `type` — `{ type: 'relative', value: '15m' | '1h' | '6h' | '24h' | '7d' }` OR `{ type: 'absolute', from (string min 1), to (string min 1) }`

#### `GET /api/v1/saved-searches`
List saved searches (cursor-paginated).
- **Auth:** viewer + `read:searches`
- **Path params:** none
- **Query:** `sourceId` (uuid, optional), `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (string, optional)
- **Body:** none
- **Response:** `{ items: SavedSearch[], nextCursor: string | null }`

#### `POST /api/v1/saved-searches`
Create a saved search.
- **Auth:** editor + `write:searches`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–120), `sourceId` (uuid), `indexPattern` (string 1–512), `queryLanguage` (`kql` | `lucene` | `dsl`), `queryText` (string, default `''`), `filters` (array of filter, default `[]`), `columns` (array of string, default `[]`), `timeField` (string, default `@timestamp`), `timeRange` (required, see shape above)
- **Response:** 201, serialized SavedSearch
- **Notes:** `sourceId` must resolve to an `elasticsearch` source (else 400 `wrong_source_type`). For `dsl` language the `queryText` must be a valid JSON object (validated up front); `kql`/`lucene` are validated lazily at execute time.

#### `GET /api/v1/saved-searches/:id`
Fetch a saved search.
- **Auth:** viewer + `read:searches`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized SavedSearch (404 if not in workspace)

#### `PATCH /api/v1/saved-searches/:id`
Partially update a saved search.
- **Auth:** editor + `write:searches`
- **Path params:** `id`
- **Query:** none
- **Body:** all fields from create, all optional (partial)
- **Response:** serialized SavedSearch
- **Notes:** If `sourceId` changes, the new source must be `elasticsearch` (else 400 `wrong_source_type`). Validates the effective `queryLanguage`/`queryText` pair (patched value or existing). Empty body returns the existing record unchanged.

#### `DELETE /api/v1/saved-searches/:id`
Delete a saved search.
- **Auth:** editor + `write:searches`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** 204 (no content)


---

### Datasets

#### `GET /api/v1/datasets`
List datasets in the workspace (cursor-paginated).
- **Auth:** Viewer + `read:datasets`
- **Path params:** none
- **Query:** `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (string, opaque)
- **Body:** none
- **Response:** `{ items: Dataset[], nextCursor }`. Each `Dataset`: `id, workspaceId, label, sourceId, query, fields, cache, refreshedAt, createdBy, createdAt, updatedAt`.

#### `POST /api/v1/datasets`
Create a dataset bound to a tabular source.
- **Auth:** Editor + `write:datasets`
- **Path params:** none
- **Query:** none
- **Body:** `label` (string 1–255), `sourceId` (uuid), `query` (string 1–20000), `fields` (array ≤100 of `{ key: string 1–255, label: string 1–255, kind: 'dimension'|'metric' }`, default `[]`), `cache` (`{ ttlSeconds: int 1–86400 }` | null, default null)
- **Response:** `201` with serialized `Dataset`.
- **Notes:** `sourceId` must resolve to an existing in-workspace source of a tabular type, else `400 wrong_source_type`. Accepts `Idempotency-Key`.

#### `POST /api/v1/datasets/preview`
Run a query live (no persistence, no cache, hard row cap) for the builder.
- **Auth:** Viewer + `read:datasets`
- **Path params:** none
- **Query:** none
- **Body:** `sourceId` (uuid), `query` (string 1–20000), `variables` (record of name→value, ≤32 keys, default `{}`)
- **Response:** query result `{ fields, rows, ... }` plus `fromCache: false`.
- **Notes:** Validates source is tabular (`400 wrong_source_type`). Capped at `PREVIEW_MAX_ROWS`.

#### `GET /api/v1/datasets/:id`
Fetch a single dataset.
- **Auth:** Viewer + `read:datasets`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized `Dataset`.

#### `PATCH /api/v1/datasets/:id`
Partially update a dataset.
- **Auth:** Editor + `write:datasets`
- **Path params:** `id`
- **Query:** none
- **Body:** partial of create — any of `label, sourceId, query, fields, cache`
- **Response:** serialized `Dataset` (unchanged existing row if body is empty).
- **Notes:** If `sourceId` present it is re-validated as tabular. Accepts `Idempotency-Key`.

#### `DELETE /api/v1/datasets/:id`
Delete a dataset.
- **Auth:** Editor + `write:datasets`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.
- **Notes:** Blocked with `409 dataset_in_use` (listing dependent visualizations) if any visualization references it. Accepts `Idempotency-Key`.

#### `POST /api/v1/datasets/:id/run`
Execute a stored dataset query (cache-aware).
- **Auth:** Viewer + `read:datasets`
- **Path params:** `id`
- **Query:** none
- **Body:** `variables` (record of name→value, ≤32 keys, default `{}`)
- **Response:** `{ fields, rows, elapsedMs, fromCache }`.

---

### Visualizations

#### `GET /api/v1/visualizations`
List visualizations in the workspace (cursor-paginated).
- **Auth:** Viewer + `read:visualizations`
- **Path params:** none
- **Query:** `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (string)
- **Body:** none
- **Response:** `{ items: Visualization[], nextCursor }`. Each `Visualization`: `id, workspaceId, name, description, type, queryMode, datasetId, sourceId, customQuery, xKey, seriesKeys, compare, graph, createdBy, createdAt, updatedAt`.

#### `POST /api/v1/visualizations`
Create a visualization (chart config).
- **Auth:** Editor + `write:visualizations`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–255), `description` (string ≤2000, default `''`), `type` (enum: line, area, bar, stacked-bar, pie, donut, scatter, radar, radial, treemap, funnel, heatmap, graph), `queryMode` (`'dataset'|'custom'`), `datasetId` (uuid, optional), `sourceId` (uuid, optional), `customQuery` (string 1–20000, optional), `xKey` (string ≤255, default `''`), `seriesKeys` (array ≤50 of string 1–255, default `[]`), `compare` (`'overlay'|'side-by-side'|'normalized'`, default `overlay`), `graph` (`{ sourceKey, targetKey, labelKey?, valueKey? }` | null, default null)
- **Response:** `201` with serialized `Visualization`.
- **Notes:** Cross-field rule — `queryMode=dataset` requires `datasetId`; `queryMode=custom` requires `sourceId` + `customQuery`. Refs validated in-workspace; custom source must be tabular (`400 wrong_source_type`). Accepts `Idempotency-Key`.

#### `GET /api/v1/visualizations/:id`
Fetch a single visualization.
- **Auth:** Viewer + `read:visualizations`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized `Visualization`.

#### `PATCH /api/v1/visualizations/:id`
Partially update a visualization.
- **Auth:** Editor + `write:visualizations`
- **Path params:** `id`
- **Query:** none
- **Body:** partial of create — any of `name, description, type, queryMode, datasetId, sourceId, customQuery, xKey, seriesKeys, compare, graph`
- **Response:** serialized `Visualization` (unchanged existing row if body is empty).
- **Notes:** `queryMode` rule re-checked against the merged shape (`400 validation_error`); refs re-validated. Accepts `Idempotency-Key`.

#### `DELETE /api/v1/visualizations/:id`
Delete a visualization.
- **Auth:** Editor + `write:visualizations`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.
- **Notes:** Blocked with `409 visualization_in_use` (listing dependent dashboards) if any dashboard panel references it. Accepts `Idempotency-Key`.

#### `POST /api/v1/visualizations/:id/data`
Fetch rendered data for a visualization.
- **Auth:** Viewer + `read:visualizations`
- **Path params:** `id`
- **Query:** none
- **Body:** `variables` (record of name→value, ≤32 keys, default `{}`), `timeRange` (`{ field: string 1–255, from?: string, to?: string }`, optional)
- **Response:** `{ fields, rows }`.

---

### Dashboards

#### `GET /api/v1/dashboards`
List dashboards in the workspace (cursor-paginated), optionally filtered by tag.
- **Auth:** Viewer + `read:dashboards`
- **Path params:** none
- **Query:** `tag` (string ≤64, optional — matches tag array membership), `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (string)
- **Body:** none
- **Response:** `{ items: Dashboard[], nextCursor }`. Each `Dashboard`: `id, workspaceId, name, description, tags, variables, panels, refreshInterval, timeRange, shared (bool: shareToken set), createdBy, createdAt, updatedAt`.

#### `POST /api/v1/dashboards`
Create a dashboard.
- **Auth:** Editor + `write:dashboards`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–255), `description` (string ≤2000, default `''`), `tags` (array ≤32 of string 1–64, default `[]`), `variables` (array ≤32 of VariableDef, default `[]`), `panels` (array ≤64 of Panel, default `[]`), `refreshInterval` (int 5–86400 | null, default null), `timeRange` (dashboard TimeRange, default `{ type: 'relative', value: '24h' }`)
  - **VariableDef:** `name` (string, `$`-prefixed alphanumeric, ≤64), `label` (string ≤255, default `''`), `source` (discriminated on `type`: `{ type: 'static', values: string[≤500] }` | `{ type: 'query', sourceId: uuid, query: string 1–20000 }`), `defaultValue` (variable value, optional)
  - **Panel:** `id` (string 1–64), `title` (string ≤255, default `''`), `vizId` (uuid, optional), `inline` (full viz config, optional), `layout` (`{ x: 0–1000, y: 0–10000, w: 1–1000, h: 1–1000 }` ints), `timeOverride` (dashboard TimeRange, optional). Exactly one of `vizId`/`inline` required.
  - **Dashboard TimeRange:** `{ type: 'relative', value: '15m'|'1h'|'6h'|'24h'|'7d' }` | `{ type: 'absolute', from: datetime, to: datetime }`
- **Response:** `201` with serialized `Dashboard`.
- **Notes:** Panel ids and variable names must each be unique. Every panel `vizId` must reference an existing in-workspace visualization. Accepts `Idempotency-Key`.

#### `GET /api/v1/dashboards/:id`
Fetch a single dashboard.
- **Auth:** Viewer + `read:dashboards`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized `Dashboard`.

#### `PATCH /api/v1/dashboards/:id`
Partially update a dashboard.
- **Auth:** Editor + `write:dashboards`
- **Path params:** `id`
- **Query:** none
- **Body:** partial of create — any of `name, description, tags, variables, panels, refreshInterval, timeRange` (same shapes/constraints as create)
- **Response:** serialized `Dashboard` (unchanged existing row if body is empty).
- **Notes:** Panel-id/variable-name uniqueness re-checked; if `panels` present, all `vizId` refs re-validated. Accepts `Idempotency-Key`.

#### `DELETE /api/v1/dashboards/:id`
Delete a dashboard.
- **Auth:** Editor + `write:dashboards`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.
- **Notes:** Accepts `Idempotency-Key`.

#### `POST /api/v1/dashboards/:id/panels/:panelId/data`
Fetch data for a single dashboard panel (UI fetches panels in parallel).
- **Auth:** Viewer + `read:dashboards`
- **Path params:** `id`, `panelId`
- **Query:** none
- **Body:** `variables` (record of name→value, ≤32 keys, default `{}`), `timeRange` (`{ field: string 1–255, from?: string, to?: string }`, optional)
- **Response:** `{ fields, rows }`.

#### `GET /api/v1/dashboards/:id/annotations`
List deployment/alert annotation events in a time range (alerts-only until plan 10).
- **Auth:** Viewer + `read:dashboards`
- **Path params:** `id`
- **Query:** `from` (ISO datetime w/ offset, required), `to` (ISO datetime w/ offset, required)
- **Body:** none
- **Response:** `{ items }`.

#### `POST /api/v1/dashboards/:id/share`
Create/rotate the public share link for a dashboard.
- **Auth:** Editor + `write:dashboards`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ url, token }` (url = `<PUBLIC_URL>/shared/dashboards/<token>`).
- **Notes:** Regenerating rotates the token, revoking any prior link. Accepts `Idempotency-Key`.

#### `POST /api/v1/dashboards/:id/export`
Export a dashboard to PNG (not yet implemented).
- **Auth:** Editor + `write:dashboards`
- **Path params:** `id`
- **Query:** none
- **Body:** `format` (literal `'png'`)
- **Response:** always `501 not_implemented` (planned for plan 17).
- **Notes:** Dashboard existence is still validated before the 501. Accepts `Idempotency-Key`.

---

### Shared Dashboards (public, mounted at root — no `/api/v1` prefix)

Public capability routes: the share token in the path is the capability. Read-only, rate-limited to 120 requests/minute. Variable query sources are stripped so shared links never leak source ids or query text.

#### `GET /shared/dashboards/:token`
Fetch a shared dashboard definition by token.
- **Auth:** public (rate-limited)
- **Path params:** `token`
- **Query:** none
- **Body:** none
- **Response:** `{ id, name, description, tags, variables, panels, refreshInterval, timeRange }`. Each variable reduced to `{ name, label, defaultValue, values }` — `values` populated only for `static` sources (empty array for query sources).

#### `POST /shared/dashboards/:token/panels/:panelId/data`
Fetch a single panel's data for a shared dashboard.
- **Auth:** public (rate-limited)
- **Path params:** `token`, `panelId`
- **Query:** none
- **Body:** `variables` (record of name→value, ≤32 keys, default `{}`), `timeRange` (`{ field: string 1–255, from?: string, to?: string }`, optional)
- **Response:** `{ fields, rows }`.
- **Notes:** Workspace scope is derived from the dashboard row; the token grants only this dashboard's panels.


---

### Observe

#### `GET /api/v1/services`
List monitored services in the workspace (cursor-paginated).
- **Auth:** viewer + `read:observe`
- **Path params:** none
- **Query:** `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (string, optional)
- **Body:** none
- **Response:** `{ items: MonitoredService[], nextCursor: string|null }` — each item: `{ id, workspaceId, slug, name, env, team, scrape, slo, retentionDays, enabled, status, lastScrapeStatus, lastScrapeAt, lastScrapeError, createdBy, createdAt, updatedAt }`
- **Notes:** Ordered by `createdAt` desc then `id` desc; cursor decodes to `{ createdAt, id }`.

#### `POST /api/v1/services`
Create a monitored service and register its scrape schedule.
- **Auth:** editor + `write:observe`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–200), `env` (`production`|`staging`), `team` (string ≤200, nullable, optional), `scrape` (discriminated union on `type`), `slo` (`{ p95LatencyMs: number>0 ≤600000, errorRatePct: number 0–100, uptimePct: number 0–100 }`), `retentionDays` (int 1–3650, default 30), `enabled` (bool, default true).
  - `scrape` type `prometheus`: `{ type, url: url, intervalSeconds: int 5–3600 default 60, mapping: Record<metricKey,string> }`
  - `scrape` type `elasticsearch`: `{ type, sourceId: uuid, index: string 1–500, timeField: string 1–200 default '@timestamp', intervalSeconds: int 5–3600 default 60, mapping: Record<metricKey,string> }`
  - `mapping` keys are metric keys `cpu|memory|requests|errors|latency|connections`; must map ≥1 metric.
- **Response:** `201` with serialized service.
- **Notes:** For `elasticsearch` scrape, `sourceId` is validated against an existing data source. Slug is auto-generated (unique) from `name`. Writes audit `monitored_service.create`.

#### `GET /api/v1/services/:id`
Fetch a single monitored service.
- **Auth:** viewer + `read:observe`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized service.
- **Notes:** 404 if not found in workspace.

#### `PATCH /api/v1/services/:id`
Partially update a monitored service and re-sync its scrape schedule.
- **Auth:** editor + `write:observe`
- **Path params:** `id`
- **Query:** none
- **Body:** all optional (partial): `name` (string 1–200), `env` (`production`|`staging`), `team` (string ≤200, nullable), `scrape` (same union as create), `slo`, `retentionDays` (int 1–3650), `enabled` (bool).
- **Response:** serialized (updated) service.
- **Notes:** For `elasticsearch` scrape, `sourceId` re-validated. Renaming regenerates the slug. Re-syncs scrape schedule (interval/enabled/driver changes). Writes audit `monitored_service.update` with changed field names.

#### `DELETE /api/v1/services/:id`
Delete a monitored service and remove its scrape schedule.
- **Auth:** editor + `write:observe`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.
- **Notes:** Writes audit `monitored_service.delete`.

#### `GET /api/v1/services/:id/summary`
Return SLO/health summary for a service over a time window.
- **Auth:** viewer + `read:observe`
- **Path params:** `id`
- **Query:** `range` (`15m`|`1h`|`6h`|`24h`|`7d`, default `1h`)
- **Body:** none
- **Response:** `{ range, ...summary }` (computed summary metrics for the window).

#### `GET /api/v1/services/:id/metrics/:metric`
Return a downsampled timeseries for one normalized metric.
- **Auth:** viewer + `read:observe`
- **Path params:** `id`, `metric` (one of `cpu|memory|requests|errors|latency|connections`)
- **Query:** `range` (`15m`|`1h`|`6h`|`24h`|`7d`, default `1h`), `step` (int seconds 5–86400, optional — actual bucket may widen to bound point count)
- **Body:** none
- **Response:** `{ metric, range, step, points }`
- **Notes:** Unknown `:metric` → 400 `invalid_metric`.

#### `GET /api/v1/services/:id/events`
List status/scrape events for a service over a window.
- **Auth:** viewer + `read:observe`
- **Path params:** `id`
- **Query:** `range` (`15m`|`1h`|`6h`|`24h`|`7d`, default `24h`)
- **Body:** none
- **Response:** `{ range, items }`

### Overview

#### `GET /api/v1/overview`
Aggregated home-page dashboard snapshot for the workspace.
- **Auth:** viewer + `read:overview`
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** overview payload from `getOverview` (Redis-cached aggregate).
- **Notes:** Sends `Cache-Control: private, max-age=15` (matches Redis TTL); poll-friendly.

### Topology

#### `GET /api/v1/topology/graph`
Derived service-topology graph for the workspace.
- **Auth:** viewer + `read:dashboards`
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** graph payload from `getTopologyGraph` (Redis-backed).
- **Notes:** Read-only.

### Alerts

#### `GET /api/v1/alert-rules`
List alert rules (cursor-paginated, filterable).
- **Auth:** viewer + `read:alerts`
- **Path params:** none
- **Query:** `enabled` (`true`|`false`, optional), `severity` (`critical`|`warning`|`info`, optional), `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (string, optional)
- **Body:** none
- **Response:** `{ items: AlertRule[], nextCursor }` — each rule: `{ id, workspaceId, name, description, severity, enabled, condition, channels, escalation, labels, autoResolve, state: { status, lastValue, lastEvaluatedAt, lastError, activeAlertId }, createdBy, createdAt, updatedAt }`
- **Notes:** Ordered by `createdAt` desc then `id` desc.

#### `POST /api/v1/alert-rules`
Create an alert rule and register its evaluation schedule.
- **Auth:** editor + `write:alerts`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–120), `description` (string ≤2000, default ''), `severity` (`critical`|`warning`|`info`), `enabled` (bool, default true), `condition`, `channels` (array of channel, ≤20, default []), `escalation` (escalation|null, default null), `labels` (Record<string,string≤255>, default {}), `autoResolve` (bool, default true).
  - `condition`: `{ sourceId: uuid, query, operator: one of >|>=|<|<=|==|!=, threshold: finite number, forDuration: duration string (e.g. '30s','5m','1h', default '0s'), evaluateEvery: duration string (≥1s) }`
  - `condition.query` discriminated on `kind`:
    - `es`: `{ kind, index: string 1–512, dsl: object (default {match_all:{}}), extract: 'count' | { agg: string 1–255 } (default 'count') }`
    - `sql`: `{ kind, text: string 1–20000, extract: 'scalar' (default) }`
    - `http`: `{ kind, path: string ≤2048 (default '/'), extract: { jsonPath: string 1–1024 } }`
  - `channel`: `{ sourceId: uuid, template?: string ≤20000 }`
  - `escalation`: `{ afterMinutes: number >0 ≤1440, channels: channel[] 1–20 }`
- **Response:** `201` with serialized rule.
- **Notes:** Validates refs: condition source type must match query kind (`es`→elasticsearch, `sql`→postgresql/mysql, `http`→bearer); channel sources must be telegram/slack/email_smtp/bearer (`wrong_source_type` 400 otherwise). Writes audit `alert_rule.create`.

#### `GET /api/v1/alert-rules/:id`
Fetch a single alert rule.
- **Auth:** viewer + `read:alerts`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized rule.

#### `PATCH /api/v1/alert-rules/:id`
Partially update an alert rule and re-sync its schedule.
- **Auth:** editor + `write:alerts`
- **Path params:** `id`
- **Query:** none
- **Body:** all fields of create, partial: `name`, `description`, `severity`, `enabled`, `condition`, `channels`, `escalation`, `labels`, `autoResolve`.
- **Response:** serialized (updated) rule.
- **Notes:** Re-runs ref validation against merged condition/channels/escalation. Writes audit `alert_rule.update` with changed field names.

#### `DELETE /api/v1/alert-rules/:id`
Delete an alert rule plus its alert instances and notification log.
- **Auth:** editor + `write:alerts`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.
- **Notes:** Cancels escalations, removes schedule, deletes child alerts and their notifications. Writes audit `alert_rule.delete`.

#### `POST /api/v1/alert-rules/:id/test`
Evaluate a rule's condition immediately without changing state or notifying.
- **Auth:** editor + `write:alerts`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ value, wouldFire }`
- **Notes:** No state change, no notifications.

#### `GET /api/v1/alerts`
List alert instances (cursor-paginated, filterable).
- **Auth:** viewer + `read:alerts`
- **Path params:** none
- **Query:** `status` (`active`|`acknowledged`|`resolved`, optional), `severity` (`critical`|`warning`|`info`, optional), `ruleId` (uuid, optional), `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (string, optional)
- **Body:** none
- **Response:** `{ items: Alert[], nextCursor }` — each alert: `{ id, ruleId, workspaceId, status, severity, value, threshold, triggeredAt, acknowledgedAt, acknowledgedBy, resolvedAt, resolutionNote, silencedUntil, createdAt }`
- **Notes:** Ordered by `createdAt` desc then `id` desc.

#### `GET /api/v1/alerts/:id`
Fetch a single alert instance.
- **Auth:** viewer + `read:alerts`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized alert.

#### `POST /api/v1/alerts/:id/acknowledge`
Acknowledge an active alert and cancel its escalation timer.
- **Auth:** editor + `write:alerts`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized alert.
- **Notes:** Only valid when status is `active`; otherwise `409 invalid_transition`. Publishes `acknowledged` event, writes audit `alert.acknowledge`.

#### `POST /api/v1/alerts/:id/resolve`
Resolve an alert, optionally with a note.
- **Auth:** editor + `write:alerts`
- **Path params:** `id`
- **Query:** none
- **Body:** `note` (string ≤2000, optional) — body defaults to `{}`.
- **Response:** serialized (resolved) alert.
- **Notes:** `409 invalid_transition` if already resolved. Clears the rule's open-alert pointer (evalState) if it referenced this alert. Writes audit `alert.resolve`.

#### `POST /api/v1/alerts/:id/silence`
Silence an alert until a future timestamp (suppresses notifications; evaluation continues).
- **Auth:** editor + `write:alerts`
- **Path params:** `id`
- **Query:** none
- **Body:** `until` (ISO datetime string with offset)
- **Response:** serialized alert.
- **Notes:** `400 invalid_until` if `until` is not in the future; `409 invalid_transition` if already resolved. Publishes `silenced` event, writes audit `alert.silence`.

#### `GET /api/v1/alerts/:id/history`
State-transition timeline plus notification-delivery log for an alert.
- **Auth:** viewer + `read:alerts`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ alert, transitions: Array<{ at, type, detail? }>, notifications: Array<{ id, channelSourceId, kind, status, error, attempt, attemptedAt }> }`
- **Notes:** Transitions derived from the instance row (`fired`, `acknowledged`, `silenced_until`, `resolved`), sorted by timestamp.


---

### Realtime

The hub exposes Server-Sent Events (SSE, `text/event-stream`) streams, not WebSockets — despite "WS" phrasing elsewhere, no WebSocket upgrade route exists in this module; all live delivery is SSE with `Last-Event-ID` replay and periodic `: hb` heartbeat comments. Streams may authenticate via the normal session/bearer credentials **or** via a short-lived `?token=` ticket (EventSource cannot set headers, so ticket/resume/workspace also arrive as query params). Emitted frames use `id: <streamId>`, `event: <type>`, `data: <payload>`.

#### `POST /api/v1/realtime/ticket`
Issue a short-lived ticket authorizing SSE subscription to specific channels.
- **Auth:** any authenticated principal (`requireAuth`); every requested channel is authorized for the caller before a ticket is issued
- **Path params:** none
- **Query:** none
- **Body:** `channels: string[]` (each 1–200 chars; array length 1–20)
- **Response:** `201` with the created ticket object (`{ token, userId, channels, ... }` from `realtime.createTicket`)
- **Notes:** `403` if the caller is not authorized for any requested channel; mutating, so accepts `Idempotency-Key`.

#### `GET /api/v1/stream/:channel`
Open a generic SSE stream on an arbitrary hub channel.
- **Auth:** session cookie / `Bearer ibr_...`, or `?token=` ticket that lists this channel. With session/bearer, the channel's registered authorizer must pass; ticket channel scope is trusted (authorized at issuance)
- **Path params:** `channel` (string, 1–200)
- **Query:** `token?` (ticket), `lastEventId?` (resume point), `workspaceId?`
- **Response:** SSE stream (`text/event-stream`); replays from `Last-Event-ID` header or `?lastEventId=`, then live events; `retry: 3000`
- **Notes:** `401` if no credentials/ticket; `403` if unauthorized for the channel.

#### `GET /api/v1/alerts/stream`
Alias SSE stream for a workspace's alert channel (`alerts:<workspaceId>`).
- **Auth:** session/bearer (member of the workspace, via `alerts` authorizer) or ticket for the channel; workspace resolved from `X-Workspace-Id` or `?workspaceId=`
- **Path params:** none
- **Query:** `token?`, `lastEventId?`, `workspaceId?`
- **Response:** SSE stream
- **Notes:** `400 workspace_required` if neither `X-Workspace-Id` header nor `?workspaceId=` is supplied.

#### `GET /api/v1/notifications/stream`
Alias SSE stream for the caller's personal notification channel (`notifications:<userId>`).
- **Auth:** session/bearer (userId from `req.auth`) **or** `?token=` ticket (userId read from the ticket)
- **Path params:** none
- **Query:** `token?`, `lastEventId?`, `workspaceId?`
- **Response:** SSE stream
- **Notes:** `401` if no authenticated user and no valid ticket. Channel is fixed to the resolved user (`notifications:${userId}`).

---

### Workflows

All CRUD/read endpoints require a workspace (`X-Workspace-Id`). Guards: `read = requireRole('viewer') + requireScope('read:workflows')`; `write = requireRole('editor') + requireScope('write:workflows')`. Mutating requests accept `Idempotency-Key`. Workflow objects serialize with a computed `webhookUrl` (`${PUBLIC_URL}/api/v1/hooks/workflows/<token>`) only for webhook triggers.

#### `GET /api/v1/workflows`
List workspace workflows (cursor-paginated).
- **Auth:** read (viewer + `read:workflows`)
- **Path params:** none
- **Query:** `status?` `'active'|'paused'`; `sort?` `'created_at'|'name'` (default `created_at`); `limit?` int 1–MAX (default DEFAULT_LIMIT); `cursor?` string
- **Response:** `{ items: SerializedWorkflow[], nextCursor }` (ordered by `createdAt`/`id` desc)

#### `POST /api/v1/workflows`
Create a workflow (validates trigger + referential source/action targets, generates slug, syncs schedule).
- **Auth:** write (editor + `write:workflows`)
- **Path params:** none
- **Query:** none
- **Body:** `createWorkflowSchema`:
  - `name`: string 1–120
  - `description`: string ≤2000 (default `''`)
  - `trigger`: discriminated union on `type` — `{type:'schedule', cron: string 1–100, timezone: string 1–64 (default 'UTC')}` | `{type:'interval', everySeconds: int 5–86400}` | `{type:'webhook'}` (token is server-generated) | `{type:'alert', alertRuleId: uuid, on: 'fired'|'resolved'}`
  - `source`: union on `type` (default `{type:'none'}`) — `{type:'datasource', sourceId: uuid, query}` where `query` is union on `kind`: `{kind:'es', index: string 1–512, dsl: record (default {match_all:{}})}` | `{kind:'sql', text: string 1–20000}` | `{kind:'mongo', collection: string 1–255, filter: record}` | `{kind:'http', method: GET|POST|PUT|PATCH|DELETE (default GET), path: string ≤2048 (default '/')}`; or `{type:'saved_search', savedSearchId: uuid}`; or `{type:'none'}`
  - `transform`: nullable (default null) — `{language: 'python'|'nodejs', code: string 1–100000, timeoutMs: int 100–300000 (default 30000), memoryMb: int 16–1024 (default 256)}`
  - `action`: union on `type` — `{type:'slack', sourceId: uuid, channel: string 1–255, template: string ≤20000}` | `{type:'email', sourceId: uuid, to: email[] 1–50, subject: string 1–500, template}` | `{type:'telegram', sourceId: uuid, template}` | `{type:'webhook', url: url ≤2048, method: GET|POST|PUT|PATCH|DELETE (default POST), headers: record<string≤4096> (default {}), bodyTemplate: string (default '')}` | `{type:'index', sourceId: uuid, index: string 1–512}` | `{type:'k8s', targetId: uuid, operation: string 1–120, payload: record (default {})}`
  - `graph`: nullable record (React Flow layout, opaque; default null)
  - `concurrency`: `{policy: 'allow'|'skip'|'queue' (default 'allow'), max: literal 1 (default 1)}`
  - `retries`: int 0–5 (default 0)
  - `backoffSeconds`: int 0–3600 (default 60)
  - `dryRunDefault`: boolean (default false)
- **Response:** `201` SerializedWorkflow
- **Notes:** referential validation — `datasource` query kind must match source type (es→elasticsearch, sql→postgresql/mysql, mongo→mongodb, http→bearer); action sourceId type must match (slack→slack, email→email_smtp, telegram→telegram, index→elasticsearch). `400 wrong_source_type` on mismatch. Writes audit `workflow.create`.

#### `GET /api/v1/workflows/:id`
Fetch one workflow.
- **Auth:** read
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** SerializedWorkflow (`404` if not in workspace)

#### `PATCH /api/v1/workflows/:id`
Partial update (re-validates trigger/refs, re-slugs on name change, re-syncs schedule).
- **Auth:** write
- **Path params:** `id`
- **Query:** none
- **Body:** `patchWorkflowSchema` — every field of `createWorkflowSchema`, all optional
- **Response:** SerializedWorkflow. Writes audit `workflow.update` with changed field names. No-op patch returns existing unchanged.

#### `DELETE /api/v1/workflows/:id`
Delete a workflow and its runs; removes its schedule.
- **Auth:** write
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` (no content). Cascades delete of `workflowRuns`; writes audit `workflow.delete`.

#### `POST /api/v1/workflows/:id/enable`
Set workflow status to `active` (loop-generated: verb `enable` → status `active`).
- **Auth:** write
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** SerializedWorkflow. Re-syncs schedule; audit `workflow.enable`.

#### `POST /api/v1/workflows/:id/disable`
Set workflow status to `paused` (loop-generated: verb `disable` → status `paused`).
- **Auth:** write
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** SerializedWorkflow. Re-syncs schedule; audit `workflow.disable`.

#### `POST /api/v1/workflows/:id/run`
Manually enqueue a workflow run.
- **Auth:** write
- **Path params:** `id`
- **Query:** none
- **Body:** `{ dryRun?: boolean }` (whole body defaults to `{}`); falls back to workflow's `dryRunDefault`
- **Response:** `202` `{ runId, status }`

#### `GET /api/v1/workflows/:id/runs`
List runs for a workflow (cursor-paginated).
- **Auth:** read
- **Path params:** `id`
- **Query:** `status?` `'queued'|'running'|'success'|'error'|'skipped'|'canceled'`; `limit?` int 1–MAX (default DEFAULT_LIMIT); `cursor?` string
- **Response:** `{ items: SerializedRun[], nextCursor }` (each run includes `steps`, `output`/`outputRef`, `error`, `durationMs`, computed `actionPreview`)

#### `GET /api/v1/workflows/:id/runs/:runId`
Fetch a single run.
- **Auth:** read
- **Path params:** `id`, `runId`
- **Query:** none
- **Body:** none
- **Response:** SerializedRun (`404` if not found in workspace)

#### `GET /api/v1/workflows/:id/runs/:runId/logs`
SSE live log stream for a run (channel `workflow-run:<runId>`).
- **Auth:** read guards on the route; the `workflow-run` hub authorizer additionally allows any member of the run's workspace (malformed run UUID → `403`, not `500`). Ticket-based auth also possible via `?token=` per the shared SSE plumbing
- **Path params:** `id`, `runId`
- **Query:** SSE stream params (`token?`, `lastEventId?`, `workspaceId?`); `lastEventId` defaults to `'0-0'` so the whole buffered log replays
- **Response:** SSE stream (`text/event-stream`)

#### `POST /api/v1/workflows/:id/runs/:runId/cancel`
Cooperatively cancel a queued/running run.
- **Auth:** write
- **Path params:** `id`, `runId`
- **Query:** none
- **Body:** none
- **Response:** `202` `{ runId, canceling: true }`
- **Notes:** `409 run_finished` if the run is already in a terminal state. Sets a Redis cancel flag (1h TTL); if still `queued`, immediately marks it `canceled`.

#### `GET /api/v1/workflows/:id/metrics`
Rolling 24h run metrics for a workflow.
- **Auth:** read
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ runs24h, successRate, errorCount, avgDurationMs }` (successRate = 1 when no terminal runs)

#### `POST /api/v1/hooks/workflows/:webhookToken`
Public webhook ingress that triggers a workflow run — no session/workspace.
- **Auth:** token-based — the path `webhookToken` is looked up by its sha256 digest against `webhookTokenHash` (no session, no `X-Workspace-Id`); rate-limited to 120 req/min keyed per token
- **Path params:** `webhookToken`
- **Query:** none
- **Body:** arbitrary JSON, passed as the run context (`ctx`); may be null
- **Response:** `202` `{ runId, status }`
- **Notes:** `404 webhook` if no matching active webhook-trigger workflow; `409 workflow_paused` if the workflow is not `active`.


---

All routes are mounted under `/api/v1`. Unless noted, auth is a session cookie (`ibrahim_sid`) or `Bearer ibr_...` token, plus an `X-Workspace-Id` header. Read routes require role `viewer` + scope `read:pipelines`; write routes require role `editor` + scope `write:pipelines`. Mutating requests accept an `Idempotency-Key` header.

### Pipelines

#### `GET /projects`
List projects in the workspace.
- **Auth:** viewer + `read:pipelines`
- **Path params:** none
- **Query:** `limit` (int 1–MAX, default DEFAULT_LIMIT), `cursor` (string, opaque)
- **Body:** none
- **Response:** `{ items: Project[], nextCursor }`. Each project: `id, workspaceId, slug, name, gitConnectionId, repo, defaultBranch, framework, pipelineSource, branchRules, team, concurrencyLimit, autoCancelSuperseded, webhookUrl?, createdBy, createdAt, updatedAt`.
- **Notes:** `webhookUrl` included when the git connection's provider is known.

#### `POST /projects`
Create a project (autodetects framework, best-effort installs provider webhook, syncs schedules).
- **Auth:** editor + `write:pipelines`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–200), `gitConnectionId` (uuid), `repo` (string, `"org/name"`), `defaultBranch` (string 1–200, default `"main"`), `pipelineSource` (discriminated union on `type`: `{ type:'yaml', path (string, default '.ibrahim/pipeline.yml') }` or `{ type:'visual', definition (unknown, DAG-validated) }`; default yaml), `branchRules` (array ≤50 of `{ pattern (1–200), environment (1–100), autoDeploy (bool, default false) }`, default `[]`), `team` (string ≤200, optional), `concurrencyLimit` (int 1–20, default 1), `autoCancelSuperseded` (bool, default true)
- **Response:** `201` serialized project (with `webhookUrl`).
- **Notes:** Visual pipeline definitions are zod- and DAG-validated at write time. Framework detection and provider webhook install are best-effort and never block creation.

#### `GET /projects/:id`
Fetch a single project.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id` (project id)
- **Query:** none
- **Body:** none
- **Response:** serialized project (`webhookUrl` present if connection resolvable).

#### `PATCH /projects/:id`
Update a project (re-slugs on name change, re-syncs schedules).
- **Auth:** editor + `write:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** partial of the create-project body, plus optional `framework` (string ≤100, nullable).
- **Response:** serialized project.
- **Notes:** Changing `gitConnectionId` or `pipelineSource` re-validates them; a name change regenerates the slug.

#### `DELETE /projects/:id`
Delete a project, its runs, secrets, schedules, and provider webhook.
- **Auth:** editor + `write:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.
- **Notes:** Provider webhook removal is best-effort; all vault secrets and pipeline runs for the project are deleted.

#### `GET /projects/:id/branches`
List repo branches via the provider driver.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ items: Branch[] }` (proxied from provider).

#### `GET /projects/:id/commits`
List repo commits merged with each commit's latest run status.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** `branch` (string ≤200, optional; defaults to project default branch), `limit` (int 1–100, default 20)
- **Body:** none
- **Response:** `{ items: [{ ...commit, run: { id, number, status } | null }] }`.

#### `GET /projects/:id/secrets`
List secret keys (env vars) for the project.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ items: string[] }` (key names only; values stay in the vault).

#### `PUT /projects/:id/secrets`
Set (upsert) a project secret.
- **Auth:** editor + `write:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** `key` (string, regex `^[A-Za-z_][A-Za-z0-9_]{0,127}$`), `value` (string ≤65536)
- **Response:** `204` no content.

#### `DELETE /projects/:id/secrets/:key`
Delete a project secret.
- **Auth:** editor + `write:pipelines`
- **Path params:** `id`, `key`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.

#### `GET /projects/:id/runs`
List pipeline runs for a project.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** `limit` (int 1–MAX, default DEFAULT_LIMIT), `cursor` (string), `status` (`queued|building|ready|error|canceled`, optional), `branch` (string ≤200, optional)
- **Body:** none
- **Response:** `{ items: Run[], nextCursor }`. Each run: `id, projectId, number, trigger, commit, status, jobs, startedAt, finishedAt, durationMs, artifactRefs, error, createdAt`.

#### `POST /projects/:id/runs`
Manually dispatch a run (resolves the commit up front).
- **Auth:** editor + `write:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** `branch` (string ≤200, optional; default = project default branch), `sha` (string ≤64, optional; if given uses that commit, else branch HEAD). Body optional (defaults to `{}`).
- **Response:** `202` serialized run.
- **Notes:** Fails `400 empty_branch` if the branch has no commits.

#### `GET /runs/:runId`
Fetch a single run.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `runId`
- **Query:** none
- **Body:** none
- **Response:** serialized run.

#### `POST /runs/:runId/cancel`
Cancel a queued or building run.
- **Auth:** editor + `write:pipelines`
- **Path params:** `runId`
- **Query:** none
- **Body:** none
- **Response:** `202 { runId, canceling: true }`.
- **Notes:** Sets a cooperative cancel flag in Redis (TTL 1h); the runner kills live containers. `409 run_finished` if the run is not queued/building. Queued runs are marked canceled immediately.

#### `POST /runs/:runId/retry`
Retry a finished run as a new numbered run for the same commit.
- **Auth:** editor + `write:pipelines`
- **Path params:** `runId`
- **Query:** none
- **Body:** none
- **Response:** `202` serialized (new) run.
- **Notes:** `409 run_active` if the source run is still queued/building. History is preserved.

#### `GET /runs/:runId/logs`
SSE stream of live/buffered run logs.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `runId`
- **Query:** `lastEventId` (SSE resume id; defaults to `0-0`, i.e. replays the whole buffered log)
- **Body:** none
- **Response:** Server-Sent Events stream over channel `pipeline-run:<runId>`.
- **Notes:** Any workspace member may subscribe to the `pipeline-run` realtime channel.

#### `GET /runs/:runId/artifacts`
List artifacts produced by a run.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `runId`
- **Query:** none
- **Body:** none
- **Response:** `{ items: Artifact[] }` (resolved from the run's `artifactRefs`).

#### `GET /projects/:id/badge.svg`
Status badge SVG for the project's latest run.
- **Auth:** public (no auth)
- **Path params:** `id`
- **Query:** `branch` (string ≤200, optional)
- **Body:** none
- **Response:** `image/svg+xml` badge, `cache-control: public, max-age=60`. Status is `none` when the id is not a valid UUID or no runs exist.

### Pipelines — Git

#### `GET /git-connections`
List git connections in the workspace.
- **Auth:** viewer + `read:pipelines`
- **Path params:** none
- **Query:** `limit` (int 1–MAX, default DEFAULT_LIMIT), `cursor` (string)
- **Body:** none
- **Response:** `{ items: Connection[], nextCursor }`. Each: `id, workspaceId, provider, authType, accountLogin, scopes, baseUrl, token: { set: true }, createdBy, createdAt, updatedAt`.
- **Notes:** Token is masked (`{ set: true }`); plaintext never leaves the vault.

#### `POST /git-connections`
Create a git connection (validates the token against the provider first).
- **Auth:** editor + `write:pipelines`
- **Path params:** none
- **Query:** none
- **Body:** `provider` (`github|gitlab|bitbucket`), `authType` (`oauth|pat`), `token` (string 1–4096, write-only → vault), `baseUrl` (url, optional)
- **Response:** `201` serialized connection.
- **Notes:** `400 git_token_invalid` if the provider rejects the token. `accountLogin` and `scopes` are resolved from the provider (`whoami`). Token is stored in the vault, not the DB.

#### `DELETE /git-connections/:id`
Delete a git connection.
- **Auth:** editor + `write:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.
- **Notes:** `409 connection_in_use` (with dependent `projects`) if any project still references it.

#### `GET /git-connections/:id/repos`
List repos accessible via the connection (repo browser for project creation).
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** `search` (string ≤200, optional)
- **Body:** none
- **Response:** `{ items: Repo[] }` (proxied from provider).

### Pipelines — Edge/Analytics

#### `GET /projects/:id/domains`
List custom domains attached to a project.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ items: Domain[] }`. Each: `id, projectId, domain, branch, status, sslStatus, verificationRecord, addedAt, updatedAt`.

#### `POST /projects/:id/domains`
Add a custom domain to a project (issues a DNS verification record).
- **Auth:** editor + `write:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** `domain` (string 3–253, domain regex), `branch` (string 1–200, default `"main"`)
- **Response:** `201` serialized domain (with generated TXT `verificationRecord`).
- **Notes:** `409 domain_taken` if the domain is already registered (globally unique). Domain is lowercased.

#### `DELETE /domains/:id`
Remove a custom domain.
- **Auth:** editor + `write:pipelines`
- **Path params:** `id` (domain id)
- **Query:** none
- **Body:** none
- **Response:** `204` no content.
- **Notes:** `404` if not found in the workspace.

#### `POST /domains/:id/verify`
Verify domain ownership via DNS TXT (with CNAME fallback).
- **Auth:** editor + `write:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized domain plus `verified` (bool) and `detail` (string, present when not verified).
- **Notes:** Checks the TXT record; falls back to CNAME pointing at the edge host. SSL issuance remains pending. `404` if not found.

#### `GET /firewall-rules`
List firewall rules in the workspace.
- **Auth:** viewer + `read:pipelines`
- **Path params:** none
- **Query:** `limit` (int 1–MAX, default DEFAULT_LIMIT), `cursor` (string)
- **Body:** none
- **Response:** `{ items: Rule[], nextCursor }`. Each: `id, name, matchType, matchValue, action, active, hits, createdAt, updatedAt`.

#### `POST /firewall-rules`
Create a firewall rule.
- **Auth:** editor + `write:pipelines`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–200), `matchType` (`ip|country|path|ua`), `matchValue` (string 1–500), `action` (`block|allow|challenge`), `active` (bool, default true)
- **Response:** `201` serialized rule.

#### `PATCH /firewall-rules/:id`
Update a firewall rule.
- **Auth:** editor + `write:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** partial of the create-rule body.
- **Response:** serialized rule.
- **Notes:** `404` if not found.

#### `DELETE /firewall-rules/:id`
Delete a firewall rule.
- **Auth:** editor + `write:pipelines`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.
- **Notes:** `404` if not found.

#### `POST /beacon/:projectToken`
Analytics ingress beacon from visitor browsers.
- **Auth:** public — keyed by the project's webhook token in the path (no session).
- **Path params:** `projectToken` (project webhook token)
- **Query:** none
- **Body:** `path` (string 1–2000), `referrer` (string ≤2000, optional), `visitorId` (string ≤128, optional), `device` (string ≤50, optional), `browser` (string ≤50, optional), `country` (string ≤2, optional). Body optional (defaults to `{}`, but `path` is required).
- **Response:** `204` no content.
- **Notes:** Rate-limited 600/min per token. `404` if the token matches no project. Missing `visitorId` derives a sessionless id from ip+UA+UTC-day; missing `device`/`browser` classified from the UA; missing `country` read from `cf-ipcountry`/`x-vercel-ip-country` headers.

#### `GET /projects/:id/analytics/summary`
Traffic summary for a project over a range.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** `range` (`7d|30d|90d`, default `7d`)
- **Body:** none
- **Response:** `{ range, visitors, pageviews, bounce }` (bounce = single-pageview visitors ÷ visitors, rounded to 2 dp).

#### `GET /projects/:id/analytics/timeseries`
Daily visitors and pageviews over a range.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** `range` (`7d|30d|90d`, default `7d`)
- **Body:** none
- **Response:** `{ range, items: [{ day (YYYY-MM-DD), visitors, pageviews }] }`.

#### `GET /projects/:id/analytics/pages`
Top pages breakdown (grouped by `path`). Generated by the `breakdown('path')` helper.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** `range` (`7d|30d|90d`, default `7d`)
- **Body:** none
- **Response:** `{ range, items: [{ key, pageviews, visitors }] }`, top 20, null keys filtered out.

#### `GET /projects/:id/analytics/referrers`
Top referrers breakdown (grouped by `referrer`). Generated by `breakdown('referrer')`.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** `range` (`7d|30d|90d`, default `7d`)
- **Body:** none
- **Response:** `{ range, items: [{ key, pageviews, visitors }] }`, top 20, null keys filtered.

#### `GET /projects/:id/analytics/devices`
Device breakdown (grouped by `device`). Generated by `breakdown('device')`.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** `range` (`7d|30d|90d`, default `7d`)
- **Body:** none
- **Response:** `{ range, items: [{ key, pageviews, visitors }] }`, top 20, null keys filtered.

#### `GET /projects/:id/analytics/geo`
Geo breakdown (grouped by `country`). Generated by `breakdown('country')`.
- **Auth:** viewer + `read:pipelines`
- **Path params:** `id`
- **Query:** `range` (`7d|30d|90d`, default `7d`)
- **Body:** none
- **Response:** `{ range, items: [{ key, pageviews, visitors }] }`, top 20, null keys filtered.

### Pipelines — Webhooks

#### `POST /hooks/git/:provider/:projectToken`
Receive git provider events (push/PR/tag) and enqueue pipeline runs.
- **Auth:** webhook-signature — no session. HMAC-verified against the project's webhook token: GitHub/Bitbucket via `X-Hub-Signature-256` (`sha256=<hex>` over the raw body); GitLab via constant-time `X-Gitlab-Token` compare.
- **Path params:** `provider` (`github|gitlab|bitbucket`), `projectToken` (project webhook token)
- **Query:** none
- **Body:** raw provider webhook JSON payload (parsed as a buffer for HMAC, then JSON-parsed after verification). Event kind read from provider headers (`X-GitHub-Event`, `X-Gitlab-Event`, `X-Event-Key`).
- **Response:** `202 { runId, number, status }` when a run is enqueued; `202 { ignored: true, reason }` when the event is not run-worthy or no branch rule matches.
- **Notes:** Rate-limited 120/min per token. `404 webhook` if the token/provider don't match a project. `401` on signature failure. `400 invalid_payload` on non-JSON body. Push events must match a configured `branchRule` (when any exist). For PR events with `autoCancelSuperseded`, queued/building PR runs on the same branch are superseded/canceled.


---

### Deployments

All paths are prefixed with `/api/v1`. Auth via session cookie `ibrahim_sid` or `Bearer ibr_...`, plus the `X-Workspace-Id` header. Mutating requests accept an `Idempotency-Key` header. Roles/scopes come from the shared `read` (`viewer` + `read:deployments`) and `write` (`editor` + `write:deployments`) preHandler guards.

Shared list query (used by `/deploy-targets`, `/services-deploy`, `/secret-groups`):
- `limit` (int 1–100, default from `DEFAULT_LIMIT`)
- `cursor` (opaque string, keyset pagination over `createdAt`/`id`)

Environments enum: `dev` | `staging` | `production`. Target types: `kubernetes` | `docker_swarm` | `ssh` | `agent` | `vercel` | `railway`. Strategies: `rolling` | `blue_green` | `canary`. Deployment statuses: `pending` | `in_progress` | `healthy` | `unhealthy` | `rolled_back` | `failed`.

#### Deploy Targets

#### `GET /api/v1/deploy-targets`
List deploy targets in the workspace.
- **Auth:** viewer + `read:deployments`
- **Path params:** none
- **Query:** `limit` (int 1–100, default DEFAULT_LIMIT), `cursor` (string, optional)
- **Body:** none
- **Response:** `{ items: [serializedTarget], nextCursor }`. Each target: `id`, `workspaceId`, `name`, `type`, `config`, `secrets` (map of vault key → `{ set: true }`), `createdBy`, `createdAt`, `updatedAt`.
- **Notes:** Secret presence flags come from `vault.listKeys('deployment', id)`; values are never returned.

#### `POST /api/v1/deploy-targets`
Create a deploy target.
- **Auth:** editor + `write:deployments`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–200), `type` (enum target types), `config` (record, default `{}`), `secrets` (partial object, default `{}`) with optional `kubeconfig` (string ≤256KB), `sshKey` (string ≤64KB), `sshPassword` (string ≤1024), `token` (string ≤4096).
- **Response:** 201, serialized target (secret keys reflect the submitted `secrets` object).
- **Notes:** Per-type validation on create: `kubernetes` requires `secrets.kubeconfig`; `ssh` requires `config.host` + `config.user` and one of `secrets.sshKey`/`secrets.sshPassword`; `vercel`/`railway` require `secrets.token`. Non-empty secret strings are written to the vault under (`deployment`, targetId, key).

#### `GET /api/v1/deploy-targets/:id`
Fetch one deploy target.
- **Auth:** viewer + `read:deployments`
- **Path params:** `id` (target id)
- **Query:** none
- **Body:** none
- **Response:** serialized target with secret presence flags from the vault.

#### `PATCH /api/v1/deploy-targets/:id`
Update a deploy target's name, config, and/or secrets.
- **Auth:** editor + `write:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** `name` (string 1–200, optional), `config` (record, optional), `secrets` (partial secrets object, optional).
- **Response:** serialized target (secret flags from vault after write).
- **Notes:** Validates against the existing target `type` (create-only secret requirements are skipped). Supplied secrets are upserted into the vault; `config`/`name` updated only when present.

#### `DELETE /api/v1/deploy-targets/:id`
Delete a deploy target.
- **Auth:** editor + `write:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** 204 no content.
- **Notes:** 409 `target_in_use` (with `serviceId`) if any deployable service references it. On delete, `vault.removeAll('deployment', id)` purges all target secrets.

#### `POST /api/v1/deploy-targets/:id/test`
Test connectivity/credentials for a target via its driver.
- **Auth:** editor + `write:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** driver test result object (includes `ok`).
- **Notes:** Reads all target secrets from the vault (`vault.getAll('deployment', id)`) and passes them to the type-specific deploy driver's `test`.

#### Deployable Services

#### `GET /api/v1/services-deploy`
List deployable services.
- **Auth:** viewer + `read:deployments`
- **Path params:** none
- **Query:** `limit` (int 1–100), `cursor` (string, optional)
- **Body:** none
- **Response:** `{ items: [serializedService], nextCursor }`. Each service: `id`, `workspaceId`, `slug`, `name`, `projectId`, `targetId`, optional `target` (`{ id, name, type }`), `strategy`, `canary`, `healthCheck`, `deployConfig`, `autoRollback`, `createdBy`, `createdAt`, `updatedAt`.

#### `POST /api/v1/services-deploy`
Create a deployable service.
- **Auth:** editor + `write:deployments`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–200), `projectId` (uuid, nullable/optional), `targetId` (uuid), `strategy` (enum, default `rolling`), `canary` (nullable/optional; `{ steps: [{ weightPct int 1–100, holdMinutes 0–1440 }] }`, 1–10 steps), `healthCheck` (nullable discriminated union on `type`: `http` = `{ path default "/", port 1–65535, host?, intervalSeconds default 10, failureThreshold default 3 }`, `tcp` = `{ port, host?, intervalSeconds, failureThreshold }`; default `null`), `deployConfig` (record, default `{}`), `autoRollback` (bool, default false). Refinement: `canary` strategy requires `canary`.
- **Response:** 201, serialized service (with resolved `target`).
- **Notes:** `targetId` is validated to exist in the workspace; `slug` is derived from `name` via `uniqueServiceSlug`.

#### `GET /api/v1/services-deploy/:id`
Fetch one deployable service.
- **Auth:** viewer + `read:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized service; `target` included if the referenced target still resolves.

#### `PATCH /api/v1/services-deploy/:id`
Update a deployable service.
- **Auth:** editor + `write:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** all `serviceBase` fields optional: `name`, `projectId`, `targetId`, `strategy`, `canary`, `healthCheck`, `deployConfig`, `autoRollback`. Refinement: setting `strategy=canary` with `canary=null` is rejected.
- **Response:** serialized service.
- **Notes:** If `targetId` changes it must resolve. `strategy=canary` requires an effective (existing or new) `canary` config (400 `canary_steps_required`). Renaming regenerates `slug` via `uniqueServiceSlug`.

#### Traffic Routers

Traffic routers are stored on application environments, not deploy targets. The
deploy target answers where the release runs; the traffic router answers how
users move between the previous and new release. Application environment
responses include `trafficRouter: null | object`, and
`PATCH /api/v1/applications/:id/environments/:envId` accepts the same
`trafficRouter` field.

Router shape:

```json
{
  "type": "none | aws_alb | kubernetes_ingress | host_proxy",
  "strategy": "instant | rolling | gradual",
  "preset": "5-25-50-100 | 10-50-100 | manual",
  "autoRollback": true,
  "healthCheckPath": "/",
  "aws": {
    "cloudAccountId": "uuid",
    "region": "ap-southeast-1",
    "ruleArn": "arn:aws:elasticloadbalancing:...",
    "stableTargetGroupArn": "arn:aws:elasticloadbalancing:...:targetgroup/app-blue/...",
    "canaryTargetGroupArn": "arn:aws:elasticloadbalancing:...:targetgroup/app-green/..."
  }
}
```

Validation rules:

- `type=none` accepts `strategy=instant` or `strategy=rolling`.
- `type=aws_alb` requires `strategy=gradual`, `aws.cloudAccountId`, `aws.region`, `aws.ruleArn`, `aws.stableTargetGroupArn`, and `aws.canaryTargetGroupArn`.
- `aws.cloudAccountId` must reference an AWS cloud account in the workspace; AWS secrets stay in that cloud account's vault entry.
- The UI should prefer discovered AWS inventory from `GET /api/v1/cloud-accounts/:id/resources?type=loadbalancer`: application load balancers expose nested `metadata.listeners[].rules[]`, and `metadata.targetGroups[]` includes `targetGroupArn` when the AWS account can read ELBv2. Manual ARN entry remains a fallback for limited IAM permissions.
- `type=kubernetes_ingress` is valid only when the environment target is Kubernetes and the target test has detected `ingress-nginx` or Traefik weighted routing.
- `type=host_proxy` is reserved for a future host-local Nginx/HAProxy/Traefik router.

#### `DELETE /api/v1/services-deploy/:id`
Delete a deployable service and all its dependents.
- **Auth:** editor + `write:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** 204 no content.
- **Notes:** Cascades: sweeps vault secrets for each env var (`vault.removeAll('env_var', id)`) and secret group (`vault.removeAll('secret_group', id)`), then deletes the service's env vars, secret groups, and deployments before the service row.

#### `GET /api/v1/services-deploy/:id/timeline`
Show the live commit/version per environment for a service.
- **Auth:** viewer + `read:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ environments: <serviceTimeline result> }`.

#### Deployments

#### `POST /api/v1/services-deploy/:id/deploy`
Trigger a manual deployment of a service.
- **Auth:** editor + `write:deployments`
- **Path params:** `id` (service id)
- **Query:** none
- **Body:** `environment` (enum), `version` (string 1–200), `commitSha` (string ≤64, default `""`).
- **Response:** 202, serialized deployment: `id`, `serviceId`, `environment`, `version`, `commitSha`, `status`, `strategy`, `triggeredBy`, `startedAt`, `finishedAt`, `logRef`, `error`, `createdAt`.
- **Notes:** `triggeredBy` recorded as `{ kind: 'manual', userId }`.

#### `GET /api/v1/deployments`
List deployments in the workspace.
- **Auth:** viewer + `read:deployments`
- **Path params:** none
- **Query:** `serviceId` (uuid, optional), `environment` (enum, optional), `status` (enum deployment statuses, optional), `limit` (int 1–200, default 50), `cursor` (string, optional).
- **Body:** none
- **Response:** `{ items: [serializedDeployment], nextCursor }`.

#### `GET /api/v1/deployments/:id`
Fetch one deployment.
- **Auth:** viewer + `read:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized deployment.

#### `GET /api/v1/deployments/:id/logs`
Stream live deployment logs over SSE.
- **Auth:** viewer + `read:deployments`
- **Path params:** `id`
- **Query:** `lastEventId` (optional; defaults to `0-0` to replay the full buffered log)
- **Body:** none
- **Response:** SSE stream on channel `deployment:<id>`.
- **Notes:** Channel authorization allows any member of the deployment's workspace to subscribe.

#### `POST /api/v1/deployments/:id/rollback`
Roll back by creating a new deployment of the previous healthy version.
- **Auth:** editor + `write:deployments`
- **Path params:** `id` (deployment to roll back from)
- **Query:** none
- **Body:** none
- **Response:** 202, serialized deployment (the new rollback deployment).
- **Notes:** 409 `deployment_active` if source is `pending`/`in_progress`; 409 `no_rollback_target` if no prior healthy deployment exists. New deployment's `triggeredBy` is `{ kind: 'rollback', fromDeploymentId }`.

#### Env Vars

#### `GET /api/v1/services-deploy/:id/env-vars`
List env vars for a service in a given environment.
- **Auth:** viewer + `read:deployments`
- **Path params:** `id` (service id)
- **Query:** `environment` (enum, required)
- **Body:** none
- **Response:** `{ items: [{ key, isSecret, updatedAt, ...}] }` where secret vars expose `set: true` and plain vars expose `value`.
- **Notes:** Secret values are write-only; plaintext is never returned for secrets.

#### `PUT /api/v1/services-deploy/:id/env-vars`
Upsert a batch of env vars for an environment.
- **Auth:** editor + `write:deployments`
- **Path params:** `id` (service id)
- **Query:** `environment` (enum, required)
- **Body:** `vars` (array 1–200 of `{ key (matches `^[A-Za-z_][A-Za-z0-9_]{0,127}$`), value (string ≤65536), isSecret (bool, default false) }`).
- **Response:** `{ updated: <count> }`.
- **Notes:** Upsert on (`serviceId`, `environment`, `key`). For `isSecret`, the row `value` is nulled and the plaintext is stored in the vault under (`env_var`, rowId, `value`); switching a secret back to plain removes the vault entry.

#### `DELETE /api/v1/services-deploy/:id/env-vars/:key`
Delete a single env var in an environment.
- **Auth:** editor + `write:deployments`
- **Path params:** `id` (service id), `key`
- **Query:** `environment` (enum, required)
- **Body:** none
- **Response:** 204 no content.
- **Notes:** Purges the corresponding vault entry via `vault.removeAll('env_var', rowId)`.

#### Secret Groups

#### `GET /api/v1/secret-groups`
List secret groups in the workspace.
- **Auth:** viewer + `read:deployments`
- **Path params:** none
- **Query:** `limit` (int 1–100), `cursor` (string, optional)
- **Body:** none
- **Response:** `{ items: [serializedGroup], nextCursor }`. Each group: `id`, `workspaceId`, `name`, `scope`, `projectId`, `serviceId`, `keys` (array of `{ key, set: true }`), `createdAt`, `updatedAt`.
- **Notes:** Key presence flags from `vault.listKeys('secret_group', id)`; values are write-only.

#### `POST /api/v1/secret-groups`
Create a secret group.
- **Auth:** editor + `write:deployments`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–200), `scope` (enum `workspace` | `project` | `service`), `projectId` (uuid, nullable/optional), `serviceId` (uuid, nullable/optional). Refinement: `project` scope requires `projectId`; `service` scope requires `serviceId`.
- **Response:** 201, serialized group (with empty `keys`).
- **Notes:** For `service` scope the `serviceId` is validated to exist. `projectId`/`serviceId` are only persisted when they match the scope.

#### `GET /api/v1/secret-groups/:id`
Fetch one secret group.
- **Auth:** viewer + `read:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized group with key presence flags from the vault.

#### `PATCH /api/v1/secret-groups/:id`
Rename a secret group.
- **Auth:** editor + `write:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** `name` (string 1–200, required).
- **Response:** serialized group.

#### `DELETE /api/v1/secret-groups/:id`
Delete a secret group.
- **Auth:** editor + `write:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** 204 no content.
- **Notes:** `vault.removeAll('secret_group', id)` purges all group secrets before the row is deleted.

#### `PUT /api/v1/secret-groups/:id/keys`
Upsert a single write-only secret key/value into a group.
- **Auth:** editor + `write:deployments`
- **Path params:** `id`
- **Query:** none
- **Body:** `key` (matches `^[A-Za-z_][A-Za-z0-9_]{0,127}$`), `value` (string ≤65536).
- **Response:** 204 no content.
- **Notes:** Value is written to the vault under (`secret_group`, id, key); never readable via the API.

#### `DELETE /api/v1/secret-groups/:id/keys/:key`
Delete a single key from a secret group.
- **Auth:** editor + `write:deployments`
- **Path params:** `id`, `key`
- **Query:** none
- **Body:** none
- **Response:** 204 no content.
- **Notes:** Removes the vault entry `vault.remove('secret_group', id, key)`.

#### Deployment Events

#### `GET /api/v1/events/deployments`
Query the deployment event stream (from the Elasticsearch event store).
- **Auth:** viewer + `read:deployments`
- **Path params:** none
- **Query:** `from` (ISO datetime with offset, optional; defaults to `to` minus 7 days), `to` (ISO datetime with offset, optional; defaults to now), `serviceId` (uuid, optional).
- **Body:** none
- **Response:** `{ items: [{ time, kind, deploymentId, payload }], from, to }`.
- **Notes:** Filtered to the workspace and `resourceType=deployment`; up to 1000 hits sorted ascending by `@timestamp`. If the event store is unreachable it degrades to `{ items: [], from, to }`.


---

### API Builder

Mounted under `/api/v1`. All routes use the standard workspace auth (session cookie `ibrahim_sid` or `Bearer ibr_...`) plus the `X-Workspace-Id` header. Read routes are guarded by `requireRole('viewer')` + `requireScope('read:endpoints')`; write/mutating routes by `requireRole('editor')` + `requireScope('write:endpoints')`. Mutating requests accept an `Idempotency-Key`.

#### `GET /api/v1/api-collections`
List API collections in the workspace (cursor-paginated).
- **Auth:** viewer + `read:endpoints`
- **Path params:** none
- **Query:** `limit` (int 1..MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (string, optional)
- **Body:** none
- **Response:** `{ items: Collection[], nextCursor: string|null }`. Each collection: `{ id, workspaceId, name, items, createdBy, createdAt, updatedAt }`.
- **Notes:** Ordered by `createdAt desc, id desc`.

#### `POST /api/v1/api-collections`
Create a collection with an item tree.
- **Auth:** editor + `write:endpoints`
- **Path params:** none
- **Query:** none
- **Body (`createCollectionSchema`):** `name` (string 1..200), `items` (item tree array, max 500, default `[]`), `variables` (CollectionVariable[] max 200, optional). Each item is a discriminated union on `type`:
  - `http`: `id` (str 1..100), `name` (str 1..200), `method` (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS), `url` (str ≤4000, default `''`), `headers` (KeyValue[] max 100), `query` (KeyValue[] max 100), `body` (str ≤1,000,000, optional), `auth` (`itemAuthSchema`, default none), `postResponse` (ExtractRule[] max 50, optional). KeyValue = `{ name (1..200), value (≤8000), enabled (bool, default true) }`.
  - `sql`: `id`, `name`, `datasourceId` (uuid), `query` (str ≤100,000, default `''`), `params` (record of string|number|boolean, default `{}`).
  - `folder`: `id`, `name`, `children` (recursive item[] max 500).
- **`itemAuthSchema`** — discriminated union on `type` (all string fields support `{{var}}` templating, resolved at send time):
  - `none`
  - `bearer`: `token` (str ≤8000)
  - `basic`: `username` (str ≤400), `password` (str ≤400)
  - `apiKey`: `key` (str ≤400), `value` (str ≤8000), `in` (header|query, default header)
  - `oauth2`: `accessToken` (opt ≤8000), `tokenUrl` (opt url), `clientId` (opt), `clientSecret` (opt), `scope` (opt)
- **`ExtractRule`** = `{ varName (identifier), scope (global|collection|environment), path (str ≤400 — dot/bracket path into the JSON response, e.g. `data.access_token`) }`. On a successful send the server (or client) reads `path` from the response body and writes it into the named variable in `scope`.
- **`CollectionVariable`** = `{ key (identifier), value (str ≤8000), secret (bool, default false), enabled (bool, default true) }`.
- **Response:** `201` serialized collection.

#### `GET /api/v1/api-collections/:id`
Fetch one collection.
- **Auth:** viewer + `read:endpoints`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized collection.
- **Notes:** `404 api collection` if not in workspace.

#### `PATCH /api/v1/api-collections/:id`
Rename a collection.
- **Auth:** editor + `write:endpoints`
- **Path params:** `id`
- **Query:** none
- **Body (`patchCollectionSchema`):** `name` (str 1..200, optional).
- **Response:** serialized collection.
- **Notes:** Only `name` is patchable here; item tree is replaced via the `/items` route.

#### `DELETE /api/v1/api-collections/:id`
Delete a collection.
- **Auth:** editor + `write:endpoints`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.

#### `PUT /api/v1/api-collections/:id/items`
Full-tree replace of a collection's items.
- **Auth:** editor + `write:endpoints`
- **Path params:** `id`
- **Query:** none
- **Body (`putItemsSchema`):** `items` (item tree array, max 500 — same item union as create).
- **Response:** serialized collection.
- **Notes:** Wholesale replace, matching the frontend editing model.

#### `PUT /api/v1/api-collections/:id/variables`
Replace a collection's variable set (collection scope).
- **Auth:** editor + `write:endpoints`
- **Path params:** `id`
- **Query:** none
- **Body (`putVariablesSchema`):** `variables` (CollectionVariable[] max 200).
- **Response:** serialized collection.
- **Notes:** Wholesale replace. `secret: true` values are stored in the vault and masked on read (returned as `{ set: true }` in place of `value`).

#### `POST /api/v1/api-collections/:id/share`
Share a collection with a member, or mint a public read-only link.
- **Auth:** editor + `write:endpoints`
- **Path params:** `id`
- **Query:** none
- **Body (`shareCollectionSchema`):** `email` (opt — the workspace member to grant), `access` (view|edit, default view), `link` (bool, default false — when true and no `email`, returns a `linkToken`).
- **Response:** `{ collectionId, members: [{ userId, email, access }], linkToken: string|null }`.
- **Notes:** `email` must resolve to a member of the same workspace, else `404 user`. Writes a `collection.share` audit event.

#### `GET /api/v1/api-collections/:id/share`
Read the current share state.
- **Auth:** viewer + `read:endpoints`
- **Response:** same `CollectionShare` shape as above.

#### `DELETE /api/v1/api-collections/:id/share/:userId`
Revoke a member's access (or `:userId=link` to disable the public link).
- **Auth:** editor + `write:endpoints`
- **Response:** updated `CollectionShare`.

#### `POST /api/v1/api-collections/import`
Import a Postman collection into a new collection.
- **Auth:** editor + `write:endpoints`
- **Path params:** none
- **Query:** none
- **Body (`importCollectionSchema`):** `format` (literal `'postman'`), `data` (record of unknown — raw Postman v2.x collection JSON).
- **Response:** `201` serialized collection.
- **Notes:** Maps Postman v2.1 into the item tree: folders (items with an `item[]`), http requests (method/url/headers/raw body), and bearer auth (collection-level auth inherited by requests that don't override it). Rejects with `400 invalid_postman` if `info`/`item[]` are missing.

#### `POST /api/v1/api-requests/:id/send`
Execute a saved request (SQL or HTTP) from a collection via the proxy.
- **Auth:** editor + `write:endpoints`
- **Path params:** `id` (the request item's `id`, located across all workspace collection trees)
- **Query:** none
- **Body (`sendRequestSchema`):**
  - `params` (record of string|number|boolean, default `{}` — overrides SQL params at send time)
  - `timeoutMs` (int 1..30,000, optional)
  - `variables` (record of string→string, optional — the resolved variable map the caller substituted `{{key}}` from; used for auditing and cache-vary)
  - `environmentId` (str, optional — the environment the caller resolved against)
  - `overrides` (`sendOverridesSchema`, optional — a fully-resolved request the server applies over the stored one, so variable substitution done client-side is honored): `url` (str ≤4000), `headers` (KeyValue[]), `query` (KeyValue[]), `body` (str), `auth` (`itemAuthSchema`). Any field present replaces the stored value for this send only (not persisted).
- **Response:**
  - SQL request: query-proxy execution result (rows/columns/rowCount).
  - HTTP request: `{ status, statusText, headers, body (text), elapsedMs, sizeBytes }`.
- **Notes:** `404 api request` if not found. When `overrides` is supplied, its url/headers/query/body/auth take precedence over the stored item (the server does **not** re-resolve `{{vars}}` — resolution already happened client-side against the active environment). Absent overrides, the server substitutes `variables` into the stored request. SQL requests require a postgresql/mysql datasource and bind `:param` placeholders (declared params merged with body overrides). HTTP requests go through the SSRF guard (`guardedFetch`) which denies private ranges unless allowlisted; the resolved auth (`bearer`/`basic`/`apiKey`/`oauth2`), enabled headers and enabled query params are applied; default timeout 30s. Post-response extraction (`item.postResponse`) is currently applied client-side; the `variables` echo lets a future server-side runner persist extracted values.

#### `POST /api/v1/endpoints`
Deploy a new runtime endpoint (goes live: not-deployed → deploying → deployed).
- **Auth:** editor + `write:endpoints`
- **Path params:** none
- **Query:** none
- **Body (`deployEndpointSchema`):**
  - `requestId` (str ≤100, optional — links back to a collection request item)
  - `path` (str 1..500 — canonicalized to `/x/...`)
  - `method` (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)
  - `source` (`endpointSourceSchema`): `kind` (literal `'sql'`), `datasourceId` (uuid), `mode` (read|write, default read), `query` (str ≤100,000 — required for `read`), `statements` (array ≤20 of str, each ≤100,000 — required for `write`, run in order in one transaction), `params` (array max 50 of `{ name (identifier), in (query|path|body), type (string|number|boolean, default string), required (bool, default false) }`)
  - `auth` (`endpointAuthInputSchema`, default `{mode:'none'}`): union on `mode`:
    - `none`
    - `jwt`: `algorithm` (HS256|RS256|ES256), `issuer` (opt), `audience` (opt), `secret` (opt ≤100,000), `jwksUrl` (opt url). HS256 requires `secret`; RS256/ES256 require a PEM `secret` or a `jwksUrl`.
    - `keycloak`: `url` (url), `realm` (str 1..200), `clientId` (str 1..200), `requiredRole` (opt)
  - `cache` (`endpointCacheSchema`, default `{}`): `enabled` (bool, default false), `ttlSeconds` (1..86,400, default 60), `strategy` (in-memory|redis, default in-memory), `varyByQuery` (bool, default true), `varyByAuth` (bool, default false)
  - `cors` (`endpointCorsSchema`, default `{}`): `origins` (str[] max 50), `methods` (method[] max 10), `headers` (str[] max 50), `credentials` (bool, default false), `maxAgeSeconds` (0..86,400, default 600)
  - `environment` (production|staging, default production)
  - `rateLimitRps` (int 1..10,000, default 100)
- **Response:** `201` serialized endpoint (`{ id, workspaceId, requestId, path, method, source, auth, cache, cors, environment, status, rateLimitRps, url, createdBy, createdAt, updatedAt }`). `auth` output masks secrets — jwt shows `secret: { set: true }` when a `secretRef` exists, never the material.
- **Notes:** Source is deploy-time validated: bound `:param` placeholders only (no `${}` interpolation), every declared param must appear across the statement(s) and vice versa, and path-typed params must have a matching `:name` path segment. Write statements must be `INSERT`/`UPDATE`/`DELETE`/`SELECT`/`WITH` (400 `unsafe_statement` on DDL). Datasource must be postgresql or mysql. `409 path_taken` on duplicate method+path in the workspace. JWT secret material is moved to the vault (`secretRef`); the stored row only carries the ref. Writes an `endpoint.deploy` audit event.

#### `GET /api/v1/endpoints`
List deployed endpoints (cursor-paginated).
- **Auth:** viewer + `read:endpoints`
- **Path params:** none
- **Query:** `limit` (int 1..MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (optional)
- **Body:** none
- **Response:** `{ items: Endpoint[], nextCursor }`, each including the public `url`.
- **Notes:** Ordered `createdAt desc, id desc`.

#### `GET /api/v1/endpoints/:id`
Fetch one deployed endpoint.
- **Auth:** viewer + `read:endpoints`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized endpoint.
- **Notes:** `404 endpoint` if not in workspace.

#### `PATCH /api/v1/endpoints/:id`
Update a deployed endpoint's config.
- **Auth:** editor + `write:endpoints`
- **Path params:** `id`
- **Query:** none
- **Body (`patchEndpointSchema`):** all optional — `path`, `method`, `source`, `auth`, `cache`, `cors`, `environment`, `rateLimitRps` (same shapes/limits as deploy).
- **Response:** serialized endpoint.
- **Notes:** Re-validates the effective source/path. `409 path_taken` on conflict. Switching auth to non-jwt removes the vault secret; setting a new jwt secret writes it to the vault. Writes an `endpoint.update` audit event.

#### `POST /api/v1/endpoints/:id/undeploy`
Take an endpoint offline (status → `not-deployed`), stopping runtime serving.
- **Auth:** editor + `write:endpoints`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized endpoint.
- **Notes:** Writes an `endpoint.undeploy` audit event.

#### `GET /api/v1/endpoints/:id/stats`
Request metrics for an endpoint over the last 24h.
- **Auth:** viewer + `read:endpoints`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ requests24h, p95Ms, cacheHitPct, errors }`.
- **Notes:** Aggregated on read from the event store (`ibrahim-metrics*`). Degrades to all-zeros (never errors) if the event store is unavailable.

### API Builder — Environments & Variables

Postman-style variables for the request builder. A variable referenced as `{{key}}` in a request URL, header, query param, body or auth field is substituted at send time. Resolution precedence (highest → lowest): **environment** (the active one) › **collection** (`variables` on the owning collection) › **global** (workspace-wide). Post-response extraction rules (`item.postResponse`) write response values back into any scope, which is how a Login request feeds `{{token}}` to later requests and the Collection Runner.

> **Frontend note:** the current UI persists environments and globals **client-side** (localStorage, `lib/api-variables.ts`) so the builder works against the mock backend today. The routes below are the backend contract to make variables workspace-shared and server-resolved; wire the store to them when implemented. Collection-scoped variables already round-trip via `PUT /api-collections/:id/variables`.

Mounted under `/api/v1`, same auth as the rest of API Builder (viewer read / editor write, `*:endpoints` scopes).

#### `GET /api/v1/api-environments`
List environments in the workspace.
- **Auth:** viewer + `read:endpoints`
- **Response:** `{ items: Environment[], nextCursor }`. Each: `{ id, workspaceId, name, values: EnvVariable[], createdAt, updatedAt }`. `EnvVariable` = `{ key, value, secret?, enabled? }` (secret values masked as `{ set: true }`).

#### `POST /api/v1/api-environments`
Create an environment.
- **Auth:** editor + `write:endpoints`
- **Body:** `name` (str 1..200), `values` (EnvVariable[] max 200, default `[]`).
- **Response:** `201` serialized environment.

#### `PATCH /api/v1/api-environments/:id`
Rename an environment and/or replace its values.
- **Auth:** editor + `write:endpoints`
- **Body:** `name` (opt 1..200), `values` (opt EnvVariable[] max 200 — wholesale replace).
- **Response:** serialized environment.

#### `DELETE /api/v1/api-environments/:id`
Delete an environment.
- **Auth:** editor + `write:endpoints`
- **Response:** `204` no content.

**Global variables** are modeled as a reserved singleton environment per workspace (or a dedicated `/api-globals` document) — same `EnvVariable[]` shape, always in scope. The "active environment" is a per-user client preference and is **not** stored server-side; the caller passes `environmentId` on `POST /api-requests/:id/send` purely for audit/cache-vary.

### API Builder — Mock Servers

User-defined endpoints that return a **canned response** (no data source) — for stubbing an API before it exists, or reproducing a fixture. A mock server groups routes; each route pins a method + path to a status, body and headers. Routes can be authored by hand or generated by importing an OpenAPI 3 / Swagger 2 document.

> **Frontend note:** the builder ([`app/api/mock/page.tsx`](app/api/mock/page.tsx)) persists mock servers **client-side** (localStorage, `lib/api-mock.ts`) and previews responses in-browser, so it works against the mock backend today. OpenAPI parsing (`parseOpenApi`) also runs client-side. The routes below are the backend contract for serving mocks over real HTTP at `/m/*`.

Mounted under `/api/v1`, same auth as the rest of API Builder (viewer read / editor write, `*:endpoints` scopes).

**`MockRoute`** = `{ id, name (≤200), method (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS), path (≤500, `:param` segments allowed), status (100..599), delayMs (0..30,000, default 0), bodyType (json|text|html|xml|raw|file), body (str ≤5,000,000 — a `data:` URL when `bodyType=file`), fileName (opt), contentType (opt — overrides the body-type default), headers (KeyValue[] max 50), enabled (bool, default true) }`.

#### `GET /api/v1/mock-servers`
List mock servers (cursor-paginated).
- **Auth:** viewer + `read:endpoints`
- **Response:** `{ items: MockServer[], nextCursor }`. Each: `{ id, workspaceId, name, baseUrl, routes: MockRoute[], createdBy, createdAt, updatedAt }`. `baseUrl` is the public serving root, `${PUBLIC_URL}/m/<slug>`.

#### `POST /api/v1/mock-servers`
Create a mock server.
- **Auth:** editor + `write:endpoints`
- **Body:** `name` (str 1..200), `routes` (MockRoute[] max 500, default `[]`).
- **Response:** `201` serialized server.

#### `PATCH /api/v1/mock-servers/:id`
Rename a mock server.
- **Auth:** editor + `write:endpoints`
- **Body:** `name` (str 1..200).
- **Response:** serialized server.

#### `DELETE /api/v1/mock-servers/:id`
Delete a mock server (and stop serving its routes).
- **Auth:** editor + `write:endpoints`
- **Response:** `204` no content.

#### `PUT /api/v1/mock-servers/:id/routes`
Full replace of a server's routes.
- **Auth:** editor + `write:endpoints`
- **Body:** `routes` (MockRoute[] max 500).
- **Response:** serialized server.
- **Notes:** `409 route_conflict` if two enabled routes share the same method + path.

#### `POST /api/v1/mock-servers/import`
Import an OpenAPI 3 / Swagger 2 document into a new mock server.
- **Auth:** editor + `write:endpoints`
- **Body (`importMockSchema`):** `format` (literal `'openapi'`), `data` (record of unknown — raw OpenAPI/Swagger JSON).
- **Response:** `201` serialized server.
- **Notes:** For each `paths.<path>.<method>` operation, picks the first `2xx` (else `default`) response, resolves an example from `example`/`examples`/`schema` (local `$ref`s into `components.schemas` / `definitions` are followed, depth-guarded), maps the content-type to a `bodyType`, and converts `{param}` → `:param`. Rejects with `400 invalid_openapi` if `paths` is missing or no operation yields a route.

### API Builder — Mock Runtime (served responses)

Mounted at ROOT (no `/api/v1` prefix), a catch-all mirroring the SQL runtime but returning static payloads:

**`{GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS} /m/*`** — the wildcard captures `/<serverSlug>/<route path>`.

**Request flow:** workspace/server resolved from the slug (or `X-Workspace-Id`) → route matched by `(method, path)` with exact match preferred over `:param` match, `HEAD` falling back to `GET` → disabled or unmatched → `404 mock_route`. On match: wait `delayMs`, then respond `status` with `Content-Type` = the route's effective content-type, the configured `headers`, and `body` (for `bodyType=file`, the `data:` URL is decoded to raw bytes with a `Content-Disposition: attachment; filename="<fileName>"`). No auth by default — mocks are public within the workspace's serving host. Each hit records a best-effort metric like the SQL runtime.

### API Builder — Runtime (user-defined endpoints)

Mounted at ROOT (no `/api/v1` prefix), as a separate root-mounted router in the same process. A single catch-all route handles all runtime traffic:

**`{GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS} /x/*`** — the wildcard captures the full endpoint path.

**Serving path pattern.** The request path is reconstructed as `/x/<wildcard>` (trailing slashes stripped). Workspace is resolved from the `X-Workspace-Id` header if present, otherwise from the host subdomain (`<slug>.<domain>`); an unresolved workspace returns `404 endpoint`. The endpoint row is then resolved by `(workspaceId, method, status='deployed')` and path matching: an exact stored-path match wins over a `:name` path-param match (`matchPath` binds `:name` segments, requiring equal segment counts). `HEAD` resolves against the `GET` endpoint. No match → `404 endpoint`.

**Request flow (per resolved endpoint):** CORS → rate limit → auth → param binding → (write execute | cache lookup → read SQL) via query-proxy (bound params) → JSON.

**Read vs write mode.** `source.mode` (default `read`) selects execution: `read` runs the single `source.query` as a `SELECT` (read-only txn, LIMIT-wrapped); `write` runs `source.statements[]` (ordered) in one read-write transaction and returns the last statement's rows. Write statements are restricted to `INSERT`/`UPDATE`/`DELETE`/`SELECT`/`WITH` (no DDL) and are never cached. Write mode primarily backs the API seeded by installed apps (see [Installed App API](#installed-app-api-generated)).

- **CORS.** Origins are honored only if configured on the endpoint (`origins` list, or `*`; with credentials, `*` reflects the origin). `OPTIONS` preflight with an `Access-Control-Request-Method` responds `204` with the configured `access-control-allow-*` headers (methods/headers fall back to the request's when unconfigured), including `max-age` and, when set, `allow-credentials`.
- **Rate limit.** Fixed 1-second window in Redis, per-endpoint, `rateLimitRps` (default 100). Exceeding it throws `429 rate_limited`. Fails open if Redis is down (availability over throttling).
- **Param binding.** Only declared `source.params` are read — from `pathParams` (`in:'path'`), query string (`in:'query'`), or the JSON request body (`in:'body'`, write endpoints). Missing/empty required params → `400 missing_param`; optional missing → `null`. Values are type-coerced (`coerceParam`/`coerceBodyParam`) then bound as SQL placeholders (`$N`/`?`), never interpolated.
- **Cache.** Only `GET`/`HEAD` and `cache.enabled` are cacheable. Cache key varies by query and path params, and by the bearer token when `varyByAuth`. Hits set `x-cache: hit` (and add `cacheHit: true`); misses set `x-cache: miss` and store the payload for `ttlSeconds` (strategy in-memory or redis).
- **Response body.** Read: `{ data: object[], rowCount, truncated, cacheHit }`. Write: `{ data: object[], rowCount, affected, cacheHit }` (`data` = last statement's rows, e.g. `RETURNING`; `affected` = its row count). `data` maps result columns to values per row.
- **Metrics.** Every request records `{ status, durationMs, cacheHit }` to the `ibrahim-metrics` event store (best-effort), feeding `GET /api/v1/endpoints/:id/stats`.

**Per-endpoint auth modes** (`endpoint-auth.ts`, `verifyEndpointAuth`; all verification failures collapse to `401`, role failures to `403`):

- **none** — no auth; the handler proceeds (returns `null` payload).
- **jwt** — requires a `Bearer` token. Verified with `jose` using `algorithm` (HS256/RS256/ES256) and optional `issuer`/`audience` checks. Key material is either a remote JWKS (`jwksUrl`, fetched through the SSRF guard and cached ~5 min per endpoint version) or a vault-stored secret via `secretRef`: HS256 uses the shared secret as an HMAC key; RS256/ES256 import a PEM public key (SPKI). Missing configured secret → `401`.
- **keycloak** — requires a `Bearer` token. Discovers the issuer from `<url>/realms/<realm>` and verifies against that realm's JWKS certs endpoint (`/protocol/openid-connect/certs`, SSRF-guarded, cached) with an `issuer` check. If `requiredRole` is set, it must appear in the token's realm roles or the `clientId`'s client roles, else `403`.

**Note:** There is no api-key or HMAC runtime auth mode — the implemented modes are `none`, `jwt`, and `keycloak`.


---

### Models

#### `GET /api/v1/models`
List models in the workspace (cursor-paginated).
- **Auth:** viewer + `read:models`
- **Path params:** none
- **Query:** `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor` (opaque string, optional)
- **Body:** none
- **Response:** `{ items: SerializedModel[], nextCursor: string | null }`

#### `POST /api/v1/models`
Create a model registry entry and its initial version.
- **Auth:** editor + `write:models`
- **Path params:** none
- **Query:** none
- **Body:** `slug?` (lowercase alnum+dash, optional — derived from `name` if absent), `name` (string 1–200), `description?` (≤5000), `task?` (≤200), `version` (1–100, default `"1"`), `source` (discriminated union on `kind`: `provider` = `{ provider: openai|anthropic|hf|replicate|bedrock|vertex|ollama|openai_compatible|gemini|groq|together|openrouter|deepseek|mistral|xai|cohere|azure_openai, modelId(1–500), apiKey?(1–10000), baseUrl?(http(s) URL, ≤1000, trailing slash trimmed) }` | `upload` = `{ uploadRef matching ^model-uploads/ }` | `path` = `{ path(1–2000) }`), `inputs` (array of field `{ name(identifier), type(string|number|boolean|json|image|audio|video|file, default string), required(bool default false), description?(≤2000) }`, ≤100, unique names, default `[]`), `outputs` (same field shape, default `[]`), `rateLimitRps` (int 1–10000, default 100), `registry?` (PLAN_8 P5 metadata: `stage` (development|validation|staging|production|archived), `framework` (onnx|pytorch|tensorflow|sklearn|xgboost|lightgbm|custom_python|hosted_provider), `runtime?`, `containerImage?`, `dependencies?` (≤500 strings), `git?` `{ connectionId?, repo?, ref?, commitSha?, path? }`, `lineage?` `{ datasetVersionId?, featureSetId?, experimentRunId?, trainingJobId?, workflowRunId? }`, `metrics?` (record of number|string), `governance?` `{ owner?, approvalRequired?, riskLevel(low|medium|high)?, securityStatus(not_scanned|passed|warning|failed)?, deploymentPolicy(manual_approval|allow_staging|allow_production)? }` — all fields optional)
- **Response:** `201` SerializedModel
- **Notes:** provider `apiKey` is written to the vault (`vault.put(ws,'model',id,VAULT_CRED_KEY,...)`), never persisted in the source jsonb; slug collision → `409 slug_taken`. A provider `baseUrl` is validated at write time: it must resolve, must be http(s), and must not land in link-local space (169.254.0.0/16, fe80::/10, fd00:ec2::/32 — cloud metadata) → `403 ssrf_blocked`. Ordinary private/LAN addresses are allowed on purpose, since a self-hosted Ollama / vLLM host lives there; providers with no platform default and no `baseUrl` → `400 missing_base_url`.

#### `GET /api/v1/models/:id`
Fetch a single model by id.
- **Auth:** viewer + `read:models`
- **Path params:** `id` (model uuid)
- **Query:** none
- **Body:** none
- **Response:** SerializedModel

#### `PATCH /api/v1/models/:id`
Partially update a model.
- **Auth:** editor + `write:models`
- **Path params:** `id` (model uuid)
- **Query:** none
- **Body:** `name?` (1–200), `description?` (≤5000, nullable), `task?` (≤200, nullable), `source?` (same source union as create), `inputs?`, `outputs?` (field arrays), `rateLimitRps?` (int 1–10000), `registry?` (same metadata object; `null` clears it — a supplied object replaces the stored one wholesale, there is no deep merge)
- **Response:** SerializedModel
- **Notes:** a provider `source.apiKey` is stored in vault; switching source to a non-provider kind removes the vault cred (`vault.remove('model',id,VAULT_CRED_KEY)`).

#### `DELETE /api/v1/models/:id`
Delete a model, its versions, and all vault creds.
- **Auth:** editor + `write:models`
- **Path params:** `id` (model uuid)
- **Query:** none
- **Body:** none
- **Response:** `204` (empty)
- **Notes:** cascades delete of `modelVersions` rows and `vault.removeAll('model', id)`.

#### `POST /api/v1/models/uploads`
Upload a model artifact file, returning a reference usable as an `upload` source.
- **Auth:** editor + `write:models`
- **Path params:** none
- **Query:** none
- **Body:** multipart file part (single file; type checked by `checkUploadType`; capped at `MODEL_UPLOAD_MAX_BYTES`)
- **Response:** `201` `{ uploadRef, filename, sizeBytes }`
- **Notes:** presigned/object-store upload via `uploadModelFile`; oversized part → `400 file_too_large`, non-multipart → `400 invalid_body`, missing part → `400 missing_file`.

#### `POST /api/v1/models/:id/versions`
Create a new version; it becomes the model's current version/source.
- **Auth:** editor + `write:models`
- **Path params:** `id` (model uuid)
- **Query:** none
- **Body:** `version` (string 1–100), `source` (same source union as create), `registry?` (same metadata object — omitted means the new version inherits the model's current metadata)
- **Response:** `201` SerializedModel (updated current pointer)
- **Notes:** provider `apiKey` written to vault; duplicate version → `409 version_exists`.

#### `GET /api/v1/models/:id/versions`
List all versions of a model (newest first).
- **Auth:** viewer + `read:models`
- **Path params:** `id` (model uuid)
- **Query:** none
- **Body:** none
- **Response:** `{ items: [{ id, version, source, registry, createdAt }] }`
- **Notes:** `source` is serialized like everywhere else — a provider credential shows as `apiKey: { set: true }`, never the vault ref.

#### `POST /api/v1/models/:id/enable-api`
Enable the prediction API for the model (loop-generated, `enabled=true`).
- **Auth:** editor + `write:models`
- **Path params:** `id` (model uuid)
- **Query:** none
- **Body:** none
- **Response:** SerializedModel (with `apiEnabled: true`)

#### `POST /api/v1/models/:id/disable-api`
Disable the prediction API for the model (loop-generated, `enabled=false`).
- **Auth:** editor + `write:models`
- **Path params:** `id` (model uuid)
- **Query:** none
- **Body:** none
- **Response:** SerializedModel (with `apiEnabled: false`)

#### `GET /api/v1/models/:id/stats`
Return 24h prediction metrics aggregated from the event store.
- **Auth:** viewer + `read:models`
- **Path params:** `id` (model uuid)
- **Query:** none
- **Body:** none
- **Response:** `{ predictions24h: number, p95LatencyMs: number, errorRate: number }`
- **Notes:** event store outage degrades gracefully to all-zeros rather than erroring.

#### `GET /api/v1/models/providers`
List the model source provider catalog (static per deployment).
- **Auth:** viewer + `read:models`
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** `{ items: [{ kind, label, api, auth: "required"|"optional"|"none", defaultBaseUrl, baseUrlRequired, baseUrlEditable, selfHosted, canListModels, modelIdPlaceholder, docsUrl, note? }] }`
- **Notes:** `defaultBaseUrl` reflects the running config (`OLLAMA_API_BASE`, `OPENAI_API_BASE`, …), so an air-gapped install advertises its own endpoints. `openai_compatible` and `azure_openai` have no default → `baseUrlRequired: true`.

#### `POST /api/v1/models/providers/test`
Probe a provider endpoint with credentials that are not saved yet — lists the endpoint's models. No prediction is run and no tokens are spent.
- **Auth:** editor + `write:models`
- **Path params:** none
- **Query:** none
- **Body:** `provider` (provider enum), `baseUrl?` (http(s) URL), `apiKey?` (1–10000), `modelId?` (≤500)
- **Response:** `{ provider, baseUrl, status: "ok"|"error"|"unsupported", latencyMs, models: string[], modelIdFound?, error?: { code, message } }`
- **Notes:** upstream failures (unreachable host, bad key, 4xx) come back as `status: "error"` with the reason rather than a 5xx. Providers that cannot enumerate models (`hf`, `replicate`, `bedrock`, `vertex`) return `status: "unsupported"`. A provider with no resolvable endpoint → `400 missing_base_url`.

#### `POST /api/v1/models/:id/test`
Same probe for a registered model, using its stored endpoint and vaulted credential.
- **Auth:** viewer + `read:models`
- **Path params:** `id` (model slug or uuid)
- **Query:** none
- **Body:** none
- **Response:** same shape as `/models/providers/test`; `modelIdFound` reports whether the model's own `modelId` is served by the endpoint
- **Notes:** non-provider sources → `409 not_a_provider_model`.

#### `POST /api/v1/models/:id/predict`
Run a prediction against the model's provider (provider-proxied runtime).
- **Auth:** viewer + `predict:models`
- **Path params:** `id` (model slug per frontend convention; uuid also accepted)
- **Query:** none
- **Body:** prediction inputs — either JSON matching the model's `inputs` schema, or multipart (file parts → Buffers for binary fields, value parts → strings, coerced). Validated by `validateInputs`.
- **Response:** `{ outputs, model: "<slug>@<version>", latency_ms }`
- **Notes:** requires `apiEnabled`, `status === 'ready'`, and `source.kind === 'provider'` (else `409 api_disabled` / `model_not_ready`); per-model redis rate limit (`rateLimitRps`, fail-open) → `429 rate_limited`; provider apiKey read from vault via `source.credRef`; metrics recorded to `ibrahim-metrics` with periodic PII input sampling; the driver calls `source.baseUrl` when set, otherwise the provider default from config, so a self-hosted Ollama / vLLM / gateway model serves through the same route.

---

### State Machines

#### `GET /api/v1/state-machines`
List state machines in the workspace (cursor-paginated).
- **Auth:** viewer + `read:state-machines`
- **Path params:** none
- **Query:** `status?` (`active`|`paused`), `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor?` (opaque string)
- **Body:** none
- **Response:** `{ items: SerializedMachine[], nextCursor: string | null }` (each machine includes a computed `webhookUrl`)

#### `POST /api/v1/state-machines`
Create a state machine definition.
- **Auth:** editor + `write:state-machines`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–120), `description` (≤2000, default `""`), `definition` (`{ states[], transitions[] }`; states = `{ id(1–120), label(≤255, default ""), kind(initial|normal|final, default normal), description(≤2000, default ""), entryActions[≤10] }`, ≤200; transitions = `{ id(1–120), from, to, event(1–255), conditionLogic(AND|OR, default AND), conditions[≤20 of { field(1–512), operator(==|!=|>|>=|<|<=|contains|exists), value? }], actions[≤10] }`, ≤500; each action = discriminated union on `type`: `sql { sourceId(uuid), query(1–20000) }` | `webhook { method(GET|POST|PUT|PATCH|DELETE, default POST), url(≤2048), body(≤20000, default "") }` | `workflow { workflowId(uuid) }`; default `{ states:[], transitions:[] }`), `layout` (record, nullable, default null), `status` (active|paused, default active), `autoCreateInstances` (bool, default false)
- **Response:** `201` SerializedMachine
- **Notes:** a webhook token is generated; only its sha256 hash is stored, and the raw token appears in the returned `webhookUrl`.

#### `GET /api/v1/state-machines/:id`
Fetch a single state machine by id.
- **Auth:** viewer + `read:state-machines`
- **Path params:** `id` (machine uuid)
- **Query:** none
- **Body:** none
- **Response:** SerializedMachine

#### `PATCH /api/v1/state-machines/:id`
Partially update a state machine.
- **Auth:** editor + `write:state-machines`
- **Path params:** `id` (machine uuid)
- **Query:** none
- **Body:** partial of the create body (all fields optional): `name?`, `description?`, `definition?`, `layout?`, `status?`, `autoCreateInstances?`
- **Response:** SerializedMachine
- **Notes:** renaming re-derives a unique slug; empty patch returns the existing machine unchanged.

#### `DELETE /api/v1/state-machines/:id`
Delete a machine along with its history and instances.
- **Auth:** editor + `write:state-machines`
- **Path params:** `id` (machine uuid)
- **Query:** none
- **Body:** none
- **Response:** `204` (empty)
- **Notes:** cascades delete of `machineHistory` and `machineInstances`.

#### `POST /api/v1/state-machines/:id/validate`
Run structural + referential validation on the machine's definition.
- **Auth:** viewer + `read:state-machines` (note: read guard, not write)
- **Path params:** `id` (machine uuid)
- **Query:** none
- **Body:** none
- **Response:** `{ ok: boolean, errors: string[] }`

#### `POST /api/v1/state-machines/:id/instances`
Create a new instance of a machine.
- **Auth:** editor + `write:state-machines`
- **Path params:** `id` (machine uuid)
- **Query:** none
- **Body:** `businessKey` (string 1–255), `context` (record, default `{}`)
- **Response:** `201` SerializedInstance

#### `GET /api/v1/state-machines/:id/instances`
List instances of a machine (cursor-paginated, filterable).
- **Auth:** viewer + `read:state-machines`
- **Path params:** `id` (machine uuid)
- **Query:** `state?` (≤120), `status?` (`running`|`completed`|`failed`), `limit` (int 1–MAX_LIMIT, default DEFAULT_LIMIT), `cursor?`
- **Body:** none
- **Response:** `{ items: SerializedInstance[], nextCursor: string | null }`

#### `GET /api/v1/instances/:id`
Fetch a single instance with its full transition history.
- **Auth:** viewer + `read:state-machines`
- **Path params:** `id` (instance uuid)
- **Query:** none
- **Body:** none
- **Response:** SerializedInstance plus `history: [{ id, kind, from, to, event, at, payload, transitionId, conditionsEvaluated, actionsRun: [{ index, action, result }] }]`

#### `POST /api/v1/instances/:id/events`
Deliver an event to an instance, possibly triggering a transition.
- **Auth:** editor + `write:state-machines`
- **Path params:** `id` (instance uuid)
- **Query:** none
- **Body:** `event` (string 1–255), `payload` (record, default `{}`)
- **Response:** `{ transitioned, from, to, historyId, instance: SerializedInstance }`

#### `POST /api/v1/hooks/state-machines/:machineToken`
External event ingress via webhook token (no session — token-authenticated, rate-limited).
- **Auth:** none (no session/role/scope); authenticated by the raw `machineToken` in the path, looked up by sha256 hash. Rate-limited to 240 requests/minute keyed by token.
- **Path params:** `machineToken` (raw webhook token)
- **Query:** none
- **Body:** `event` (string 1–255), `payload` (record, default `{}`), `businessKey` (string 1–255)
- **Response:** `{ transitioned, from, to, instanceId, currentState }`
- **Notes:** paused machine → `409 machine_paused`; unknown instance is auto-created only if `autoCreateInstances` is set, otherwise `404`.


---

### Apps (Marketplace)

Base path `/api/v1`. Auth via session cookie `ibrahim_sid` or `Bearer ibr_...` plus `X-Workspace-Id` header. Mutating requests accept `Idempotency-Key`. Guard sets: `read` = `requireRole('viewer')` + `requireScope('read:apps')`, `write` = `requireRole('editor')` + `requireScope('write:apps')`, `admin` = `requireRole('admin')` + `requireScope('write:apps')`.

#### `GET /api/v1/apps/catalog`
List the server-owned, versioned marketplace catalog.
- **Auth:** viewer + `read:apps`
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** `{ apps: [{ id, name, description, category, version, tables, endpoints }] }` — `endpoints` is the list of API routes the app seeds on install: `[{ method, path, summary, mode, params }]` (`path` is relative to the app, e.g. `accounts/:id`; `mode` is `read`|`write`).

#### `GET /api/v1/apps/catalog/:appId/ddl`
Preview the DDL statements for a catalog app in a target dialect/schema.
- **Auth:** viewer + `read:apps`
- **Path params:** `appId` — catalog app id
- **Query:** `dialect` enum `postgresql`|`mysql` (default `postgresql`); `schema` optional SQL identifier (max 63, defaults to appId with `-`→`_`)
- **Body:** none
- **Response:** `{ appId, dialect, schema, statements[], sql }`
- **Notes:** 404 `app` if appId is unknown.

#### `POST /api/v1/apps/install`
Install a catalog app into a schema on a workspace data source (async job).
- **Auth:** editor + `write:apps`
- **Path params:** none
- **Query:** none
- **Body:** `appId` string (min 1); `dataSourceId` uuid; `schemaName` SQL identifier (1–63 chars, not a reserved schema)
- **Response:** `202` `{ installId, jobId|null, id, appId, appVersion, dataSourceId, dataSourceName, schemaName, status, error, installedAt, createdAt }`
- **Notes:** 404 if app unknown; 400 if source type is not postgresql/mysql; 409 `install_conflict` if the schema already has an app installed. Audit-logged.
- **Generated API:** on success the installer both (a) creates the schema + tables (DDL) and (b) seeds the app's `deployed_endpoints` — the app's CRUD + business-logic API served at `/x/<schemaName>/...` (see [API Builder — Runtime](#api-builder--runtime-user-defined-endpoints) and [Installed App API](#installed-app-api-generated) below). Seeded endpoints are tagged with the install id, auth `none`, and are removed on uninstall / re-seeded on upgrade. If endpoint seeding fails the install goes `failed` (`endpoint seeding failed: ...`).

#### `GET /api/v1/apps/installs`
List app installs in the workspace (cursor-paginated).
- **Auth:** viewer + `read:apps`
- **Path params:** none
- **Query:** `limit` int 1–100 (default 50); `cursor` opaque string; `status` enum `installing`|`installed`|`failed`|`removed`
- **Body:** none
- **Response:** `{ items: [serialized install], nextCursor }`

#### `GET /api/v1/apps/installs/:id`
Fetch a single app install.
- **Auth:** viewer + `read:apps`
- **Path params:** `id` — install id
- **Query:** none
- **Body:** none
- **Response:** serialized install `{ id, appId, appVersion, dataSourceId, dataSourceName, schemaName, status, error, installedAt, createdAt }`

#### `DELETE /api/v1/apps/installs/:id`
Uninstall an app, optionally dropping its schema.
- **Auth:** admin + `write:apps`
- **Path params:** `id` — install id
- **Query:** none
- **Body:** `dropSchema` boolean (default false)
- **Response:** `200` `{ id, status: "removed", dropSchema }`
- **Notes:** 409 `install_active` if still installing; 409 `already_removed` if already removed; 400 `drop_failed` if `DROP SCHEMA` fails. Always removes the seeded `/x/<schema>/...` endpoints (regardless of `dropSchema`). Audit-logged.

#### `POST /api/v1/apps/installs/:id/upgrade`
Apply additive migrations to bring an install to the catalog's current version.
- **Auth:** editor + `write:apps`
- **Path params:** `id` — install id
- **Query:** none
- **Body:** none
- **Response:** `{ upgraded, fromVersion, toVersion, additions[], applied? }` — `upgraded:false` with empty additions when already current.
- **Notes:** 409 `not_installed` unless status is `installed`; 400 `destructive_upgrade` (with offending changes) if the diff is not purely additive. On upgrade the seeded endpoints are torn down and re-seeded from the new catalog version. Audit-logged.

#### Installed App API (generated)

On install, every app in the catalog seeds a set of live endpoints served by the [API Builder runtime](#api-builder--runtime-user-defined-endpoints) at **`/x/<schemaName>/<path>`** (workspace resolved via `X-Workspace-Id` header or host subdomain; seeded auth is `none`). These are ordinary `deployed_endpoints` rows tagged with the install id, so they also appear in `GET /api/v1/endpoints`.

- **Read endpoints** (`mode: read`) run a single `SELECT` (read-only txn, LIMIT-wrapped) → `{ data, rowCount, truncated, cacheHit }`.
- **Write endpoints** (`mode: write`) run ordered statements in one transaction and return the last statement's rows → `{ data, rowCount, affected, cacheHit }`. Params come from the JSON body (`in: body`), path (`in: path`), or query string. On PostgreSQL the created/updated row is echoed via `RETURNING *`; MySQL strips `RETURNING` (row not echoed, `affected` still set).

The exact routes per app are in `GET /api/v1/apps/catalog` (`endpoints[]`). Example — **Core Banking** (schema `core_banking`):

| Method | Path | Mode | Purpose |
|--------|------|------|---------|
| GET | `/x/core_banking/customers` | read | List customers |
| GET | `/x/core_banking/customers/:id` | read | Get a customer |
| POST | `/x/core_banking/customers` | write | Create a customer — body `{ full_name, email }` |
| GET | `/x/core_banking/accounts` | read | List accounts |
| GET | `/x/core_banking/accounts/:id` | read | Get an account |
| POST | `/x/core_banking/accounts` | write | Open an account — body `{ customer_id, account_number, currency? }` |
| GET | `/x/core_banking/accounts/:id/transactions` | read | An account's transactions |
| POST | `/x/core_banking/transactions` | write | Post a transaction **and** move the ledger balance atomically — body `{ account_id, amount, direction: "credit"\|"debit", description? }` |

Example — post a credit:
```
POST /x/core_banking/transactions
X-Workspace-Id: <wsId>
Content-Type: application/json

{ "account_id": "<uuid>", "amount": 100, "direction": "credit", "description": "opening deposit" }
→ 200 { "data": [{ "id": "...", "account_id": "...", "amount": "100.00", "direction": "credit", ... }], "rowCount": 1, "affected": 1, "cacheHit": false }
```
The matching `UPDATE accounts SET balance = ...` and `INSERT INTO transactions ...` run in the same transaction — a failure in either rolls back both. The other apps (CRM, Inventory, HR & Payroll, E-commerce, Helpdesk) seed analogous CRUD plus their own logic endpoints (e.g. Inventory `POST /stock_movements` adjusts the stock level; E-commerce `POST /order_items` draws down product stock and bumps the order total; Helpdesk `POST /tickets/:id/close`).

### Infra

Base path `/api/v1`. Session/Bearer auth + `X-Workspace-Id` as above, EXCEPT the `/infra/agent/*` routes which use agent-token auth. Guard sets: `read` = `requireRole('viewer')` + `requireScope('read:infra')`, `write` = `requireRole('editor')` + `requireScope('write:infra')`, `admin` = `requireRole('admin')` + `requireScope('write:infra')`.

#### `POST /api/v1/infra/agent/register`
Exchange a one-time join token for a long-lived agent token (node enrollment).
- **Auth:** agent token (join token in body; no session/workspace)
- **Path params:** none
- **Query:** none
- **Body:** `joinToken` string (10–400); `agentVersion` string (1–60, default `unknown`)
- **Response:** `201` `{ nodeId, agentToken, intervalSeconds }`
- **Notes:** 401 if the join token is invalid or already consumed.

#### `POST /api/v1/infra/agent/ingest`
Agent heartbeat: push node metrics, status, and container stats.
- **Auth:** agent token (`Authorization: Bearer <agentToken>` — node key, not a session)
- **Path params:** none
- **Query:** none
- **Body:** `agentVersion` string (1–60, optional); `status` enum `online`|`degraded` (default `online`); `metrics` `{ cpu?, memory?, disk?, network? }` numbers (default `{}`); `containers` array (max 1000) of `{ id, name, image, status, cpuPct, memMb, restarts }` (default `[]`)
- **Response:** `{ ok: true }`
- **Notes:** metric writes are best-effort (ES may be down); heartbeat/containers still persist to Postgres.

#### `GET /api/v1/infra/agent/commands`
Agent poll for pending commands (e.g. log-stream requests); drained on read.
- **Auth:** agent token (Bearer)
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** `{ commands: [...] }`

#### `POST /api/v1/infra/agent/logs`
Agent relays log lines for an in-flight log-stream request to SSE subscribers.
- **Auth:** agent token (Bearer)
- **Path params:** none
- **Query:** none
- **Body:** `requestId` uuid; `lines` array of strings (each max 8000, up to 500, default `[]`); `eof` boolean (default false)
- **Response:** `{ ok: true }`
- **Notes:** 404 if the request is unknown or does not belong to this node. Publishes to realtime channel `node-logs:{requestId}`.

#### `GET /api/v1/infra/nodes`
List infra nodes in the workspace (cursor-paginated).
- **Auth:** viewer + `read:infra`
- **Path params:** none
- **Query:** `limit` int 1–MAX_LIMIT (default DEFAULT_LIMIT); `cursor` opaque string
- **Body:** none
- **Response:** `{ items: [serialized node], nextCursor }` — node = `{ id, workspaceId, name, roleTags, agentVersion, status, lastSeenAt, cloud, ssh, enrolled, containerCount, createdBy, createdAt, updatedAt }`

#### `POST /api/v1/infra/nodes`
Create a node and mint its one-time join token.
- **Auth:** editor + `write:infra`
- **Path params:** none
- **Query:** none
- **Body:** `name` string (1–200); `roleTags` string array (each 1–60, max 30, default `[]`); `cloud` nullable `{ provider, region?, instanceType?, hourlyCostUsd? }`; `ssh` nullable `{ host, port(default 22), user }`; `sshPrivateKey` PEM string (1–64000, optional, write-only → vault)
- **Response:** `201` serialized node + `joinToken` (returned exactly once)
- **Notes:** Audit-logged.

#### `GET /api/v1/infra/nodes/:id`
Fetch a single node.
- **Auth:** viewer + `read:infra`
- **Path params:** `id` — node id
- **Query:** none
- **Body:** none
- **Response:** serialized node

#### `PATCH /api/v1/infra/nodes/:id`
Update node fields; optionally replace the vault SSH key.
- **Auth:** editor + `write:infra`
- **Path params:** `id` — node id
- **Query:** none
- **Body:** (all optional) `name` (1–200); `roleTags` (array, each 1–60, max 30); `cloud` nullable cloud info; `ssh` nullable ssh config; `sshPrivateKey` (1–64000)
- **Response:** serialized node
- **Notes:** Audit-logged.

#### `POST /api/v1/infra/nodes/:id/rotate-join-token`
Mint a fresh one-time join token and clear the current agent token (re-enroll a wiped agent).
- **Auth:** editor + `write:infra`
- **Path params:** `id` — node id
- **Query:** none
- **Body:** none
- **Response:** `{ joinToken }`
- **Notes:** Audit-logged.

#### `DELETE /api/v1/infra/nodes/:id`
Delete a node and purge its vault secrets.
- **Auth:** editor + `write:infra`
- **Path params:** `id` — node id
- **Query:** none
- **Body:** none
- **Response:** `204` (empty)
- **Notes:** Audit-logged.

#### `GET /api/v1/infra/nodes/:id/metrics`
Time-series for one node metric axis.
- **Auth:** viewer + `read:infra`
- **Path params:** `id` — node id
- **Query:** `range` enum `15m`|`1h`|`6h`|`24h`|`7d` (default `1h`); `metric` enum `cpu`|`memory`|`disk`|`network` (default `cpu`); `step` int 5–86400 seconds (optional)
- **Body:** none
- **Response:** `{ metric, range, step, points }`

#### `GET /api/v1/infra/nodes/:id/containers`
Last-reported container stats for a node.
- **Auth:** viewer + `read:infra`
- **Path params:** `id` — node id
- **Query:** none
- **Body:** none
- **Response:** `{ items: [container stat], reportedAt }`

#### `GET /api/v1/infra/nodes/:id/logs`
SSE stream of node logs — queues a log command to the agent and relays pushed lines.
- **Auth:** viewer + `read:infra`
- **Path params:** `id` — node id
- **Query:** exactly one of `container` (1–255) or `unit` (1–255); `lastEventId` optional (SSE resume)
- **Body:** none
- **Response:** SSE stream on channel `node-logs:{requestId}` (`log` events `{ line }`, terminal `eof` event)
- **Notes:** 409 `node_offline` if the agent is offline.

#### `POST /api/v1/infra/nodes/:id/terminal`
Open an audited browser SSH terminal session; returns a WS ticket.
- **Auth:** admin + `write:infra`
- **Path params:** `id` — node id
- **Query:** none
- **Body:** `record` boolean (default false — records full transcript to object storage)
- **Response:** `201` `{ sessionId, sessionToken, wsUrl, expiresAt }`
- **Notes:** 400 `node_no_ssh` if no ssh config; 400 `node_no_ssh_key` if no vault key. `wsUrl` points at the terminal WS bridge (below). Audit-logged (`node.terminal_open`).

#### `GET /api/v1/infra/k8s/:targetId/namespaces`
List Kubernetes namespaces for a target.
- **Auth:** viewer + `read:infra`
- **Path params:** `targetId` — must be a UUID
- **Query:** none
- **Body:** none
- **Response:** `{ items: [...] }`
- **Notes:** 400 `invalid_target` if targetId is not a UUID.

#### `GET /api/v1/infra/k8s/:targetId/pods`
List pods in a namespace.
- **Auth:** viewer + `read:infra`
- **Path params:** `targetId` — UUID
- **Query:** `namespace` (1–253, defaults to `default`)
- **Body:** none
- **Response:** `{ items: [...] }`
- **Notes:** 400 `invalid_target` if targetId is not a UUID.

#### `GET /api/v1/infra/k8s/:targetId/deployments`
List deployments in a namespace.
- **Auth:** viewer + `read:infra`
- **Path params:** `targetId` — UUID
- **Query:** `namespace` (1–253, defaults to `default`)
- **Body:** none
- **Response:** `{ items: [...] }`
- **Notes:** 400 `invalid_target` if targetId is not a UUID.

#### `GET /api/v1/infra/k8s/:targetId/events`
List events in a namespace.
- **Auth:** viewer + `read:infra`
- **Path params:** `targetId` — UUID
- **Query:** `namespace` (1–253, defaults to `default`)
- **Body:** none
- **Response:** `{ items: [...] }`
- **Notes:** 400 `invalid_target` if targetId is not a UUID.

#### `GET /api/v1/infra/cost`
Estimate infra cost across the workspace over a range.
- **Auth:** viewer + `read:infra`
- **Path params:** none
- **Query:** `range` enum `15m`|`1h`|`6h`|`24h`|`7d` (default `24h`)
- **Body:** none
- **Response:** cost estimate object (from `estimateCost`)

#### `WS /ws/node-terminal` (terminal bridge)
WebSocket SSH terminal bridge established from the `POST .../terminal` response `wsUrl`.
- **Auth:** hub ticket verified on WS upgrade — connection URL carries `?session={sessionId}&token={sessionToken}`. The token must be a valid ticket that includes channel `node-terminal:{session}`, and the Redis session (single-use, consumed on connect) must match the ticket's `userId`.
- **Connection URL:** `{PUBLIC_URL as ws/wss}/ws/node-terminal?session=<sessionId>&token=<sessionToken>` (from `wsUrl`)
- **Query:** `session` — sessionId; `token` — sessionToken from the terminal POST
- **Messages (client→server):** JSON frames `{ type: "stdin", data }` or `{ type: "resize", cols, rows }`; raw text is treated as stdin
- **Messages (server→client):** raw shell stdout/stderr as UTF-8 text; `{ type: "error", message }` on failure
- **Notes:** Close codes — `4401` invalid ticket / expired session, `4404` node unavailable, `4412` node has no ssh key. `terminal.start`/`terminal.stop` are audited; with `record=true` the transcript is uploaded to object storage on close. Not under `/api/v1`; mounted directly on the HTTP server via the upgrade handler.

### Cloud Accounts

Provider account credentials (AWS, GCP, Azure, DigitalOcean, Linode, Cloudflare) held in the workspace so the platform can enumerate resources and pull billing. Mounted under `/api/v1/cloud-accounts`. Secret material is written to the vault under (`cloud`, accountId, key) and is **never** serialized in list/get/create responses — those carry only `{ set: true }` presence flags. Plaintext is returned only by the reveal route (credential-class: admin + session).

Provider enum: `aws` | `gcp` | `azure` | `digitalocean` | `linode` | `cloudflare`. Each provider declares a strict config + secret schema (validated on write; unknown secret keys → 400 `unknown_secret_keys`):

| Provider | `config` (non-secret) | `secrets` (→ vault) |
|---|---|---|
| `aws` | `region` (string, required), `roleArn` (string, optional), `externalId` (string, optional) | `accessKeyId`, `secretAccessKey`, `sessionToken` — all optional (see AWS auth modes below) |
| `gcp` | `projectId` (string, required) | `serviceAccountJson` (string, required — validated as JSON) |
| `azure` | `subscriptionId` (string, required) | `tenantId`, `clientId`, `clientSecret` (all required) |
| `digitalocean` | — | `token` (required) |
| `linode` | — | `token` (required) |
| `cloudflare` | `accountId` (string, required) | `apiToken` (required) |

**AWS auth modes** — an aws account authenticates one of two ways (resolved per call, shared by ping/resources/cost/metrics):
- **Static keys:** provide `accessKeyId` + `secretAccessKey` (+ optional `sessionToken`), no `roleArn`.
- **Cross-account role:** set `config.roleArn` (+ optional `config.externalId`). The platform's own ambient identity (task/instance role or env creds) calls `AssumeRole` for temporary credentials — the customer grants access via a role trust + external id and never shares keys. If static keys *and* `roleArn` are both present, the keys are used as the base identity for the assume.
- An aws account with neither a `roleArn` nor `accessKeyId`+`secretAccessKey` resolves to `wrong_credentials` (creation still succeeds with `status='error'`).

**Account object (response):** `{ id, workspaceId, name, provider, config, secrets, status, statusMessage, lastCheckedAt, createdBy, createdAt, updatedAt }`. `secrets` masked as `{ [key]: { set: true } }`. `status` ∈ `connected` | `error` | `unknown`.

#### `GET /api/v1/cloud-accounts`
List cloud accounts in the workspace.
- **Auth:** viewer + `read:infra`
- **Path params:** none
- **Query:** `limit` (int 1–100, default DEFAULT_LIMIT), `cursor` (string, optional), `provider` (provider enum, optional filter)
- **Body:** none
- **Response:** `{ items: [account], nextCursor }`. Secret presence flags from `vault.listKeys('cloud', id)`; values never returned.

#### `POST /api/v1/cloud-accounts`
Connect a cloud account (validates config+secrets against the provider schema, then pings the provider).
- **Auth:** editor + `write:infra`
- **Path params:** none
- **Query:** none
- **Body:** `name` (string 1–120), `provider` (provider enum), `config` (record, default `{}`, re-validated per provider), `secrets` (record of string, default `{}`, keys validated against the provider's `secretKeys`)
- **Response:** `201`, serialized account (secret keys reflect the submitted `secrets`). Initial `status` reflects the ping result (`connected`/`error`).
- **Notes:** Provider ping failure does not block creation — the account is stored with `status='error'` and `statusMessage` set. Non-empty secret strings are written to the vault. Writes audit `cloud_account.create`. Accepts `Idempotency-Key`.

#### `GET /api/v1/cloud-accounts/:id`
Fetch one cloud account.
- **Auth:** viewer + `read:infra`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** serialized account with masked secret presence flags. `404 cloud_account` if not in the workspace.

#### `PATCH /api/v1/cloud-accounts/:id`
Update an account's name, config, and/or secrets.
- **Auth:** editor + `write:infra`
- **Path params:** `id`
- **Query:** none
- **Body:** all optional — `name` (string 1–120), `config` (record, merged then re-validated), `secrets` (record of string|null — PATCH semantics: absent = keep, `null` = clear, string = replace). `provider` is rejected (`400 provider_immutable`).
- **Response:** serialized account (unchanged existing row if body is empty).
- **Notes:** If config or any secret changes, `status` → `unknown`, `statusMessage` cleared. Secret writes go to the vault. Writes audit `cloud_account.update`. Accepts `Idempotency-Key`.

#### `DELETE /api/v1/cloud-accounts/:id`
Delete a cloud account and its vault secrets.
- **Auth:** editor + `write:infra`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `204` no content.
- **Notes:** Removes all vault secrets (`vault.removeAll('cloud', id)`). Writes audit `cloud_account.delete`. `409 account_in_use` (includes `dependents`) if referenced by other resources.

#### `POST /api/v1/cloud-accounts/:id/test`
Re-validate stored credentials against the provider.
- **Auth:** editor + `write:infra`
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `PingResult` `{ ok, latencyMs, message }`. Persists fresh `status` (`connected`/`error`)/`statusMessage` (the ping message)/`lastCheckedAt`.

#### `POST /api/v1/cloud-accounts/:id/reveal`
Reveal the plaintext credentials for a stored account.
- **Auth:** **admin + session only** (credential-class; bearer API tokens rejected with `403`)
- **Path params:** `id`
- **Query:** none
- **Body:** none
- **Response:** `{ secrets: Record<string, string> }` — the decrypted secret map from the vault (e.g. `{ accessKeyId, secretAccessKey }`).
- **Notes:** Scoped to the current (`X-Workspace-Id`) workspace. `404 cloud_account` if not found or the vault returns no value. Writes `cloud_account.reveal` audit event (metadata: `accountId`, revealed `keys`). Accepts `Idempotency-Key`.

#### `GET /api/v1/cloud-accounts/:id/resources`
List live resources owned by the account (compute, databases, storage, load balancers, …), discovered via the provider driver using the stored credentials.
- **Auth:** viewer + `read:infra`
- **Path params:** `id`
- **Query:** `type` (string, optional — filter by resource type), `region` (string, optional)
- **Body:** none
- **Response:** `{ items: CloudResource[] }` where `CloudResource = { id, type, name, region, status, metadata }`. `type` is provider-normalized (`compute` | `database` | `storage` | `loadbalancer` | `network` | `cdn` | `serverless` | `other`).
- **Notes:** Proxied live from the provider driver using the vault-stored secrets. Per provider: DigitalOcean/Linode/Cloudflare over their JSON REST APIs; Azure over ARM; GCP via the Compute aggregated list (service-account JWT); **AWS via a hybrid driver** — SDK v3 per-service clients for the XML APIs: EC2 `DescribeInstances` (type, CPU arch, private/public IP, VPC/subnet, security groups, AMI, volumes, AZ, tags), VPC/subnets/security groups/NAT gateways and `DescribeVpnConnections` (per-tunnel `VgwTelemetry`: status + accepted-route/BGP telemetry) → `network`, ELBv2 load balancers with target-group health, RDS `DescribeDBInstances` (engine, storage, Multi-AZ, read replicas, backups), Auto Scaling groups, and S3 `ListBuckets` (`storage`) — with per-bucket detail (region via `GetBucketLocation`, `versioning`, `encryption` algorithm, and `sizeBytes`/`objectCount` from CloudWatch daily storage metrics; detail capped at the first 50 buckets, each call failure-tolerant); EKS `ListClusters`+`DescribeCluster` (`compute` — version/platform/endpoint, plus best-effort node/pod counts fetched from the cluster's k8s API using an IAM-signed `k8s-aws-v1.` bearer token over the cluster's private CA), CloudFront `ListDistributions` (`cdn` — domain/aliases/origins/enabled), ElastiCache `DescribeCacheClusters` (`database` — engine/nodeType/nodes), and DynamoDB `ListTables`+`DescribeTable` (`database` — item count/size/billing mode, first 50 tables); plus hand-rolled SigV4 + fetch for the JSON APIs: Lambda `ListFunctions` (`serverless` — runtime/memory/timeout/handler) and ECS `ListClusters`+`DescribeClusters` (`compute` — container-instance/task/service counts). If a role is configured (`config.roleArn`) the driver STS-assumes it once and shares the creds across both paths. Rich per-resource fields land in `metadata` (with a `metadata.service` tag). A single AWS service failing on a non-credential error is skipped (partial results); credential failures propagate. `502 provider_unreachable` on connect/non-auth failure; `400 wrong_credentials` when the provider rejects the credentials (`401`/`403`/AWS auth errors) or a required secret is missing.

- **Required ALB routing metadata (frontend supported; backend driver change still required):** an ELBv2 `loadbalancer` resource with `metadata.lbType = "application"` should include `metadata.listeners: [{ listenerArn, protocol, port, sslPolicy?, certificateArns: string[], defaultActions: AlbAction[], rules: [{ ruleArn, priority, isDefault, conditions: [{ field, values: string[] }], actions: AlbAction[] }] }]`. An `AlbAction` has `{ type, order?, targetGroupArn? }` and may additionally contain normalized `targetGroups`, `forwardConfig`, `redirectConfig`, or `fixedResponseConfig` data. Listener/rule discovery should be best-effort so an ALB can still be returned when the caller lacks `elasticloadbalancing:DescribeListeners` or `elasticloadbalancing:DescribeRules`.

- **Frontend usage:** the architecture page's **Live VPC** topology is derived entirely client-side from this inventory — EC2 `metadata.vpcId`/`subnetId`, subnet `metadata.vpcId`, NAT `metadata.subnetId`, LB `metadata.vpcId`, and, when present, the LB's nested `metadata.listeners[].rules[]` form the VPC → subnet → EC2/NAT and VPC → ALB → listener → rule trees. No server-side infra-topology endpoint exists (the `/topology/graph` endpoint is the data-platform dependency graph, not cloud infra). **Planned (optional):** a server-computed `/cloud-accounts/:id/topology` could return normalized nodes+edges if client-side derivation becomes a bottleneck.

#### `GET /api/v1/cloud-accounts/:id/cost`
Billing / cost breakdown for the account over a period.
- **Auth:** viewer + `read:infra`
- **Path params:** `id`
- **Query:** `from` (ISO date, optional — defaults to start of current month), `to` (ISO date, optional — defaults to now)
- **Body:** none
- **Response:** `{ provider, currency, total, items, period: { from, to } }` where each `items[]` = `{ service, sku, cost, currency, unit }`. Pulled from the provider's cost/billing API — AWS Cost Explorer (grouped by SERVICE), Azure Cost Management (grouped by ServiceName), DigitalOcean/Linode account billing. **AWS** also includes `budgets: [{ name, type, timeUnit, limit, actual, forecast, currency }]` from the Budgets API (`DescribeBudgets`, account id resolved via STS) — best-effort: omitted/empty when budget access is not granted, never fails the cost call.
- **Notes:** `502 provider_unreachable` on failure; `403 billing_scope_missing` when the credentials lack billing access (AWS Cost Explorer denied) or the provider exposes no live cost API — Cloudflare and GCP always return `403 billing_scope_missing` (GCP cost requires a BigQuery billing export).
- **Frontend usage:** the architecture Billing panel drives this with `from`/`to` (This month / Last month / Last 3 mo / This year / Last year / custom range) and renders `items`, `total`, and AWS `budgets`.
- **Planned — Savings Plans & credits (NOT yet implemented):** the AWS driver (`awsDriver.getCost` in `modules/cloud-accounts/drivers.ts`) currently pulls only `UnblendedCost` grouped by `SERVICE`. To surface Savings Plans utilization and credit/refund line items the driver must add:
  - **Credits / refunds:** a second `GetCostAndUsage` call grouped by `RECORD_TYPE` (or `Metrics: ['NetUnblendedCost']` alongside `UnblendedCost`), so `Usage` / `Credit` / `Refund` / `Tax` net out. Surface as a new `records?: [{ recordType, amount, currency }]` field (e.g. `Credit` negative).
  - **Savings Plans:** `GetSavingsPlansUtilization` (Cost Explorer, `ce` service, `us-east-1`) → total commitment, used commitment, unused commitment, net savings. Surface as a new `savingsPlans?: { commitment, used, unused, netSavings, utilizationPct, currency }` field.
  - Both are best-effort like `budgets` — a `403`/access failure must omit the field, never break `/cost`. When present, the Billing panel replaces its "Savings & Credits — needs backend" placeholder with live values.

#### `GET /api/v1/cloud-accounts/:id/metrics`
CloudWatch timeseries for one metric (AWS accounts only).
- **Auth:** viewer + `read:infra`
- **Path params:** `id`
- **Query:** `namespace` (string, default `AWS/EC2`), `metric` (string, default `CPUUtilization`), `stat` (`Average`|`Sum`|`Minimum`|`Maximum`|`SampleCount`, default `Average`), `dimensionName` + `dimensionValue` (both optional — e.g. `InstanceId`=`i-…`), `range` (`15m`|`1h`|`6h`|`24h`|`7d`, default `1h`), `period` (int seconds 60–86400, optional — defaults to ~200 points bounded to a 60s multiple)
- **Body:** none
- **Response:** `{ namespace, metric, stat, range, period, points: [{ t, value }] }` (points sorted ascending by time) — from CloudWatch `GetMetricStatistics`.
- **Notes:** AWS only — other providers → `400 metrics_unsupported`. STS-assumes `config.roleArn` when set. `502 provider_unreachable` / `400 wrong_credentials` on driver failure.
- **Frontend usage:** the Resources panel and Live VPC topology spark 6h series per resource — EC2 (`AWS/EC2` `CPUUtilization`/`NetworkIn`/`NetworkOut`, dim `InstanceId`), NAT (`AWS/NATGateway` `BytesOutToDestination`/`ActiveConnectionCount`, dim `NatGatewayId`), RDS (`AWS/RDS` `CPUUtilization`/`DatabaseConnections`, dim `DBInstanceIdentifier`).
- **Limitation:** the endpoint accepts a single `dimensionName`/`dimensionValue` pair, so metrics needing two dimensions can't be queried here — notably S3 `BucketSizeBytes` (needs `BucketName` **and** `StorageType`). The frontend reads S3 size/object counts from the `/resources` bucket `metadata` instead (already computed there). **Planned:** accept repeated `dimensionName`/`dimensionValue` pairs (or a `dimensions` array) to unblock multi-dimension metrics like S3 storage.

### Health & Ops

Mounted at ROOT (no `/api/v1` prefix). All public — no auth, no workspace header.

#### `GET /healthz`
Liveness probe.
- **Auth:** public
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** `{ ok: true }`

#### `GET /readyz`
Readiness probe — checks DB, Redis, queue, and event store.
- **Auth:** public
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** `{ ready, checks: { db, redis, queue, eventStore } }` — `200` when ready, `503` otherwise
- **Notes:** Readiness requires DB + Redis (queue mirrors Redis). Event store being down is reported but does NOT fail readiness (degraded-mode tolerant).

#### `GET /metrics`
Prometheus metrics exposition.
- **Auth:** public
- **Path params:** none
- **Query:** none
- **Body:** none
- **Response:** Prometheus text format (`register.contentType`), default Node process metrics
