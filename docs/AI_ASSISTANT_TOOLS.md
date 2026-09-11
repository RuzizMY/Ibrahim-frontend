# AI Assistant — Tools Inventory & Gaps

What the assistant can reach today, what it cannot, and what is deliberately kept out of its
hands. Companion to [`PLAN_9.md`](./PLAN_9.md) (the assistant plan) — that doc says how the
assistant was built, this one says what it is *wired to*.

Backend: `../../backend-service/ibrahim-service/src/modules/assistant/`.
UI: [`/assistant`](../app/assistant/page.tsx) plus the "Explain this" drawers.

Audited 2026-09-02 against the shipped code. Tier 1 of §7 shipped the same day — the four sets are
now in §2 and the gap list starts at Tier 2.

---

## 1. One assistant, one engine

Every AI surface in the platform runs on the same registered model, the same vaulted credential,
the same kill switch and the same audit trail. There is no second AI layer, and PLAN_11 §2 refuses
one on purpose.

| Surface | Entry | Shape |
|---|---|---|
| Assistant chat | `/assistant` | Multi-turn session, streamed, tools + citations |
| "Explain this" drawers | 10 pages (§5) | Same sessions and tools, scoped to one subject |
| Support case AI | `/support/cases/[id]` | 5 one-shot analyses (`support/ai.ts`) |
| Workflow `model` task | Workflow builder | A DAG asks the model one question; the answer is the task output |
| `support_ai` workflow action | Workflow builder | The 5 support analyses, on a trigger |
| AI dashboards + insights | `/dashboards` → From a sentence | `analytics/ai.ts`, validated by `enforceDashboardInvariants` |
| Proposed pipelines | `/apps/new` → step 4 | `applications/generate.ts`, diffed against the deterministic template |
| Cloud cost analysis | `/cloud` → Cost → Analyze this bill | `cloud-accounts/cost-analyze.ts`, validated by `enforceAnalysisInvariants` |

Everything but the chat path goes through one primitive — `runOneShotJson` in
`assistant/oneshot.ts` (fence-tolerant JSON, one corrective retry). That is the sanctioned way any
module asks the workspace model a structured question.

---

## 2. Read tools — 43

Every tool calls the owning module's own loader with the **caller's identity**, so a tool can never
reach past the person asking. Results are then redacted, string-clamped, array-clamped and
byte-budgeted before they reach the prompt — see §6 for the three numbers, which are a deployment
default a workspace may override.

### Telemetry — `tools.ts`

| Tool | What it answers |
|---|---|
| `searchLogs` | Search the platform log store; recent matching lines with service, severity, message |
| `searchTraces` | Find traces, optionally only failing or slow ones — one summary row per trace |
| `getTrace` | One assembled trace: totals plus its slowest spans, for finding where the time went |

### Services, alerts, registry — `tools.ts`

| Tool | What it answers |
|---|---|
| `listServices` | Monitored services in Observe with status, environment, last scrape |
| `getServiceMetrics` | SLO summary for one service: status, uptime, request/error rate, p95, CPU, memory, error budget |
| `getSloStatus` | Focused SLO comparison: actual uptime/error/latency against configured targets and budget |
| `getServiceGraph` | Compact service graph view: monitored services plus active alert signals |
| `listAlerts` | Alerts in this workspace, newest first, with the rule that fired them |
| `getAlert` | One alert in full, including the rule condition that produced it |
| `searchAuditLog` | Workspace audit trail for governance/change-history questions |
| `listDataSources` | Connectors with their current health status |
| `getDataSourceStatus` | Health, config (never credentials) and last check result for one connector |
| `listModels` | Registered models: stage, provider, whether the prediction API is enabled |
| `getModelStats` | 24 h prediction traffic for one model: calls, p95, error rate |
| `listDashboards` | Dashboards with tags and panel count |
| `getDashboard` | One dashboard definition: variables, filters, pages and panel summaries |
| `listReleases` / `getRelease` | Immutable CI/CD release metadata, tests, scans, artifacts and signatures |
| `listCloudResources` | Connected cloud accounts/resources with non-secret config and health |
| `listAutoFixExecutions` | Automated remediation/autofix execution history, guard skips, errors and dry-run status |
| `listWorkflows` | Workflows with status and trigger kind |

### Cloud cost — `tools.cloud.ts`

`listCloudResources` said which accounts exist and could not say what any of them cost, so "why did
the bill go up" had no answer that did not start with somebody pasting a screenshot. These four are
that answer. Every one goes through the **same read cache** the `/cloud-accounts/:id/cost/*` routes
use, because AWS Cost Explorer bills **$0.01 per request**: a reader who opens the Cost tab and then
asks the assistant about it pays once.

| Tool | What it answers |
|---|---|
| `getCloudCost` | One account's bill for a window: total, cost per service, budgets with actual and forecast spend |
| `getCloudCostBreakdown` | The bill sliced by one dimension (usage type, region, instance type, tag, …), optionally narrowed to a single service, each group compared against the previous window of equal length |
| `listCloudAccountResources` | Live inventory inside one account — what it is, where, how big — as opposed to what the platform deployed |
| `getCloudCostSignals` | The model-free half: stopped instances still holding disks, load balancers with no healthy targets, NAT gateways, plus the provider's own rightsizing, commitment utilization, credits and anomalies |

Reads only, and that is a decision rather than an omission. There is no cloud write path in the
platform at all, and the first one must not be a model asking to terminate an instance — a cost
recommendation is something a person acts on in their own console (§8, the line the agent command
channel already sits behind). `getCloudCostSignals` returns `null` where a provider would not answer,
never `0`: "no credits" and "we were refused credit access" are different facts.

### Analytics — `tools.analytics.ts`

The business tier. A dataset is asked with a **D0 query model**, never SQL — there is nowhere in
`AnalyticsQuery` to put a statement — so the planner resolves every name against the semantic layer,
the compilers bind every value, D5 row/column policies apply through the caller's `SecurityContext`,
and anything the planner cannot express exactly is refused rather than approximated.

| Tool | What it answers |
|---|---|
| `listDatasets` | The datasets in the workspace: name, source kind, field count, cache TTL |
| `getDatasetFields` | One dataset's addressable fields — dimensions, metrics and each metric's aggregation. Masked fields are absent, exactly as `GET /datasets/:id/fields` leaves them out |
| `askDataset` | Group by dimensions, measure metrics, filter, sort, limit — aggregated in the database, with the row cap reported rather than silently applied |

### Workflow runs — `tools.workflows.ts`

| Tool | What it answers |
|---|---|
| `listWorkflowRuns` | Recent runs for one workflow or the whole workspace, with status, trigger, duration and SLA breach |
| `getWorkflowRun` | One run's every task attempt: which task errored, which were `upstream_failed` consequences, the executor, the logical interval |
| `getTaskRunLogs` | The last log lines of a run or of one task in it, from the archive for a finished run and the resume stream for a live one |

### Fleet Agent hosts — `tools.infra.ts`

| Tool | What it answers |
|---|---|
| `listNodes` | The hosts, whether their agent is still reporting (`effectiveStatus`, not the stale column), role tags, container count |
| `getNodeMetrics` | CPU / memory / disk (percent) and network (kbps) for one host: latest, average and peak over the window |
| `listContainers` | What the agent last reported running there — image, state, CPU, memory, restart count |

### Builds — `tools.pipelines.ts`

| Tool | What it answers |
|---|---|
| `listBuilds` | CI runs newest-first, for one application/project or the workspace, with commit and status |
| `getBuild` | One build's jobs and steps with exit codes and retry attempts, plus the JUnit failures (§17) and scan findings (R2 §12) recorded beside it |

### Applications — `tools.apps.ts`

| Tool | What it answers |
|---|---|
| `listApplications` | Apps with deploy status, last version, environment |
| `getApplication` | One app in full: status, repo, environments, recent deployments |
| `listAppFailures` | Classified build/deploy failures: what broke, why, the suggested fix, the log lines behind it |
| `getAppLogs` | Build or deploy log of one attempt (tail, status, exit codes) |
| `getAppTimeline` | Deploy phases (build → push → release → health check) with status and duration |
| `listDeployments` | Recent deployments workspace-wide |

### Kubernetes — `tools.k8s.ts`

| Tool | What it answers |
|---|---|
| `listClusters` | Registered clusters, connection status, last health snapshot |
| `getCluster` | One cluster: version, node/pod counts, optional per-namespace rollup (hits the API server, so it is opt-in) |
| `listClusterResources` | Objects of one kind (pods, deployments, events, nodes…). `kind: events` = what the cluster is complaining about |
| `getResourceEvents` | Events for one object, the way `kubectl describe` finds them |

### Support — `tools.support.ts`

| Tool | What it answers |
|---|---|
| `getSupportCase` | Classification, status, SLA state, customer, tags, resolution, stored AI analysis |
| `listCaseMessages` | The conversation oldest-first, with the channel each message travelled on |
| `listCaseEvidence` | Browser reports: page URL, JS errors, failed network requests |
| `getCaseTimeline` | The immutable audit timeline of a case |
| `searchSupportCases` | Search by text, status, priority, customer or application — finding what resolved a similar case |

---

## 3. Write tools — 10, effective writes do not run when the model asks

A write tool call becomes an `assistant_action_requests` row. A human approves, and then the owning
module's **own service function** executes as the approver, so its role gate and reference checks
fire again. Approval lives at `/assistant` → Proposed changes. Draft tools run immediately because
they create inert records only.

| Tool | Risk | Effect |
|---|---|---|
| `draftAlertRule` | draft | A **disabled** rule — saved, never evaluates until someone enables it |
| `draftDashboard` | draft | An empty dashboard; displaying data changes nothing operationally |
| `draftWorkflow` | draft | A **paused** shell with no tasks — never runs, never schedules |
| `draftSkill` | draft | A draft playbook — not retrieved as procedural memory until a human publishes it |
| `createAlertRule` | write | An **enabled** rule that will evaluate and can page people |
| `createDashboard` | write | A normal workspace dashboard rather than a draft |
| `createWorkflow` | write | An **active** workflow shell — it will schedule on its trigger |
| `runWorkflow` | write | Triggers a run right now; executes whatever the workflow does |
| `enableModelApi` | write | Publishes / unpublishes a model's prediction API |
| `updateModelStage` | **dangerous** | Moves a model between lifecycle stages; production/archive needs an admin |

The three drafts are inert by construction, which is why they exist: the assistant can propose the
*shape* of a thing without the approval queue becoming the only way to be useful.

---

## 4. Knowledge (RAG)

`assistant_context_sources` names the roots per workspace, and `assistant_context_documents` stores
the indexed chunks. Sources may be a mounted filesystem path or an S3/R2/MinIO bucket + prefix;
credentials stay in deployment config/vaulted provider setup, never in the source row. The old
`ASSISTANT_DOCS_DIR` still works as a local/dev fallback, but production knowledge is DB-managed so
changing a root does not require a redeploy.

Chunks are hashed so a re-index only re-embeds what moved. With an embedding model configured,
retrieval is **hybrid**: vector similarity plus Postgres full-text, reranked by memory tier,
source priority, pinning, freshness and skill confidence. With no embedding model configured it
falls back to core-Postgres full-text and labels itself **degraded**. The context block is labelled
documentation and the prompt ranks tool results above it — a document is what we wrote, a tool
result is what is true right now.

Managed sources carry retrieval controls:

| Control | Effect |
|---|---|
| `priority` | boosts or lowers a source in reranking |
| `pinned` | gives a source a stable retrieval boost |
| `visibility` | tracks whether content is internal-only or also portal-facing |
| `staleAfterDays` | marks old chunks as stale and lowers their rank |
| `reindexEveryHours` | stores the source's desired index cadence for scheduler use |

Memory is tiered by source/document metadata:

| Tier | Use |
|---|---|
| `working` | short-lived notes and current investigation scratch |
| `episodic` | incident write-ups, support history, postmortems |
| `semantic` | architecture docs, schemas, product concepts |
| `procedural` | runbooks, standard operating procedures, escalation guides |

### Skills / learning loop

Skills are governed procedural memory, not executable code. A skill is a structured playbook with
a trigger, steps, suggested tools, tags, confidence and lifecycle state:

```text
draft -> published -> archived
```

Publishing a skill indexes a rendered copy as `source=runbook` and `memoryTier=procedural`, so the
normal retrieval path can offer it as a candidate playbook in future turns. Archiving or deleting a
skill removes that indexed copy. When an answer cites a retrieved skill, the system records a use;
human feedback records success/failure and adjusts confidence. Skill edits increment a version, but
the model still cannot rewrite the skill by itself.

The learning loop is therefore deliberately closed with governance:

```text
incident/support/workflow outcome
  -> draft reusable skill
  -> human review/publish
  -> procedural retrieval in future answers
  -> usage + feedback counters
  -> later revision by a human or approved workflow
```

The assistant may learn patterns, but it does not gain new tools, execute scripts, or mutate
production state through skills. Any operational action still goes through the existing tool and
approval systems.

---

## 5. Scopes — 12

A scoped session gives the model a **tool subset**, a second **retrieval pass** on the subject, and
a **brief** (the subject read once through its own primary tool before the model answers). The
subset is intersected with the caller's role, so a scope never widens what anyone can reach.

`CORE_TOOLS`, offered in every scope: `searchLogs` · `listAlerts` · `listServices` ·
`getServiceMetrics`. An investigation that cannot reach those is not an investigation.

| Scope | Default mode | Tools on top of core |
|---|---|---|
| `global` | ops | (everything the role allows) |
| `page` | ops | (everything the role allows) |
| `application` | ops | `listApplications` `getApplication` `listAppFailures` `getAppLogs` `getAppTimeline` `listDeployments` `listBuilds` `getBuild` `searchTraces` |
| `cluster` | ops | `listClusters` `getCluster` `listClusterResources` `getResourceEvents` `listApplications` |
| `alert` | incident | `getAlert` `searchTraces` `getTrace` `listDashboards` `draftAlertRule` `createAlertRule` |
| `service` | metrics | `searchTraces` `getTrace` `getAlert` `listApplications` `listDeployments` `listNodes` `getNodeMetrics` `listContainers` |
| `model` | model_registry | `listModels` `getModelStats` `enableModelApi` `updateModelStage` |
| `datasource` | datasource | `listDataSources` `getDataSourceStatus` |
| `trace` | traces | `getTrace` `searchTraces` |
| `log` | logs | `searchTraces` `getTrace` `listDataSources` |
| `workflow` | workflow_builder | `listWorkflows` `listWorkflowRuns` `getWorkflowRun` `getTaskRunLogs` `draftWorkflow` `createWorkflow` `runWorkflow` |
| `support_case` | incident | `getSupportCase` `listCaseMessages` `listCaseEvidence` `getCaseTimeline` `searchSupportCases` `searchTraces` `getTrace` `listApplications` `listDeployments` |
| `cloud_account` | ops | `getCloudCost` `getCloudCostBreakdown` `getCloudCostSignals` `listCloudAccountResources` `listCloudResources` `listNodes` |

10 modes: `ops` `logs` `metrics` `traces` `datasource` `model_registry` `incident` `analysis`
`workflow_builder` `dashboard_builder`.

The `workflow` scope gained a brief with the run tools: opening it reads that workflow's recent runs
before the model's first word, since "why did it fail" is the question that opens the drawer.

**"Explain this" drawer placements** — [alerts](../app/alerts/page.tsx) ·
[apps/[id]](../app/apps/[id]/page.tsx) · [data-sources](../app/data-sources/page.tsx) ·
[kubernetes/clusters/[id]](../app/kubernetes/clusters/[id]/page.tsx) ·
[models](../app/models/page.tsx) · [observe/[id]](../app/observe/[id]/page.tsx) ·
[support/cases/[id]](../app/support/cases/[id]/page.tsx) ·
[traces/[traceId]](../app/traces/[traceId]/page.tsx) ·
[LogsExplorer](../components/telemetry/LogsExplorer.tsx) ·
[cloud → Cost](../components/cloud/CostInsights.tsx).

---

## 6. Governance

| Control | Where | Default |
|---|---|---|
| Kill switch | `assistant_settings.enabled` | on |
| Self-hosted-only gate | `allowCloudModels` | **false** |
| Tool budget per turn | `maxToolCallsPerTurn` | 5 (`0` = tools off, and the assistant says so rather than inventing live state) |
| Context chunks | `maxContextChunks` | 8 |
| Longest single value in a result | `toolStringLimit` → `ASSISTANT_TOOL_STRING_LIMIT` | 2 000 chars |
| Rows one tool may return | `maxToolResultRows` → `ASSISTANT_MAX_TOOL_RESULTS` | 100 |
| Total tool-output bytes per turn | `maxToolOutputBytes` → `ASSISTANT_MAX_TOOL_OUTPUT_BYTES` | 24 000 |
| Per-tool-call audit | `assistant_tool_calls` | always |
| Metrics | `assistant.message` / `assistant.tool_call` → `ibrahim-metrics` | `/assistant` → Health |
| Conversation retention | `retentionDays` | 0 = forever |
| Chat timeout | `ASSISTANT_CHAT_TIMEOUT_MS` | 120 s |

**The three clamps are two-layer.** The env var is the deployment's number; the column is one
workspace's override and is **null by default**, which resolves to the env value — so a workspace
that never opens the drawer behaves exactly as it did before the columns existed (migration `0054`,
additive, no backfill). A workspace overrides when its model disagrees with the deployment: a
128k-context model can afford more than the 8B the operator sized the env for. Bounds on an override
are absolute (`100–20 000` chars · `1–1 000` rows · `1 000–200 000` bytes), not relative to the env
value, so an operator lowering the env next month cannot silently invalidate a number a workspace
already stored and can still see. `GET /assistant/settings` returns `deploymentDefaults` alongside
the row, because a settings screen that can only say "null" is useless — it has to show what
following actually means here. Resolution happens per turn (`toolLimitsFor`), so a change takes
effect on the next question, not the next restart. Edited at `/assistant` → Settings → "How much of
a result the model sees".

Credentials stay in the vault; the stream path goes through the same egress guard as `predict()`,
so link-local is refused there too.

**Models:** 17 providers — openai · anthropic · ollama · openai_compatible · gemini · groq ·
together · openrouter · deepseek · mistral · xai · cohere · azure_openai · hf · replicate · bedrock ·
vertex. Capability flags per kind (chat / tools / streaming / embeddings). A provider without native
tool calling gets a prompted-JSON protocol with one corrective retry.

---

## 7. Gaps — tools worth adding

Ranked by value ÷ work. "Loader" is the existing function a tool would call, so most of these are
one entry in `tools.*.ts` plus a line in the scope recipe.

### Tier 1 — shipped

All four sets landed and are documented in §2. What they cost, for the next tier's estimate: four
files (`tools.analytics.ts` · `tools.workflows.ts` · `tools.infra.ts` · `tools.pipelines.ts`), four
lines in the `ASSISTANT_TOOLS` registry, three scope recipes widened, one standalone
`replayRealtimeChannel` in the realtime hub (a tool has no Fastify instance to reach `app.realtime`
through, the same reason `publishRealtimeEvent` is standalone) — and **no migration, no new table and
no new endpoint**, because each tool calls a loader that already shipped.

Three judgements worth keeping:

* **`askDataset` passes the caller's `SecurityContext`.** Without it the tool would be the one path
  around D5, which is exactly the "raw query proxy" §8 refuses, wearing a nicer shape.
* **`getNodeMetrics` returns a summary, not a series**, and averages only the buckets that carry a
  reading — the metric histogram fills gaps with `0`, so averaging raw buckets would report a host
  that was down for half the window as running at half its load.
* **Nothing joined `CORE_TOOLS`.** §9's constraint is prompt length; a tool that is not in a scope
  is still reachable from `/assistant`, where the model has the whole set anyway.

### Implemented Tier 2 / 3 extensions

| Tool | Loader / source |
|---|---|
| `listReleases` · `getRelease` | `pipelines/releases.ts`, `releases` table |
| `listAutoFixExecutions` | `remediation_executions` + `remediation_policies` — "did the platform already try to fix this?" |
| `listCloudResources` | `cloud_accounts` non-secret account/resource metadata |
| `getCloudCost` · `getCloudCostBreakdown` · `listCloudAccountResources` · `getCloudCostSignals` | `cloud-accounts/drivers.ts` + `cost-detail.ts` + `cost-analyze.ts`, through the shared Cost Explorer read cache |
| `getServiceGraph` | `monitored_services` plus active alert signals; dependency edges are empty until topology data exists |
| `getSloStatus` | `observe/service.ts` `getSummary` plus stored SLO thresholds |
| `getDashboard` (panels, not just the list) | `dashboards/service.ts` |
| `searchAuditLog` | Direct read of `auditLogs`, workspace-scoped and compact |

### Still Useful Later

| Tool | Missing piece |
|---|---|
| `getCostEstimate` | Provider billing/usage plumbing |
| `listProbes` | Dedicated probe table or endpoint |
| State-machine instances · shedding events · deeper k8s object detail | Tool wrappers over `state-machines`, `shedding`, and richer k8s loaders |
| Cloudflare zone analytics / threats / firewall reads | Tool wrappers over the shipped C3/C4 endpoints |

### Write tools worth adding, behind the existing approval flow

| Tool | Risk | Note |
|---|---|---|
| `acknowledgeAlert` · `silenceAlert` | write | The most common ops action there is, and reversible — `alerts.silencedUntil` already exists |
| `retryWorkflowTask` · `retryBuild` | write | Re-runs; no new state shape |
| `rollbackDeployment` | dangerous | Admin; reuses the shipped rollback path |
| `runAutoFixPolicy` | dangerous | Kill switch, guards and maintenance windows still apply |

---

## 8. Deliberately out of scope

Not oversights — each is a decision, and re-proposing one should have to argue against the reason.

| Not wired | Why |
|---|---|
| **Raw query proxy** (SQL / ES / Mongo execution) | `askDataset` is the safe version of that wish: planner, bound values, quoted identifiers, read-only transaction, LIMIT wrap, statement timeout, D5 policies. A raw-SQL tool discards every one of them |
| **Secrets reveal, API tokens, members and roles** | The vault exists so nothing reads plaintext back; a credential surface is not a read tool |
| **Agent `run-script`, browser terminal, file browser** | Dual control exists because a human at 3am has nobody to ask. A model proposing host execution is the one thing not to wire, even behind approval |
| **`kubectl exec` / pod shell** | Same reason, other cluster |
| **A second AI layer** for any of the above | PLAN_11 §2. One model setting, one kill switch, one audit trail |

---

## 9. What adding a tool costs

The executor is generic: a tool is one object (`name`, `description`, `risk`, zod `input`, JSON-Schema
`parameters`, `run`, `cite`) plus, if it belongs to a subject, one name in that scope's recipe. The
real constraint is **prompt size** — a small local model's first tool choice degrades as the list
grows, which is why `scope.ts` narrows per drawer rather than shipping all 39 everywhere. New tools
belong in the scopes that need them, not in `CORE_TOOLS`.
