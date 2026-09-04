# PLAN_2 — Implementation Plan (Autonomous Operations)

> **Source of vision:** [PLAN_2.md](./PLAN_2.md)
> **Backend spec:** `../../backend-service/ibrahim-service/Backend.md` · existing execution plan: `PLAN.md` + `plans/00..17`
> **Status:** P0, P1, P4, P5, P6 done · P2′ partial (action set + transfer + pty) · P8 partial (W1 + W3
> slices) · P3 and P7 open. Phases below extend the shipped platform; nothing here restarts existing work.

---

## 0. Where we already are

PLAN_2 describes an AIOps control plane. Most of the control plane already exists in `ibrahim-service`
(plan 16, §14.1). Read this before writing code — do not rebuild any of it.

| PLAN_2 capability | Today | Location |
|---|---|---|
| Control plane (API, scheduler, alerting, audit, event store) | Built | `src/modules/*` — Fastify · Drizzle · BullMQ · Redis · ES |
| Node registry + enrollment (join token → agent token) | Built | `infra/routes.ts` `POST /infra/agent/register` |
| Metric ingest (cpu/mem/disk/network) + Docker containers | Built | `POST /infra/agent/ingest`, `infra/service.ts` |
| Metric storage | Built | ES metric datastream, keyed on node id (not Postgres) |
| Command channel (plane → agent) | Partial | `infra/commands.ts` — Redis list, poll-drain, **only `type:'logs'`**, no ack |
| Log streaming from node | Built | `POST /infra/agent/logs` + SSE relay |
| Browser terminal | Built, **SSH-based** | `infra/terminal.ts` — ssh2 over WS, ticketed, audited, optional S3 transcript |
| Rules engine (conditions, for-duration, escalation) | Built | `alerts/evaluator.ts` |
| Scheduler (cron) | Built | BullMQ + `cron-parser`, per-module `scheduling.ts` |
| Action plugins | Partial | `workflows/actions.ts` — slack, email, telegram, webhook, ES index, k8s |
| Deployment + rollback | Built | `deployments/` runner + drivers |
| K8s / cloud inventory + cost | Built | `infra/k8s.ts`, `cloud-accounts/`, `GET /infra/cost` |
| Agent binary | Prototype | `agent/ibrahim-agent.mjs` — 258 LOC Node, poll loop, Linux + Docker socket only |
| Frontend | Live | `app/infrastructure/`, `hooks/api/useInfra.ts` |

**The gap is the agent and the actuation path**, not the control plane.

---

## 1. Scope split

### 1.1 Stays in `ibrahim-service` (this platform)

Command model, action registry, self-healing policies, service priority/shedding, file-browser API,
scheduler jobs, audit, and every REST/SSE surface. Monolith-first still holds — new code goes in
`src/modules/infra/` plus one new module `src/modules/remediation/`.

### 1.2 Agent — stays in `ibrahim-service` (decided)

The original plan moved the agent to a separate `ibrahim-agent` repo and rewrote it in Go. **That is
deferred.** The agent grows in place under `ibrahim-service/agent/` and ships as a Node tarball +
`install.sh`, optionally packaged as a Node 22 single-executable app to drop the runtime dependency.
See **P2′** below for the replacement phase.

What the deferral costs, stated plainly:

- **No Windows.** systemd/Docker only. Limitation #1 in §6 stays true past P2.
- **No signed static binary.** SEA gives one file, but the codesign/notarize story is thin next to Go, so self-update (limitation #7) stays off.
- **Node ≥20 on the target host**, unless SEA is used.
- **Release cadence is coupled** to the plane unless the agent tarball is published separately from the same CI, with a plane-side version pin.

Revisit the Go rewrite when Windows becomes a real requirement. The protocol (§3.2/§3.3) is
language-agnostic, so a Go agent later is a drop-in, not a redo. The Windows port is scoped in
**P2 → “Windows port — scoping”**: it lands in the Go agent, never as a Node-agent port.

### 1.3 Protocol lives in `src/modules/infra/protocol.ts`

With one repo there is no `ibrahim-agent-protocol` package. `protocol.ts` is the single source of
truth — action set, per-action zod param schemas, envelope, result, and the canonical-JSON +
Ed25519 sign/verify primitives. It imports only `zod` and `node:crypto` so the agent can mirror it
verbatim; `canonicalJson` is duplicated in `agent/ibrahim-agent.mjs` and the two must change
together. Drift risk is lower than the two-repo version: one commit fixes both sides.

### 1.4 Frontend (this repo)

Fleet UI, command console, rule/policy builder, priority editor, file browser, terminal tab. All via
`hooks/api/useInfra.ts` + a new `useRemediation.ts`. No new client-side state stores.

### 1.5 Infrastructure (ops, not code)

Time-series store — **VictoriaMetrics** — deployed alongside. At 5 s intervals a 1 000-node fleet is
~4 k points/s; the current ES datastream is acceptable to ~50 nodes and no further. NATS is introduced
in P1 as the agent transport.

---

## 2. Non-negotiable invariants

These gate every phase. A phase is not done if it violates one.

1. **The agent runs as root/SYSTEM.** Any command path is remote code execution by design. It must be authenticated, authorised, allowlisted, rate-limited, and audited — every time, no exceptions.
2. **Commands are signed by the control plane** (Ed25519, key in the vault) and verified by the agent. A stolen agent token must not be sufficient to actuate.
3. **Agent transport is mTLS** (or WSS with pinned CA). The current bearer token in a `0600` JSON file is enrolment-grade only.
4. **Per-node command allowlist**, stored server-side. `run-script` / `run-powershell` are **off by default** and require an explicit per-node opt-in plus a second approver.
5. **Every command is audited** — actor, node, payload hash, result, duration — via `writeAudit()`. Automated (rule-triggered) commands record the rule id as actor.
6. **Global kill-switch** — one workspace-level flag that halts all automated actuation while leaving observability alive.
7. **Blast-radius caps** — max nodes per automated action, per-rule rate limit, cooldown, and maintenance/blackout windows.
8. **Dry-run first** — every policy can be evaluated in shadow mode, producing the audit record it *would* have written, without executing.

---

## 3. Agent Protocol v2

### 3.1 Transport

| Concern | v1 (today) | v2 |
|---|---|---|
| Direction | agent polls HTTP every `INFRA_AGENT_INTERVAL_SECONDS` (default 15) | persistent outbound NATS (or WSS) connection |
| Command latency | up to 15 s | < 1 s |
| Delivery | Redis list, TTL 60 s, fire-and-forget | request/reply with ack + result, retry with idempotency key |
| Auth | bearer agent token | mTLS + signed commands |
| Fallback | — | HTTP poll retained for restricted networks (degraded mode, documented latency) |

### 3.2 Command envelope

```jsonc
{
  "id": "01J...",                 // uuid v7, idempotency key
  "nodeId": "…",
  "issuedAt": "2026-07-28T02:00:00Z",
  "expiresAt": "2026-07-28T02:00:30Z",   // agent refuses expired commands
  "actor": { "type": "user" | "rule" | "schedule", "id": "…" },
  "action": "restart-service",
  "params": { "service": "analytics" },
  "timeoutMs": 30000,
  "signature": "ed25519:…"        // over the canonical JSON of everything above
}
```

### 3.3 Command result

```jsonc
{
  "commandId": "01J...",
  "status": "ok" | "failed" | "rejected" | "timeout",
  "exitCode": 0,
  "stdout": "…",       // truncated, full transcript to object storage when large
  "stderr": "…",
  "durationMs": 812,
  "agentVersion": "2.1.0"
}
```

`rejected` = allowlist/signature/expiry refusal. Results are persisted (§5) and streamed over SSE.

### 3.4 Action set (v2.0)

| Action | Linux | Windows | Notes |
|---|---|---|---|
| `restart-service` / `stop-service` / `start-service` | systemd | SCM | unit name validated against allowlist |
| `service-status` | systemd | SCM | read-only, always allowed |
| `docker-restart` / `docker-stop` / `docker-start` | Docker API | Docker API | container id/name |
| `pm2-restart` / `pm2-stop` | pm2 CLI | pm2 CLI | opt-in |
| `run-script` / `run-powershell` | bash | pwsh | **dual-control, off by default** |
| `file-list` / `file-read` / `file-write` / `file-delete` | — | — | path allowlist, size cap |
| `reboot` | — | — | dual-control, cooldown ≥ 1 h |
| `collect` | — | — | one-off collector run (services, processes, ssl, temps) |
| `file-fetch` / `file-push` | — | — | P6 bulk transfer via a presigned URL; path allowlist, resumable |
| `terminal-open` | pty via `script(1)` | — | P6 browser shell; per-node opt-in + `IBRAHIM_ALLOW_TERMINAL=1` |

### 3.5 Collectors (v2.0)

Existing: cpu, memory, disk, network, docker. Added: systemd units / Windows services, top processes,
pm2 list, journalctl / Windows Event Log tail, nginx / IIS / Apache status, SSL certificate expiry,
hardware temperature, pending OS updates.

---

## 4. Phases

Each phase declares dependencies and acceptance criteria. Phases inside the same wave are parallelisable.

### P0 — Command model + ack path (backend only) — **DONE**

**Depends on:** — · **Repo:** ibrahim-service

- ~~Replace `LogCommand` in `infra/commands.ts` with the v2 envelope union; keep `logs` working.~~ Log envelopes carry the v1 top-level `type`/`requestId` fields alongside the v2 payload, so pre-v2 agents keep working; those fields are excluded from the signature.
- ~~New tables (§5): `infra_commands`, `infra_command_results`, `infra_node_policy`.~~ Migration `drizzle/0006_lonely_gwen_stacy.sql`.
- ~~New endpoints~~ — plus `GET/PUT /infra/nodes/:id/policy` and `GET /infra/nodes/:id/commands/stream`.
- ~~Signing key per workspace in the vault~~ — stored as one JSON secret (`command_signing_keypair`) so a concurrent create cannot interleave a mismatched keypair.
- ~~Allowlist enforcement server-side; `writeAudit()` on issue and on result.~~ Audit records the params **hash**, never the params — a `run-script` body is not audit data.
- SSE channel is `node-commands:{nodeId}`, not `infra:commands:{nodeId}`: the hub keys authorizers on the segment before the first `:`, so an `infra:` prefix would authorize every future infra channel at once.

Added beyond the original scope, because the invariants demanded it:

- **Dual control is enforced, not just modelled** — `approvedBy` must name a second admin/owner who is not the requester (§2.4).
- **Expiry sweep** rides the existing `infra-node-sweep` job: expiry + `INFRA_COMMAND_GRACE_MS` settles an unanswered command as `timeout`, so nothing is left `dispatched` forever. This was a P1 acceptance criterion; it is cheaper to enforce from P0.

**Acceptance — met.** `test/infra-commands.test.ts`, 10 tests: round-trip issue → poll → result; envelope verifies against `GET /infra/agent/pubkey` and fails on a tampered field; allowlist violation is 403 with zero DB rows and an empty agent queue; `node.command_issue` + `node.command_result` both audited; a replayed result returns `duplicate: true` without re-settling; a cross-node result id is 404. `test/infra.test.ts` still passes — log streaming now rides the signed path unchanged.

---

### P1 — WSS transport + node client credentials — **DONE**

**Depends on:** P0 · **Repo:** ibrahim-service (+ ops)

**Transport decision: WSS, not NATS.** No extra broker to deploy, operate, or secure; it reuses
the http server the plane already runs and the WS bridge pattern the SSH terminal already uses.
Fan-out across processes goes through the Redis pub/sub already in the stack.

- `WS /ws/agent` (`modules/infra/agent-ws.ts`). Plane publishes commands to `infra:agent-push:{nodeId}`; whichever process holds the socket writes it out. Presence key `infra:agent-ws:{nodeId}`, TTL'd so a crashed process clears it. HTTP poll retained as the documented fallback.
- ~~mTLS: per-node client certificate~~ → **application-layer mutual auth.** Per-node Ed25519 keypair generated on the host, public half in `infra_node_credentials`, proof-of-possession over a single-use server nonce at every handshake. `POST /infra/agent/credential` rotates in place; `POST /infra/nodes/:id/rotate-cert` revokes.
- Backpressure (drop the socket rather than buffer into the heap), per-socket token-bucket rate limit, keepalive ping with half-open detection, frame size cap.

**Why not TLS-layer mTLS:** the plane normally sits behind a TLS-terminating proxy, where client
certificates survive only as proxy-specific forwarded headers — trusting those is weaker than a
signature. The invariant that matters holds either way: a stolen agent token is not sufficient to
open the channel. **What this does not give you:** channel binding. It is no defence against an
attacker who already terminates TLS between agent and plane; server authenticity remains the WSS
certificate's job and agents must pin it.

**Acceptance — met.** `test/infra-agent-ws.test.ts`, 8 tests: dispatch measured under 1 s end-to-end;
a wrong key, an expired credential, and a revoked credential are each refused with a distinct close
code and audited as `node.agent_auth_refused`; rotation invalidates the old key immediately; a
non-Ed25519 key is rejected at registration. Command timeout-on-node-death was already covered in P0.

**Not done:** the 50-node fleet load measurement. The mechanism is in place and the single-node
latency is well inside budget, but p95-at-scale is unverified until there is a fleet to measure.

---

### P2′ — Modular Node agent (in `ibrahim-service`) — **PARTIAL (action set done)**

**Depends on:** P0 (protocol), P1 (transport) · **Repo:** ibrahim-service · **Replaces the Go rewrite — see §1.2**

Shipped: the whole §3.4 action set except `run-powershell` — systemd service control, Docker via
the Engine API, pm2, `run-script`, the four `file-*` actions, `reboot`, and `collect`. Still one
file (`agent/ibrahim-agent.mjs`), not yet the module tree below; the split is cosmetic next to the
behaviour, so it was deferred rather than blocking P4.

Two host-local gates were added beyond the plane's allowlist, because "the plane checked it" is not
a defence against a compromised plane:

- `IBRAHIM_ALLOWED_PATHS` — `:`-separated absolute prefixes. **Empty means every `file-*` action is
  refused**, so the feature is off until an operator names a directory.
- `IBRAHIM_ALLOW_SCRIPT=1` — `run-script` is refused agent-side without it (§6.6).

`reboot` answers *before* the host goes down (`shutdown` returns immediately), so the plane records
`ok` rather than ageing the command into `timeout` when the socket dies.

`executeAction` and `pathAllowed` are exported and `main()` only runs when the file is the process
entrypoint, so the dispatcher is testable without enrolling a host.

**Acceptance — met for the action set.** `test/agent-actions.test.ts`, 12 tests: every `file-*`
action outside the allowlist is refused agent-side; prefix matching allows `/srv/app/x` and refuses
`/srv/app-evil/x`; traversal segments are refused; write → read → list → delete round-trips with
mode; a read past `maxBytes` truncates and says so; `run-script` captures both streams and reports a
non-zero exit as failed; a cwd outside the allowlist is refused; `run-powershell` and unknown actions
are rejected rather than silently ignored; a missing collector is a recorded fact, not a failed command.

**Not done:** the module tree below, Ubuntu/Amazon-Linux enrolment runs on real hosts, SEA packaging,
and the systemd unit + `install.sh`.

Remaining work — split the file into a module tree, keeping it dependency-free:

```
agent/
  ibrahim-agent.mjs      entry + poll loop
  lib/transport.mjs      HTTP poll, then NATS (P1)
  lib/verify.mjs         ed25519 via node:crypto — no dependency
  lib/collectors/        cpu mem disk net docker systemd processes ssl temps updates
  lib/actions/           service.mjs docker.mjs pm2.mjs file.mjs script.mjs
  packaging/             ibrahim-agent.service, install.sh
```

- Platform back-ends: systemd, Docker, pm2. **No Windows SCM** (§1.2).
- ~~Signature verification, expiry check, command idempotency cache~~ — landed in P0 already, at prototype scale.
- Packaging: systemd unit, `install.sh`, tarball published from the same CI; optional Node 22 SEA build to drop the runtime dependency.
- Self-update stays **off** — unsigned self-update must never ship (limitation #7), and the codesigning story is not there.

**Acceptance:** the agent enrols and reports on Ubuntu and Amazon Linux; unsigned or expired commands are refused; agent restart mid-command does not double-execute; every §3.4 action except `run-powershell` is implemented and every §3.5 collector except Windows Event Log reports.

### P2 (deferred) — Go agent v2, new repo

Unchanged from the original plan, and unblocked at any time: the protocol is language-agnostic.
Trigger for picking it back up is Windows support or a signed-static-binary requirement.

#### Windows port — scoping (2026-08)

Decision first: **Windows support is built in the Go agent, not ported into the Node agent.**
The port touches every host-integration surface at once, and Windows deployment realistically
demands a signed static binary — which is the other P2 trigger anyway. Porting the Node agent
would mean doing the abstraction work twice.

Why the current agent is Linux-only, surface by surface (`agent/ibrahim-agent.mjs`):

| Surface | Today (Linux) | Windows needs |
|---|---|---|
| Host metrics | `/proc/stat`, `/proc/meminfo`, `/proc/net/dev`, `/proc/mounts`, `/sys/class/thermal` | WMI / perf counters (gopsutil covers both in Go) |
| Container stats | unix socket `/var/run/docker.sock` | named pipe `\\.\pipe\docker_engine` |
| Service control | `systemctl` (systemd) | SCM (`sc.exe` / Windows service API) |
| Log tail | `journalctl` | Windows Event Log |
| Web server status | nginx / Apache | IIS |
| Scripts / terminal shell | `bash` / `sh`; pty via `script(1)` | `pwsh` (`run-powershell`, defined in §3.4, never implemented); ConPTY |
| Path allowlist | `:`-separated absolute `/` prefixes | `;`-separated, drive letters, case-insensitive matching |
| State file secrecy | `chmod 0600` | ACL (`icacls`) or DPAPI |
| Updates collector | `apt` / `dnf` / `yum` | Windows Update API |

Work items, in dependency order:

1. Collector interface per OS (metrics, services, processes, logs, updates) — gopsutil + per-OS shims.
2. Docker transport abstraction (unix socket ∥ named pipe).
3. SCM backend for `*-service` actions; unit-name allowlist semantics unchanged.
4. `run-powershell` with the same dual-control + off-by-default gate as `run-script` (§2.4).
5. Windows path semantics for `IBRAHIM_ALLOWED_PATHS` and every `file-*` action.
6. State-file protection equivalent to 0600.
7. `terminal-open` over ConPTY.
8. Event Log + IIS collectors (§3.5 parity).
9. Packaging: codesigned static `.exe`, MSI or `install.ps1`, runs as a Windows service.
10. CI matrix: Windows Server 2019 + 2022 alongside Ubuntu / Amazon Linux.

Acceptance: agent enrols and reports on Windows Server 2022; SCM restart round-trips with ack +
result; `run-powershell` refused without dual-control opt-in; file actions respect drive-letter
allowlists; unsigned/expired envelopes refused — same §3 guarantees as Linux.

Out of scope: **macOS** — not a server target; revisit only on real demand. The protocol, plane,
and frontend need no changes for any of this (§3.2/§3.3 are OS-agnostic; the UI already renders
per-node capabilities from policy, not from OS assumptions).

---

### P3 — Time-series store

**Depends on:** P1 · **Repo:** ibrahim-service (+ ops)

- VictoriaMetrics deployed; ingest writes there; `GET /infra/nodes/:id/metrics` reads through an abstraction so the ES path stays available during migration.
- Retention + downsampling policy (raw 7 d → 5 m 90 d → 1 h 1 y).
- Interval configurable per node, default 10 s, floor 5 s.

**Acceptance:** 1 000 simulated nodes at 5 s sustained for 24 h with query p95 < 500 ms; Postgres write rate unchanged by fleet size.

---

### P4 — Remediation engine (`src/modules/remediation/`) — **DONE**

**Depends on:** P0 · **Repo:** ibrahim-service

- ~~**Action plugin** `node-command`~~ — in `workflows/actions.ts`. Render validates the params against the action's protocol schema, so a dry run catches a malformed payload without touching the host. The actor is `rule`, so it cannot satisfy dual control: a workflow naming `run-script` or `reboot` fails closed with `approval_required`, by design — an unattended workflow must not be a second approver.
- ~~**Policies:** condition → ordered steps with `waitFor`, `verify`, `else` escalation.~~ Steps are `command | wait | verify | notify`, each with `onFailure: stop | continue | escalate`; `escalate` runs the policy's escalation branch, logged inline as `branch: 'escalation'`. Triggers are `alert` (fan-out from `alerts/evaluator.ts`, alongside the existing workflow fan-out — a policy carries guards a workflow does not) and `manual`.
- ~~**Guards**~~ — kill-switch → policy enabled → maintenance window → cooldown → rate window → per-node Redis lock → blast radius → dry-run. Guard-refused runs are **persisted as `skipped` with the reason**, never dropped: "the policy did nothing because the kill-switch was on" is the thing you need at 3am.
- ~~**Execution log**~~ — `remediation_executions`, one row per policy × node, with the per-step record and the ids it issued.

Beyond the original scope:

- **The kill-switch is enforced in `issueCommand`**, not in the engine — the one choke point every actuation passes. A rule-triggered workflow action, a remediation step, and a scheduled command are all halted by one flag, and human-issued commands are deliberately unaffected: the switch stops the robots so an operator can take over.
- **It is re-read before every command**, not just at admission, so a long policy (restart → wait 60s → verify → escalate) stops mid-flight.
- **`dryRun` defaults to `true`** on the table, not just in the UI (§6.5).
- **A cooldown is not started by a run that never actuated** — `skipped` rows are excluded from both the cooldown and the rate-window count, or one kill-switch flip would silence a policy for its whole window afterwards.
- **An unparseable maintenance cron is treated as CLOSED**, never open: a typo must not become an accidental fleet-wide freeze.

**Acceptance — met.** `test/remediation.test.ts`, 13 tests: restart → verify → succeeded; the same
policy escalates to reboot + notify when the verify fails, with the reboot attributed to the policy
id rather than a user, and a failing notify not aborting the escalation; a flapping service is capped
at `maxPerWindow`; the cooldown blocks the second run; the kill-switch skips the run, issues nothing,
and still lets an operator drive the host by hand; a dry run writes all three step records with
`wouldIssue` and issues zero commands; window open/closed arithmetic and the unparseable-cron case;
step params violating the protocol schema are a 400.

**Note on `verify`:** `systemctl is-active` prints `inactive` for a dead unit, which a naive
`stdoutContains: "active"` matches. The builder defaults to an anchored `stdoutMatches: "^active$"`.

---

### P5 — Service priority & load shedding — **DONE**

**Depends on:** P4 · **Repo:** ibrahim-service · `src/modules/shedding/`

- ~~`service_priority(nodeId, service, tier, dependsOn[])`~~ — plus `kind` (systemd | docker | pm2), which decides
  the command action rather than making the controller guess from the name.
- ~~Shedding controller~~ — `controller.ts`. One repeatable fleet tick (`shedding-ticks`, default 30 s); the
  per-node sustain/settle/dwell timers do the pacing, so there is no per-node scheduler to keep in sync.
- ~~Dependency graph is mandatory~~ — `buildPlan()` blocks a service while a **strictly higher tier** that
  depends on it is still running. Cycles and dangling edges are refused at write time, not defended against
  on every tick, and a row others depend on cannot be deleted.
- ~~Hysteresis~~ — two thresholds with independent sustain timers plus a dwell floor shared by both
  directions. `shedThreshold <= restoreThreshold` is refused: it is not a conservative setting, it is a
  controller that flaps one service forever.

Beyond the original scope, because the P4 invariants apply here too:

- **Actuation goes through `issueCommand`**, so the kill-switch, the per-node allowlist, the signature, and
  the audit record are the same ones every other actuation path uses. Maintenance windows are re-checked in
  the controller as well, so the event log can name the guard instead of surfacing an opaque 409.
- **Off and shadow by default** (`enabled: false`, `dryRun: true`) — an operator opts into a robot that stops
  services; it is never inherited from a default. Leaving shadow mode costs a second confirmation in the UI.
- **Shadow mode advances the stack.** A dry run walks the same order and writes the same events, so the log
  shows the whole low → medium → restore sequence rather than the same first candidate forever. The cost,
  stated: a restore issued after going live may `start` a service that was never stopped — a no-op on the host.
- **The stack describes the host, not the intent.** A command that fails does not go on the stack, and the
  dwell clock still starts, so a failing action is not retried every tick.
- **No metric means do nothing.** A missing or stale point is not a zero and not a breach — actuating on a
  monitoring outage is how one outage becomes two.
- **Skip events are deduped** against the previous event for the node. A host that has shed everything it may
  shed says so once; a dwell hold says nothing at all.

**Acceptance — met, except the soak.** `test/shedding.test.ts`, 15 tests: sustained pressure sheds
`batch` → `reporting` → `search` (low tier alphabetically, then medium) and restores in reverse, attributed to
actor `schedule`; a `cache` with a critical dependant is never shed and becomes sheddable only once that
dependant is; the band between the thresholds acts in neither direction; sustain and dwell each hold the
controller off; a shadow run writes the events and issues zero commands; the kill-switch skips with a named
reason; a missing metric idles.

**Not done:** the 1 h sawtooth soak. Hysteresis, dwell, and the two thresholds are in place and unit-covered,
but "no oscillation over an hour of real load" is unverified until there is a host to soak.

---

### P6 — File browser + agent-relayed terminal — **DONE**

**Depends on:** P1, P2′ · **Repo:** both

- ~~`GET/POST/DELETE /infra/nodes/:id/files`~~ — plus `GET .../files/content`, in `infra/files.ts`. Browsing and
  small reads/writes ride the ordinary command path and are capped at `INFRA_FILE_INLINE_MAX_BYTES`; the
  route raises its own body limit past Fastify's 1 MiB default, because the payload is base64 and a write at
  exactly the cap would otherwise be refused by the transport before the service could say why.
- ~~Presigned S3 so bulk bytes never traverse the control plane~~ — two new protocol actions, `file-fetch`
  (storage → host) and `file-push` (host → storage). The plane hands over a URL, never bytes.
- ~~Chunked, resumable transfer~~ — S3 multipart on the browser leg with a part/etag ledger in
  `infra_file_transfers`, so a resume re-signs only the parts that never landed; HTTP `Range` on the host leg,
  with the partial write kept in `<path>.ibrahim-part` and renamed into place only after the optional sha256
  check passes. A completed object whose command is refused is deleted rather than left in storage.
- ~~Terminal over the agent channel as a second bridge~~ — one `terminal.ts` with two back-ends behind the
  same ticket, audit records, and S3 transcript. `mode: auto` prefers the agent pty and falls back to SSH
  rather than failing.

Decisions worth stating:

- **The pty is authorised once, not per keystroke.** A signed `terminal-open` envelope opens the session; the
  frames after it are scoped to a session id the agent only knows because it verified that envelope. Signing
  each keystroke would put an Ed25519 operation in the interactive path for no extra guarantee — an attacker
  who can inject frames on an authenticated agent socket already owns the channel.
- **`terminal-open` is not a dual-control action.** It is the twin of the SSH bridge, which has always been
  Admin-only without a second approver; requiring one only here would push operators back to SSH, the path
  P6 exists to retire. What gates it: Admin+ on the route, an explicit per-node allowlist entry, and a
  host-local `IBRAHIM_ALLOW_TERMINAL=1` on the agent.
- **A real pty with no native dependency** — `script -qfc <shell> /dev/null`. What it costs: no `TIOCSWINSZ`,
  so a browser resize applies to the next process rather than reflowing the running one. If the host happens
  to have `node-pty` installed the agent uses it instead and resize reflows; the agent never installs it.
- **The UI is xterm.js** (`components/terminal/XTermView.tsx`, shared with the k8s cluster shell). Escape
  sequences are decoded, so curses applications (vim, htop, less) render; the session opens at the geometry
  the emulator fitted rather than a hardcoded 100x28.
- **Operational prerequisite:** browser-direct PUT needs bucket CORS with `ETag` exposed. Nothing in this repo
  configures it, and without it the browser cannot read the part etag the resume ledger is built from.

**Acceptance — met, except the 1 GB measurement.** `test/infra-files.test.ts` (13) and the new block in
`test/agent-actions.test.ts` (7): a path outside the allowlist is refused server-side with **no command row
persisted and nothing queued**, a prefix-lookalike and a traversal segment are both refused, and the agent's
own refusal surfaces as a 403 rather than a 500; a two-part upload whose second part never landed cannot be
completed, then completes after that one part is re-signed and re-sent, and the host is handed a presigned URL
rather than bytes; agent-side, a fetch resumes with a real `Range` request after the fake storage drops the
connection mid-object, a checksum mismatch fails loudly and leaves no file, and `file-fetch`/`file-push`
outside the allowlist are refused on the host. Terminal: the agent pty is refused until the node policy names
`terminal-open`, and `auto` demonstrably falls back to SSH.

**Not done:** a literal 1 GB transfer, and an end-to-end agent-terminal session over a live socket (the route
gating and the relay are covered; a WS-level test needs a real enrolled host). Both bridges share one audit
and transcript path by construction rather than by test.

---

### P7 — Agent-driven deployment

**Depends on:** P6 · **Repo:** ibrahim-service

- New deployment driver `agent` in `deployments/drivers.ts`: upload artefact → stop service → extract → start → health check → rollback on failure.
- Reuses the existing deployment runner, history, and rollback semantics; nothing new in the UI model.

**Acceptance:** a failed health check rolls back to the previous artefact automatically and the deployment record shows both attempts.

---

### P8 — Frontend (this repo) — **PARTIAL (W1 + W3 slices done)**

**Depends on:** P0 (incremental thereafter) · **Repo:** ibrahim (frontend)

Shipped against the P0/P1 endpoints:

- ~~`/infrastructure` — fleet table with live status, filters by role tag / status / platform~~ — name search + status + role-tag filters. *Platform* filter is not built: the backend does not collect OS/platform yet (it arrives with the P2′ collectors).
- ~~per-node drawer~~ — now tabbed: **Overview** (metrics, cloud, ssh) · **Commands** · **Policy** · **Agent**. *Services* and *processes* need P2′ collectors.
- ~~Command console with confirmation dialogs; destructive actions require typed confirmation~~ — `components/infra/CommandConsole.tsx`. Only allowlisted actions are offered, dual-control actions require picking a second admin, and destructive actions require typing the node name.
- Command history with live SSE on `node-commands:{nodeId}` — `components/infra/CommandHistory.tsx`. The frame carries the whole command, so the list is patched in place, not refetched.
- Per-node policy editor — `components/infra/NodePolicyEditor.tsx`. Warns when an RCE action is enabled without dual control.
- Agent tab: WSS connection state, credential expiry, last handshake, and credential revocation.
- Hooks in `hooks/api/useInfra.ts`; keys in `hooks/api/queryKeys.ts`; channel helper in `lib/api/realtime.ts`.

Shipped against P4:

- `/remediation` — policies · executions · maintenance windows, plus the kill-switch panel at the top of the page rather than behind a tab (the moment you need it is not the moment to go hunting).
- ~~Remediation policy builder + dry-run toggle~~ — `components/remediation/PolicyEditor.tsx`. Shadow mode is the default and leaving it costs a separate "I have reviewed the steps and the blast radius" confirmation. The target selector shows **resolved node names and a count**, not just the selector, because "roleTag: web" reads as harmless right up until it matches forty hosts.
- ~~Kill-switch in the topbar~~ — `KillSwitchIndicator` renders **only while actuation is halted**, so its presence is the signal; an always-on "actuation: live" chip would be noise. Turning it on is one click; turning it off is the guarded direction.
- Execution detail in the right panel — `components/remediation/ExecutionDetail.tsx`. A `skipped` run names the guard that refused it and a shadow step shows `wouldIssue` in place of a command id; both are first-class content, not an empty state.
- Live feed on `remediation:{workspaceId}` — `hooks/api/useRemediation.ts`. The frame carries only the envelope, so it invalidates rather than patching: the step log a reader wants after a run finishes is exactly the part the frame omits.

Shipped against P5 + P6:

- ~~Service priority editor (reactflow)~~ — `components/infra/ServicePriorityEditor.tsx`, a **Priority** tab on the
  node drawer. The graph is drawn rather than listed because the rule that matters — "not sheddable while a
  higher tier depends on it" — is an edge, not a row; blocked services also get a plain-English line under the
  canvas, since an arrow says there is an edge, not why it holds. Thresholds, the shed stack, and the event
  log share the panel, and leaving shadow mode costs a confirmation.
- ~~File browser~~ — `components/infra/FileBrowser.tsx`, a **Files** tab. No prefetch, no refetch-on-focus, no
  retry: every read is a signed command on a live host, and a background refetch is an unasked-for command.
  Upload drives the multipart flow directly to object storage and re-signs a single failed part rather than
  restarting; the progress line says so, because "resumes" is the property being sold.
- ~~Agent terminal tab~~ — `components/infra/NodeTerminal.tsx`. The badge names the transport that was actually
  chosen: "no SSH required" is true for one of the two bridges and the operator should be able to see which.
- Hooks in `hooks/api/useShedding.ts` + the P6 additions to `useInfra.ts`; keys in `queryKeys.ts`.

**Remaining:**

| Surface | Needs |
|---|---|
| Deployment history for the `agent` driver | P7 |

**Acceptance — met for the shipped slice:** every command row shows its actor (user, or the rule /
schedule id for automated ones); no destructive action is one click away; status updates arrive over
SSE with no polling. `npm run build` clean.

---

## 5. Data model additions

`ibrahim` Postgres schema, per the conventions in `src/db/schema/infra.ts` (uuid v7, `withTimezone` timestamps, jsonb for validated-at-route shapes).

| Table | Purpose | Key columns |
|---|---|---|
| `infra_commands` | issued commands | id, workspaceId, nodeId, action, params jsonb, actorType, actorId, status, issuedAt, expiresAt, dispatchedAt |
| `infra_command_results` | outcomes | commandId, status, exitCode, stdoutRef, stderrRef, durationMs, receivedAt |
| `infra_node_policy` | per-node allowlist + limits | nodeId, allowedActions jsonb, allowedPaths jsonb, allowedServices jsonb, requiresApproval jsonb |
| `remediation_policies` | condition → steps | id, workspaceId, name, enabled, dryRun, condition jsonb, steps jsonb, cooldownSeconds, maxPerWindow, windowSeconds |
| `remediation_executions` | run log | policyId, nodeId, startedAt, finishedAt, outcome, steps jsonb, commandIds jsonb |
| `service_priority` | shedding tiers | nodeId, service, kind, tier, dependsOn jsonb |
| `shedding_settings` | per-node controller config | nodeId, enabled, dryRun, metric, shed/restoreThreshold, sustain/settle/minDwellSeconds |
| `shedding_state` | controller state | nodeId, shed jsonb (stack), pressureSince, recoveredSince, lastActionAt, lastValue |
| `shedding_events` | shed/restore/skip log | nodeId, action, service, tier, value, reason, commandId, dryRun |
| `infra_file_transfers` | chunked transfer coordination | nodeId, direction, path, objectKey, uploadId, parts jsonb, status, commandId |
| `maintenance_windows` | blackout | workspaceId, scope jsonb, cron, durationSeconds |

Node facts collected in P2 (services, processes, ssl, updates) are **not** Postgres columns — they land
in the metric/document store and are summarised on the node row like `containers` already is.

---

## 6. Limitations to state plainly

Carry these into any pitch of the platform; do not let the UI imply otherwise.

1. **Windows support does not exist today.** The agent depends on `/proc`, systemd, and the Docker socket; `run-powershell` is refused outright. It arrives with the deferred Go rewrite (P2), not before.
2. **Actuation latency is 15 s until P1 lands**, not the "every 5 seconds" of PLAN_2, and commands can be dropped (Redis TTL, no ack).
3. **Postgres is not a time-series database.** Above roughly 50 nodes at 5 s, P3 is a prerequisite, not an optimisation.
4. **"No SSH required" is now true for enrolled nodes** (P6): the browser terminal opens a pty over the agent channel, gated by the per-node allowlist and a host-local opt-in. The SSH bridge is retained for agentless hosts and `mode: auto` falls back to it, so a fleet with old hosts still depends on SSH for those. The agent pty is line-oriented — curses applications need a terminal emulator the UI does not ship.
5. **Automated remediation can cause outages.** The P5 dependency graph now blocks the obvious case — a service is never shed while a higher tier depends on it — but the graph is only as good as what an operator entered, and an undeclared dependency is invisible to it. Shadow mode *is* the default for a new policy (P4), and leaving it takes an explicit confirmation — but a policy that has been reviewed can still be wrong about the host.
6. **`run-script` is an RCE feature.** Enabling it broadly across a customer fleet changes the product's threat model and its compliance obligations. Treat it as a separately-sold, separately-audited capability.
7. **Self-update is a supply-chain surface.** Signed artefacts and a plane-side version pin are mandatory; unsigned self-update must never ship.
8. **AI root-cause analysis and cost optimisation are out of scope here.** `src/modules/models/` proxies providers only; both are post-P8 work and need the P3 history first.

---

## 7. Waves

| Wave | Phases | Notes |
|---|---|---|
| W0 | ~~P0~~ | **done** — command model gates everything |
| W1 | ~~P1~~ ∥ ~~P8 (partial)~~ | **done** — WSS transport; frontend slice against P0/P1 |
| W2 | ~~P4~~ ∥ ~~P2′ (action set)~~ ∥ P3 | **remediation engine + agent action set done**; TSDB still open |
| W3 | ~~P5~~ ∥ ~~P6~~ | **done** — shedding controller; file browser, chunked transfer, agent pty |
| W4 | P7, P8 (complete) | deployment driver last — unblocked, P6 shipped the transfer primitives it needs |

All three W0 prerequisites are settled: the protocol lives in `src/modules/infra/protocol.ts` (§1.3),
the per-workspace signing key is minted on first use, and the transport question is answered — **WSS**,
for the reasons in P1. Changing transport after P2′ ships to real hosts would be a fleet-wide
upgrade, so treat that as closed.

W2's highest-leverage track is done: an alert rule can now actuate a host, guarded, audited, and in
shadow mode by default. What is left in W2 is P3 (VictoriaMetrics), which is a scale prerequisite
rather than a capability — limitation #3 still stands at roughly 50 nodes.

W3 is done. What is left before the platform matches PLAN_2's pitch is P3 (VictoriaMetrics — a scale
prerequisite, limitation #3) and P7, whose `agent` deployment driver is now a thin composition of what P6
shipped: upload the artefact through a presigned transfer, stop the service, extract, start, health check,
roll back. The agent action set and the transfer coordination it needs are both in place.
