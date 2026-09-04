# PLAN_12 — Implementation Plan (Analytics & Dashboard Studio)

> **Source of vision:** [PLAN_12.md](./PLAN_12.md)
> **Backend:** `../../backend-service/ibrahim-service` — spec `Backend.md`, API `API_IBRAHIM.md`
> **Related:** [PLAN_9_IMPLT.md](./PLAN_9_IMPLT.md) (the assistant D6 reuses), [WORKFLOW_DAG.md](./WORKFLOW_DAG.md) (the scheduler D6 reuses), [PLAN_11_IMPLT.md](./PLAN_11_IMPLT.md) (tenancy settled there), [MULTI_TENANT.md](./MULTI_TENANT.md)
> **Status:** **D0–D6 all shipped** (migrations `0047`–`0052`). PLAN_12 is complete, with §19 export
> removed outright (§2.1) and §23 anomaly detection deferred rather than fabricated.
>
> PLAN_12 reads as a from-scratch brief for a Looker Studio / Metabase competitor. Measured against
> what ships today, roughly a third of it already exists: connectors, datasets, a Redis result cache,
> connection pools, a 13-type chart renderer, a dashboard with panels and variables, a public share
> token, an alerting engine with channels and escalation, a cron scheduler, an audit log, an
> assistant with approved writes, and RBAC over one tenancy key.
>
> The genuine gap is the **middle of the stack**: there is no semantic layer and no query model.
> Today a dataset **is a raw SQL string** and a chart **is two column names**. PLAN_12 §37 names
> that exact shape as the thing not to build. Everything else in this plan — the studio grid,
> cross-filtering, drill-down, row-level security, AI generation — is downstream of fixing it, and
> cheap once it is fixed.

---

## 0. Ground rules — extend, do not fork

| Rule | Meaning |
|---|---|
| **One tenancy key** | `workspace_id` scopes everything, as it does across the whole platform. PLAN_12 §3's `Organization` **is** the workspace. No `organization_id`, no `tenant_id`, nothing above a workspace. Every new table, route, query key and service function takes a workspace and nothing else. |
| **One role model** | `workspace_role` is `owner · admin · editor · viewer` (`db/schema/auth.ts`). PLAN_12's `ANALYST` is not a fifth role — it is `editor` without `connect data source`, expressed as a per-action check, not a new enum value. |
| **One data-source registry** | `data-sources/registry.ts` + `drivers.ts` + `pools.ts` + `introspection.ts` **is** PLAN_12 §4's `DataConnector` abstraction, already with `testConnection · listSchemas · listTables · getColumns · previewData · executeQuery`. New connectors are entries there. No second connector layer, no second credential store — secrets stay in the vault and never reach the browser. |
| **One query executor** | Every analytic query is compiled to a statement executed by `query-proxy`, inheriting its read-only transaction, `LIMIT` wrap, `statement_timeout`, truncation flag and pooled connection. The planner emits SQL; it never opens a socket. |
| **One chart engine** | **recharts**, wrapped by `components/viz/ChartRenderer.tsx`, on `@base-ui/react` + shadcn primitives. **No MUI. No ECharts.** PLAN_12 §30 is overruled by the shipped stack. The only new rendering dependency this plan allows is `react-grid-layout` (D1), because a drag-and-resize grid is not a chart. |
| **One alert engine** | Threshold and change alerts on analytics go through the shipped `alerts` module as a new condition kind. No second evaluator, no second channel list, no second silence/escalation model. |
| **One scheduler** | Recurring work goes on the shipped workflow `schedule` trigger (cron + timezone) and BullMQ. No second cron. |
| **One AI** | Dashboard generation and insights go through the PLAN_9 assistant: `runOneShotJson`, the existing kill switch, the vaulted credential, the tool audit and the action-request approval path. The model never emits SQL — it emits a **query model** that the same zod and the same planner validate. |
| **Additive migrations only** | New tables point at existing ones. `datasets.fields` and `dashboards.panels` are already jsonb; richer shapes are new **optional keys**, so every stored row keeps parsing. |
| **A dashboard is configuration** | §37 holds: the dashboard JSON must fully reconstruct the dashboard. No panel may carry business logic the model cannot express. |

If a phase cannot be built without breaking one of these, the phase is wrong — split it.

---

## 1. Where we already are

"Live" = wired and executing today.

| PLAN_12 § | Today | Location |
|---|---|---|
| §3 Multi-tenancy | **Done** — `workspace_id` on every row, enforced in the auth plugin; `X-Workspace-Id` from the auth store | `plugins/auth.ts`, `lib/api/client.ts` |
| §3 RBAC | **Partial** — four workspace roles, `read`/`write` route guards. No per-dashboard grant | `db/schema/auth.ts` |
| §4 Connectors | **Partial** — PostgreSQL · MySQL · MongoDB · Elasticsearch · HTTP, with pooling, health, `test`, schema/table/column introspection **including foreign keys** | `data-sources/`, `query-proxy/` |
| §5 Datasets | **Done** — the table, preview and run were always there; what was missing was a way to AUTHOR one. Create · edit · delete now ship as one dialog (pick a table or write the query, preview, name the fields, cache TTL) | `modules/datasets/`, `components/datasets/DatasetEditorDialog.tsx` |
| §6 Semantic layer | **Done (D0)** — `semantic_fields` (dimensions, metrics, aggregations, calculated expressions, formats) + `dataset_joins` | `modules/analytics/`, migration `0047` |
| §7 Query engine | **Done (D0)** — `AnalyticsQuery` → planner → pg/mysql compilers + an ES adapter that refuses what it cannot express | `analytics/plan.ts`, `sql.ts`, `es.ts` |
| §8 Optimization | **Partial** — Redis result cache keyed by (dataset, variables, range), pooled connections, `LIMIT` wrap, `statement_timeout`, `PANEL_TIMEOUT_MS` → 504. No cancellation, no execution log | `datasets/service.ts`, `query-proxy/sql.ts` |
| §9 Dashboard builder | **Done (D1)** — drag · resize · undo/redo · duplicate · copy/paste · lock, one grid for both modes, debounced autosave | `components/dashboards/` |
| §10 Visualizations | **Done except maps (§2.8)** — 14 recharts forms (D2 added `combo`) plus KPI · gauge · table · pivot · leaderboard and the static furniture, behind a registry | `components/viz/registry.ts`, `components/viz/panels/` |
| §11 Chart config | **Done** — `visualizations.config` jsonb: subtitle, legend, axes, labels, tooltip, grid, colours, number format and the per-type block | `visualizations/schemas.ts` |
| §12 Filters | **Done (D3)** — 8 control kinds bound to a semantic field, scoped to the dashboard/a page/a panel set, resolved server-side; options come from the planner | `dashboards/filters.ts` |
| §13 Cross-filtering | **Done (D3)** — a click emits `{field, value}` onto a client bus; emit/receive is per panel | `components/dashboards/DashboardInteraction.tsx` |
| §14 Pages | **Done (D3)** — `dashboards.pages`; a pre-D3 row compiles to one "Overview" page | `dashboards/service.ts` |
| §15 Drill-down | **Done (D3)** — an ordered hierarchy on the panel; the request names a level index | `visualizations/service.ts` |
| §16 Interactions | **Done (D3)** — click → filter · drill · page · dashboard · https link | `PanelInteractionOptions.tsx` |
| §17 Sharing | **Done (D4)** — `dashboard_grants`, effective access = role ∩ grant, view/edit/admin; the public link stays as it was | `dashboards/access.ts` |
| §18 Embedding | **Done (D4)** — `dashboard_embeds`, host-minted HS256 tokens, pinned filters, white-label chrome, a loader script | `dashboards/embed.ts`, `public/embed/embed.js` |
| §19 Export | **Scaffold answers 501.** Removed from this plan — see §2.1 | `dashboards/routes.ts:158` |
| §20 Scheduled reports | **Done (D6, reduced)** — a `report` workflow action sends a digest of the dashboard's summary panels inline. No attachment, per §2.1 | `dashboards/digest.ts` |
| §21 Alerts | **Reusable** — rules, thresholds, windows, channels (`email_smtp · resend · telegram · slack · whatsapp · teams`), escalation, silences; a `sql` condition kind already reads a scalar out of a source | `modules/alerts/` |
| §22 AI dashboards | **Reusable** — assistant sessions, `runOneShotJson`, action requests, a `dashboard_builder` scope and a create-dashboard write tool already exist | `modules/assistant/` |
| §23 AI insights | **Done (D6)** — `POST /analytics/ai/insights` over rows the server just ran; every line labelled observed · calculated · interpretation | `analytics/ai.ts` |
| §24 Templates | **Done (D6)** — nine templates in code, bound by ROLE to semantic fields | `dashboards/templates.ts` |
| §25 Versioning | **Done (D6)** — `dashboard_versions`, structural diff, restore, publish | `dashboards/versions.ts` |
| §26 Audit | **Done (D6)** — dashboard create/update/delete/grant/embed/share/publish/version, dataset create/update/delete/field/join/**policy**, source connect all write `auditLogs` | `lib/audit.ts` |
| §27 Security | **Done (D5)** — `dataset_policies`: row filters appended by the planner, column masking as a refusal, claim placeholders for signed embeds | `analytics/policy.ts` |
| §28 Performance | **Partial** — server-side execution and caching; aggregation only if the author wrote it by hand | — |
| §29 Modules | `datasets · visualizations · dashboards · query-proxy · data-sources` exist. `semantic`, `analytics`, `report` do not | `src/modules/` |
| §31 Frontend structure | Sidebar now has a **Visualization** group (Dashboards · Charts) | `components/layout/Sidebar.tsx` |

---

## 2. What we should NOT build

### 2.1 Export — removed

`POST /dashboards/:id/export` currently answers 501. **Delete the route and the
`dashboards.export` client function** rather than implementing it. No PDF, PNG, CSV, Excel or
JSON export of dashboards, pages or charts is in scope.

A dashboard export means a headless Chromium in the worker image, font packaging, a render queue,
object storage for the output, signed download URLs and a retention sweep — a subsystem the size of
a phase, for an artifact that goes stale the moment it is produced, when the dashboard itself is one
link away.

**Consequence, stated up front:** PLAN_12 §20's "attachment: PDF / Excel / CSV" is therefore
undeliverable. D6 delivers scheduled reports as a **scheduled digest** instead: on the cron, run the
dashboard's KPI queries server-side and send the values inline in the message plus a link to the
dashboard, through the existing senders. That is a smaller promise, and it is honest about what the
platform can actually produce.

Per-table CSV download from a data grid is **not** what was removed — a table panel may still let a
user copy or download the rows it already holds in the browser (D2). Nothing renders a document
server-side.

### 2.2 A second tenancy level

PLAN_12 §3 lists `Organization` above `Workspace`. Tenancy is settled: `workspace_id` and nothing
else. Every "organization" in PLAN_12 reads as workspace, including §17's "share with organization".

### 2.3 MUI, ECharts and a second design system

§30's frontend stack is not ours. Tailwind v4 utilities, `@base-ui/react` + shadcn, recharts, Lucide.
The one new UI dependency allowed is `react-grid-layout`.

### 2.4 A second analytics engine, now

DuckDB, ClickHouse and Trino stay out of D0–D6. The planner emits dialect-specific SQL through an
adapter interface, so adding one later is a new adapter, not a redesign. Introducing an embedded
engine before the query model exists would be optimizing a path nothing walks yet.

### 2.5 A second connector layer, alert engine, scheduler, AI integration or audit log

All five exist. New capability is a new **entry** in each — a driver in the registry, a condition
kind in `alerts`, a workflow action, a tool in the assistant, a row in `auditLogs`. A parallel
`analytics-service` with its own copies is how two truths about "may this user read this source"
come to exist.

### 2.6 Materialization / ETL

No copying customer tables into our Postgres, no scheduled extracts, no "analytics warehouse" in v1.
Queries push down to the source. The cache is a **result** cache, not a data copy.

### 2.7 AI-authored SQL

§22 already forbids it and this plan enforces it structurally: the model's output is a query model
object, validated by the same zod schema and compiled by the same planner as a hand-built chart. If
the model wants a column, it must name one the semantic layer exposes to that caller.

### 2.8 Deferred, not refused

**Maps** (§10 geographic, incl. the Malaysia state map) need a geojson pipeline and a projection
layer recharts does not provide. Parked until after D6, and the first honest option is a dedicated
map component beside the chart registry rather than a second chart engine.
**Files as sources** (CSV/Excel/Parquet, S3/R2/MinIO) and **REST/GraphQL as a dataset source** are
real §4 items but need an ingest story; they wait until the query model can express what to do with
them. **SQL Server, Oracle, MariaDB** are new drivers whenever a customer needs one.

---

## 3. Phases

Seven phases, D0–D6. D0 is load-bearing for every one that follows.

### D0 — Semantic layer + query model + planner — **SHIPPED**

**The phase that makes the rest cheap.** No new UI beyond a preview; if it lands and nothing else
does, the platform still gained the ability to answer a question without someone writing SQL.

> **As built.** Migration `0047` (`semantic_fields` + `dataset_joins`, both additive).
> Backend `src/modules/analytics/` — `schemas.ts` (the query model) · `expr.ts` (one tokenizer, used
> to validate a calculated field and to qualify its identifiers) · `plan.ts` (resolver) · `sql.ts`
> (PostgreSQL + MySQL) · `es.ts` (Elasticsearch aggregations) · `execute.ts` (cache, execution log,
> metric) · `routes.ts`. Frontend `lib/api/endpoints/analytics.ts`, `hooks/api/useAnalytics.ts`,
> `components/analytics/SemanticFieldsPanel.tsx` + `QueryExplorer.tsx`, both on `/datasets/[id]`
> (Fields · Explore). 28 pure planner/compiler tests in `test/analytics-plan.test.ts`.
>
> Two things landed differently from the sketch below. **Joins** compile into the FROM clause and
> expose an alias (`_j0`) that a calculated field may reference — the resolver stays single-dataset,
> which kept the field namespace flat instead of inventing a qualified-key syntax. **`compare`
> (previous period)** was left out: it is per-chart configuration, so it belongs to D2's config panel
> rather than to the model every caller sends.

**Migration `0047`:**

```
semantic_fields
  id, workspace_id, dataset_id → datasets.id
  key            -- stable identifier used in a query model
  label, description
  kind           -- 'dimension' | 'metric'
  expression     -- column reference OR a calculated expression (validated, allow-listed)
  agg            -- metric only: sum|count|count_distinct|avg|min|max|median|percentile
  percentile     -- metric only, when agg = percentile
  semantic_type  -- text|number|currency|percentage|date|datetime|boolean|geo|email|phone|id
  format         -- jsonb: { currency, decimals, unit, dateFormat, ... }
  sensitive      -- boolean; drives column-level masking in D5
  hidden         -- excluded from pickers, still referenceable by an existing chart
  created_by, created_at, updated_at
  unique (dataset_id, key)

dataset_joins
  id, workspace_id, dataset_id, target_dataset_id
  kind           -- inner|left
  on             -- jsonb [{ left, right }]
  created_at
```

Both are **additive**. `datasets.fields` keeps working as the auto-derived fallback: a dataset with
no `semantic_fields` rows behaves exactly as it does today.

`datasets.fields` also gains optional keys — `dataType`, `semanticType`, `nullable`, `description`,
`sensitive`, `defaultAggregation` — filled from `data-sources/introspection.ts` when a dataset is
created from a table, so **PLAN_12 §5's column metadata arrives without anyone typing it**.

One table with a `kind` discriminator, not `metrics` + `dimensions`: they share every column but two,
one loader, one resolver and one permission check. Two tables would mean two of each.

**New backend module `src/modules/analytics/`:**

```
schemas.ts   AnalyticsQuery zod  { datasetId, dimensions[], metrics[], filters[],
                                   orderBy[], limit, offset, timeRange, compare,
                                   granularity }
plan.ts      resolve semantic_fields → a logical plan; reject anything not resolvable
sql.ts       dialect adapters: postgres | mysql  (parameterized, never concatenated)
es.ts        the same plan → an Elasticsearch aggregation, reusing query-proxy/es.ts
execute.ts   plan → query-proxy → TabularResult; cache; emit the execution event
```

The dataset's own `query` becomes a **subquery** (`SELECT … FROM (<dataset query>) AS _ds`), so a
dataset stays a raw query the author controls while the planner owns everything outside it. The
existing `LIMIT` wrap, read-only transaction, `statement_timeout` and pooled client all still apply —
this phase adds no new way to reach a customer database.

**Filter operators:** `equals · not_equals · in · not_in · contains · starts_with · gt · gte · lt ·
lte · between · is_null · is_not_null · relative_date`. Values are bound parameters. A filter naming
a field the caller may not read is an error, never a silently dropped clause.

**Routes:** `POST /analytics/query`, `POST /analytics/query/preview` (unsaved model, capped rows),
`GET|POST|PATCH|DELETE /datasets/:id/fields`, `GET|POST|DELETE /datasets/:id/joins`.

**Execution log (§8):** each run emits an `analytics.query` document to the shipped
`ibrahim-events` store — `queryId · datasetId · dashboardId · userId · elapsedMs · rows · truncated ·
status · error` — plus latency to `ibrahim-metrics`. No new Postgres table; the event store is
already where this platform keeps high-volume records, and the annotations path already reads it.

**Cancellation:** an aborted HTTP request cancels the in-flight statement (`AbortSignal` → pool
client kill), and the panel timeout stays the outer bound.

**Frontend:** `lib/api/endpoints/analytics.ts`, `hooks/api/useAnalytics.ts`, and a field editor on
`/datasets/[id]` — mark dimension/metric, set aggregation, add a calculated field, preview.

**Done when:** a user picks a dataset, picks `month` + `revenue`, adds `status = COMPLETED`, and gets
correct rows with no SQL typed anywhere — on both PostgreSQL and MySQL.

### D0.1 — Dataset authoring — **SHIPPED**

Frontend-only, no migration, no new route. A correction rather than a phase: D0–D6 all build on a
dataset, and nothing in the UI could make one. `POST/PATCH/DELETE /datasets` and
`api.datasets.create|update|remove` had shipped with **zero callers** — a dataset could only be
created with a hand-written HTTP request, while the empty state told people to create one.

> **As built.** `components/datasets/DatasetEditorDialog.tsx` — one dialog for create and edit,
> because the fields are identical and two components would be two places for a rule to drift.
> Wired to `/datasets` (New dataset, plus the empty state's way out) and `/datasets/[id]`
> (Edit · Delete). `lib/sql-introspect.ts` lifts the driver-tolerant schema/column readers out of
> `/visualize/builder`, which had the only copy; `QueryState` gained `emptyAction`.
>
> **Preview is how a dataset learns its columns.** `POST /datasets/preview` already derives a
> `{key,label,kind}` per result column, so running one populates `fields` with nobody typing a
> column name — and a second preview only ADDS columns that appeared since, never overwrites a
> label somebody curated. **A generated statement is quoted by us** (`sqlTableRef`), so a table
> named in someone's schema cannot be the way a quote escapes. Delete surfaces the shipped 409
> `dataset_in_use` by NAMING the visualizations that still point at the dataset, since the status
> code alone leaves the reader with nothing to do next.

### D1 — Dashboard Studio grid — **SHIPPED**

Frontend-only. No migration: `dashboards.panels` already carries `{x,y,w,h}`.

> **As built.** `components/dashboards/` — `useDashboardEditor.ts` (the document, the undo/redo
> stacks, the debounced autosave, the panel clipboard) · `DashboardGrid.tsx` (react-grid-layout v2:
> `ResponsiveGridLayout` + `useContainerWidth`, since v2 replaced the `WidthProvider` HOC) ·
> `PanelFrame.tsx` · `PanelInspector.tsx` · `AddPanelDialog.tsx`; `/dashboards?id=` gained an edit
> mode. One backend change, no migration: `panelSchema` gained `locked`, because zod strips unknown
> keys and a lock the server drops is not a lock.
>
> Three decisions worth keeping. **One grid, two modes** — view mode is the same grid with every
> item `static`, so a viewer sees exactly what the editor arranged. **Only the widest breakpoint
> writes back** — the narrow layouts the grid derives are a rendering convenience, and saving them
> would rewrite a desktop dashboard because a phone opened it. **A panel the server has not stored
> yet does not fetch** — the studio tracks which ids a save has actually landed, so adding a panel
> never flashes a 404 while the autosave is in flight.
>
> Not built, deliberately: **align / group / bring-to-front**. PLAN_12 §9 lists them from a
> free-canvas editor; on a 12-column compacting grid, alignment is what the grid already does and
> z-order has no meaning. Lock is the one of the three that survives the translation, so lock is
> what shipped.

- `react-grid-layout` — drag, resize, snap, responsive breakpoints, collision.
- Panel actions: duplicate, delete, copy/paste (clipboard as dashboard JSON), lock, align, bring to front.
- Undo/redo as a client-side stack over the dashboard JSON; autosave debounced through the existing `PATCH /dashboards/:id`.
- Edit mode vs view mode. View mode never mutates.
- Editor chrome: left component palette, centre canvas, right properties panel (PLAN_12 §9).
- Empty-state: "Add a chart" opens the panel editor inline instead of demanding a saved visualization first.

**Done when:** a panel can be dragged, resized and duplicated, the layout survives reload, and Ctrl-Z
undoes it.

### D2 — Visualization registry + the missing panel types — **SHIPPED**

**Migration `0048`:** extend the `viz_type` enum with `kpi · table · pivot · leaderboard · combo ·
gauge · text · image · divider · iframe`. Extending an enum is additive; every stored row keeps its
type.

> **As built.** Migration `0048` does three additive things, not one: the `viz_type` values above,
> a `static` value on `viz_query_mode`, and two jsonb columns on `visualizations` — `config` and
> `query`. Backend `visualizations/schemas.ts` (`VIZ_TYPES` · `vizPanelConfigSchema` ·
> `vizQueryModelSchema` · `vizPageSchema`) + `service.ts` (`vizData` gained the planner branch,
> `applyPage`, `serializeVizData`); `dashboards/service.ts` `panelData` now takes an options object
> and passes attribution through. Frontend `components/viz/registry.ts` + `panel-types.ts` +
> `PanelRenderer.tsx` + `panels/` (Kpi · Gauge · Table · Pivot · Leaderboard · Static · the
> Recharts adapter), `lib/viz-format.ts`, and the studio's rail rebuilt around the registry
> (`PanelInspector` · `PanelTypeOptions` · `PanelQueryEditor` · `AddPanelDialog`). 18 pure schema
> tests in `test/viz-panels.test.ts`.
>
> Four decisions worth keeping. **`query` and `config` are separate columns** — what a panel ASKS
> (a D0 model) and how it is DRAWN (§11) are different objects with different validators; folding
> the model into the presentation bag is how a "formatting" change quietly becomes a query change.
> **A static panel declares itself** — `queryMode: 'static'` is refused for a chart and required for
> text/image/divider/iframe, checked on the merged shape in the PATCH path too, so a text panel can
> never be stored pointing at a dataset it will never read. **Paging is a request over the panel's
> own model, never beside it** — `page` names a limit, an offset and a sort key that the model
> already selects, refuses anything else, and is refused outright on a panel with no model, because
> paging a raw dataset result would page rows the source had already truncated. **The registry is
> what the rail reads** — `capabilities` decides whether a form is offered an x axis, axis labels, a
> legend or a dataset, so a new type is one entry and no edit to the frame, the grid or the renderer.
>
> Deliberately not built: a colour-picker per series (the CVD-safe slot palette stays the default and
> `config.colors` is the escape hatch), and the panel forms are not offered in the chart **builder** —
> a KPI is configured against a dataset's semantic fields on a dashboard panel, and a builder that
> could create one but not configure it would only be a way to save a broken visualization. The
> builder's chart list is now generated from the registry's `chart` group, so it gained `combo` and
> can no longer drift from the studio's.

**`components/viz/registry.ts`:**

```ts
register("kpi",   { component: KpiPanel,   config: kpiConfigSchema,   defaults, capabilities })
register("table", { component: TablePanel, config: tableConfigSchema, defaults, capabilities })
```

`capabilities` declares what the type consumes — how many dimensions, how many metrics, whether it
can cross-filter, whether it can drill — so the properties panel is generated from the registry and a
new chart type needs no edit to the dashboard core (§31). `ChartRenderer` becomes the registry's
recharts-backed entry rather than a switch every panel goes through.

New panels: **KPI** (value, comparison, delta %, target, sparkline), **Table** (server-side paging and
sort through the query model, column formatting from `semantic_fields.format`), **Pivot**,
**Leaderboard**, **Combo** (bar + line, dual axis), **Gauge**, and the static **Text · Image ·
Divider · Iframe**.

**Per-chart configuration (§11)** moves onto the visualization/panel: `filters · sort · limit ·
timeRange · comparison · formatting · legend · axis · labels · tooltip · colors · grid · title ·
subtitle`. Stored as jsonb on the panel, so no column churn.

**Done when:** a dashboard shows a KPI row above a table and a combo chart, all three from the same
dataset, all configured without code.

### D3 — Filters, cross-filtering, pages, drill-down — **SHIPPED**

**Migration `0049`:** `dashboards.pages` jsonb (`[{ id, name, order, panels[] }]`) and
`dashboards.filters` jsonb. Legacy rows are compiled at load time into a single page named
"Overview" — the WORKFLOW_DAG precedent: **compile the old shape, never migrate it**. `variables`
stays and keeps working; a filter is its superset.

- **Filter types (§12):** dropdown · multi-select · checkbox · radio · search · date range · number range · slider. Values come from a `distinct` query model over the bound dimension, so no author writes a value list.
- **Scope:** whole dashboard · one page · a named panel set. Resolved server-side into the query model, so a filter cannot be bypassed by a crafted client request.
- **Cross-filtering (§13):** clicking a mark emits `{field, value}` onto a client filter bus; subscribing panels re-query with the extra filter. Interaction target configured per panel (all · none · listed).
- **Drill-down (§15):** a hierarchy is an ordered list of dimension keys on the semantic layer (`year → quarter → month → day`, `country → state → city → branch`). Clicking swaps the dimension and pushes the clicked value on as a filter; a breadcrumb pops it.
- **Interactions (§16):** click → filter · drill · go to page · go to dashboard · open URL. URLs are validated and opened in a new tab; nothing in a dashboard config may cause a same-origin navigation to an arbitrary target.

**Done when:** clicking "Kuala Lumpur" on a bar chart filters every other panel on the page, and the
month bar drills into days.

> **As built.** Migration `0049` adds `dashboards.pages` and `dashboards.filters`, both jsonb,
> both additive. Backend `dashboards/filters.ts` (the resolver) + `schemas.ts` (page · filter ·
> scope · the panel-data request) + `service.ts` (`compilePages` · `flattenPages` ·
> `withDerivedPanels` · `findPanel` · `filterOptions`) + `visualizations/service.ts` (`applyDrill`,
> `extraFilters`). Frontend `components/dashboards/` — `DashboardInteraction.tsx` (the bus) ·
> `DashboardFilterBar.tsx` · `FilterEditor.tsx` · `PageTabs.tsx` · `PanelInteractionOptions.tsx`,
> with `useDashboardEditor` now editing a list of pages. 19 pure tests in
> `test/dashboard-filters.test.ts`.
>
> One rule decides the shape of the whole phase: **a request carries values, never structure.** The
> filter's field, operator, dataset and scope all come from the stored definition; the drill request
> names a LEVEL INDEX and the hierarchy is read off the panel; the only thing a caller contributes
> is what a reader could already have picked in the UI. A cross-filter is the one place a field
> name travels from the client, and the planner resolves it against the same semantic layer as
> everything else, so the worst a crafted request achieves is filtering by a column it could already
> read.
>
> **Pages compile, they never migrate** — a pre-D3 row has empty `pages` and is read as one page
> named "Overview" (the WORKFLOW_DAG precedent). `dashboards.panels` survives as the FLATTENED
> projection, derived on write and never read back, so a client that predates pages still renders
> every panel and there is still one definition of a panel. Panel ids are unique across the whole
> dashboard, because the data route addresses a panel by id alone.
>
> **A filter that cannot reach a panel says so.** A panel on another dataset, or one with no query
> model, gets `filtersSkipped` in its response and prints a line — filtered and unfiltered numbers
> sitting side by side with no explanation is the failure this phase existed to prevent. For the
> same reason the raw-dataset path REFUSES a filter or a drill rather than returning unfiltered rows
> that look filtered.
>
> Two smaller decisions: a half-open range compiles to the single comparison it implies rather than
> a fabricated bound, and a filter's options come from the planner (`GET
> /dashboards/:id/filters/:filterId/values` — distinct values, or min/max for a range), so nobody
> maintains a value list that goes stale the week a branch opens. On the share-link path a filter is
> serialized without its `datasetId` and `field`, the same reasoning that already strips a
> variable's source query.
>
> §6.4's cross-filter over-fetching is answered by the query cache rather than a coalescer: every
> panel's request key includes the filter values, so panels asking the identical question share one
> in-flight request, and panels asking different questions were always different queries. A merger
> that combined two different query models into one statement would have to invent the union of
> their groupings.

### D4 — Sharing, per-dashboard permissions, embedding — **SHIPPED**

**Migration `0050`:**

```
dashboard_grants
  id, workspace_id, dashboard_id, subject_type ('user'|'workspace'), subject_id,
  access ('view'|'edit'|'admin'), created_by, created_at
  unique (dashboard_id, subject_type, subject_id)

dashboard_embeds
  id, workspace_id, dashboard_id, name,
  options jsonb   -- { hideToolbar, hideFilters, theme, logoUrl, lockedFilters }
  secret_ref      -- vault reference for the signing key
  revoked_at, created_by, created_at
```

- Effective access = workspace role **intersected with** the grant. A grant can never widen what a
  role allows — the same rule the assistant's scoped sessions already follow.
- The shipped share token stays as "public link"; regenerating still revokes.
- **Signed embed (§18):** the host application mints a short-lived HMAC token from the embed secret
  carrying `{ embedId, exp, filters?, rls? }`. The `rls` claim feeds D5's row-level context, which is
  what makes an embed safe to put in *their* customer's browser. Options drive white-label chrome.
  Delivered as an iframe URL plus a thin `public/embed/embed.js` that sizes the frame and forwards
  filter changes — the same pattern as `public/support-sdk/support.js`.

**Done when:** a dashboard can be shared with one teammate as view-only, and embedded in an external
page with a signed token that pins the filters.

> **As built.** Migration `0050` (`dashboard_grants` + `dashboard_embeds`). Backend
> `dashboards/access.ts` (the intersection) · `embed.ts` (mint · verify · pinned filters) ·
> `embed-routes.ts` (the public door, root-mounted beside the share link) plus the grant/embed
> endpoints on `dashboards/routes.ts`. Frontend `components/dashboards/ShareDialog.tsx`,
> `app/embed/dashboards/page.tsx`, `public/embed/embed.js`. 21 pure tests in
> `test/dashboard-sharing.test.ts`.
>
> **No grants means nothing changed.** Every dashboard that exists has no rows in
> `dashboard_grants`, and for those the workspace role alone decides — exactly as before. A
> dashboard becomes restricted the moment somebody shares it, which is a deliberate act with a
> visible consequence, rather than a table appearing and quietly hiding everyone's work.
>
> **A grant narrows, never widens.** `role ∩ grant`, so granting `admin` to a viewer leaves them a
> viewer. Two exceptions are stated rather than pretended away: the **author** keeps their own
> dashboard (sharing it and losing it would make sharing something nobody does twice), and a
> **workspace admin** is not locked out, because they administer the grants and a guarantee we
> cannot keep is worse than none. A caller with no access gets a **404, not a 403** — a restricted
> dashboard must not be enumerable by the error it returns. Effective access rides back on `GET
> /dashboards/:id`, so the studio offers exactly what would not be refused.
>
> **The embed's signature is the capability.** A compact JWS (`HS256`), minted by the HOST with the
> embed's key, so we never learn who their customer is and their customer never holds a credential
> of ours. `kid` picks the key before a byte of the payload is believed; the same 401 answers a bad
> signature and an unknown embed, so a token cannot be used to enumerate embeds; lifetime is capped
> at 24h **at verification**, not only at mint, because we do not mint the ones that matter.
> Revoking stamps the row and drops the key, so tokens already sitting in someone's page stop
> working — the only revocation worth the name. There is no `secret_ref` column: the vault is
> addressed by (ownerType, ownerId, key), so the row's own id IS the reference and a second copy
> could go stale.
>
> **Pinned filters are applied server-side, in one direction.** Viewer values, then the token's,
> then the embed's — later wins, so an embed can be narrowed at mint time and never widened from
> inside the iframe. That single line is what makes one dashboard safe to show to each of a
> customer's customers. A pinned filter's option list is refused outright, since listing the values
> it could have taken only describes rows the embed exists to keep out of view.
>
> **An embedded viewer gets what DRAWS a panel, never where it comes from** — no dataset id, no
> query model, no custom SQL, and a saved visualization is resolved server-side rather than fetched
> by a frame that has no session. The token rides in the URL **fragment**, so it stays out of access
> logs and Referer headers. `public/embed/embed.js` is a loader, not an SDK: it makes the iframe,
> tracks its height and forwards filter requests — none of which can widen what the token allows.

### D5 — Row-level and column-level security, governance — **SHIPPED**

**Migration `0051`:**

```
dataset_policies
  id, workspace_id, dataset_id,
  subject_type ('role'|'user'), subject_id,
  row_filter jsonb    -- a query-model filter list, not a SQL string
  masked_fields text[]
  created_by, created_at
```

- The row filter is **appended by the planner**, after the request's own filters, in the same
  compilation pass. It is not appendable from the client and not visible in the response.
- Column-level: a masked or `sensitive` field is stripped from field listings and rejected as a
  dimension/metric for that caller — refused, never silently dropped, so nobody builds a chart that
  quietly reads nothing.
- The security context is the caller: session user for the app, the `rls` claim for a signed embed,
  the workflow author for a scheduled digest (the precedent set by PLAN_10's `investigate`).
- **Audit (§26):** dashboard created/edited/published/deleted, dataset created, source connected,
  share granted, embed minted, policy changed — all into the shipped `auditLogs`. Query execution
  stays in the event store (D0); an audit row per chart render would drown the table.
- Rate limits on `POST /analytics/query` per workspace and per user, reusing the shipped limiter.

**Done when:** the same dashboard opened by two users shows two different branch sets, with no
per-user dashboard copies.

> **As built.** Migration `0051` (`dataset_policies`, additive). Backend
> `src/modules/analytics/policy.ts` (the `SecurityContext`, the policy schemas, `resolvePolicies`) +
> `plan.ts` (the catalog gained `masked` and `policy`; `planQuery` appends the restriction) +
> `execute.ts` (`ExecuteOptions.security`, and the **cache key**) + `routes.ts` (policy CRUD,
> `effective`, `simulate`, rate limits); threaded through `dashboards/service.ts` `panelData` and
> `filterOptions`, `visualizations/service.ts` `vizData`, and the D4 embed door. Frontend
> `components/analytics/DatasetPoliciesPanel.tsx` on `/datasets/[id]` → Access. 18 pure tests in
> `test/analytics-policy.test.ts`.
>
> **Restrictions compose by AND.** Two policies matching one caller both apply. OR-ing them would
> mean adding a policy could GRANT rows, which would make "add a policy" the one operation nobody
> dares perform twice.
>
> **Nobody is implicitly covered, and nobody is implicitly exempt.** A policy applies to exactly the
> subjects it names, so a dataset with no rows behaves precisely as it did before D5 — the
> `dashboard_grants` shape — and an admin is unaffected unless a policy names the admin role or
> their user id. An automatic privilege exemption would make a policy mean something different
> depending on who wrote it.
>
> **A refusal, never a silent drop.** A masked field is stripped from `GET /datasets/:id/fields`
> *and* refused by the planner (`field_masked`), because hiding it only in the picker would make the
> mask a suggestion. A policy's OWN filter is exempt from masking — restricting by a column the
> caller may not see is the normal case, not an edge one.
>
> Four decisions the plan above did not anticipate. **`sensitive` is not itself a denial** — it
> marks a field as governed and a policy decides, via `mask_sensitive`; otherwise flagging a column
> would silently break every chart already built on it, and listing columns by hand would go stale
> the week somebody adds one. **A third subject kind, `embed`** — a signed embed has neither a user
> nor a role, so without it an embedded dashboard would either get no policy at all (unsafe) or a
> fabricated one. The token's `rls` claim only ever supplies VALUES to `{ claim: "…" }` inside a
> STORED policy, which is D3's "a request carries values, never structure" applied to the iframe; a
> token minted without the claim its policy needs is **refused**, never shown everything.
> **The result cache keys on the resolved policy**, not on the user — two people a policy treats
> identically still share one cached answer, and a workspace with no policies caches exactly as
> before, but one person's rows can never be served to another. **A public share link REFUSES a
> policied dataset** (`assertShareable`, on the panel path and the filter-values path): the link has
> no subject, so no policy can be evaluated for it, and serving unrestricted rows through it would
> have made the whole phase decorative. The answer for an outside audience is a signed embed, which
> does carry one.
>
> §26's audit was already almost complete — dashboard create/update/delete/grant/embed/share,
> dataset create/update/delete/field/join and source connect all wrote `auditLogs` before D5. What
> was added is `dataset.policy.create|update|delete` and D6's `dashboard.publish` /
> `dashboard.version.*`. Query execution deliberately stays in the event store: an audit row per
> chart render would drown the table.

### D6 — Versioning, templates, alerts, digests, AI — **SHIPPED**

**Migration `0052`:** `dashboard_versions` (`dashboard_id, version, status draft|published|archived,
definition jsonb, note, created_by, created_at`), copying the workflow version/diff/rollback shape.
`dashboards` gains `published_version`.

- **Templates (§24):** definition JSON in code (`lib/dashboard-templates.ts`), the way pipeline
  templates already work — Sales · Marketing · Finance · HR · Inventory · Support · DevOps · Model
  Monitoring · SaaS. A template binds to a dataset by asking which fields play which role. Not a table.
- **Alerts (§21):** a new `analytics` condition kind on the shipped rule schema —
  `{ datasetId, metric, filters, window, agg }` → planner → scalar → the existing comparison,
  channels, escalation and silences. Threshold, percentage change and missing-data fall out of it;
  a query failure already alerts through the evaluator's error path. **Anomaly detection is deferred**
  — the honest version needs a baseline model, and a fabricated one is worse than none.
- **Scheduled digests (§20, reduced — see §2.1):** a `report` action on the shipped workflow engine.
  Cron trigger → run the named dashboard's KPI panels server-side as the workflow author → render the
  values as text → send via `data-sources/senders.ts` with a link back. No attachment.
- **AI dashboard generation (§22):** `POST /analytics/ai/generate-dashboard`. `runOneShotJson` gets the
  dataset list and the caller-visible semantic fields, and returns a **dashboard definition**, which is
  then validated by the same zod that guards `POST /dashboards`, with every field reference re-resolved
  against what that caller may read — the `enforcePipelineInvariants` precedent from PLAN_11 R5:
  **the safety is the validator, not the prompt.** Shown as a diff against a template before it is
  accepted; the create goes through the assistant's action-request approval.
- **AI insights (§23):** `POST /analytics/ai/insights` summarizes **query results the server just
  ran**, labelling every line `observed · calculated · AI interpretation`. The model never receives a
  connection and never emits a number that is not in the result it was given.

**Done when:** "create a sales dashboard with monthly revenue, orders and top 10 products" produces a
reviewable dashboard, and every number in the insight panel traces to a row the server returned.

> **As built.** Migration `0052` (`dashboard_versions` + `dashboards.published_version`, both
> additive). Backend `dashboards/versions.ts` · `templates.ts` · `digest.ts`, `analytics/ai.ts`, an
> `analytics` kind on the shipped `alerts` condition union, and a `report` action on the shipped
> workflow action union. Frontend `components/dashboards/VersionHistorySheet.tsx` +
> `NewDashboardDialog.tsx`, `components/alerts/AnalyticsAlertRuleSheet.tsx` (a fifth tab on the
> shipped launcher), and a `report` editor in the workflow task inspector. 20 pure tests in
> `test/dashboard-d6.test.ts`.
>
> **Versions.** A version is cut DELIBERATELY — a snapshot, a publish, or the automatic one taken
> just before a restore overwrites the row — and explicitly **not** on the D1 studio's debounced
> autosave, which would bury the states that mean something under forty that do not; undo already
> covers a working session. A version carries CONTENT and never ACCESS: grants, embeds and the share
> token stay out of `definition`, so rolling back last week's layout cannot quietly restore a link
> somebody revoked on Friday. The diff is **structural** — panels matched by id across pages, so
> moving one reads as a move rather than as a delete and an unrelated add.
>
> **Publish is not a serving switch for members.** Every dashboard that exists has no published
> version, so making `published_version` gate what members see would have blanked all of them. What
> it changes is the OUTSIDE: a share link and a signed embed serve the published definition when one
> exists (`servedDashboard`), and fall back to the live row when it does not. Editors keep seeing
> their own work, which is the only way to publish without publishing blind.
>
> **Templates name roles, not columns.** Nine of them, in code (`lib/`-style, not a table: no
> per-workspace state, and a row would mean migrating nine dashboards' worth of JSON every time a
> panel type gains a config key). Binding is validated against the CALLER's field catalog — already
> masked by D5 — so a template can never be the route by which somebody reaches a column a policy
> hid. What genuinely varies between Sales and HR is which roles a reader binds and what the panels
> are called, so that is all that varies; nine bespoke layouts would have been nine chances to drift.
>
> **The alert condition carries no `sourceId`** — the dataset names the source, so `analytics` joins
> `OWN_STORE_QUERY_KINDS` (whose meaning is now "carries no sourceId", not "reads our own store").
> A window with no `timeField` and a `compare` with no window are both refused by the schema, because
> either one would silently widen to "all time". A comparison against an empty baseline is an
> **eval error**, not a 100% rise — the evaluator already treats a failed read as "no answer" rather
> than as a breach, and a fabricated denominator is how a quiet source becomes a page at 3am. A day
> is `24h` and not `1d`: `s|m|h` is the alerts module's whole duration vocabulary, and adding a unit
> would change parsing for every rule already stored. **Anomaly detection stays deferred.**
>
> **The digest runs as the workflow's AUTHOR**, with the role and the policies they hold *today* —
> re-read at send time, so somebody demoted last month cannot still be reading at their old level
> through a schedule they left behind (PLAN_10 `investigate`'s precedent). It refuses rather than
> sending an empty message, and one unreadable panel is named in the body instead of costing the
> whole report.
>
> **The AI safety is the validator, not the prompt** — `enforceDashboardInvariants`, the PLAN_11 R5
> precedent. The model returns panels made of D0 query models (there is nowhere in the shape to put
> SQL), and every reference is re-resolved against the caller's masked catalog: an invented column, a
> masked one, a granularity on a non-date field, a dimension used as a metric are each dropped with a
> warning the reviewer sees, and a proposal where nothing survives is refused rather than stored
> empty. Creating it is a separate `POST /dashboards` through the same validator a hand-built
> dashboard passes, which is what keeps the assistant's approval path in the picture. Insights get
> rows the server already ran and no connection at all; an empty result is answered directly rather
> than handed to a model that would describe flat revenue in a table with no rows.

---

## 4. Sequencing summary

| Phase | Migration | Blocks | Rough shape |
|---|---|---|---|
| **D0** semantic layer + query model + planner | `0047` | everything | **shipped** |
| **D1** studio grid | — | D2 usability | **shipped** |
| **D2** registry + KPI/table/pivot/combo/gauge/static | `0048` | D3 cross-filter targets | **shipped** |
| **D3** filters · cross-filter · pages · drill-down | `0049` | D4 embed locked filters | **shipped** |
| **D4** grants · signed embed | `0050` | D5 embed RLS claim | **shipped** |
| **D5** row/column security · audit · limits | `0051` | safe external embedding | backend-heavy, planner-local |
| **D6** versions · templates · alerts · digests · AI | `0052` | — | mostly wiring into shipped engines |

D1 can run in parallel with D0 (it touches no query path). D2 needs D0 for the table and KPI panels
to be worth anything. Nothing after D2 should start before D0 is real.

---

## 5. Acceptance criteria mapping

PLAN_12 §36, against this plan. Item 19 is struck — see §2.1.

| # | Criterion | Phase |
|---|---|---|
| 1–2 | Connect PostgreSQL, discover tables | **ships today** |
| 3–4 | Table as a dataset, preview it | **ships today**; D0 adds column metadata on creation |
| 5 | Create metrics and dimensions | D0 |
| 6 | Create a dashboard | **ships today** |
| 7–12 | Drag a chart on, pick dataset/dimension/metric, execute, render | D0 + D1 + D2 |
| 13 | Dashboard filters | D3 |
| 14–16 | Multiple charts, resize, reposition, save | D1 |
| 17 | Publish | **D6 shipped** — and it decides what people outside the workspace see, not what members see |
| 18 | Share with another user | **D4 shipped** |
| ~~19~~ | ~~Export to PDF~~ | **removed (§2.1)** |
| 20 | Scheduled report | **D6 shipped**, as a digest — no attachment |
| 21 | Configure an alert | **D6 shipped** — an `analytics` condition kind on the existing engine |
| 22 | AI dashboard from natural language | **D6 shipped** — reviewable proposal, validator-enforced |

Tenant isolation holds throughout because no phase introduces a second way to reach a data source:
every query in this plan is compiled by one planner and executed by one proxy, both of which take a
workspace and a caller.

---

## 6. Open decisions

0. ~~**Anomaly detection.**~~ **Settled in D6: deferred, not faked.** §21's threshold, percentage
   change and missing-data cases all fall out of the `analytics` condition. Anomaly does not: the
   honest version needs a baseline model, and a fabricated baseline produces a rule that fires on
   noise until everyone mutes it — at which point the real alerts are muted too.
1. **Elasticsearch through the query model.** D0 ships a `postgres | mysql` planner and an ES
   adapter. ES has no joins and different aggregation semantics — the adapter should **refuse** what it
   cannot express rather than approximate it. Confirm that a dataset declares which adapter it targets
   at creation rather than being probed per query.
2. **Where dataset field metadata lives.** This plan puts derived column metadata on `datasets.fields`
   and curated semantics in `semantic_fields`. The alternative is one table for both. Two exist because
   introspection overwrites derived metadata on refresh and must never clobber a curated label.
3. **Percentile support.** `median`/`percentile` are trivial on PostgreSQL and awkward on MySQL 5.7.
   Proposal: the planner refuses the aggregation on a dialect that cannot express it, and the picker
   hides it for that source — never a silent fallback to `avg`.
4. ~~**Cross-filter over-fetching.**~~ **Settled in D3: the query cache is the coalescer.** Each
   panel's request key includes the filter and cross-filter values, so panels asking the identical
   question share one in-flight request. Panels asking different questions were always different
   queries, and merging two different query models into one statement would mean inventing the
   union of their groupings — a bigger scan returned to both.
5. ~~**Where policies are evaluated for a public share link.**~~ **Settled in D5: they are not, so
   the link is refused.** A share token has no subject, so no row policy can be resolved for it.
   Serving unrestricted rows through it would have made D5 decorative, and inventing a "share-link
   subject" would have meant guessing. A dataset carrying any policy therefore refuses the public
   path and points at a signed embed, which does carry a subject and can be minted per customer.
6. ~~**Where the studio lives.**~~ **Settled in D1: an edit mode on `/dashboards?id=`, not a
   separate route.** The argument for splitting was that a viewer should not load
   `react-grid-layout` — but the viewer needs the grid too, or a dashboard would be positioned by
   one engine and read by another. Since both modes render the same component, a second route would
   have bought a second URL and no saved bytes.
