# MULTI_TENANT.md — What a public multi-tenant SaaS still needs

> **Scope:** everything tenancy-related that [PLAN_6_IMPLT.md](./PLAN_6_IMPLT.md) deliberately does
> not carry, plus gaps that exist **today** independent of PLAN_6.
> **Backend:** `../../backend-service/ibrahim-service`
> **Status:** nothing here is scheduled. This is the backlog you check before turning on signup.

PLAN_6 §27 says "the platform must be multi-tenant" and §28 lists the security bar. The tenant
boundary itself is real and already enforced. What is missing is the surrounding machinery: limits,
lifecycle, blast-radius control, and metering. Those are what make multi-tenancy *operable* rather
than merely *modelled*.

---

## 1. What "tenant" means here

**Tenant = `workspaces` row.** That is PLAN_6 §26's Organization. There is no second boundary.

| Layer | Mechanism | Evidence |
|---|---|---|
| Request | `X-Workspace-Id` header → `req.workspaceId` | [`plugins/workspace.ts:17`](../../backend-service/ibrahim-service/src/plugins/workspace.ts) |
| Authorization | `requireRole(min)` — membership lookup per request; unknown workspace returns **404, not 403**, so existence does not leak | [`plugins/auth.ts:88-101`](../../backend-service/ibrahim-service/src/plugins/auth.ts) |
| API tokens | Bound to exactly one workspace; mismatch is refused | [`plugins/auth.ts:93`](../../backend-service/ibrahim-service/src/plugins/auth.ts) |
| Storage | Every domain table carries `workspaceId` with a workspace-scoped index | `db/schema/*.ts` |
| Secrets | AES vault with key versions, values never returned to the browser | `lib/vault.ts` |
| Audit | `audit_logs` + `writeAudit()` across modules | `lib/audit.ts` |
| Rate limit | Per-token bucket, registered after auth so the key generator sees `req.auth` | [`app.ts:64`](../../backend-service/ibrahim-service/src/app.ts) |
| SSRF | Central guard for outbound user-supplied URLs | `lib/ssrf.ts` |
| Realtime | Per-prefix channel authorizers; ticket scope checked at issuance and at stream open | [`realtime/routes.ts:108-122`](../../backend-service/ibrahim-service/src/modules/realtime/routes.ts) |

That is a decent foundation. The gaps below are not "the model is wrong" — they are "the model is not
defended in depth, and the operational surface around it is missing".

---

## 2. Scorecard

Severity: **S1** blocks external signup · **S2** blocks selling to teams/enterprise · **S3** hurts at scale.

| # | Dimension | Today | Gap | Sev |
|---|---|---|---|---|
| 1 | Build sandbox | Container per job, wall-clock timeout only | No cpu/mem/pids limit, no network restriction, no cap-drop, metadata endpoint reachable | **S1** |
| 2 | Build daemon | Shared docker daemon, same host as control plane | Tenant Dockerfile executes through it; shared cache and image namespace | **S1** |
| 3 | Image namespace | Tag defaults to `<project.slug>:<sha>`; slug unique **per workspace only** | Two tenants with the same app name collide on one daemon | **S1** |
| 4 | Query-layer scoping | Manual `eq(table.workspaceId, …)` in each service | One missed filter = cross-tenant read. No RLS, no scoped-db helper, no test that proves it | **S1** |
| 5 | Tenant deletion | `DELETE FROM workspaces` only | No cascade over ~70 scoped tables, no vault purge, no S3 artifact purge, no ES doc purge, no revoke of stored cloud/cluster credentials | **S1** |
| 6 | Quotas | None | No cap on apps, builds, concurrency (beyond per-project `concurrencyLimit`), storage, log volume, agents, clusters | **S1** |
| 7 | RBAC granularity | Workspace-wide `owner/admin/editor/viewer` (+ K2's shipped per-user `k8s_role_bindings` for k8s verbs only) | No per-app or per-environment permission, no teams. `editor` deploys everything. **Accepted as a known limitation** — both plans dropped their RBAC layers; the only isolation between groups is a separate workspace | **S2** |
| 8 | Queue fairness | Shared BullMQ queues | One tenant queuing 500 builds starves everyone; no per-tenant concurrency or weighting | **S2** |
| 9 | Event store | Single ES index `ibrahim-events` | Tenant separation by field filter only; no per-tenant retention, no ILM per plan, one bad query leaks | **S2** |
| 10 | Metering / billing | None | No usage record for build minutes, storage, egress, seats — cannot price, cannot enforce #6 | **S2** |
| 11 | Tenant lifecycle | Create + delete | No suspend, no read-only/past-due state, no export, no soft-delete window | **S2** |
| 12 | Log/metric isolation | Filtered by field | Same class as #9 for metrics datastreams | **S2** |
| 13 | Credential blast radius | Cluster kubeconfigs, cloud keys, git tokens in one vault | One vault key compromise is every tenant. No per-tenant key derivation | **S2** |
| 14 | Noisy neighbour (runtime) | — | Deploy targets and agents shared across tenants have no per-tenant resource ceiling | **S3** |
| 15 | Identity | Email/password + session | No SSO/SAML/OIDC, no SCIM provisioning, no forced MFA, no domain capture | **S2** |
| 16 | Support access | — | No impersonation flow, so support debugging means either "share your password" or raw DB access. Both are audit failures | **S2** |
| 17 | Backup / restore | Whole-DB (Supabase) | No per-tenant restore; a tenant asking to undo a bad day cannot be served without restoring everyone | **S3** |
| 18 | Residency / isolation tiers | Single region, shared everything | No dedicated-instance or region-pinned tier for regulated buyers | **S3** |
| 19 | Grouping | Workspace → Application (flat) | PLAN_6 §26's Project layer deferred; no per-group members or budgets | **S3** |
| 20 | Rate limiting | Per API token | Session traffic and unauthenticated endpoints (login, register, webhooks) need their own buckets | **S2** |

---

## 3. Sequenced backlog

### Tier 1 — before any external signup *(S1)*

| Item | Work |
|---|---|
| **T1.1 Build sandbox** | `Memory`, `NanoCpus`, `PidsLimit`, `StorageOpt`, `CapDrop: ALL`, `no-new-privileges`, per-run network, block RFC1918 + `169.254.169.254`. **This is H1 in PLAN_6_IMPLT — already scheduled.** |
| **T1.2 Build daemon split** | `DOCKER_HOST` to a build host the control plane does not share. Config-only first step; **H3** (rootless buildkit per run, or PLAN_2 build nodes) is the real fix and is the signup gate. |
| **T1.3 Image namespacing** | `ws-<workspaceId>/<app>` prefix everywhere a tag is minted. Ships with PLAN_6 A2's managed registry. |
| **T1.4 Scoping defense-in-depth** | Pick one: (a) Postgres **RLS** on the `ibrahim` schema with a per-request `SET LOCAL app.workspace_id` — Supabase makes this natural; (b) a `scopedDb(workspaceId)` wrapper that refuses a query touching a scoped table without the predicate. Then: a repeatable audit test that, for every route, runs it as tenant B against tenant A's ids and asserts 404. |
| **T1.5 Tenant deletion** | Real cascade job: DB rows (FK `ON DELETE CASCADE` or an ordered purge), vault entries, S3 prefixes, ES docs, provider webhooks, registry repos, k8s pull secrets, agent enrollments. Soft-delete with a 30-day window, then hard purge. Emit an audit record and a deletion receipt. |
| **T1.6 Quotas** | `workspace_limits` table (`maxApps`, `maxConcurrentBuilds`, `buildMinutesPerMonth`, `storageBytes`, `maxClusters`, `maxAgents`, `logRetentionDays`) + a single `assertQuota()` gate. Enforce at create-time and at queue-time. Ship with counters visible in the UI **before** enforcement turns on. |
| **T1.7 Auth rate limits** | Dedicated buckets for `/auth/login`, `/auth/register`, password reset, and webhook ingest. Lockout/backoff on repeated failure. |

### Tier 2 — before selling to teams *(S2)*

| Item | Work |
|---|---|
| **T2.1 Per-app RBAC** | **No owner — deliberately unscheduled.** PLAN_6's H2 and PLAN_5's K6 team layer were both removed; the workspace role is the model. If a customer needs "this contractor deploys staging of app X only", the answer today is a separate workspace, and the answer tomorrow is `app_role_bindings` additive on the workspace role, mirroring the shipped `k8s_role_bindings` (`modules/k8s/rbac.ts` is the template — `assertOperationAllowed` is generic apart from scope matching and error copy). Cost is one table, one resolver, one Access tab. Revisit when a deal depends on it, not before. |
| **T2.2 Queue fairness** | Per-workspace concurrency key on BullMQ jobs + round-robin across tenants. Without it, quota (#6) is the only thing between one tenant and everyone's build latency. |
| **T2.3 Event-store isolation** | Move from one `ibrahim-events` index to per-tenant data streams or an index-per-tenant alias, so retention becomes a plan attribute and a missing filter stops being a leak. Migration is non-trivial — decide before the index gets large. |
| **T2.4 Metering** | `usage_events` (build seconds, storage bytes, egress, active seats, deploy count) written from the same hooks that already emit run/deploy status. Billing can come later; the **data must start accumulating early** or the first invoice is a guess. |
| **T2.5 Tenant lifecycle** | States: `active · past_due · suspended · pending_delete`. Suspended = read-only UI, no builds, no deploys, apps keep running. Plus tenant export (apps, configs, env var keys, deployment history) as a JSON bundle. |
| **T2.6 Vault key derivation** | Per-workspace data key wrapped by the master key, so a single key rotation or compromise is scoped. Backwards-compatible with the shipped key-version scheme. |
| **T2.7 SSO / SCIM** | OIDC + SAML login, domain capture, enforced MFA for `owner`/`admin`, SCIM user provisioning. |
| **T2.8 Support impersonation** | Time-boxed, reason-required, tenant-visible, fully audited, read-only by default. Replaces the "just give me DB access" habit before it forms. |
| **T2.9 Metric isolation** | Same treatment as T2.3 for metric datastreams. |

### Tier 3 — at scale *(S3)*

Per-tenant restore (logical backup per workspace, or PITR + tenant-scoped replay) · runtime noisy-neighbour
ceilings on shared deploy targets · dedicated-instance and region-pinned tiers · PLAN_6 §26's Project
grouping as an additive `app_groups` table (UI calls it *Project*, the shipped CI `projects` table is
relabelled *Source* in the UI only) · per-tenant subdomains and custom login pages · usage-based plan
tiers wired to T1.6 quotas.

---

## 4. Decisions still open

| # | Question | Notes |
|---|---|---|
| 1 | **RLS or scoped-db wrapper** (T1.4)? | RLS is stronger and survives a careless query, but every connection must set the tenant GUC and background jobs need a bypass role. The wrapper is easier to ship and easier to bypass. Recommendation: RLS on the highest-value tables (secrets, env vars, deployments, applications) and the wrapper everywhere, rather than choosing one. |
| 2 | **Registry: self-hosted vs brokered** | PLAN_6 A2 ships self-hosted managed. Brokering to the customer's ECR/GAR/GHCR via the shipped `cloud_accounts` removes storage cost and a compliance conversation. Both, eventually — self-hosted is the default, brokered is the enterprise option. |
| 3 | **Buildkit vs build nodes** (H3) | Rootless buildkit is less infrastructure; PLAN_2 build nodes reuse the agent fleet and give per-tenant node pinning for the dedicated tier. Decide against the signup date. |
| 4 | **When does ES split** (T2.3)? | Cheap now, expensive after the index is large. The trigger should be a size/tenant-count threshold written down in advance, not a surprise. |
| 5 | **Isolation tier for regulated buyers** | Shared-everything, shared-control-plane-dedicated-data, or fully dedicated deployment? This shapes T2.4 pricing and Tier 3 architecture; answer before the first enterprise contract, not during it. |

---

## 5. Parked — unified AI assistant

> Not a tenancy item. Parked here by decision because it was **removed from two plans at once** and
> needs one home: PLAN_5 K9 and PLAN_6 A9 specified the same build with different nouns.

**Why it was cut from both.** Two copilots means two context assemblers, two session tables, and —
the part that actually bites — **two action-authorization paths**. One of them eventually drifts
permissive, and the permissive one is the one an LLM is driving. One gate or none.

**Shape when it is built:**

| Element | Call |
|---|---|
| **One assembler, two lenses** | Cluster-scoped (PLAN_5 §11: pod events, node metrics, k8s events, policy violations, cost samples) and app-scoped (PLAN_6 §23: commits, deployment timeline, build logs, failure rows, metric series) are **retrieval recipes over one assembler**, not two modules |
| **One session table** | `copilot_sessions` with a `scope` discriminator (`cluster` \| `application`). Not `k8s_copilot_sessions` + `app_copilot_sessions` |
| **Recipes, not free-form RAG** | Each supported question is a fixed retrieval + prompt: why did the deploy fail · why is production slow · what changed between two deployments · why did it restart · why is this pod crashing |
| **Structured answers** | Findings + evidence citations the user can click into + typed action buttons. Never a wall of prose |
| **Typed actions only** | Map to primitives that already exist and already have gates: show logs, rollback (`POST /deployments/:id/rollback`), scale, restart (K2 op), add variable, create remediation policy. No free-form execution |
| **One authorization gate** | Every action re-enters the same check as the manual path — the workspace role, plus K2's `k8s_role_bindings` for k8s verbs, plus explicit confirmation for anything touching production or infrastructure. If T2.1 ever lands, the assistant inherits it by calling the same gate rather than by growing its own |
| **Audit** | `audit_logs` with `actor = user, via = copilot`. The model is never the actor |
| **Tenant safety** | Context is fetched through the same workspace-scoped services the UI uses, so isolation is inherited rather than re-implemented. **Secret values excluded at the assembler**, not by prompt instruction — env var *keys* only. This is the one genuinely tenancy-relevant part, and it is why the item is not merely "a feature we deferred" |
| **Eval set** | The session log — question, context refs, answer, what the user actually ran — is the eval data. Build it from day one or there is no way to tell whether the thing works |

**Prerequisites, honestly.** It is only as good as the data underneath: PLAN_6 A2's timeline, A3's
failure catalog, A6's metric rollup, PLAN_5 K1's read model. Three of those four do not exist yet.
Build it after them, not before — and note that A3's deterministic rule catalog must keep winning
over the model where it matches. The model's job is the *unmatched* tail.

---

## 6. Repeatable tenancy audit

Run before each release that adds a module. Each item is a test, not a review.

1. **Cross-tenant sweep** — for every route, call as tenant B with tenant A's resource id. Expect 404
   (not 403, not 200). Generated from the route table, not hand-written.
2. **Unscoped query scan** — every `db.select()` / `db.update()` / `db.delete()` on a table with a
   `workspaceId` column must carry that predicate or be explicitly allowlisted with a reason.
3. **Realtime channels** — every channel prefix has a registered authorizer; a prefix with none is a
   test failure, not a runtime 403.
4. **Secret egress** — no route response, log line, SSE frame, notification payload or AI prompt
   contains a vault value. Assert on the serialized payload, not on intent.
5. **Token scope** — an API token cannot act outside its bound workspace, including via SSE tickets
   and webhook endpoints.
6. **Deletion** — create a tenant, exercise every module, delete it, then assert zero rows, zero
   vault entries, zero S3 objects, zero ES docs remain.
7. **Quota** — every create path that consumes a metered resource goes through `assertQuota()`.
8. **Webhook auth** — provider HMAC verified before any work; a replayed delivery is idempotent.
