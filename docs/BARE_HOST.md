# BARE_HOST.md — web hosting on your own servers, and creating them

Status: **B0 built 2026-11-20** (migration `0103` applied to the local test DB only, not Supabase); H1 onward not started. Not related to the Kubernetes module.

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

## 2. Agent (`agent-go`) — version 2.10.0-go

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

The plane gates on these flags plus `versionAtLeast('2.10.0')`.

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
| Linode | exists | token scopes: `linodes:read_write`, `firewall:read_write` — **verify the introspection endpoint** in the implementation; else `unknown` | cloud firewall | linode + firewall |
| Hetzner | **new provider** (read driver too: ping + list) | tokens are read or read-write with no introspection → `unknown` until first create; a 403 then becomes `denied` with "create a Read & Write token" | firewall | server + firewall |
| Vultr | **new provider** (read driver too) | API keys are all-or-nothing; check is the key works + the API IP allow-list includes the plane's egress (named when not) | firewall group | instance + firewall group |
| Azure | exists | `GET …/providers/Microsoft.Authorization/permissions` on the resource group → match `Microsoft.Compute/virtualMachines/write`, `Network/*/write` | resource group (ours) + VNet + subnet + public IP + NIC + NSG | **delete the resource group we created**, only if tagged ours |
| GCP | exists | `projects.testIamPermissions` for `compute.instances.create`, `compute.firewalls.create` | firewall rule on a network tag | instance + rule |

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

## 8. Data model (ibrahim-service; numbers from 0103, `0100` is already doubled)

| Migration | Tables / columns |
|---|---|
| B0 | `cloud_servers` (port), `infra_nodes.join_token_expires_at`, `cloud_account_provider` += `hetzner`, `vultr` |
| W1 | `host_web` (node_id PK, server, status, settings jsonb) · `host_sites` (id, workspace_id, node_id, name, hosts text[], kind, spec jsonb, tls jsonb, app_id null, applied_hash, status) · `host_processes` (+ approval hash) |
| BK | `backup_destinations` · `backup_policies` · `backup_runs` |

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
| **H1 — Inspect + harden** | `host-inspect`, `host-harden` with lockout guards, `--allow-harden`, Security tab | B0 |
| **W1 — nginx + static/proxy sites** | catalog skeleton, `host-package` (nginx), `web-site`, `web-server`, `web-status`, Web tab, `host_sites` | H1 |
| **W2 — PHP** | php-fpm per-site pools + users, `php` kind with presets, composer | W1 |
| **T1 — TLS** | lego HTTP-01 for nginx; unified `certificateVerdict` | W1 |
| **W3 — Apache, Traefik, Caddy as panel servers** | three renderers + validators; Caddy's existing actions folded into `web-site` | W1, T1 |
| **W4 — Node/Java + processes + snippets** | runtime catalog, `host-process`, `web-snippet` (dual control), `ibrahim-agent upstream` helper for app deploys | W2 |
| **BK — Backups** | destinations, policies, runs, restore, `backup` alert condition | W1 |
| **C1 — Create: DO + AWS** | ported drivers on the private line, wizard, onboarding job applying the preset | B0, H1, W1 |
| **C2 — Create: Linode, Hetzner, Vultr** | + Hetzner/Vultr as cloud accounts (read drivers) | C1 |
| **C3 — Create: GCP, Azure** | multi-resource create/teardown | C1 |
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
