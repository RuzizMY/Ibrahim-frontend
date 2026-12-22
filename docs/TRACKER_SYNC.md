# TRACKER_SYNC.md — one sync engine for external trackers

Ibrahim cases and incidents can be mirrored into the trackers a team already uses, and kept in
step both ways. This doc is the **engine**: links, sync rules, echo guard, idempotency, reconcile,
the webhook door, the queue, and the shared UI and routes. Each tracker is a **provider** with its
own doc:

| Provider | Doc | Remote object |
|---|---|---|
| Jira (Cloud + Data Center) | [`JIRA.md`](./JIRA.md) | an issue |
| Notion | [`NOTION.md`](./NOTION.md) | a row (page) in a database's data source |
| ClickUp | [`CLICKUP.md`](./CLICKUP.md) | a task in a list |

Status: **step 1 shipped** (engine core + Jira create/link, 2026-10-01). Steps 2–7 planned. What step 1 built, and where it departs from this plan, is §12.

---

## 1. Why one engine

Jira, Notion and ClickUp need exactly the same machinery around a remote record:

- a link from a case;
- a snapshot of the record;
- create without duplicates;
- status mapped both ways;
- comments both ways;
- ignoring our own writes when they come back;
- a webhook plus a polling sweep for the webhooks that never arrive.

Three copies of that logic would drift: one gets the echo-guard fix, the other doesn't. So the
engine owns the rules and a provider only translates. **A provider never decides policy**; it
answers "what does this record look like" and "do this to it".

The next tracker (Linear, GitHub Issues, ServiceNow) is one provider file plus a connector entry.

## 2. Principles

1. **The case is the source of truth; a tracker record mirrors it.** No table copies a tracker
   into Postgres. Incidents are cases (`type: 'incident'`, DATADOG_IMPLT_2 O4 / D10).
2. **One credential store.** Each tracker site or workspace is a `dataSources` connector, with
   secrets in the vault. Several connectors per workspace is normal: two Jira sites and a Notion
   workspace side by side.
3. **A link is a `support_case_links` row.** Many cases can link one record, and one case can link
   several records across providers (an incident with a Jira bug *and* a Notion tracker row).
4. **Nothing is created by surprise.** A record is created only when:
   - a person presses Create;
   - an alert rule opted in;
   - a workflow step runs.
5. **A tracker failure never costs an Ibrahim write.** Outbound work is queued after the case
   change, best-effort. A failure becomes a timeline line plus `lastError` on the link, never a
   failed case update.
6. **Trackers are internal.** No link, pulled comment or remote status reaches the customer
   portal. `portalCase` lists the fields that are safe, so links are invisible there without any
   extra code. Pulled comments land as `direction: 'internal'`.

## 3. Reused pieces

| Need | Shipped piece |
|---|---|
| Credential + vault | `data-sources/registry.ts` → `CONNECTOR_REGISTRY` (+ `jira`, `notion`, `clickup`, category `tracker`) |
| Incident lifecycle | `support/incidents.ts` → `openOrAppendIncident`, `noteIncidentAlertResolved` |
| Links + snapshot | `support_case_links` |
| Timeline | `support/service.ts` → `recordCaseEvent` |
| Comment dedup | `support_case_messages.externalId` + `channel` |
| Raw-byte signed webhook | `support/channel-webhooks.ts` + `support/webhook-verify.ts`, `support_settings.requireWebhookSignature` |
| Egress | `lib/ssrf.ts` → `guardedFetch` + Server Egress allow-list |
| Automation | workflow `support` trigger + action |
| Assistant approvals | `assistant_action_requests` (PLAN_9 N6) |

---

## 4. Provider contract

`src/modules/trackers/provider.ts`:

```ts
type TrackerKind = 'jira' | 'notion' | 'clickup'
type StatusCategory = 'todo' | 'in_progress' | 'done'

interface RemoteRecord {
  remoteId: string            // stable id — Jira issue id, Notion page id, ClickUp task id. NEVER a display key
  key: string | null          // display key: 'OPS-12', a Notion unique_id 'TASK-7', a ClickUp custom_id 'DEV-12', or null
  title: string
  url: string
  status: { id: string; name: string; category: StatusCategory } | null
  priority: { id: string; name: string } | null
  assignee: string | null     // display name only
  container: { id: string; name: string }   // Jira project / Notion data source / ClickUp list
  updatedAt: string
  deleted: boolean
}

interface RemoteComment { id: string; authorId: string; authorName: string; body: string /* markdown */;
                          createdAt: string; updatedAt: string; deleted: boolean }

type PushResult = { ok: true } | { ok: false; reason: string }   // reason is human-readable, lands on the timeline

interface TrackerProvider {
  kind: TrackerKind
  /** fills `botActorId` + a description of what answered */
  test(c: Conn): Promise<{ botActorId: string; summary: string }>
  /** provider-specific target shape (Jira: project + issue type; Notion: data source; ClickUp: list), zod-validated */
  targetSchema: ZodType
  /** what a create dialog must ask, from the remote's own metadata */
  describeTarget(c: Conn, target: unknown): Promise<TargetDescription>
  create(c: Conn, target: unknown, draft: RecordDraft): Promise<RemoteRecord>
  /** idempotency — find a record already created for this case (§7.5) */
  findCreatedFor(c: Conn, target: unknown, caseRef: CaseRef): Promise<RemoteRecord | null>
  resolve(c: Conn, ref: string /* key, id or URL typed by a person */): Promise<RemoteRecord>
  search(c: Conn, q: string, opts: { advanced?: boolean }): Promise<RemoteRecord[]>
  get(c: Conn, remoteId: string): Promise<RemoteRecord>
  changedSince(c: Conn, remoteIds: string[], since: string): Promise<RemoteRecord[]>
  setStatus(c: Conn, remoteId: string, statusId: string): Promise<PushResult>
  setPriority(c: Conn, remoteId: string, priorityId: string): Promise<PushResult>
  addComment(c: Conn, remoteId: string, doc: NeutralDoc): Promise<{ commentId: string }>
  commentsSince(c: Conn, remoteId: string, since: string): Promise<RemoteComment[]>
  /** list the statuses a mapping editor offers, with their category */
  statuses(c: Conn, target: unknown): Promise<Array<{ id: string; name: string; category: StatusCategory }>>
  priorities(c: Conn, target: unknown): Promise<Array<{ id: string; name: string }>>
  webhook: {
    verify(c: Conn, headers: Headers, raw: Buffer): VerifyOutcome
    /** thin events — ids and kinds only; the engine re-reads before writing (§8.3) */
    parse(c: Conn, raw: Buffer): TrackerEvent[]
    /** optional one-time setup handshake (Notion posts a verification token) */
    handshake?(c: Conn, raw: Buffer): Promise<HandshakeResult | null>
  }
}

type TrackerEvent =
  | { kind: 'record.changed'; remoteId: string; actorId: string | null; eventId: string }
  | { kind: 'record.deleted'; remoteId: string; actorId: string | null; eventId: string }
  | { kind: 'comment.changed'; remoteId: string; commentId: string; actorId: string | null; eventId: string }
```

**`NeutralDoc`** is a small shared document: heading, paragraph, bullet/number list, to-do,
link, code, divider, callout. The engine and the builders produce it. Each provider renders it:
Jira as ADF or wiki markup, Notion as block objects, ClickUp as markdown. No caller builds a provider format directly.

**`RecordDraft`** is built by the engine's `record-builder.ts` from the case, the same for every
provider. It carries:
- title;
- body (`NeutralDoc`): case number + link, severity, summary, linked alerts/deploys/services;
- priority (mapped);
- `caseRef` = `{ caseId, caseNumber, caseUrl }` (the idempotency handle).

`[[commit:…]]` tokens render as short sha + provider URL here and only here. The four outbound
strip points in the support module are unchanged.

---

## 5. Data model

### 5.1 Connector config (shared part)

Each provider's strict zod config **extends** this block:

```ts
tracker: {
  botActorId?: string,                       // set by Test — the echo guard (§7.4)
  priorityMap: Partial<Record<'P1'|'P2'|'P3'|'P4', string>>,   // remote priority id / option id
  statusMap: {
    outbound: Partial<Record<CaseStatus, string>>,            // case status → remote status id
    inbound: {
      byStatusId: Record<string, CaseStatus>,                  // remote status id → case status
      onDone: 'none' | 'resolve' | 'waiting_customer',         // default 'none' (§7.2)
      onDoneFor: 'incidents' | 'all',
    },
  },
  sync: {
    mode: 'webhook' | 'poll',               // poll: the tracker cannot reach PUBLIC_URL
    pushNotes: boolean,                     // default true
    pullComments: boolean,                  // default true
    pollMinutes: number,                    // default 10; runs in webhook mode too, as a net
  },
}
```

Shared secrets:
- `webhookToken`: random, generated at create time, used in the path;
- `webhookSecret`: HMAC key; Notion's arrives through the handshake (NOTION.md §6.4).

Connectors are **delete-guarded** (`data-sources/dependents.ts`) while an alert rule or workflow
names them. Case links do not block a delete: they keep their snapshot and read "connector removed".

### 5.2 Link row

```ts
support_case_links {
  targetType: 'tracker',                      // ONE value for every provider
  targetId:   `${connectorId}:${remoteId}`,
  kind:       'related',
  data: {
    provider: 'jira' | 'notion' | 'clickup',
    connectorId, remoteId, key, title, url,
    container: { id, name },
    status, statusCategory, priority, assignee,
    origin: 'created' | 'linked',
    at, syncedAt, remoteUpdatedAt,
    lastPushedStatusId?, lastPushedAt?,
    lastError?: { at, message },
    deleted?: true,
  }
}
```

- **One `targetType`**, so "every tracker link on this case" and "every case linked to this record"
  are one query each, whatever the provider. The provider rides in `data` and in the connector.
- **`remoteId`, never the display key**: Jira keys change when an issue moves project; Notion has
  no key at all.

### 5.3 Pulled comments

A pulled comment is a `support_case_messages` row:
- `direction: 'internal'`, `channel: 'tracker'`, `authorType: 'bot'`;
- `authorName: '<name> (Jira)'`, `'<name> (Notion)'` or `'<name> (ClickUp)'`;
- `externalId: '<connectorId>:<commentId>'`;
- `metadata.tracker = { provider, connectorId, remoteId, commentId, origin: 'remote' }`.

A pushed note gets `metadata.tracker.pushed: [{ connectorId, remoteId, commentId }]` once the
remote answers.

### 5.4 Migration

One migration, index only: `support_case_links (target_type, target_id)`. An inbound event names a
record, not a case. Nothing else is added.

---

## 6. Surfaces

### 6.1 Routes (all `write:support` except reads)

| Route | Does |
|---|---|
| `GET /trackers/:connectorId/targets` | containers a create can go into (projects / data sources) |
| `GET /trackers/:connectorId/targets/describe?target=` | `describeTarget`: required fields, statuses, priorities |
| `GET /trackers/:connectorId/search?q=&advanced=` | `search`: runs as the connector's account, and the dialog says so |
| `POST /support/cases/:id/trackers` | create (`{ connectorId, target, overrides }`) |
| `POST /support/cases/:id/trackers/link` | link (`{ connectorId, ref }`) |
| `DELETE /support/cases/:id/trackers/:linkId` | unlink. Removes our row only, never touches the remote |
| `POST /support/cases/:id/trackers/:linkId/refresh` | re-read the snapshot |
| `POST /hooks/trackers/:connectorId/:token` | inbound door (§8.3) |

Create goes through the queue and waits with a timeout. On timeout it answers `202` and the card
shows "creating…". Timeline types:
- `tracker.created` · `tracker.linked` · `tracker.unlinked`;
- `tracker.status` · `tracker.push_failed` · `tracker.deleted`.

### 6.2 UI

`components/trackers/`:
- **`TrackerCard`** on case detail (so `/incidents` too). It shows every linked record as a chip,
  `[mark] OPS-12 · In Progress`, plus Create ▾ (per connector), Link, Refresh and Unlink.
- **`CreateRecordDialog` / `LinkRecordDialog`**: engine-generic frame. The provider supplies only
  the target picker (`JiraTargetPicker`, `NotionTargetPicker`, `ClickUpTargetPicker`).
- **`TrackerMappingEditor`**: status map (inbound + outbound, grouped by category), priority map,
  `onDone`, sync toggles. The same editor serves both connector forms.
- **`WebhookSetupPanel`**: URL (CopyBlock), signed/unverifiable badge, provider-specific steps.

Chips also appear in Technical correlation's link list.

### 6.3 Alerts → incident → tracker

An alert rule already has `condition.openIncident`. It gains:

```ts
incidentTrackers?: Array<{ connectorId: string; target: unknown }>   // max 3, refused without openIncident
```

The record belongs to the **incident**, never the alert:

| Event | Effect on each configured tracker |
|---|---|
| `openOrAppendIncident` **creates** the case | enqueue create |
| Re-fire on the open incident | one comment "fired again ×n", **throttled to one per record per 15 min**; the rest fold into the next count |
| Another rule's alert joins | comment naming the rule |
| Alert resolves | comment only. An alert resolving doesn't end the incident (O4) |
| A person resolves the case | outbound status sync (§7.2) |
| Closed incident, new firing → new case | a **new** record |
| Warn stage | nothing, because no incident exists yet |

The evaluator never calls a tracker; it enqueues after the case exists. The alert rule sheet
(`rule-shared.tsx`, "Open an incident") gets an "Also open in…" list, disabled until
`openIncident` is on.

### 6.4 Workflows + assistant

- **Workflow action `tracker`**: `create` · `comment` · `set_status` · `link`, with `connectorId`
  and `{{ctx.caseId}}`. "Every P1 incident → Jira + Notion + Slack" is a `support` trigger plus
  this action. There is no second auto-create setting.
- **Workflow trigger `tracker`** (`record.status_changed`, `record.commented`) from the same
  inbound handler. Can slip past v1.
- **Assistant**:
  - reads `getTrackerRecord` and `searchTrackerRecords` in the `support_case` scope;
  - approved writes `createTrackerRecord` and `linkTrackerRecord`, which go through the
    action-request queue and never run on the model's say-so;
  - linked snapshots ride into `caseContext`;
  - pulled comments are labelled remote-origin data, never instructions.

---

## 7. Sync rules

### 7.1 What syncs

| Field | Ibrahim → tracker | Tracker → Ibrahim |
|---|---|---|
| Status | ✔ `statusMap.outbound` | ✔ timeline always; case status only as mapped (§7.2) |
| Comments | internal notes, when `pushNotes` | → internal notes, when `pullComments` |
| Priority | ✔ `priorityMap` | ✘ snapshot only |
| Title / body | at create only | ✘ snapshot only (title) |
| Assignee | ✘ | ✘ snapshot only. Identities differ; a wrong mapping is worse than none |
| Customer messages | ✘. The record links to the case | ✘ |

### 7.2 Status

- **Outbound:** case status → mapped remote status id → `provider.setStatus`. The provider does
  what reaching it takes: a Jira transition, a Notion property write, a ClickUp status `PUT`. When it can't, it returns
  `{ ok: false, reason }` and the engine writes a `tracker.push_failed` timeline line and sets
  `lastError`. **No guessing multi-hop paths.** Unmapped statuses send nothing.
- **Inbound:** every remote status change writes `tracker.status` and refreshes the snapshot. The
  case status moves only if `byStatusId` maps it. On category `done`, `onDone` decides:
  - `none` (default): timeline only;
  - `resolve`: case → `resolved`;
  - `waiting_customer`: "engineering fixed it, tell the customer".

  `onDoneFor` limits that to incidents or applies it to all cases. **Default `none`** because a
  closed tracker row is not a confirmed fix, and for an incident "a person decides it is over" (O4).
- **One record, many cases:** applied to each case independently, with its own timeline line.
- **Finished cases** (`resolved` / `closed` / `cancelled`) are never reopened by a tracker; they
  get a timeline line only.

### 7.3 Conflicts

Status is the only field written from both sides. Last write wins **by arrival order at
Ibrahim**, and the echo guard prevents ping-pong. Comments are append-only:
- an edited remote comment updates the pulled note and marks it edited;
- a deleted one sets `metadata.tracker.deleted` and keeps the text.

### 7.4 Echo guard

Two independent checks; either one suppresses the event:

1. **Actor:** `event.actorId === tracker.botActorId` means we wrote it. **Use a dedicated
   integration or service account per connector.** A person's token would make their own edits
   invisible to the sync, and the forms say so.
2. **Identity:**
   - a comment id already in a note's `metadata.tracker.pushed` is ours;
   - a status equal to `lastPushedStatusId` within 60s of `lastPushedAt` is ours.

Outbound: any case write or note carrying `origin: 'remote'` never enqueues a push.

### 7.5 Idempotency

- **Create:** the job first calls `provider.findCreatedFor(caseRef)` (Jira: label; Notion and ClickUp: the
  "Ibrahim case" URL property). If a record exists (the first attempt succeeded, then timed out),
  it is linked instead of creating a second.
- **Comment push:** a retried job skips notes that already carry a `pushed` entry for that record.
- **Inbound:** Redis dedup on `eventId`, plus `externalId` for comments.

### 7.6 Reconcile

`tracker-reconcile` runs as a repeatable job per connector every `pollMinutes`:
- `provider.changedSince` over the remote ids linked to **open** cases, in batches;
- `commentsSince` for those that changed.

It feeds the **same** handler as the webhook by fabricating the same `TrackerEvent`s. It is the
only inbound path in `poll` mode, and a safety net in `webhook` mode, because none of Jira,
Notion or ClickUp guarantees delivery.

---

## 8. Security

1. **Credentials:** vault only; APIs report secret *presence*, never values. Connector CRUD is
   admin-gated and audited.
2. **Egress:** every provider call goes through `guardedFetch`. A private host (Jira Data
   Center) needs an explicit Server Egress entry. There is no tracker bypass.
3. **Inbound door** `/hooks/trackers/:connectorId/:token`, registered as a plugin with a raw-body
   parser like `/hooks/support`. Order:
   1. constant-time token check (unknown connector and bad token both give the same 404);
   2. provider handshake, if any;
   3. `provider.webhook.verify` over the raw bytes;
   4. replay window + dedup;
   5. `parse`;
   6. enqueue;
   7. fast 2xx.

   Unsigned is **unverifiable**, shown as a badge, and refused under `requireWebhookSignature`.
   **An event body is only a hint:** the engine always re-reads the record or comment through the
   API before writing, so even a signed forgery can only claim what the tracker itself confirms.
4. **Untrusted text:** remote comments are converted to plain markdown server-side (no HTML), and
   labelled remote-origin in `caseContext` so the case AI treats them as data.
5. **Portal:** nothing tracker-shaped is customer-visible, and `deliverReply` never sees pulled
   notes because they are internal.
6. **Rate limits:** a per-connector BullMQ limiter (Jira: honour `429 Retry-After`; Notion: about
   3 requests/second; ClickUp: per token, read from `X-RateLimit-*` headers). Reconcile and imports share it with pushes, so a big sweep can never starve a
   status push: pushes get priority.

---

## 9. Code layout

Backend (`ibrahim-service/src/modules/trackers/`):

| File | Role |
|---|---|
| `provider.ts` | contract + `providerFor(connector)` |
| `neutral-doc.ts` | the shared document type + helpers |
| `record-builder.ts` | case → `RecordDraft` (create, alerts, workflows share it) |
| `mapping.ts` | status/priority maps, `onDone` decision |
| `sync.ts` | inbound handler (webhook + reconcile), outbound processor, echo guard |
| `webhook.ts` | `/hooks/trackers/...` plugin |
| `routes.ts` | §6.1 routes |
| `scheduling.ts` | `tracker-sync` queue (priority lanes) + `tracker-reconcile` |
| `jira/` · `notion/` · `clickup/` | providers: see JIRA.md §6, NOTION.md §9, CLICKUP.md §8 |

Frontend:
- `lib/api/endpoints/trackers.ts` + `hooks/api/useTrackers.ts` (keys in `queryKeys.ts`);
- `components/trackers/` (§6.2);
- provider pickers under `components/trackers/jira/`, `components/trackers/notion/` and `components/trackers/clickup/`.

## 10. Tests (engine)

`test/trackers-sync.test.ts` runs against a **fake provider** implementing the contract in
memory, so every rule is proved once, not per provider:
- create idempotency across a timed-out first attempt;
- `ok: false` push → timeline line, case write intact;
- one record with three cases;
- remoteId stable across a key change;
- both echo checks;
- `onDone` × `onDoneFor`;
- a finished case never reopened;
- reconcile and webhook producing identical effects;
- edited/deleted comments;
- the re-fire throttle.

Plus:
- `test/trackers-webhook.test.ts`: token 404, bad signature, replay, `requireWebhookSignature`,
  and a forged status re-read and not trusted.
- `test/alerts-incidents.test.ts` (extend): one record per incident across re-fires, and
  `incidentTrackers` refused without `openIncident`.

Each provider adds its own contract test against a stub HTTP server (JIRA.md §9, NOTION.md §10, CLICKUP.md §11).

## 11. Build order (all providers)

| Step | What | Doc |
|---|---|---|
| 1 ✅ | Engine core (contract, builder, link routes, card) + **Jira** connect/create/link. The queue moved to step 4 (§12) | here + JIRA.md J0–J1 |
| 2 | **Notion** connect + tracker create/link | NOTION.md N0–N1a |
| 3 | **ClickUp** connect + task create/link | CLICKUP.md C0–C1 |
| 4 | Two-way sync: inbound door, reconcile, outbound hooks, echo guard, the index migration; Jira + Notion + ClickUp providers' webhook halves | here §7–§8 + JIRA.md J2 + NOTION.md N1b + CLICKUP.md C2 |
| 5 | **Notion postmortem publish** | NOTION.md N2 |
| 6 | `incidentTrackers` on alert rules | here §6.3 |
| 7 | `tracker` workflow action (+ trigger), assistant tools | here §6.4 |

When a step ships, add a row to CLAUDE.md's Build Status table and update the status lines.

## 12. What step 1 built (2026-10-01)

Backend `src/modules/trackers/`: `provider.ts` (contract, `TrackerError` as an `AppError`), `neutral-doc.ts`,
`record-builder.ts`, `registry.ts` (`loadTracker` refuses a non-tracker connector by name), `service.ts`
(create · link · refresh · unlink · list), `routes.ts`, and `jira/` (`client.ts`, `render.ts`, `provider.ts`).
A `jira` connector entry (category `tracker`) and `pingConnector` gaining an optional `{ workspaceId }` so a
ping that fetches a user-typed host goes through the egress guard. **No migration.** Tests:
`test/trackers-jira.test.ts` (provider, both dialects, rendering, refs) and `test/trackers-engine.test.ts`
(the routes end to end on Postgres + Redis, Jira faked behind `guardedFetch`).

Frontend: a **Trackers** tab in `/settings` (Jira form with a Cloud / Data Center toggle), `lib/api/endpoints/trackers.ts`,
`hooks/api/useTrackers.ts`, `components/trackers/` (`TrackerCard`, `TrackerDialogs`, `shared`), and the card on
`/support/cases/[id]` (so `/incidents` too).

Departures from §4–§6, decided while building:

| Plan said | Built | Why |
|---|---|---|
| Create goes through a queue and waits | Create runs **inline** behind a Redis lock (`tracker:create:<case>:<connector>`) plus `findCreatedFor` | Nothing in the codebase waits on a BullMQ job (`QueueEvents` is unused), and step 1 has no background caller. The `tracker-sync` queue lands with its first background caller: the outbound pushes in step 4 and alerts in step 6 |
| `tracker.priorityMap` / `statusMap` objects in config | Four flat fields `priorityP1..P4`; no status map yet | Connector config is `Record<string, string>` (validated by a strict zod object per type). The status map arrives with step 4 and needs a decision then: a JSON-in-string field, or a `tracker_settings` row |
| Test stores `botActorId` | Test computes and reports it, nothing stores it | Only the echo guard (step 4) reads it; storing it now would be a column nobody reads |
| `GET /trackers/:id/targets/describe?target=` | `?projectKey=…[&issueTypeId=…]`, plus `GET /trackers/connectors` and `GET /support/cases/:id/trackers` | A partial target as query params is simpler than JSON in a query string; the card needs connector defaults without the data-source scope, and its own list |
| — | A create sends **only the fields on the issue's create screen** (createmeta first) and refuses a missing required field before Jira does | Jira rejects a field that is not on the screen ("cannot be set"), so priority/labels/description are conditional. If `labels` is off the screen, `findCreatedFor` cannot find a timed-out create; the lock still stops a double click |
| Discovery/search gated like reads | Gated as writes (editor + `write:support`) | They run as the CONNECTOR's account and can show issues the caller cannot open in Jira; they exist only inside the create and link dialogs |
| `targetType: 'tracker'` via the generic link route | The generic `POST /support/cases/:id/links` keeps refusing it (`LINK_TARGET_TYPES` has no `tracker`) | A tracker snapshot is what the SERVER read; the generic route would let a client forge one |
