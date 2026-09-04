# PLAN_5 — Implementation Plan (Kubernetes Management Platform)

> **Source of vision:** [PLAN_5.md](./PLAN_5.md)
> **Backend:** `../../backend-service/ibrahim-service` — spec `Backend.md`, plans `PLAN.md` + `plans/00..17`, API `API_IBRAHIM.md`
> **Related:** [PLAN_2_IMPLT.md](./PLAN_2_IMPLT.md) (agent/actuation), [PLAN_4](./PLAN_4.md) (API portal), [PLAN_6_IMPLT.md](./PLAN_6_IMPLT.md) (application platform)
> **Status:** **K0, K1, K2 and K3 shipped** (backend module `src/modules/k8s/`, migrations `0013_magenta_shriek` + `0014_hot_cloak`, frontend `/kubernetes`). K4–K8 open.
> **Scope removed:** K8's developer portal is **superseded by PLAN_6** A0–A5 — same product, same user, aimed at the same person who does not know kubectl. **K9 (AI copilot) is removed from this plan**; a single unified assistant is parked in [MULTI_TENANT.md §5](./MULTI_TENANT.md) rather than being built twice. **K6's team/persona layer is removed** — the workspace role plus K2's shipped per-user bindings are the whole access model.
> K1 shipped poll-first per §8 — the informer/watch path is deliberately not built yet.
> K2's kubectl session is a server-side command interpreter, not a kubectl binary: every command re-enters the RBAC gate and the operations log, which a real kubectl would bypass.
> K3 added **no tables and no migration** — fleet, search and compare are queries over K0/K1's own tables, and the alert checks are new rule *kinds* in the existing alerts engine.

---

## 0. Ground rule — additive only

Everything below is **new tables, new module, new routes, new pages**. No existing table is altered,
no existing route changes shape, no existing page is rewritten. Concretely:

| Rule | Meaning |
|---|---|
| **No ALTER on shipped tables** | `deploy_targets`, `services_deploy`, `infra_nodes`, `alerts_*`, `workflows_*` keep their columns. New FKs point *from* new tables *to* old ones, never the reverse. |
| **`/infra/k8s/*` stays alive** | The four existing read routes keep working forever. New surface is `/k8s/*`. Existing ones become thin delegates in K1, never deleted. |
| **`src/modules/infra/k8s.ts` stays** | 93 lines, 4 functions. K1 re-exports them from the new module rather than moving them. |
| **`kubernetes` deploy driver untouched** | [`deployments/drivers.ts:140`](../../backend-service/ibrahim-service/src/modules/deployments/drivers.ts) keeps owning deploy/promote/rollback. The K8s module never deploys an app — it *reads* what the driver produced and *operates* on live objects. |
| **Route registry is append-only** | One entry `k8sRoutes` appended to `apiModules` in [`src/modules/index.ts`](../../backend-service/ibrahim-service/src/modules/index.ts). |
| **Frontend adds a nav section** | New `Kubernetes` section in `NAV_SECTIONS`. `/infrastructure` and `/deployments` pages unchanged; they gain deep links only. |
| **Secrets reuse the vault** | `owner_type` is a `text` column, not a pg enum — adding `'cluster'` to `SecretOwnerType` is a TypeScript-only change, zero migration. |

If a phase below cannot be built without breaking one of these, the phase is wrong — split it.

---

## 1. Where we already are

Measured against PLAN_5, not against ambition.

| PLAN_5 § | Today | Location |
|---|---|---|
| §7 Workloads | Read-only: namespaces, pods, deployments, events. Nothing else. | `infra/k8s.ts` (93 LOC), `GET /infra/k8s/:targetId/*` |
| §8 Deploy | `kubernetes` driver — image patch or raw manifest apply, promote, rollback | `deployments/drivers.ts`, `POST /deployments/:id/rollback` |
| §2 Cluster list | EKS + DOKS discovered as **read-only cloud inventory** (version, node pools, endpoint) | `cloud-accounts/aws-deep.ts:565`, `digitalocean-deep.ts:568` |
| §10 Monitoring | Metrics/logs/alerts exist but key on infra node / monitored service, not cluster→ns→pod | `observe/`, ES metric datastream, `alerts/evaluator.ts` |
| §18 Audit | `audit_logs` table + `writeAudit()` used across modules | `lib/audit.ts`, `db/schema/auth.ts:82` |
| §23 Alerts | Generic rule engine, for-duration, escalation | `alerts/evaluator.ts` |
| §27 Workflows | Real engine (isolated-vm sandbox, BullMQ scheduler) | `workflows/` — but the `k8s` action **throws** `action_not_implemented` at `actions.ts:180` |
| §20 Cost | Node hourly rate × uptime from ES. No namespace/workload/team split. | `infra/service.ts:223` `estimateCost` |
| §12 RBAC | `workspace_role` enum: owner/admin/editor/viewer | `db/schema/auth.ts:11` |
| §16 Secrets | Vault (AES + key versions) for connector creds | `lib/vault.ts` |
| §17 Access | Browser terminal — agent pty + SSH bridge. No kubectl, no pod exec. | `infra/terminal.ts` |
| §3,4,5,6,9,11,13,14,15,19,21,22,24,25,26 | **Nothing** | — |

**Structural gap:** there is no cluster entity. K8s access piggybacks a `deploy_targets` row's
kubeconfig. Fleet, blueprints, policy, upgrades and per-namespace cost all need a first-class
`clusters` table before any of them can be built. That is K0, and it is the only hard prerequisite.

---

## 2. Module layout

One new backend module. One new frontend route tree. One new schema file.

```
backend-service/ibrahim-service/src/
  db/schema/k8s.ts                 NEW — every table in this plan
  modules/k8s/
    routes.ts                      REST surface, /k8s/*
    schemas.ts                     zod
    service.ts                     cluster CRUD, adoption, health rollup
    client.ts                      KubeConfig cache + typed api factories (wraps infra/k8s.ts)
    reader.ts                      generic list/get for every kind (K1)
    watch.ts                       informer → Redis cache → SSE fan-out (K1)
    ops.ts                         restart/scale/rollout/delete/cordon/drain (K2)
    exec.ts                        pod exec + kubectl session over WS (K2)
    helm.ts                        Helm SDK-equivalent via manifest render (K4)
    blueprint.ts                   desired state, drift diff, reconcile (K4)
    gitops.ts                      repo sync loop (K5)
    policy.ts                      Kyverno install + violation ingest (K6)
    cost.ts                        namespace/workload cost allocation (K7)
    lifecycle.ts                   provision/upgrade/TTL via workflow engine (K8)
    scheduling.ts                  BullMQ jobs (sync, drift, cost roll-up, TTL sweep)

website/ibrahim/
  app/kubernetes/
    page.tsx                       Fleet dashboard
    clusters/[id]/page.tsx         Cluster detail (tabs: overview/workloads/nodes/events/cost/policy)
    workloads/[...]/page.tsx       Workload drill-down
    addons/page.tsx                Catalog + blueprints
    policies/page.tsx              Policy + network policy
    cost/page.tsx                  FinOps
                                   (no portal/ — PLAN_6's /apps is the self-service surface)
  components/k8s/                  Feature components
  hooks/api/useK8s.ts              One hook module
  lib/api/endpoints/k8s.ts         Typed endpoints
```

---

## 3. Data model

All in `db/schema/k8s.ts`, all in the `ibrahim` pg schema, all following the shipped conventions
(`id()` uuid v7, `createdAt()`, `updatedAt()`, workspace-scoped index, jsonb for shapes validated by
zod at the route layer, secret material in the vault).

| Table | Phase | Purpose |
|---|---|---|
| `k8s_clusters` | K0 | The missing entity. `workspaceId`, `name`, `provider` (aws/gcp/azure/do/onprem/other), `region`, `distribution` (eks/gke/aks/doks/rke2/k3s/openshift/vanilla), `version`, `status`, `connection` jsonb (auth mode, server URL, insecure flag), `deployTargetId` (nullable — adoption link), `cloudResourceId` (nullable — link to the inventory row), `labels` jsonb, `lastSeenAt`, `lastError` |
| `k8s_cluster_health` | K0 | Rolling snapshot: node counts, pod counts, ready/notready, version skew, `checkedAt` |
| `k8s_resource_cache` | K1 | Denormalized object index for cross-cluster search: `clusterId`, `kind`, `namespace`, `name`, `uid`, `resourceVersion`, `status`, `summary` jsonb, `seenAt`. Not the source of truth — the API server is. Refreshed by watch/poll. |
| `k8s_operations` | K2 | Every mutating verb: who, cluster, kind/ns/name, verb, params, result, duration. Mirrors `infra_commands` in spirit. Feeds §18 audit UI. |
| `k8s_role_bindings` | K2 | Additive RBAC: `workspaceId`, `subject` (user or team), `clusterId` (nullable = all), `namespacePattern`, `verbs` text[]. Enforced *on top of* the existing workspace role, never instead of it. Owners/admins pass without a binding; everyone else is deny-by-default. |
| `k8s_addons` | K4 | Catalog entry: name, category, chart repo/name/version, default values, provider |
| `k8s_addon_installs` | K4 | Installed instance: cluster, namespace, addon, values jsonb, revision, status |
| `k8s_blueprints` | K4 | Desired state: addon set + policy set + monitoring/backup flags, `version` |
| `k8s_blueprint_bindings` | K4 | Blueprint ↔ cluster, with `syncMode` (report / reconcile) |
| `k8s_drift_findings` | K4 | Expected vs actual, `resolvedAt`, `reconciledBy` |
| `k8s_gitops_repos` | K5 | Repo, branch, path, cluster, target namespace, sync mode, last commit, sync status |
| `k8s_gitops_syncs` | K5 | Per-run log: commit, applied/pruned counts, errors |
| `k8s_policies` | K6 | Policy definition (kyverno yaml or a builder-generated shape), scope, enforcement (audit/enforce) |
| `k8s_policy_violations` | K6 | Cluster, resource, policy, message, `firstSeen`/`lastSeen` |
| `k8s_network_policies` | K6 | Visual-editor model → generated NetworkPolicy manifest |
| `k8s_secret_syncs` | K6 | External source (vault/asm/akv/gsm) → cluster/namespace/secret mapping |
| `k8s_access_grants` | K6 | JIT kubectl: user, cluster, role, expiry, issued token id, revocation |
| `k8s_cost_samples` | K7 | Hourly: cluster, namespace, workload, cpuCoreHours, memGbHours, storageGbHours, allocatedUsd |
| `k8s_cost_rates` | K7 | Per cluster/nodepool $/core-hour, $/GB-hour, $/GB-month, currency |
| `k8s_rightsizing` | K7 | Workload, current req/lim, observed p95, recommendation, estimated saving, `appliedAt` |
| `k8s_schedules` | K7 | TTL + scale-down/up windows, target (cluster or namespace), cron, action |
| `k8s_cluster_templates` | K8 | Provisioning template: provider, version, node pools, CNI, addons, guardrails |
| `k8s_provision_runs` | K8 | Lifecycle job: template, params, workflow run id, state, outputs |
| `k8s_upgrade_plans` | K8 | Target version, scope, precheck results, dry-run result, progress, postcheck results |
| `k8s_environments` | K8 | Namespace-as-a-Service request: team, quota, TTL, generated resource refs |

**Migration discipline:** one drizzle migration per phase, appended after `0012_*`. Never edit an
existing migration. Each phase's tables are self-contained so a phase can ship without the next.

---

## 4. Phases

Ordered so each ships standalone and each leaves the product usable. Phase names map to PLAN_5 §28
phases, but split finer.

### K0 — Cluster registry + adoption *(prerequisite, ~1 wave)*

**Goal:** a cluster becomes a thing you can name, without breaking anything that references a deploy target.

- `k8s_clusters` + `k8s_cluster_health`.
- Connect flows, all three additive:
  1. **Adopt existing** — every `deploy_targets` row with `type='kubernetes'` is offered as a
     one-click import. The created cluster keeps `deployTargetId` set and **reads the same vault
     kubeconfig via the target's owner id**. Nothing is copied, nothing is moved. The deploy driver
     keeps working unchanged.
  2. **Paste kubeconfig** — new cluster, `owner_type='cluster'` in the vault.
  3. **Import from cloud inventory** — an EKS/DOKS row already discovered by `cloud-accounts` becomes
     a cluster; credentials derive from the cloud account (EKS token via existing
     `aws-sigv4.eksK8sToken`), so no second secret.
- `client.ts` — `KubeConfig` factory keyed by cluster id with a short-lived cache, resolving both
  vault-kubeconfig and cloud-derived-token paths. `infra/k8s.ts` gains no code; the new client
  duplicates ~15 lines of setup and that duplication is deliberate (isolation over reuse here).
- Health probe job (BullMQ, 60 s): `/version`, node list, pod count, component health → `k8s_cluster_health`.
- Routes: `GET/POST/PATCH/DELETE /k8s/clusters`, `POST /k8s/clusters/:id/test`, `GET /k8s/clusters/:id/health`.
- Frontend: `/kubernetes` list page + connect dialog. New nav section.

**Non-disruption check:** existing `/infra/k8s/:targetId/*` calls still resolve by target id and are
untouched. `/infrastructure` page unchanged.

**Done when:** a workspace can register N clusters, sees health per cluster, and every previously
working deploy still deploys.

---

### K1 — Full read model *(PLAN_5 §7, §10 · Phase 1)*

**Goal:** the drill-down PLAN_5 §10 describes — cluster → namespace → workload → pod → container.

- `reader.ts`: generic typed list/get across `CoreV1`, `AppsV1`, `BatchV1`, `NetworkingV1`,
  `StorageV1`, `AutoscalingV2`, `PolicyV1`, plus dynamic CRD listing.
  Kinds added: nodes, services, ingress, statefulsets, daemonsets, jobs, cronjobs, configmaps,
  secrets (metadata only, values masked), PVC/PV, HPA, PDB, replicasets, CRDs.
- Pod logs (stream + previous container), pod/container metrics via `metrics.k8s.io` when the metrics
  server is present, degraded gracefully when it is not.
- Events per object, health rollup (readiness/liveness/startup), restart counts, owner-ref chain
  so a pod links back to its Deployment.
- `watch.ts`: per-cluster informer for the hot kinds → Redis cache → SSE via the **existing** realtime
  ticket mechanism (`POST /realtime/ticket`, channel `k8s:cluster:<id>`). Falls back to polling when
  watch is unavailable.
- `k8s_resource_cache` populated from the informer — enables one cross-cluster search box later.
- **Delegation:** `infra/k8s.ts`'s four functions get re-exported from `modules/k8s/reader.ts`; the
  old routes are left calling the old functions. No behavioral change, no deletion.
- Frontend: cluster detail tabs (Overview / Workloads / Nodes / Namespaces / Events / Storage /
  Network), workload detail with pods, logs viewer reusing the existing log-stream component.

**Done when:** an engineer can debug a crashlooping pod end-to-end without leaving the UI.

---

### K2 — Operations verbs + kubectl *(PLAN_5 §8 partial, §17 · Phase 2)*

**Goal:** act, safely and audited.

- `ops.ts` verbs: restart deployment/statefulset/daemonset, scale, rollout status, rollout undo,
  delete pod, cordon, uncordon, drain, trigger cronjob, edit configmap, delete resource.
- Every verb writes `k8s_operations` **and** calls the existing `writeAudit()` — so operations show
  up in the audit trail already shipped, no separate audit system.
- `k8s_role_bindings` gate: verb allowed only if workspace role passes **and** a binding matches
  cluster + namespace + verb. Default binding created at K0 adoption grants owners/admins everything,
  so nothing that worked before stops working.
- Pod `exec` and a browser **kubectl session** over WS, modelled on the shipped
  `infra/terminal.ts` (ticketed, expiry-bounded, transcript to S3 when configured). Reuses that
  file's session/transcript helpers; does not modify it.
- **Wire the dead workflow action:** `workflows/actions.ts:180` currently throws. Replace the throw
  with a delegate into `ops.ts`. This is the one edit to an existing file in this plan, and it turns
  an error path into a working path — no caller behaviour regresses.
- Frontend: action buttons with confirm dialogs on workload/pod views, terminal tab on cluster detail.

**Done when:** restart/scale/rollback/exec all work from the UI, every one of them audited.

---

### K3 — Fleet *(PLAN_5 §25 · Phase 3)* — **shipped**

- Fleet dashboard: cluster counts by health, version distribution, policy compliance rollup,
  agent/connection status — reading `k8s_cluster_health` + `k8s_resource_cache`, no new k8s calls.
- Cross-cluster resource search (kind/name/namespace/label) served from the cache table.
- Cluster comparison view (versions, addons, node pools, resource totals).
- Bulk selector primitive: "apply X to these N clusters" — a UI + a fan-out helper that later phases
  (addons, blueprints, upgrades, policies) all reuse. Build it once here.
- **K8s-native alert rule types** added to the existing alerts module as new rule kinds — crashloop,
  replicas unavailable, node not ready, PVC full, cert expiry, pod restart rate, version EOL. These
  are new rows in the existing rule table shape, not a new engine.

**Done when:** 100+ clusters render on one screen and a bulk action can target a filtered subset.

**What shipped** — backend `modules/k8s/fleet.ts` + `modules/k8s/alerts.ts`, routes `GET /k8s/fleet`,
`GET /k8s/search`, `GET /k8s/compare`, `POST /k8s/fleet/bulk`; frontend `/kubernetes` (rebuilt as the
fleet dashboard), `/kubernetes/search`, `/kubernetes/compare`, `components/k8s/BulkActionBar.tsx`,
`components/k8s/K8sAlertRules.tsx`. `persistentvolumeclaims` joined `K8S_CACHED_KINDS` so storage is
searchable and alertable.

Decisions worth carrying forward:

| Point | Call |
|---|---|
| **No API-server calls anywhere in the fleet layer** | Every number reads the cached tables. This is what makes the page O(1) in cluster count — and it is why freshness (`seenAt`, `checkedAt`, a stale-cluster banner) is surfaced rather than assumed. |
| **`fanOutClusters` is the reusable primitive** | Bounded concurrency (5), per-cluster outcomes instead of exceptions. K4 addon installs, K6 policy pushes and K8 upgrades are this function with a different callback — do not write a second fan-out. |
| **`maxClusters` is a blast-radius assertion, not a rate limit** | A filter that grew between preview and click fails with `bulk_too_broad` instead of acting on clusters nobody looked at. `dryRun` resolves the selection without acting. |
| **Bulk re-enters the K2 gate per cluster** | A bulk `op` is the same RBAC check applied N times; a refused cluster is one failed row, not a failed request. |
| **Policy compliance rollup deferred** | There are no policies until K6. The dashboard shows what exists (health, versions, providers, connection modes, cache coverage, unhealthy objects) rather than a hardcoded-green compliance tile. |
| **Alert checks renamed to what they measure** | `pod-restarts` counts *cumulative* restarts, not a rate — the cache holds one sample, not a series. `pvc-unbound` is not "PVC full": fill level needs kubelet volume stats the platform does not collect (revisit with K7's metrics work). `version-below` is the EOL check as a version *floor*, since a hardcoded EOL calendar goes stale. |
| **Stale ≠ healthy** | A cluster whose snapshot is older than 3× its interval is excluded from the object checks (`cluster-unreachable` is what catches it), and a check with nothing fresh throws so the evaluator records an eval error instead of a reassuring zero. |
| **`cert-expiry` is the one live read** | cert-manager `Certificates` are not a cached kind, and the alternative — parsing `kubernetes.io/tls` secret bodies — would pull private key material through the platform to answer a question about a date. |

---

### K4 — Add-ons, blueprints, drift *(PLAN_5 §5, §6 · Phase 4)*

- `k8s_addons` catalog seeded with the PLAN_5 §6 list (Prometheus, Grafana, Loki, OTel, NGINX,
  Traefik, Cilium, Calico, cert-manager, External Secrets, Falco, Longhorn, CSI drivers, ExternalDNS,
  metrics-server, cluster-autoscaler, Velero).
- Helm handling: render chart → manifests server-side, then apply through the same server-side-apply
  path the deploy driver already uses. Avoids embedding a Helm binary. Revision history in
  `k8s_addon_installs`.
- Install fan-out via the K3 bulk selector.
- `k8s_blueprints` = desired addon set + policy set + flags. Bound to clusters with
  `syncMode: report | reconcile`.
- Drift detection job: compare live state vs blueprint every 15 min → `k8s_drift_findings`.
  `report` mode only records; `reconcile` mode re-applies. Reconcile is a workflow run so it inherits
  approvals, logs and rollback from the existing engine.
- Frontend: `/kubernetes/addons` catalog + blueprint editor + drift list with a Reconcile button.

**Done when:** one blueprint applies to N clusters and manual deletion of Prometheus shows as drift.

---

### K5 — GitOps *(PLAN_5 §9)*

- `k8s_gitops_repos` reusing the **existing** git credential/connection code in `pipelines/git-routes.ts`
  rather than a new provider integration.
- Sync loop (BullMQ, configurable interval + webhook trigger): fetch → render (plain manifests,
  kustomize, or helm values) → diff → apply/prune → `k8s_gitops_syncs`.
- Sync status, last commit, drift-from-git surfaced next to K4 drift (same UI component, different source).
- Manual sync + pause per repo.

**Done when:** a commit to `main` lands in the cluster and the UI shows Synced + commit sha.

---

### K6 — Governance *(PLAN_5 §12–§18 · Phase 5)*

- **Policy:** install Kyverno as a managed addon (K4 gives this free), ship a policy library
  (no-privileged, require-limits, approved-registries, min-replicas, no-hostpath/hostnetwork/hostpid),
  a form-based builder that emits Kyverno YAML, and violation ingest → `k8s_policy_violations`.
  Enforcement mode per policy (audit vs enforce).
- **Network policy:** visual editor (allow-list graph) → generated NetworkPolicy. Renders current
  policies as a graph too, so it reads as well as writes.
- ~~**RBAC/teams**~~ — **removed.** No `teams` table, no hierarchy, no personas. Access control is the
  workspace role plus K2's **already-shipped** `k8s_role_bindings`, whose `subjectType` stays `user`
  only — the column reserved `'team'` and that value is now unused. Nothing shipped changes; what is
  dropped is the unbuilt team layer on top.
- **Secrets:** `k8s_secret_syncs` — vault/ASM/AKV/GSM → cluster secret, or generate ExternalSecret CRs
  when External Secrets Operator is installed. Values never returned to the browser (existing vault rule).
- **JIT kubectl (§17):** `k8s_access_grants` — request → approve → time-boxed credential bound to a
  generated k8s Role/RoleBinding, auto-revoked at expiry. Every command already audited by K2.
- **Audit UI (§18):** a filtered view over `audit_logs` + `k8s_operations` with the PLAN_5 filter set
  (user, team, cluster, namespace, resource, action, IP, time). New page, existing table.
  **This is the product's only audit page** (§10) — PLAN_6 deploys, rollbacks and auto-fixes already
  write `audit_logs`, so they appear here behind a source filter rather than in a second page.

**Done when:** a policy blocks a privileged pod on every bound cluster, and every k8s operation is
visible in one audit view. (The "developer persona" outcome now comes from K2's shipped per-user
bindings, not from a team layer.)

---

### K7 — FinOps *(PLAN_5 §20–§22 · Phase 6)*

- `k8s_cost_samples` hourly job: usage from metrics + requests, allocated against
  `k8s_cost_rates` (rate resolved from cloud inventory node types where known, manual override
  otherwise). Cost split by cluster → namespace → workload → team via label mapping.
- Showback/chargeback reports, month-to-date, forecast, currency configurable (RM in the PLAN_5 mocks).
- **`GET /infra/cost` is not changed.** Node-level cost stays exactly as is; `/k8s/cost` is a
  separate surface. The overview page may later show both.
- `k8s_rightsizing`: p95 usage vs requests over a window → recommendation + estimated saving, plus
  idle workload / unused PVC / idle LB detection. Apply = a K2 op, so it is audited and reversible.
- `k8s_schedules`: TTL destroy and scale-down/up windows for non-production namespaces/clusters,
  executed by the workflow engine.
- Frontend: `/kubernetes/cost` with cluster/team/namespace/workload breakdowns and an
  Optimization Opportunities list.

**Done when:** monthly spend is attributable to a team and at least one rightsizing recommendation
can be applied in one click.

---

### K8 — Lifecycle, templates, self-service *(PLAN_5 §3, §4, §13, §24, §26)*

Heaviest phase, deliberately last of the non-AI work — it is the only one that provisions
infrastructure rather than managing what exists.

- `k8s_cluster_templates` — provider, version, node pools, CNI, addon set, guardrails
  (min nodes, private networking, encryption, approved registries, required NetworkPolicy).
- **Provisioning** as a workflow definition per provider, executed by the shipped engine —
  no new orchestrator. Order: DOKS first (simplest API, already have the deep-scan client), then EKS,
  then GKE/AKS, then RKE2/K3s via the PLAN_2 agent. On success the run registers a `k8s_clusters` row
  and applies the template's blueprint.
- **Upgrades (§24):** `k8s_upgrade_plans` — prechecks (API deprecations, node health, PDB validity,
  disk, capacity), dry run, staged execution with progress, postchecks. Fleet-scoped via the K3 bulk
  selector.
- **Namespace-as-a-Service (§13):** `k8s_environments` — request form (team, CPU, memory, storage,
  TTL, environment) generates Namespace + ResourceQuota + LimitRange + NetworkPolicy + RoleBinding +
  secrets + monitoring wiring in one workflow. This is the piece PLAN_6 can sit on: a PLAN_6
  environment that targets a cluster is materialized by this workflow.
- ~~**Developer portal (§26)**~~ — **removed. Superseded by [PLAN_6](./PLAN_6_IMPLT.md) A0–A5.**
  `/kubernetes/portal` and PLAN_6's `/apps` were the same product for the same person (a developer
  with no kubectl knowledge, creating an app from a form, deploying through the existing deployments
  module). Building both means two app-creation flows against one deploy engine. PLAN_5 §8's
  "generate Deployment + Service + Ingress + ConfigMap + HPA from a form" is delivered by PLAN_6
  A2 `provision.ts` + A5 `scaling.ts` instead.

**Done when:** a team gets a namespace with quota, network policy and monitoring from a form, and a
cluster can be provisioned and upgraded without kubectl.

---

### ~~K9 — AI copilot~~ — **removed from this plan**

PLAN_5 K9 and PLAN_6 A9 were the same build: a context assembler over deployment history, logs,
events, metrics and alerts, plus typed actions behind a confirmation gate. Two of them means two
session tables, two context assemblers, and — the real risk — **two action-authorization paths that
will drift**, one of them permissive.

Both are removed. One unified assistant, scoped by lens rather than by module, is specified in
[MULTI_TENANT.md §5](./MULTI_TENANT.md). PLAN_5 §11's cluster-scoped questions are one lens of it;
PLAN_6 §23's app-scoped questions are the other.

---

## 5. Sequencing and dependencies

```
K0 ─┬─ K1 ─┬─ K2 ─┬─ K3 ─┬─ K4 ─┬─ K5
    │      │      │      │      └─ K6 ── K8
    │      │      │      └────────────── K7
```

- K0 blocks everything.
- K1 and K2 are the only phases that must ship together to be useful; K1 alone is still a real
  product improvement (better than today's four endpoints).
- K3 is cheap once K1's cache exists and unblocks all fan-out work.
- K5, K6, K7 are independent of each other after K4.
- K8 is the last phase and the only separable business (provisioning ≠ managing).
- **PLAN_6 consumes K1, K2 and K3 only** — pod metrics/events/logs, `restart` + `scale`, and the
  fleet rollup. All three shipped. Its one open dependency is cert-manager from K4.

---

## 6. What each phase adds to the API surface

New prefix `/k8s`. Nothing under `/infra`, `/deployments`, `/alerts` changes.

| Phase | Routes |
|---|---|
| K0 | `/k8s/clusters` CRUD · `/k8s/clusters/:id/test` · `/health` · `/adopt` |
| K1 | `/k8s/clusters/:id/resources/:kind` · `/:kind/:ns/:name` · `/logs` · `/metrics` · `/events` · SSE `k8s:cluster:<id>` |
| K2 | `POST /k8s/clusters/:id/ops/*` · `/exec` (WS) · `/kubectl` (WS) · `/k8s/operations` · `/k8s/rbac/bindings` |
| K3 | `/k8s/fleet` · `/k8s/search` · `/k8s/compare` |
| K4 | `/k8s/addons` · `/k8s/installs` · `/k8s/blueprints` · `/k8s/drift` |
| K5 | `/k8s/gitops/repos` · `/syncs` · `/sync` |
| K6 | `/k8s/policies` · `/violations` · `/network-policies` · `/teams` · `/secret-syncs` · `/access-grants` · `/audit` |
| K7 | `/k8s/cost` · `/cost/rates` · `/rightsizing` · `/schedules` |
| K8 | `/k8s/templates` · `/provision` · `/upgrades` · `/environments` |

---

## 7. Frontend integration points

| Existing surface | Change | Risk |
|---|---|---|
| `components/layout/Sidebar.tsx` | Append a `Kubernetes` section to `NAV_SECTIONS` | None — array append |
| `app/infrastructure/page.tsx` | Add a "View in Kubernetes" link on k8s targets | Cosmetic |
| `app/deployments/page.tsx` | Link a deployment to its live workload | Cosmetic |
| `app/observe/[id]` | Optional cluster/workload correlation panel (K1+) | Optional, additive |
| `app/alerts` | New rule types appear in the existing picker | Data-driven |
| `hooks/api/queryKeys.ts` | New key factories, append-only | None |
| `lib/api/endpoints/index` | Export `k8s` alongside existing domains | None |

Reused as-is, not rebuilt: the log stream component, terminal component, React Flow canvas (network
policy + topology graphs), Recharts wrappers, right-panel drawer, table/badge/empty-state conventions.

---

## 8. Risks and calls to make

| Risk | Call |
|---|---|
| **Watch at fleet scale** — informers on 100+ clusters from one process will exhaust memory | K1 ships poll-first with watch behind a per-cluster flag. Move to a dedicated worker process before 50 clusters. |
| **Metrics volume** — pod-level metrics dwarf node metrics; ES datastream already flagged as ~50-node ceiling in PLAN_2 | K1 stores no pod metrics; it proxies `metrics.k8s.io` live. Persisted cost samples (K7) are hourly aggregates only. Revisit VictoriaMetrics per PLAN_2 §1.5 before K7. |
| **Credential blast radius** — one kubeconfig per cluster with cluster-admin | K0 documents least-privilege ServiceAccount manifests per phase; K6's JIT grants become the recommended path. |
| **Helm without a Helm binary** | Render-then-apply covers ~90% of charts. Charts with hooks/tests degrade. Accept for K4; revisit if a real chart breaks. |
| **Provisioning is a different business** than managing | K8 is genuinely separable. If it slips, K0–K7 is still a complete product. |
| **Self-service was in two plans** | Resolved: PLAN_6 owns the beginner-facing app surface, PLAN_5 owns cluster operations. K8 keeps NaaS (it materializes a PLAN_6 environment on a cluster) and drops the portal. |
| **Cost accuracy** | Allocated-cost model (requests-based) is defensible and simple. Do not claim billing accuracy; label the numbers "estimated". |
| **Cluster entity vs deploy target** — two things that both mean "a cluster" | K0's `deployTargetId` link keeps them reconciled. Long term, deploy targets reference clusters; that migration is deliberately **not** in this plan. |

---

## 9. Not in this plan

- Rewriting `infra/k8s.ts` or the deploy driver.
- Changing `workspace_role` or the auth module.
- Moving cost estimation off `/infra/cost`.
- Replacing the ES metric store (tracked in PLAN_2 §1.5).
- A separate repo. Everything is monolith-first, consistent with PLAN_2 §1.1.
- **A beginner-facing self-service portal** — PLAN_6 owns that surface.
- **An AI copilot** — one unified assistant, parked in [MULTI_TENANT.md §5](./MULTI_TENANT.md).
- **Teams, personas or any group-based authorization** — workspace role + K2's per-user bindings only.

---

## 10. Relationship to PLAN_6 — shared plumbing

PLAN_5 is operator-facing (clusters). [PLAN_6](./PLAN_6_IMPLT.md) is beginner-facing (applications).
They share an engine and six pieces of plumbing. **This table is duplicated verbatim in
[PLAN_6_IMPLT.md §10](./PLAN_6_IMPLT.md) — change both or neither.**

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

**What PLAN_6 needs from this plan:** K1 + K2 + K3 (all shipped) and cert-manager from K4. Nothing
else. K8's NaaS is optional and useful later — it can materialize a PLAN_6 environment on a cluster.
