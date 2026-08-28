# PLAN_6 — Implementation Plan (Application Platform / "Deploy without learning DevOps")

> **Source of vision:** [PLAN_6.md](./PLAN_6.md)
> **Backend:** `../../backend-service/ibrahim-service` — spec `Backend.md`, plans `PLAN.md` + `plans/00..17`, API `API_IBRAHIM.md`
> **Related:** [PLAN_5_IMPLT.md](./PLAN_5_IMPLT.md) (k8s), [PLAN_2_IMPLT.md](./PLAN_2_IMPLT.md) (agent/actuation), [PLAN_4.md](./PLAN_4.md) (API portal)
> **Tenancy backlog:** [MULTI_TENANT.md](./MULTI_TENANT.md) — everything this plan defers but a public SaaS needs
> **Status:** **A0 + A1 + A2 + A3 shipped.** A0 — `applications` + `app_environments`, the
> `/applications/*` façade (CRUD · adopt · adoptable · environments), the `/apps` dashboard +
> overview, and the eight-item sidebar with the Advanced disclosure. A1 — `detect.ts` + the
> `detect.rules.ts` data catalog, `POST /applications/detect`, repo binding on create (writes the CI
> `projects` row), and the `/apps/new` wizard. A2 — `provision.ts` (Simple template → the shipped
> pipeline definition, `services_deploy` row, generated Dockerfile), `registry.ts` (static/harbor
> drivers, per-workspace image namespace, k8s pull secret), `timeline.ts` + `app_deploy_events`, the
> `app:<id>` SSE channel, `POST /applications/:id/deploy`, and `<DeployTimeline>` on the overview +
> `/apps/[id]/deployments`. **Deferred inside A2:** registry retention/GC and storage quota — a GC
> that ignores deployment history breaks §22 rollback, so none ships until it is pinned to it.
> A3 — `app_failures` + `app_failure_rules`, the 14-cause catalog in `explain.rules.ts` (seeded as
> rows), `explain.ts` firing off the terminal-failure timeline event, `autofix.ts` (the five bounded
> actions), `logs.ts` two-mode reader, `GET /applications/:id/failures[/:ref]` ·
> `POST …/failures/:id/autofix` · `GET /applications/:id/logs?mode=`, and `<FailureCard>` +
> `[Simple] [Technical]` on `/apps/[id]`, `/apps/[id]/deployments` and the new `/apps/[id]/logs`.
> **No LLM in the path** — matched rules are instant and reproducible; the unmatched path degrades to
> "failed during the build" plus the log tail rather than guessing.
> A4 — `environments.ts` over the shipped `env_vars` (no schema change): masked reads, vault-to-vault
> promotion with a server-side diff (secrets compared, never returned), the production
> typed-confirmation guard shared with `autofix.ts`, the derived "pending restart" badge, and the
> `requiresApproval` gate A7 consumes. `GET/PUT …/environments/:envId/vars` ·
> `DELETE …/vars/:key` · `GET …/vars/diff` · `POST …/copy-from`, and `/apps/[id]/environment`.
> A5 — `app_domains_ext` + `app_scaling`, `domains.ts` (Service + Ingress ensure, manual **or**
> Cloudflare record publishing, DNS sweep on the `app-domain-checks` queue with per-domain backoff,
> cert-manager state read back for SSL) and `scaling.ts` (one row → HPA or replica patch).
> `GET/POST/DELETE /applications/:id/domains` · `POST …/domains/:id/verify` ·
> `GET/PUT /applications/:id/scaling`, and `/apps/[id]/domains` + `/apps/[id]/scaling`.
> A6 — `metrics.ts`: the seven §21 series per app+environment, sourced from the shipped observe HTTP
> probe (auto-registered per app+environment once it has a live domain) plus a runtime sampler that
> reads cluster gauges on the existing applications queue and writes them through the SHIPPED metric
> path. `GET /applications/:id/metrics` · `GET /applications/summary` (§20), and `/apps/[id]/metrics`
> + the infrastructure card on `/apps`. Rollback UX shipped with A2's deployments page.
> A7 — `templates.ts` (Simple · Automatic · Safe · Enterprise as generators over the shipped
> definition shape), `pipeline.ts` (canvas read/write over `projects.pipelineSource`, template switch
> with a diff preview, §12 "latest changes"), `approvals.ts` + `app_deploy_approvals` and a release
> gate registered on the shipped deploy handler. `GET/PUT /applications/:id/pipeline` ·
> `POST …/pipeline/template` · `GET …/changes` · `GET …/approvals` · `POST …/approvals/:id/approve|reject`,
> and `/apps/[id]/pipeline` + the approval banner and Latest Changes on the overview.
> A8 (notifications + event surface) is next.
> **Scope removed:** A9 (AI assistant) — merged with PLAN_5 K9 into one unified assistant, parked in [MULTI_TENANT.md §5](./MULTI_TENANT.md). H2 (per-app RBAC) — the workspace role is the access model, no per-resource bindings. In exchange this plan **supersedes PLAN_5 K8's developer portal**, which was the same product for the same user.

PLAN_6 is not a new backend. **~70% of the engine already exists** — git connections, docker
build/push, deploy drivers, rollback, env vars, vault, domains, metrics, alerts. What does not exist
is the **Application** entity that ties them together and the **beginner-facing UX layer** on top.

This plan is therefore mostly: *one new entity, one new façade module, one new route tree, one new
design language.* Not a rewrite.

---

## 0. Ground rule — façade, not fork

| Rule | Meaning |
|---|---|
| **No second CI engine** | `pipelines/runner.ts` (763 LOC, dockerode, docker-build/docker-push steps) stays the only build engine. A6/A7 generate its pipeline definition; they never execute anything themselves. |
| **No second deploy engine** | `deployments/runner.ts` + `drivers.ts` stay the only deploy path. Application deploys create a `deployments` row and call the existing runner. |
| **No ALTER on shipped tables** | `projects`, `services_deploy`, `deployments`, `env_vars`, `domains`, `git_connections` keep their columns. New tables point *to* them. |
| **Existing routes stay alive** | `/pipelines/*`, `/deployments/*`, `/infra/*`, `/k8s/*` unchanged forever — they become the "Advanced" surface PLAN_6 §32 requires. |
| **Existing pages stay** | `/pipelines`, `/deployments`, `/infrastructure`, `/kubernetes` are not deleted. They move *behind* the Advanced disclosure, still routable. |
| **`/apps` ≠ `/applications`** | Frontend `/applications` is already the **installable-app catalog** (`apps/routes.ts`, `/apps/catalog`). PLAN_6's Application tree gets frontend `/apps`, backend `/applications/*`. Yes, they mirror-swap; renaming either shipped surface costs more than it buys. |
| **Secrets stay in the vault** | `lib/vault.ts` + `env_vars.isSecret` is the only storage. No new secret path, no secret in an AI prompt (§28). |

If a phase below cannot be built without breaking one of these, the phase is wrong — split it.

---

## 1. Where we already are

Measured against PLAN_6, not against ambition.

| PLAN_6 § | Today | Location |
|---|---|---|
| §7 Connect source | **Done** — GitHub/GitLab/Bitbucket connections, token in vault, repo + branch listing | `pipelines/git-routes.ts`, `providers.ts:339` |
| §8 Detection | **Partial** — `detectFramework()` returns one string (nextjs/node/vite/astro/go/python). No build cmd, start cmd, port, Dockerfile, monorepo. | `pipelines/service.ts:78` |
| §9 Magic deploy | **Missing** — user must author a pipeline definition and create a deploy service by hand | — |
| §10 Visual pipeline builder | Engine takes `pipelineSource: { type: "visual", definition }` — **the shape exists, the builder UI does not**. React Flow builder exists for *workflows*, not pipelines. | `projects.pipelineSource`, `app/workflows/builder` |
| §11 Templates | **Missing** | — |
| §12 Git surface | Branches + commits listed | `/pipelines/projects/:id/branches`, `/commits` |
| §13 Timeline | **Missing** — `pipeline_runs.jobs` jsonb has step timings, `deployments` has start/finish only. No unified per-deployment event stream. | — |
| §14 Failure UX | **Missing** — raw `error` text column, raw logs | `deployments.error`, `pipeline_runs.error` |
| §15 Simple/technical logs | Technical only, streamed from ES/S3 | `/runs/:id/logs` |
| §16 Environments | `env_vars(serviceId, environment ∈ dev\|staging\|production, key, value, isSecret)`. **No environment entity, no copy/promote, no diff.** | `db/schema/deployments.ts:118` |
| §17 Domains | Table + DNS verification record exists. SSL status column exists; **issuance not wired**. | `db/schema/pipelines.ts:127` |
| §18 Scaling | k8s HPA readable/operable via K8s module; **no simple instance slider** | `modules/k8s/` |
| §19 K8s abstraction | Inverted today — the UI *is* the k8s UI | `/kubernetes` |
| §20 Infrastructure | Rich (nodes, agents, clusters, cost) — needs a **summary** view, not more depth | `modules/infra`, `modules/k8s` |
| §21 Observability | Metrics/logs/alerts exist but key on monitored service / infra node, **not on an application** | `modules/observe`, `modules/alerts` |
| §22 Rollback | **Done** — `POST /deployments/:id/rollback`, `triggeredBy.kind = "rollback"` | `deployments/routes.ts` |
| §23 AI assistant | **Missing — and out of scope here.** Merged with PLAN_5 K9, parked in [MULTI_TENANT.md §5](./MULTI_TENANT.md) | — |
| §25–26 Domains model | Organization = `workspaces`. Project = **collides** with CI `projects`. Application = **missing**. | `db/schema/auth.ts:38` |
| §27 Multi-tenant | **Done** — every table `workspaceId`-scoped, `X-Workspace-Id` enforced in the client + server | `lib/api/client.ts`, all modules |
| §28 Security | RBAC (owner/admin/editor/viewer), vault, audit log, webhook HMAC, idempotency | `auth.ts`, `lib/vault.ts`, `lib/audit.ts` |
| §29 Build workers | **Risk** — builds run against the control plane's own docker socket (`runner.ts:51`), not disposable isolated workers | `pipelines/runner.ts` |
| §30 Events | No event bus. Status lives in row columns; SSE fans out per channel. | `modules/realtime` |
| §33 State machine | Enum is `pending·in_progress·healthy·unhealthy·rolled_back·failed` — coarser than PLAN_6's 8 states | `deployments.deploymentStatusEnum` |
| §34 Notifications | Alert notifications (telegram/webhook) exist; not deployment-scoped | `alerts.alertNotifications` |

**Structural gap:** there is no Application. A repo binding (`projects`) and a deploy service
(`services_deploy`) are two rows a user must create separately, linked by a nullable
`services_deploy.project_id`. Every PLAN_6 screen assumes one object owning source + build +
environments + deployments + domains + metrics. That is A0, and it blocks everything else.

---

## 2. Module layout

One new backend module (a façade), one new frontend route tree, one new schema file.

```
backend-service/ibrahim-service/src/
  db/schema/applications.ts        NEW — every table in this plan
  modules/applications/
    routes.ts                      REST surface, /applications/*
    schemas.ts                     zod
    service.ts                     app CRUD, adoption of existing project+service pairs
    detect.ts                      A1 — repo scan → detected stack + recommended config
    provision.ts                   A2 — app → pipeline def + services_deploy + deploy target
    timeline.ts                    A2 — deployment event write/read, state machine
    explain.rules.ts               A3 — the 14-cause catalog, seeded into app_failure_rules
    explain.ts                     A3 — failure classifier: raw error → cause/why/fix
    autofix.ts                     A3 — the five bounded fix actions (imports provision, explain must not)
    logs.ts                        A3 — log reader (redis tail → ES archive) + simple-mode summarizer
    environments.ts                A4 — env entity, copy/promote, diff, guard rails
    domains.ts                     A5 — DNS check loop + ACME issuance
    scaling.ts                     A5 — instances/autoscale → HPA or replica patch
    metrics.ts                     A6 — app-scoped rollup over observe/k8s/agent metrics
    templates.ts                   A7 — pipeline template catalog → visual definition
    notify.ts                      A8 — deployment-event → channel fan-out
    scheduling.ts                  BullMQ: domain checks, health rollup, timeline compaction

website/ibrahim/
  app/apps/
    page.tsx                       Application dashboard (§5)
    new/page.tsx                   New Application wizard (§7, §8)
    [id]/page.tsx                  Overview (§32 default disclosure)
    [id]/deployments/page.tsx      Timeline + rollback (§13, §22)
    [id]/logs/page.tsx             Simple/Technical (§15)
    [id]/metrics/page.tsx          (§21)
    [id]/environment/page.tsx      Vars + secrets + promote (§16)
    [id]/domains/page.tsx          (§17)
    [id]/scaling/page.tsx          (§18)
    [id]/pipeline/page.tsx         Visual builder (§10, §11)
    [id]/advanced/page.tsx         Deep links to /kubernetes, /pipelines, /infrastructure (§32)
  components/apps/                 AppCard, DeployTimeline, FailureCard, LogModeToggle, ...
  hooks/api/useApplications.ts
  lib/api/endpoints/applications.ts
```

---

## 3. Data model

All in `db/schema/applications.ts`, `ibrahim` pg schema, shipped conventions (uuid v7 `id()`,
`createdAt()`/`updatedAt()`, workspace-scoped index, jsonb validated by zod at the route layer,
secret material in the vault).

| Table | Phase | Purpose |
|---|---|---|
| `applications` | A0 | The missing entity. `workspaceId`, `slug`, `name`, `kind` (web/api/static/docker/worker/k8s), `projectId` (→ CI `projects`, nullable for docker-only apps), `serviceId` (→ `services_deploy`, nullable until first deploy), `detected` jsonb, `config` jsonb (build/start/port/rootDir/dockerfile), `status` rollup, `currentDeploymentId`, `labels`, `archivedAt` |
| `app_environments` | A0 | Named env per app: `appId`, `name`, `slot` (dev/staging/production — maps to the shipped `deploy_environment` enum), `branchPattern`, `autoDeploy`, `targetId`, `requiresApproval`, `order`. Replaces the bare enum with rows; the enum stays the storage key so `env_vars` is untouched. |
| `app_deploy_events` | A2 | The §13 timeline + §30 event log. `appId`, `deploymentId`, `runId`, `type` (`RepositoryPush`, `PipelineStarted`, `BuildCompleted`, `ImageBuilt`, `DeploymentStarted`, `HealthCheckFailed`, `RollbackCompleted`, …), `phase` (§33 state), `status`, `message`, `durationMs`, `data` jsonb, `at`. **Append-only.** One partitioned table by `at`, same pattern as `pipeline_runs`. |
| `app_failures` | A3 | Classifier output, one row per failed deployment/run: `cause` code, `what`, `why`, `fix` jsonb (`{ action, target, params }`), `confidence`, `resolvedBy`. Keeps the explanation immutable even after the fix. |
| `app_failure_rules` | A3 | Seeded catalog: `matcher` (regex + phase + source), `cause`, `copy` jsonb, `autofix` jsonb\|null. Data, not code — new causes ship as rows. |
| `app_domains_ext` | A5 | Additive columns for the shipped `domains` table without ALTERing it: `domainId`, `appId`, `environmentId`, `acmeState`, `certExpiresAt`, `lastCheckAt`, `lastError`. |
| `app_scaling` | A5 | `appId`, `environmentId`, `instances`, `autoscale`, `minInstances`, `maxInstances`, `cpuTargetPct`, `memoryTargetPct`, `appliedAt`. Rendered to HPA or a replica patch by `scaling.ts`. |
| `app_notification_channels` | A8 | `appId` (nullable = workspace-wide), `kind` (inapp/email/slack/webhook), `config` jsonb, `events` text[], `active` |
| `app_notifications` | A8 | Delivery log + in-app inbox: `channelId`, `eventId`, `status`, `readAt` |

**Not created:** Build, Artifact, Log, Metric, Cluster, Node, PipelineRun, Deployment, Secret,
Repository. PLAN_6 §26 lists them; every one already exists.

---

## 4. Phases

Ordered for **shortest path to a working deploy**, not for completeness. A0–A3 is the demo. A0–A5 is
the MVP of PLAN_6 §35. A9 (AI) was removed — see the end of this section.

---

### A0 — Application entity + navigation reshape *(prerequisite, ~1 wave)*

**Goal:** one object to hang everything on, and a nav that stops looking like Kibana.

- `applications` + `app_environments` tables + migration.
- `service.ts`: CRUD, slug uniqueness per workspace, status rollup
  (`healthy | deploying | failed | never_deployed`) derived from `deployments` + `pipeline_runs`.
- **Adoption path:** `POST /applications/adopt` takes an existing `projectId` and/or `serviceId` and
  wraps them in an Application. Every current user keeps their pipelines and deploy services; they
  gain an Application view over them. Nothing is migrated destructively.
- Default environments created on app create: `production` (branch `main`, autoDeploy) plus
  `staging`/`development` when the user asks. Slot maps onto the shipped enum.
- Routes: `GET/POST/PATCH/DELETE /applications`, `GET /applications/:id`,
  `GET/POST/PATCH /applications/:id/environments`, `POST /applications/adopt`.
- **Frontend nav reshape (§4).** `NAV_SECTIONS` collapses to
  `Overview · Applications · Deployments · Monitoring · Infrastructure · Environment · Team · Settings`.
  The ~20 existing sections move under **Advanced** in the sidebar footer — every route still resolves,
  nothing is deleted. This is a `Sidebar.tsx` data change, not a rewrite.
- `/apps` dashboard: the §5 application card (name · health dot · branch → env · version · CPU/mem/instances).

**Non-disruption check:** `/pipelines` and `/deployments` pages and routes behave exactly as before.

**Done when:** an existing pipeline project shows up as an Application card with correct health, and
the sidebar has 8 top-level items.

---

### A1 — Onboarding: connect → detect → configure *(§7, §8)*

**Goal:** the wizard, with detection good enough that the user only reviews.

- `detect.ts` — replaces the one-string `detectFramework()` (which it calls, then goes further):
  - Probe the default branch via the existing `GitProviderDriver` (no clone): `package.json`,
    `pom.xml`, `build.gradle`, `requirements.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml`,
    `composer.json`, `Dockerfile`, `docker-compose.yml`, `next.config.*`, `vite.config.*`,
    `nuxt.config.*`, `astro.config.*`, lockfiles.
  - Output: `{ stack[], packageManager, buildCommand, startCommand, port, rootDir, dockerfilePath,
    nodeVersion, monorepoPackages[], confidence }`.
  - Monorepo: when workspaces/packages are found, return candidates and let the wizard pick — one
    Application per package, not one per repo.
  - Recommendation table is **data** (`detect.rules.ts`), so a new framework is a rule, not a patch.
- Routes: `POST /applications/detect` (connectionId + repo + ref → detection, no app created),
  `POST /applications` accepts the reviewed config.
- Frontend `/apps/new`: kind picker (§7) → source picker (reuses the shipped git-connection UI) →
  repo/branch → detection card with editable Build / Start / Port / Root directory.
- Detection failure is a first-class state: "we couldn't detect this — pick a stack" beats a wrong guess.

**Done when:** connecting a Next.js repo and a FastAPI repo both land on a prefilled, editable config
screen with the right build/start/port, no typing needed.

---

### A2 — Magic Deploy + timeline + state machine *(§9, §13, §33)*

**Goal:** one button, and a screen that shows what it is doing.

- `provision.ts` — on first Deploy, generate from `applications.config`:
  1. A pipeline definition (`pipelineSource: { type: "visual", definition }`) using the **Simple**
     template: checkout → install → test (skipped if no test script) → build → docker-build →
     docker-push. When a Dockerfile exists, skip install/build and go straight to docker-build.
  2. A `services_deploy` row bound to the environment's target, with a `healthCheck` derived from the
     detected port.
  3. A registry destination — the **managed registry** below.
  4. Webhook install on the repo (the shipped `webhooks.ts` path) so push→deploy works after the first run.
- Nothing here executes: it writes rows and calls the **existing** `POST /pipelines/projects/:id/runs`
  and the existing deployment runner.
- `timeline.ts` — the seam. Both runners get an event emit (`emitAppEvent`) at their existing status
  transition points; each emit is one insert into `app_deploy_events`. **This is the only edit to
  shipped runner files in the whole plan** — additive calls, no changed control flow.
- **§33 state machine** as a derived view, not a schema change:
  `PENDING · QUEUED · BUILDING · TESTING · PACKAGING · DEPLOYING · HEALTH_CHECK · SUCCESS` plus the
  failure states, computed from the event stream. `deployments.status` (6 values) stays the durable
  column; the 8-phase machine is a projection. No enum migration, no risk to the deploy runner.
- SSE channel `app:<id>` over the shipped realtime ticket mechanism — the timeline animates live.
- Frontend: the `<DeployTimeline>` component (PLAN_6 calls it a main UX component; build it once,
  reuse it in the deployment list, the app overview and the notification detail).

**Managed registry — decided, ships inside A2.** Without it Magic Deploy cannot work: `docker-push`
today only fires when the user supplied `REGISTRY_USERNAME/PASSWORD/SERVER` as project secrets
([`runner.ts:658`](../../backend-service/ibrahim-service/src/modules/pipelines/runner.ts)), and the
k8s driver patches an image the cluster must be able to *pull*
([`drivers.ts:174`](../../backend-service/ibrahim-service/src/modules/deployments/drivers.ts)).
A beginner has no registry, so the image never leaves the build host and the deploy fails.

| Item | Call |
|---|---|
| **What** | One self-hosted OCI registry (Harbor, or `distribution`/zot when Harbor's RBAC is more than we need), one project per workspace, one robot account per workspace |
| **Credentials** | Minted per run into `ctx.secrets` as `REGISTRY_*`. The user never sees them; existing log masking covers them. BYO registry keeps working — user-set secrets win on key clash, exactly as today |
| **Naming** | `<registry>/ws-<workspaceId>/<app-slug>:<sha>`. **Fixes a live bug:** `projects.slug` is unique per workspace only, so today two tenants both naming an app `api` collide on the tag `api:<sha>` on the shared daemon |
| **Pull secret** | Auto-provisioned into the target namespace on first deploy, rotated with the robot account. Otherwise every deploy needs a hand-made k8s secret |
| **Retention** | Keep the last N tags per app (default 10) **plus every tag referenced by a non-deleted `deployments` row**. GC that ignores deployment history silently breaks §22 rollback |
| **Quota** | Storage cap per workspace, surfaced in the UI before it is enforced |
| **Later** | Broker to the customer's own ECR/GAR/GHCR using the shipped `cloud_accounts` credentials — enterprise ask, not the default path. Tracked in [MULTI_TENANT.md](./MULTI_TENANT.md) |

**Realtime note:** the `app:<id>` channel needs an authorizer registered next to the shipped ones in
`realtime/routes.ts:108` — an unregistered prefix is a forbidden channel, and a wrongly-written one
is a cross-tenant stream. Authorize by loading the app and checking its `workspaceId` against `ctx`.

**Done when:** a fresh repo goes from "+ New Application" to a running container with a live timeline,
without the user seeing YAML, and without the user owning a registry account.

---

### A3 — Failure UX + two-mode logs *(§14, §15)* — **SHIPPED**

**Goal:** never show a beginner a stack trace first.

- `app_failure_rules` seeded with the causes that actually happen:
  missing/invalid env var, port mismatch (app listens ≠ declared), OOMKilled, image pull failure,
  registry auth, build script missing, dependency install failure, test failure, health-check timeout,
  crash on boot, DB connection refused, disk full, node capacity.
- `explain.ts` runs on every terminal failure event: match rule against `(phase, exit code, log tail,
  k8s event reason)` → write `app_failures` row with **what / why / fix**.
- `fix.action` is a typed, bounded action (`add_env_var`, `change_port`, `raise_memory`,
  `set_registry_credentials`, `retry`) — the "Fix Automatically" button executes exactly that action,
  through the existing routes, with a confirm dialog on production (§38 Rule 8).
- Unmatched failure degrades honestly: "Deployment failed during Build" + the log tail. No invented cause.
- `logs.ts` simple mode: rule-based extraction over the technical stream (the same rule catalog),
  producing 1–3 plain sentences. **No LLM anywhere in this plan** — deterministic, instant, no cost.
  The unified assistant parked in [MULTI_TENANT.md §5](./MULTI_TENANT.md) can improve the *unmatched*
  path later; matched rules must keep winning over a model.
- Frontend: `<FailureCard>` (what / why / fix / [Fix Automatically] / [View Technical Logs]) and
  `[Simple] [Technical]` toggle wired to the shipped log-stream component.

**Done when:** deleting `DATABASE_URL` and deploying yields the exact §14 screen, and the fix button
adds the variable back.

**As shipped:** the catalog lives in `explain.rules.ts` **and** in `app_failure_rules` — the code copy
is what classifies in a worker that booted before the seed ran, the rows are what a workspace edits
(its row overrides the builtin of the same cause). The classifier hangs off `emitAppEvent`'s terminal
failure, so it is the same single seam A2 added and no runner file changed again. Evidence is the log
tail from the Redis resume stream, falling back to the ES archive, plus step exit codes (137 ⇒ OOM
regardless of what the text says). Autofix executes only the action stored on the row — the request
body may carry a value and the production confirmation, never an action — and `resolvedBy`/`resolvedAt`
are the only mutable fields, so the explanation survives the fix. Tests: `applications-explain.test.ts`
(catalog + summarizer, no DB) and `applications-failures.test.ts` (the §14 acceptance path end to end).

---

### A4 — Environments, variables, secrets, promotion *(§16)* — **SHIPPED**

**Goal:** environment management a non-DevOps user can operate safely.

- Var editor over the shipped `env_vars` (no schema change): grouped by environment, inline add/edit,
  secret toggle → vault, masked forever after write (§28).
- **Copy Development → Staging → Production** with a diff preview: added / changed / removed keys,
  secrets shown as `••••` and copied by reference, never by value through the browser.
- Production overwrite guard: typed confirmation naming the environment, per §38 Rule 8.
- Per-environment branch rules + autoDeploy + `requiresApproval` (the approval gate the **Safe**
  template in A7 needs — build the gate here, the UI for it there).
- Env change → optional redeploy prompt; a var change without redeploy shows a "pending restart" badge.
- Routes: `GET/PUT /applications/:id/environments/:envId/vars`,
  `POST /applications/:id/environments/:envId/copy-from`.

**Done when:** promoting staging vars to production shows a diff, demands confirmation, and never
puts a secret value in an API response.

**As shipped:** no schema change — variables stay in `env_vars` keyed on `(serviceId, slot, key)` and
secrets stay in the vault, so the shipped deploy runner resolves exactly what it resolved before.
Environment rows sharing a slot therefore address the same variables, which is the deliberate price
of not forking the storage key. The diff compares secrets **server-side through the vault** and
returns only `changed`; promotion copies vault → vault inside the process, so a secret value is on
the wire in neither direction. `assertEnvironmentConfirmed` is the single production guard, imported
by `autofix.ts` so the A3 path cannot drift from the A4 one. "Pending restart" is derived
(`max(env_vars.updatedAt) > last deployment for the slot`), never a flag that could go stale. Tests:
`applications-environments.test.ts` (the §16 acceptance path end to end, including that no response
body ever contains a secret) and the pure guard/key cases in `applications-a45.test.ts`.

---

### A5 — Domains, SSL, scaling *(§17, §18, §19)* — **SHIPPED**

**Goal:** the two things users ask for immediately after a deploy works.
- Add provider auto like cloudflare or manual
- Domains: bind the shipped `domains` table to app + environment via `app_domains_ext`. DNS check job
  (BullMQ, backoff) polls for the CNAME/TXT record → `status: active`.
- SSL: ACME HTTP-01 via the ingress the deploy driver already creates; cert-manager `Certificate` CR
  when the target is a K8s cluster with cert-manager installed (PLAN_5 K4 addon), self-managed ACME
  otherwise. `certExpiresAt` feeds a renewal job and a K3-style alert rule.
- Scaling: `app_scaling` → HPA (k8s targets) or replica count patch (swarm/ssh targets), applied
  through the existing deploy driver. The simple UI is instances `[-] 3 [+]` + autoscale min/max;
  Advanced exposes CPU/memory targets and the raw HPA — **the same row, two renderings** (§3).
- §19 abstraction pass: the app-scoped views speak Application / Instances / Traffic / Storage /
  Environment / Scaling. `Advanced → Kubernetes` deep-links into the shipped `/kubernetes/clusters/[id]`
  filtered to this app's namespace/labels. No k8s UI is rebuilt.

**Done when:** adding `api.mycompany.com` shows the DNS record to publish, goes green on its own, and
the instance stepper actually changes replica count.

**As shipped:** one correction to the plan's assumption — the deploy driver does **not** create an
ingress (it patches an existing Deployment's image), so `domains.ts` ensures the ClusterIP Service
and the Ingress itself, rewriting it from the app's FULL host list every time so adding a second
hostname cannot drop the first. `domains.projectId` was widened to nullable: an image-only
Application has no CI project, and nothing shipped reads that table. SSL goes through cert-manager's
ingress-shim (a `cluster-issuer` annotation + `tls` block) rather than a hand-written Certificate CR
— one owner for the object — and the `Certificate` is only *read back* for state and expiry; with no
`APP_ACME_CLUSTER_ISSUER` configured the state is `unsupported` and says so. DNS auto-publishing is
Cloudflare-only and always `proxied: false`, because an orange-cloud record terminates TLS at
Cloudflare and the HTTP-01 challenge would never arrive. The sweep is one fleet-wide
`app-domain-checks` job with per-row backoff (base interval → 1h, active rows re-checked hourly for
expiry), not a scheduler per domain. Scaling writes one `app_scaling` row and renders it two ways;
autoscale-off deletes our HPA *before* patching replicas, since the two would otherwise fight every
reconcile. Non-Kubernetes targets are told plainly that they run one container instead of being
pretended at. New env: `APP_ACME_CLUSTER_ISSUER`, `APP_INGRESS_CLASS`, `APP_DOMAIN_CHECK_INTERVAL_MS`.

---

### A6 — Application observability + rollback UX *(§20, §21, §22)* — **SHIPPED**

**Goal:** the four tabs, and the safest possible rollback.

- `metrics.ts` — app-scoped rollup keyed on `applicationId`, sourced from what already collects:
  k8s pod metrics (PLAN_5 K1), agent metrics (PLAN_2), observe probes. **No new collector.**
  Series: CPU, memory, requests, latency, errors, instances, restarts.
- Auto-register a `monitored_services` row per app+environment on first deploy so probes/SLO/alerts
  come for free from the shipped observe module.
- Version list from `deployments` (already immutable, §38 Rule 14) with Current / Previous badges;
  rollback calls the shipped `POST /deployments/:id/rollback` behind the §22 confirmation dialog.
- Infrastructure summary card (§20): cluster health · nodes · CPU% · memory% · apps · deployments —
  a rollup over K3 fleet data, one screen, click-through to the existing depth.
- Charts: Recharts, simple, per §21 — explicitly **not** a Grafana clone. The Grafana-grade surface
  already exists at `/dashboards` and stays under Advanced.

**Done when:** an app's Metrics tab renders 7 series with no per-app configuration, and rollback to
the previous version takes two clicks and one confirmation.

**As shipped, with one correction to the plan:** "no new collector" could not survive contact —
nothing existed that turned a cluster's *current* CPU/memory/instances/restarts into a series, so A6
adds a SAMPLER (not a collector): `runAppMetricTick` reads those four gauges through the deploy
target's own kubeconfig on the existing `app-domain-checks` queue and writes them via the shipped
`ibrahim-metrics` bulk path, in the same document shape node metrics already use. No agent, no
exporter, no second store. The other three series come from the shipped observe HTTP probe, which is
auto-registered per app+environment — but only once the environment has an ACTIVE domain, because a
probe with no URL cannot scrape; until then the metrics page says which series are unmeasured rather
than drawing flat zeros. Series are keyed on the ENVIRONMENT id (production and staging are not one
number). A cluster without metrics-server still reports instances and restarts. Rollback UX needed no
work — A2's `/apps/[id]/deployments` already lists versions with Current/Previous and calls the
shipped `POST /deployments/:id/rollback` behind the §22 confirmation. New env:
`APP_METRIC_SAMPLE_INTERVAL_MS`. Tests: `applications-a67.test.ts` (quantity parsing — an
unparseable quantity is 0, never NaN, or one bad pod poisons the fleet sum).

---

### A7 — Visual pipeline builder + templates *(§10, §11, §12, §32)* — **SHIPPED**

**Goal:** the config surface for users who outgrew Magic Deploy — still no YAML.

- `templates.ts`: **Simple · Automatic · Safe · Enterprise** (§11) as generators producing the same
  `{ type: "visual", definition }` shape A2 writes. Template choice is a field on the app; switching
  regenerates with a diff preview.
- Builder UI on React Flow — **reuse the workflow builder's canvas primitives**
  (`components/workflow/`), a different node catalog. Steps: checkout, install, test, build,
  docker-build, docker-push, deploy, approval, script. Add / delete / reorder / configure / retry /
  condition / parallel / environment selection, per §10.
- Step card shows the last run's status, command, image and duration (§10) — read from
  `pipeline_runs.jobs`, no new storage.
- Approval nodes consume A4's `requiresApproval` gate.
- YAML remains supported (`pipelineSource.type = "yaml"`) and is shown read-only in Advanced —
  round-tripping YAML↔visual is explicitly out of scope (§9).
- §12 Git surface: "Latest Changes" list (sha, message, relative time, per-stage checkmarks) on the app
  overview, with Deploy / Redeploy / Rollback / View Changes / View Logs. Branches, commits, diffs and
  PRs stay under Advanced.

**Done when:** a user switches an app from Simple to Safe, sees the approval step appear on the canvas,
and the next production deploy blocks for approval.

**As shipped:** the approval is NOT a pipeline step, and that is the main call. A step would only gate
pipeline deploys, while production is also reachable from the Deploy button, from an auto-deploy
branch rule and from A3's retry autofix. So the gate stays where A4 put it — `requiresApproval` on the
environment — and is enforced by ONE hook (`registerDeployGate`) that the shipped deploy handler
consults; the canvas draws the approval as a derived node before the deploy step because that is
where a user looks for it. No step type was added, so `pipelines/schemas.ts` and the runner are
untouched. Each request is bound to its commit and consumed when it releases, so approving `abc123`
cannot release `def456` an hour later; approving deploys the image the build already pushed rather
than rebuilding the same commit. Templates are pure generators (`templates.ts`) validated in test
against the SHIPPED `pipelineDefSchema` + DAG check — a builder that can save something the runner
rejects is worse than no builder. Switching previews a diff first: regenerating over a hand-edited
canvas is destructive. An image-only app (no repository) can still switch template — it gets the
deploy rules without a generated pipeline — rather than being refused. YAML projects render read-only
with their path, and `saveDefinition` refuses to overwrite them (§9). Tests:
`applications-approvals.test.ts` (the §11 acceptance path end to end) and `applications-a67.test.ts`
(the four generators).

---

### A8 — Notifications + event surface *(§30, §34)*

**Goal:** tell people what happened, everywhere they already are.

- `notify.ts` subscribes to `app_deploy_events` (the A2 stream is the event bus §30 asks for — no
  broker introduced; BullMQ + the append-only table is enough at this size).
- Channels: in-app inbox, email, Slack, webhook. **Reuse `alerts/notifications`** transport code;
  add the deployment-event payload shapes.
- Per-app and per-workspace subscriptions with event-type filters; digest/dedupe so a flapping
  health check does not page 40 times.
- Frontend: topbar inbox with unread count, notification detail reusing `<DeployTimeline>`.

**Done when:** a failed deploy posts to Slack with the A3 cause line, not a stack trace.

---

### ~~A9 — AI DevOps assistant~~ — **removed from this plan**

PLAN_6 §23 and PLAN_5 §11/K9 described the same build: a context assembler over deployment history,
logs, events, metrics and alerts, plus typed actions behind a confirmation gate. Two copilots means
two session tables, two assemblers, and — the real risk — **two action-authorization paths that will
drift**, one of them permissive.

Both are removed from their plans. One unified assistant, scoped by lens rather than by module, is
specified in [MULTI_TENANT.md §5](./MULTI_TENANT.md). It is also genuinely last: it is only as good
as A2's timeline, A3's failure catalog and A6's metrics, none of which exist yet.

---

## 4b. Hardening track (H) — runs parallel to the A phases

PLAN_6 assumes a multi-tenant SaaS (§27, §28). Two items are not features and must not wait for a
feature phase. Full backlog in [MULTI_TENANT.md](./MULTI_TENANT.md); these two are the ones that
gate PLAN_6 itself. (H2, per-app RBAC, was removed — see below.)

### H1 — Build sandbox hardening *(do now, parallel with A1 — ~1-2 days)*

Job containers are created with `HostConfig: { AutoRemove: false }` and nothing else
([`runner.ts:539`](../../backend-service/ibrahim-service/src/modules/pipelines/runner.ts)) — no memory
limit, no CPU limit, no pids limit, no network restriction, no dropped capabilities. The only bound is
a wall-clock timeout. That host also runs the control plane.

- `Memory`, `MemorySwap`, `NanoCpus`, `PidsLimit`, `Ulimits`, `StorageOpt` disk quota — values from
  config, per-workspace override later.
- `CapDrop: ['ALL']` + `SecurityOpt: ['no-new-privileges']`.
- De{"level":30,"time":1786953747734,"pid":7774,"hostname":"haqims-MacBook-Pro.local","reqId":"01a00ebe-4d14-716d-8f90-49f343d8bd22","req":{"method":"GET","url":"/api/v1/workflows","host":"localhost:3000","remoteAddress":"127.0.0.1","remotePort":51035},"msg":"incoming request"}
[api] {"level":50,"time":1786953747849,"pid":7774,"hostname":"haqims-MacBook-Pro.local","reqId":"01a00ebe-4d14-716d-8f90-49f343d8bd22","err":{"type":"PostgresError","message":"column \"max_active_runs\" does not exist","stack":"PostgresError: column \"max_active_runs\" does not exist\n    at ErrorResponse (file:///Users/haqim/asolution/backend-service/ibrahim-service/node_modules/postgres/src/connection.js:815:30)\n    at handle (file:///Users/haqim/asolution/backend-service/ibrahim-service/node_modules/postgres/src/connection.js:489:6)\n    at Socket.data (file:///Users/haqim/asolution/backend-service/ibrahim-service/node_modules/postgres/src/connection.js:324:9)\n    at Socket.emit (node:events:518:28)\n    at addChunk (node:internal/streams/readable:561:12)\n    at readableAddChunkPushByteMode (node:internal/streams/readable:512:3)\n    at Readable.push (node:internal/streams/readable:392:5)\n    at TCP.onStreamRead (node:internal/stream_base_commons:189:23)","name":"PostgresError","severity_local":"ERROR","severity":"ERROR","code":"42703","position":"168","file":"parse_relation.c","line":"3716","routine":"errorMissingColumn"},"msg":"unhandled error"}dicated docker network per run, egress via the existing allowlist model (`egress_allowlist` in
  `query-proxy`) — at minimum block RFC1918 and the cloud metadata address `169.254.169.254`, which
  today hands a build the node's IAM credentials.
- Per-workspace image tag prefix (the A2 naming rule) so builds cannot collide across tenants.
- Move the build daemon off the control-plane host (`DOCKER_HOST` already honored at
  `runner.ts:51` — this is deployment config, not code).

**Done when:** a build that runs `while true; do :; done`, allocates 32 GB, or curls the metadata
endpoint fails without affecting the control plane or any other tenant.

### ~~H2 — Per-app RBAC~~ — **removed**

Access control is the **workspace role** (`owner/admin/editor/viewer` in `workspace_members`) and
nothing else. No per-app bindings, no team layer, no `app_role_bindings` table.

Consequence, stated plainly so nobody is surprised by it later: an `editor` can deploy **every**
application in the workspace and read every application's variable keys. "This contractor deploys
staging of app X only" has no answer, and the workaround is a separate workspace. That trade is
recorded in [MULTI_TENANT.md](./MULTI_TENANT.md) #7 rather than silently dropped.

Every PLAN_6 route still gates on `requireRole(...)` exactly as the shipped modules do.

### H3 — Isolated build workers *(before external signups — not before internal use)*

H1 hardens the sandbox but the daemon is still shared, and a tenant-authored Dockerfile still runs
`RUN` steps as root through it. For open registration that is remote code execution from anyone who
can sign up.

- **Option A — rootless BuildKit per run** (recommended): one short-lived buildkitd per run, no shared
  daemon, no host socket. `docker-build`/`docker-push` become buildkit calls; the rest of the runner
  is unchanged.
- **Option B — dedicated build nodes** via the PLAN_2 agent: control plane holds no docker socket at
  all, builds are dispatched to an ephemeral node pool. Heavier, reuses infra already built.

Pick when external signup is actually scheduled — not before, since the two options age differently.

**Done when:** the control plane process has no path to a docker socket, and two concurrent tenant
builds share no daemon, no cache and no image namespace.

---

## 5. Sequencing and dependencies

```
A0 ──┬── A1 ── A2 ──┬── A3 ──┬── A6
     │              │        │
     │              ├── A4 ──┴── A8
     │              │
     │              └── A5
     └── A7 (needs A2's definition shape + A4's approval gate)

H1 ────────── (parallel, from day one — blocks nothing, blocks nothing being safe)
                                    H3 ── (before external signups only)
```

| Wave | Runs together | Why |
|---|---|---|
| 1 | **A0** alone | Everything depends on the entity. Nav reshape can be a parallel frontend track once the table lands. |
| 2 | **A1** + A2's `provision.ts` scaffolding + **H1** | Detection and provisioning share the config shape; write it once. H1 touches only `runner.ts`'s container options — no overlap with either. |
| 3 | **A2** (incl. registry), then **A3 / A4 / A5 in parallel** | Three independent tracks, three separate route groups, no shared file. |
| 4 | **A6** + **A7** | A6 is read-only over existing collectors; A7 is pure frontend + a template generator. No overlap. |
| 5 | **A8** | Consumes the A2 event stream. Last feature phase in this plan. |
| — | **H3** | Scheduled against external-signup date, not against this plan. |

**Fastest path to something demoable:** A0 → A1 → A2 is one connected build. Everything after it is
parallelizable, which is where the schedule is actually won.

**MVP line (PLAN_6 §35):** A0–A4 plus A6's rollback UI. Items 1–13 of §35 are all covered there;
domains, SSL, scaling, builder, notifications and AI are post-MVP by PLAN_6's own §37 ordering.

---

## 6. API surface per phase

| Phase | Added routes |
|---|---|
| A0 | `GET/POST /applications` · `GET/PATCH/DELETE /applications/:id` · `POST /applications/adopt` · `GET/POST/PATCH /applications/:id/environments` |
| A1 | `POST /applications/detect` |
| A2 | `POST /applications/:id/deploy` · `GET /applications/:id/timeline` · `GET /applications/:id/deployments` · SSE channel `app:<id>` |
| A3 | `GET /applications/:id/failures/:deploymentId` · `POST /applications/:id/failures/:id/autofix` · `GET /applications/:id/logs?mode=simple\|technical` |
| A4 | `GET/PUT /applications/:id/environments/:envId/vars` · `POST .../copy-from` |
| A5 | `GET/POST/DELETE /applications/:id/domains` · `POST /applications/:id/domains/:domainId/verify` · `GET/PUT /applications/:id/scaling` |
| A6 | `GET /applications/:id/metrics` · `GET /applications/overview` (infra summary) |
| A7 | `GET /applications/templates` · `GET/PUT /applications/:id/pipeline` · `POST /applications/:id/pipeline/approvals/:runId` |
| A8 | `GET/POST/DELETE /applications/:id/notifications/channels` · `GET /notifications/inbox` |

Every route gates on the workspace role via the shipped `requireRole(...)`. No access-management
routes exist — there is nothing below the workspace role to manage.

A2's registry adds no public route — it is a provisioning concern inside `provision.ts` plus an
internal admin endpoint for robot-account rotation. H1 and H3 add none at all.

Registered as one append to `apiModules` in `src/modules/index.ts`.

---

## 7. Frontend integration points

| Surface | Change |
|---|---|
| `components/layout/Sidebar.tsx` | A0 — 8 top-level items, everything else under **Advanced**. Data change only. |
| `app/page.tsx` (Overview) | A0/A6 — application-first cards replace the current mixed grid. |
| `app/applications/page.tsx` | **Untouched** — installable-app catalog. New tree is `/apps`. |
| `app/pipelines`, `app/deployments` | Untouched; reachable from Advanced and from app deep links. |
| `components/workflow/` | A7 — canvas primitives reused for the pipeline builder. Not modified. |
| Log stream component | A3 — gains a mode prop. |
| `lib/store.ts` | A0 — add `advancedMode` boolean; §32 disclosure reads it. |

**Design language (§31):** cards, timelines, generous spacing, status dots, calm palette. The shipped
theme is dark-first with the right CSS tokens already; the change is **density**, not color. Apply it
to `/apps` only — do not restyle the Advanced surfaces, they are correct as dense tools.

---

## 8. Calls made

| # | Issue | Decision |
|---|---|---|
| 1 | **Container registry (§35 item 8).** `docker-push` needs the user's `REGISTRY_*` secrets; a beginner has none, and the cluster cannot pull an image that was never pushed. | **Decided: managed registry ships inside A2.** Per-workspace project + robot account, creds minted per run, tags namespaced `ws-<id>/<app>`, retention pinned to deployment history. BYO registry keeps working. Detail in the A2 section. |
| 2 | **Build isolation (§29).** Job containers have no resource, network or capability limits, and builds go through a docker daemon shared with the control plane. | **Decided: split in two.** **H1** (limits, caps, network, metadata block, tag prefix, daemon off the control-plane host) starts now, parallel with A1. **H3** (rootless buildkit per run, or PLAN_2 build nodes) is a **hard gate on external signup**, and only that. |
| 3 | **`Project` naming collision.** PLAN_6 §26 wants Org→Project→Application; `projects` is already the CI repo binding. | **Decided: workspace = Organization, Application is the user-facing entity, PLAN_6's grouping "Project" is deferred** to `applications.labels` + the existing `team` column. Renaming a shipped table costs a migration and an API break to solve a naming complaint. Revisit at >20 apps per customer, as an additive `app_groups` table — tracked in [MULTI_TENANT.md](./MULTI_TENANT.md). |
| 3b | **RBAC has no granularity below the workspace.** An `editor` can deploy every app. | **Decided: accept it.** The workspace role is the access model; no team layer, no per-app bindings. Isolation between groups is a separate workspace. Recorded as a known limitation in [MULTI_TENANT.md](./MULTI_TENANT.md) #7, not as planned work. |
| 4 | **Deployment status enum.** §33's 8 states vs the shipped 6. | Derive the 8-state machine from `app_deploy_events`; do not migrate the enum. The runner keeps writing what it writes. |
| 5 | **Timeline write volume.** ~10 events per deployment. | Partition `app_deploy_events` by month like `pipeline_runs`; compaction job drops phase-detail rows past 90 days, keeps terminal events forever (§38 Rule 14). |
| 6 | **Auto-fix blast radius (§14).** "Fix Automatically" mutating production. | Whitelisted action types only, always confirmed, always audited, never on production without a typed confirmation. No free-form remediation from the failure card. |
| 7 | **Detection wrongness.** A confidently wrong build command is worse than none. | Confidence score surfaced; below threshold the wizard asks instead of prefilling. Detection rules are data and versioned. |
| 8 | **Two products in one repo.** PLAN_6's calm app UI vs the shipped dense ops UI. | One app, two altitudes — that *is* §3 and §32. `advancedMode` is the switch. Do not fork the frontend. |

---

## 9. Not in this plan

**AI assistant (§23)** · **per-app / per-environment permissions and teams** (workspace role is the
model) · billing/metering · quotas and plan tiers · tenant lifecycle (suspend, export,
hard delete) · per-tenant subdomains · SSO/SCIM · marketplace/one-click services (DB, Redis) ·
preview environments per PR · multi-region · data residency · edge functions/CDN · blue-green traffic
splitting beyond the shipped canary · YAML↔visual round-tripping · self-service cluster provisioning
(that is PLAN_5 K8) · static-site hosting path (§7's "Static Website" kind ships as a container until
a CDN path exists).

Everything in that list that a **public multi-tenant SaaS** actually requires — including several
gaps that exist today regardless of PLAN_6 — is written up with severity and evidence in
[MULTI_TENANT.md](./MULTI_TENANT.md). This plan deliberately carries only H1–H3 from it.

---

## 10. Relationship to PLAN_5

PLAN_5 is the Kubernetes management platform (operator-facing). PLAN_6 is the application platform
(beginner-facing). They share an engine and almost nothing else.

| PLAN_5 phase | PLAN_6 needs it? | Used by |
|---|---|---|
| **K0** cluster registry | Useful, **not required** — PLAN_6 deploys through `deploy_targets`, which carry their own kubeconfig | A5's Advanced deep-link |
| **K1** read model — **shipped** | **Required** | A3 (k8s event reasons: `OOMKilled`, `ImagePullBackOff`), A6 (pod metrics, container logs) |
| **K2** ops verbs — **shipped** | **Required, thin** — only `restart` and `scale`. Not drain, cordon, exec or kubectl | A3 auto-fix, A5 scaling |
| **K3** fleet — **shipped** | Useful — one card | A6 infrastructure summary (§20) |
| **K4** addons | **cert-manager only.** Not Prometheus/Loki/Falco/Velero, not blueprints, not drift | A5 SSL |
| **K5** GitOps | **No.** Conceptually opposite — PLAN_6 is push→build→deploy, GitOps is git-as-desired-state over manifests | — |
| **K6** governance | **No**, except K6's audit UI — PLAN_6 deploys/rollbacks/auto-fixes write `audit_logs` too, so they appear behind a source filter rather than in a second page. K6's team layer is removed from that plan as well | — |
| **K7** FinOps | **No.** Namespace cost allocation is not what PLAN_6 §20 asks for, and it is **not** the metering MULTI_TENANT T2.4 needs — that is build minutes and storage per tenant, different data | — |
| **K8** lifecycle | **No** for provisioning/upgrades. K8's **NaaS** is useful *underneath* PLAN_6: a PLAN_6 environment targeting a cluster is materialized by that workflow. K8's **portal is deleted** — this plan supersedes it | A0 environments, later |

**Net:** PLAN_6's k8s dependency is K1+K2+K3, all shipped. Its only open one is a cert-manager install.

### Shared plumbing — do not build twice

**This table is duplicated verbatim in [PLAN_5_IMPLT.md §10](./PLAN_5_IMPLT.md) — change both or
neither.**

| Plumbing | Owner | Rule |
|---|---|---|
| **Access control** | `auth.ts` — **shipped** | The **workspace role** (`owner/admin/editor/viewer`) is the whole model for both plans. PLAN_5 K6's team layer and PLAN_6's per-app bindings are both removed. K2's shipped `k8s_role_bindings` gate stays exactly as it is — it is enforced today on every mutating k8s verb and removing it would be a live regression — but it gains no second caller, so `modules/k8s/rbac.ts` stays module-local. **Do not extract it into `lib/`; there is nothing to share it with.** |
| **Audit UI** | PLAN_5 K6 | `audit_logs` already receives k8s operations, PLAN_6 deploys, rollbacks and auto-fixes. **One page, one source filter** — not a k8s audit page plus an application audit page. |
| **Resource cache** | PLAN_5 K1 — **shipped** (`k8s_resource_cache`) | PLAN_6 A6 reads it for pod-level rollups. No app-level resource cache is created. |
| **Cluster fan-out** | PLAN_5 K3 — **shipped** (`fanOutClusters`) | PLAN_5-only. PLAN_6 acts on one application at a time and needs no fan-out; do **not** generalize this helper for it. |
| **AI assistant** | Neither — parked | One assembler, two lenses. [MULTI_TENANT.md §5](./MULTI_TENANT.md). |

**Also shared, as a convention rather than code:** every SSE channel prefix must register an
authorizer (`realtime/routes.ts`). PLAN_5 owns `k8s:cluster:<id>`, PLAN_6 owns `app:<id>`. An
unregistered prefix is a hard 403; a wrongly-written one is a cross-tenant stream.
