# Onboarding a server for logs and traces

How to get a real machine shipping logs, traces and host metrics into Ibrahim's own
telemetry plane (PLAN_7 T0–T6). This is the operator runbook; the design lives in
[PLAN_7_IMPLT.md](./PLAN_7_IMPLT.md).

**What lands where**

| Signal | Datastream | Where you see it |
|---|---|---|
| Log lines (files, journald, docker, k8s pods, Windows Event Log) | `ibrahim-logs` | `/logs`, node drawer → Logs |
| Spans (OTLP from your app) | `ibrahim-traces` | `/traces`, `/traces/[traceId]` |
| CPU · memory · disk · network | `ibrahim-metrics` | `/infrastructure` node drawer, shipped charts |
| `service.name` rollup | `telemetry_services` | `/observe` → Detected → one-click promote |

---

## 0. Before you start

**The plane must be up.** In `../../backend-service/ibrahim-service`:

```bash
npm run dev:all          # api :3000 + worker (all roles, includes telemetry)
```

Production splits the processes:

```bash
node dist/server.js                    # API
node dist/ingest.js                    # ingest only, INGEST_PORT 4318
node dist/worker.js --role telemetry   # normalize + bulk write + discovery flush
```

To run the split locally — the point being that a telemetry flood costs the ingest
process's event loop and not the CRUD API's (D5):

```bash
npm run dev:split      # INGEST_INLINE=0 + api :3000 + ingest :4318 + worker + edge :3080
```

`dev:split` includes `scripts/edge-proxy.mjs`, which exists because the split gives you
**two ports and most tunnels publish one**. It routes `/v1/logs`, `/v1/traces`,
`/v1/metrics` and `/telemetry/logs` to the ingest process and everything else — including
the `upgrade` event the agent channel, browser terminal and k8s exec shell ride on — to
the API. Point the tunnel at `:3080` and set `TELEMETRY_INGEST_URL` to the tunnel's URL.

Without something in front, `INGEST_INLINE=0` means the collector configs the plane
renders point at a URL that no longer answers `/v1/logs`, and Fluent Bit's retry buffer
swallows the 404 silently — everything looks healthy and nothing arrives.

It is not a production ingress (no TLS, no access log, no rate limit). nginx, Caddy or an
ALB with the same two path rules is the real deployment.

Plane settings that matter on a real deployment:

| Variable | Default | Why you would change it |
|---|---|---|
| `INGEST_INLINE` | `1` outside production | On = ingest routes ride on the API process. Leave off in production so a telemetry flood cannot cost the CRUD API its event loop. |
| `INGEST_PORT` | `4318` | Port of the standalone ingest process. |
| `PUBLIC_URL` | `http://localhost:3000` | The URL agents and collectors can actually reach. |
| `TELEMETRY_INGEST_URL` | *(blank → `PUBLIC_URL`)* | **Set this whenever ingest runs on its own host/port.** It is what the rendered collector configs and the Direct OTLP screen hand out. |
| `AGENT_WINDOWS_ENABLED` | `0` | Windows enrollment returns `400 windows_agent_disabled` until this is on. |

Ingest routes are mounted at the **root**, not under `/api/v1`:
`POST <ingest>/v1/logs`, `/v1/traces`, `/v1/metrics`, `/telemetry/logs`.

**Reachability.** The host needs outbound HTTPS to the API and outbound WSS to `/ws/agent`.
No inbound port is opened on the host — the collectors' own endpoints bind loopback.

---

## 1. Pick a path

| Your host | Path | Collector binaries | Log source |
|---|---|---|---|
| Bare VM / systemd (Ubuntu, Debian, RHEL) | **A — Linux agent** | you install | you add in the UI |
| Docker host | **B — `docker run`** | bundled in the image | auto-seeded (every container) |
| Kubernetes cluster | **C — Helm DaemonSet** | bundled in the image | auto-seeded (every pod on the node) |
| Windows Server | **D — service** *(flagged)* | you install | you add in the UI |
| App you cannot put an agent next to (serverless, PaaS, someone else's box) | **E — Direct OTLP** | none | n/a — the SDK exports directly |

Everything below assumes you are signed in to the Ibrahim UI with the right workspace
active.

---

## 2. What every agent host needs

Read this once; the four agent paths below only differ in how it is delivered.

### 2.1 Node 22 or newer

The agent is one dependency-free `.mjs` file, not a packaged binary, so Node is a real
dependency.

| Node | What you get |
|---|---|
| **≥ 22** | Full: persistent WSS channel, sub-second command dispatch, browser terminal, file transfer |
| 20–21 | **Degraded.** No global `WebSocket`, so the agent logs `agent socket unavailable … needs node >= 22` and falls back to the HTTP poll: ~15s actuation, **no terminal** |
| < 20 | Unsupported |

The Docker image and the Helm chart ship Node 22 already. A bare VM usually does not:

```bash
# Debian/Ubuntu — distro Node is often 18 or 20
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v          # v22.x

# or a self-contained tarball, no package manager, no PATH surgery
curl -fsSL https://nodejs.org/dist/v22.11.0/node-v22.11.0-linux-x64.tar.xz \
  | sudo tar -xJ -C /opt && sudo mv /opt/node-v22.11.0-linux-x64 /opt/node22
sudo /opt/node22/bin/node -v
```

If Node lives somewhere non-standard, use its absolute path everywhere — in the systemd
unit, and when you run it by hand:

```bash
sudo /opt/node22/bin/node /opt/ibrahim/ibrahim-agent.mjs
```

### 2.2 The collector binaries — one, usually, not two

The agent **supervises** Fluent Bit and the OpenTelemetry Collector; it does not download
them. They are separate concerns and you install only what you use:

| Binary | Needed when | Skip when |
|---|---|---|
| `fluent-bit` | You want log lines from files, journald, docker or the Windows Event Log | Nothing on this host writes logs you care about |
| `otelcol` (**contrib**) | Apps on this host export OTLP to `127.0.0.1:4318` | Your apps export straight to ingest (path E), or emit no traces |

`otlp.enabled` is **false by default**, so no `otelcol.yaml` is rendered and the agent
never spawns it. **On most hosts you need Fluent Bit and nothing else.** Each is
supervised independently: a missing one is reported as `running: false` with its spawn
error and costs the other nothing.

Use `otelcol-**contrib**`, not the core distribution — the `k8sattributes` processor the
renderer emits only exists there.

### 2.3 The `CONFIG` block in `ibrahim-agent.mjs`

This is the "what do I add to the agent file" answer, and it has exactly one rule:

> **A non-null `CONFIG` value always wins over its environment variable.**
> `const pick = (value, envName, fallback) => value ?? process.env[envName] ?? fallback`

So there are two mutually exclusive styles, and mixing them is the single most common
onboarding failure:

| Style | Do this | Never do this |
|---|---|---|
| **Env-driven** (Docker, Kubernetes, Windows, systemd) | Leave `url`, `joinToken`, `wsUrl` as `null` | Leave a literal in — every `-e IBRAHIM_URL` / `--set ibrahim.url` / `Environment=` you pass is silently ignored |
| **File-driven** (one host, edit-and-run) | Put the values in `CONFIG` | Also set the env vars and expect them to win |

> ### ⚠ Check this before you copy the file anywhere
>
> The `CONFIG` block in the repo currently has **literal `url`, `wsUrl` and `joinToken`
> values checked in** (a dev's tunnel and token). Every packaged path — the Docker image
> `COPY`s this file, the Helm chart runs that image, `install-agent.ps1` copies it — is
> env-driven, so those literals override everything the packaging sets and the agent
> enrolls against the wrong plane.
>
> Null them before building an image or copying to a host:
>
> ```bash
> sed -i "s|^  url: '.*',|  url: null,|; \
>         s|^  wsUrl: '.*',|  wsUrl: null,|; \
>         s|^  joinToken: '.*',|  joinToken: null,|" ibrahim-agent.mjs
> ```
>
> A join token in a source file is also a credential in your git history. Prefer env.

**Fields worth setting per host** (all default to `null` → env → built-in default):

```js
const CONFIG = {
  url:        null,              // IBRAHIM_URL          https://…/api/v1
  joinToken:  null,              // IBRAHIM_JOIN_TOKEN   ibrjoin_… or ibrfleet_…
  wsUrl:      null,              // IBRAHIM_WS_URL       wss://…/ws/agent
  stateFile:  '/etc/ibrahim/agent.json',

  // where the collectors live — only if they are not on PATH under those names
  collectorDir: null,            // IBRAHIM_COLLECTOR_DIR
  fluentbitBin: null,            // IBRAHIM_FLUENTBIT_BIN
  otelcolBin:   null,            // IBRAHIM_OTELCOL_BIN

  // host-local consent, deliberately separate from the plane's per-node allowlist.
  // `true` here CANNOT be switched off by the environment — a pty is a root shell by
  // another name, so this gate is the file's, not the plane's.
  allowTerminal: false,          // IBRAHIM_ALLOW_TERMINAL=1
  allowScript:   false,          // IBRAHIM_ALLOW_SCRIPT=1
  allowedPaths:  [],             // IBRAHIM_ALLOWED_PATHS — [] refuses every file-* action

  platform:    null,             // IBRAHIM_PLATFORM      null = auto-detect
  environment: null,             // IBRAHIM_ENVIRONMENT
  procRoot:    null,             // IBRAHIM_PROC_ROOT     /host/proc inside a container
}
```

`platform` auto-detects in this order — **Kubernetes before Docker**, because a DaemonSet
pod is also a container and would otherwise be rendered the wrong inputs:

```
win32 → windows · KUBERNETES_SERVICE_HOST or the SA token → kubernetes ·
/.dockerenv → docker · otherwise linux
```

Set it explicitly only when running somewhere unusual. The plane **ignores** a platform
claimed by `PUT /telemetry/collectors/:nodeId` in favour of what the host reported at
enrollment: pod enrichment rendered for a machine with no pods is worse than no
enrichment.

### 2.4 The enrollment token

UI → **Infrastructure** → **Add data** → pick your path → then pick the credential:

| | **One host** | **Fleet of hosts** |
|---|---|---|
| API | `POST /infra/nodes` | `POST /infra/fleet-tokens` |
| Prefix | `ibrjoin_` | `ibrfleet_` |
| Reusable | no — consumed by the first agent | yes, until capped, expired or revoked |
| Node row | created now, by you, with the name you type | created per host at registration, named from the host's own `hostname` |
| Right for | this one server | a baked AMI, a launch template, a DaemonSet, an autoscaling group |

Both go into the same `IBRAHIM_JOIN_TOKEN` / `ibrahim.joinToken` field — the plane routes
on the prefix, so nothing on the host changes between them.

A fleet token is bounded at creation (**Max hosts**, **Expires in**) and revocable from
**Infrastructure** → *Fleet enrollment tokens*. Bound it: a credential that lives inside
an image outlives whoever baked it.

A host that re-registers with the same fleet token and the same hostname **reclaims its
existing node row** — a wiped `/etc/ibrahim/agent.json` or a re-image does not leave a
duplicate behind, and it does not spend the token's budget. Its previous agent token stops
working at that moment.

With a one-time join token there is no reclaim: lose the state file and the host enrolls
as a *new* node, and the token is already spent, so you need a fresh one.

---

## 3. Path A — bare Linux VM

### A1. Node and the collector binaries

Node 22 per §2.1, then:

```bash
# Fluent Bit — logs (files, journald, docker json-file)
curl -fsSL https://raw.githubusercontent.com/fluent/fluent-bit/master/install.sh | sh
# → /opt/fluent-bit/bin/fluent-bit

# OpenTelemetry Collector — ONLY if apps here export OTLP to 127.0.0.1:4318
OTELCOL_VERSION=0.116.0
curl -fsSL -o /tmp/otelcol.tar.gz \
  "https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v${OTELCOL_VERSION}/otelcol-contrib_${OTELCOL_VERSION}_linux_amd64.tar.gz"
sudo tar -xzf /tmp/otelcol.tar.gz -C /usr/local/bin otelcol-contrib
sudo mv /usr/local/bin/otelcol-contrib /usr/local/bin/otelcol
```

### A2. Mint an enrollment token

§2.4. **Add data** → **Linux**.

### A3. Put the agent on the host

```bash
sudo mkdir -p /opt/ibrahim /etc/ibrahim
sudo cp ibrahim-agent.mjs /opt/ibrahim/
# env-driven host → the literals must be null (§2.3)
sudo sed -i "s|^  url: '.*',|  url: null,|; s|^  wsUrl: '.*',|  wsUrl: null,|; \
             s|^  joinToken: '.*',|  joinToken: null,|" /opt/ibrahim/ibrahim-agent.mjs
```

**In `ibrahim-agent.mjs`, set nothing else** unless the binaries are off `PATH` — in which
case either edit `CONFIG` or pass the env vars in the unit file below. Run it once by hand
to watch enrollment:

```bash
sudo IBRAHIM_URL=https://ibrahim.example.com/api/v1 \
     IBRAHIM_JOIN_TOKEN=ibrfleet_… \
     IBRAHIM_ENVIRONMENT=production \
     IBRAHIM_FLUENTBIT_BIN=/opt/fluent-bit/bin/fluent-bit \
     /opt/node22/bin/node /opt/ibrahim/ibrahim-agent.mjs
```

Run as root so `/proc`, systemd and the docker socket are readable. Enrollment happens
once: the token is exchanged for a long-lived agent token and an ed25519 keypair,
persisted 0600 to `IBRAHIM_STATE_FILE` (default `/etc/ibrahim/agent.json`).

Then make it a service:

```ini
# /etc/systemd/system/ibrahim-agent.service
[Unit]
Description=Ibrahim agent
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/opt/node22/bin/node /opt/ibrahim/ibrahim-agent.mjs
Environment=IBRAHIM_URL=https://ibrahim.example.com/api/v1
Environment=IBRAHIM_ENVIRONMENT=production
Environment=IBRAHIM_FLUENTBIT_BIN=/opt/fluent-bit/bin/fluent-bit
Environment=IBRAHIM_OTELCOL_BIN=/usr/local/bin/otelcol
# only if you want the browser terminal / run-script on this host
# Environment=IBRAHIM_ALLOW_TERMINAL=1
# Environment=IBRAHIM_ALLOWED_PATHS=/var/log
Restart=always
RestartSec=5
User=root

[Install]
WantedBy=multi-user.target
```

The join token is **not** in the unit file: it is spent on the first run and keeping it
around only leaves a credential on disk.

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now ibrahim-agent
sudo journalctl -u ibrahim-agent -f
```

Host metrics start immediately. The node flips to **online** in `/infrastructure`, and the
wizard's waiting state advances from "agent connected" to "telemetry arriving".

### A4. Tell it which logs to collect

A bare VM is **not** seeded with a log source on purpose — there is no honest default for
"which file did you mean".

UI → **Infrastructure** → click the node → **Collectors** tab → **Add source**:

| Field | Notes |
|---|---|
| Kind | `file` or `journald` on Linux |
| Path / glob | `file` only, e.g. `/var/log/app/*.log`. One tailer per source — overlapping globs ship a line twice |
| Unit | `journald` only. Empty = the whole journal |
| Format | `auto · json · docker · cri · journald · syslog · nginx · plain` |
| Multiline | `go · java · python · ruby · cri · docker` — joins stack traces into one record |
| Service name | Required for `file`, `journald`, `windows_event`; becomes `service.name` |
| Environment | Becomes `deployment.environment`. Free text; aliases are normalized (`prod`→`production`, `dev`→`development`) |
| Application | Optional — binds the source to an Application so its runtime logs show on `/apps/[id]` |

Saving writes `telemetry_collectors.sources` and bumps `version`. The agent notices the
hash drift on its next heartbeat, writes `/etc/ibrahim/collectors/fluent-bit.conf`,
validates it with `fluent-bit --dry-run`, and restarts the child. **Reapply config** on the
same tab pushes it instantly over the WSS channel instead of waiting.

**You never write `fluent-bit.conf` or `otelcol.yaml` yourself.** They are rendered
server-side from that form; anything you hand-edit on the host is overwritten on the next
apply. To read what will run: Collectors tab → **Advanced** disclosure, or
`GET /api/v1/telemetry/collectors/:nodeId/rendered`.

---

## 4. Path B — Docker host

Mint the token as in §2.4, picking **Docker**.

```bash
docker run -d --name ibrahim-agent --restart unless-stopped \
  --pid host \
  -e IBRAHIM_URL="https://ibrahim.example.com/api/v1" \
  -e IBRAHIM_JOIN_TOKEN="ibrfleet_…" \
  -e IBRAHIM_ENVIRONMENT="production" \
  -v /var/run/docker.sock:/var/run/docker.sock:ro \
  -v /var/lib/docker/containers:/var/lib/docker/containers:ro \
  -v /proc:/host/proc:ro \
  -v ibrahim-agent-state:/var/lib/ibrahim \
  ghcr.io/ibrahim/agent:latest
```

**In `ibrahim-agent.mjs`: nothing — but the literals must be null before the image is
built.** The image already sets everything else through env
([`deploy/docker/Dockerfile`](../../backend-service/ibrahim-service/deploy/docker/Dockerfile)):

```
IBRAHIM_STATE_FILE=/var/lib/ibrahim/agent.json
IBRAHIM_COLLECTOR_DIR=/usr/local/bin
IBRAHIM_FLUENTBIT_BIN=/usr/local/bin/fluent-bit
IBRAHIM_OTELCOL_BIN=/usr/local/bin/otelcol
IBRAHIM_PROC_ROOT=/host/proc        # the HOST's procfs, not this container's cgroup
```

A checked-in `CONFIG.url` overrides the `-e IBRAHIM_URL` above and the container enrolls
against the wrong plane. See §2.3.

Build it yourself — the image is not published:

```bash
cd ../../backend-service/ibrahim-service
docker build -f deploy/docker/Dockerfile -t ibrahim-agent:local .
```

The build context is the repo root, because the Dockerfile `COPY`s `agent/ibrahim-agent.mjs`.
The image carries `fluent-bit` and `otelcol-contrib` — nothing to install on the host.

Every mount earns its place:

| Mount | Why |
|---|---|
| `docker.sock` (ro) | container discovery and the `docker-restart`/`stop`/`start` actions |
| `/var/lib/docker/containers` (ro) | the json-file logs Fluent Bit tails. Fluent Bit reads the files, not the socket — two readers on the socket turn a stats poll into a competitor for log delivery |
| `/proc` → `/host/proc` (ro) | real host CPU/memory/network instead of this container's cgroup |
| `ibrahim-agent-state` | the agent token and keypair. Lose the volume, lose the node identity |

`--pid host` is optional; it makes host process counts real. No `--privileged`, no write
access to the mounted host paths, no inbound port.

Enrollment auto-seeds one `docker` source tailing every container on the host, so logs
arrive without a form. Container **names and images** are joined in later, in the worker,
from the agent's own heartbeat — a json-file line only carries the container id.

---

## 5. Path C — Kubernetes

**Register the cluster first** (Kubernetes → Clusters, PLAN_5 K0) and note its exact name.

**Use a fleet token.** A DaemonSet is N hosts by definition and a join token is consumed by
the first agent that uses it, so `ibrjoin_…` enrolls exactly one node and leaves the rest
crash-looping on a 401. **Add data** → **Kubernetes** defaults to *Fleet of hosts*; set
**Max hosts** above the node count so an autoscaled cluster can still join.

```bash
helm install ibrahim ./deploy/helm/ibrahim-agent \
  --namespace ibrahim --create-namespace \
  --set ibrahim.url="https://ibrahim.example.com/api/v1" \
  --set ibrahim.joinToken="ibrfleet_…" \
  --set ibrahim.environment="production" \
  --set ibrahim.clusterName="prod-eu-1"
```

Keep the token out of your shell history and the release manifest with an existing Secret:

```bash
kubectl -n ibrahim create secret generic ibrahim-join --from-literal=joinToken=ibrfleet_…
helm install ibrahim ./deploy/helm/ibrahim-agent -n ibrahim \
  --set ibrahim.existingSecret=ibrahim-join   # key defaults to `joinToken`
```

`clusterName` **must equal** the cluster's name in Ibrahim. It is bound at enrollment and
stamped on every record as `k8s.cluster.name`; a mismatch still ingests but never joins to
the cluster page.

**In `ibrahim-agent.mjs`: nothing — same null-literals rule as Docker**, since the chart
runs the same image. The chart supplies `KUBE_NODE_NAME` through the downward API, which is
what lets the collector's enrichment scope to this node; without it there is no pod
metadata at all.

What comes for free: a DaemonSet running the agent as supervisor, a read-only ClusterRole
(`get`/`list`/`watch` on pods, namespaces, nodes, events, replicasets), an auto-seeded
`kubernetes` source tailing every container on the node, pod enrichment
(`k8s.namespace.name`, `k8s.pod.name`, `k8s.container.name`, labels), and `service.name`
taken from **pod labels** rather than config — so one config does not label every pod on a
node identically. A pod label `environment` beats the environment chosen at install time.

The state directory is a `hostPath`, so a restarted pod keeps its identity and its tail
offsets. If it is wiped, the pod re-registers with the fleet token and reclaims the same
node row rather than duplicating it.

Values worth knowing ([`values.yaml`](../../backend-service/ibrahim-service/deploy/helm/ibrahim-agent/values.yaml)):

| Value | Default | Note |
|---|---|---|
| `allowScript` / `allowTerminal` | `false` | Host-side consent, independent of the plane's allowlist |
| `otlp.enabled` | `false` | Binds the collector to the node (hostPort) instead of loopback |
| `tolerations` | control-plane taints | Those nodes produce the logs you most want during an incident |
| `rbac.create` | `true` | Trim it and pod enrichment stops — logs still arrive, with no `k8s.*` facets |

Chart: [`deploy/helm/ibrahim-agent/`](../../backend-service/ibrahim-service/deploy/helm/ibrahim-agent/).

**In-cluster OTLP** (apps in other pods exporting to the node's collector) is off by
default and needs two deliberate switches: `ibrahim.otlp.enabled` for the hostPort, and
`otlp.enabled` on that node's collector config (see §8). It is the only place the
loopback-only rule is relaxed, because in Kubernetes the sender is a different pod.

---

## 6. Path D — Windows Server

Ships last and behind a flag. **Set `AGENT_WINDOWS_ENABLED=1` on the plane first** —
without it enrollment returns `400 windows_agent_disabled`, deliberately, rather than
enrolling a host that then collects nothing.

### D1. Node 22

```powershell
winget install OpenJS.NodeJS.LTS      # or the MSI from nodejs.org
node -v                                # must be v22 or newer
```

The installer script refuses anything older: the WSS transport needs the global
`WebSocket`, and a Windows service silently stuck on the HTTP poll is exactly the kind of
half-working path this flag exists to prevent.

### D2. Install the service

```powershell
# from the ibrahim-service repo, as Administrator
.\deploy\windows\install-agent.ps1 `
  -Url https://ibrahim.example.com/api/v1 `
  -JoinToken ibrfleet_… `
  -Environment production
```

What it does: copies the agent to `C:\Program Files\Ibrahim`, locks
`C:\ProgramData\ibrahim` down to Administrators + SYSTEM (the POSIX 0600 equivalent for a
directory holding the agent token and the node's private key), sets the machine-scoped
environment, and registers `IbrahimAgent` as a LocalSystem auto-start service with restart
backoff.

Optional switches, off by default — `-AllowScript` and `-AllowTerminal`. A pty and a SYSTEM
PowerShell are the same authority under two names.

**In `ibrahim-agent.mjs`: nothing — null the literals first (§2.3).** The script is
env-driven and sets `IBRAHIM_URL`, `IBRAHIM_JOIN_TOKEN`, `IBRAHIM_PLATFORM=windows`,
`IBRAHIM_ENVIRONMENT` and `IBRAHIM_STATE_FILE` at Machine scope; a literal in the file wins
over every one of them.

### D3. Event Log collection

Fluent Bit is **not** installed by the script. Take the official Windows zip, then:

```powershell
[Environment]::SetEnvironmentVariable("IBRAHIM_FLUENTBIT_BIN", "C:\fluent-bit\bin\fluent-bit.exe", "Machine")
Restart-Service IbrahimAgent
```

Then add a source in Ibrahim: Infrastructure → the node → **Collectors** → kind
`windows_event`, with the channel in the **unit** field (`Application`, `System`,
`Security`). The plane renders a `winlog` input; rendered configs and buffers live under
`C:\ProgramData\ibrahim`.

### D4. What Windows does and does not do

| Capability | Windows |
|---|---|
| Enrollment, signed commands, heartbeat, metric ingest | Yes |
| CPU / memory | Yes — `os.cpus()` tick deltas and total/free memory, not procfs |
| Disk | Yes — system drive, one PowerShell call |
| **Network throughput** | **Not reported** — no cheap counter without procfs, and a fabricated zero would read as a healthy idle link |
| Containers | No — the docker socket path is POSIX-only here |
| `run-powershell` | Yes, with `-AllowScript`. Dual-control on the plane, host opt-in here |
| `service-status` / start / stop / restart, `reboot` | Yes — `sc.exe`, `Restart-Service`, `shutdown /r` |
| Browser terminal | Only if a pty module is present; otherwise reported unavailable |

Uninstall:

```powershell
Stop-Service IbrahimAgent; sc.exe delete IbrahimAgent
Remove-Item -Recurse "C:\Program Files\Ibrahim", "C:\ProgramData\ibrahim"
```

---

## 7. Path E — Direct OTLP, no agent

For an app you cannot put an agent beside.

UI → **Add data** → **Direct OTLP** → name and create the token. It is minted with the
`ingest:telemetry` scope and **nothing else** — write-only by design, so a leaked exporter
token can add documents but never read one. It is shown once; revoke it from Settings →
API Tokens.

Set on your application:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=https://ingest.ibrahim.example.com
OTEL_EXPORTER_OTLP_PROTOCOL=http/json
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer <ingest token>
OTEL_SERVICE_NAME=payment-service
OTEL_RESOURCE_ATTRIBUTES=deployment.environment=production
```

`http/json` is not optional: OTLP/protobuf is refused on purpose, and an SDK left on its
`http/protobuf` default fails at the first export in a way that reads as a network fault.

The endpoint is read back from the plane (`GET /api/v1/telemetry/ingest`) rather than
derived from the API origin — in a split deployment ingest is a different host.

---

## 8. Getting traces out of your app

Logs need only the collector. Traces need your application to emit OTLP spans, to either
the node's collector (agent paths) or the ingest endpoint directly (path E).

Node.js example:

```bash
npm i @opentelemetry/sdk-node @opentelemetry/auto-instrumentations-node \
      @opentelemetry/exporter-trace-otlp-http
```

```bash
OTEL_SERVICE_NAME=payment-service \
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 \
OTEL_EXPORTER_OTLP_PROTOCOL=http/json \
OTEL_RESOURCE_ATTRIBUTES=deployment.environment=production \
node --require @opentelemetry/auto-instrumentations-node/register server.js
```

`127.0.0.1:4318` is the node's own collector. It forwards to the plane using the agent's
identity, so no token lives in your app — but **OTLP receive is off by default** and has no
toggle in the Collectors tab yet. Turn it on through the API, preserving the host's existing
sources:

```bash
curl -X PUT https://ibrahim.example.com/api/v1/telemetry/collectors/<nodeId> \
  -H "Content-Type: application/json" -H "X-Workspace-Id: <workspaceId>" --cookie "<session>" \
  -d '{"sources":[…existing…],"otlp":{"enabled":true,"grpcPort":4317,"httpPort":4318},"resource":{}}'
```

This is also the moment `otelcol` has to be installed on that host (§2.2) — until OTLP is
enabled, it is never spawned and its absence costs nothing.

Both ports bind loopback only (the one exception is Kubernetes — see Path C). The next
heartbeat renders `otelcol.yaml` with the receivers enabled and restarts the child.

For log↔trace correlation, put `trace_id` / `span_id` on your log lines — the auto
instrumentations do it for you on the common loggers. That is what powers **View Trace** on
a log document and the correlated log list on a span.

Working reference: [`agent/demo/ibrahim-demo.mjs`](../../backend-service/ibrahim-service/agent/demo/ibrahim-demo.mjs)
— two services, real HTTP between them, W3C `traceparent` propagated, all three signals.

---

## 9. Verify

1. **Node online** — `/infrastructure`, status `online`, CPU/memory charts moving.
2. **Collectors running** — node drawer → **Collectors**: `running: true`, a config
   version matching the plane's, a buffer size and a shipped count.
3. **Logs** — `/logs`, time range "Last 15 minutes". Try
   `severity:ERROR service.name:payment-service`. Open a document, check the parsed fields
   and the host/container chips. Toggle **Live tail**.
4. **Node-scoped logs** — node drawer → **Logs** tab, prefiltered to that host.
5. **Traces** — `/traces`, then a trace id for the waterfall, the span detail panel and the
   correlated logs.
6. **Discovery** — `/observe` → **Detected** (populates within ~30s of the first
   documents, `TELEMETRY_DISCOVERY_INTERVAL_MS`).

Smoke-test ingest without any host at all:

```bash
curl -X POST http://localhost:3000/telemetry/logs \
  -H "Authorization: Bearer <agent or ingest token>" \
  -H 'Content-Type: application/json' \
  -d '[{"body":"hello from curl","severity":"INFO","service.name":"curl-test"}]'
# → 202 {"accepted":1,"dropped":0}
```

`workspaceId` and `nodeId` in the payload are discarded and re-stamped from the token —
that is by design, not a bug.

---

## 10. Promote a service to Observe

Once a service has shipped anything, `/observe` → **Detected** lists it with signal
freshness and node count. **Monitor** creates a `monitored_services` row with a
`type: "telemetry"` scrape and a default mapping chosen from the signals actually observed
— a logs-only service maps `requests`/`errors` off log volume, a traced one off spans. It
arrives with panels already built.

From there the shipped SLO screens, panel builder, dashboards and alert rules work over it
with no new UI, because they all consume `MetricPoint`.

---

## 11. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Node never goes online | `CONFIG` literals overriding your env vars, or wrong URL/token | Null out `url`/`wsUrl`/`joinToken` in the `CONFIG` block (§2.3); check outbound HTTPS to `/api/v1` |
| `agent socket unavailable … needs node >= 22` | Node 20/21 — no global `WebSocket` | Install Node 22 (§2.1). Until then it polls: no terminal, ~15s actuation |
| Docker/Helm/Windows install ignores the URL you passed | Same as above — the packaged paths are env-driven and a literal always wins | Null the literals **before** building the image or copying the file |
| Enrollment `401` on a token that worked yesterday | Fleet token revoked, expired, or out of budget | Infrastructure → Fleet enrollment tokens shows which. Mint a new one; there is no un-revoke |
| Only one Kubernetes node enrolled, the rest CrashLoop 401 | A one-time `ibrjoin_` token was passed to a DaemonSet | Use a fleet token (§2.4) and `helm upgrade` |
| Two node rows for one host | It enrolled through two different credentials | Reclaim only matches `(fleet token, hostname)`. A host that first used a join token and later a fleet token is two rows by design — delete the stale one |
| Collectors 404 / nothing arrives after splitting ingest | `INGEST_INLINE=0` with `TELEMETRY_INGEST_URL` still pointing at the API | Point it at the ingest host, or run `scripts/edge-proxy.mjs` and point it there |
| Online, but collector `running: false` with a spawn error | Binary not installed or not found | Install Fluent Bit / otelcol, set `IBRAHIM_COLLECTOR_DIR` or the explicit `*_BIN` paths |
| `otelcol` reported missing but you have no traces | Expected — it is only spawned once `otlp.enabled` is on | Ignore it, or don't install otelcol at all (§2.2) |
| Collector `running: true`, no logs | Source path matches nothing, or the process cannot read it | Check the glob; run the agent as root |
| Config version on the node lags the plane | Heartbeat not yet due, or validation failed | **Reapply config**; read `lastError` — a config that fails `--dry-run` leaves the last-good one running |
| Ingest returns `429` | Queue depth past `TELEMETRY_QUEUE_MAX` | The agent buffers and retries. Check the telemetry worker is running and Elasticsearch is up |
| Logs arrive with no `k8s.*` fields | Tag / `Kube_Tag_Prefix` mismatch, or the ClusterRole was trimmed | Reapply config; confirm the chart's RBAC is intact |
| Query bar returns `400 invalid_query` | Unparseable query | Deliberate — silently returning nothing reads as "no such logs" |
| Windows enrollment `400 windows_agent_disabled` | Feature flag off | Set `AGENT_WINDOWS_ENABLED=1` on the plane |
| Direct OTLP exports fail immediately | SDK defaulted to `http/protobuf` | Set `OTEL_EXPORTER_OTLP_PROTOCOL=http/json` |

---

## 12. Reference

**Agent environment variables** (each only consulted when its `CONFIG` field is `null`):

| Variable | Purpose |
|---|---|
| `IBRAHIM_URL` | API base including `/api/v1` |
| `IBRAHIM_JOIN_TOKEN` | Enrollment token, first run only. `ibrjoin_` or `ibrfleet_` |
| `IBRAHIM_WS_URL` | Agent socket, `wss://host/ws/agent`. Overrides the enrolled value |
| `IBRAHIM_STATE_FILE` | Agent token + private key, 0600. Default `/etc/ibrahim/agent.json` |
| `IBRAHIM_ENVIRONMENT` | Environment stamped on the auto-created source |
| `IBRAHIM_PLATFORM` | `linux · kubernetes · docker · windows`. Unset = detect |
| `IBRAHIM_CLUSTER_NAME` | Kubernetes only; must match the registered cluster |
| `IBRAHIM_COLLECTORS` | `0` disables the data plane entirely on this host |
| `IBRAHIM_COLLECTOR_DIR` | Directory holding `fluent-bit` / `otelcol` |
| `IBRAHIM_FLUENTBIT_BIN` / `IBRAHIM_OTELCOL_BIN` | Explicit binary paths |
| `IBRAHIM_PROC_ROOT` | Where the host's `/proc` is mounted. `/host/proc` in a container |
| `IBRAHIM_NO_WS` | Forces HTTP polling — no terminal, ~15s actuation |
| `IBRAHIM_ALLOW_TERMINAL` / `IBRAHIM_ALLOW_SCRIPT` | Agent-side consent for the pty and for `run-script`. A `true` in `CONFIG` cannot be switched off here |
| `IBRAHIM_ALLOWED_PATHS` | Absolute prefixes the file actions may touch. Empty = all refused |
| `IBRAHIM_DOCKER_SOCK` | Docker socket path |

**Host paths**

| Path | Contents | Windows |
|---|---|---|
| `/etc/ibrahim/agent.json` | Agent token + keypair (0600) | `C:\ProgramData\ibrahim\agent.json` |
| `/etc/ibrahim/collectors/` | Rendered `fluent-bit.conf`, `otelcol.yaml` | `C:\ProgramData\ibrahim\collectors` |
| `/var/lib/ibrahim/collectors/` | Filesystem buffers, tail offsets | `C:\ProgramData\ibrahim\collector-state` |

**Endpoints**

| Route | Auth | Purpose |
|---|---|---|
| `POST <ingest>/v1/{logs,traces,metrics}` | Agent token or `ingest:telemetry` | OTLP/JSON ingest |
| `POST <ingest>/telemetry/logs` | Agent token or `ingest:telemetry` | Raw JSON / NDJSON log batch |
| `GET /api/v1/telemetry/ingest` | Session | The OTLP endpoints, read from the plane |
| `GET|PUT /api/v1/telemetry/collectors/:nodeId` | Session | Desired collector state |
| `GET /api/v1/telemetry/collectors/:nodeId/rendered` | Session | The exact files the agent will write |
| `POST /api/v1/telemetry/collectors/:nodeId/apply` | Session | Push `telemetry-apply` now |
| `GET /api/v1/infra/agent/telemetry-config` | Agent token | What the agent polls |
| `GET|POST /api/v1/infra/fleet-tokens` · `POST .../:id/revoke` | Session (admin to write) | Reusable enrollment credentials |
| `POST /api/v1/telemetry/logs/{search,histogram,facets}` · `GET .../fields` | Session | Read API behind `/logs` |
| `POST /api/v1/telemetry/traces/search` · `GET .../:traceId` · `.../:traceId/logs` · `.../service-edges` | Session | Read API behind `/traces` |
| `GET /api/v1/telemetry/services` · `POST .../:id/monitor` | Session | Discovery and promotion |

**Packaging**

| Path | What |
|---|---|
| [`agent/ibrahim-agent.mjs`](../../backend-service/ibrahim-service/agent/ibrahim-agent.mjs) | The agent. One file, no dependencies |
| [`deploy/docker/`](../../backend-service/ibrahim-service/deploy/docker/) | Image carrying agent + fluent-bit + otelcol-contrib |
| [`deploy/helm/ibrahim-agent/`](../../backend-service/ibrahim-service/deploy/helm/ibrahim-agent/) | DaemonSet, ClusterRole, join-token Secret |
| [`deploy/windows/install-agent.ps1`](../../backend-service/ibrahim-service/deploy/windows/install-agent.ps1) | Windows service installer |
| [`agent/demo/ibrahim-demo.mjs`](../../backend-service/ibrahim-service/agent/demo/ibrahim-demo.mjs) | Two-service demo emitting all three signals |
