# AI Assistant — Tools Inventory & Gaps

What the assistant can reach today, what it cannot, and what is deliberately kept out of its
hands. Companion to [`PLAN_9.md`](./PLAN_9.md) (the assistant plan) — that doc says how the
assistant was built, this one says what it is *wired to*.

Backend: `../../backend-service/ibrahim-service/src/modules/assistant/`.
UI: [`/assistant`](../app/assistant/page.tsx) plus the "Explain this" drawers.

Audited 2026-09-02 against the shipped code. Tier 1 of §7 shipped the same day — the four sets are
now in §2 and the gap list starts at Tier 2. §10's coverage audit followed on 2026-09-21, and its
**All five waves shipped the same day**: the host story (1–2), the ingest guards (3), incident
triage depth (4) and the modules that had no tool at all (5) — 20 new reads, two new scopes
(`node`, `cloudflare_zone`), no migration and no new endpoint. The count in §2 is now 71 — it had
drifted to "43" before this audit, so it is stated here as counted from the registry.

---
klj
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

## 2. Read tools — 71

Every tool calls the owning module's own loader with the **caller's identity**, so a tool can never
reach past the person asking. Results are then redacted, string-clamped, array-clamped and
byte-budgeted before they reach the prompt — see §6 for the three numbers, which are a deployment
default a workspace may override.

### Telemetry — `tools.ts`

| Tool | What it answers |
|---|---|
| `searchLogs` | Search the platform log store; recent matching lines with service, severity, host and message. `host` (hostname) and `nodeId` (Fleet Agent node) narrow to one machine — a host investigation had no way to do that before Wave 1 |
| `searchTraces` | Find traces, optionally only failing or slow ones — one summary row per trace |
| `getTrace` | One assembled trace: totals plus its slowest spans, for finding where the time went |

### Platform events — `tools.events.ts`

`ibrahim-events` is the platform's own record of what it did and saw — deployments, alert
transitions, audit entries, and since O7 the agent lifecycle. Nothing in the model's hands read it,
which is why "why is this host down?" ended at *"offline, last seen two hours ago"*: the symptom
restated. It reads through `telemetry/events.ts`, so the workspace filter, the filter builder and the
tolerant field resolution are the explorer's one implementation.

| Tool | What it answers |
|---|---|
| `searchEvents` | What the platform recorded, newest first, narrowed by kind, resource (`resourceType` + `resourceId`), actor or free text — `node.host_reboot` then `node.agent_connected` is a reboot, a lone `node.agent_disconnected` is the agent or the network, `node.collector_config_failed` is why the logs stopped while the host stayed up |

The query bar searches the identity fields, never `payload` — payload is dynamically mapped per
kind, so a bare word could meet a date in one kind and a number in another. Payload is *returned* in
full, because it is where the boot time, the collector's own error and a rollout's `rolled_back:`
reason live. The default window is `now-24h`: a tool must not be the way around the read guard that
refuses an unbounded range, so a range is chosen rather than omitted.

### Ingest guards — `tools.telemetry.ts`

Wave 1 and 2 answered *"why is this host down"*. This is the same question one layer up and about
the data rather than the machine: **"why are my logs missing"**, which O2's counters have always
been able to answer and nothing read.

| Tool | What it answers |
|---|---|
| `getIngestUsage` | Bytes and records per day split by logs · traces · metrics, against the limits this workspace is allowed, plus every batch refused (or *would have been*) by reason — `ingest_quota_exceeded` until UTC midnight, `ingest_rate_limited` within seconds |
| `getMetricCardinality` | Today's estimated series count, the metrics carrying most of it, and which of their labels drive it — a label flagged `suspect` has many values and an id-shaped name or id-shaped values |

**`enforced` is the field the rest of the answer means nothing without.** In release 1
`TELEMETRY_ENFORCE_LIMITS` is off: the guards count and *admit*, so an over-limit batch is stored
and tallied as `wouldRefuse`. A model told "you are over quota" without being told which world it
is in would report data as dropped that is sitting in Elasticsearch — so `enforced` rides on every
answer, `refused` and `wouldRefuse` are returned as separate objects and never summed, and the note
says in words what each means.

`getMetricCardinality` **does not return the sampled label values.** They are real values — user
ids, request ids, whatever an application put in a tag — and the question they exist to answer ("is
this label id-shaped?") is already answered by `reason`. Handing arbitrary customer values to a
prompt to re-derive a verdict the server already reached is a leak with no answer attached to it.

Neither tool has a write counterpart and that is not an omission: **limits have no write route at
all**, because a workspace admin raising their own quota would make the quota a suggestion.

### Incident triage — `tools.triage.ts`

Waves 1–3 answered *why is this down*. This answers the two questions an incident review asks
afterwards, and both are about things that did **not** happen — the hardest evidence to reason
about, because the tools that existed return an empty list for "nothing was configured", "nothing
was allowed to run" and "nothing was wrong" alike.

| Tool | What it answers |
|---|---|
| `listAlertRules` | Every rule with its threshold, whether it is enabled, its evaluation status, and whether that evaluation **errored** — `listAlerts` reads fired alerts only, so a disabled, never-evaluated, erroring or wrongly-thresholded rule is invisible there |
| `listAlertTransitions` | One rule's recorded state history (`ok → warning → pending → firing`) with the value at each change — how a rule that flapped twenty times is told from one that fired once, and the only place a **warning** appears, since a warning creates no alert |
| `listRemediationPolicies` | What Auto-Fix would do, plus the two things that stop all of it: the workspace **kill switch** and any **maintenance window open right now**, both reported before the policies because either makes them irrelevant |
| `listProbes` | The HTTP checks: URL, interval, what each expects back, and whether the last check passed — the site as seen from outside, not as the application reports itself |

Two shapes worth keeping. A rule that **cannot evaluate never fires and still reads `ok`**, so
`lastError` is projected and counted, not left buried in `evalState`. And a probe's **headers and
body are never returned** — a check's headers are where its API key or session cookie lives, and
"what does this probe call, and did it pass?" is answered without them.

`activeMaintenanceWindow` answers for one node, because a window's scope may name hosts; with no
node in hand the tool reports which windows are open at all, using `windowOpenAt` — the same
predicate the guard chain uses, so an "open" here is the one the engine would see.

### Cloudflare — `tools.cloudflare.ts`

Cloudflare was a zero-coverage module with four shipped read surfaces, sitting in the one place
where *"the application is healthy and users cannot reach it"* gets decided. Every origin tool is
blind to it.

| Tool | What it answers |
|---|---|
| `listCloudflareZones` | The domains this workspace can see, with status, plan, paused state and nameservers — including whether a domain is on Cloudflare at all |
| `listCloudflareDnsRecords` | Where a hostname actually points, and whether the record is **proxied**; an unproxied record bypasses the edge entirely, which makes cache, firewall and edge analytics irrelevant for it |
| `getCloudflareTraffic` | Requests, bytes, cached share, threats and visitors, by time · status · country · path · host · referer · cache — traffic as *Cloudflare* saw it, which is everything that reached the edge |
| `getCloudflareThreats` | What the firewall did, grouped by rule, country, host and source — a managed rule blocking a country looks exactly like an outage to the person affected and like silence at the origin |
| `listCloudflareFirewallRules` | What *could* fire, per phase and in evaluation order, with each rule's expression and action |

Two properties that apply to nothing else in the tool set. **These calls leave our
infrastructure** and spend the customer's Cloudflare API budget, so every one goes through the
shipped `cfCached` / `consumeBudget` path exactly as the UI does — and never with `refresh`, which
is a button a human presses, not a decision a model makes on their behalf. And **the writes are
not "later"**: C4 requires the version a phase was read at, refuses a catch-all block and refuses a
rule that would lock the caller out. A model proposing edge writes would have to reproduce that
whole guard chain, and a wrong one takes a site down for everyone.

### Platform internals — `tools.platform.ts`

The remaining zero-coverage modules. Each closes a specific *"the platform did this on purpose and
could not say so"*.

| Tool | What it answers |
|---|---|
| `getDependencyGraph` | What uses what — data sources, datasets, visualizations, dashboards, alert rules, workflows, saved searches — the blast-radius read behind every DELETE guard. Name one thing and it returns that neighbourhood, one hop each way. This is the *dependency* graph, not the service call graph |
| `getServicePriorities` | Load shedding on one host: declared tiers, thresholds, whether the controller is shedding now, the shed stack in order, and the recent shed/restore events — "this service is not running and nobody deployed anything" is sometimes the platform saving the host |
| `listStateMachines` · `listMachineInstances` | The other orchestration engine. A machine does not "fail": an instance sits in a state until an event moves it, so `byState` over the instances is how "how many orders are stuck in payment_pending" is answered |

An instance's **`context` is not returned** — it holds whatever the integration put there, and
"where is this stuck" is answered by the state, not the business data inside it. `getDependencyGraph`
opens the one Redis handle in the tool layer, for the 60-second cache `/topology` already warms;
it is closed with the process in both `server.ts` and `worker.ts`.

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
| `listContainers` | What the agent last reported running there — image, state, CPU, memory, restart count — **and the busiest host processes beside them** (migration `0061`, already on the row, unprojected until Wave 1). A host that is busy with no busy container is busy with something that is not a container, and only the process list names it |
| `getNodeCommands` | What the platform sent this host and how it ended — action, actor, whether the agent ever drained it, exit code, and the *pending* depth. Commands queued and never drained look, from our side, exactly like an unreachable agent |
| `getNodePolicy` | What this host may be asked to do: allowed actions, paths and services, and which actions need a second admin. "`agent-upgrade` is not in this node's allowlist" is a stuck state that reports itself as nothing at all |
| `getCollectorStatus` | The telemetry data plane on the host: sources, OTLP, and the desired config version/hash against the applied one, plus each collector process's restarts, records shipped and dropped, and last error. This is how "logs stopped arriving" is told apart from "the host is down" |
| `getAgentRollout` | The staged agent upgrades this host took part in — stage, outcome, and the `rolled_back:` reason the host itself recorded — beside the rollout's fleet-wide counts. It is what explains a node reporting `status: upgrading` |

**`getNodeCommands` is the one that was shaped rather than forwarded.** A command's parameters are
returned as **keys only**, and output only for a command that did *not* succeed, and only its tail.
A `run-script`'s params *are* the script and a `file-write` carries its content; a successful
`logs` or `file-read` result is arbitrary host content. Handing either to a prompt would put
whatever an operator passed to that host — credentials included — into a model context, to answer a
question the action name already answers.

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

## 5. Scopes — 15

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
| `alert` | incident | `getAlert` `searchTraces` `getTrace` `listDashboards` `getDashboard` `listReleases` `searchAuditLog` `listAutoFixExecutions` `listAlertRules` `listAlertTransitions` `listRemediationPolicies` `draftAlertRule` `createAlertRule` |
| `service` | metrics | `searchTraces` `getTrace` `getAlert` `listApplications` `listDeployments` `listNodes` `getNodeMetrics` `listContainers` `getMetricCardinality` `listProbes` |
| `node` | ops | `listNodes` `getNodeMetrics` `listContainers` `searchEvents` `getNodeCommands` `getNodePolicy` `getCollectorStatus` `getAgentRollout` `getIngestUsage` `listRemediationPolicies` `getServicePriorities` `listApplications` `listDeployments` |
| `model` | model_registry | `listModels` `getModelStats` `enableModelApi` `updateModelStage` |
| `datasource` | datasource | `listDataSources` `getDataSourceStatus` `searchAuditLog` `getDependencyGraph` |
| `trace` | traces | `getTrace` `searchTraces` |
| `log` | logs | `searchTraces` `getTrace` `listDataSources` `searchAuditLog` `getIngestUsage` `getCollectorStatus` `searchEvents` |
| `workflow` | workflow_builder | `listWorkflows` `listWorkflowRuns` `getWorkflowRun` `getTaskRunLogs` `listStateMachines` `listMachineInstances` `draftWorkflow` `createWorkflow` `runWorkflow` |
| `support_case` | incident | `getSupportCase` `listCaseMessages` `listCaseEvidence` `getCaseTimeline` `searchSupportCases` `searchTraces` `getTrace` `listApplications` `listDeployments` |
| `cloudflare_zone` | ops | `listCloudflareZones` `listCloudflareDnsRecords` `getCloudflareTraffic` `getCloudflareThreats` `listCloudflareFirewallRules` `listApplications` |
| `cloud_account` | ops | `getCloudCost` `getCloudCostBreakdown` `getCloudCostSignals` `listCloudAccountResources` `listCloudResources` `listNodes` |

10 modes: `ops` `logs` `metrics` `traces` `datasource` `model_registry` `incident` `analysis`
`workflow_builder` `dashboard_builder`.

The `node` scope is Wave 1's structural half. `/infrastructure` is where "why is this host down?"
is asked, with the node drawer already open, and it had no "Explain this" entry at all — `service`
and `cloud_account` borrowed `listNodes`, the fleet page itself borrowed nothing. Its brief is
`getNodeMetrics`, so the turn opens with the host's status, last heartbeat and consumption already
read, and its guidance orders the investigation: consumption (`getNodeMetrics`) → what is running
(`listContainers`, now with processes) → **why** (`searchEvents`) → that host's own lines
(`searchLogs` with `nodeId`). Nothing in it can touch the host — every tool it offers is a read, and
§8's line around the agent command channel is not redrawn because a drawer is convenient — Wave 2's
`getNodeCommands` reads the command history and still cannot issue, approve, retry or cancel one.

The `cloudflare_zone` scope is Wave 5's structural half, and its brief is
`listCloudflareDnsRecords` rather than traffic: an unproxied record bypasses the edge entirely, so
whether the zone is even in the path decides how every other number on the page should be read.

The `workflow` scope gained a brief with the run tools: opening it reads that workflow's recent runs
before the model's first word, since "why did it fail" is the question that opens the drawer.

**"Explain this" drawer placements** — [alerts](../app/alerts/page.tsx) ·
[apps/[id]](../app/apps/[id]/page.tsx) · [data-sources](../app/data-sources/page.tsx) ·
[kubernetes/clusters/[id]](../app/kubernetes/clusters/[id]/page.tsx) ·
[models](../app/models/page.tsx) · [observe/[id]](../app/observe/[id]/page.tsx) ·
[support/cases/[id]](../app/support/cases/[id]/page.tsx) ·
[traces/[traceId]](../app/traces/[traceId]/page.tsx) ·
[LogsExplorer](../components/telemetry/LogsExplorer.tsx) ·
[cloud → Cost](../components/cloud/CostInsights.tsx) ·
[infrastructure/nodes/[id]](../app/infrastructure/nodes/[id]/page.tsx) ·
[cloudflare/[zoneId]](../app/cloudflare/[zoneId]/page.tsx).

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

This section is the running backlog and its history. **§10 is the full audit** — every module
checked against the tools that reach it, dated, with the ranked order to build in. Where the two
disagree, §10 is the later read.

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

§10's waves closed most of this list. What is left:

| Tool | Missing piece |
|---|---|
| `getCostEstimate` for SERVER spend | `estimateCost` (`infra/service.ts`) is unwired — cloud spend has four tools, the other half of the same screen has none |
| Deeper k8s object detail | Richer loaders; the four k8s reads answer existence and events, not spec diffs |
| Raw `ibrahim-metrics` read | Metrics are reachable only through pre-shaped summaries; a custom OTLP metric somebody pays to ingest still has no read path |
| Observe panels · `getEvents` | A service's own deploy/alert markers; `searchEvents` covers most of it |
| Cloudflare zone settings · SSL | C1/C2 detail. Shipped serializers, low incident value next to DNS and firewall |

Closed by the waves: `listProbes` (Wave 4), Cloudflare analytics / threats / firewall (Wave 5),
state-machine instances and shedding events (Wave 5).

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

---

## 10. Coverage audit — 2026-09-21 (all five waves shipped)

§7 is a *backlog*, written when the gaps were guesses. This is the **audit**: every backend module
in `src/modules/` checked against the tools that actually reach it, and every "missing" row below
names the loader that already ships — so each one is an entry in `tools.*.ts`, not a feature.

The audit started from a single failing question, because a question the assistant cannot answer is
worth more than a list of endpoints it cannot call.

### 10.1 The failing question — "why is this Fleet Agent down?"

The assistant has three host tools (`listNodes` · `getNodeMetrics` · `listContainers`). Between
them they answer **"the node is offline and was last seen two hours ago"** and then stop. That is
the symptom restated, never a cause — and the causes are all recorded, in stores no tool reads.

| What the answer needs | Loader that already ships | Today |
|---|---|---|
| **Agent lifecycle events** — `node.agent_disconnected` · `node.host_reboot` · `node.container_stopped` · `node.collector_config_failed` | `searchEvents` · `eventHistogram` · `eventFacets` — `telemetry/events.ts` (O7) | **Shipped (Wave 1)** — `searchEvents` in `tools.events.ts`. This is the one that decides between "the box rebooted", "the agent process died" and "the network went" — three different incidents that `lastSeenAt` renders identically |
| Command history | `serializeCommand` — `infra/command-service.ts:460` | **Shipped (Wave 2)** — `getNodeCommands`, with the pending depth called out separately, params as keys only and output only on failure |
| Node policy | `getNodePolicy` — `infra/command-service.ts:100` | **Shipped (Wave 2)** — `getNodePolicy`, reporting `explicit: false` as "the read-only defaults", never as "nothing is permitted" |
| Agent rollout state | `fleetUpgradeView` · `listRollouts` · `loadRolloutDetail` — `infra/rollouts.ts` | **Shipped (Wave 2)** — `getAgentRollout`, over one new node-first loader (`listNodeRollouts`): a fleet listing deliberately carries no per-node rows, so finding one host in it would mean loading every rollout. Carries the `rolled_back:` reason and the rollout's own counts beside it |
| Collector health | `serializeCollector` — `telemetry/collectors.ts:298` | **Shipped (Wave 2)** — `getCollectorStatus`, with `configInSync` computed rather than left for the model to derive from two version numbers, and `null` for a host that never had a data plane |
| Top host processes | `infra_nodes.processes` (migration `0061`) — already on the row `listContainers` loads | **Shipped (Wave 1)** — projected onto `listContainers` beside the containers and the host capacity. An agent below 2.4.0 reports none, which is said rather than drawn as an empty list |
| That host's own log lines | `searchLogs` | **Shipped (Wave 1)** — `host` (matches `host.name`) and `nodeId` (the collecting Fleet Agent node, the exact one since a node's display name and its hostname are separately chosen). `host.name` is also projected onto every returned line |

And one structural gap underneath all of them: **there was no `node` scope.** `scope.ts` had 13
recipes and none of them was a host, so `/infrastructure` — the page where somebody asks this
question, with the node drawer already open in front of them — had no "Explain this" entry at all.
`service` and `cloud_account` borrowed `listNodes`; the fleet page itself borrowed nothing.

**Shipped (Wave 1)**: a fourteenth recipe, `node`, briefed with `getNodeMetrics` and entered from
[the node page](../app/infrastructure/nodes/[id]/page.tsx). The scope kind is jsonb on
`assistant_sessions`, so it cost **no migration**. The four remaining rows above (commands, policy,
rollouts, collector health) shipped as **Wave 2** into that scope, which is what made them
affordable: four more host tools in a host drawer cost the global list nothing. §10.1 is closed.

### 10.2 Module coverage

Every module under `src/modules/`. "Tools" counts read tools that call into it.

| Module | Surface | Tools | Verdict |
|---|---|---|---|
| `telemetry` → events | `/events` | **1** | Was the biggest miss; `searchEvents` (Wave 1) closes the read. The histogram and facet runners stay unwired on purpose — a model counting buckets spends the turn's byte budget to restate what the rows already say |
| `telemetry` → guards | `/settings` → Telemetry | **2** | ✅ Wave 3 — `getIngestUsage` over `readUsage` + `telemetryLimits`, `getMetricCardinality` over `readCardinality`. The drop-rule write stays a human's, since a rule strips a label at ingest forever |
| `infra` | `/infrastructure` | 7 | ✅ Consumption, processes (Wave 1), causation through `searchEvents`, and Wave 2's commands, policy, collector health and rollouts. Files/terminal/`run-script` stay out by §8 |
| `alerts` | `/alerts`, `/incidents` | 4 | ✅ Wave 4 added the rule catalogue (`listAlertRules`, with `lastError` projected) and `alert_transitions` (`listAlertTransitions`, the only place a warning appears). Ack/silence remain the two writes §7 ranks first, behind the N6 approval flow |
| `remediation` | `/remediation` | 2 | ✅ Wave 4 — `listRemediationPolicies` reports the kill switch and every open maintenance window **before** the policies, because either makes them irrelevant. "Auto-fix did not run because actuation is halted" is now an answer |
| `observe` | `/observe/[id]` | 5 | Wave 4 added `listProbes` (headers and body withheld — a probe's headers are its credential). Panels and `getEvents` (a service's own deploy/alert markers) are still unread; `searchEvents` covers most of the latter |
| `workflows` | `/workflows` | 3 | Runs are covered end to end. The *definition* is not (`getWorkflow`), nor pools, nor backfill coverage |
| `deployments` | `/apps`, `/settings` → Infrastructure | 1 | `listDeployments` only. No deploy targets, no canary state (`TrafficShift.honored` — R3's whole point), no rollback history |
| `cloudflare` | `/cloudflare/*` | 5 | ✅ Wave 5 — zones, DNS, traffic, threats and firewall rules, all through the shipped cache and budget path, all reads. Zone settings and SSL are left: both are C2/C1 detail a reader opens the tab for |
| `state-machines` | `/state-machines` | 2 | ✅ Wave 5 — `listStateMachines` + `listMachineInstances` with a `byState` roll-up. Instance `context` is withheld: it is the integration's business data |
| `shedding` | node drawer → Priority | 1 | ✅ Wave 5 — `getServicePriorities` folds priorities, settings, the live shed stack and the recent events into one read, in the `node` scope |
| `topology` | `/topology` | 1 | ✅ Wave 5 — `getDependencyGraph`, named for what it is: the blast-radius registry behind every DELETE guard, not a service call graph |
| `pages` / `page-databases` | `/pages` | **0** | The platform indexes *external* documentation for RAG (§4) and cannot read its own wiki |
| `visualizations` | `/visualize` | **0** | Dashboards are covered, the saved visualization rows behind their panels are not |
| `saved-searches` · `sql-scripts` | `/sql/console`, Discover | **0** | "What did we run last time this broke" |
| `api-builder` · `api-catalog` | `/api/*`, `/api-catalog` | **0** | Low value for incident work; listed for completeness |
| `infra` → cost | `/cost` → Servers | **0** | `estimateCost` (`infra/service.ts:423`). Cloud spend has four tools, server spend none — the two halves of one screen |
| raw metrics | — | **0** | `ibrahim-metrics` is reachable only through pre-shaped summaries (service SLO, node axes, model stats). A custom OTLP metric somebody is paying to ingest has no read path at all |
| `applications` · `pipelines` · `k8s` · `support` · `analytics` · `datasets` · `dashboards` · `models` · `data-sources` · `cloud-accounts` | — | ✅ | Covered; gaps here are depth, not reach |
| `secrets` · `api-tokens` · `workspaces` · `auth` · `query-proxy` | — | **0, by decision** | §8. Not in this table's sense of "missing" |

### 10.3 Recommended order

Ranked by value ÷ work, and each wave is a coherent answer to one question rather than a pile of
endpoints.

**Wave 1 — close §10.1. Shipped 2026-09-21.** `searchEvents` + a `node` scope recipe + `processes`
projected onto `listContainers` + `host`/`nodeId` filters on `searchLogs`. One new file
(`tools.events.ts`), one scope kind (jsonb — **no migration**), two edits, one drawer entry on the
node page, `test/assistant-tools-waves.test.ts`. Turns "the node is offline" into "the host
rebooted at 03:12 and the agent came back at 03:14 — the containers that did not are these".

Three judgements from the build:

* **The tool defaults to a window (`now-24h`), it does not omit one.** O7's query guard lives at the
  routes and refuses an unbounded range; a tool calling the service directly is not allowed to be
  the way around that, so the default is a choice rather than an absence.
* **`q` does not reach `payload`, but the response returns it whole.** Payload is dynamically mapped
  per kind, so a searched word could meet a date in one kind and a number in another — and yet the
  boot time, the collector's error and a rollout's `rolled_back:` reason are all in there. Read it,
  never query it.
* **Empty is answered, not implied.** "No events in this window" is returned with the note that an
  event exists only where an engine wrote one, for the same reason `getNodeMetrics` refuses to
  report a silent agent as zero load.

**Wave 2 — the rest of the host story. Shipped 2026-09-21.** `getNodeCommands` · `getNodePolicy` ·
`getCollectorStatus` · `getAgentRollout`, all four in `tools.infra.ts` and all four in the `node`
scope only. No migration, no endpoint, and one new loader — `listNodeRollouts` in `infra/rollouts.ts`,
because every other serializer was already node-shaped and the rollout ones are fleet-shaped.

What Wave 1 and Wave 2 divide between them: Wave 1 explains a host that something *happened* to, from
the event store. Wave 2 explains the stuck states that leave **no event at all, because nothing
happened** — a queue nobody drained, an action never granted, a config never applied, an upgrade that
never started. Those are the ones that cannot be diagnosed by looking harder at a timeline.

Three judgements from the build:

* **`getNodeCommands` returns parameter keys, never values, and output only on failure.** A
  `run-script`'s params *are* the script; a successful `file-read` result is arbitrary host content.
  The action name answers "what was it", and the failure tail answers "why did it stop" — neither
  needs the payload, and §8's boundary would mean little if reading the history handed the model what
  executing it would have.
* **The question is answered, not the fields returned.** `getCollectorStatus` computes `configInSync`
  rather than leaving a model to compare two integers, and `null` for a host that never had a data
  plane — "ships nothing by design" and "stopped shipping" must not render alike.
* **Absent still means "not reported".** A host with no commands, no policy row and no rollout is the
  normal case, and each tool says so in its own words rather than returning an empty list that reads
  as a finding.

**Wave 3 — "why is my data missing". Shipped 2026-09-21.** `getIngestUsage` over `readUsage` +
`telemetryLimits`, and `getMetricCardinality` over `readCardinality` — `tools.telemetry.ts`, no
migration, no endpoint, no new loader. The counterpart to Wave 1 for telemetry rather than hosts,
and it lands in the three scopes where the question is actually asked: `log` and `node` get the
usage read, `service` gets cardinality. The `log` scope's guidance gained the rule that makes it
useful — **never answer "no logs match" as though it settled the question**: missing lines have
three different causes (refused at ingest, a collector that never applied its config, an agent that
was not connected) and the search bar can see none of them.

Two judgements from the build:

* **`enforced` rides on every answer, and the two refusal counters are never summed.** With
  enforcement off the guards count and admit, so `wouldRefuse` is a forecast, not a loss. A model
  that conflated them would report stored data as dropped — which is worse than not answering.
* **The cardinality samples do not leave the server.** `reason` already carries the verdict the
  samples exist to produce, so returning the values themselves would be arbitrary customer data in
  a prompt buying nothing.

**Wave 4 — incident triage depth. Shipped 2026-09-21.** `listAlertRules` · `listAlertTransitions` ·
`listRemediationPolicies` (kill switch and open maintenance windows first) · `listProbes`, in
`tools.triage.ts`, landing in the `alert`, `service` and `node` scopes. No migration, no endpoint,
one new resolver (a rule is named, not slugged).

The wave is about **silence**, which is the hardest evidence to reason about: the shipped tools
return an empty list for "nothing was configured", "nothing was allowed to run" and "nothing was
wrong" alike. Both new lists therefore report the CONFIGURATION beside the state, so the model can
name which of the three it is looking at. Two judgements: a rule that **cannot evaluate never fires
and still reads `ok`**, so `lastError` is projected and counted; and a probe's **headers and body
are withheld**, because a check's headers are where its API key lives and the question is answered
without them.

**Wave 5 — the zero-coverage modules. Shipped 2026-09-21.** Cloudflare (`tools.cloudflare.ts`: 5
reads plus a `cloudflare_zone` scope and a drawer on the zone page) and the platform internals
(`tools.platform.ts`: `getDependencyGraph` · `getServicePriorities` · `listStateMachines` ·
`listMachineInstances`), into the `datasource`, `node` and `workflow` scopes respectively. No
migration, no endpoint.

Three judgements from the build:

* **The Cloudflare tools spend somebody else's budget.** They go through the same
  `cfCached`/`consumeBudget` path the UI uses and never pass `refresh` — that is a button a human
  presses, not a decision a model makes on their behalf.
* **Edge writes are refused on the merits, not deferred.** C4 needs the version a phase was read
  at, refuses a catch-all block and refuses a rule that locks the caller out. Reproducing that
  guard chain for a model is how a site goes down for everyone.
* **`getDependencyGraph` is named for what it is.** The module is called `topology` and the graph
  is dependencies — a model handed "topology" would answer service-call questions with dataset
  edges.

Two constraints that shaped all five:

* **§9 still binds.** Prompt size is the real ceiling, so every tool above lands in the scope that
  needs it. `CORE_TOOLS` did not grow. Wave 1's `node` scope is what made Wave 2 affordable — four
  host tools in a host drawer cost the global list nothing, and the `service` and `trace` scopes are
  unchanged.
* **Every one is a read.** Nothing in any wave opens the agent command channel, writes at the edge,
  or touches a customer database, and the write tools worth adding are still the four in §7, behind
  the approval flow that already exists.

The whole set is covered by `test/assistant-tools-waves.test.ts`: registration and risk, required
subjects, scope membership, scope *exclusion* (§9's ceiling is prompt length), and the brief inputs
— a brief whose input key a tool's validator would reject opens every scoped turn with a refused
call.
