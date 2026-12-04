# BARE_HOST.md — web hosting on your own servers, and creating them

Status: **B0 built 2026-11-20** (migration `0103` applied to the local test DB only, not Supabase); **H1 built
2026-12-03** (agent `2.11.0-go`, no migration; see §7B); **W1 + W2 built 2026-12-03** (agent `2.12.0-go`, migration
`0106` applied to the local test DB only; see §7C); **T1 + W3 + W4 built 2026-12-03** (agent `2.13.0-go`, migration
`0107` applied to the local test DB only; see §7D); **BK built 2026-12-04** (agent `2.14.0-go`, migration `0108`;
see §7E); **C1 + C2 + C3 built 2026-12-04** (migration `0109`; see §7F). Migrations `0103`–`0109` are applied to
the local test DB only, not Supabase. Nothing in BK or C1–C3 has run against a real VM, bucket or cloud account.
Not related to the Kubernetes module.

Goal: a Fleet Agent host becomes a managed web server. The operator picks a web server (nginx · Apache · Traefik ·
Caddy) and runtimes (PHP · Node · Java), adds sites, and gets free TLS, hardening and backups to their own storage.
The admin panel for the web server lives on the node page. Separately, a server can be **created** at a cloud
provider from Ibrahim, and only to the extent the stored credential allows.

---

## 0. What already exists (read before building)

| Piece | Where | State |
|---|---|---|
| `caddy-site {name, hosts[]}` / `caddy-certs {hosts[]}`: the agent renders the config from structured params, validates, reloads and rolls back, and never touches a file without the `# managed by ibrahim` marker | `agent-go/caddy.go` (2.8.0) | Built in the agent |
| Plane wiring for those actions, app domains on a host, cert verdicts, readiness probes | `ibrahim-public-service` → `infra/protocol.ts`, `applications/host-routing.ts`, `host-container.ts`, `readiness.ts`, `install-script.ts` (installs pinned Docker + Caddy) | **Public edition only** |
| Cloud server create for AWS + DigitalOcean: `ServerDriver`, grant checks (AWS `DryRun`; DO scopes), `ibrahim:managed` + workspace tags, a second-admin approval, cloud-init user-data with a join token that has a TTL | `ibrahim-public-service/src/modules/cloud-servers/` (`cloud_servers` table) | **Public edition only** |
| Typed host actions as a pattern (`docker-prune`, `docker-log-config`) — "typed actions rather than run-script bodies so a policy does not need the RCE-grade, dual-control script action" | `agent-go/docker_maint.go` | Built (2.9.0) |
| Script runtimes on a host (pm2 · systemd · python_venv · java_jar), the release fetched from `IBRAHIM_ARTIFACT_URL` | `ibrahim-service/applications/recipes.ts` | Built; `static` deliberately installs no web server |
| Presigned chunked upload from the agent (`file-push` + transfers: parts · resign · complete) | `infra/files.ts`, `agent-go/transfer.go` | Built |
| Credential-capability probes (`ok · denied · error · unknown`, a permission name per capability) | `cloudflare/service.ts` | Built — the precedent for "only what the credential allows" |

Missing everywhere:
- nginx, Apache and Traefik site management
- runtime installs
- host hardening (UFW, fail2ban, unattended-upgrades and sshd are not mentioned anywhere)
- backups of customer databases or files
- Vultr and Hetzner
- server create for Linode, Azure and GCP
- a join-token expiry column in `ibrahim-service`

### Decision H0 — where the code lives

**Decided (2026-11-19): build in `ibrahim-service` (private), after porting the public pieces into it first (phase B0).
The sync direction stays private → public.**

Reasons:
- The private repo is the main line. CLAUDE.md names it, and every other plan builds there.
- Building on public would make the two editions drift further on the exact module (infra) they share most.

What the port involves:
- Porting `cloud-servers` and the Caddy wiring backwards once is cheaper than designing nginx/Apache/Traefik twice.
- After the port, these are ordinary private commits that later sync forward. Public already has the base, so the
  forward sync is a small diff.

**The agent is shared by both planes.** `agent-go` serves both editions. Every new action must be added to
**both** planes' `protocol.ts`. The two have already diverged:
- private lacks `caddy-*` and `stream`;
- public lacks `docker-prune` and `docker-log-config`.

B0 brings them back into line.

---

## 1. Principles (each one has a precedent in this codebase)

1. **Typed actions, never config text.**
   - The plane sends `{ kind: 'php', root, phpVersion, hosts[] }`. The agent is the only thing that turns that
     into an nginx, Apache or Traefik file (the `caddy.go` rule).
   - That keeps site edits out of dual control: the worst a site edit can do is point a hostname somewhere.
   - Anything that IS free text is a separate action that **is** dual control (§4.6):
     - a custom directive;
     - a process start command.
2. **The agent validates before it reloads, and restores the old file on failure.**

   | Server | Check |
   |---|---|
   | nginx | `nginx -t` |
   | Apache | `apachectl configtest` |
   | Traefik | the agent parses the file, then checks Traefik's own `/api/rawdata` (no configtest exists) |
   | Caddy | `caddy validate` |

   - After a restore it reloads again. `caddy.go` does not do this today; fix it in B0.
3. **Never touch what Ibrahim did not write.**
   - Files carry the marker.
   - Existing unmanaged vhosts are listed as **"not managed by Ibrahim"**, read-only.
   - Unlike BahteraPanel, we do not refuse a used server. We just do not edit what we did not write.
4. **The host owner opts in on the host.**
   - New agent flags: `--allow-web`, `--allow-harden`, `--allow-backup`. These are the same kind of consent as
     `--allow-script` and `--allow-terminal`.
   - A typed action writes only its fixed directories, so it needs no `--allowed-paths` entry.
   - The flags are set by the install command (the wizard gets checkboxes) or by `--reenroll`.
5. **Closed catalog for installs.**
   - The agent carries a versioned catalog: package → apt repo → **pinned signing-key fingerprint** → packages →
     secure post-install defaults.
   - The plane can only name catalog ids. "Install many things securely" means **the secure defaults are the
     product**:
     - MySQL, Postgres and Redis bind to localhost;
     - Redis gets a password;
     - PHP gets `expose_php=Off`.
6. **Credentials stay on the plane.**
   - Backups upload through presigned URLs minted by the plane from the customer's S3 key, which lives in the vault.
   - The host never holds the S3 key.
   - Database dumps use local socket auth (`sudo -u postgres`, MySQL `unix_socket`), so no DB password crosses the
     wire.
7. **Unknown is not ok.**
   - A credential's write access is `ok`, `denied` or `unknown`, with the permission to grant named (the Cloudflare
     probe shape).
   - A failed hardening step is reported per item, never as "hardened".
8. **v1 OS scope: Ubuntu 22.04 / 24.04 and Debian 12 (apt).**
   - Anything else is refused by name (`unsupported_os`) using the distro the agent now reports.
   - RHEL family comes later.

---

## 2. Agent (`agent-go`) — from version 2.11.0-go

B0 already shipped 2.10.0 (distro fields only), so each phase bumps the minor version and the plane gates on the
capability flags below first, the version second. H1 is 2.11.0.

| Action | Params (structured) | Gate |
|---|---|---|
| `host-inspect` | — | always allowed (read) — distro + version, package manager, catalog items installed + versions, web server(s) owning 80/443, managed vs unmanaged sites, UFW/fail2ban/unattended/sshd state |
| `host-package` | `{ id, version?, remove? }` — `id` from the catalog only | `--allow-web` + policy; `remove` is destructive (typed confirmation in UI) |
| `host-harden` | `{ items: ('ufw'\|'fail2ban'\|'unattended'\|'ssh-keys-only'\|'ssh-no-root-password')[], extraPorts?[] }` | `--allow-harden` + policy, admin only |
| `web-site` | `{ server, name, hosts[], kind, spec, tls, remove? }` (§4.2) | `--allow-web` + policy (not dual control) |
| `web-server` | `{ server, op: 'reload'\|'restart'\|'settings', settings? }` — curated global settings only | `--allow-web` + policy |
| `web-status` | `{ hosts? }` — config test, per-site cert expiry + issuer + recent ACME log lines (generalizes `caddy-certs`) | always allowed |
| `web-snippet` | `{ server, name, text }` — free-text directives inside one managed site | **dual control** |
| `host-process` | `{ name, user, cwd, command, env }` → a systemd unit | **dual control** (arbitrary command) |
| `host-backup` | `{ runId, kind: 'mysql'\|'postgres'\|'files', target, transferId, encryptTo? }` | `--allow-backup` + policy |
| `host-restore` | `{ runId, kind, target, url }` | **dual control** + typed confirmation |

Capability flags in `host.capabilities` say what this agent can do, so the UI never offers an action the host
would refuse:
- `web.nginx`, `web.apache`, `web.traefik`, `web.caddy`
- `host.packages`, `host.harden`, `host.backup`, `tls.acme`

The plane gates on these flags plus `versionAtLeast` of the phase that added the action (`host.*` → 2.11.0).

### Lockout guards (the hardening step must never cut the operator off)
- **UFW.** Before `default deny incoming`:
  - read the live sshd port(s) from `sshd -T`, plus 80 and 443 when a web server is installed;
  - allow those first, then enable.
  - The agent dials **out**, so UFW cannot cut the control channel. Say this in the UI.
- **`ssh-keys-only`.** Refused while no `authorized_keys` exists for any login user. The refusal names the user to
  add a key for.
  - The agent validates with `sshd -t` before it reloads.
- **Rollback.** Each item keeps a `.ibrahim.bak` and reports `applied · already · skipped(reason) · failed(reason)`.

---

## 3. Web servers

| | nginx | Apache | Traefik | Caddy |
|---|---|---|---|---|
| Install | Ubuntu apt (or nginx.org repo, pinned key) | apt `apache2`, event MPM, `proxy_fcgi`/`rewrite`/`headers`/`ssl` | pinned release binary + sha256 from the catalog, systemd unit (no apt package) | cloudsmith repo, pinned + `apt-mark hold` (already in public `install-script.ts`) |
| Site file | `/etc/nginx/conf.d/ibrahim-<name>.conf` | `/etc/apache2/sites-available/ibrahim-<name>.conf` + `a2ensite` | `/etc/traefik/dynamic/ibrahim-<name>.yml` (file provider, watched) | `/etc/caddy/sites/ibrahim-<name>.caddy` |
| Validate | `nginx -t` | `apachectl configtest` | parse + `/api/rawdata` on localhost | `caddy validate` |
| Apply | `systemctl reload nginx` | `systemctl reload apache2` | none needed (file watch) | `systemctl reload caddy` |
| TLS | agent ACME (§5) | agent ACME (§5) | Traefik's own `certResolver` (HTTP-01) | automatic |
| PHP | php-fpm socket | `proxy_fcgi` → php-fpm | proxy to a php-fpm HTTP front? **no** — Traefik + PHP is refused; use nginx/Apache/Caddy for PHP | `php_fastcgi` |

**One server owns 80 and 443 per host.**
- The UI picks it once per host. Adding a second one on the same ports is refused (`port_owner_exists`).
- "Switch web server" re-renders every managed site for the new server, starts it and stops the old one. It is
  refused while unmanaged sites exist on the old server. This is a later phase (W5).

### 3.1 App deploys onto a host
Today the deploy script writes `upstream.caddy` (public) for the zero-downtime swap. Generalized:
- The site's `spec.upstream` names an app.
- The agent renders an include per server: `/srv/ibrahim/apps/<name>/upstream.{conf,apache,yml,caddy}`.
- The deploy recipe calls a small helper that the agent installs: `ibrahim-agent upstream <name> <port>`.
  - That helper is a CLI subcommand that writes the right include for the host's server, then validates and reloads.
  - So the recipe never needs to know which server the host runs.

---

## 4. Sites, runtimes, processes

### 4.1 Site kinds
| Kind | Spec | Notes |
|---|---|---|
| `static` | `root` | Replaces `static` runtime's "no web server" gap |
| `php` | `root`, `phpVersion`, `preset: plain\|laravel\|wordpress` | `laravel` → `public/` + `try_files`; `wordpress` → WP rules. One **php-fpm pool per site, running as its own Linux user** `web-<name>` (isolation between sites) |
| `proxy` | `upstream: { app } \| { port }` | Node, Java, anything on localhost |
| `redirect` | `to`, `code` | www ↔ apex, old domain |

Common per-site options (typed):
- force HTTPS
- `www` handling
- max upload size
- basic auth — the plane bcrypt-hashes the password and only the hash is sent
- security headers preset
- per-site rate limit
- access/error log paths, which the Logs tab and the log collectors pick up

### 4.2 Runtimes (catalog ids)
| Runtime | Ids | Source |
|---|---|---|
| PHP | `php@8.1`–`php@8.4` (+ common extensions bundle) | `ppa:ondrej/php`, pinned key; several versions side by side, each its own FPM service |
| Node | `node@20`, `node@22`, `node@24` | NodeSource repo, pinned key; `pm2` optional |
| Java | `java@17`, `java@21` | Adoptium Temurin repo, pinned key |
| Databases | `mysql@8`, `mariadb@11`, `postgresql@16/17`, `redis@7` | distro / vendor repos; **bind localhost**, Redis `requirepass` stored in the vault |
| Tools | `composer`, `wp-cli`, `git` | |

### 4.3 Processes
- Node and Java sites need a running process. Two paths, chosen on the site:
  1. **Through an Application.** The shipped `script` runtime and recipes (pm2 · systemd · java_jar) do this.
     Pipelines, releases and rollback come with it.
  2. **Panel only (no pipeline).** `host-process` creates a systemd unit running as the site user.
- Path 2 is dual control, because a start command is arbitrary code: the agent-target `approve-script` precedent.
  The approval is pinned to a hash of `{command, cwd, user, env keys}`. Editing any of them revokes the approval.

### 4.4 Custom directives
- `web-snippet` is the escape hatch for people who know nginx or Apache. It is free text, so it is dual control.
- It is inserted at one fixed point inside one managed site.
- The agent validates it. A failed validate restores the site and returns the server's own error line.

---

## 5. Certificates

**Decision:** for nginx and Apache, use an **ACME client embedded in the agent** (`go-acme/lego`, HTTP-01 webroot
only), not certbot.

Why:
- Renewal state reaches the plane in the same shape as `caddy-certs` (expiry, issuer, last ACME lines). That means
  one `certificateVerdict` for all four servers: DNS · Cloudflare-proxied · port 80 · CAA · rate-limited ·
  challenge failed · issuing. Public already has this verdict.
- No extra package and no second cron to reason about.

How it works:
- Certs are stored in `/etc/ibrahim/certs/<host>/`.
- The agent's own loop renews at 30 days before expiry and reloads the server.
- The account key is per host, under `/etc/ibrahim`.

Build check:
- Import only `lego`'s HTTP-01 and core packages.
- `build.sh` already fails a binary over 80 MB; measure the delta.

DNS-01 is not in v1. When it comes, a Cloudflare zone already connected would be the first provider. The token
stays on the plane: the plane writes the TXT record itself and the agent only waits.

Traefik and Caddy keep their own ACME. Ibrahim reads their storage for status.

---

## 6. Backups to the customer's own storage

**Destinations.**
- Table `backup_destinations`: S3, R2, Wasabi or MinIO, as endpoint + bucket + prefix + region.
- The access key and secret go in the vault under a new owner type `backup_destination`.
- **Test** writes, reads and deletes a probe object, and reports per step.
- Google Drive comes later, through the shipped Drive connector.

**Policies.**
- Table `backup_policies`: node, kind (`mysql` · `postgres` · `files`), target (database name, or paths under a
  site root), cron, retention (keep N, or keep D days), optional `encryptTo` (an **age** public key).
- We never hold the private key. The UI says that restoring needs the operator's private key.

**Run.**
1. The plane scheduler (BullMQ repeatable, `actor: schedule`, so the kill switch applies) creates a `backup_runs`
   row.
2. It opens a multipart upload with the **customer's** credentials and issues `host-backup` with a transfer id.
3. The agent streams the dump through gzip (and age, if set) and uploads parts. It asks for more part URLs through
   the shipped transfer resign route, since the size is unknown up front.
4. Completion records size, sha256 and duration.

The dump commands:
- `mysqldump --single-transaction`
- `pg_dump -Fc`
- a `tar` of the named paths

**Retention.** Runs on the plane with the customer's credentials. It deletes only objects under this policy's
prefix that this policy wrote, matched against its own run rows.

**Restore.**
- `host-restore` from a run, or download the run through a signed GET.
- A database restore is dual control plus typing the database name back.
- A file restore goes into `<root>.restore-<runId>` and never on top of live files. The operator then swaps it in
  with one click, which is a separate confirmation.

**Failure.**
- A failed or missed run fires through the shipped alert channels (a `backup` alert condition: last success older
  than X).
- It also appears on the node page and in the calendar.

---

## 7. Creating servers at a cloud provider

**Port first (B0):** public's `cloud-servers` (`ServerDriver`, AWS + DO, grants, tags, approval, user-data,
`joinTokenExpiresAt`).

**Then add one driver per provider:**

| Provider | Account | Write-access check (shown before Create is offered) | Network created | Teardown |
|---|---|---|---|---|
| DigitalOcean | exists | scoped-token checks (public `do-grant.ts`); writes proven by the first approved create — DO has no dry run | cloud firewall, tag | droplet + firewall |
| AWS | exists | `RunInstances` with `DryRun` (public `aws-grant.ts`) | security group in the default VPC | instance + SG |
| Linode | exists | token scopes: `linodes:read_write`, `firewall:read_write`. **There is no introspection endpoint** for the calling token (`/profile/tokens` lists every token without saying which one is calling), so writes stay `unknown` until the first create | cloud firewall | linode + firewall |
| Hetzner | **new provider** (read driver too: ping + list) | tokens are read or read-write with no introspection → `unknown` until first create; a 403 then becomes `denied` with "create a Read & Write token" | firewall | server + firewall |
| Vultr | **new provider** (read driver too) | API keys are all-or-nothing; check is the key works + the API IP allow-list includes the plane's egress (named when not) | firewall group | instance + firewall group |
| Azure | exists | `GET …/providers/Microsoft.Authorization/permissions` on the **subscription** (a resource group per server needs subscription scope) → the 16 actions in `azure-api.ts`, matched with Azure's wildcard + `notActions` rules | resource group (ours) + VNet + subnet + public IP + NIC + NSG, as one ARM template deployment | **delete the resource group we created**, only if tagged ours |
| GCP | exists | `projects.testIamPermissions` for the 17 permissions in `gcp-api.ts` (create, delete, firewalls, subnetworks, image use) | firewall rules on a network tag only this server carries (one for 80/443, one for 22) | instance + rules |

The capability result is cached like Cloudflare's probes (`ok · denied · unknown` + the permission to grant).
- **denied**: Create is hidden and the missing permission is named.
- **unknown**: Create is offered, with "this will be confirmed on the first create".

**The flow:**
1. Pick an account, then region, then size. Sizes and prices come from the provider API. For AWS, Azure and GCP,
   the Compare & plan catalogue sits beside it as a list price.
2. Image is Ubuntu 24.04.
3. SSH access: **off by default**, or from my IP, with my key. Root password is locked.
4. Stack preset: none · nginx + PHP 8.3 · nginx + Node 22 · Caddy · Traefik, plus hardening checked by default.
5. **Approval.** The server is created on approval (a second admin, the public N2 precedent). A workspace setting
   can drop that to "any admin". Every create and teardown is audited.

**What creation does:**
- The cloud-init user-data is the agent install with:
  - a **per-server join token with a 1-hour TTL**;
  - `--allow-web --allow-harden --allow-backup` per the preset.
- When the node first heartbeats, an onboarding job applies the preset: hardening, then packages, then the web
  server.
- Progress is shown live on the server row.

**Safety:**
- Everything we create is tagged `ibrahim:managed` + `ibrahim:workspace:<id>`.
- Teardown (dual control + type the name) re-reads the resource and **deletes only when both tags are present**.
- For Azure, we only ever delete a resource group we created.

---

## 7A. B0 port inventory (public → private) — built 2026-11-20

**Where the build differs from the table below:**
- `db/scoped.ts` was **ported as-is** instead of rewriting each `forWorkspace` call by hand. A
  hand rewrite risks silently dropping a workspace filter, and porting it keeps the forward
  sync a no-op. It is new in private and used only by the ported files.
- **The Caddy "re-reload after restore" is not a bug.** A failed `caddy reload` leaves Caddy
  running its previous config, so restoring the file is enough. Dropped.
- `infra-onboarding.test.ts` was **rewritten**: public's version tests the `/install` installer
  and readiness, which were not ported. The new one covers:
  - expiry refusal;
  - single use;
  - `publicAddress`;
  - onboarding grants plus the default target;
  - rotate clearing expiry.

  Plus `cloud-servers-approval.test.ts` for the solo rule through the real `reject` route.
- **`registerAgent` now consumes the join token in ONE conditional UPDATE** (public's version).
  Private's select-then-update let two agents racing on one token both enroll.
- **Private's heartbeat `host` schema had been silently stripping** `diskFreeGb`, `docker` and
  `caddy` (agent ≥ 2.7.0). They are kept now, along with the 2.10 distro fields.
  `packageManager` is a bounded string, not an enum, so a newer agent's value can never fail a
  heartbeat.
- **The UI is mounted on `/apps/[id]/cloud`** (`components/cloud/AppServers.tsx`) with a size
  picker, since there is no Capacity Report to pick from.
- **The solo-approval rule applies to cloud servers only** (decided 2026-11-19).
  `lib/approvals.ts` has no other caller; agent deploy-script approvals keep "always somebody
  else".

Tests:
- `cloud-servers` · `cloud-servers-do` · `cloud-servers-approval` · `infra-onboarding`: **41 passing**.
- Existing infra suites: unchanged. The 3 failures in `infra-files` and `deployments-agent`
  fail identically on the untouched baseline (MinIO down; a stale deploy-script expectation).
- Agent: `go test ./...` and cross-vet for linux/windows pass.

Rule for the port: **keep the shapes identical to public** (table columns, route paths, driver interface), so the
next forward sync is close to a no-op. Only public-only *dependencies* are rewritten.

| Public file | Lines | Port | Change on the way in |
|---|---|---|---|
| `cloud-servers/driver.ts` · `aws-ec2.ts` · `aws-grant.ts` · `do-api.ts` · `do-grant.ts` · `preflight.ts` | ~1,400 | as-is | none expected |
| `cloud-servers/service.ts` · `routes.ts` | ~860 | as-is | `forWorkspace(...)` → private's raw `db` + workspace filter · `assertQuota` dropped (private has no quotas; public keeps it at sync) · `reportId` / `capacityReports` dropped from routes (column kept, always null) · `userDataFor` points at the agent installer `/agent/install.sh --url … --join-token …` instead of public's `/install` server installer |
| `capacity/prices.ts` · `equivalence.ts` | 336 | as-is | static list-price catalogue + "which clouds are provisionable" table; the private Vantage catalogue is NOT a substitute (no DigitalOcean) |
| `lib/approvals.ts` | 50 | as-is | brings the **solo-workspace approval rule** with it — see open question |
| `infra/onboarding.ts` + migration columns `join_token_expires_at` · `onboarding` · `public_address` | 159 | adapted | `completeOnboarding` keeps "grant actions + make deploy target"; the action list drops `caddy-site` until W1 |
| `infra/protocol.ts` | — | merge | add `caddy-site` · `caddy-certs` (`caddy-certs` always allowed) · `run-script.stream`; private keeps `docker-prune` · `docker-log-config` |
| `infra/command-output.ts` | 134 | as-is | streamed `run-script` output (agent ≥ 2.8.0) — onboarding progress uses it |
| migrations | — | renumber | public `0092` (node columns) + `0097` (`cloud_servers`) → private `0103_cloud_servers.sql`; public `0098` (`cost_actions`, Optimize) **not ported** |
| tests `cloud-servers.test.ts` · `cloud-servers-do.test.ts` · `infra-onboarding.test.ts` | — | port | must pass against the local test DB |
| frontend `components/capacity/CloudServers.tsx` · `hooks/api/useCloudServers.ts` · `lib/api/endpoints/cloud-servers.ts` | — | port | rehomed under `components/cloud/` and mounted on `/cloud`, since private has no Capacity page |

**Not ported** (public product features, not hosting):
- `install-script.ts` — the Docker + Caddy server installer. Its job is taken by H1 + W1 through typed actions.
- `host-routing.ts` · `host-container.ts` — app domains on a host. Replaced by the generalized `ibrahim-agent upstream`
  helper in W4, so they are not built twice.
- `cost_actions` / Optimize.

Agent side of B0 (2.10.0-go, built):
- reports `distro`, `distroVersion`, `distroFamily` and `packageManager` in `HostReport`
  (`host_pkg_test.go`);
- the committed join tokens are removed from `README.md`.

---

## 7B. H1 — inspect + harden (built 2026-12-03)

**What shipped**
- Agent `2.11.0-go`: `host-inspect` and `host-harden` (`agent-go/host_harden.go`), the `--allow-harden` flag
  (`IBRAHIM_ALLOW_HARDEN=1`, baked into the service args like `--allow-script`), and the capabilities `host.inspect`
  (any Linux agent) and `host.harden` (only with the flag).
- Plane: `infra/host.ts` with four routes, no migration.

  | Route | Role | Does |
  |---|---|---|
  | `GET /infra/nodes/:id/host/support` | viewer | What may be offered, and why not (`agent_too_old` · `offline` · `harden_not_enabled` · `unsupported_os` · `os_not_reported` · `policy`). Reads the stored heartbeat; sends nothing. |
  | `GET /infra/nodes/:id/host/inspect` | viewer | Issues `host-inspect`, waits ≤ 45 s, returns the report plus one finding per item. Cached 30 s in Redis; `?refresh=1` bypasses it. |
  | `POST /infra/nodes/:id/host/harden` | **admin** | Issues `host-harden` and answers 202 with the command id at once, because installs take minutes. |
  | `GET /infra/nodes/:id/host/harden/:commandId` | viewer | The run's state and its per-item report, or the agent's own words when it refused. |

- `host-harden` is issued **only** by that admin route. `issueCommand` refuses it from anywhere else
  (`host_harden_via_security`), the same way `agent-upgrade` is reserved for rollouts. So a workflow or
  remediation picker can never name it.
- Frontend: node → **Security** (`components/infra/HostSecurity.tsx`), and a Linux-only "Host hardening" checkbox
  in the install wizard.

**Where the build differs from §2**
- **No `.ibrahim.bak` files.** Every change goes into a drop-in of Ibrahim's own; no distro file is edited.
  Rollback puts the previous content of *our* drop-in back, or deletes it. UFW, which has no file of ours, is
  turned off again if it was off before the run.
- The drop-ins:

  | Item | File | Why that name |
  |---|---|---|
  | `ssh-no-root-password` | `/etc/ssh/sshd_config.d/01-ibrahim-root-login.conf` (`PermitRootLogin prohibit-password`) | sshd keeps the **first** value it reads, so it sorts before `50-cloud-init.conf` |
  | `ssh-keys-only` | `/etc/ssh/sshd_config.d/01-ibrahim-keys-only.conf` (`PasswordAuthentication no`, `KbdInteractiveAuthentication no`) | same |
  | `fail2ban` | `/etc/fail2ban/jail.d/zz-ibrahim-sshd.local` (`backend = systemd`; also installs `python3-systemd`, since a minimal Debian 12 has no `auth.log`) | later files override, so it sorts after `defaults-debian.conf` |
  | `unattended` | `/etc/apt/apt.conf.d/52ibrahim-auto-upgrades` | apt keeps the **last** value, so it sorts after `20auto-upgrades` |

- **sshd changes are proven, not assumed.**
  - The agent runs `sshd -t`, then reads `sshd -T`. If an earlier line or a `Match` block still wins, the drop-in
    is removed and the item reports `failed`, with that reason.
  - The ssh items are `skipped` when `sshd_config` does not `Include /etc/ssh/sshd_config.d/*.conf`.
  - The unattended item is likewise checked through `apt-config` and removed when a later file overrides it.
- **Lockout guards, as built.**
  - UFW allows the live sshd port(s), 80/443 when a web server listens or is installed, and any `extraPorts`
    **before** `default deny incoming`.
  - UFW is `skipped` when the sshd port cannot be read.
  - `ssh-keys-only` is `skipped` while no login user (uid 0 or ≥ 1000 with a real shell) has a non-comment line in
    the `AuthorizedKeysFile` paths sshd reports. root's key does not count when `PermitRootLogin no`.
- The run report adds a note when Docker is present: ports a container publishes bypass UFW.
- **UI.**
  - "Apply recommended" never includes `ssh-keys-only`: it changes how people log in, so it is chosen on its own.
  - `ssh-keys-only` and `ufw` need the node name typed back.
  - The Security page is always in the node's sidebar. When the agent cannot do it, the page says why instead of
    disappearing, so nobody has to guess where the feature is.
- A `harden_not_enabled` node is told to re-run `sudo ibrahim-agent install --url … --allow-harden`. An enrolled
  host keeps its state file, so no join token is needed. The command rewrites the service args, so the page says to
  repeat any other `--allow-*` flags.

**Tests**
- Agent (`host_harden_test.go`):
  - parsers for `ufw status`, `fail2ban-client status`, `sshd -T` and `/proc/net/tcp`;
  - login users and keys;
  - refusing a foreign file, and restore;
  - keys-only refused without a key, restored when sshd still reads `yes`, restored when `sshd -t` fails;
  - UFW allows every port before the deny, skips when the SSH port is unknown, and turns off again on failure;
  - the agent refuses without `--allow-harden`.

  `go test ./...` passes on macOS, and `vet` passes for linux/windows. The two Linux-only cases (`supportedOS`,
  capabilities) skip on macOS: they were compiled for Linux but **not executed** (no Docker available).
- Plane: `test/host-security.test.ts`, 13 passing.
  - Pure: findings and support.
  - Routes: the generic route refuses; opt-in is named; inspect round-trips and is cached; harden is admin-only and
    policy-gated with per-item results; a refusal comes back as the error.
- Existing infra suites: 67 passing.
- **Not run against a real Ubuntu/Debian VM yet.** Per §10 it is not "live" until it has been.

---

## 7C. W1 + W2 — nginx, the catalog, PHP sites (built 2026-12-03)

**What shipped**
- **Agent `2.12.0-go`.**
  - `host-package` (`agent-go/catalog.go`), `web-site`, `web-server` and `web-status` (`agent-go/web_nginx.go`).
  - The `--allow-web` flag (`IBRAHIM_ALLOW_WEB=1`).
  - Capabilities `web.status` (any Linux agent), plus `host.packages`, `web.nginx` and `web.php` (with the flag).
- **Plane.** `infra/host-web.ts` and migration `0106_host_web` (`host_web` + `host_sites`).
  - The basic-auth password is hashed on the plane as SHA-512-crypt `$6$` (`lib/sha512-crypt.ts`). glibc's
    `crypt()` checks that format, so nginx needs no module. It is verified against the spec vector and against
    `openssl passwd -6`.

  | Route | Role | Does |
  |---|---|---|
  | `GET /infra/nodes/:id/web` | viewer | Support, the stored sites and the catalog. Database only. |
  | `GET /infra/nodes/:id/web/status` | viewer | Issues `web-status`, cached 20 s; `?refresh=1` bypasses it. Returns nginx version, running state and config test; managed sites; server blocks Ibrahim did not write; PHP versions and pools; the catalog with installed versions. |
  | `POST /infra/nodes/:id/web/packages` | editor (remove: **admin**) | One catalog id. Answers 202; the result is at `GET …/host/runs/:commandId`. |
  | `POST / PATCH / DELETE …/web/sites[/:siteId]` and `POST …/sites/:siteId/apply` | editor | Apply on the host first, then write the row. |
  | `POST …/web/server` | editor | `{op: reload \| restart}` |

- **Frontend.** Node → **Host → Web** (`components/infra/NodeWeb.tsx`: server card, sites, add/edit sheet,
  typed-name delete, the "not managed by Ibrahim" list) and **Host → Software** (`NodeSoftware.tsx`).
  The install wizard has a Linux-only "Web hosting" checkbox.

**The catalog**

| Id | Source | Secure defaults |
|---|---|---|
| `nginx` | distro apt | `ibrahim-00-defaults.conf`: `server_tokens off` (left out when `nginx.conf` already sets it, since nginx refuses a duplicate) and the `$ibrahim_connection_upgrade` map. Refused while apache2, httpd, caddy, traefik or lighttpd runs, or while something else holds 80/443 (`port_owner_exists`). |
| `php@8.1`–`php@8.4` | Ubuntu: `ppa:ondrej/php`, key `14AA40EC0831756756D7F66C4F4EA0AAE5267A6C`. Debian: `packages.sury.org/php`, key `15058500A0235D97F5D10063B188E2B695BD4743` | FPM plus 14 common extensions; `90-ibrahim.ini` sets `expose_php` and `allow_url_include` off |
| `composer` | distro apt | — |

- **Pinned key check.** The key file is downloaded, `gpg --show-keys --with-colons` must report exactly ONE
  primary fingerprint (subkeys do not count), and it must equal the pin. The keyring is written to
  `/etc/apt/keyrings/ibrahim-<repo>.gpg` and referenced with `signed-by=`, so it can vouch for that repository
  only.
- **Both fingerprints are from memory and must be checked on the first real install.** A wrong pin fails closed
  and names both fingerprints; it never installs.
- Remove uses `apt-get remove`, not purge. It is refused while an Ibrahim site still uses nginx or that PHP
  version.

**Sites**
- `static` / `php` default to `/srv/www/<name>`. The root must sit under `/srv/www` or `/var/www`; the plane and
  the agent both check.
- `proxy` → `127.0.0.1:<port>`, with WebSocket upgrade.
- `redirect` → 301 / 302 / 307 / 308, with optional `keepPath`.
- **php.** One FPM pool per site (`/etc/php/<v>/fpm/pool.d/ibrahim-<name>.conf`, `pm = ondemand`) running as
  its own system user `web-<name>`.
  - `open_basedir` covers the site root, its own session directory and `/tmp`.
  - The socket is owned by www-data, mode 0660.
  - Presets: `laravel` serves `public/` with `try_files … /index.php?$query_string`; `wordpress` adds
    `/index.php?$args` and denies `xmlrpc.php` and PHP under `uploads/`.
  - A PHP site name is at most 28 characters, because useradd allows 32 for `web-<name>`.
  - Changing the version moves the pool and reloads both FPMs.
- **Every site** gets its own access and error logs, `client_max_body_size`, security headers (on by default),
  optional basic auth, a deny on dotfiles, and an `/.well-known/acme-challenge/` location already pointing at
  `/var/lib/ibrahim/acme`, ready for T1.
- **Write order and rollback.** Pool → `php-fpm<v> -t` → reload FPM → site file → `nginx -t` → reload nginx.
  Any failure restores every file the command wrote and reloads again.
- **Hostnames.** A hostname that any other server block serves is refused (`host_in_use`): an Ibrahim site by
  name, or a file Ibrahim did not write, read from `nginx -T`. Ibrahim never takes over somebody else's vhost.
- **Removing a site** drops its nginx file, pool and htpasswd, and keeps its files and Linux user.
- **The row follows the host.**
  - A create the agent refused stores nothing.
  - An edit it refused leaves the row as it was, with `last_error` set.
  - No answer within 60 s stores the change as `unknown`: the command is still queued, and the UI offers
    "Apply again".
  - `inSync` compares the hash of what the row would send now against what was last applied.

**Deferred on purpose**
- **No HTTPS yet.** Sites listen on 80 only; T1 adds lego and `forceHttps`.
- No `upstream: {app}` (W4, with the `ibrahim-agent upstream` helper).
- No `host_processes` table (W4).
- No per-site rate limit: it needs an http-level zone per site.
- No curated global settings beyond the defaults file. Of `web-server`, only `reload`, `restart` and
  `defaults` exist.
- www ↔ apex is done with a `redirect` site.

**Tests**
- **Agent** (`web_nginx_test.go`, 19 tests), run against real files in a temp dir and a fake `nginx -T` built
  from them:
  - input refusals (root outside the web roots, traversal, `;` in a redirect, PHP name length, plaintext
    instead of a hash);
  - rendering of each kind and preset, and pool isolation;
  - write → validate → reload; restore on an `nginx -t` failure; a refused pool is removed;
  - PHP version move; hostname conflicts (managed and foreign);
  - htpasswd on and off; remove keeps files and refuses foreign files;
  - the duplicate `server_tokens` check; primary-fingerprint parsing; remove refused while in use.
- **Plane:** `test/host-web.test.ts`, 11 passing. Earlier suites still pass: host-security 13, infra-commands,
  infra, onboarding (48 together).
- **Not opened in a browser and not run on a real VM.** Per §10, nothing here is "live" until it has run against
  a real Ubuntu/Debian host — including the two pinned fingerprints.

---

## 7D. T1 + W3 + W4 — certificates, four servers, processes and snippets (built 2026-12-03)

**What shipped**
- **Agent `2.13.0-go`.**
  - T1: `agent-go/tls.go` — certificates for nginx and Apache issued by the agent over HTTP-01, through the
    `/.well-known/acme-challenge/` location every site already had. A renew loop runs every 12 h and renews 30 days
    before expiry, then reloads the server.
  - W3: `agent-go/web_backends.go` (one `webBackend` per server: site path, renderer, config test, reload,
    vhost listing, version, own-ACME reader) and `web_site.go` (the one write path all four share). Traefik's
    installer is `traefik.go`.
  - W4: `agent-go/processes.go` — `host-process`, `host-process-control` (start · stop · restart · remove · log),
    `web-snippet`, and the `ibrahim-agent upstream <app> <port>` subcommand.
  - Catalog: + `apache`, `caddy`, `traefik`, `node@20/22/24`, `java@17/21`.
  - Capabilities with `--allow-web`: `web.apache`, `web.caddy`, `web.traefik`, `tls.acme`, `host.process`,
    `web.snippet` (beside W1's).
- **Plane.** No new routes file for T1/W3: `infra/host-web.ts` grew; `infra/cert-verdict.ts` and
  `infra/host-processes.ts` are new. Migration `0107_host_processes` (`host_processes` + four `snippet*` columns on
  `host_sites`).

  | Route | Role | Does |
  |---|---|---|
  | `POST …/web/server` `{op: renew}` | editor | Runs the agent's renew pass now (waits ≤ 300 s). |
  | `PUT …/web/sites/:siteId/snippet` | editor | Saves the directive text. Nothing is sent. |
  | `POST …/web/sites/:siteId/snippet/approve` `{hash}` | **admin, not the author** | Approving is what sends `web-snippet`, pinned to the hash the approver saw. |
  | `GET / POST …/web/processes`, `PATCH / DELETE …/:pid` | viewer / editor | Saving a process sends nothing. Delete stops and removes the unit. |
  | `POST …/web/processes/:pid/approve` `{hash}` | **admin, not the author** | Sends `host-process`. |
  | `POST …/web/processes/:pid/apply` · `…/control` | editor | Re-send an approved process; start · stop · restart · log. Runs nothing new, so not dual control. |

- **Frontend.** `NodeWeb.tsx` gained the HTTPS block in the site sheet, a certificate line per hostname, "Renew
  now", and the custom-directives dialog (nginx/Apache only). `NodeProcesses.tsx` is node → **Processes**.
  `NodeSoftware.tsx` lists the new catalog entries.

**T1: where the build differs from §5**
- **`golang.org/x/crypto/acme` instead of lego.** lego pulled 28 module upgrades into the binary, OpenTelemetry SDK
  1.32 → 1.43 and grpc among them, under the collector pinned at v0.115.0. `x/crypto` is already in the build. The
  cost is ~300 lines of client in `tls.go`. linux-amd64 is 65.6 MB, under the 80 MB gate.
- **One certificate per site**, all its hostnames as SANs, in `/etc/ibrahim/certs/<site>/` beside a `meta.json`:
  expiry, issuer, last attempt, the CA's problem type and its words. The plane reads that file.
- **Self-check first.** Before asking the CA, the agent writes a token into the webroot and fetches it over
  `http://<host>/…` itself. A failure here is `errorType: local` and never spends a Let's Encrypt attempt.
- **A certificate failure does not undo the site.** The site keeps serving HTTP, and the result names why HTTPS is
  not on yet. `forceHttps` without `enabled` is refused on both sides.
- **The verdict** (`cert-verdict.ts`) is one per hostname and the same for all four servers. A valid certificate
  wins over an old error. DNS is read on the plane next, because "the CA could not connect" is nearly always "the
  name points elsewhere". Then the CA's problem type. States:
  `ok · expiring · issuing · dns_missing · dns_elsewhere · cloudflare_proxied · port_80 · caa · rate_limited ·
  challenge_failed · failed`. An unknown DNS answer is not "no record".
- `HOST_ACME_CA` (`letsencrypt` | `letsencrypt-staging`) is read at send time, so a site written before T1 hashes
  as it did. A TLS apply waits 150 s, not 60.

**W3: four servers behind one shape**
- **One server per host** (`detectBackend`). Caddy and Traefik count only when the catalog installed them, because
  the catalog writes their main config.
- **Apache**: `sites-available/ibrahim-<name>.conf` + the `sites-enabled` link (both rolled back together),
  `apachectl configtest`, event MPM with `proxy_fcgi`, `rewrite`, `headers`, `ssl`, `ServerTokens Prod`. Uses the
  agent's certificates.
- **Caddy**: `/etc/caddy/sites/ibrahim-<name>.caddy`, `caddy validate`. Ibrahim writes the main `Caddyfile` only
  when it is ours or still the catalog's placeholder; a Caddyfile somebody else wrote must `import` the sites
  directory itself, and the refusal says how. Caddy's own ACME, read for status.
- **Traefik**: the pinned release binary (`v3.8.0`, SHA-256 per arch) as its own user with only
  `CAP_NET_BIND_SERVICE`. Ibrahim writes the static config: `:80`/`:443`, the file provider on
  `/etc/traefik/dynamic`, Let's Encrypt over HTTP-01, and the API on `127.0.0.1:8080` only. With no config test,
  the agent writes the file, then asks `/api/rawdata` whether our router loaded, and restores on no. Certificate
  status is read from `/var/lib/traefik/acme.json`.
- **Refused by name** (`unsupported_on_server`): PHP and static sites on Traefik; basic auth on Caddy and Traefik,
  which do not read the `$6$` hash Ibrahim stores.
- **Not built:**
  - switching servers (W5);
  - folding the older `caddy-site` / `caddy-certs` actions into `web-site`. The plan asked for it; they still exist
    unchanged beside it.

**W4: processes, snippets, the upstream helper**
- **Processes** are a systemd unit `ibrahim-proc-<name>.service`:
  - runs as `web-<name>` by default and **never as root**;
  - `NoNewPrivileges` and `ProtectSystem=full`;
  - its `cwd` sits under `/srv/www`, `/var/www` or `/srv/ibrahim`.

  The agent waits 3 s after start. A unit that does not stay up comes back as a failure with its last journal
  lines.
- **The approval hash covers env VALUES, not just keys** (the plan said keys). A value like
  `NODE_OPTIONS=--require /tmp/x.js` is code. Values are stored in the clear, and the UI says they are not for
  secrets.
- **Both free-text actions are in `ALWAYS_DUAL_ACTIONS`.** `issueCommand` refuses them from the generic command
  route, so only the approve routes send them. Any edit leaves the old approval stored but not matching.
- **Snippets**: `/etc/ibrahim/snippets/<server>/<site>/*.conf`, included at one fixed point inside the server block
  (nginx `include`, Apache `IncludeOptional`). A failed config test restores the site and returns the server's own
  error lines. nginx and Apache only.
- **Upstream helper.** A `proxy` site with `spec.app` gets a placeholder include that answers 503 "not deployed
  yet", so the config is valid before the first deploy:
  - nginx · Apache · Caddy: `/srv/ibrahim/apps/<app>/upstream.<server>`;
  - Traefik: `ibrahim-app-<app>.yml` in its dynamic directory.

  `ibrahim-agent upstream <app> <port>` rewrites that include in the host server's dialect, then tests and reloads.
  It keeps the previous port when the server refuses.
- **The script recipes call it** (`applications/recipes.ts` → `upstreamTail`). It runs after the process starts,
  and only when that placeholder exists. A host with no such site, no agent or no web server deploys exactly as
  before.
  - The app name is the environment's projected slug (`<slug>-<slot>` outside production), so a site names the
    environment it fronts.
  - Recipe scripts generated before this no longer match the generator byte for byte. `reconcileRuntimeConfig`
    therefore leaves them alone, which is its rule for anything it cannot prove it wrote.
- **Node and Java** come from NodeSource and Adoptium Temurin, each behind a pinned primary fingerprint. Node is
  one major per host; several Java versions can sit side by side.

**Pinned values to check on the first real install.** All were written from memory, and each fails closed with
both values named:
- Caddy: `65760C51…EA34`
- NodeSource: `6F71F525…E0B4`
- Adoptium: `3B04D753…F04B`
- Traefik `v3.8.0`: the two SHA-256s
- PHP: the two fingerprints from §7C

**Tests**
- **Agent** (`web_more_test.go`, 16 tests, beside W1's 19):
  - certificate issued then served on 443;
  - a failure keeps HTTP and names the problem, and the self-check fails before the CA is asked;
  - ACME problem types; renewal of due certificates; `forceHttps` needs TLS;
  - one backend per host; Apache enable + rollback, and an Apache redirect keeps the challenge;
  - Caddy main + sites; Traefik verify and refusals;
  - process unit files; snippet applied and restored; the upstream helper;
  - Node one-per-host; pins are full fingerprints.

  `go test ./...` passes on macOS. `vet` passes for linux and windows, and the linux test binary compiles. It was
  **not executed** on Linux (no Docker available).
- **Plane:**
  - `test/host-web-t1w4.test.ts`, 13 passing: verdict ordering; TLS sent with the configured CA; forceHttps
    refused; one verdict per hostname; snippets and processes refused from the generic route, sent only on another
    admin's approval, and an edit stops the approval matching; a process that dies is reported with its log;
    control without a second approver.
  - `test/applications-runtime.test.ts` covers the upstream tail.
  - `test/host-web.test.ts` was fixed to look up its site by node too. It had matched a `shop` row left by another
    run or suite, which made two tests fail intermittently.
  - Host + applications suites together: 408 passing. One failure in `deployments-agent` (the stale `{version}`
    expectation) fails identically on the baseline.
- **Not opened in a browser, not run on a VM, and no certificate issued from real Let's Encrypt.** Per §10, none of
  it is "live" yet.

---

## 7E. BK — backups (built 2026-12-04)

**Agent `2.14.0-go`** (`agent-go/backup.go`): `host-backup` and `host-restore`, behind `--allow-backup` /
`IBRAHIM_ALLOW_BACKUP=1` (capability `host.backup`). Linux only.
- A dump (`mysqldump --single-transaction`, `pg_dump -Fc`, or `tar` of paths under a site root) is piped through
  gzip, and through **age** when the policy names a public key, then uploaded in parts to presigned URLs. When the
  first URLs run out, the agent asks the plane for more (`POST /infra/agent/backups/:runId/parts`, agent-authenticated).
  The size is never known up front.
- A restore downloads the run with a sha256 check. A database restore goes into the named database. A file restore
  goes into `<root>.restore-<runId8>`. Swapping it in is a separate command.

**Plane** (`src/modules/backups/`, migration `0108`: `backup_destinations` · `backup_policies` · `backup_runs` ·
`backup_restores`):
- **Destinations** are S3-compatible (S3 · R2 · Wasabi · MinIO). The key lives in the vault under owner type
  `backup_destination`. Test writes, reads and deletes a probe object and reports each step. Admin only.
- **Policies**: node · kind · target · cron · keep N / keep D days · optional age recipient. The backup tick opens
  the multipart upload with the **customer's** key, issues `host-backup` (actor `schedule`, so the kill switch
  applies), and later completes the upload from the command's result row. A run survives an API restart.
- **A run nobody answered** is `failed` once its deadline passes. It is never left `running`.
- **Retention** deletes only objects this policy wrote, matched against its own run rows. The newest successful
  run is always kept.
- **Restore**: a database restore is a request that a **second admin** approves by typing the database name back.
  A file restore lands beside the live files, and "Swap in" is its own typed confirmation. Downloads are a
  presigned GET.
- **Alerting**: a `backup` alert condition (`last_success_age` · `failed_runs`, per node or per policy). A policy
  that never succeeded counts its age from when it was made, so "never started" alerts too.

**UI**: `/infrastructure/nodes/[id]/backups` (policies · runs · restores · "Alert on this policy") and
`/settings` → Backups (destinations).

**Not done**: the calendar entry for runs (§6 "and in the calendar") was skipped. Google Drive destinations stay in W5.
Tests: `test/host-backups.test.ts` · `agent-go/backup_test.go`.

---

## 7F. C1 – C3 — creating servers (built 2026-12-04)

**One seam.** `cloud-servers/driver.ts` has one `ServerDriver` per cloud: AWS, DigitalOcean, Linode, Hetzner,
Vultr, Google Cloud and Azure. The equivalence table marks all seven `vm` entries provisionable, and `driverFor`
still refuses anything it does not mark. Everything shared stays in `service.ts`: the request, approval,
onboarding node, audit, teardown, refresh and orphan check.

**C1 — the wizard and the preset** (migration `0109`: `cloud_servers.setup` jsonb):
- `CreateServerWizard` asks four questions:
  - **Where**: the account, with its capability (`ok · denied · unknown`) and the permission to grant.
  - **Size**: the region, plus sizes with prices and live availability.
  - **Setup**: SSH off, or from one block (prefilled from "my IP"; at least /24 for IPv4, /48 for IPv6), an
    optional public key, the stack preset and hardening.
  - **Review**.
- The wizard opens from `/infrastructure` (the panel and Add data) and from an account on `/cloud`.
- **Capability**: `GET /cloud-servers/accounts/:id/capability` is cached in Redis for 600 s. A new Test clears it.
- **User-data** always runs `passwd -l root` and installs the agent with:
  - a join token that lasts 1 hour;
  - `--allow-backup`, plus `--allow-web` when a preset is chosen and `--allow-harden` when hardening is checked.
- **Setup steps** live on `infra_nodes.onboarding.setup` and are advanced by `tickServerSetup` (queue
  `server-setup-ticks`, every 20 s). The order is enroll → capabilities → harden → packages. It issues `host-harden`
  through its host route and `host-package` as the approving admin. A failed step marks the steps after it `not_run`.
- **Standalone servers**: a server need not belong to an app. With no application or environment, it needs a name.
- **Teardown**: type the server's name back.

**C2 — token clouds** (`token-cloud.ts` is the shared seam; each cloud is one `*-api.ts`):
- **Connecting**: `POST /cloud-servers/token/:cloud/accounts` takes a token, a region and an acknowledgement of
  what the token can reach. It writes `config.provisioning = 'true'`. `GET /cloud-servers/token-clouds` returns what
  each connect form shows.
- **Write access**: none of the three can prove write access without making something, so a passing Test is
  `unknown` until the first create. A failed read is `denied`, with what to fix.
  - **Linode**: shared-CPU Linodes from the catalog.
    - User-data runs through the **Metadata service**, which not every region has. Preflight refuses a region
      without Metadata or Cloud Firewall.
    - The firewall's default is DROP, and the Linode is created into it.
    - Tags are capped at 50 characters, so the value marks are short: `ibr:ws:<id>`, `ibr:srv:<id>`, and so on.
      Only `ibrahim:managed` keeps its long form.
    - Regions with regional pricing (Jakarta, São Paulo) are not offered, because the catalog's single price would
      be wrong there.
  - **Hetzner**: key/value labels `ibrahim/managed` and `ibrahim/workspace`.
    - The firewall is applied at create.
    - A 403 is reported as "the token is read-only: create a Read & Write token".
    - **Prices are EUR per location**. The size list shows Hetzner's own gross price and never converts it, so
      `monthlyUsd` is null.
  - **Vultr**: a firewall group has no tags, so its description carries the marks, and a delete reads them first.
    A group still attached to an instance is retried on the next refresh.
    - A 401 with "Unauthorized IP address" is reported as the API key's Access Control missing the plane's
      outbound address.
- **Read drivers**: Hetzner and Vultr are new `cloud_accounts` providers on `/cloud`. They answer ping and list
  servers + firewalls. `getCost` refuses by name (`billing_scope_missing`).
- **Prices**: Linode and Vultr were added to the dated catalog (`2025-06-01`, five sizes each).

**C3 — Google Cloud and Azure.** Both clouds are **asked**, so their capability is `ok` or `denied`, never `unknown`.
Neither is in the dated price catalog, so sizes say to compare in Compare & plan.
- **GCP**: a service-account key (`POST /cloud-servers/gcp/accounts`), with a cloud-platform token minted
  server-side.
  - `region` is a zone. The server needs the project's `default` network; Ibrahim does not create networks.
  - Two firewall rules target a tag only this server carries: one for 80/443 and one for 22 from the named block.
    Both carry the managed mark in their description.
  - Next, the instance `ibr-<server id>` is created with labels and cloud-init `user-data`. It is not
    `startup-script`, which would re-run the install on every boot.
  - Operations are polled. An errored operation removes the rules again.
  - GCP's `TERMINATED` means stopped, not deleted.
  - Workload Identity Federation is not supported. Some organisations block keys by policy.
- **Azure**: a service principal (`POST /cloud-servers/azure/accounts`).
  - Each server is its own resource group, `ibrahim-<server id>`, tagged, with everything inside it built by one
    ARM template deployment. Port 22 is opened only from the named block.
  - The VM gets a throwaway RSA key, because Azure refuses a Linux VM with no credential. Password login is off.
  - The deployment runs on Azure's side. A failure there is read by refresh and written on the row
    (`ManagedInstance.failure`); it is not mistaken for "deleted outside Ibrahim".
  - Teardown deletes the group only if its name matches `ibrahim-<uuid>` and a fresh read shows both tags.

**Tests**:
- `test/cloud-servers-setup.test.ts` (C1, including the real-plane step runner)
- `test/cloud-servers-token-clouds.test.ts` (C2)
- `test/cloud-servers-key-clouds.test.ts` (C3)
- `test/cloud-servers-do.test.ts`

Every provider call is tested against a stubbed fetch only.

---

## 8. Data model (ibrahim-service; numbers from 0103, `0100` is already doubled)

| Migration | Tables / columns |
|---|---|
| B0 | `cloud_servers` (port), `infra_nodes.join_token_expires_at`, `cloud_account_provider` += `hetzner`, `vultr` |
| W1 (`0106`, built) | `host_web` (node_id PK, workspace_id, server, settings jsonb) · `host_sites` (id, workspace_id, node_id, name, hosts text[], kind, spec jsonb, **options jsonb**, tls jsonb, app_id null, applied_hash, status, last_error, applied_at). `host_processes` (+ approval hash) moved to W4 |
| W4 (`0107`, built) | `host_processes` (id, workspace_id, node_id, name, user, cwd, command, env jsonb, approval jsonb `{by, at, hash}`, applied_hash, status, last_error, applied_at; unique node + name) · `host_sites` += `snippet`, `snippet_by`, `snippet_approval`, `snippet_applied_hash` |
| BK (`0108`, built) | `backup_destinations` · `backup_policies` · `backup_runs` · `backup_restores` |
| C1 (`0109`, built) | `cloud_servers.setup` jsonb (preset · harden · ssh). `hetzner` / `vultr` needed no enum change — `cloud_accounts.provider` is text |

What is installed and hardening state are **not stored**. They are read from `host-inspect` and the heartbeat
(the node-capacity rule: absent means "not reported", never "none").

---

## 9. UI

**Node page** (`components/infra/NodeDetail.tsx`): new tabs, shown when the agent reports the capability.
- **Web**
  - Server card: which server, version, active, config test, reload/restart.
  - Curated global settings.
  - Sites table: domains, kind, runtime, TLS state + expiry, status. Add/edit site sheet.
  - "Not managed by Ibrahim" list (read-only).
  - Per-site access/error log tail.
- **Software**
  - Catalog grouped Web servers · Runtimes · Databases · Tools. Each shows installed version, Install / Remove.
  - What each install also does (e.g. "binds to localhost").
- **Security**
  - `host-inspect` findings as a checklist, each with Apply, plus "Apply recommended".
  - Live UFW rules (read).
- **Backups**
  - Policies, runs (size, duration, result), Restore, destination picker.

**Settings → Backup destinations**: CRUD + Test.

**Create a server:**
- `/infrastructure` → Connect gets a second path, **Create a new server**.
- `/cloud` → an account → **Create server** button, shown per capability.
- Both open the same wizard: `components/cloud/CreateServerWizard.tsx`.

**Install wizard** (`AgentInstallCommand.tsx`): add checkboxes for Host web management · Hardening · Backups.

All pages use the ops kit and `StatusPill` tones, and Select (not native).

---

## 10. Phases

Each phase is shippable on its own.

| Phase | Scope | Depends |
|---|---|---|
| **B0 — Converge** | Port public `cloud-servers` + caddy plane wiring + `joinTokenExpiresAt` into ibrahim-service; align both `protocol.ts` action sets; fix caddy re-reload after restore; agent reports distro + package manager | — |
| **H1 — Inspect + harden** ✅ built 2026-12-03 (§7B) | `host-inspect`, `host-harden` with lockout guards, `--allow-harden`, Security tab | B0 |
| **W1 — nginx + static/proxy sites** ✅ built 2026-12-03 (§7C) | catalog skeleton, `host-package` (nginx), `web-site`, `web-server`, `web-status`, Web tab, `host_sites` | H1 |
| **W2 — PHP** ✅ built 2026-12-03 (§7C) | php-fpm per-site pools + users, `php` kind with presets, composer | W1 |
| **T1 — TLS** ✅ built 2026-12-03 (§7D) | agent ACME HTTP-01 for nginx + Apache (x/crypto/acme, not lego); unified `certificateVerdict` | W1 |
| **W3 — Apache, Traefik, Caddy as panel servers** ✅ built 2026-12-03 (§7D) | three renderers + validators; folding Caddy's old actions into `web-site` not done | W1, T1 |
| **W4 — Node/Java + processes + snippets** ✅ built 2026-12-03 (§7D) | runtime catalog, `host-process`, `web-snippet` (dual control), `ibrahim-agent upstream` helper for app deploys | W2 |
| **BK — Backups** ✅ built 2026-12-04 (§7E) | destinations, policies, runs, restore, `backup` alert condition; calendar entry not done | W1 |
| **C1 — Create: DO + AWS** ✅ built 2026-12-04 (§7F) | ported drivers on the private line, wizard, onboarding job applying the preset | B0, H1, W1 |
| **C2 — Create: Linode, Hetzner, Vultr** ✅ built 2026-12-04 (§7F) | + Hetzner/Vultr as cloud accounts (read drivers) | C1 |
| **C3 — Create: GCP, Azure** ✅ built 2026-12-04 (§7F) | multi-resource create/teardown | C1 |
| **W5 — Later** | switch web server, WordPress installer + staging, Google Drive backups, DNS-01, RHEL family, assistant/MCP tools over sites | — |

Tests per phase:
- **Agent:** Go tests with the existing seams. The validate, reload and journal vars are package-level.
- **Plane:** a `test/host-*.test.ts` per module.
- **Real host:** nothing is called "live" until it has run against a real Ubuntu VM and real Let's Encrypt. That is
  the same bar the public §5.4 note sets for Caddy.

---

## 11. Refused on purpose

- **Free-text config through a non-dual-control action.** Typing nginx config is `web-snippet`, and approved.
- **Editing files without the marker**, including "adopting" an existing vhost by rewriting it.
- **Holding the customer's S3 key or DB passwords on the host.**
- **Holding the customer's age private key** anywhere.
- **Two web servers on 80/443 on one host.** Traefik + PHP is refused too; use nginx, Apache or Caddy for PHP.
- **Deleting a cloud resource** we cannot prove by tags that we created.
- **Installing anything outside the catalog** through `host-package`. `run-script` is still there, with its dual
  control, for anything else.
