# PLAN_11 — Implementation Plan (Simple CI/CD + zero-downtime deployment)

> **Source of vision:** [PLAN_11.md](./PLAN_11.md)
> **Backend:** `../../backend-service/ibrahim-service` — spec `Backend.md`, API `API_IBRAHIM.md`
> **Related:** [PLAN_6_IMPLT.md](./PLAN_6_IMPLT.md) (the Applications layer this sits inside), [WORKFLOW_DAG.md](./WORKFLOW_DAG.md) (the DAG runner whose vocabulary the pipeline borrows), [PLAN_7_IMPLT.md](./PLAN_7_IMPLT.md) (the telemetry the canary analysis in R3 reads), [PLAN_9_IMPLT.md](./PLAN_9_IMPLT.md) (the assistant R5 reuses), [MULTI_TENANT.md](./MULTI_TENANT.md) (quotas, billing and invite flows — separate track, not this plan)
> **Status:** **the vertical slice of §53 is shipped, §54's acceptance scenario passes end to end, and phases R1–R6 are all shipped.** What follows is the record of that depth.
>
> PLAN_11 reads as a from-scratch brief for a Vercel/Railway competitor. Measured against what ships
> today, **most of it already existed before the document was written** — the pipeline runner, the
> deployment manager with rolling/blue-green/canary, health checks, rollback, the visual builder,
> app detection, templates, the timeline, the failure explanations, the audit log, the queue, the
> SSE run feed and an AI assistant that goes well past §37.
>
> Four gaps were real, and are now closed: **§17** test results, **§18** job services, **§19**
> post-deployment probes and **§21/§22** releases. See [CLAUDE.md](./CLAUDE.md) for their build-table
> rows.
>
> This plan covers only what is genuinely left, and — just as importantly — **names the parts of
> PLAN_11 we should refuse to build**, because building them would undo something better that
> already ships.

---

## 0. Ground rules — extend, do not fork

| Rule | Meaning |
|---|---|
| **One tenancy key** | `workspace_id` scopes everything, as it does across the whole platform. There is no `organization_id` and no `tenant_id`, and nothing above a workspace. Every table, route, query key and service function in this plan takes a workspace and nothing else. |
| **One pipeline model** | `projects.pipelineSource` is the definition. It is a **DAG of jobs of steps** (GH-Actions-shaped), not a linear stage list. New per-step controls are new fields on `stepSchema`, validated by the shipped zod + `validateDag`. No `pipeline_stages` table — see §2.5. |
| **One run row** | `pipeline_runs` **is** the build. Job and step state stays jsonb on it. Nothing gets a `builds` table beside it. |
| **One release** | `releases` is the only immutable-artifact record, and `deployments.release_id` is the only pointer to it. Anything that wants to know "what is deployable" reads that table. |
| **The cluster owns instance state** | Replica counts, pod health and rollout progress are read from Kubernetes on demand. `app_scaling` stores *intent*. We never persist a `deployment_instances` mirror that can lie. |
| **One deploy-target abstraction** | Kubernetes is one target, not the only target. Bare metal/VM deploys go through `ssh`/agent targets and choose a runtime mode (`docker`, `systemd`, or `static`) inside target config. The UI must ask which target family the user wants instead of implying every app needs a cluster. |
| **Telemetry stays in the telemetry store** | Metric-based canary analysis (R3) queries the shipped `ibrahim-metrics` datastream and the observe module. No metrics in Postgres, no second TSDB. |
| **One AI** | Pipeline generation and failure analysis go through the PLAN_9 assistant and `runOneShotJson`. No second model integration, no second kill switch, no second credential. |
| **Additive migrations only** | No shipped column changes meaning. New tables point *at* existing ones. |
| **A gate that ships nothing must be able to stop a ship** | Every new gating control (scan severity, canary analysis) must be enforced in the **runner**, not only in the API, or a gated pipeline is gated in the UI and wide open in execution. |

If a phase cannot be built without breaking one of these, the phase is wrong — split it.

---

## 1. Where we already are

Measured against PLAN_11, not against ambition. "Live" = wired and executing.

| PLAN_11 § | Today | Location |
|---|---|---|
| §2 Immutable builds/releases | **Done** — `releases` + `deployments.release_id`; promotion redeploys the same row | `pipelines/releases.ts` |
| §3 Commit → Build → Test → Artifact → Release → Deployment | **Done** — every link is a row or a column | — |
| §4 Control plane architecture | **Done** — Fastify API, BullMQ queue, dockerode CI workers, deployment engine → k8s/ssh | `src/app.ts`, `src/worker.ts` |
| §5 Multi-tenant isolation | **Done** — `workspace_id` scopes every table, route and query. The hierarchy §5 draws above it is not part of this plan (see §0) | `plugins/auth.ts` |
| §6 Primary user journey | **Done** — connect → detect → recommend → deploy | `/apps/new` |
| §7 Application-first UI | **Done** — Overview · Deployments · Releases · Logs · Metrics · Traffic · Pipeline · Environment · Domains · Scaling · Settings | `components/apps/AppTabs.tsx` |
| §8 Minimal navigation | **Deliberately diverged** — see §2.6 | `components/layout/Sidebar.tsx` |
| §9 "What are you deploying?" picker | **Done** — step one of the wizard, and the answer now biases detection and picks the starting template | `/apps/new` |
| §10 Automatic detection | **Done** — Node/Next/Vite/React, Python/FastAPI/Flask, Go, Rust, Java Maven, Gradle, PHP, Dockerfile | `applications/detect.rules.ts` |
| §11 Pipeline model | **Done** — jobs+steps DAG, not stages; per-step controls are fields on `stepSchema` (R1) | `pipelines/schemas.ts` |
| §12 Stage types | **Done** — source/build/test/package/deploy/report/probe **+ `scan`** (container · filesystem · secrets · dependencies) | `pipelines/scan.ts` |
| §13 Visual builder | **Done** — React Flow canvas, add/delete/reorder/configure | `/apps/[id]/pipeline` |
| §14 Beginner vs Advanced | **Done as §2.7 defines it** — one `AdvancedSection` component, applied where there is an object underneath to reveal | `components/apps/AdvancedSection.tsx` |
| §15 CI execution engine | **Done** — queue → disposable per-job container → logs → artifacts → result | `pipelines/runner.ts` |
| §16 Build environment | **Done** — runtime images, a global timeout, and per-job cpu/memory/disk clamped to a host ceiling | `pipelines/runner.ts` |
| §17 JUnit + test reporting | **Done** — `test-report`, `test_runs`, counts on the run row and canvas | `pipelines/junit.ts` |
| §18 Integration testing | **Done** — `services:` sidecars on a private per-job network | `pipelines/jobservices.ts` |
| §19 Post-deployment testing | **Done** — `http-test` behind the egress guard | `pipelines/httptest.ts` |
| §20 CI failure behavior | **Done** — `needs` gating, fail-fast, `always` refused for shipping steps | `pipelines/runner.ts` |
| §21 Artifacts | **Done** — S3 tars + image ref + digest, and an `artifacts` row per upload carrying its `sha256` | `pipelines/artifacts.ts` |
| §22 Releases | **Done** | `pipelines/releases.ts` |
| §23 Environments | **Done** — vars, secrets, domains, scaling, strategy, health checks, approval | `app_environments` |
| §24–26 Zero-downtime, blue/green, rolling | **Done** — Service selector switch, rollout watch, image patch | `deployments/drivers.ts` |
| §27 Canary | **Done** — real weighted routing through ingress annotations, metric-based analysis between steps, auto-rollback on the analysis | `deployments/canary.ts` |
| §28 Health check | **Done** — startup + readiness with `failureThreshold` | `deployments/runner.ts` |
| §29 Graceful shutdown / drain | **Done** — `terminationGracePeriodSeconds` + a `preStop` hook rendered from `services_deploy.drain` | `deployments/drivers.ts` |
| §30 Next.js immutable deployments | **Done** — `publish-static` keeps each release's assets, served from `GET /assets/:projectId/*` | `pipelines/staticassets.ts` |
| §31 Spring Boot flow | **Done** end to end as of §17/§18 | — |
| §32 Deployment timeline | **Done** — `app_deploy_events`, clickable | `applications/timeline.ts` |
| §33 Deployment error UX | **Done, exceeds** — classified failures with what/why/action + auto-fix | `applications/explain.rules.ts` |
| §34 Logging | **Done** — Simple/Technical views, search, download | `/apps/[id]/logs` |
| §35 Monitoring | **Done** — 7 series + deploy markers | `applications/metrics.ts` |
| §36 Rollback | **Done** — redeploys the previous release, never rebuilds | `POST /deployments/:id/rollback` |
| §37 AI DevOps assistant | **Done, far exceeds** — PLAN_9: tools, citations, audit, approvals, kill switch | `/assistant` |
| §38 AI generates pipelines | **Done** — `POST /applications/detect/pipeline`; the model proposes, `enforcePipelineInvariants` + the shipped schema decide | `applications/generate.ts` |
| §39 Templates | **Done** — simple · automatic · safe · enterprise | `applications/templates.ts` |
| §40 Advanced mode | **Done as §2.7 defines it** — same item as §14 | §2.7 |
| §41 Audit log | **Done** — user/action/resource/ts/ip/metadata | `lib/audit.ts` |
| §42 Security | **Done** — RBAC, vault, masking, webhook HMAC, build isolation, least privilege, and optional cosign signing of the pushed digest | `pipelines/signing.ts` |
| §43 Failure and retry | **Done** — per-step `retry` / `timeoutSeconds` / `continueOnError` beside whole-run retry, cancel and `always` | `pipelines/runner.ts` |
| §44 Event system | **Done** — PipelineStarted · Step · TestCompleted · ArtifactCreated · BuildCompleted/Failed/Canceled · ReleaseCreated · DeploymentStarted · TrafficShifted · CanaryAnalysis · RollbackCompleted | `applications/timeline.ts` |
| §45 Database model | **Partial and partly rejected** — see §2.1–2.4 | — |
| §46 Domain distinctions | **Done** as of releases | — |
| §47 Modular monolith | **Done** | `src/modules/` |
| §48 Queue | **Done** — BullMQ, every long operation | `src/queue/` |
| §49 Real-time UI | **Done** — SSE run logs + status | `realtime/` |
| §50–51 Design rules, beginner naming | **Done** — Instance/Automatic Scaling/Domain vocabulary throughout | — |
| §52 MVP order | Phases 1–7 substantially complete | — |
| §53 First vertical slice | **Done** | — |
| §54 Acceptance scenario | **Passes** — steps 1–27 | — |

---

## 2. What we should NOT build

This is the half of the plan that saves the most time. Each item below is something PLAN_11 asks
for that is either **already shipped under a different name**, or **actively conflicts with a
shipped decision that is better**. Building them would be regression work.

### 2.1 §45 — `logs` and `metrics` as Postgres tables

**Reject.** Logs and metrics live in Elasticsearch datastreams (`ibrahim-logs`, `ibrahim-metrics`,
`ibrahim-traces`), shipped by PLAN_7 with an ingest queue, retention and a search API. Moving them
into Postgres would be a straight downgrade in every dimension that matters — cardinality,
retention, search — and would fork the store the alert evaluator, the assistant tools and the
dashboards all read.

### 2.2 §45 — `builds` beside `pipeline_runs`

**Reject.** `pipeline_runs` *is* the build: numbered per project, with commit, status, jobs, steps,
duration, artifacts and a log pointer. A second table would need to be kept in lockstep with it for
no new fact. `Build #821` in §3's diagram is `pipeline_runs.number`.

### 2.3 §45 — `deployment_instances`

**Reject.** Instance-level state (which pods exist, which are ready) belongs to Kubernetes and is
read live through the shipped k8s read model. A persisted mirror is a cache with no invalidation
story that will confidently display three healthy replicas that died an hour ago. `app_scaling`
already stores the only durable fact here, which is *intent*.

### 2.4 §45 — `repositories` and `notifications`

**Reject both.**

`repositories`: a repo is a coordinate on someone else's system, not an entity we own. It is
`projects.repo` (`"org/name"`) plus `git_connections` for the credential. A table would have to be
synced against GitHub forever to stay true.

`notifications`: covered twice already — `notifyUser()` on the realtime hub for in-app, and the
alerts module's notification channels (telegram · slack · email · resend · webhook) for out-of-app.

### 2.5 §11 — `pipeline_stages` / `pipeline_stage_runs` tables

**Reject the tables. Adopt the controls.**

PLAN_11's stage model is a **linear ordered list**. The shipped model is a **DAG of jobs, each a
sequence of steps** — strictly more expressive, and already rendered as a canvas, already validated
for cycles, already executed with parallelism. Flattening to stages would lose parallel jobs.

What §11 and §43 actually *want* is per-stage `timeout`, `retryPolicy`, `conditions` — and those
are **fields**, not tables. They belong on `stepSchema` and `jobSchema`, inside the jsonb definition
the builder already round-trips. That is R1.

### 2.6 §8 — removing Kubernetes / Artifacts / Runners from primary navigation

**Partially reject.** PLAN_11 assumes a single beginner persona. Ibrahim is also an ops platform:
`/kubernetes`, `/infrastructure`, `/workflows` and `/observe` are primary surfaces for the operator,
and PLAN_6 already resolved the tension the right way — the **Applications** layer sits *over* those
tools rather than hiding them. A beginner never has to open `/kubernetes`; removing it would break
the platform for the person who bought it.

Worth doing from §8: nothing structural. The vocabulary work (§51) is already done.

### 2.7 §14 / §40 — a global Beginner/Advanced toggle

**Reject the global toggle. Keep per-surface Advanced.**

A global mode means every page carries two designs and a matrix of states to test, and it puts the
user in a mode they forget they are in. The shipped pattern — a page shows the simple control, and
an "Advanced" disclosure on that same page reveals the underlying object — gives the same outcome
with none of the mode confusion, and it degrades correctly on a page that has no advanced view.

What is worth doing: **apply the existing pattern consistently**, since only `/apps/[id]` and
`/apps/[id]/scaling` have it today. That is a small slice of R5, not a platform feature.

### 2.8 §37 / §38 — "build an AI layer"

**Reject building anything new.** PLAN_9 shipped it: scoped sessions, 12+ read tools, citations,
per-tool-call audit, a read budget, draft/approve writes, a kill switch, and "Explain this" drawers
on Applications, alerts, traces, logs, models and clusters. It already answers "why did deployment
fail" better than §37's example.

The only genuine addition is §38's *pipeline generation*, which is one `runOneShotJson` call — R5.

### 2.9 Already-shipped items listed as work

For the avoidance of re-litigation, these need **no** implementation: §4, §6, §7, §10, §13, §15,
§16's "custom Docker build environments" (any image already works in `runsOn`), §17, §18, §19, §20,
§21's content-addressing, §22, §23, §24, §25, §26, §28, §31, §32, §33, §34, §35, §36, §39, §41,
§46, §47, §48, §49, §50, §51, §53.

---

## 3. Phases

Ordered by value per unit of risk. Each phase is independently shippable and independently useful.

### R1 — Step control plane (§43, §16, part of §44) — **SHIPPED**

**The gap that bites first.** One flaky integration test currently forces a re-run of the entire
pipeline, and one runaway build can starve the host.

**Backend**
- `stepSchema` gains `timeoutSeconds`, `retry: { attempts, backoffSeconds }`, `continueOnError`.
  All optional, all defaulting to today's behavior, so every stored definition keeps working.
- `jobSchema` gains `resources: { cpus, memoryMb, diskMb }`, and `runJob` maps them onto
  `HostConfig.NanoCpus` / `Memory` / `StorageOpt`. A workspace-level ceiling from config caps them so
  a definition cannot ask for the whole host.
- `runStep` wraps the attempt loop; per-step timeout races the exec and kills it. `continueOnError`
  marks the step `error` but does **not** latch the job's `failed` — and, like `always`, is refused
  for `deploy`/`docker-push` so §20 cannot be bypassed.
- Step state records `attempts` so the UI can say "passed on retry 2", which is the number people
  actually want when they are hunting flakiness.
- Emit `TestCompleted` from `test-report` (it already has the counts).

**Frontend**
- Step inspector: retry / timeout / continue-on-error fields, and job resources on the job card.
- Canvas step card shows a retry badge when `attempts > 1`.

**Acceptance**
- A step with `retry: { attempts: 3 }` that fails twice and passes once leaves the job `success` and
  the run `ready`, and the run row records 3 attempts.
- A step with `timeoutSeconds: 5` running `sleep 60` fails in ~5s, not at the global job timeout.
- `continueOnError` on a lint step lets the deploy proceed; `continueOnError` on a `deploy` step is
  rejected at validation time.
- A job asking for 64 CPUs is clamped, and the clamp is logged rather than silently applied.

**Migration:** none — the definition is jsonb.

**As built.** `stepSchema` gained `timeoutSeconds` · `retry { attempts, backoffSeconds }` ·
`continueOnError`, `jobSchema` gained `resources { cpus, memoryMb, diskMb }`, and
`normalizePipelineDef` accepts the GH spellings (`timeout-minutes`, `continue-on-error`) plus the
shorthand `retry: 3`. `continueOnError` on a shipping step is refused by the schema **and**
re-checked in the runner, because a definition written straight into `projects.pipelineSource`
never passed through the schema. A shell step's timeout is enforced twice: an in-container POSIX
watchdog that actually kills the process (`timeout(1)` is not portable across the runner images),
and a host-side race that is the only bound a host-side builtin has. `StorageOpt` degrades to
"no disk cap" with a log line on a storage driver that cannot enforce quotas, rather than making
the host unable to run pipelines at all. Step state records `attempts` and `tolerated`, which is
what the canvas reads to say "passed on retry 2".

---

### R2 — Supply chain (§12, §42, §21, part of §44) — **SHIPPED**

**Backend**
- New builtin step `scan` with `with: { kind: 'container' | 'filesystem' | 'secrets' | 'dependencies', severity: 'critical' | 'high' | 'medium', failOn }`.
  Implemented by running a scanner image (Trivy covers container, filesystem and secrets;
  `npm audit`/`pip-audit`/`govulncheck` cover dependencies) against the workspace or the built image,
  and parsing its JSON.
- New table `scan_runs` mirroring `test_runs`: counts by severity, plus the findings themselves
  clamped. Same shape, same serializer conventions, same "only what failed" storage rule.
- `releases.scan_summary` jsonb, rolled up the way `test_summary` already is.
- New table `artifacts`: one row per uploaded artifact with `sha256`, size, name, `run_id`,
  `release_id`. Today artifact keys are a bare string array on the run and the release; a checksum is
  §21's explicit requirement and is the precondition for §42's signing.
- Optional cosign signing of the pushed image when a key is configured in the vault, recorded as
  `releases.signature`.
- Emit `ArtifactCreated`.

**Frontend**
- A Security card on the build panel, same shape as the Tests card.
- Severity badge on the release row; a release with unreviewed criticals is visually distinct.

**Acceptance**
- A repo with a known-vulnerable dependency fails a `scan` step configured `failOn: high`, and the
  finding names the package and the CVE.
- The same repo with `failOn: critical` passes and records the findings anyway.
- Every artifact in `GET /releases/:id/artifacts` carries a `sha256` that matches the stored object.
- A scan step cannot be marked `always` into a position where it gates nothing.

**Migration:** `0043` — `scan_runs`, `artifacts`, `releases.scan_summary`, `releases.signature`.

**As built.** One deviation from the sketch above, deliberately: **`dependencies` is Trivy too**, not
`npm audit`/`pip-audit`/`govulncheck`. Trivy reads the same lockfiles those three read, so the
alternative buys nothing but three shell parsers, three exit-code conventions and three ecosystem
toolchains that have to be present in the job image. One scanner, one report format, one parser.

The scanner runs in its **own container** beside the job, with an empty `Env` — a scanner has no
business holding the build's secrets — and the docker socket is **not** mounted into it. A container
scan exports the image to a temp file and hands the scanner that tar, because mounting the daemon
socket would give root on the runner host to whatever `with.image` names. The vulnerability database
lives on a named volume, so it is a download per host rather than per build, and the scanner image is
pinned (`PIPELINE_SCANNER_IMAGE`) so yesterday's green build is not failed today by a scanner upgrade
nobody asked for.

The gate is enforced in the **runner**, and §0's "a gate that ships nothing must be able to stop a
ship" got a second edge: a `scan` step that gates refuses `always` **and** `continueOnError`, in the
schema and again at execution. An honestly advisory scan spells itself `failOn: 'none'` and may then
be tolerated. `failOn` defaults to `high` — a security control that is off until someone remembers to
switch it on is not a control. A scan that could not *run* fails the step; it never reports clean.

The enterprise template's `npm audit … || true` — findings into a log nobody read, failing nothing —
is replaced by real `scan` steps, and the image is scanned **before** the push rather than after.

Signing is workspace-scoped in the vault (`/settings` → Signing) and deliberately **not** a pipeline
secret: pipeline secrets are injected into every job container, and a signing key any build script can
print is not a signing key. What is signed is the digest, never the tag. Rekor upload is off by
default — a private image's repository name and digest are not ours to publish on a build's behalf.

---

### R3 — Traffic and safety (§27, §29, part of §44) — **SHIPPED**

**The honest weak point in the zero-downtime story**, and the phase with a real infrastructure
decision in it. Worth doing after R1/R2 because it needs a choice, not just code.

**Decision to make first:** weighted routing on Kubernetes requires either an ingress controller
that supports canary annotations (nginx-ingress, Traefik) or a service mesh (Istio, Linkerd). The
recommendation is **ingress-annotation first** — it is one annotation patch, needs nothing new
installed for the majority of clusters that already run nginx-ingress, and degrades to today's
replica-scaling behavior when the controller is absent, *saying so in the log* rather than pretending.

This decision is **Kubernetes-specific**. For a bare metal/VM target, R3's equivalent is driver
behavior: the `ssh`/agent driver either switches a local reverse proxy (Nginx/Caddy/Traefik), updates
an AWS ALB target-group weight when that integration is configured, or falls back to blue/green port
switching with an honest log line. Do not require Kubernetes just to get zero-downtime VM deploys.

**Backend**
- `deploy_targets.config.trafficRouting: 'ingress-nginx' | 'traefik' | 'replicas'`, probed on
  connect the way Cloudflare capabilities already are.
- `setTrafficWeight` patches the canary ingress's `canary-weight` annotation when supported.
- **Canary analysis**: between canary steps, query the shipped telemetry for the service's error
  rate and p95 latency over the hold window and compare against a baseline from before the deploy.
  `canary.analysis: { maxErrorRatePct, maxLatencyP95Ms, minSamples }`. Below `minSamples`, the step
  is reported *inconclusive* and holds — it never reads "healthy" from an absence of data.
- Auto-rollback triggers on analysis failure, not only on probe failure.
- `services_deploy.drain: { gracePeriodSeconds, preStopSleepSeconds }` rendered into the k8s
  `terminationGracePeriodSeconds` and a `preStop` hook, so in-flight requests finish.
- Emit `TrafficShifted` on every weight change.

**Frontend**
- Canary progress strip on the deployment: weight, hold remaining, and the measured error
  rate/latency beside the threshold.
- Drain settings on `/apps/[id]/scaling` under Advanced.

**Acceptance**
- A canary against a cluster with nginx-ingress shifts real traffic, and the annotation is visible on
  the ingress.
- A canary whose error rate exceeds the threshold rolls back without a probe ever failing.
- A canary with too little traffic to judge holds and says "inconclusive", rather than promoting.
- A rolling deploy with `preStopSleepSeconds: 10` drops zero in-flight requests under a load test.

**Migration:** `0044` — `services_deploy.drain` jsonb. `deploy_targets.trafficRouting` needed no
column: `config` is already the jsonb bag for non-secret target fields, and a probe result is exactly
what belongs in it.

**Decision taken (§5.1): ingress annotations.** Probed on `POST /deploy-targets/:id/test` by listing
IngressClasses and reading their controllers, then cached on `config.trafficRouting` with the probe
timestamp — the same shape as Cloudflare capabilities. `ingress-nginx` patches
`nginx.ingress.kubernetes.io/canary-weight` on the canary Ingress (named explicitly, or
`<ingress>-canary` by convention); `traefik` writes a weighted `TraefikService`.

**As built.** The change that matters most is not the annotation, it is that a driver now returns a
`TrafficShift` saying **whether the weight was honoured**. Everything that could not carry a real
weight — no controller, no canary Ingress, a patch that failed — falls back to replica scaling,
returns `honored: false`, and says exactly why in the build log and on the timeline. The canary strip
renders an approximation as "2 of 5 instances", never as "40% of traffic": the shipped state where
the UI implied a weight the cluster was not honouring is the thing R3 existed to end.

Canary analysis is **opt-in** (`canary.analysis`); without it a canary behaves exactly as before.
With it, each hold window is judged against `ibrahim-traces` (server spans — a client span is this
service calling something else, and counting those would let a noisy dependency fail our canary),
falling back to the shipped `requests`/`errors`/`latency` metric keys. Absolute ceilings and
baseline-relative ceilings both apply: a service already sitting at 4% errors should not sail through
a 5% bar while doubling to 8%. A baseline too thin to compare against is skipped, not failed — a
service deployed for the first time has no history, and that is not a regression.

`inconclusive` is a first-class outcome. Below `minSamples` the step **holds** at its current weight
for up to `maxExtraHoldMinutes`, and only then does `onInconclusive` decide — defaulting to `fail`,
because a release nobody could verify must not ship on the grounds that nothing objected. A genuinely
low-traffic service opts out deliberately with `onInconclusive: 'promote'` or `minSamples: 0`. A
failed analysis finishes the deployment `unhealthy`, which is the existing auto-rollback path, so
§27's "roll back on being wrong, not only on being down" needed no second rollback mechanism.

The canary loop also now sleeps out the hold when there is **no** health check configured; it
previously fell straight through, which would have had analysis judge a window that never happened.

---

### R4 — More deployment targets — **SHIPPED**

`ssh` is the non-Kubernetes target family. It must be explicit in the product model, not hidden as
"the advanced way to deploy." A VM target should choose one runtime mode:

| Runtime | Meaning | Default? |
|---|---|---|
| `docker` | Pull/run the immutable release image on the VM; blue/green by starting old/new containers on different ports, health-checking, then switching traffic. | **Yes** |
| `systemd` | Upload/extract a release artifact into `/opt/apps/<app>/releases/<release_id>`, update a `current` symlink, and restart a service. | Optional |
| `static` | Upload built files and serve them directly from Nginx/Caddy/object storage. | Optional |

Docker is the recommended VM path because it preserves the release model, rollback and isolation
without requiring a cluster. `systemd` and `static` are supported escape hatches for apps that
cannot or should not run in containers.

`vercel`, `railway` and `docker_swarm` are `stubDriver()` throwing `"not implemented yet"`. Each is a
self-contained implementation of the same `DeployDriver` interface — `test`, `deploy`,
`setTrafficWeight`, `promote` — with no shared risk, so they can land one at a time in any order.

Vercel and Railway both have immutable-deployment models that map cleanly onto `releases`: their
"deployment id" is the release's `imageRef` equivalent, and promotion is an alias switch, which is
exactly `promote()`.

**Acceptance:** each driver's `test()` returns a real connectivity verdict, and a deploy through it
produces the same timeline events as the k8s driver.

Additional SSH acceptance:
- Creating a target can select `config.runtime: 'docker' | 'systemd' | 'static'`; omitted runtime
  defaults to `docker`.
- `docker` deploy starts the new release beside the old one, runs the configured health check, then
  switches traffic through the configured proxy/ALB/direct port strategy before stopping the old
  release.
- `systemd` deploy records the exact release path and can roll back by restoring the previous
  symlink/service version without rebuilding.
- The app creation wizard lets the user choose **Kubernetes** or **VM / bare metal** before showing
  cluster-only fields like namespace, ingress or canary annotations.

**Migration:** none.

---

### R5 — Beginner surface (§9, §38, §14 applied) — **SHIPPED**

**Backend**
- `POST /applications/detect/pipeline` — hand the detection result to the workspace model via
  `runOneShotJson` and get back a pipeline definition, validated with the shipped
  `normalizePipelineDef` before it is ever shown. The model proposes; the schema decides. Falls back
  to the deterministic template when no model is configured or the kill switch is on.
- Nothing new for auth, audit or governance — it rides the assistant's.

**Frontend**
- "What are you deploying?" step at the top of `/apps/new` — Web · API · Static · Worker · Docker ·
  Kubernetes — used to bias detection and pick the starting template.
- The generated pipeline is shown as a **diff against the template** before it is accepted, reusing
  `diffPipelines`, so nobody accepts a model's graph sight-unseen.
- Advanced disclosure applied consistently across the app tabs that lack it.

**Acceptance**
- A Spring Boot repo yields a proposal containing compile → JUnit → `test-report` → docker build →
  scan → staging → `http-test` → approval → production.
- With the assistant disabled, the wizard still completes using templates, and says which path it took.
- A model proposal that fails `validateDag` is rejected with the reason, never partially applied.

**Migration:** none.

**As built.** The §9 picker turned out to be already there — the wizard has opened on "What are you
deploying?" since A1. What it did not do was *use* the answer, so it now does two things: it rides
along on `POST /applications/detect` as a **tie-break** (`+5` against rule weights that sit 10 apart,
so evidence still decides and only a genuine tie moves), and it picks the starting template through
`recommendTemplate()` — which is mostly a question about whether a test suite was detected, because
that is the real difference between Simple and Automatic.

`POST /applications/detect/pipeline` is one endpoint doing three jobs, deliberately: preview from a
detection (before the application exists), preview against a real app, and **apply a definition the
caller has already been shown**. That last mode is why the wizard can show a diff before Create and
still promise that what ships is what was on screen — the reviewed definition is sent back and
re-pinned, never re-generated, so a second model call cannot quietly answer differently.

The safety is not the prompt, it is `enforcePipelineInvariants()`, which runs on **every** proposal
including the reviewed one. It re-pins what a model has no business choosing — the registry
reference (a proposal naming `docker.io/someone/else` would publish the build somewhere the deploy
target cannot pull from), the deploy environment, the trigger branches, and the runner image
(restricted to the known aliases, so `runsOn` cannot become "pull and execute this stranger's
image"). It drops steps that are not builtins after mapping the GH spellings a model reaches for
(`actions/checkout@v4` → `checkout`), strips `always`/`continueOnError` off shipping steps, and drops
an `http-test` unless the SERVER already knows a verified URL for that environment — §19's probe
reaches the network, and a base URL a model wrote down is exactly the input that must not reach it.
A job that loses all its steps is removed along with the `needs` pointing at it, and a proposal that
ends up empty is rejected whole. Then the shipped `normalizePipelineDef` (zod + `validateDag`)
decides, as it does for a hand-drawn graph.

The model call is `runOneShotJson`, so there is no second kill switch, credential or audit surface —
and every way it can fail (assistant disabled, no chat-capable model, unparseable answer, a proposal
the schema rejected) lands in the same place: the deterministic template, with `source: 'template'`
and a `fallbackReason` the wizard prints. The acceptance criterion that the wizard completes with
the assistant off is a test, not an intention.

Applying does **not** go through `saveDefinition`. That function refuses to overwrite a `yaml`
source, which is right for protecting a committed file from the canvas — but a freshly created
application still carries the shipped `yaml` default it has never used, so the wizard's own last
step would have 409'd. `applyGeneratedDefinition()` is the template-switch path instead, and writes
`branchRules` in the same update: a definition installed without them builds on a push and then
deploys nowhere, which provisioning would not fix because it only writes rules beside a definition
it generated itself.

§14 applied: the disclosure pattern is now a component (`components/apps/AdvancedSection.tsx`) rather
than two hand-rolled cards, and the Deployments tab gained one (what the current deployment points
at — deployment, service, release, version, commit, strategy) beside Settings' new asset store.
It was NOT added to tabs with nothing underneath to reveal: a disclosure that opens onto restated
summary text is the mode confusion §2.7 rejected, in a smaller box.

---

### R6 — Next.js immutable deployments (§30) — **SHIPPED**

The image is already immutable; what §30 additionally asks for is that **deployment A's static
assets stay served after deployment B goes live**, so a client holding a stale HTML reference does
not 404 on a hashed chunk.

Approach: publish `_next/static` to the object store under the release id at build time, and serve
`/_next/static/*` from there with the release id resolved per asset, keeping the last N releases'
assets for the retention window.

Worth doing only once R1–R3 are in; it is a real papercut but a narrow one, affecting Next.js apps
during the minutes after a deploy.

**Migration:** none — reuses `releases.artifact_refs` and the shipped storage layer.

**As built.** Three parts, none of which is a table.

A new builtin step, **`publish-static`**, copies a directory out of the job container (the same
`getArchive` + tar walk `test-report` uses) and writes each file as its own object under
`app-static/<projectId>/bundles/<runId>/<path>`, with a manifest beside it and a per-project
`index.json` naming the retained bundles newest-first. Retention prunes by deleting the files a
pruned **manifest** names rather than by listing the bucket — the manifest is the only record of
what was written, so a bundle whose manifest is gone is a bundle we would leak forever. The step
fails rather than publishing a partial or empty bundle: a half-published bundle is worse than none,
because the deploy that follows would serve HTML referencing chunks that are not there.

A public door, **`GET /assets/:projectId/*`**, mounted at the root beside the shared-dashboard
routes. No session: these are files a browser downloads from a public page, and the capability is
the path exactly as it is on the origin the page came from. It resolves through the retained bundles
newest-first — **falling through to an older bundle IS the feature**, since that is a tab still
running the previous release — and answers `immutable` (every bundler that produces these
content-addresses them), plus `x-ibrahim-asset-stale` so a fallback is observable without changing
the bytes. Paths are normalized before they touch an object key: traversal, encoded traversal,
backslashes and null bytes are 404s, not clever key concatenations.

The seam, which is the honest limit: the platform **cannot** point the browser here on the app's
behalf, because `assetPrefix` is baked into the pages at BUILD time by the framework's own config.
So the generated pipeline exports `ASSET_PREFIX`/`NEXT_PUBLIC_ASSET_PREFIX` to the build step and
the Settings tab shows the URL with the one line of `next.config.js` that consumes it. A repo that
never reads it is exactly as it was — this adds a capability, it does not change behavior behind
anyone's back.

`STATIC_ASSET_DIRS` deliberately holds only frameworks whose asset filenames are **content-hashed**
(Next.js `.next/static`, Nuxt `.output/public/_nuxt`). A stack that rewrites `main.js` every build
would make the fallback serve the WRONG file rather than a missing one, which is a worse failure
than the 404 this exists to prevent. The step is also skipped when the repo has a committed
Dockerfile — that build happens inside the image, so the job workspace never holds the assets —
and when there is no CI project, because then there is nowhere to publish to.

---

## 4. Sequencing summary

| Phase | Value | Risk | Migration | Depends on |
|---|---|---|---|---|
| **R1** step control plane | High — daily papercut | Low | none | **shipped** |
| **R2** supply chain | High — §12 + §42 are the biggest named holes | Low | `0043` | **shipped** |
| **R3** traffic + drain | High — completes the zero-downtime claim | **Medium** — needs an ingress/mesh decision for k8s and proxy/ALB behavior for SSH | `0044` | — |
| **R4** more targets | Medium — makes VM/SSH a first-class non-k8s path | Low | none | — |
| **R5** beginner surface | Medium | Low | none | **shipped** |
| **R6** Next.js assets | Low | Low | none | **shipped** |

R1–R6 are all shipped. R1 and R2 were independent; R3's routing decision was settled per target
family (ingress annotations for Kubernetes — §5.1), and R4's SSH runtime choice is first-class in
the target model rather than "the advanced way to deploy".

---

## 5. Open decisions

1. ~~**Weighted routing mechanism.**~~ **Settled in R3: ingress annotations.** Probed per target,
   nginx-ingress and Traefik implemented, and every fallback path reports `honored: false` so the UI
   never implies a weight the cluster is not honouring.
   For SSH targets, choose the equivalent traffic switch: local Nginx/Caddy/Traefik, AWS ALB target
   groups, or blue/green port switching without weighted canary.
2. ~~**Scanner distribution.**~~ **Settled in R2:** a pinned Trivy image, pulled once per host and
   kept warm by the image cache, with the vulnerability DB on a named docker volume.
3. ~~**Signing key custody.**~~ **Settled in R2:** a workspace-scoped cosign key in the vault, set at
   `/settings` → Signing. Keyless/OIDC would need an external identity we do not have.
4. **Retention for `scan_runs` / `artifacts` (open).** `test_runs` still has none either — a shared
   sweep for all three is better than three policies, and none of the three has one yet.
