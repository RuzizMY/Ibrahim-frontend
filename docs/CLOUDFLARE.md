# CLOUDFLARE.md — Cloudflare connector (scope)

> **Backend:** `../../backend-service/ibrahim-service` — new module `src/modules/cloudflare/`
> **Frontend:** `lib/api/endpoints/cloudflare.ts` · `hooks/api/useCloudflare.ts` · `components/cloudflare/` · `app/cloudflare/`
> **Related:** [PLAN_6_IMPLT.md](./PLAN_6_IMPLT.md) (applications / domains) · [PLAN_7_IMPLT.md](./PLAN_7_IMPLT.md) (telemetry ingest) · [MULTI_TENANT.md](./MULTI_TENANT.md)
> **Status:** **C0–C5 shipped.** C6–C7 not started.

---

## 0. What already exists — do not rebuild it

Cloudflare is **already a first-class credential** in the platform. Three things ship today:

| Thing | Where | Shape |
|---|---|---|
| Provider registry entry | `src/modules/cloud-accounts/registry.ts` | `cloudflare: { config: { accountId }, secretKeys: ['apiToken'], requiredSecrets: ['apiToken'] }` |
| Inventory driver | `src/modules/cloud-accounts/drivers.ts:264` | `ping` (account fetch) · `listResources` (zones → `cdn`, workers → `serverless`, R2 → `storage`) · `getCost` throws `billing_scope_missing` |
| DNS write path | `src/modules/applications/domains.ts:326` | private `cloudflare<T>()` fetch helper, longest-suffix `cloudflareZoneFor`, idempotent record publish/delete, token pulled from the vault via `loadAccountSecrets` |

Frontend already consumes it: `components/cloud/shared.tsx` has the provider spec + orange badge, `/settings → Cloud` connects it, `/apps/[id]/domains` picks a Cloudflare account to auto-publish the record.

**Consequences for this scope:**

1. **No new credential store, no new table.** A Cloudflare connection *is* a `cloud_accounts` row with `provider='cloudflare'`. Everything below resolves its token through `loadAccount` + `loadAccountSecrets`, exactly like `domains.ts` does.
2. **Zero migrations, every phase.** App↔zone binding already exists per-domain (`zoneId` / `recordId` / `cloudAccountId` on the domain ext row); C6 rides `alert_rules.condition` and C7 rides `cloud_accounts.config` (§7).
3. ~~The private `cloudflare()` helper in `domains.ts` gets replaced by the new module's client.~~ **Done in C1** — `domains.ts` now calls `cloudflare/client.ts` and `zoneForHostname`, so there is one Cloudflare fetch path in the codebase. Its error codes (`dns_provider_error`, `zone_not_found`) are preserved deliberately; `/apps/[id]/domains` is written against them.

---

## 1. Ground rules

| Rule | Meaning |
|---|---|
| **One credential** | `cloud_accounts` + vault. The Settings UI must never create a parallel `data_sources` row for Cloudflare. |
| **Read live, cache short** | No sync jobs, no mirrored inventory tables. Every read hits the CF API and is cached in Redis for 30–120s per (accountId, path). Rate limit is 1200 req / 5 min per token — a per-account token bucket in the client refuses rather than getting the token throttled. |
| **Two protocols, one module** | REST (`/client/v4`) for config, GraphQL (`/client/v4/graphql`) for analytics. Both live in `src/modules/cloudflare/`; the frontend never sees the split — it calls typed REST routes on *our* API. |
| **Rulesets only** | Firewall writes target the ruleset engine (`/rulesets/phases/...`). The deprecated `/firewall/rules` and Page Rules APIs are not implemented. |
| **Plan-aware, not plan-broken** | Logpush, Instant Logs, 1-minute analytics granularity and Bot Management are Enterprise. Every such surface checks the capability probe + the zone's plan first and renders a "not on this plan" state — never an error toast, never an empty spinner. |
| **Secrets stay server-side** | The API token is written once from the browser and never read back except through the existing admin+session `reveal` route. |
| **Mutations are audited** | Every write route calls `writeAudit` with the zone id and the diff, same as `cloud-accounts/routes.ts`. `Idempotency-Key` is already added by `lib/api/client.ts`. |

---

## 2. Backend — `src/modules/cloudflare/`

```
src/modules/cloudflare/
  client.ts     CF REST fetch: token resolution, envelope unwrap, cursor/page pagination,
                error → ProviderError mapping, Redis read cache, per-account rate-limit bucket
  graphql.ts    GraphQL Analytics client + typed dataset builders (§3)
  service.ts    account resolution (workspace-scoped, provider must be cloudflare),
                capability probes, zone normalization, zone-for-hostname lookup
  schemas.ts    zod request/response schemas
  routes.ts     the REST surface (§4)
```

Registered by appending `cloudflareRoutes` to `apiModules` in `src/modules/index.ts` (append-only, per the existing convention).

`config.ts` already has `CLOUDFLARE_API_BASE`. C0 adds `CLOUDFLARE_CACHE_TTL_MS` (60s), `CLOUDFLARE_RATE_LIMIT` (900 per 5 min — below Cloudflare's 1200 so a UI sweep cannot throttle the shipped app-domain DNS writes that share the token) and `CLOUDFLARE_CAPABILITY_TTL_MS` (5 min). C3 adds `CLOUDFLARE_GRAPHQL_TIMEOUT_MS`.

### Capability matrix (`service.ts`) — measured, not read

**Correction to the original scope.** There is no scope-introspection endpoint for
Cloudflare API tokens: `GET /user/tokens/verify` reports only that a token is live
(`active` / `disabled` / `expired`), and `GET /user/tokens/:id`, which does return a
permission list, requires a user-owned credential rather than the scoped token itself.
A `scopes: string[]` field cannot be populated.

So capability is **probed**: one cheap read per capability, where a 403 means "this
token is not permitted" and anything else means "something is broken". The two must
not be conflated — that distinction is what makes a scoped-token product usable.

```ts
type ProbeState = 'ok' | 'denied' | 'error' | 'unknown'

interface CloudflareCapabilities {
  accountId: string; cfAccountId: string; accountName: string | null
  tokenValid: boolean
  tokenStatus: string | null      // active | disabled | expired
  tokenError: string | null
  zoneCount: number | null
  probedZoneId: string | null     // null = account-level probes only
  probes: Record<CapabilityKey, {
    state: ProbeState
    permission: string            // the Cloudflare permission to grant when denied
    label: string
    message: string | null
  }>
  checkedAt: string
}
```

`unknown` is a first-class answer, not a loading state, and it covers three real cases:

- **writes** — cannot be measured without writing, so they are never probed;
- **unshipped phases** — logs and health checks are probed by C7/C6, not C0. `analytics`
  is probed as of C3, over GraphQL, which fails differently (§8.6);
- **no zone selected** — `dns`, `zoneSettings` and `firewall` are zone-scoped, so they stay
  unknown until the caller names a zone (`?zoneId=`).

A dead token short-circuits everything: no probe runs, because their answers would be
meaningless. Probe results are cached for `CLOUDFLARE_CAPABILITY_TTL_MS`; `?refresh=1`
re-measures, which is how a user sees the effect of widening a token.

Plan gating (`enterpriseOnly`) moves to C3, where the first Enterprise-only surface
(1-minute analytics granularity) actually appears — the zone's plan name already
arrives on the zone object.

---

## 3. Analytics via GraphQL (`graphql.ts`)

REST has no traffic analytics worth using. All of it comes from the GraphQL Analytics API, `POST /client/v4/graphql`.

| Our route | Dataset | Fields |
|---|---|---|
| traffic timeseries | `httpRequestsAdaptiveGroups` | `count`, `sum.edgeResponseBytes`, `avg.sampleInterval`, dim `datetimeMinute`/`datetimeHour` |
| cache | same | `dimensions.cacheStatus` → hit ratio |
| status codes | same | `dimensions.edgeResponseStatus` |
| geo | same | `dimensions.clientCountryName` |
| top paths / hosts / referers | same | `dimensions.clientRequestPath`, `clientRequestHTTPHost`, `clientRefererHost` (**not** `refererHost` — that is the legacy `httpRequests1dGroups` name and fails the whole document) |
| threats | `firewallEventsAdaptive` | `action`, `ruleId`, `source`, `clientIP`, `clientCountryName`, `userAgent` |
| workers | `workersInvocationsAdaptive` | requests, errors, CPU time |
| DNS | `dnsAnalyticsAdaptiveGroups` | query volume, response codes |
| health checks | `healthCheckEventsAdaptiveGroups` | region, status, failure reason |

Rules: sampling-aware (multiply by `sampleInterval` where CF returns it), granularity chosen from range (`1h`→minute where the plan allows, else hour), retention clamp (30d; 7d on free/pro for some datasets) applied server-side so the UI's range picker can't ask for data that does not exist.

---

## 4. Route surface

All under `/api/v1`, all account-scoped. `:accountId` is a `cloud_accounts.id` whose provider must be `cloudflare` (404 for a foreign workspace, 400 `wrong_provider` otherwise — reuse `domains.ts`'s existing error codes).

Guards: reads `viewer` + `read:infra`; writes `editor` + `write:infra`; nothing here is credential-class (the token is never returned).

```
GET    /cloudflare/accounts                                  connected CF accounts + capabilities (thin list)
GET    /cloudflare/accounts/:id/verify                       capability matrix (§2), forced refresh with ?refresh=1

# Zones
GET    /cloudflare/accounts/:id/zones                        list (name, status, plan, paused, nameServers, devMode)
GET    /cloudflare/accounts/:id/zones/:zoneId                one zone + SSL/cert summary
GET    /cloudflare/accounts/:id/zones/:zoneId/settings       normalized settings (cache level, TTLs, minify, Brotli,
                                                             HTTP/3, Always Online, SSL mode, min TLS, HSTS, WAF level)
PATCH  /cloudflare/accounts/:id/zones/:zoneId/settings       one or many settings (write-through, audited)
POST   /cloudflare/accounts/:id/zones/:zoneId/purge          { everything } | { files[] } | { tags[] } | { hosts[] } | { prefixes[] }

# DNS
GET    /cloudflare/accounts/:id/zones/:zoneId/dns            paginated, ?type= ?name= ?search=
POST   /cloudflare/accounts/:id/zones/:zoneId/dns
PATCH  /cloudflare/accounts/:id/zones/:zoneId/dns/:recordId
DELETE /cloudflare/accounts/:id/zones/:zoneId/dns/:recordId
POST   /cloudflare/accounts/:id/zones/:zoneId/dns/import     BIND zone-file paste (C1b, optional)

# SSL
GET    /cloudflare/accounts/:id/zones/:zoneId/ssl            cert packs, validation state, expiry, universal SSL on/off

# Analytics (GraphQL-backed)
GET    /cloudflare/accounts/:id/zones/:zoneId/analytics      ?range=1h|6h|24h|7d|30d &dimension=time|status|country|path|host|referer|cache
GET    /cloudflare/accounts/:id/zones/:zoneId/threats        firewall events, grouped or raw, ?action= ?ruleId= ?country=
GET    /cloudflare/accounts/:id/workers/analytics            per-script invocations / errors / CPU

# Firewall (ruleset engine)
GET    /cloudflare/accounts/:id/zones/:zoneId/rules          custom + managed + ratelimit phases, normalized to one shape
PUT    /cloudflare/accounts/:id/zones/:zoneId/rules/:phase   replace a phase entrypoint ruleset (audited, diffed)
PATCH  /cloudflare/accounts/:id/zones/:zoneId/rules/:phase/:ruleId   enable/disable/override one rule
GET    /cloudflare/accounts/:id/zones/:zoneId/access-rules   IP / ASN / country allow-block list
POST   /cloudflare/accounts/:id/zones/:zoneId/access-rules
DELETE /cloudflare/accounts/:id/zones/:zoneId/access-rules/:ruleId

# Monitoring
GET    /cloudflare/accounts/:id/zones/:zoneId/health-checks  + latest events
POST   /cloudflare/accounts/:id/zones/:zoneId/health-checks
GET    /cloudflare/accounts/:id/audit-logs                   ?since= ?actor= ?action=

# Alerting (C6)
GET    /cloudflare/accounts/:id/alert-policies
POST   /cloudflare/accounts/:id/alert-policies/bootstrap     create webhook destination pointing at us + N default policies
POST   /webhooks/cloudflare/:ingestToken                     PUBLIC ingest → alert rows (HMAC-verified, no session)
```

**Reused, not duplicated:** the account's resource inventory (zones/workers/R2 as generic `CloudResource`s) stays on `GET /cloud-accounts/:id/resources` and keeps rendering in `/cloud`. The Cloudflare page links to it rather than re-listing.

---

## 5. Frontend

### 5.1 API layer

`lib/api/endpoints/cloudflare.ts` → exported as `api.cloudflare.*`, mirroring §4 one-for-one. Types: `CfZone`, `CfZoneSettings`, `CfDnsRecord`, `CfSslStatus`, `CfAnalyticsSeries`, `CfThreatEvent`, `CfRule`, `CfRulePhase`, `CfAccessRule`, `CfHealthCheck`, `CfAuditEntry`, `CloudflareCapabilities`.

`hooks/api/useCloudflare.ts` + `queryKeys` additions:

```ts
cloudflareAccounts: () => wsKey("cloudflare"),
cloudflareCaps: (id: string) => wsKey("cloudflare", id, "caps"),
cloudflareZones: (id: string, args?: object) => wsKey("cloudflare", id, "zones", args),
cloudflareZone: (id: string, zoneId: string, part?: string, args?: object) =>
  wsKey("cloudflare", id, "zones", zoneId, part, args),
```

Mutations invalidate `["cloudflare", ws, accountId, "zones", zoneId]` — never a manual refetch.

### 5.2 Components — `components/cloudflare/`

| File | Role |
|---|---|
| `shared.tsx` | `useCloudflareAccounts()` selector, `AccountPicker`, `ZonePicker`, status badges, plan badge, `CapabilityGate` (renders the "token lacks `X` scope" / "Enterprise only" state) |
| `ZoneOverview.tsx` | headline tiles (requests, bandwidth, cache hit %, threats blocked) + 24h sparkline |
| `DnsTable.tsx` | record table, inline edit, proxy (orange-cloud) toggle, add/delete dialog |
| `CachePanel.tsx` | cache level, TTLs, tiered cache, Always Online; purge dialog (everything / URL / tag / host / prefix) |
| `FirewallPanel.tsx` | rules per phase, enable/disable, managed-ruleset overrides, access rules, rate limits |
| `AnalyticsCharts.tsx` | Recharts: requests/bytes over time, status split, cache split, geo table, top paths |
| `ThreatsTable.tsx` | firewall events, faceted by action / rule / country |
| `HealthChecks.tsx` | check list + event history |
| `SslPanel.tsx` | cert packs, mode, min TLS, expiry countdown |

Note the existing name clash: `components/settings/FirewallPanel.tsx` is the *platform node* firewall. The Cloudflare one lives under `components/cloudflare/` — do not merge them.

### 5.3 Settings — `app/settings/page.tsx`

Add one entry to `TABS`:

```ts
{ id: "cloudflare", label: "Cloudflare", title: "Cloudflare" },
```

rendering `<CloudflareConnectPanel />`, which:

- lists `useCloudAccounts({ provider: "cloudflare" })` in the same left-rail shape as `ConnectionsPanel` / `CloudAccountsPanel`;
- connects via the existing `CloudConnectForm` pinned to `provider="cloudflare"` (Account ID + API Token) — so create/update/delete/test/reveal all reuse `useCloudAccounts` and no new backend CRUD is written;
- after save, calls `GET .../verify` and renders the **capability matrix as a checklist**: which of DNS / Settings / Cache Purge / Firewall / Analytics / Logs the token can do, with the exact scope name to add for each missing one. This is the piece that makes a scoped-token product usable;
- links out to `/cloudflare` once at least one account is `connected`.

The `Cloud` tab is unchanged — a Cloudflare account still appears there as a generic provider.

### 5.4 Sidebar

`components/layout/Sidebar.tsx`, Infrastructure section, next to `{ href: "/cloud", label: "Cloud", icon: Cloud }`:

```ts
{ href: "/cloudflare", label: "Cloudflare", icon: CloudCog },
```

**Gated on connection**, per the requirement: the section builds its item list from `useCloudAccounts({ provider: "cloudflare" })` and omits the entry when the list is empty. `NAV_SECTIONS` is currently a static const, so this needs the Infrastructure section's items computed inside the component (both the full sidebar and the collapsed rail read the same computed array — they must not drift). The page itself stays routable when typed directly, and renders a "connect Cloudflare in Settings" empty state.

### 5.5 The page — `app/cloudflare/`

```
app/cloudflare/page.tsx              account picker + zone list + account-wide overview
app/cloudflare/[zoneId]/page.tsx     one zone, tabbed
```

Zone tabs: **Overview · DNS · Cache · Firewall · Analytics · SSL · Health · Audit**. Every tab wrapped in `CapabilityGate`. Layout follows the house pattern — `p-6 space-y-6`, `Card`, outline status badges, dark-first.

### 5.6 Apps integration (the second consumption point)

Two surfaces, both additive:

**`/apps/[id]/domains`** — when a domain's `provider === "cloudflare"`, the domain card grows a Cloudflare strip: zone name + plan, proxy status with a toggle, SSL mode and cert expiry, 24h requests/threats sparkline, and a **"Purge cache for this domain"** button (host-scoped purge, not a full-zone nuke). All of it reads via the domain's already-stored `cloudAccountId` + `zoneId` — no new binding UI.

**`/apps/[id]/traffic`** — the shipped traffic analytics reads our own telemetry. Where the app has a Cloudflare-bound domain, add an **"Edge (Cloudflare)"** source toggle so the user can compare origin-observed traffic against edge-observed traffic. Cloudflare sees bots and blocked requests our origin never does — that delta is the value.

Deliberately out of scope for apps: creating zones, changing nameservers, editing arbitrary DNS from inside an app. Those live on `/cloudflare`.

---

## 6. Phases

| Phase | Deliverable | Backend | Frontend |
|---|---|---|---|
| **C0** ✅ | Connect + prove the token | `client.ts`, `service.ts`, `/accounts`, `/verify`, `/zones` | `endpoints/cloudflare.ts`, `useCloudflare.ts`, Settings tab + capability checklist, gated sidebar entry, `/cloudflare` list page |
| **C1** ✅ | Zones · DNS · SSL | `dns.ts` (CRUD + app-domain guards), `ssl.ts` (tolerant multi-read), `domains.ts` rewire | `app/cloudflare/[zoneId]`, `DnsTable`, `SslPanel`, zone overview |
| **C2** ✅ | Cache + zone settings | `settings.ts` (curated allow-list + downgrade guard), `cache.ts` (purge, Enterprise gate) | `CachePanel` on the zone page |
| **C3** ✅ | Analytics + threats | `graphql.ts` (client, window resolution, sampling), `analytics.ts` (7 dimensions + workers), `threats.ts` (facets + raw events), GraphQL analytics probe | `AnalyticsCharts` + `ZoneTrafficTiles`, `ThreatsTable`, `CapabilityGate`, Analytics · Threats tabs |
| **C4** ✅ | Firewall (write) | `firewall.ts` (phases, diff, version guard, catch-all guard), `access-rules.ts` (CRUD + self-lockout guard) | `FirewallPanel` — phase editor with reorder, diff confirmation, managed overrides, access-rule list |
| **C5** ✅ | Apps seam | `host` filter on analytics + threats, `zoneId`/`recordId` on the app domain view (host purge already shipped in C2) | `AppDomainStrip` on `/apps/[id]/domains`, Origin ↔ Edge toggle on `/apps/[id]/traffic` |
| **C6** | Alerts + health checks | `cloudflare` alert **condition kind** (§8), health check CRUD | `HealthChecks` tab, CF checks selectable in the shipped `/alerts` rule builder |
| **C7** | Logpush → our telemetry | Logpush job management, CF log-field normalizer, `LOG_SOURCE_KINDS += 'cloudflare'` | edge logs appear in the shipped `/logs` with `source=cloudflare`; Enterprise-gated |

C0–C3 is the useful product. C4 is the first destructive-write surface (a bad WAF rule takes a site
down) — shipped with a diff confirmation, a version guard and an audited diff (§8.7).

---

## 7. Tables

**None. No phase adds a table.** Zones, DNS, rules and analytics are read live and cached — never mirrored. The two pieces of state that must persist ride on rows that already exist:

| State | Where it lives | Why not a table |
|---|---|---|
| CF alert conditions | `alert_rules.condition` jsonb | `k8s` and `workflow` conditions already do exactly this (§8) |
| Logpush job id | `cloud_accounts.config.logpushJobId` (widen the `cloudflare` zod in `registry.ts`) | one id per account; a table for one nullable string is not worth a migration |

---

## 8. Relationship to shipped features — three near-collisions

Each of these looks like a duplicate and is not. Read this before building C4, C6 or C7.

### 8.1 C4 firewall vs. the shipped `/settings → Firewall`

Two different objects with the same word on them.

| | Shipped platform firewall | C4 Cloudflare firewall |
|---|---|---|
| Storage | `firewall_rules` table (`db/schema/pipelines.ts:154`), workspace-scoped | none — read live from CF |
| API | `/firewall-rules` CRUD in `modules/pipelines/edge-routes.ts:183` | `/cloudflare/.../rules` (§4) |
| UI | `components/settings/FirewallPanel.tsx` | `components/cloudflare/FirewallPanel.tsx` |
| Rule model | `matchType: ip \| country \| path` + `matchValue` + `action: block \| allow \| challenge` | CF ruleset engine — full expression language, managed-ruleset overrides, rate limits |
| **Enforcement** | **none.** Nothing outside the CRUD route reads `firewall_rules`; `hits` is never incremented. It is a registry with no data plane. | Cloudflare's edge — real |

So there is no functional overlap today, and the collision is in naming, not behaviour. Two consequences:

1. Keep them separate in C4. **Done** — the shipped tab already reads "Edge Firewall" with the title
   "Edge Firewall Rules (platform)"; the Cloudflare one lives only on `/cloudflare/[zoneId] → Firewall`.
2. **C4b (opportunity, optional):** give the shipped table a data plane by compiling a `firewall_rules` row into a CF access rule / custom rule on the zones bound to that workspace's apps. `ip → access rule`, `country → access rule`, `path → custom rule expression`; write back the CF rule id and hydrate `hits` from `firewallEventsAdaptive`. That turns a dead stub into the product's portable firewall abstraction instead of leaving two firewall screens that mean different things. Deferred until C4 ships; noted here so C4's data model does not preclude it.

### 8.2 C6 alerts — the scoped webhook design was wrong, use a condition kind

The alerts engine is **rule-evaluated, not push-fed**: `alerts.ruleId` is `notNull`, `value` and `threshold` are `notNull`, and the evaluator owns `alert_rules.evalState`. A webhook-pushed Cloudflare notification has no rule, no value and no threshold — ingesting it means inventing synthetic rules, which is a second alerting model wearing the first one's table.

The precedent to follow is already in the code: `k8s` and `workflow` conditions were added as members of the `conditionQuerySchema` discriminated union (`modules/alerts/schemas.ts:121`), each collapsing platform-collected state into **one scalar** so the shipped `operator`/`threshold` half of the rule keeps working unchanged.

C6 does the same — a `cloudflare` condition kind, evaluated by polling CF GraphQL over `window`:

```ts
{ kind: 'cloudflare',
  accountId: string,          // cloud_accounts.id
  zoneId: string,
  check: 'threats-blocked' | 'requests' | 'edge-5xx-rate' | 'origin-5xx-rate'
       | 'cache-hit-ratio' | 'health-check-down' | 'cert-expiry-days',
  window: '5m' }
```

Like `metric`, `k8s` and `workflow`, it carries no `sourceId` (add it to the `superRefine` exemption list). Free as a result: acknowledge, silence, escalation, notification channels, the `/alerts` table, alert history. **Dropped from the scope:** `POST /webhooks/cloudflare/:ingestToken`, `POST /alert-policies/bootstrap`, HMAC verification, and the `cloudflare_webhook_tokens` table. Health checks stay in C6 as a *page tab* (browse checks + event history); `health-check-down` is how they alert.

### 8.4 C1 DNS vs. the shipped app-domain publisher (added during C1)

Not in the original scope, found while building: `applications/domains.ts` publishes a
record into the *same zone* the DNS screen edits, and stores its id on
`app_domains_ext.recordId`. Two ordinary-looking edits break an app silently.

| Edit | What breaks | Response |
|---|---|---|
| Delete the record | `app_domains_ext.recordId` is orphaned — the app still believes its domain is published, and the hostname stops resolving | **409 `record_managed_by_app`, not overridable.** Removing a domain belongs to the app screen |
| Turn the orange cloud on | Cloudflare terminates TLS, so the ACME HTTP-01 challenge never reaches the origin and cert-manager's renewal fails — weeks later, silently | **409 unless `acknowledgeProxyBreaksAcme: true`.** This is the exact hazard the shipped publisher documents when it hardcodes `proxied: false` |

Every DNS record therefore carries `managedBy: { appId, domainId, domain, acmeState } | null`,
resolved by one join against our own tables per listing. The table labels those rows,
disables their delete, and puts the certificate warning in the edit dialog *before* the
click — the 409 is the backstop, not the user experience.

### 8.5 C2 zone settings — an allow-list, not a key/value editor (decided during C2)

Cloudflare's settings endpoint returns roughly a hundred keys. Rendering them generically
would ship a form that can break a live site with a typo and would surface settings
Cloudflare has since removed. C2 therefore writes only a **curated allow-list**
(`settings.ts`), grouped Cache / Performance / Security. Anything outside it is neither
shown nor writable — `400 unknown_setting`.

Three exclusions are deliberate:

| Excluded | Why |
|---|---|
| `minify` | Cloudflare removed it in 2024; it lives in Transform Rules now. A control for it would do nothing |
| `security_header` (HSTS) | its value is a nested object; a half-built editor writes malformed values. Listed **read-only** so it is visible, never written — same rule as C1's structured DNS types |
| everything else CF returns | not understood by the platform, so not offered |

Two behaviours worth keeping when extending this:

- **Plan gates are reported, not hidden.** Cloudflare sets `editable: false` per setting
  when the zone's plan excludes it. That renders disabled with the reason, and a write
  that fails on a plan gate is reported *beside* the writes that succeeded — settings are
  written one at a time, so partial success is a real outcome and is never shown as
  success.
- **Security downgrades need an acknowledgement.** `ssl: off|flexible`,
  `min_tls_version: 1.0|1.1`, `always_use_https: off`, `security_level: off`, and
  `browser_check: off` return `409 setting_weakens_security` unless
  `acknowledgeInsecure: true`. This is C1's ACME guard applied to the same class of
  hazard: nothing appears broken afterwards — Flexible SSL even keeps the browser
  padlock — which is exactly why it cannot be a silent PATCH.

Purge is separated by blast radius rather than being one call with a flag:
`purge_everything` needs `confirmPurgeEverything: true` (and the UI makes you type the
words), because it sends every subsequent request to the origin at once. Purge by **tag**
or **prefix** is Enterprise-only and is refused locally against the zone's plan, so the
error names the plan instead of arriving as a confusing 403.

### 8.6 C3 analytics — the window is part of the answer (decided during C3)

Cloudflare's GraphQL numbers are not directly renderable, for three reasons that all
have the same failure mode: a chart that looks right and is wrong.

| Problem | What C3 does |
|---|---|
| **Sampling.** Adaptive datasets return a sampled `count` plus the interval sampled at. A busy zone sampled 1-in-10 reports a tenth of its traffic | every count is multiplied by `avg(sampleInterval)` server-side, and `sampled` + `sampleInterval` ride on the response so the UI can say the number is an estimate |
| **Retention.** A range the plan does not keep is an *error* from Cloudflare, which reads to a user as "analytics is broken" | `resolveWindow` clamps the range against a per-plan retention table before the query, and returns `clamped: { requested, granted, retentionDays }` — the UI says why it is showing 24h when 30d was clicked |
| **Granularity.** 1-minute buckets are Enterprise-only | short ranges fall back to hourly buckets with `granularityClamped: true`, rather than failing |

Four smaller decisions worth keeping:

- **One query per screen, not per chart.** GraphQL is metered much harder than REST, so
  the summary and the requested slice come back in one document (aliased root fields), and
  the threats screen gets its five facets plus the event list the same way. Fanning out one
  route per tile would exhaust an account's budget on a single page load.
- **Literals, not variables.** Cloudflare's schema names its scalars `string`/`int`
  (lowercase) and its filter inputs per dataset, so a portable `$x: String!` declaration
  fails validation against the real API. Values are inlined as JSON-escaped GraphQL string
  literals — `gqlLiteral()` — which is why a filter value cannot break out of the literal
  (there is a test for exactly that).
- **GraphQL denial ≠ GraphQL failure.** A missing permission arrives as HTTP 200 with an
  `errors` array. `graphql.ts` maps that back onto the same `cloudflare_scope_missing`
  a REST 403 produces, which is what lets the capability probe report analytics as
  *denied* (name the permission) rather than *error* (something is broken).
- **Field names are per dataset, and a wrong one is fatal to the whole query.** The adaptive
  datasets use the `clientReferer*` family; `refererHost` belongs to `httpRequests1dGroups`.
  Because one unknown field fails the *entire* document — summary aliases included — an
  "unknown field" GraphQL error maps to `cloudflare_unsupported_field` and `getZoneAnalytics`
  retries summary-only, returning `breakdownUnavailable` with the reason. A breakdown the plan
  or dataset does not carry costs one slice, never the screen.
- **Cached requests are not only `hit`.** `stale`, `updating` and `revalidated` never
  reached the origin either; counting only `hit` understates every cache ratio.

The zone-level Threats tab is read-only on purpose: browsing what the edge blocked must
not be one click from writing a rule. That is C4, with its own confirmation and diff.

### 8.7 C4 firewall — Cloudflare has no per-rule write (decided during C4)

The ruleset engine replaces a **whole phase** per write: there is no "update rule 3" endpoint
for an entrypoint ruleset, only `PUT …/phases/{phase}/entrypoint` with every rule in order.
Three consequences shaped the design, and each is a rule to keep when extending it.

| Consequence | What C4 does |
|---|---|
| A caller who did not read the phase cannot safely write it | `expectedVersion` is **required** when the entrypoint exists; a mismatch is `409 ruleset_changed`, never a merge. Blind writes are `400 expected_version_required` |
| A field dropped on the read is **deleted** on the next write | `actionParameters` and `ratelimit` are carried opaquely end to end — read, draft, and back. A `skip` rule's configuration survives an edit to the rule above it (there is a test for exactly that) |
| "The rules were replaced" does not answer "who took the site down at 14:02" | every replace returns and audits a diff: added / removed / changed (with field names) / reordered. The UI shows that same diff in a confirmation *before* the write |

Two guards, matching C1's ACME and C2's downgrade pattern — refuse by default, proceed on an
explicit acknowledgement, and warn in the UI before the click rather than only in the 409:

- **`rule_blocks_everything`** — an *enabled, blocking* rule whose expression matches every
  request (`true`, `ip.src ne 0.0.0.0`). A `log` rule matching everything is fine and is not
  guarded; an already-live catch-all is not re-flagged, so it cannot block an unrelated edit.
- **`rule_blocks_you`** — an IP access rule matching the address the request came from,
  including a `/16`–`/24` range containing it. ASN and country are *not* guarded: resolving them
  needs a lookup we do not have, and guessing would refuse valid rules.

**Managed rulesets are override-only.** `PUT` on `http_request_firewall_managed` is
`400 managed_phase_override_only`, and the single-rule `PATCH` refuses `action`/`expression`
(`managed_rule_not_editable`) — Cloudflare's WAF rules are Cloudflare's. On/off and an action
override are ours. The per-rule `PATCH` path (used for that, and for "just disable this custom
rule") merges against a fresh read before sending, because Cloudflare's rule update replaces the
rule with what it is given.

A phase Cloudflare 404s is **empty, not broken**: a zone that has never had rate-limit rules has
no entrypoint at all, and a write creates one. Only a real failure sets `unavailable`.

### 8.8 C5 apps seam — one binding, two screens (decided during C5)

An application domain the platform published *is* a DNS record in a zone this connector manages,
so C5 is a rendering problem, not a data problem. Four decisions:

- **No new binding UI, and no new lookup.** `app_domains_ext` already stores
  `cloudAccountId` + `zoneId` + `recordId`; C5 only exposes the last two on `DomainView`
  (additive, no migration). Everything the strip shows resolves from the row the app screen
  already has. A picker here would be a second place to bind a domain to a zone.
- **The expensive reads sit behind the expander.** Cloudflare's GraphQL budget is per token and
  shared with the app-domain publish path, so a list of five domains must not fire five
  analytics queries on mount. Collapsed shows zone + plan + proxy state; opening one costs the
  analytics, SSL and DNS reads.
- **`host` is a filter, not a second screen.** `AnalyticsCharts` and `ZoneTrafficTiles` take an
  optional `host`, and the server applies it to *both* GraphQL aliases — a per-host chart under a
  whole-zone summary compares two different populations. The `host` dimension is dropped from the
  picker when a host is already fixed.
- **Origin and edge are never merged into one series.** The traffic toggle switches source; it
  does not overlay. Cloudflare counts requests the origin never saw (blocked, challenged, served
  from cache) — that delta is the reason the toggle exists, and adding the two would erase it.

Reused rather than rebuilt: the host purge is C2's `hosts` scope, and turning the orange cloud on
from the app card goes through C1's DNS patch — including its ACME acknowledgement, warned in a
dialog here and refused by the backend either way (§8.4).

### 8.3 C7 Logpush — no conflict, and cheaper than scoped

The ingest path already accepts exactly what Logpush emits. `modules/telemetry/ingest-routes.ts` authenticates either an agent token **or a workspace API token carrying `ingest:telemetry`** (`ingest-routes.ts:34`), over NDJSON with gzip/deflate, answering 202 from the queue. Cloudflare's Logpush HTTP destination sends gzipped NDJSON and supports custom headers (`header_Authorization`).

So Logpush points **straight at the shipped `POST /telemetry/logs`** with a token minted on the existing `/settings → API Tokens` screen. No new endpoint, no new auth, no new store. What C7 actually builds:

- a normalizer branch mapping CF's log fields (`ClientIP`, `ClientRequestPath`, `ClientRequestHost`, `EdgeResponseStatus`, `EdgeStartTimestamp`, `RayID`, `WAFAction`, …) onto the T0 log document;
- `'cloudflare'` appended to `LOG_SOURCE_KINDS` (`telemetry/schemas.ts:18`) — additive enum widening, no migration;
- Logpush job create/delete against CF, with the returned job id parked in `cloud_accounts.config`.

Result: edge logs land in the shipped `/logs` explorer, filterable by `source: cloudflare`, correlatable with origin logs from the same app.

---

## 9. Risks

| Risk | Mitigation |
|---|---|
| Rate limit (1200 / 5 min per token, tighter for GraphQL) | Redis read cache + per-account token bucket in `client.ts`; the bucket refuses with a typed 429 instead of letting CF throttle the token for everyone |
| Scoped tokens make features silently absent | `/verify` capability matrix drives every gate; missing scopes are named explicitly in the Settings checklist |
| Plan gating (Logpush/Instant Logs/minute granularity are Enterprise) | resolved per-zone from the plan field, rendered as a "not on this plan" state |
| A WAF rule write can take a customer site offline | C4 writes are diffed, confirmed, audited; managed rulesets are override-only, never replaced wholesale |
| Two screens both called "Firewall" | §8.1 — shipped one renamed "Edge Firewall (platform)"; the CF one lives only inside `/cloudflare` |
| CF alert polling burns the rate-limit budget | the `cloudflare` condition's `evaluateEvery` floor is 5m, and evaluations share `client.ts`'s cache with the page reads |
| GraphQL sampling misreads as real numbers | multiply by `sampleInterval`; surface "sampled" in the chart footer when CF reports it |
| Two CF fetch helpers drifting | `domains.ts`'s private helper is deleted and re-pointed at `modules/cloudflare/client.ts` during C1 |
| API token has account-wide blast radius | Settings copy recommends a zone-scoped token; reveal stays admin+session |
