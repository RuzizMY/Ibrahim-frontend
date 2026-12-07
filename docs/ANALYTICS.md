# ANALYTICS.md — Real-user monitoring: sessions, page views, actions, replay

Status: **R0 – R5 built (2026-12-07, §10).** Decision record + build plan.

Question this answers: *can Ibrahim tell what the visitors of an application deployed on it experienced — which
pages, which sessions, which actions, what they saw when it broke — and should we build that ourselves?*

Short answer: **yes — build RUM (real-user monitoring) for ops and engineering, on the telemetry plane we already
run, with our own small `rum.js` and session replay through an rrweb add-on.** Assembled from open-source parts
the way Grafana Cloud Frontend Observability is (§4.1), not stored in Postgres, and not a product-analytics tool.
Funnels, retention, revenue, A/B tests, feature flags and surveys are out of scope (§6).

| Need | Home |
|---|---|
| Is the app slow or broken for real users, which deploy, which trace | **Ibrahim RUM** (this doc) |
| What did the user see and do when it broke (replay) | **Ibrahim RUM** (this doc, R4) |
| Funnels, retention, revenue, campaigns, A/B tests | **Not Ibrahim.** The customer's own product-analytics tool |
| Feature flags, surveys | **Not Ibrahim.** A dedicated tool if customers ask |

---

## 1. What exists today

| Piece | Where | What it does | Limit |
|---|---|---|---|
| Traffic analytics | `/apps/[id]/traffic` · backend `pipelines/edge-routes.ts` | `POST /beacon/:projectToken` stores one row per page view (path, referrer, device, browser, country); summary · timeseries · pages · referrers · devices · geo | Page views only. No session, no action, no user. No SDK ships — nothing in the frontend or `public/` sends the beacon, every customer hand-writes a `fetch` |
| `analytics_events` | Supabase Postgres, monthly partitions (`0104`), buffered through Redis (`beacon-buffer.ts`) | Storage for the above | The schema comment already says it: *"Postgres now, revisit ClickHouse/ES past ~5M events/day"* |
| visitor id | `sha256(ip \| ua \| day)` | Cookieless | One person = a new visitor every day; no session, no journey |
| Support SDK | `public/support-sdk/support.js` | Console · errors · network capture | Only when someone files a report; not continuous |

Nothing records a session, an action, an error a user actually hit, or what the page looked like when it broke.

---

## 2. Scope: RUM, for ops and engineering

Three different products hide under "tracking users":

| Product | Question | Reader | Market |
|---|---|---|---|
| Web analytics | How many visits, which pages, from where | Marketing | Plausible, Umami |
| Product analytics | Funnels, retention, cohorts, revenue, experiments | Product / growth | PostHog, Mixpanel, Amplitude |
| **RUM** | Is the app slow or broken for real users, and why | **Ops / engineering** | Datadog RUM, Sentry, Grafana Frontend Observability |

**The reader is ops and engineering (decided, §9).** Ibrahim is an operations platform: it already holds traces,
logs, deployments, releases, alerts and support cases. RUM is the tier where building wins something no
third-party tool can: a user's session joined to the backend trace it caused, the deploy that went out five
minutes before it broke, the support case they opened — and the replay of what they saw.

**In scope:** sessions, page views, actions (as debugging breadcrumbs), errors, Web Vitals, slow requests, session
replay, `identify()` so a support engineer can find a named user's sessions.

**Out of scope:** anything whose reader is a product or growth team — funnels, retention, cohorts, revenue,
campaigns, experiments. Page and traffic counts stay, because "did traffic drop after the deploy" is an ops question.

---

## 3. The workload decides the engine

Properties of the data:

- **Write-heavy, append-only.** 10–50 events per page view; one busy customer app is millions per day.
- **Replay is bulk.** Hundreds of KB to MBs per recorded session — a different order from events.
- **High-cardinality.** `props` is arbitrary customer JSON.
- **Analytical reads.** Group-by over time, one session's ordered timeline, percentiles.
- **Public, untrusted writers.** Any browser can post.

That is OLAP plus blob storage. Supabase Postgres is OLTP — and it is the **same database** as workspaces,
deploys and secrets. Event volume there means:

1. **Noisy neighbour.** One customer's busy app competes with every API route for the same pool.
2. **Cost tracks the customers' traffic, not ours.** Supabase storage/compute grows with their visitors.
3. **Replay in a row store** is the wrong shape entirely.

**Rules:** event data does not live in Supabase — it goes to Elasticsearch (`ibrahim-rum*`). Replay recordings
do not live in Elasticsearch — they go to object storage (S3-compatible, already configured). The existing
`analytics_events` keeps serving today's Traffic tab until RUM covers the same numbers, then retires.

---

## 4. Options considered

### A. Extend Postgres (`analytics_events` + session/event columns) — rejected
Wrong engine (§3). Fine for the page-view counter it is; not for events, never for replay.

### B. Embed a third-party tool (PostHog, Grafana Cloud, Sentry) — rejected
- ✅ Mature, replay included.
- ❌ Data outside our UI: cannot join to our traces, deploys and cases. That join is the only reason to have RUM
  in Ibrahim.
- ❌ A second identity, permission and billing model per workspace.
- ❌ Another sub-processor of our customers' visitors' data.
- ❌ Self-hosting PostHog is ClickHouse + Kafka + Redis + Postgres for a feature set mostly out of our scope.

### C. RUM on our telemetry plane (ingest → Elasticsearch, replay → object storage) — **chosen**
Most of the hard infrastructure ships already:

| Need | Already built |
|---|---|
| Ingest with quotas, rate buckets, attribute bounds | `acceptTelemetry` + ingest guards (DATADOG_IMPLT_2 O2) |
| Event storage, retention, tiers, backup | ES data streams + lifecycle (O3) + SLM snapshot |
| Blob storage + presigned URLs | the S3-compatible store pipelines, workflows and backups already use |
| Query safety (range ceiling, concurrency, timeouts) | telemetry query guard (O7) |
| Explorer UI | `DiscoverView` driver seam (as `/logs`, `/events`) |
| Alerting | alerts engine — one more condition kind (as `logs` / `traces`) |
| Dashboards | datasets + D0 planner |
| **Correlation** | `traceparent` browser → backend span · `ibrahim.app_id` → deploy/release · session → support case |

#### 4.1 Reference design: Grafana Cloud Frontend Observability
Grafana solved the same problem the same way, which is the evidence C is the right shape:
- **Faro Web SDK** (open source) collects errors, logs, Web Vitals and traces into Grafana's own telemetry pipeline.
- **Session replay is an add-on package** (`@grafana/faro-instrumentation-replay`) on the SDK's session lifecycle,
  sending to the **same collector endpoint** — not a second product. The recorder is very likely rrweb (the
  option names match: `maskTextSelector`, `blockSelector`, `maskInputOptions`); Grafana did not write one.
- Replay is joined to logs, errors, traces and vitals **by session id**.
- Replay defaults are strict: all text and inputs masked in the browser, off by default, sampled, no network
  bodies or console logs, separate viewing permission, 30-day retention (§7.6 adopts every one).

The lesson is "assemble, don't write": the recorder (rrweb, MIT), the vitals (`web-vitals`, Apache-2.0), the event
shape (OTel conventions) and the pipeline (ours, already shipped) are all existing parts. What we write is the SDK
glue, the ingest routes, the privacy layer and the screens.

Honest limit of C: ES has no joins, so nothing here does cross-event analytics beyond one session's timeline and
aggregations — which is exactly the scope (§2). Revisit a columnar store only if RUM event volume per deployment
outgrows ES (sustained > ~50M events/day).

---

## 5. Risks of building it ourselves — and how C answers each

### 5.1 Legal and privacy (highest)
We become a **data processor** of our customers' visitors. **No consent mode in v1 (decided, §9)** — so v1 is
designed to need as little consent as possible: nothing persistent, everything masked.

| Risk | Answer, built in from R0 — never "later" |
|---|---|
| PDPA (Malaysia, amended 2024), GDPR if a customer's visitors are in the EU | Processor DPA; documented retention; erasure API (§7.8) |
| PII leaking in by accident (`?email=` in URLs, reset tokens in paths, form values in props) | Scrub in the SDK **and** again at ingest: query-string allow-list (default: drop all values except `utm_*`), path segments that look like tokens/emails/ids are templated (`/users/:id`), props capped and pattern-scrubbed |
| Consent (ePrivacy: a persistent identifier needs consent) | **v1 stores no persistent identifier.** Session id lives in `sessionStorage` (one tab, gone when the tab closes); no `localStorage`, no cookie, no cross-visit anonymous id. The install page says plainly: if your visitors need consent, load `rum.js` only after it. `Rum.consent()` is reserved in the API now so adding a consent mode later is not a breaking change |
| IP address is personal data | Used for country only, truncated (/24, /48) first, never stored |
| Replay records the screen | Everything masked in the browser by default (§7.6). What we never receive we cannot leak |
| Erasure must reach every copy | Events: `delete_by_query` on live streams; replay: delete the session's objects; snapshots age out by SLM expiry — documented, not hidden |

### 5.2 Security and abuse
- **The ingest key is public** (it is in page source). It is not a secret and must not be treated like one:
  - new credential type: **write-only, RUM-only, origin-bound** (allow-list of origins; `Origin` checked server-side)
  - per-key and per-IP rate buckets (reuse O2 Lua buckets), **per-application daily quotas** (§7.9)
  - payload limits (event batch ≤ 64 KB, ≤ 200 events; replay segment ≤ 1 MB compressed)
  - bot filtering (UA list + headless signals); bots counted, not stored as sessions, never recorded
  - spoofed traffic can still inflate counts for its own app — accepted risk, same as every RUM product;
    the key can be rotated
- **Stored XSS through events.** Every collected string is rendered as text, never HTML.
- **Stored XSS through replay — the big one.** A replay is a reconstructed copy of somebody else's DOM rendered
  inside *our* authenticated UI. The player runs in an `iframe` with `sandbox` **without** `allow-scripts` and
  without `allow-same-origin`, on a page with a CSP that forbids inline script; rrweb's recorder already drops
  `<script>` content, and the player must not depend on that. A replay can never run code next to an Ibrahim session.

### 5.3 Correctness (the quiet failure)
| Problem | Answer |
|---|---|
| Finding a named user | `identify(userId)` stamps `user.id` on that session's later events; support searches by it. No cross-visit stitching in v1 (no persistent id, §5.1) |
| Session boundaries | New session after 30 min idle, 4 h max, or a new tab (`sessionStorage`) |
| Ad blockers (20–40% loss) | First-party path: customer proxies `/_rum` on their own domain; for apps on Ibrahim-managed ingress/Caddy we mount it automatically |
| Lost exit events | `sendBeacon` on `visibilitychange`/`pagehide`; `fetch keepalive` fallback; batch ≤ 64 KB (beacon limit) |
| Replay segment lost or out of order | Each segment carries `seq`; the player plays what it has and marks gaps rather than splicing |
| Clock skew, retries, duplicates | Client `event.id` (UUID v7) → dedup; server stamps receive time; skew > 5 min corrected to server time and flagged |
| SPA navigation | History API patch (`pushState`/`replaceState`/`popstate`) + bfcache `pageshow` |
| Schema drift (`price` string vs number) | `props` mapped as ES `flattened` — no mapping explosion, no type conflicts |

### 5.4 Operations
Per-app quotas, cardinality, retention, query cost — the existing O2/O3/O7 machinery, extended to one more
signal. Replay adds one object-storage prefix with a lifecycle rule. No new stateful system.

---

## 6. Out of scope — and why

The test for every feature: **does it get better because it lives next to traces, deploys and cases, for an ops
reader?** If not, a specialised tool does it better.

### 6.1 Product analytics (funnels, retention, cohorts, revenue, campaigns) — no
Reader is a product/growth team, not ops. These need per-user joins over long windows — a columnar engine
(ClickHouse) and a different product. Customers who need them use a product-analytics tool of their own choosing.
`Rum.getSessionId()` is public so any such tool can stamp our session id on its events if the customer wants to
cross-reference; Ibrahim integrates with none of them.

Note: **Ismail** is a separate company's product with a different use case (product and revenue analytics). It is
not part of Ibrahim, Ibrahim does not depend on it, and nothing in this design assumes it.

### 6.2 A/B testing (experiments) — no
- **The statistics are the product.** Sample-ratio mismatch, peeking / sequential testing, multiple comparisons,
  variance reduction, power. A wrong number is a confident business decision made on noise.
- **It depends on feature flags** for assignment (§6.3).
- **No leverage from the platform** — an experiment result does not get better next to a trace.

### 6.3 Feature flags — not now (closest to our domain; revisit)
Kill switches and progressive delivery sit next to our canary routing, so this is the one to revisit. Not now:
- **Flag evaluation is on the customer's request hot path.** If our flag service is slow or down, *their* app is.
  Ibrahim observes and deploys; it is not in anybody's request path today.
- **It needs server SDKs in every language** with local evaluation and streaming updates — a product line.
- **When revisited:** OpenFeature + flagd or Unleash, wired into deploy safety (flag flip on the app timeline,
  an alert can flip a kill switch) — not a home-grown flag service.

### 6.4 Surveys — no
In-app widgets inside somebody else's UI collecting free text that is almost always PII, with zero correlation
value. Support already has a customer-facing channel (portal, SDK widget) for the ops-relevant case.

---

## 7. What C needs — components

### 7.1 Event model (one shape, `ibrahim-rum*`)
```
@timestamp            server receive time
event.id              client UUID v7 (dedup)
event.type            page_view | action | error | vital | resource | identify | session_end | replay_segment
event.name            custom name for `action` (e.g. "checkout_submit")
ts_client             client clock, kept for skew analysis
app.id                ibrahim.app_id (from the key)       workspace.id (from the key)
app.env / app.version from SDK init (release stamp)
session.id            SDK-generated, sessionStorage; rotated per §5.3
session.replay        true when this session is being recorded
user.id               only after identify()
page.path             scrubbed + templated         page.route (SPA route pattern if given)
page.referrer         host only, external referrers
view.duration_ms      on leave
action.target         CSS selector / data-rum-name (no text content)
error.*               message, stack (scrubbed), source
vital.name/value      LCP · INP · CLS · TTFB · FCP
resource.*            slow fetch/XHR: url (scrubbed), status, duration — never bodies
trace.id / span.id    from the traceparent the SDK injected (correlation)
replay.seq / bytes    on replay_segment: segment number + size; the object key is derived, not sent
device.* browser.* os.*  from UA          geo.country  from truncated IP / CDN header
props                 flattened, bounded, scrubbed
```

### 7.2 Browser SDK — our own `rum.js` (decided, §9)
Two files, so a page that is not recorded never pays for the recorder:

| File | Size target | Loaded |
|---|---|---|
| `public/rum/rum.js` — core | ≤ 6 KB gz | always |
| `public/rum/rum-replay.js` — rrweb record + masking + segment upload | measure; rrweb record is the bulk | **only** when the app has replay on **and** this session is sampled for it |

Core API:
- `Rum.init({ key, endpoint?, env, version, sampleRate, traceOrigins, replay?: { sampleRate, onErrorSampleRate } })`
- Auto: page views (incl. SPA), errors (`error` + `unhandledrejection`), Web Vitals (`web-vitals`), view duration,
  slow `fetch`/XHR timings.
- `Rum.track(name, props)` — actions as debugging breadcrumbs. `Rum.identify(userId)`. `Rum.getSessionId()`.
  `Rum.consent()` reserved (no-op in v1).
- Actions: opt-in auto-capture on elements with `data-rum-name`; no global click-text capture.
- `traceparent` injected **only** on `fetch`/XHR to `traceOrigins` (the customer's own API). Their API's CORS must
  allow the `traceparent` header — the install page says so.
- Batch + `sendBeacon`, retry with backoff, offline queue capped.
- Session sampling decides once per session (whole sessions kept or dropped, never half a session).
- Script tag first; npm package later. Not the OpenTelemetry browser SDK (60 KB+, no session model) and not Faro
  (payload and release coupling to Grafana) — we accept OTLP from either later for teams already using one.

### 7.3 Replay add-on (`rum-replay.js`)
- **rrweb `record()`** (MIT), pinned version, with the strict configuration of §7.6.
- **Two recording modes, per app:**
  - `sampleRate` — record the whole session for N% of sessions.
  - `onErrorSampleRate` — for the rest, keep a rolling in-memory buffer (last 60 s) and upload it **only if an
    error happens**, then keep recording that session. This is the ops-shaped default: you get the minute before
    the failure without recording everyone.
- **Segments:** every 10 s or 256 KB, gzipped in the browser (`CompressionStream`), `seq`-numbered, posted to
  the replay ingest route; the final segment goes with `sendBeacon` on `pagehide`.
- **Caps:** a session stops recording at 30 min or 20 MB, says so in its last segment, and the player shows where
  it stopped.
- **Performance:** recording pauses while the tab is hidden; no canvas, no cross-origin iframes, no fonts inlined.

### 7.4 Credential
- New token kind `rum` (scope `ingest:rum`): write-only, bound to ONE application, origin allow-list, rotatable,
  prefix `rum_` so it is recognisable in page source. Created on `/apps/[id]` → Real users → Install.
- Never grants a read. Never accepted by any other route.

### 7.5 Ingest (ingest process, open CORS on these paths only)
**Events — `POST /rum/v1/events`**
1. Key → app + workspace; `Origin` checked against the allow-list (missing Origin = refuse).
2. Size limits; parse; per-event schema.
3. Scrub (§5.1) — server-side, even though the SDK already did.
4. Bot filter; UA → device/browser/os; IP → country → IP discarded.
5. Dedup on `event.id` (Redis SETNX, 24 h).
6. `acceptTelemetry` with signal `rum` — same quota, buckets, usage counters, `would_refuse` release path.
7. Write to `ibrahim-rum`.

**Replay — `POST /rum/v1/replay/:sessionId/:seq`**
1. Same key + origin check; the app must have replay enabled (else 404 — never stored "just in case").
2. Per-app replay quota (sessions/day and bytes/day, §7.9) checked before the body is read.
3. Body ≤ 1 MB gzipped; stored as-is (never decompressed on the API) to
   `rum-replay/<workspaceId>/<appId>/<yyyy-mm-dd>/<sessionId>/<seq>.json.gz`.
4. A `replay_segment` event (seq, bytes) goes to `ibrahim-rum`, so listing and the timeline need no object-store scan.

First-party mode: the SDK posts to `/_rum` on the customer's domain; for apps on Ibrahim-managed ingress/Caddy we
add that route automatically, otherwise the install page shows the one proxy rule.

### 7.6 Replay defaults — strict, fail-safe (copied from Grafana; none loosened as a product decision)

| Default | Why |
|---|---|
| **Mask all text and every input value, in the browser** (`maskAllInputs: true`, all text masked) | We cannot know which element on which customer's page holds personal data. Masking everything is an allow-list: a field added tomorrow is masked automatically; masking "known sensitive fields" is a block-list where tomorrow's field leaks. Done in the browser, so the data never leaves the device. The customer unmasks per element (`data-rum-unmask`), deliberately. With no consent mode in v1 (§5.1), this default is what makes replay defensible at all |
| **Block media and dangerous regions** (`data-rum-block`, plus `<canvas>`, `<video>`, `<iframe>` by default) | Blocked elements are recorded as an empty box of the same size — the layout replays, the content never left the page |
| **Off by default; enabled per application** | Recording users is a legal decision only the site owner can make. A vendor switching it on silently makes the customer non-compliant without knowing |
| **Sampled** (default 0% full sessions, 10% on-error) | Data minimisation — record what debugging needs, not everyone. Also cost: MBs per session |
| **No network bodies, no console logs, no keystroke values** | Bodies carry tokens and personal data; console logs dump whole objects. The trace link already answers "which request failed" without the body |
| **Separate permission (`view:replay`), every view audited** | Watching a person use a page is more sensitive than a chart. Most dashboard readers should not watch users |
| **30-day retention, object storage, own lifecycle** | Less kept, smaller breach; replay expires independently of events |

The principle is **fail-safe defaults**: the cost of a wrong default is asymmetric. An over-masked replay is less
useful; an under-masked one is a breach. Every default errs toward less data; widening is an explicit, per-app,
audited act.

Unmask/selector names map onto rrweb's masking options (`maskTextSelector`, `maskInputOptions`, `blockSelector`,
`maskTextFn`); confirm the exact unmask mechanism against the pinned rrweb version before R4.

### 7.7 Storage
- Data stream `ibrahim-rum`, template written by `bootstrapEventStore()`; `props` = `flattened`.
- Retention env `TELEMETRY_RETENTION_RUM` (default 30 d); per-workspace tier like logs.
- Optional daily rollup (`ibrahim-rum-daily`: views, sessions, errors, vitals p75 per app/path/day) so long-range
  charts do not scan raw events — kept 13 months.
- Replay: object-storage prefix `rum-replay/` with a 30-day lifecycle rule (plus a sweep where the store has no
  lifecycle support).

### 7.8 Privacy operations
- `DELETE /rum/subjects` `{ userId | sessionId }` → `delete_by_query` across `ibrahim-rum*` + delete the matching
  replay objects, audited; the answer states snapshots expire per SLM.
- Per-app settings: replay on/off + rates, unmask allowed or not, query-string allow-list, retention.
- DPA template + sub-processor list in docs.

### 7.9 Volume and quotas — per customer application (decided, §9)
Quotas are set **per application**, not per workspace: one noisy app must not starve its siblings, and the
application is the thing the key is bound to. Starting defaults, tuned after the first real apps; operators raise
them (`workspace_limits`-style rows, no self-service raise — the O2 reasoning):

| Limit | Default per app | On exceed |
|---|---|---|
| RUM events / day | 2 M | refuse with `429` + Retry-After to UTC midnight (counted as `would_refuse` until enforcement is on) |
| Event rate | 200 events/s, burst 1 000 | `429` |
| Replay sessions / day | 2 000 | new sessions not recorded; events still flow |
| Replay bytes / day | 5 GB | same |
| Single replay | 30 min or 20 MB | recording stops, marked |

Usage is shown per app on its Install page, beside the quota.

### 7.10 Queries
| Question | Engine |
|---|---|
| Counts, top pages, errors, devices, geo, vitals percentiles | ES aggregations (guarded, O7) |
| Session list (filter: has error, slow LCP, user id, version, has replay) | ES search |
| One session's timeline | ES search by `session.id`, sorted |
| Session ↔ backend | `trace.id` → `/traces/[traceId]`; `app.version` → release/deploy |
| Replay | list `replay_segment` events → presigned GETs for the segments → player |

### 7.11 UI (`/apps/[id]` → Operate → Real users; plus a workspace `/rum` explorer)
- **Overview:** sessions, error rate, vitals p75 — on the deploy markers.
- **Sessions:** list → one session: timeline (views, actions, errors, slow requests with their traces) beside the
  **replay player**, the two scrubbing together.
- **Pages / Errors / Vitals:** breakdowns.
- **Install:** key, origins, snippet, first-party proxy rule, replay switch + rates, consent guidance ("load after
  consent if your visitors need it").
- Player: `rrweb` Replayer in a sandboxed iframe (§5.2), segments fetched by presigned URL.
- Existing Traffic tab keeps working until R5.

### 7.12 Cross-module seams
- Alerts: `rum` condition kind (error rate, LCP/INP p75, sessions dropped vs baseline).
- Canary analysis: RUM error rate / INP of the canary version as an extra signal.
- Support: the support SDK report carries `session.id` → the case links to the session and its replay.
- Assistant: read tools `searchRumSessions`, `getRumSession`, `getRumVitals` (read-only, scrubbed). No replay
  access for the model.
- Dashboards: platform rollup "real users" panel.

---

## 8. Phases

| Phase | Ships | Exit check |
|---|---|---|
| **R0 — foundations** | event model, `rum` key + origin check, events ingest with scrubbing/bot filter/dedup, `ibrahim-rum` stream, per-app quotas, retention, erasure API | events from a test page land scrubbed; a wrong origin is refused; erasure removes a subject |
| **R1 — core SDK** | `rum.js`: page views (SPA), errors, vitals, slow requests, sessions (`sessionStorage`), actions, `identify`, beacon batching | lost-on-exit rate < 2% in a test harness; ≤ 6 KB gz; nothing written to `localStorage` or cookies |
| **R2 — read** | Overview, Pages, Errors, Sessions + timeline, Install page | page-view numbers match the old Traffic tab on the same app ±5% |
| **R3 — correlation** ✅ | `traceparent` injection, session → trace, version → deploy markers, support case link | one click from a slow page view to its backend trace |
| **R4 — replay** ✅ | `rum-replay.js` (rrweb, §7.3 modes, §7.6 defaults), replay ingest → object storage, sandboxed player beside the timeline, `view:replay` + audit, lifecycle | a fixture page with inputs, text and a card form replays with nothing readable unless unmasked; replay off = zero bytes recorded; a recorded `<script>` and an `onerror` attribute never execute in the player |
| **R5 — integrations** ✅ | `rum` alerts, canary signal, assistant tools; retire `analytics_events` | old beacon route redirects into RUM ingest |

Privacy (§5.1) and abuse (§5.2) controls are in R0; replay's masking and sandbox are in R4's exit check, not after it.

---

## 9. Decisions (answers to the open questions, 2026-12-07)

| # | Question | Decision | Consequence in this doc |
|---|---|---|---|
| 1 | Primary reader | **Ops / engineering** | Scope is RUM (§2); funnels/retention/product analytics removed (§6.1) |
| 2 | Consent | **No consent mode yet** | v1 stores nothing persistent (`sessionStorage` only, no cross-visit id), replay fully masked by default, `Rum.consent()` reserved; install page tells customers with consent obligations to load the script after consent (§5.1) |
| 3 | Track Ibrahim's own users | **No** | Ibrahim's frontend does not load `rum.js`; test with a fixture app |
| 4 | Expected volume | **Per customer application** | Quotas bound to the application, defaults in §7.9, operator-raised |
| 5 | SDK | **Our own small `rum.js`, replay via an rrweb add-on** | Core + lazily loaded `rum-replay.js` (§7.2, §7.3); replay moves from "later, if asked" to R4 |
| 6 | Ismail | **Separate company, different use case** | Not part of Ibrahim, no connector, no ownership line; product analytics is simply out of scope (§6.1) |

Still open, not blocking R0:
- **Customers' EU visitors / regulated data (health, finance).** When the first such customer appears, add a
  consent mode (persistent id only after `Rum.consent('granted')`, replay gated on consent) and decide data
  residency. The API slot already exists.
- **Quota numbers** in §7.9 are starting values; revisit after the first month of real apps.

---

## 10. Built

### R0 — foundations (2026-12-07)

Backend only (`ibrahim-service`); no screen yet (the Install page is R2). Migration `0110_rum` — applied to the
local test DB only, **not Supabase**.

| Piece | Where |
|---|---|
| Key + per-app settings/limits | `rum_keys` · `rum_app_settings` (`db/schema/rum.ts`) |
| Ingest `POST /api/v1/rum/v1/events?key=rum_…` | `modules/rum/ingest-routes.ts` — ingest process + API while `INGEST_INLINE` |
| Scrubbing | `modules/rum/scrub.ts` (text · URL · path templating · props) + `normalize.ts` |
| UA / bots / country / IP truncation | `modules/rum/ua.ts` |
| Per-app quota, rate, per-IP bucket, dedup, usage | `modules/rum/guards.ts` (one Lua script) |
| Queue → store | queue `rum-ingest` → `rumStore.write` (`telemetry-store/es/rum.ts`) → data stream `ibrahim-rum` |
| Retention | `TELEMETRY_RETENTION_RUM` (30d) via the shipped `bootstrapEventStore` lifecycle |
| Management | `GET /applications/:id/rum` · `POST/PATCH/DELETE /applications/:id/rum/keys[/:keyId]` · `PATCH /applications/:id/rum/settings` |
| Erasure | `DELETE /rum/subjects { applicationId?, userId \| sessionId }` — admin, audited |
| Tests | `test/rum-scrub.test.ts` (pure) · `test/rum-routes.test.ts` (Postgres + Redis; the erasure case needs ES and skips without it) |

Departures from §4–§7, and why:

- **The key is its own table, not an `api_tokens` row with `ingest:rum`.** It is public (in page source), so it is
  stored in the clear and shown again on the Install page; hashing a value anyone can read buys nothing. It is bound
  to one application and an origin list, which `api_tokens` has no place for. No auth plugin knows the `rum_`
  prefix, so "never grants a read, never accepted elsewhere" holds by construction (tested).
- **The key rides in the query string**, not a header: `sendBeacon` cannot set headers, and a custom header forces
  a CORS preflight on every batch. Bodies are accepted as `text/plain` JSON for the same reason.
- **RUM is not a fifth `Signal` of the routed telemetry store.** It has a small ES-only writer inside
  `telemetry-store/` instead. Adding a signal would have dragged ClickHouse modes, tables and cutover checks along.
  On a ClickHouse-only deployment ingest answers `503 rum_store_unavailable`.
- **Own guard instead of `acceptTelemetry`.** The limits are per application (§7.9), and the key is public, so a
  per-IP bucket (`RUM_IP_EVENTS_PER_MINUTE`, IP truncated + hashed, never stored) sits beside the per-app bucket.
  Same rules as O2: counts before enforcement (follows `TELEMETRY_ENFORCE_LIMITS`), atomic Lua, fail open. RUM
  events do not count against the workspace telemetry byte quota.
- **`@timestamp` is the client's time when within `RUM_MAX_CLOCK_SKEW_MS` (5 min), else receive time +
  `clock_skewed: true`.** `received_at` and `ts_client` are both kept. Pure receive time would scramble a session
  timeline flushed from the offline queue.
- **Dedup is two layers.** Redis `SET NX` (24 h) keeps a resent beacon from counting against the quota. The
  stored `_id` = hash(app id + client event id), so a duplicate that slips past Redis is a 409 in ES, not a second
  row. Namespacing by app means a forged id cannot suppress another tenant's event. A batch refused after dedup
  un-marks its ids, so the retry is not read as a duplicate.
- **Country comes from CDN headers only** (`cf-ipcountry`, Vercel, CloudFront). There is no GeoIP database in the
  platform; without a CDN header the country is absent, never guessed.
- **Erasure is synchronous** `delete_by_query` over `ibrahim-rum*` and returns the count. The answer says that
  snapshot copies expire with the SLM policy.

Not in R0 and still owed: the daily rollup stream (§7.7), the first-party `/_rum` proxy (§5.3). Reading it is R2
(§10.1).


### R1 — core SDK (2026-12-07)

| Piece | Where |
|---|---|
| Source (readable, edit here) | `sdk/rum/rum.js` (frontend repo) |
| Served file | `public/rum/rum.js` — minified by `npm run build:rum` (`scripts/build-rum-sdk.mjs`, Next's bundled terser; no new dependency). **3.8 KB gzipped** (budget 6 KB) |
| Behaviour tests | `lib/rum-sdk.test.ts` — the served file in a `vm` page where `localStorage` and `document.cookie` are traps; also fails if the served file is stale or over budget |
| Exit harness | `lib/rum-exit.test.ts` — real headless Chromium (Playwright's cached shell or `RUM_HARNESS_CHROME`), skipped without one. Pages leave 30 ms–1.5 s after load, mostly before the 5 s flush timer. **150 pages: 2 274 / 2 274 events arrived, 0.00 % lost** (bar: < 2 %). Default 60 pages; `RUM_HARNESS_RUNS` raises it |
| Backend | event type `view_end` (`modules/rum/schemas.ts`, `normalize.ts`) |

What it sends: `page_view` (first load, `pushState`/`replaceState`/`popstate`, bfcache restore), `view_end` with
`view.duration_ms`, errors (`error`, `unhandledrejection`, `Rum.error()`; 25 per view), Web Vitals (LCP · INP · CLS ·
FCP · TTFB, once at the first hide), slow or failed `fetch`/XHR (≥ 1 s, ≥ 500, or network error; never bodies),
actions (`Rum.track()`, clicks on `[data-rum-name]`), `identify`.

Init: `Rum.init({ key, endpoint, env, version, sampleRate, traceOrigins, queryAllowList, slowRequestMs, route })`, or
`<script data-key data-endpoint data-env data-version>`. Also `Rum.getSessionId()`, `Rum.flush()`, and
`Rum.consent()` (reserved, no-op).

Departures from §7.2, and why:

- **Web Vitals are hand-written on `PerformanceObserver`, not the `web-vitals` package.** The SDK is a plain script
  with no bundler, and the budget is 6 KB. It uses the same thresholds and the same CLS session windows. INP is the
  worst interaction, ignoring one per 50. Values are final for the hard navigation only: SPA views get no vitals,
  the same as `web-vitals`.
- **`view_end` is a new event type.** Sending the page view only at leave would carry a start time older than the
  5-minute skew window, and the server would replace it with the receive time. So `page_view` keeps the start time
  and `view_end` carries the duration.
- **Transport.** Batches of up to 50 events or 60 KB. A 5 s timer uses `fetch` (`keepalive`, `credentials: omit`,
  `text/plain`). Hide and `pagehide` use `sendBeacon`, falling back to `fetch keepalive`. 429/5xx/network errors
  back off from 2 s to 60 s and honour `Retry-After`. 401/403 stop the SDK for the page. The offline queue is
  500 events in memory, never persisted. Resent events keep their id, so the server dedups them.
- **Session sampling installs nothing** for a session sampled out: no patches, no listeners.
- **A duplicated tab shares its session.** Browsers copy `sessionStorage` on duplicate and `window.open`, so both
  tabs keep the session id. Accepted, since it needs no persistent id.
- **`session_end` is not sent.** A session ends by idling out, and nothing on the page can observe that moment.
  The server still accepts the type.

### 10.1 Built — R2 (2026-12-07)

Reads over `ibrahim-rum*` and the screens. No migration.

| Piece | Where |
|---|---|
| Reader | `telemetry-store/es/rum-read.ts` — `rumOverview` · `rumPages` · `rumErrors` · `rumSessions` · `rumSession` |
| Routes | `modules/rum/read-routes.ts`: `GET /applications/:id/rum/{overview,pages,errors,sessions,sessions/:sessionId}?from&to&env&version` (+ `limit`; sessions also `hasError` · `slowLcp` · `userId` · `path`) |
| Guard | O7 query guard with a new signal `rum`: range required, ≤ `TELEMETRY_QUERY_MAX_RANGE_RUM` (30d), concurrency slot, ES timeout, `telemetry.query` metric |
| Error grouping | `error.group` keyword written at ingest (`errorGroup` in `modules/rum/scrub.ts`); pushed onto a live stream at boot by `bootstrapEventStore` |
| Install payload | `GET /applications/:id/rum` gained `ingestEndpoint` (the ingest host, not the API's) |
| Screens | `/apps/[id]/rum/{overview,sessions,sessions/[sessionId],pages,errors,install}` — sidebar group **Real users** |
| Frontend plumbing | `lib/api/endpoints/rum.ts` · `hooks/api/useRum.ts` · `lib/rum-scope.ts` · `components/rum/shared.tsx` |
| Tests | `test/rum-routes.test.ts` → "RUM reads (R2)" (range refusal, tenancy, id validation; the read-back case needs ES) · `test/rum-scrub.test.ts` → `errorGroup` |

Decisions, and why:

- **The time range is the app's context-bar range; environment and version are RUM's own filters.** RUM's
  `app.env`/`app.version` are whatever the snippet says (`data-env`, `data-version`), which need not match an
  Application environment's slot, so the pickers list what the data contains. Consequence: the widest window
  on screen is the context bar's 7d, though the API takes 30d.
- **Errors are grouped by a keyword written at ingest**, not at read time: `error.message` is `match_only_text`
  and cannot be aggregated. The group is the type plus the first message line with numbers, hex ids and quoted
  values folded. Errors stored before R2 have no group and do not appear on the Errors view.
- **A session filter selects sessions, then describes each from all its events** (two queries). One filtered
  query would describe an "has an error" session by its errors alone; a `bucket_selector` after a size-limited
  `terms` returns fewer sessions than exist.
- **Version markers are RUM's own** (first event carrying a new `app.version` in the window). Joining them to
  the deployment that shipped them is R3.
- **Pages are ordered by all activity on a path, then re-sorted by views.** Ordering a `terms` by a filter
  sub-aggregation's count is not worth the version-specific path syntax; top 100 of 200 candidates.
- **Counts are Elasticsearch's**: sessions and users are `cardinality` (HyperLogLog), exact below 3 000.
- **Every collected string is rendered as text.** No `dangerouslySetInnerHTML` anywhere under `rum/` (§5.2).
- A slow request that carried a `traceparent` links to `/traces/<id>` from the timeline — the link only; the
  rest of R3 (deploy markers, support case link) is not done.

Not in R2: the R2 exit check (page-view numbers vs the old Traffic tab ±5%) has not been run — it needs a
running stack with ES and a page carrying both the old beacon and `rum.js`. The Vitals breakdown lives on
Overview (p75 + rating mix) and Pages (LCP/INP/CLS per page) rather than a fifth screen. No erasure screen
(the admin route from R0 stands). Not opened in a browser.

### 10.2 Built — R3 correlation (2026-12-07)

No migration. Exit check: **Overview → Slowest page loads → Backend trace** is one click, for every load whose
server sent the header below.

| Piece | Where |
|---|---|
| Page load → trace | SDK 1.1.0 reads `Server-Timing: traceparent;desc="00-<trace>-<span>-01"` off the navigation entry and stamps it on the first `page_view` and its vitals (`sdk/rum/rum.js` → `navTrace`). 3.9 KB gz |
| Slowest loads | `rumSlowLoads` (`telemetry-store/es/rum-read.ts`) · `GET /applications/:id/rum/slow-loads` — LCP ≥ 2.5 s or TTFB ≥ 800 ms, slowest first, with `traceId` and `withTrace` |
| Version → deployment | `modules/rum/correlate.ts` (pure) — `GET …/rum/overview` now returns `versions[].deploymentId/deployedAt/lagMs` and `deployments.items` (markers in the window) |
| Support case ↔ session | support SDK sends `rumSessionId` (`Rum.getSessionId()`, flushed first) → `support/rum-link.ts` writes a `support_case_links` row `rum_session` with a server-built snapshot + href; `GET …/rum/sessions/:sessionId` returns `cases` |
| Screens | Overview: solid deploy markers (red when failed / rolled back), dashed for versions no deployment matches, versions list says "deployed … · users first ran it N min after", Slowest page loads panel. Session: trace link on page view + vitals, Support cases panel. Install: version stamping, Server-Timing example, support note. Case page: "Real-user session" link kind |
| Tests | `test/rum-correlate.test.ts` (pure) · `test/rum-routes.test.ts` → "RUM correlation (R3)" · `lib/rum-sdk.test.ts` (Server-Timing, unsampled id) · `lib/rum-exit.test.ts` → the header reaches the page view in real headless Chromium |

Decisions, and why:

- **The page's own trace comes from `Server-Timing`, not a guess.** A browser cannot send a header on a
  navigation, so the server that rendered the HTML names its trace. This is the convention OTel's
  `ServerTimingPropagator` and the commercial RUM agents use. Without the header the load says "no trace" and the
  panel tells the reader how to add it. An all-zero trace id is refused. SPA views get none — the HTML response
  did not serve them; their requests carry their own `traceparent`.
- **Version ↔ deployment is an exact join.** Equal strings, or two hex shas where one prefixes the other (≥ 7
  characters). The snippet's `data-version` is the customer's text; matching anything looser would draw a deploy
  marker for a release users never ran. The install page says to stamp it with `$IBRAHIM_SHA` or the release
  version. For each version the deployment is the latest match live by first-seen (10 min grace for a rollout
  still finishing), else the earliest after. Failed and rolled-back deployments still count.
- **RUM's environment is free text, a deployment's is a slot.** `prod/production/live`, `staging/stage/uat`,
  `dev/development` map; anything else filters deployments by nothing, and the marker label then names the slot.
- **A failed deployments read is `available: false`, never an empty list** — "no deploys" would be a wrong answer.
- **A report's session is located from the session's events**, inside the workspace, not from the report's
  `applicationId` (a claim typed into a page). Fallback: the case's application if it exists in this workspace;
  otherwise the link is kept with no href. Lookup is bounded at 3 s and never fails the report.
- **`rum_session` links are written by ingest only.** It is not in `LINK_TARGET_TYPES`, so nobody can POST one
  with a hand-made snapshot. Session → cases rides `read:support` + the support module; without them the session
  page gets `allowed: false`, never a 403.
- **`Rum.getSessionId()` is null for a session sampled out.** An id with no events behind it would link a case to
  nothing.

Not in R3: the canary signal and `rum` alert kind (R5). Not opened in a browser against a running stack; the
ES-backed read-back cases skip without Elasticsearch.

### 10.3 Built — R4 session replay (2026-12-07)

Backend migration `0111_rum_replay` (columns on `rum_app_settings`; local test DB only, **not Supabase**). Exit check,
in real headless Chromium (`lib/rum-replay-exit.test.ts`): a fixture page with text, a card form and typed values
records with none of nine planted strings readable, while the `data-rum-unmask` heading and the unmasked non-password
input do appear; with replay off the recorder is never fetched and no `/replay` request is made; a hostile recording
(`<script>`, `onerror=`, `onload=`, a `srcdoc` iframe, a `javascript:` link, a late-added `onerror` image) is rebuilt
in the player — its text is there — and nothing in it runs or fetches.

| Piece | Where |
|---|---|
| Settings | `PATCH /applications/:id/rum/replay` (admin, audited `rum.replay_settings_update` with before/after; refused without object storage) — on/off, full-session rate (default 0), on-error rate (default 10%), allow unmasking (default off), who may watch (`admin` default, or `editor`). `GET …/rum` returns them plus limits and `canView`. Install page → Session replay |
| Browser config | `GET /rum/v1/config?key=` — origin-checked, cached 60 s; `{replay:{enabled:false}}` or the rates + caps. rum.js 1.2.0 asks once per session and draws the mode once: `f` whole session, `b` buffer-until-error, `x` none (`sdk/rum/rum.js` → `replay`). 4.4 KB gz |
| Recorder | `sdk/rum/rum-replay.js` + `replay-sanitize.js` → `public/rum/rum-replay.js` (rolldown bundle with `@rrweb/record` 2.3.1, pinned exactly; 25 KB gz, loaded only for a sampled session). Segments every 10 s / 256 KB, gzip via `CompressionStream`; a hidden or closing page sends plain JSON by `sendBeacon` (`enc=none`) because a gzip cannot finish in time. Recording stops while hidden. A 401/403/404/413/429 ends recording for the session |
| Ingest | `POST /rum/v1/replay?key&session&seq&enc[&final&stop]` (`modules/rum/replay-ingest-routes.ts`): key → origin → replay on (else 404) → storage → shape → Content-Length → bot (202, nothing stored) → quota, all before the body is read. Stored as sent under `rum-replay/<ws>/<app>/<day>/<session>/<seq>.json[.gz]`, plus a `replay_segment` event in `ibrahim-rum` |
| Quota | `replay-guard.ts` — one Lua script: sessions/day, bytes/day, per-session bytes; the session's day is fixed by its first segment so a recording over midnight is not cut in half. Always enforced (not tied to `TELEMETRY_ENFORCE_LIMITS`), fails open on a Redis error |
| Reading | `GET …/sessions/:sessionId/replay` — role check, then the segment list, gaps and stop reason, a 15-min grant bound to user + workspace + app + session, and an audit row `rum.replay_view`. `GET …/replay/:seq?view=<grant>` re-checks the role, derives the object key from the ES event (never from the caller) and streams the bytes `no-store` |
| Player | `sdk/rum/player.js` + `@rrweb/replay` → `public/rum/player.html`, one self-contained page whose meta CSP allows only that script by sha256, `connect-src 'none'`, `img-src data: blob:`, `form-action 'none'`. `components/rum/ReplayPlayer.tsx` fetches + decodes (`lib/rum-replay.ts`) and posts events in; timeline offsets seek it and the current row is marked; gaps and the stop point are marked on the scrubber, never spliced |
| Lifecycle | queue `rum-replay-sweep` (6 h) deletes day folders past `RUM_REPLAY_RETENTION_DAYS` (30); a bucket lifecycle rule on `rum-replay/` is better where the store has one. Subject erasure deletes the subject's recordings before their events |
| Lists | Sessions → "Recorded" filter + a mark per row (`hasReplay`). The session page says when a session was not recorded and why a reader may not watch one |
| Tests | backend `test/rum-replay.test.ts` (ES read-back cases skip without Elasticsearch) · `lib/rum-replay-sanitize.test.ts` · `lib/rum-sdk.test.ts` → replay bootstrap · `lib/rum-replay-exit.test.ts` (real Chromium) |

Decisions, and why:

- **Masking happens twice in the browser.** rrweb masks text (`maskTextSelector: '*'`) and every input value
  (`maskAllInputs`). It records attributes as written, and `title`, `alt`, `placeholder`, `aria-label`, `data-*`,
  `<meta content>` and URL query strings carry personal data too. So `replay-sanitize.js` runs on every event:
  layout attributes are kept, unknown attribute values are masked (the name stays so CSS still matches), `on*`
  handlers and `value`/`srcset`/`rr_dataURL` are dropped, URLs keep origin + path, `isChecked` is always false, and
  comments and script bodies are emptied.
- **Unmasking goes through the mask functions.** rrweb 2.3.1 has no unmask selector. `maskTextFn` / `maskInputFn`
  get the element, and return it as written only when the app allows unmasking and the element is inside
  `[data-rum-unmask]`. Passwords, `cc-*`, `one-time-code` and `[data-rum-mask]` are never unmasked.
- **The server decides, the page cannot.** A snippet cannot switch recording on: the mode comes from `/config`, and
  ingest refuses a segment for an app with replay off (404, nothing stored). The `replay: false` /
  `data-replay="off"` option only ever turns it off.
- **Segments are streamed through the API, not presigned.** The bucket is often an internal MinIO with no CORS, and
  the player cannot fetch anything at all. A grant from the audited manifest is the only way to the bytes, and the
  role is checked again on every segment, so a demotion takes effect within one request.
- **`view:replay` is its own token scope.** `read:*` does not include it. Watching a person is not the same as
  reading a chart (§7.6).
- **The player is a separate document with a strict CSP, not an outer sandbox.** With `sandbox` and no
  `allow-same-origin`, rrweb's own inner iframe would also become an opaque origin that rrweb cannot reach into.
  Two layers hold instead. The player's CSP allows only its own hashed script and no network, and the inner frame
  inherits that CSP. rrweb rebuilds the page in a frame with `sandbox="allow-same-origin"` and no scripts, and it
  forces that attribute regardless of what the recording says.
- **Images do not load in the player.** `img-src data: blob:` and `inlineImages: false` mean a recording shows
  image boxes, not pictures. Loading the original URLs would make the viewer's browser call the customer's
  servers.
- **On-error mode is a two-checkout ring.** Checkouts are every 30 s, and the two newest are kept, which is 30–60 s
  of history. On an error that history is uploaded and the session switches to full recording.
- **A missing segment is a gap.** A lost beacon or an unreadable object shows as a marker on the scrubber, and the
  player skips the missing time without filling anything in.

Not in R4: first-party `/_rum` proxying of `/config` and `/replay`, which needs the same proxy rule as events. Not
opened in a browser against a running stack.

### 10.4 Built — R5 integrations (2026-12-07)

No migration. Exit check: **the old beacon route feeds RUM ingest** — `POST /beacon/:projectToken` writes no
`analytics_events` row any more; its page view goes through the RUM path into `ibrahim-rum` under the application
that owns the project.

| Piece | Where |
|---|---|
| Reads for other modules | `telemetry-store/es/rum-signals.ts` — `rumHealth` (one window: sessions, errors, vitals p75) · `rumVersionsIn` · `rumVersionSplit` (canary vs other versions) · `rumTraffic`. A new file, so R4's functions in `rum-read.ts` stay untouched |
| `rum` alert kind | `alerts/schemas.ts` (`rumQuerySchema`) · `modules/rum/alerts.ts` (`rumCheckValue` pure + `evaluateRumCheck`) · checks `error-rate` · `errors` · `vital-p75` · `sessions-drop` |
| Canary signal | `deployments/schemas.ts` → `canaryAnalysisSchema.rum` · `modules/rum/canary.ts` (`judgeRumCanary` pure + `analyzeRumCanary`) · `deployments/runner.ts` canary loop · the verdict rides `CanaryAnalysis.data.rum` |
| Assistant | `assistant/tools.rum.ts` — `searchRumSessions` · `getRumSession` · `getRumVitals`; module `apps`; added to the `application` scope with guidance |
| Beacon → RUM | `modules/rum/beacon-bridge.ts` (`acceptLegacyBeacon`) called from `pipelines/edge-routes.ts` |
| Traffic tab | `GET /applications/:id/rum/traffic` (`modules/rum/traffic-routes.ts`) → `/apps/[id]/traffic` origin view |
| Screens | `/alerts` → New alert rule → **Real users** (`components/alerts/RumAlertRuleSheet.tsx`) · canary strip shows the real-user line (`components/apps/CanaryStrip.tsx`) · Traffic tab reads RUM (`hooks/api/useRumTraffic.ts`) |
| Tests | `test/rum-r5.test.ts` (pure: alert values, canary judge, beacon session + scrubbing, tool registry) · `test/pipelines.test.ts` (beacon answers `410 beacon_retired` for a project no application wraps; history still reads) |

Decisions, and why:

- **An alert rule names ONE application.** A RUM error rate across every app would average a busy shop with an idle
  admin page. `env`/`version` are RUM's own free text, the same filters the Real users screens offer.
- **A thin window is no answer, never 0%.** `error-rate` below `minSessions` (default 20), a vital with no samples,
  and `sessions-drop` with an empty previous window all throw `NoAnswerError`; a timed-out or partial read throws too.
  Windows are at most 24 h, because `sessions-drop` reads two of them and RUM reads stop at 30 days.
- **`sessions-drop` is positive when traffic fell** (+60 = 60% fewer than the window before), so a rule reads
  "> 50", not "< -50".
- **The canary baseline is the other versions live in the same hold**, not the window before the deploy. Both
  populations see the same hour, the same CDN and the same traffic mix. The canary side is the sessions whose
  `app.version` matches the deployment by the R3 rule (equal, or sha prefixes ≥ 7).
- **Real users can only FAIL a canary step.** Inconclusive (no matching version, fewer than `minSessions`, store
  down) is logged and the step goes on. At a 5% weight a quiet site may see no browser in a hold, and a signal that
  blocked every such deploy would get switched off. The traces analysis keeps its own inconclusive rules.
- **The RUM block lives inside `canary.analysis`.** It runs only when analysis is on, and the external-router
  (ALB) canary has no analysis at all, so it gets none either. There is no screen to edit `analysis` yet; it is set on
  the service's canary config through the API, as before.
- **Assistant tools never see replay or `props`**, and a stack is cut to its first four lines. Windows default to
  the last 24 h and go through `checkTimeRange('rum')`.
- **The beacon goes through RUM ingest, not around it.** Same scrubbing, bot filter, per-app quota/rate/per-IP
  buckets and queue. Its session id is `beacon-` + hash(app, **truncated** IP, UA, UTC day), which is the old
  visitor id's recipe minus the full IP, so the bridge makes no identifier the old route did not. The payload's own
  `visitorId`, `device`, `browser` and `country` are ignored.
- **Origins.** Once the application has a RUM key, its allow-list applies to the beacon too (missing Origin =
  refused). An app with no key is accepted from anywhere, which is what the old route did. A project no application
  wraps answers `410 beacon_retired` rather than dropping the view. Responses carry `Deprecation: true`.
- **The Traffic tab counts sessions, not visitors.** RUM keeps no cross-visit id (§5.1). Bounce is the share of
  sessions with one page view, computed only up to 10 000 sessions in the window; past that it reads "—". The range
  is 7d/30d (RUM reads stop at 30 days; the old tab offered 90d).
- **`analytics_events` is not dropped.** Nothing writes it now. The `/projects/:id/analytics/*` routes still read
  the history until monthly partitions age out, and the buffer drain stays for rows already queued. Dropping the
  table is a later migration.

Not in R5: an "Alert on this" button on the Real users screens (they belong to R4's work in progress), a canary
analysis editor, and the daily rollup (§7.7). The ES-backed paths (alert evaluation against real data, the canary
split, `rumTraffic`) have no test against a running Elasticsearch. Not opened in a browser.

---

## 11. Sources

- Grafana — [Introducing Session Replay in Frontend Observability](https://grafana.com/blog/visual-playback-of-the-user-journey-introducing-session-replay-in-grafana-cloud-frontend-observability/)
- Grafana docs — [Session Replay: how it works](https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/session-replay/how-it-works/) ·
  [data privacy](https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/session-replay/data-privacy/) ·
  [instrument](https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/session-replay/instrument/)
- PostHog docs — [Session replay privacy controls](https://posthog.com/docs/session-replay/privacy) (comparison of defaults)
- rrweb — <https://github.com/rrweb-io/rrweb> (MIT)
