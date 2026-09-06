# CLAUDE.md — Ibrahim Platform

This file gives Claude Code immediate project context. Read it at the start of every session.

Im using supabase postgres
---

## What This Project Is

**Ibrahim** is a unified software operations platform — one UI replacing:
- GitHub Actions (CI/CD pipelines)
- Vercel / Railway (deployment hosting)
- Prefect / Airflow (workflow orchestration)
- Grafana (metrics dashboards)
- Kibana (log search and analytics)
- PagerDuty / Alertmanager (incident alerting)

Full specification: [`SYSTEM_REQUIREMENTS.md`](./SYSTEM_REQUIREMENTS.md)

**This repo is the frontend only.** The backend lives in a sibling repo — see [Backend](#backend-ibrahim-service) below. It is built and running; do not add mock data for features the API already serves.

---

## Tech Stack

| Concern | Library |
|---|---|
| Framework | Next.js 15, App Router, `"use client"` pages |
| Language | TypeScript (strict; `ignoreBuildErrors: false`) |
| UI primitives | `@base-ui/react` wrapped by shadcn in `components/ui/` |
| Styling | Tailwind CSS v4 — utility classes only, no custom CSS files |
| Server state | TanStack Query v5 — hooks in `hooks/api/`, provider in `components/providers/QueryProvider.tsx` |
| API client | `lib/api/` — fetch wrapper + typed endpoint modules + SSE helpers |
| Charts | Recharts (`LineChart`, `BarChart`, `ResponsiveContainer`) |
| Graph / flow | `reactflow` (workflow + state-machine editors), `react-force-graph-3d` + `three` (relationship graph) |
| Dashboard grid | `react-grid-layout` v2 (`ResponsiveGridLayout` + `useContainerWidth` — v2 dropped the `WidthProvider` HOC) |
| Code editors | `@monaco-editor/react` (console, script actions, DSL) |
| Client state | Zustand — `lib/store.ts` (layout), `lib/auth-store.ts` (session + active workspace) |
| Icons | Lucide React only |
| Fonts | Geist (loaded via `next/font/google`, variable `--font-sans`) |
| Animation | `motion` package (transpiled in `next.config.ts`) |

---

## Project Structure

```
app/
  layout.tsx                  Root layout — AuthProvider + QueryProvider + <AppLayout>
  page.tsx                    Overview dashboard (/)
  globals.css                 Tailwind imports + CSS variable theme tokens
  login/, register/           Auth pages (session cookie)
  apps/                       PLAN_6 Application tree — dashboard, [id] overview, deployments, releases, logs ("My Apps")
  settings/                   Workspace settings: connectors, members, API tokens
  elasticsearch/              discover · indices · health · dashboard · console
  logs/                       Platform log explorer — DiscoverView with the telemetry driver (PLAN_7 T2)
  traces/                     Trace list + [traceId] waterfall (PLAN_7 T3)
  sql/                        discover · console (PG / MySQL via query proxy)
  mongo/discover/             Mongo query UI
  observe/                    Monitored services list + [id] detail (SLO, probes, panels)
  alerts/                     Alert rules + firing table with ack/silence
  remediation/                "Auto-Fix" — self-healing policies, execution log, kill-switch, maintenance windows
  workflows/                  List · new · [id]/edit · builder (React Flow)
  state-machines/             Machine defs + instances (React Flow)
  pipelines/                  Redirect → /apps (CI now lives inside an Application)
  deployments/                Deploy targets, services, rollback
  infrastructure/             "Fleet Agents" — node registry, agent metrics, containers
  cloud/                      Cloud provider accounts + live resource inventory
  cost/                       Spend — Servers tab (/infra/cost) + Cloud tab (provider billing)
  topology/                   Service graph — Designer (illustrative) + Live VPC (real inventory)
  integrations/               "Marketplace" — installable apps + third-party connectors
  api/                        API Builder suite: builder · request · runner · mock · environments
  models/                     Model registry + new
  visualize/                  Gallery · builder · graph · view
  dashboards/                 Custom dashboard builder
  data-sources/               Connector list
  cloudflare/                 Zone list + capability probes + Workers; [zoneId] → Overview · Analytics · Threats ·
                              Firewall · DNS · Cache & Settings · SSL (C0–C5)
  kubernetes/                 Cluster registry + read model (PLAN_5 K0/K1)
  json-crack/, net-check/     Utilities

components/
  layout/                     AppLayout (Sidebar + Topbar + right panel), Sidebar, Topbar
  providers/                  AuthProvider (session bootstrap), QueryProvider
  observe/ workflow/ viz/ api/ elasticsearch/   Feature components
  alerts/                     AlertRuleLauncher (target picker: service · app · logs · traces) ·
                              rule-shared.tsx (identity, channels, templates, escalation — shared with
                              the metric sheet) · TelemetryAlertRuleSheet (logs + traces conditions)
  infra/                      Command console, command history, node policy editor (PLAN_2 P8)
  telemetry/                  CollectorStatus (T1) · LogsExplorer + LogDocDrawer (T2) ·
                              TraceWaterfall + SpanDetail (T3) ·
                              AddDataWizard + LogSourceEditor + DirectOtlpSetup + CopyBlock (T6)
  cloud/                      shared.tsx (providers, AccountPicker, MiniChart) · CloudAccountsModal · CloudResources · CloudCost
                              — shared by /cloud, /cost and /topology; never duplicate these
  cloudflare/                 shared.tsx (mark, probe badges, zone badges, CapabilityGate, number formatting) ·
                              CloudflareConnectPanel (/settings tab) · DnsTable · SslPanel · CachePanel ·
                              AnalyticsCharts + ZoneTrafficTiles (both take an optional `host`) ·
                              ThreatsTable · AppDomainStrip (the /apps seam) · FirewallPanel (CF rules,
                              NOT components/settings/FirewallPanel.tsx — different object, same word)
                              — the credential is a cloud account; never add a second CF store
  k8s/                        Connect dialog, resource table, detail panel, operation dialog, shell, bindings (PLAN_5 K0–K2)
  remediation/                Policy builder, execution detail, kill-switch (PLAN_2 P4)
  ui/                         shadcn components — DO NOT edit these directly

hooks/api/                    One TanStack Query hook module per backend domain
  queryKeys.ts                Central query-key factory — always use it
  useInfra.ts, useAlerts.ts, useWorkflows.ts, ...

lib/
  api/
    config.ts                 API_ORIGIN / API_BASE from NEXT_PUBLIC_IBRAHIM_API_URL
    client.ts                 fetch wrapper: cookies, X-Workspace-Id, Idempotency-Key, ApiError
    endpoints/                Typed modules (infra, alerts, workflows, observe, ...) → `api.*`
    realtime.ts               SSE: POST /realtime/ticket then EventSource
    errors.ts, types.ts, workspace.ts
  auth-store.ts               Session + active workspace (registers workspace getter)
  store.ts                    Layout store: right panel + sidebar selection
  utils.ts                    cn() helper only
```

---

## Key Patterns

### Adding a new page

1. Create `app/<route>/page.tsx` with `"use client"` at the top.
2. Page receives no props — read sidebar selection from `useLayoutStore()` if needed.
3. Add a navigation link to `components/layout/Sidebar.tsx`.
4. Wrap page content in `<div className="p-6 space-y-6">` to match existing spacing.
5. Fetch through a `hooks/api/use*` hook — never call `fetch` from a component.

### Calling the backend

Three layers, in order. Do not skip one.

```ts
// 1. lib/api/endpoints/<domain>.ts — typed request functions, exported via `api`
export const infra = {
  nodes: {
    list: (q?: ListQuery) => get<Paginated<InfraNode>>("/infra/nodes", { query: q }),
  },
};

// 2. hooks/api/use<Domain>.ts — TanStack Query wrapper, keys from queryKeys.ts
export function useInfraNodes(args?: ListQuery) {
  return useQuery({ queryKey: queryKeys.infraNodes(args), queryFn: () => api.infra.nodes.list(args) });
}

// 3. page/component — consume the hook
const { data, isLoading, error } = useInfraNodes();
```

The client handles auth (session cookie, `credentials: "include"`), workspace scoping
(`X-Workspace-Id` from the auth store), and `Idempotency-Key` on POST/PUT/PATCH/DELETE
automatically. Errors arrive as `ApiError` with the shared `{ error }` envelope.

Mutations must invalidate via `queryKeys`, not by refetching manually.

### Realtime (SSE)

`EventSource` cannot set headers, so streams use a short-lived ticket:

```ts
const ticket = await createTicket(["infra:nodes"]);   // POST /realtime/ticket
const close = openStream(path, ticket, { events: { ... } });
```

Always keep the returned `close()` handle and call it in the effect cleanup.

### Using the right panel (detail drawer)

```tsx
const { setRightPanel, closeRightPanel } = useLayoutStore();
// Open:
setRightPanel("Panel Title", <MyDetailComponent />);
// Close:
closeRightPanel();
```

The panel slides in from the right at `w-80`. Keep panel content scroll-safe.

### Sidebar context (selected source/index)

```tsx
const { selectedSource, selectedSourceType, selectedIndex } = useLayoutStore();
```

Pages should respond to `selectedSource` to show relevant data for the active connection.

---

## Component Conventions

### Cards
```tsx
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
```
Standard layout unit for all content blocks.

### Buttons
- Primary action: `<Button>` (default variant)
- Secondary: `<Button variant="outline">`
- Icon only: `<Button variant="ghost" size="icon">`

### Badges for status
```tsx
// Connected / active
<Badge variant="outline" className="border-emerald-500 text-emerald-500">connected</Badge>
// Error / critical
<Badge variant="outline" className="border-destructive text-destructive">error</Badge>
// Warning
<Badge variant="outline" className="border-amber-500 text-amber-500">warning</Badge>
```

### Empty states
Use a centered `<div>` with a Lucide icon, heading, and muted description text.

---

## Critical Gotchas

### `Select` uses `@base-ui/react`, NOT Radix

The `onValueChange` callback signature in `@base-ui/react` is:
```ts
onValueChange?: (value: string | null, event: Event) => void
```

**Always guard against null:**
```tsx
// CORRECT
<Select onValueChange={(v) => onChange("field", v ?? "")}>

// WRONG — TypeScript error
<Select onValueChange={(v) => onChange("field", v)}>
```

### Dark mode is the default

`app/layout.tsx` sets `className="dark"` on `<html>`. Design all new UI for dark mode first. Light mode is available via CSS variables but is not the primary target.

### No `src/` directory

All app code lives directly under `app/`, `components/`, `lib/`, `hooks/`. Do not create a `src/` folder.

### CSS variables for theme tokens

Never hardcode colors. Use:
```
bg-background, bg-card, bg-muted, bg-muted/50
text-foreground, text-muted-foreground
border-border, border-border/60
text-primary, bg-primary/10
text-destructive, bg-destructive/10
text-emerald-500 (connected/success)
text-amber-500   (warning)
```

### TypeScript build errors fail the build

`ignoreBuildErrors: false` in `next.config.ts`. Fix all type errors before marking work done.

---

## Data (Current State)

**The backend is real and wired.** Nearly every page reads from `hooks/api/*` against
`ibrahim-service`. Default origin `http://localhost:3000`, overridable with
`NEXT_PUBLIC_IBRAHIM_API_URL`.

Remaining mock surfaces (do not treat as the pattern to copy):

| File | Why still mock |
|---|---|
| `lib/api-mock.ts` | API Builder mock-server feature — mock data *is* the feature |
| `app/api/mock/`, `app/api/runner/`, `app/api/request/` | Same — Postman-style tooling |
| `lib/data-sources.ts`, `lib/mock-viz.ts` | Static catalogs / sample viz specs |
| `app/visualize/page.tsx` | Gallery samples |

New pages must call the API. If an endpoint is missing, add it to the backend rather than
seeding a mock array here.

---

## Backend (ibrahim-service)

Separate repo: `../../backend-service/ibrahim-service` (relative to this project).

- Stack: TypeScript · Fastify 5 · Drizzle (PostgreSQL) · BullMQ (Redis) · Elasticsearch event store · S3-compatible storage
- Spec: `Backend.md` · execution plan: `PLAN.md` + `plans/00..17` · API surface: `API_IBRAHIM.md`
- One module per domain in `src/modules/<feature>/` (routes · service · schemas · scheduling + engine files)
- Engines built: workflow runner (isolated-vm sandbox), alert evaluator, pipeline runner, deployment runner, state-machine engine, observe scraper/probes
- Infrastructure: node registry, agent enroll + metric ingest, WSS command channel, browser terminal (agent pty + SSH bridge), file browser + presigned chunked transfer, k8s introspection, cost
- Load shedding: `src/modules/shedding/` — service priority graph, hysteresis controller, shed/restore event log
- Agent prototype: `agent/ibrahim-agent.mjs` (Node, poll loop, Linux/Docker only)

When a frontend change needs a new field or route, change the backend module first, then the
matching `lib/api/endpoints/*` type.

---

## Integrations / Settings Configuration

The `/settings` page persists connectors through `api.dataSources.*` (secrets go to the backend
vault, never to the browser). It configures:

| Connector | Primary auth field |
|---|---|
| Elasticsearch | Node URL + (Username/Password OR API Key) |
| PostgreSQL | Host, Port, Database, Username, Password, SSL Mode |
| MySQL | Host, Port, Database, Username, Password, SSL |
| MongoDB | Connection URI OR (Host/Database/AuthSource/User/Pass) |
| Bearer Token | Token value, Base URL, Header name |
| Telegram | Bot Token, Chat ID, Parse Mode |

The `Select` component in settings uses `@base-ui/react` — see the null-guard gotcha above.

---

## Build Status

"Live" = wired to the backend API.

| Module | Route | Status |
|---|---|---|
| Auth (login/register/session) | `/login`, `/register` | Live |
| Overview | `/` | Live |
| ES Discover / Indices / Health / Dashboard / Console | `/elasticsearch/*` | Live |
| ES index settings editor (replicas, refresh, ILM, blocks, slowlog) + index actions (refresh · flush · forcemerge · open/close · rollover · split/shrink) | `/elasticsearch/dashboard` → Edit settings | Live |
| SQL Discover / Console | `/sql/*` | Live |
| Mongo Discover | `/mongo/discover` | Live |
| Observe (services, SLO, panels) | `/observe`, `/observe/[id]` | Live |
| Alerts | `/alerts` | Live |
| Log + trace alert rules (`logs` / `traces` condition kinds) | `/alerts` → New alert rule → Logs · Traces, `/logs` → "Alert on this search", `/traces` → "Alert on these spans" | Live — PLAN_7 × alerts. Two more condition kinds in the shipped alerts module: no second engine, no table, and no data source — they read `ibrahim-logs` / `ibrahim-traces` through the same `buildQuery` the explorers search with, so the rule IS the search (query bar text + structured filters, pinned scope included). A log rule counts matching lines (0 is a valid answer — "the logs went quiet" is alertable) or distinct values of a field; a trace rule measures error spans, error rate, p95/p99/avg latency, spans or distinct traces, with `spanKind: server` the way a rule says "we are failing" instead of "something we call is failing". A rate or latency over an empty window is an eval error, never 0. `components/alerts/rule-shared.tsx` holds everything a rule editor needs that is not its condition — identity, channels + templates, escalation — and the metric sheet uses the same pieces; never duplicate them |
| Workflows + DAG builder | `/workflows/*` | Live — WORKFLOW_DAG W1 |
| Workflow runs (workspace feed, live DAG, Gantt, per-task logs, retry/skip/mark-success) | `/workflows` → Runs tab, `/workflows/runs/[runId]` | Live — WORKFLOW_DAG W0 + W2 |
| Large task outputs (DataRef spill, dataset preview/download, `sql_transform`) | `/workflows/runs/[runId]` → task panel, builder | Live — WORKFLOW_DAG W3 |
| Fan-out, pools, executors (node · k8s Job · docker · `container`) | builder → task inspector, `/workflows` → Pools | Live — WORKFLOW_DAG W4 + W5 |
| Logical intervals, backfill + coverage grid, catchup, SLA | builder → Backfill, run detail | Live — WORKFLOW_DAG W6 |
| Sensors, subworkflows, cross-workflow trigger | builder → task inspector, trigger picker | Live — WORKFLOW_DAG W6 |
| Model task (`kind: model`) — any graph asks a registry model one question; the answer is the task output (`tasks.<id>`), JSON or text | builder → task kind "Model", `/workflows/new` → "Classify with a model, then route" | Live — WORKFLOW_DAG W8. The general tier under `support_ai`: governance is borrowed from the assistant (kill switch, self-hosted-only policy, chat capability, vaulted key), so it always runs inline. A dry run renders the prompt and spends nothing; `responseFormat: json` is prompt-and-parse with one corrective retry. Each call writes a `model.workflow_call` metric, so workflow spend shows up in model stats and the `model` scrape driver |
| Code tier (YAML DSL), versions + diff + rollback, git sync, templates, Airflow/Prefect import | builder → Code tab, `/workflows/new` | Live — WORKFLOW_DAG W7 |
| Fan-out (`mapOver`), concurrency pools, blast radius | `/workflows` → Pools tab, task panel → Instances | Live — WORKFLOW_DAG W4 |
| Executors: Fleet Agents host · k8s Job · docker · `container` tasks (+ dual control) | Builder → task "Runs on" | Live — WORKFLOW_DAG W5 |
| Script task from a path on the target (`source: file`) + venv / pre-command prologue | Builder → script task → Program · Before running | Live. Needs a non-inline executor; input arrives as `IBRAHIM_INPUT`, output by printing `IBRAHIM_RESULT <json>`. Path, args and prologue are all inside the dual-control approval hash, so editing any of them revokes it |
| State Machines | `/state-machines` | Live |
| Pipelines | `/pipelines` | Redirect → `/apps`. CI is an Application concern now; the `/projects` backend is unchanged |
| Builds (dispatch · cancel · retry · artifacts) | `/apps/[id]/pipeline` → Builds | Live |
| Test results: `test-report` step parses JUnit XML out of the job container into `test_runs` (counts + failing cases only), per-step counts on the run row and the canvas | `/apps/[id]/pipeline` → Builds → run panel · canvas step card | Live — PLAN_11 §17. Parser is hand-written (`pipelines/junit.ts`): it never resolves an entity or a DOCTYPE, so a hostile report cannot XXE or billion-laughs the runner. Counts come from the `<testcase>` elements, with the suite attributes used only for a summary-only file. Paired with the step-level `always` flag (GH `if: always()`), so a report step still runs after the test command exited non-zero — `always` is refused for `deploy`/`docker-push`, so it can never ship something a failed stage produced |
| Deploy targets: all six implemented — `vercel` · `railway` (hosted, immutable-deployment model) · `docker_swarm` beside `kubernetes` · `ssh` | `/deployments` → Targets → New target · Test | Live — PLAN_11 R4, no migration. `deployments/providers.ts` (Vercel, Railway) + `deployments/swarm.ts`; the registry holds no stub. Timeline events needed no work — `runStrategy` is driver-agnostic. A Vercel deployment id is what `imageRef` is to a container target and `promote()` is an alias move, so §22's "never rebuild between environments" holds through someone else's API; anything not production deploys as a **preview**, because the preview is the immutable thing that gets aliased later. The provider id lives on `DeployContext`, not a new column. `TrafficRouting` gained `none`: Vercel and Railway cannot split traffic at all, and calling that `replicas` would be a quieter version of the lie R3 ended — Swarm genuinely is `replicas` and approximates by task count. `swarmUpdateSpec` **reads and edits** the existing service spec because Swarm's update replaces the whole thing, so a naive write would delete the service's networks, mounts and placement constraints; the manager host is user input and goes through `assertPublicTarget` before a socket opens. The target dialog previously offered one secret box and no `config`, so an ssh or swarm target created there could never connect — it now asks per type, refuses partial Swarm TLS up front, and the table has a Canary routing column fed by R3's probe |
| Model-proposed pipelines: `POST /applications/detect/pipeline` — the workspace model proposes a pipeline for what detection found, shown as a **diff against the deterministic template** before it is accepted; the wizard's "What are you deploying?" answer biases detection and picks the starting template | `/apps/new` → step 4 "How it gets built" | Live — PLAN_11 R5 §9/§38, no migration. The safety is `enforcePipelineInvariants` in `applications/generate.ts`, not the prompt: it re-pins the registry reference, the deploy environment, the trigger branches and the runner image (known aliases only), maps GH spellings (`actions/checkout@v4` → `checkout`) and drops steps that are not builtins, strips `always`/`continueOnError` off shipping steps, and drops an `http-test` unless the SERVER already knows a verified URL for that environment. Then the shipped `normalizePipelineDef` (zod + `validateDag`) decides. The call is `runOneShotJson`, so there is no second kill switch or credential — and every failure path (assistant off, unparseable answer, rejected graph) falls back to the template with a `fallbackReason` the wizard prints. Applying sends back the **reviewed** definition to be re-pinned, never re-generated, and writes `branchRules` in the same update, because a definition installed without them builds on a push and deploys nowhere |
| Per-release static assets: `publish-static` step + `GET /assets/:projectId/*` (public, root-mounted) — deployment A's hashed files stay served after deployment B goes live | `/apps/[id]/settings` → Advanced → asset store; the step is added automatically for Next.js / Nuxt | Live — PLAN_11 R6 §30, no migration. Objects live under `app-static/<projectId>/bundles/<runId>/…` with a manifest each and one `index.json` per project; retention prunes by deleting what a pruned **manifest** names, since that is the only record of what was written. Resolution walks the retained bundles newest-first and **falling through to an older one is the feature** — that is a tab still running the previous release; the response is `immutable` with `x-ibrahim-asset-stale` saying which case it was. Paths are normalized before they touch a key (traversal, encoded traversal, backslashes, null bytes → 404). Only content-hashed stacks are wired up: a framework that rewrites `main.js` every build would make the fallback serve the WRONG file. The platform cannot point the browser here on the app's behalf — `assetPrefix` is baked in at build time — so the pipeline exports `ASSET_PREFIX` to the build step and the Settings card shows the one line of config that reads it |
| Traffic + safety: real weighted canary routing (`ingress-nginx` canary-weight annotation · Traefik weighted service), probed per target; metric-based canary analysis with auto-rollback; graceful shutdown (`services_deploy.drain`) | `/apps/[id]` + `/apps/[id]/deployments` → canary strip · `/apps/[id]/scaling` → Advanced → "Finish in-flight requests" | Live — PLAN_11 R3 §27/§29, migration `0044`. The routing capability is probed on `POST /deploy-targets/:id/test` (IngressClass controllers) and cached on `config.trafficRouting`, the way Cloudflare capabilities are. The point is not the annotation but that a driver returns a `TrafficShift` carrying **`honored`**: every fallback — no controller, no canary Ingress, a failed patch — scales replicas instead, reports `honored: false`, and says why. The strip renders an approximation as "2 of 5 instances", never "40% of traffic"; the shipped UI implying a weight the cluster ignored is what R3 existed to end. Analysis is **opt-in** (`canary.analysis`) and reads `ibrahim-traces` server spans (a client span is us calling someone else — counting those would let a noisy dependency fail our canary), falling back to the `requests`/`errors`/`latency` metric keys; absolute *and* baseline-relative ceilings both apply, and a baseline too thin to compare is skipped rather than failed. `inconclusive` holds at the current weight for `maxExtraHoldMinutes`, then `onInconclusive` decides — default `fail`, because a release nobody could verify must not ship on the grounds that nothing objected. A failed analysis finishes the deployment `unhealthy`, reusing the shipped auto-rollback path. Emits `TrafficShifted` + `CanaryAnalysis` |
| Supply chain: `scan` step (container · filesystem · secrets · dependencies) + `scan_runs` · per-artifact `sha256` in `artifacts` · `releases.scan_summary` · optional cosign signing (`releases.signature`) | `/apps/[id]/pipeline` → step "What to scan / Stop the build at" · build panel → Security card · `/apps/[id]/releases` severity badge · `/settings` → Signing | Live — PLAN_11 R2 §12/§21/§42, migration `0043`. One Trivy image covers all four kinds — it reads the same lockfiles `npm audit`/`pip-audit`/`govulncheck` do, so three ecosystem toolchains buy nothing. The scanner runs in its **own** container with an empty `Env` and **no docker socket**: a container scan exports the image to a tar and hands the scanner that, because mounting the daemon socket would give root on the runner host to whatever `with.image` names. Image pinned (`PIPELINE_SCANNER_IMAGE`), vuln DB on a named volume. The gate is enforced in the runner: a `scan` that gates refuses `always` and `continueOnError` in the schema *and* at execution, `failOn` defaults to `high`, and a scan that could not run fails the step rather than reporting clean — an advisory scan spells itself `failOn: 'none'`. The enterprise template's `npm audit … || true` is replaced by real scans, and the image is scanned **before** the push. Signing is a workspace vault key, never a pipeline secret (those go into every job container), and signs the digest, not the tag; Rekor upload is off by default. `upload-artifact` hashes the bytes on the way to S3 and emits `ArtifactCreated` |
| Step control plane: per-step `retry { attempts, backoffSeconds }` · `timeoutSeconds` · `continueOnError`, and per-job `resources { cpus, memoryMb, diskMb }` | `/apps/[id]/pipeline` → step panel "When this step fails" · canvas badges · Advanced "how much machine each job gets" | Live — PLAN_11 R1 §43/§16. All optional and defaulting to today's behavior, so every stored definition keeps working; GH spellings (`timeout-minutes`, `continue-on-error`) and the shorthand `retry: 3` parse too. `continueOnError` is refused on `deploy`/`docker-push` by the schema *and* re-checked in the runner, so a definition written straight into the column cannot let a failed release count as a pass. A shell step's timeout is an in-container POSIX watchdog (`timeout(1)` is not portable across the runner images) plus a host-side race that bounds the host-side builtins; a disk request degrades to "no cap" with a log line where the storage driver cannot enforce quotas. The run row records `attempts`, which is how the canvas says "passed on retry 2". `test-report` now also emits `TestCompleted` |
| Job services: `services:` on a job — sidecar containers (Postgres, Redis, Kafka) on a private per-job bridge network, reachable by service id as a hostname, `<ID>_HOST`/`<ID>_PORT` injected | builder → job card "Services", pipeline YAML | Live — PLAN_11 §18. Readiness is decided host-side through the Docker API (`ready.logContains`, or the image's own HEALTHCHECK), never by shelling into the job container. A sidecar that never becomes ready fails the job with its own logs. Service env is its own `env` block only — pipeline secrets are not poured into a Postgres fixture |
| Post-deployment tests: `http-test` step — wait for a health path, then replay a request list against the deployed environment with status/body assertions and retries | builder → step "Base URL", enterprise template staging job | Live — PLAN_11 §19. Runs on the host through the shared `guardedFetch` egress guard, so a pipeline definition cannot probe the platform's own network or a metadata endpoint; an internal staging host needs a workspace egress allow-list entry |
| Releases: one immutable row per successful build (`releases`, migration `0042`) — version, commit, registry reference + digest, artifact keys, test roll-up; `deployments.release_id`; promote the same release to another environment; revoke | `/apps/[id]/releases`, `GET /releases`, `POST /services-deploy/:id/deploy` with `releaseId` | Live — PLAN_11 §21/§22. Created lazily and idempotently per run: a `deploy` step mints one mid-run (Build → Artifact → Release → Deployment), a run without one gets it on success. Promotion sends only the id and the server reads the version and commit off the release, so staging → production ships the same artifact instead of rebuilding it; rollback carries the previous deployment's `release_id`. The only mutation is available → revoked, which blocks future deploys and touches nothing already running |
| Where an application runs: deploy-target picker in the New Application wizard and on the Environment tab, plus a Deploy-blocked banner | `/apps/new` → "Where it runs", `/apps/[id]/environment` → Deploy rules, `/apps/[id]` | Live — no backend change; `POST /applications` and `PATCH /applications/:id/environments/:envId` already took `targetId` and nothing asked for it, so every wizard-made app had `targetId: null` on all its environments and the first Deploy could only answer `target_required`. `components/apps/DeployTargetPicker.tsx` is the one picker both places use. After provisioning the deploy service holds the target, so the Environment tab says the change moves environment-scoped operations (scaling, domains, shell) and not a live deployment, rather than implying it can move a running app. `/deployments` also reads `?tab=` now, because every "create a target first" pointer landed on the empty Deployments table |
| Workspace default deploy target — `deploy_targets.is_default`, the New Application wizard preselecting it, and a one-click "Use `<node>`" when the workspace has no target but an enrolled Fleet Agent | `/deployments` → Targets → Make default · `/apps/new` → "Where it runs" | Live — migration `0046` (`is_default` + a partial unique index, so two rows can never both claim it). A hosted platform never asks "which machine" because it owns them all; we own none, so the host must be named — but **once per workspace, not once per application**, and asking on every wizard was the defect. `resolveDefaultTargetId` answers with the flagged target, else the workspace's only target, else null — one target is not a guess, several without a flag would be. The first target a workspace creates takes the flag. The fallback is applied SERVER-side on `POST /applications` and `POST /applications/:id/environments`, so any client benefits, and again in `provisionApplication` — which **writes the resolved target back onto the environment**, rescuing every app created before the wizard asked without a backfill migration. No backfill for existing workspaces on purpose: a single-target workspace is already covered by the resolver, and picking one of several would be inventing an answer. The zero-target path offers the enrolled agent node directly because an `agent` target needs no credential to create; it does **not** grant that node `run-script` — Test says what is still missing |
| Fleet Agent deploy target (`agent`) — deploy onto a host that already runs an agent, over the signed command channel instead of sshd | `/deployments` → Targets → New target → fleet agent; approval on `/deployments` → Services → the service card | Live — migration `0045` (`deploy_target_type` gained `agent`). `deployments/agent.ts` runs the SAME `deployScript` the ssh driver runs, but as a `run-script` command: the node's allowlist, the workspace kill-switch, the Ed25519 envelope and the `node.command_issue` audit row all apply, and there is deliberately no second exec path. The credential is the node's enrollment, so the target takes **no secret** — a second one would mean two answers to "may we run this here". `test()` opens no socket (the agent dials us): it checks enrollment, liveness and whether the policy allows `run-script`, because reporting `ok` in front of a locked door is worse than reporting nothing. Dual control is real and pre-taken: `run-script` is a DUAL_CONTROL action and a 3am rollout has nobody to ask, so `POST /deploy-targets/:id/approve-script` records `{approvedBy, approvedAt, scriptHash}` per service — an admin who is **not** the service's creator — and the driver recomputes the hash at deploy time, so editing the script revokes the approval and the deploy fails closed. `run-script` returns one result rather than a stream, so the deployment log fills in when the script finishes and the driver says so. Traffic: `none` — one host, one container, no weight to honour. `test/deployments-agent.test.ts` |
| Traffic analytics (visitors, pages, referrers, devices, geo) | `/apps/[id]/traffic` | Live |
| Build settings (branch rules, concurrency, webhook, build secrets, delete pipeline) | `/apps/[id]/settings` | Live |
| Advanced disclosures (§14/§40 as one component, never a global mode) | `/apps/[id]`, `→ scaling`, `→ deployments`, `→ settings` | Live — PLAN_11 R5. `components/apps/AdvancedSection.tsx`; applied only where there is an object underneath to reveal |
| Git connections · Edge firewall rules (platform, not Cloudflare) | `/settings` → Git · Edge Firewall | Live |
| Server egress allow-list (§22.4) | `/settings` → Server Egress; the CORS notice in `/api/request` and the catalog's Try it | Live — `GET/POST/DELETE /egress-allowlist`, no migration (`egress_allowlist` shipped with the guard and had no API). It answers the one failure the browser send cannot: a local service that returns no `Access-Control-Allow-Origin` is unreadable from the page — the request succeeded and the browser threw the answer away — while the proxy has no origin and could read it, if the SSRF guard let it. So a CORS-blocked send now offers "allow this host and send from the server" inline, and Settings holds the durable list. **Admin**-gated and audited, because an entry widens what any member can make the SERVER fetch, and refused outright for link-local (`169.254.169.254` is a credential endpoint, never a dev server), the metadata hostnames, any block containing them, and a prefix under `/8` — that would switch the guard off rather than open a host. The UI never claims the server *will* reach the host: a deployed API server's `localhost` is its own machine. Distinct from `/settings` → Edge Firewall, which is inbound |
| Deployments | `/deployments` | Live |
| Fleet Agents (node registry, agents) | `/infrastructure` | Live |
| Cloud (accounts, resource inventory) | `/cloud` | Live |
| Cost (server estimate + provider billing) | `/cost` | Live |
| Topology (Designer + Live VPC graph) | `/topology` | Live — Designer figures are illustrative |
| Marketplace (installable apps, connectors) | `/integrations` | Live |
| API Builder suite | `/api/*` | Live (mock-server feature is mock by design) |
| API Catalog explorer + "Try it" console + Add to collection | `/api-catalog`, `/api-catalog/[ref]` → Try it · Add to collection | Live — PLAN_4 P2 × §15.1. "Try it" is the SAME console as `/api/request`, not a lookalike: the URL bar, Params/Headers/Body/Auth tabs, send-mode picker and response pane come from `components/api/request-parts.tsx` and `lib/api-send.ts`, which the request tool now imports too — one editor, so a reader who tries an operation and then saves it is not learning a second UI. The fields arrive seeded from the specification (`lib/api-catalog-request.ts`: path/query/header parameters, a body from the example or built from the schema, an auth SHAPE from `securitySchemes` and never a value), and path parameters get their own tab because a spec writes them as `{id}`. Sending server-side needed `POST /api-requests/send` — an ad-hoc send with nothing stored behind it, running the shipped `sendHttp` so the SSRF guard, auth application and timeout are unchanged; documenting an operation is not the same act as saving a request, and the previous shape made a read-only look at a spec write into somebody's collection. "Add to collection" takes one operation (with whatever the reader edited) or the whole revision, foldered by the spec's own tags — never an invented grouping — upserting by a catalog-derived id so adding twice updates rather than duplicates, and offering to write the server as `{{base_url}}` so the collection outlives one revision's server list |
| Models Registry + builder | `/models`, `/models/new` | Live |
| Model registry metadata (stage · framework/runtime · container image · deps · git context · lineage ids · eval metrics · governance) persisted per model **and per version** | `/models/new`, `/models` → API panel → Registry | Live — PLAN_8 P5 slice. `registry` jsonb on `models` + `model_versions` (migration `0029`); a new version inherits the model's metadata unless it sends its own |
| Model sources: 17 providers incl. Ollama and any OpenAI-compatible endpoint (vLLM · LM Studio · LiteLLM · TGI), per-model `baseUrl`, catalog-driven picker, connectivity probe + model discovery | `/models/new` → External provider, `/models` → API panel → Upstream | Live — `GET /models/providers`, `POST /models/providers/test`, `POST /models/:id/test` |
| Model ↔ Observe seam: "Monitor this model" creates a monitored service on the `model` scrape driver | `/models` → API panel → Monitoring, `/observe/[id]` | Live. Aggregates the `model.predict` / `assistant.message` documents already in `ibrahim-metrics` onto the reserved `requests`/`errors`/`latency` keys, so SLO status, uptime, error budget, panels, alert rules and the assistant's `getServiceMetrics` all work over a model. `POST /models/:id/monitor` is idempotent; the driver is not offered in the service form — a model service is created from the registry, like a promoted telemetry one |
| Analytics semantic layer + query model (`semantic_fields`, `dataset_joins`, `POST /analytics/query`) | `/datasets/[id]` → Fields · Explore | Live — PLAN_12 D0, migration `0047`. A chart never sends SQL: it sends `{ dimensions, metrics, filters, orderBy, limit, timeRange }` naming semantic fields, and `analytics/plan.ts` resolves every name before a compiler sees it. `analytics/sql.ts` emits PostgreSQL/MySQL with **every caller value bound** and every identifier quoted by us; the dataset's own query becomes the `FROM (…) AS _ds` subquery, so `query-proxy`'s read-only transaction, LIMIT wrap, `statement_timeout` and pool still apply — no new path to a customer database. `analytics/es.ts` compiles the same plan to aggregations and **refuses** what ES cannot express (joins, offset, calculated expressions) rather than approximating. A dataset with no curated rows still plans off its derived `datasets.fields`, so every dataset that worked before gained the model for free; curated always beats derived, so re-deriving never clobbers a label. Calculated fields go through one tokenizer (`expr.ts`) used twice — allow-list validation at write time, identifier qualification at compile time — and aggregates are refused inside an expression because `agg` owns that. §8's execution log is an `analytics.query` event plus an `ibrahim-metrics` latency point, not a Postgres table. Refusals over approximations throughout: `median`/`percentile` on MySQL, a filter on an aggregated value, a granularity on a non-date field, ordering by an unselected column, a cross-source join. `test/analytics-plan.test.ts` |
| Dashboard Studio (drag · resize · undo/redo · duplicate · copy/paste · lock · inline charts · properties rail) | `/dashboards?id=` → Edit | Live — PLAN_12 D1, no migration (`panelSchema` gained `locked`; `dashboards.panels` was already jsonb). `react-grid-layout` v2 through `components/dashboards/DashboardGrid.tsx`, and **one grid serves both modes** — view mode is the same grid with every item `static`, so a viewer sees exactly what the editor arranged instead of a second layout engine's opinion of it. `useDashboardEditor.ts` treats the dashboard JSON as the document: every edit makes a new one, undo/redo is a stack of them, and a debounced `PATCH` writes whichever is current — mutations run outside React's state updaters so StrictMode cannot double-push or double-save, and `dirty` is not cleared while another edit landed mid-flight. Only the **widest breakpoint writes back**: the narrow layouts the grid derives are a rendering convenience, and saving them would rewrite a desktop dashboard because a phone opened it. A panel the server has not stored yet does not fetch, so adding one never flashes a 404 mid-autosave. `AddPanelDialog` builds a chart from a dataset inline, ending the shipped dead end where an empty dashboard demanded a saved visualization first; `PanelInspector` picks axes from the D0 semantic layer. §9's align/group/bring-to-front are deliberately absent — on a compacting 12-column grid alignment is what the grid does and z-order means nothing; lock is the one that translates |
| Visualization registry + the missing panel types (KPI · gauge · table · pivot · leaderboard · combo · text · image · divider · iframe) and per-chart configuration (§11) | `/dashboards?id=` → Edit → Add panel · properties rail; `/visualize/builder` (charts only) | Live — PLAN_12 D2, migration `0048` (three additive changes: the `viz_type` values, a `static` value on `viz_query_mode`, and `visualizations.config` + `visualizations.query`). `components/viz/registry.ts` is the one table saying what a form is for, what it consumes (`capabilities`) and what draws it — the properties rail, the panel picker and the panel frame read it instead of switching on a type, so a new form is one entry and no edit to the dashboard core; `ChartRenderer` became the registry's recharts-backed entry rather than a switch every panel passed through. **`query` and `config` are separate columns on purpose**: what a panel ASKS (a D0 analytics model, planned and aggregated in the database) and how it is DRAWN (§11 — legend, axes, labels, tooltip, grid, colours, number format, per-type block) are different objects with different validators, and folding one into the other is how a formatting change quietly becomes a query change. A **static** panel declares itself — `queryMode: 'static'` is required for text/image/divider/iframe and refused for everything else, re-checked on the merged shape in PATCH, so a text panel can never be stored pointing at a dataset it will never read, and it never fetches. **Paging is a request over the panel's own model, never beside it**: `page` names a limit, an offset and a sort key the model already selects, refuses any other key, and is refused outright on a panel with no model — paging a raw dataset result would page rows the source had already truncated. The text panel renders text, never HTML, and an iframe URL must be https and is sandboxed. `test/viz-panels.test.ts` |
| Dashboard filters · cross-filtering · pages · drill-down · click interactions | `/dashboards?id=` → filter bar · page tabs · Edit → Filters · panel rail → Drill path / Clicking a mark | Live — PLAN_12 D3, migration `0049` (`dashboards.pages` + `dashboards.filters`, both jsonb, both additive). One rule shapes the phase: **a request carries values, never structure.** A filter's field, operator, dataset and scope are read from the stored definition; a drill request names a LEVEL INDEX and the hierarchy is read off the panel's own `config.drill.levels`; the only thing a caller contributes is what a reader could already have picked. A cross-filter is the one place a field name travels from the client, and the planner resolves it against the same semantic layer as everything else, so the worst a crafted request achieves is filtering by a column it could already read. **Pages compile, never migrate** — a pre-D3 row has empty `pages` and reads as one page named "Overview" (the WORKFLOW_DAG precedent), and `dashboards.panels` survives as the flattened projection, derived on write and never read back, so a client that predates pages still renders every panel. Panel ids are unique dashboard-wide because the data route addresses a panel by id alone. **A filter that cannot reach a panel says so**: another dataset or no query model ⇒ `filtersSkipped` in the response and a line on the panel, and the raw-dataset path refuses a filter outright rather than returning unfiltered rows that look filtered. A half-open range compiles to the one comparison it implies, not a fabricated bound. Filter options come from the planner (`GET /dashboards/:id/filters/:filterId/values` — distinct values, or min/max for a range), so no value list goes stale. On the share link a filter is serialized without its `datasetId`/`field`, the reasoning that already strips a variable's source query. Cross-filter over-fetching is answered by the query cache, not a coalescer — identical questions share one request; different ones were always different queries. `test/dashboard-filters.test.ts` |
| Per-dashboard sharing (grants) · signed embedding · white-label embed page | `/dashboards?id=` → Share → People · Public link · Embed; `/embed/dashboards#token=…`; `public/embed/embed.js` | Live — PLAN_12 D4, migration `0050` (`dashboard_grants` + `dashboard_embeds`). **No grants means nothing changed**: every dashboard that exists has no grant rows and the workspace role alone decides, exactly as before — a dashboard becomes restricted the moment somebody shares it, a deliberate act, not a table appearing and hiding everyone's work. **A grant narrows, never widens** (`role ∩ grant`), so granting `admin` to a viewer leaves them a viewer; two exceptions are stated rather than pretended away — the author keeps their own dashboard, and a workspace admin is not locked out because they administer the grants and an unkeepable guarantee is worse than none. No access ⇒ **404, not 403**: a restricted dashboard must not be enumerable by its error. Effective access rides back on `GET /dashboards/:id` so the studio offers only what would not be refused. **The embed's signature is the capability** — a compact JWS (HS256) minted by the HOST with the embed's key, so we never learn who their customer is and their customer never holds a credential of ours; `kid` picks the key before the payload is believed, one 401 answers both a bad signature and an unknown embed, lifetime is capped at 24h **at verification** (not only at mint, because we do not mint the ones that matter), and revoking drops the key so tokens already in someone's page stop working. No `secret_ref` column: the vault is addressed by (ownerType, ownerId, key), so the row's id IS the reference. **Pinned filters apply server-side in one direction** — viewer, then token, then embed; later wins, so an embed narrows at mint time and can never be widened from inside the iframe, which is what makes one dashboard safe to show to each of a customer's customers; a pinned filter's option list is refused outright. An embedded viewer gets what DRAWS a panel and never where it comes from (no dataset id, no query model, no SQL; a saved viz is resolved server-side), and the token rides in the URL fragment so it stays out of access logs and Referer headers. `public/embed/embed.js` is a loader, not an SDK. `test/dashboard-sharing.test.ts` |
| First page = a dashboard: `preferences.firstPageDashboard` on the user, "Set as first page" on `/dashboards`, and the overview as the default | `/dashboards` → card / ⋮ → Set as first page; `/` | Live — PLAN_12 D7, migration `0058` (`users.preferences` jsonb). The preference **names** a dashboard rather than describing one, so the first page is a dashboard somebody built and never a second, parallel dashboard system that would drift from it; it lives on the USER, so two people in one workspace open different first pages. The choice is made on `/dashboards` and deliberately **not** on the first page: a reader opening the overview is reading it, and a picker above the numbers would be a control that page carries forever for a decision taken once. **No preference ⇒ nothing changed** — every account keeps the built-in overview, which is now `DefaultOverview` in its own component so a chosen dashboard does not leave a dozen of its queries running behind a page nobody is looking at. A dashboard since deleted, or one a grant stopped this reader from opening, 404s and falls back to the overview rather than showing an error where an overview belongs; the stale preference is left alone, because silently clearing somebody's setting is worse than ignoring it. The first page renders through `components/dashboards/DashboardView.tsx` — the same grid, frame and interaction provider the studio's view mode uses, so it looks exactly like the dashboard that was arranged |
| Platform panels: a `platform` viz type that charts THIS product — 13 rollups across Services · Apps · Fleet · Kubernetes · Workflows · Cases — available in the dashboard studio **and** the `/visualize` builder, plus panel templates that drop a set of them on a page in one edit | `/dashboards?id=` → Edit → Add panel → **Platform** · **Templates**; `/visualize/builder` → Data → **Platform**; properties rail → Rollup | Live — PLAN_12 D7, migration `0059` (one additive `viz_type` value). **One enum value, not eight**: which rollup a panel draws lives in `config.platform.panel`, so a ninth is a `components/viz/panels/platform/rollups.tsx` entry and never a migration. It stores `queryMode: 'static'` — nothing here resolves through the planner and `vizData` already 400s that mode — which is why `isStaticVizType` gained a sibling `isSelfSourcedVizType` rather than being widened: furniture draws from its own config, a platform panel fetches, and folding them together would make "static" mean two things. Each rollup calls the same `hooks/api` loader the dedicated screen calls, with the reader's own session and workspace, so a panel can never show more than its author could already open — and there is no second copy of the observe module expressed as SQL. A failed read **says so**: rendering 0 for "no services" and for "the services call failed" would be a panel that lies quietly. Refused where it cannot mean anything: a panel naming no rollup is rejected at write time, an unknown rollup id is rejected by the enum, and an embedded or publicly-shared page draws a notice instead — the audience there is somebody else's customer and has no session to read this workspace with. Templates are a LIST OF PANELS applied to the open page (`components/dashboards/panel-templates.ts`), not a dashboard: they land beside charts somebody already built, as ONE edit (`editor.addPanels`, packed across the 12 columns) rather than four undo steps for what the reader did once. **`/visualize` builds the same object**: a third Data mode beside "saved dataset" and "custom query" saves an ordinary `visualizations` row (`type: 'platform'`, `queryMode: 'static'`, the rollup in `config`), so one can be added to a dashboard through the shipped "Saved visualization" tab — and `components/viz/panels/platform/PlatformOptions.tsx` is the ONE picker both the builder and the studio's rail use, because a rollup configured in either place is the same object. There is no preview step there: a rollup draws itself live, and previewing a query that will not exist once it is saved would be a rehearsal of the wrong thing. The Applications / Fleet / Kubernetes rollups (`infra-rollups.tsx`) are the ones that read ONE entity — an application's or a host's series — and the id lives in the panel's own config beside the rollup name (`appId` · `nodeId` · `clusterId` · `serviceId`), never in a request: D3's "a request carries values, never structure" applied to a rollup. Unpinned, each picks its own subject (the worst service, the first application) rather than refusing to draw; the config is `.strict()`, so a scope the rollup does not read is refused rather than stored inert, and changing the rollup drops the old subject instead of leaving a stale id nothing will read. `app-metrics` reports `—` where the endpoint says `sources: none`, because "nothing collects this yet" and "it really is zero" are different answers, and a cluster with no health record reads "not probed yet" rather than "0 nodes" |
| ~~Dashboard PNG export~~ | — | **Removed** — PLAN_12 §2.1. `POST /dashboards/:id/export` (a 501 scaffold) is deleted, not deferred: a server-side renderer is a subsystem — headless browser, fonts, render queue, object storage, retention — for an artifact that goes stale the moment it is made, when the dashboard is one link away. Knock-on, stated so nobody re-derives it: PLAN_12 §20's PDF/Excel attachment is undeliverable, so scheduled reports become an inline digest plus a link |
| Row-level and column-level security: `dataset_policies` — a row filter appended by the planner, masked columns refused rather than dropped, `{{claim}}` values from a signed embed's token | `/datasets/[id]` → Access | Live — PLAN_12 D5 §27, migration `0051` (additive). A policy is a RESTRICTION on one dataset for one subject (`role` · `user` · `embed`), and **restrictions compose by AND** — OR-ing them would mean adding a policy could GRANT rows, making "add a policy" the one operation nobody dares perform twice. **Nobody is implicitly covered or exempt**: a dataset with no rows behaves exactly as before D5 (the `dashboard_grants` shape), and an admin is unaffected unless a policy names the admin role or their user id — an automatic privilege exemption would make a policy mean different things depending on who wrote it. **A refusal, never a silent drop**: a masked field is stripped from `GET /datasets/:id/fields` *and* refused by the planner (`field_masked`), since hiding it only in the picker would make the mask a suggestion; a policy's own filter is exempt, because restricting by a column the caller cannot see is the normal case. `sensitive` is not itself a denial — it marks a field as governed and `mask_sensitive` decides, so flagging a column never silently breaks a chart already built on it. The `embed` subject kind exists because a signed embed has neither user nor role; its `rls` claim only ever supplies VALUES to `{ claim }` inside a STORED policy (D3's "values, never structure" applied to the iframe) and a token minted without the claim its policy needs is **refused**, never shown everything. The result cache keys on the RESOLVED policy, not the user, so people a policy treats identically still share one answer while nobody gets another person's rows. A **public share link refuses a policied dataset** (`assertShareable`) — the link has no subject, so no policy can be evaluated, and serving unrestricted rows through it would make the phase decorative; the answer for an outside audience is a signed embed. `POST /datasets/:id/policies/simulate` answers "what would this subject see" without logging in as them. `test/analytics-policy.test.ts` |
| Dashboard versions · publish · structural diff · rollback | `/dashboards?id=` → ⋮ → History | Live — PLAN_12 D6 §25, migration `0052` (`dashboard_versions` + `dashboards.published_version`, additive). A version is cut DELIBERATELY — snapshot, publish, or automatically just before a restore overwrites the row — and explicitly **not** on the D1 studio's debounced autosave, which would bury the states that mean something under forty that do not; undo already covers a working session. A version carries CONTENT and never ACCESS: grants, embeds and the share token stay out of `definition`, so rolling back last week's layout cannot quietly restore a link revoked on Friday. The diff is **structural** (panels matched by id across pages, so moving one reads as a move, not a delete plus an unrelated add), and `to=current` diffs a version against the live row. **Publish is not a serving switch for members** — every dashboard that exists has no published version, so gating members on it would have blanked all of them; what it changes is the OUTSIDE, where a share link and a signed embed serve the published definition (`servedDashboard`) and fall back to the live row when there is none |
| Dashboard templates (Sales · Marketing · Finance · HR · Inventory · Support · DevOps · Model Monitoring · SaaS) | `/dashboards` → New dashboard → From a template | Live — PLAN_12 D6 §24, no migration. Definitions in code (`dashboards/templates.ts`), the pipeline-template pattern: no per-workspace state, and a table would mean migrating nine dashboards' worth of JSON every time a panel type gains a config key. A template names **ROLES, not columns** ("the date this happened", "the amount"), bound at instantiation to semantic fields — which is what makes one Sales template work over anybody's schema. Bindings are validated against the CALLER's field catalog, already masked by D5, so a template can never be the route to a column a policy hid; the result goes back through the same `createDashboardSchema` a hand-built dashboard passes. What varies between Sales and HR is which roles a reader binds and what the panels are called, so that is all that varies — nine bespoke layouts would have been nine chances to drift |
| Analytics alerts: an `analytics` condition kind — threshold, percentage change and missing-data over a dataset metric | `/alerts` → New alert rule → Business metric | Live — PLAN_12 D6 §21, no migration. The rule IS a query model, planned and compiled by the same D0 path a chart uses, so there is no second engine, no second query language and no new way to reach a customer database. It carries **no `sourceId`** — the DATASET names the source — so `analytics` joins `OWN_STORE_QUERY_KINDS`, whose meaning is now "carries no sourceId". A window with no `timeField`, and a `compare` with no window, are refused by the schema because either would silently widen to "all time"; a comparison against an empty baseline is an **eval error**, not a 100% rise, since the evaluator already treats a failed read as "no answer" rather than a breach. A day is `24h` not `1d`: `s|m|h` is the alerts module's whole duration vocabulary and adding a unit would change parsing for every stored rule. **Anomaly detection is deferred, not faked** — the honest version needs a baseline model, and a rule that fires on noise gets muted along with the real ones |
| Scheduled reports as a digest: a `report` workflow action | workflow builder → action type "report" | Live — PLAN_12 D6 §20 (reduced by §2.1), no migration. Export was removed outright, so there is no PDF or spreadsheet to attach; what goes out instead is the numbers — the dashboard's KPI and gauge panels run on the cron, rendered inline, with a link back. It runs as the workflow's **AUTHOR** with the role and dataset policies they hold *today*, re-read at send time, so somebody demoted last month cannot still read at their old level through a schedule they left behind (PLAN_10 `investigate`'s precedent), and a digest can never mail a recipient rows its author could not open. It refuses rather than sending an empty message, and one unreadable panel is named in the body instead of costing the whole report. Fans out through the six shipped notification senders — no second channel list |
| AI dashboard generation + AI insights | `/dashboards` → New dashboard → From a sentence; `POST /analytics/ai/insights` | Live — PLAN_12 D6 §22/§23, no migration. **The safety is the validator, not the prompt** (`enforceDashboardInvariants`, the PLAN_11 R5 precedent): the model returns panels made of D0 query models — there is nowhere in the shape to put SQL — and every field reference is re-resolved against the caller's masked catalog, so an invented column, a masked one, a granularity on a non-date field or a dimension used as a metric is each dropped with a warning the reviewer sees, and a proposal where nothing survives is refused rather than stored empty. Nothing is stored when the model answers; creating it is a separate `POST /dashboards` through the same validator a hand-built dashboard passes, which keeps the assistant's action-request approval in the picture. Insights summarize rows the SERVER just ran — the model gets no connection, no dataset id and no tool — and every line is labelled `observed · calculated · interpretation`; an empty result is answered directly rather than handed to a model that would describe flat revenue in a table with no rows |
| Visualize (gallery, builder, graph, view) | `/visualize/*` | Live (gallery samples static) |
| Dashboards | `/dashboards` | Live |
| Dataset authoring (create · edit · delete; pick a table or write the query, preview, declare fields, cache TTL) | `/datasets` → New dataset, `/datasets/[id]` → Edit · Delete | Live — PLAN_12 D0.1, no migration. A correction, not a phase: `POST/PATCH/DELETE /datasets` and `api.datasets.*` shipped with **zero callers**, so every phase from D0 on built over a dataset the UI could not create. One dialog serves create and edit — the fields are identical, and two components would be two places for a rule to drift. **Preview is how a dataset learns its columns**: `/datasets/preview` already derives a `{key,label,kind}` per result column, so running one fills `fields` with nobody typing a column name, and a second preview only ADDS columns that appeared since rather than overwriting a curated label. A generated `SELECT` quotes every identifier through `lib/sql-introspect.ts` (lifted out of `/visualize/builder`, which held the only copy of the driver-tolerant schema readers). Delete surfaces the shipped 409 `dataset_in_use` by naming the visualizations still pointing at it |
| Dataset sources beyond a connection: CSV / Excel / Parquet upload (`POST /datasets/uploads`) and an object-storage URI (S3 · R2 · MinIO), planned and aggregated by the same D0 query model | `/datasets` → New dataset → Upload · Storage URI | Live — PLAN_12 D0.2, migration `0053` (`datasets.source` jsonb, `source_id` nullable, `dataset_uploads`). The UI shipped against endpoints the server did not have; this is the server. A dataset is now a `source` OBJECT — `connection` (what every existing row is, projected from `source_id` + `query`, no backfill) · `file` · `object_storage` — and the kind picks one of **three** compilers under one planner: SQL, ES, and `analytics/rows.ts`, which executes the plan in-process because a file has no database underneath it to push into. That is also why the file readers **refuse** past `DATASET_FILE_MAX_ROWS` instead of truncating: a chart drawn from the first N rows is a wrong answer, not a partial one. The rows compiler matches the SQL one where it can be exact (three-valued NULL logic, `date_trunc` buckets with Monday weeks, `percentile_cont` interpolation, case-sensitive `LIKE`, SUM of nothing is NULL) and refuses where it cannot (joins, calculated expressions). Readers are hand-written for CSV and .xlsx (ZIP + a tag scanner, the `pipelines/junit.ts` precedent: no DOCTYPE, no entity resolution, so a hostile workbook cannot XXE the API; a password-protected or pre-2007 file is named, not half-read); Parquet is `hyparquet`, because a partial Parquet implementation would read some files WRONG. **An object-storage source carries no credential** — the browser must never hold one, so the endpoint and key are the operator's configuration (`DATASET_S3_*` · `DATASET_R2_*` · `S3_*`) and an https URI is refused; a caller's URI names a bucket and a key and never a host. An upload ref is workspace-scoped (404 across the boundary), the file is parsed BEFORE it is stored so an unreadable one fails at the upload somebody is watching, and D5 policies apply unchanged because a policy filter is just another planned filter. `test/dataset-files.test.ts` + `test/dataset-uploads.test.ts` |
| Google Drive as a dataset source: a `google_drive` connector (service-account key) + a `google_drive` source kind, with a file picker and tab list in the dataset editor | `/settings` → Data Sources → Google Drive, `/datasets` → New dataset → Google Drive | Live — PLAN_12 D0.3, no migration (`datasets.source` is already a jsonb discriminated union). Auth is a **service account, not OAuth**: a dashboard refreshes at 3am with nobody to consent, so the grant is the file being SHARED with the connector's `client_email` — which also means the account starts able to see nothing, a narrower reach than `drive.readonly` over somebody's whole Drive. The key lives in the vault on a `dataSources` connector, the PLAN_10 Phase 3 rule, so there is no second credential home and the browser never holds one. One source kind covers two shapes: a native Google Sheet is read through the Sheets API tab by tab (`UNFORMATTED_VALUE`, so a money column types as a metric; dates formatted, because their raw value is a serial number), and anything else is downloaded and handed to the **shipped** file readers, so a Drive CSV and an uploaded one are parsed by the same code. Drive's export-to-CSV is deliberately not used — it caps at 10MB and re-renders every cell. `fileId` is constrained to Drive's own id alphabet, so a caller names a FILE and can never write a path or a host into the URL the reader builds; the host is a constant, the object-storage SSRF answer. Rows land as `TabularData`, so the D0 planner, `analytics/rows.ts`, D5 policies and the parse cache are unchanged, and the row ceiling still **refuses** rather than truncates. An empty picker says "nothing has been shared with this service account yet", because that is what it means. `test/dataset-google-drive.test.ts` |
| Data Sources | `/data-sources` | Live |
| Settings (connectors, members, tokens) | `/settings` | Live |
| Cloudflare connect + capability probes + zones | `/settings` → Cloudflare, `/cloudflare` | Live — CLOUDFLARE C0. Credential is a `cloud_accounts` row with `provider='cloudflare'`; the nav entry appears only once one is connected |
| Cloudflare zone detail: DNS records (CRUD) + SSL/certificates | `/cloudflare/[zoneId]` → DNS · SSL | Live — CLOUDFLARE C1. Records published by the app-domain path are labelled, undeletable here, and warn before proxying (breaks HTTP-01 renewal) |
| Cloudflare zone settings (curated allow-list) + cache purge | `/cloudflare/[zoneId]` → Cache & Settings | Live — CLOUDFLARE C2. Plan gates shown, not hidden; security downgrades and purge-everything need explicit confirmation |
| Cloudflare edge analytics (7 dimensions, workers) + firewall events | `/cloudflare/[zoneId]` → Analytics · Threats | Live — CLOUDFLARE C3. GraphQL-backed; sampling un-sampled and reported, range/granularity clamped to the zone's plan and the clamp shown |
| Cloudflare ↔ Applications seam: edge strip on an app domain (zone, proxy toggle, cert, 24h edge traffic, host-scoped purge) + Origin ↔ Edge traffic toggle | `/apps/[id]/domains`, `/apps/[id]/traffic` | Live — CLOUDFLARE C5. Resolves from the binding the app already stored (`cloudAccountId` + `zoneId` + `recordId`); no second place to bind a domain to a zone |
| Cloudflare firewall writes: custom rules · rate limiting · managed-ruleset overrides · IP access rules | `/cloudflare/[zoneId]` → Firewall | Live — CLOUDFLARE C4. A phase write replaces every rule, so it needs the version it was read at (409 on drift), shows a diff before applying, and refuses a catch-all block or a rule that locks the caller out without an acknowledgement. Managed rulesets are override-only. Distinct from `/settings` → Edge Firewall (platform registry) |
| Kubernetes fleet + cluster detail | `/kubernetes`, `/kubernetes/clusters/[id]` | Live — PLAN_5 K0–K3 |
| Cross-cluster search / compare / bulk | `/kubernetes/search`, `/kubernetes/compare` | Live — PLAN_5 K3 |
| K8s operations, RBAC bindings, pod exec / kubectl shell | `/kubernetes/clusters/[id]` → Operations · Access · Shell | Live — PLAN_5 K2 |
| Applications (PLAN_6 entity, adopt, environments) | `/apps`, `/apps/[id]` | Live — PLAN_6 A0 |
| New Application wizard (connect → detect → configure) | `/apps/new` | Live — PLAN_6 A1 |
| Magic Deploy + live timeline + rollback | `/apps/[id]`, `/apps/[id]/deployments` | Live — PLAN_6 A2 |
| Failure explanations + auto-fix + Simple/Technical logs | `/apps/[id]`, `/apps/[id]/logs` | Live — PLAN_6 A3 |
| Env vars + secrets + promotion diff + deploy rules | `/apps/[id]/environment` | Live — PLAN_6 A4 |
| Domains + DNS check + SSL (cert-manager) | `/apps/[id]/domains` | Live — PLAN_6 A5 |
| Scaling: instances / autoscale (HPA) | `/apps/[id]/scaling` | Live — PLAN_6 A5 |
| App metrics (7 series, deploy markers) + infra summary | `/apps/[id]/metrics`, `/apps` | Live — PLAN_6 A6 |
| App ↔ telemetry seam: deploy stamps `ibrahim.app_id` (pod label + `OTEL_RESOURCE_ATTRIBUTES`), Runtime logs tab, auto observe service (probe with a domain, own telemetry without) | `/apps/[id]/logs` → Runtime, `/apps/[id]/metrics` | Live — PLAN_6 × PLAN_7 |
| Pipeline builder + 4 templates + approvals + latest changes | `/apps/[id]/pipeline`, `/apps/[id]` | Live — PLAN_6 A7 |
| Agent commands / policy / credential | `/infrastructure` → node drawer | Live — PLAN_2 P0+P1 |
| Telemetry ingest (logs · traces · OTLP metrics → our own datastreams) | `POST /telemetry/logs`, OTLP `/v1/*` (backend) | Live — PLAN_7 T0 |
| Collector data plane (desired state, rendered config, health) | `/infrastructure` → node drawer → Collectors | Live — PLAN_7 T1 |
| Platform log explorer (search · histogram · facets · live tail) | `/logs`, node drawer → Logs | Live — PLAN_7 T2 |
| Traces (list, waterfall, span detail, correlated logs, service map) | `/traces`, `/traces/[traceId]`, `/cloud` → Topology → Services | Live — PLAN_7 T3 |
| Service discovery + one-click promotion (`telemetry` scrape type) | `/observe` → Detected | Live — PLAN_7 T4 |
| Agent packaging: Helm DaemonSet · `docker run` · Windows service (flagged) | `deploy/` in ibrahim-service | Live — PLAN_7 T5 |
| "+ Add data" wizard (Linux · Docker · Kubernetes · Direct OTLP) | `/infrastructure` → Add data, empty `/logs` | Live — PLAN_7 T6 |
| Log source editor (path glob, format, service, environment, app binding) | `/infrastructure` → node drawer → Collectors | Live — PLAN_7 T6 |
| Direct OTLP (endpoints + scoped `ingest:telemetry` token + `OTEL_*` vars) | Add data → Direct OTLP | Live — PLAN_7 T6 |
| Assistant chat call path (`chat()` / `chatStream()` on the model drivers, capability flags, `ASSISTANT_CHAT_TIMEOUT_MS`) | model registry (backend) | Live — PLAN_9 N0. Ollama · OpenAI-compatible family · Anthropic · Gemini. Streaming goes through one guarded `openProviderStream()`, so link-local is refused on the stream path too |
| Assistant (sessions, multi-turn conversation, workspace model picker, hosted-provider gate, kill switch) | `/assistant` | Live — PLAN_9 N1. No tools yet (N3) |
| Streamed turns (`?stream=true` → SSE `message`/`delta`/`tool_call`/`tool_result`/`error`/`done`, stop button, partial answer kept on hang-up) | `/assistant` | Live — PLAN_9 N2. A POST with a body, so it reads over `fetch` and not `EventSource`/the realtime ticket flow |
| Read tool executor: 12 tools (logs · traces · service SLO · alerts · models · data sources · dashboards · workflows), live tool timeline, citations, per-workspace read budget | `/assistant`, `GET /assistant/tools` | Live — PLAN_9 N3. Read-only; every tool calls the owning module's loader/serializer with the caller's identity. Results are redacted, string- and array-clamped and byte-budgeted before they reach the prompt. Endpoints without native tool calling get a prompted-JSON protocol with one retry |
| Documentation retrieval (RAG): `embed()` drivers, `assistant_context_documents`, incremental indexer, semantic + keyword retrieval, knowledge panel | `/assistant` → Knowledge, `POST /assistant/context/*` | Live — PLAN_9 N4. Chunks are hashed so a re-index only re-embeds what moved; the context block is labelled documentation and the prompt ranks tool results above it. No embedding model → core-Postgres full-text fallback, labelled degraded. `ASSISTANT_DOCS_DIR` names the indexed roots |
| Assistant health + governance: `assistant.message` / `assistant.tool_call` metrics, per-tool-call audit, `GET /assistant/stats`, kill switch, conversation retention | `/assistant` → Health, `/assistant` → Settings → Retention | Live — PLAN_9 N5. Metrics ride the shipped `ibrahim-metrics` datastream (one more `kind`, aggregated on read). Stats stay readable while the assistant is disabled. `retentionDays` (0 = forever, migration `0033`) drives a fleet sweep on the `assistant-jobs` queue. The three tool-result clamps — longest single value, rows per tool, total bytes per turn — are per-workspace overrides too (migration `0054`, additive, all three nullable): `null` resolves to the deployment's `ASSISTANT_TOOL_STRING_LIMIT` / `ASSISTANT_MAX_TOOL_RESULTS` / `ASSISTANT_MAX_TOOL_OUTPUT_BYTES`, so a workspace that never opens the drawer behaves exactly as before, and `GET /assistant/settings` reports `deploymentDefaults` so the drawer can show what following the server actually means. Bounds on an override are absolute, not relative to the env value, so lowering the env later cannot invalidate a stored number; `toolLimitsFor` resolves per turn, not per restart |
| Scoped sessions + "Explain this" drawers: scope → tool subset · scoped retrieval pass · a brief that reads the subject before the model answers; 10 new reads for Applications and Kubernetes | `/apps/[id]`, `/alerts`, `/observe/[id]`, `/traces/[traceId]`, `/logs`, `/models`, `/data-sources`, `/kubernetes/clusters/[id]` → Explain this | Live — PLAN_9 N7. Same sessions, tools and audit as `/assistant` — the drawer's link hands the thread over as `?session=<id>`. The subset is intersected with the caller's role, so a scope never widens what anyone can reach; the brief is an ordinary recorded tool call and costs one of the turn's budget. Reopening a drawer continues the conversation about that subject (`GET /assistant/sessions?scopeKind&scopeId`); changing a session's scope *kind* is a 409 |
| Drafts + approved writes: 3 draft tools (inert), 6 write tools behind `assistant_action_requests`, approve/reject, model-promotion record | `/assistant` → Proposed changes, `POST /assistant/action-requests/:id/{approve,reject}` | Live — PLAN_9 N6. A write tool never runs when the model asks — the call becomes a proposal. Approving executes the owning module's own service function as the approver (creation was lifted out of the routes into `alerts/create.ts`, `dashboards/service.ts`, `workflows/create.ts`, `models/service.ts`), so its role gate and reference checks fire again. `dangerous` needs an admin |
| Support domain: customers + contacts, cases (SUP-n numbering, status/priority/severity, assignment), conversation messages + internal notes, immutable timeline, tasks, case links, SLA policies (per-priority targets, default policy, due stamping, first-response stamp on outbound reply) | `/support`, `/support/inbox`, `/support/cases`, `/support/cases/[id]`, `/support/customers`, `/support/customers/[id]`, `/support/sla` | Live — PLAN_10 Phase 1. Backend `src/modules/support/` (migrations `0035`/`0036`), scopes `write:support` + reads on `read:*` |
| Browser diagnostic SDK + evidence: floating widget (`public/support-sdk/support.js`), console/error/network/metadata capture, optional screenshot (S3, signed URL), client+server redaction, `ingest:support` token ingest (`POST /support/diagnostics/browser`, open CORS on that path only), evidence viewer on case detail | `/support/channels`, `/support/cases/[id]` → Technical evidence | Live — PLAN_10 Phase 2. Reports open a case on the `browser_sdk` channel and match customers by email |
| Support channel adapters: email · Telegram · Slack · WhatsApp · Teams(dev) — `support_channels` + `support_conversations` (migration `0037`), per-channel webhook door `POST/GET /hooks/support/:token` (token-in-path, Slack url_verification + Meta hub.challenge handshakes), SupportEvent normalization, redis+unique-index dedup, conversation threading (email threads by `[SUP-n]` subject tag / In-Reply-To), customer match by email/phone/externalId, reply through the original channel from the case composer (`channelId` on `POST /support/cases/:id/messages`) | `/support/channels` (connect · webhook URL · test · enable/disable), `/support/cases/[id]` → composer channel picker + message source badges | Live — PLAN_10 Phase 3. Credentials live on `dataSources` connectors only (slack/whatsapp/teams types added, senders extended platform-wide with reply targeting); a connector wired to a channel is delete-guarded; closed cases reopen as fresh cases on new inbound |
| Case AI: triage (type/priority/severity + reasons + confidence, Apply = ordinary PATCH) · FACT/INFERENCE/RECOMMENDATION summary · correlation (deterministic candidates + model ranking, Link = ordinary case-link POST) · investigation (a real turn in a `support_case`-scoped assistant session with 5 new case read tools + the case brief) · knowledge draft from a resolved case (Publish = assistant context document) | `/support/cases/[id]` → AI analysis panel + "Ask about this case" drawer | Live — PLAN_10 Phase 4. `POST /support/cases/:id/{triage,ai-summary,correlate,investigate,propose-knowledge}`; results stamp `metadata.ai` on the case, no new table. Reuses the PLAN_9 assistant end-to-end (same model settings, kill switch, tool audit, action-request approvals); one new shared primitive `runOneShotJson` in `assistant/oneshot.ts` (fence-tolerant JSON + one corrective retry) is the sanctioned way any module asks the workspace model a structured question. Which model answers is `support_settings.supportModelId` (migration `0041`, set at `/support/settings`), falling back to the assistant default when null — every support one-shot goes through `runSupportJson` in `support/ai.ts`, so the override applies to triage, summary, correlation and knowledge drafts alike; the kill switch, the self-hosted-only gate and the vaulted credential stay the assistant's |
| Support workflow automation: `support` trigger (case.created · case.updated · message.received · sla.breached · diagnostic.received, optional priority/channel filters; the event payload is the run ctx — `{{ctx.caseId}}`, `when: ctx.priority == "P1"`) · `support` workflow action (assign · set_status · set_priority · add_note · create_task · reply-through-channel) · `support_ai` workflow action (triage · summarize · correlate · investigate · propose_knowledge, each with an optional per-task model) · SLA breach sweep (`support-sla-sweep` queue, breach stamp columns = fire-once idempotency) · case ↔ run link via `workflow.started` timeline entries | workflow builder → trigger picker "Support case" + action types `support` / `support_ai`, `/support/cases/[id]` → Automation card (runs list + run-by-hand) | Live — PLAN_10 Phase 5. Migration `0038` (`support` run-trigger enum value + `first_response_breached_at`/`resolution_breached_at`). Fan-out copies the alert-trigger shape (`support/workflow-triggers.ts` → `enqueueWorkflowRun`); all five Phase 4 analyses live in `support/ai.ts` so the routes and the `support_ai` action share one implementation (`support`'s legacy `ai_triage`/`ai_summarize` ops still parse and delegate there, and are hidden from the builder); `investigate` runs its tool reads as the workflow's AUTHOR with the role they hold today, so a graph can never read past the human who wrote it; workflow-made case edits bypass HTTP so a case.updated workflow can never trigger itself. `GET /support/cases/:id/workflow-runs`, `POST /support/cases/:id/run-workflow` |
| Case ↔ technical correlation: identifier extraction (traceparent · trace/request/correlation ids · failing requests in browser evidence) · deployment-before-symptom scoring · alert window matching · log/trace lookup · link with a server-built snapshot · merged technical timeline | `/support/cases/[id]` → Technical correlation | Live — PLAN_10 Phase 6. No second observability store: candidates are read through telemetry search/traces, `deployments` and `alerts`, and only a `support_case_links` row plus the snapshot taken at link time is stored (`data` jsonb, migration `0039`). The link body names an id; everything rendered later is what the *server* read, so a panel cannot be made to show something that was never there. Every candidate carries its deterministic signals and a confidence, and the deploy score decays with the gap — correlation, never cause. Linked resources ride into the AI case context, so investigation cites them |
| Customer portal: magic-link sign-in, customer-safe case list/detail, replies, resolution confirm/reject, portal-visible knowledge search, staff-side settings + branding | `/portal/support`, `/support/portal` | Live — PLAN_10 Phase 7. The only routes that authenticate a non-member: own cookie (`ibrahim_portal_sid`), own Redis session, workspace read from the session — never a header. Customer-safe is a serializer that *lists what is safe*, so a new `support_cases` column is invisible to the portal until someone adds it there; internal notes are excluded in the query, not filtered after. A link request answers 202 identically whether or not the address is known, and a link is burned by a conditional UPDATE. Writes go through the same case engine, so a portal reply lands on the same timeline and fires the same `message.received` workflows. Knowledge needs `metadata.visibility = 'portal'` — set at publish time on `POST /assistant/context/documents`, or flipped later on `PATCH /assistant/context/documents/:id/visibility` |
| Support hardening: inbound webhook signature verification (Slack · Meta/WhatsApp · Telegram · Teams · a generic signed door for email) · replay guard · workspace signature enforcement · support/AI/diagnostics rate limits · diagnostic body limit · large-evidence spill to object storage · retention windows for evidence and closed cases | `/support/settings`, `/support/channels` → signed/unsigned badge, case detail → evidence "Load full report" | Live — PLAN_10 Phase 8. Signing secrets live on the connector in the vault (`signingSecret` · `appSecret` · `webhookSecretToken` · `securityToken`) — no support-side credential store; a channel with none is reported **unverifiable**, never assumed valid, and `requireWebhookSignature` turns that into a refusal. Verification runs over the raw bytes, so the webhook door is a registered plugin with its own buffer parser (migration `0040`: `support_settings`, `support_case_evidence.payload_key`). Retention defaults to keep-forever, only ever touches closed/cancelled cases, and audits every purge that removed something. `test/support-e2e.test.ts` is the §42 Definition of Done, end to end |
| Auto-Fix (policies, executions, kill-switch, windows) | `/remediation` | Live — PLAN_2 P4 |
| Service priority / load shedding | `/infrastructure` → node drawer → Priority | Live — PLAN_2 P5 |
| File browser + chunked transfer | `/infrastructure` → node drawer → Files | Live — PLAN_2 P6 |
| Agent terminal (pty over the agent channel) | `/infrastructure` → node drawer → Terminal | Live — PLAN_2 P6 |

---

## Roadmap Docs

| Doc | Contents |
|---|---|
| [`SYSTEM_REQUIREMENTS.md`](./SYSTEM_REQUIREMENTS.md) | Full platform spec |
| [`PLAN_2.md`](./PLAN_2.md) | Vision: autonomous ops / AIOps direction (agent fleet, self-healing) |
| [`PLAN_2_IMPLT.md`](./PLAN_2_IMPLT.md) | Phased implementation plan for PLAN_2, incl. what belongs in a separate repo |
| [`PLAN_5.md`](./PLAN_5.md) · [`PLAN_5_IMPLT.md`](./PLAN_5_IMPLT.md) | Kubernetes management platform — K0 (registry), K1 (read model), K2 (operations + shell) shipped |
| [`PLAN_6.md`](./PLAN_6.md) · [`PLAN_6_IMPLT.md`](./PLAN_6_IMPLT.md) | Application platform — beginner-facing "deploy without learning DevOps" layer over the shipped CI/CD engines. Phases A0–A8 + hardening track H1–H3. A0–A2 shipped. Supersedes PLAN_5 K8's developer portal |
| [`WORKFLOW_DAG.md`](./WORKFLOW_DAG.md) | Orchestration plan — the workflow engine is a DAG runner (per-task state, parallel ready set, per-task retry, resume-from-a-task, `when` guards). Phases W0–W7, **all shipped** — minimum credible product (W0–W2), the large-data unlock (W3: DataRef spill to object storage, sandbox `data.read`/`data.write` bridge, `sql_transform`, dataset retention), fan-out + pools + blast radius (W4: `mapOver`, `workflow_pools`, `tolerate`, `maxActiveRuns`), executors (W5: Fleet Agents host, k8s Job, docker, `container` task kind, graph-level dual control for host execution), time semantics (W6: logical intervals, backfill + coverage grid, catchup, sensors, subworkflows, cross-workflow trigger, SLA through a `workflow` alert condition), and the code tier (W7: YAML DSL with two-way canvas sync, version history + diff + rollback, one-way git sync, five templates, Airflow/Prefect import). Legacy `source→transform→action` rows are compiled to a 3-task DAG at load time — never migrated |
| [`PLAN_7.md`](./PLAN_7.md) · [`PLAN_7_IMPLT.md`](./PLAN_7_IMPLT.md) | Telemetry platform — logs, traces and host metrics collected by **our own** data plane instead of queried out of the customer's Elasticsearch/Prometheus. T0 (ingest → queue → ES), T1 (agent-supervised Fluent Bit + OTel Collector), T2 (`/logs`, built by giving `DiscoverView` a driver seam rather than forking it), T3 (traces, waterfall, service map), T4 (service discovery → one-click promotion onto the shipped Observe screens, via a fifth `telemetry` scrape type) and T5 (Helm DaemonSet with pod enrichment, Docker one-liner, Windows service behind `AGENT_WINDOWS_ENABLED`) and T6 (the "+ Add data" wizard, the log source editor, Direct OTLP) shipped — PLAN_7 v1 complete |
| [`CLOUDFLARE.md`](./CLOUDFLARE.md) | Cloudflare connector — zones, DNS, cache, firewall (ruleset engine), GraphQL analytics, health checks, Logpush → our telemetry. Reuses the shipped `cloud_accounts` provider (`accountId` + vault `apiToken`) as the only credential store; no new tables until C6. Phases C0–C7 — **C0–C2 shipped** (connect · capability probes · zones · DNS CRUD · SSL · zone settings · purge). §8.4 documents C1's app-domain guards, §8.5 C2's allow-list and downgrade guard |
| [`PLAN_11.md`](./PLAN_11.md) · [`PLAN_11_IMPLT.md`](./PLAN_11_IMPLT.md) | Simple CI/CD + zero-downtime deployment platform — the beginner-facing product brief over the shipped engines. Most of it was already covered by PLAN_6/PLAN_7 and the pipeline + deployment runners; the four gaps closed since are §17 test results (`test-report`, `test_runs`), §18 job services (sidecars on a per-job network), §19 post-deployment probes (`http-test`) and §21/§22 releases (`releases`, `deployments.release_id`, promotion). The IMPLT doc's phases R1 step controls · R2 supply chain · R3 traffic + drain · R4 more targets · R5 beginner surface · R6 Next.js assets are **all shipped**; its §2 names the parts of PLAN_11 we should refuse to build because a shipped decision already beats them — logs/metrics in Postgres, `builds`/`repositories`/`notifications`/`deployment_instances` tables, `pipeline_stages` tables, a global Beginner/Advanced toggle, and a second AI layer. Tenancy is settled and not up for debate there: `workspace_id` scopes everything, with no `organization_id` and no `tenant_id` |
| [`docs/AI_ASSISTANT_TOOLS.md`](./docs/AI_ASSISTANT_TOOLS.md) | Assistant tools inventory — the 39 read tools and 9 write tools with what each answers, the 12 scopes and their subsets, governance defaults, the 17 providers, and a ranked gap list of what is still worth adding (Tier 2 on) plus what is deliberately kept out of the model's hands (raw query proxy, secrets, host execution, pod shell). **Tier 1 shipped**: `askDataset` + `listDatasets` + `getDatasetFields` over the D0 semantic layer (a query model, never SQL — the caller's `SecurityContext` carries D5 row/column policies through), workflow run reads (`listWorkflowRuns` · `getWorkflowRun` · `getTaskRunLogs`, so the `workflow` scope can finally say *why* a run failed), Fleet Agent reads (`listNodes` · `getNodeMetrics` · `listContainers` — reads only; the agent command channel stays out of the model's hands on purpose) and build reads (`listBuilds` · `getBuild`, step exit codes + retry attempts + JUnit failures + scan findings). Four files in `assistant/tools.*.ts`, no migration, no new endpoint — every one calls a loader that already shipped |
| [`MULTI_TENANT.md`](./MULTI_TENANT.md) | Tenancy backlog — what a public multi-tenant SaaS still needs, tiered by whether it blocks signup, team sales, or scale. §5 parked the unified AI assistant (ex PLAN_5 K9 + PLAN_6 A9); it now lives in PLAN_9 |
| [`PLAN_9.md`](./PLAN_9.md) · [`PLAN_9_IMPLT.md`](./PLAN_9_IMPLT.md) | Local LLM operations assistant — one scoped assistant over the shipped platform APIs, running on a model registered in the model registry (Ollama / OpenAI-compatible first). Phases N0–N7, **all shipped**: `chat()`/`chatStream()` beside `predict()` on the same drivers (same vault credential, same egress guard, one shared guarded stream opener), provider capability flags, and the assistant module — `assistant_sessions` · `assistant_messages` · `assistant_settings` (migration `0030`), `/assistant`, one non-streaming turn. N2 (SSE turns, abortable, partial answers persisted), N3 (`assistant_tool_calls` + 12 read tools + citations, migration `0031`) N4 (`embed()` beside `chat()`, `assistant_context_documents` + pgvector, the incremental doc indexer and retrieval, migration `0032`) N5 (assistant metrics into `ibrahim-metrics`, per-tool-call audit, `GET /assistant/stats`, the kill switch, conversation retention — migration `0033`) N6 (`assistant_action_requests` + drafts + approved writes, migration `0034`) and N7 (scoped sessions: a per-scope tool subset intersected with the caller's role, a second retrieval pass on the subject, a brief that reads the subject through the normal tool path before the model answers, ten new Application/Kubernetes reads, and the "Explain this" right-panel drawer) shipped too. Purely additive at the table level — no existing column touched, and N7 added no table at all |
| [`PLAN_12.md`](./PLAN_12.md) · [`PLAN_12_IMPLT.md`](./PLAN_12_IMPLT.md) | Analytics & Dashboard Studio — a Looker Studio / Metabase tier over the shipped `datasets` · `visualizations` · `dashboards` · `query-proxy` modules. **D0–D6 all shipped (migrations `0047`–`0052`) — PLAN_12 is complete.** About a third already ships (connectors + pooling + introspection, datasets with a Redis result cache, 13 recharts types, panels + variables + share token, alerts with channels/escalation, the cron scheduler, `auditLogs`, the assistant's approved writes, RBAC over one workspace). The real gap is the middle of the stack: a dataset is a **raw SQL string** and a chart is **two column names**, which is the shape PLAN_12 §37 says not to build. D0 fixes it (`semantic_fields` + `dataset_joins`, an `AnalyticsQuery` model, a planner with pg/mysql dialect adapters compiling to the existing read-only + LIMIT-wrapped + timed-out proxy); D1 the drag/resize studio grid; D2 the visualization registry + KPI/table/pivot/combo/gauge/static and §11 per-chart config, with a panel able to carry a D0 query model so the aggregation happens in the database; D3 filters · cross-filter · pages · drill-down, with the filter definition living on the dashboard and only its VALUE arriving per request; D4 grants + signed embed, where a grant only ever narrows what a role allows and an embed's pinned filters are applied server-side; D5 `dataset_policies` — row filters appended by the planner, masked columns refused rather than dropped, and `{{claim}}` values that let one embed policy serve a hundred of a host's customers; D6 versions · templates · an `analytics` alert condition · digests · AI, all as entries in engines that already shipped. §2 names what to refuse: **export is removed outright** (the 501 `/dashboards/:id/export` route gets deleted, and §20 scheduled reports become an inline digest with a link, not an attachment), plus no `organization_id`, no MUI/ECharts, no DuckDB/ClickHouse yet, and no second connector layer, alert engine, scheduler, AI integration or audit log |

---

## Scripts

```bash
npm run dev      # Start dev server (0.0.0.0:3003) — backend defaults to :3000
npm run build    # Production build
npm run lint     # ESLint (ignored during builds per config)
npm run clean    # Clean .next cache
```

Env: `NEXT_PUBLIC_IBRAHIM_API_URL` (default `http://localhost:3000`).
