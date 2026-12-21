# Connect apps — "Connect with X" instead of pasting a token

Status: **GitHub App built** (2026-12-16) — backend + Settings + `/apps/new`, see
§3.11. **Shared OAuth connect built, GitLab + Bitbucket on it** (2026-12-19) — see
§4.1. **Slack** (§4.2), **Jira Cloud** (§4.3) and **Notion** (§4.4) on the same engine
(2026-12-19), **ClickUp** (§4.5) and **Cloudflare** accounts (§4.6) too (2026-12-21), and **Connect AWS**
(§4.7, a CloudFormation role, not OAuth), then **DigitalOcean** accounts (§4.8). Every other provider is still research.

Today every integration asks the user to create a credential somewhere else and
paste it into Ibrahim. This document checks, integration by integration, which
providers support a direct sign-in / install flow, recommends what to build, and
designs the first one — **GitHub** — in enough detail to start.

Source of truth for what exists today:

| Where | What |
|---|---|
| `ibrahim-service/src/modules/auth/oidc.ts` | "Sign in with Google / GitHub" for **logging in**. GitHub asks `read:user user:email` only — it identifies a person and can read no repository. |
| `ibrahim-service/src/modules/pipelines/schemas.ts` → `createGitConnectionSchema` | Git connections. `authType: 'oauth' \| 'pat'` exists, but both mean "a token the user pasted". There is no redirect flow anywhere. |
| `ibrahim-service/src/modules/pipelines/providers.ts` | The git drivers (GitHub · GitLab · Bitbucket). GitHub lists `/user/repos` and creates a webhook **per repository** (`createWebhook` / `findWebhook` / `deleteWebhook`). |
| `ibrahim-service/src/modules/data-sources/registry.ts` | Every connector's credential shape. Google Drive deliberately uses a service-account key. |
| `ibrahim-service/src/modules/cloud-accounts/drivers.ts` | Cloud accounts: AWS keys, Azure client secret, GCP service-account JSON, token clouds. |
| `website/ibrahim/app/settings/page.tsx` → `CONNECTORS`, `GIT_PROVIDERS` · `components/cloud/shared.tsx` → `CLOUD_PROVIDERS` | The connect forms. |

---

## 1. Every integration, and what is possible

✅ = the provider offers a standard OAuth / install flow that can replace the token.
⚠️ = possible, with a real catch. ❌ = no such flow exists; the credential stays.

### Git (highest value — every application starts here)

| Integration | Possible? | Flow | Notes |
|---|---|---|---|
| **GitHub** | ✅ | **GitHub App** — Install, pick repositories | Designed in §3. |
| GitLab | ✅ | OAuth application (gitlab.com, or one an admin registers on a self-managed GitLab) | Scope `api`; access token + refresh token. |
| Bitbucket Cloud | ✅ | OAuth consumer | App passwords stopped working June–July 2026, so today's form only takes Atlassian API tokens (email + token). OAuth is the easier path for users. |

### Support desk, alerts and notifications

| Integration | Possible? | Flow | Notes |
|---|---|---|---|
| Slack | ✅ | OAuth v2 "Add to Slack" → bot token, channel picked during install | Replaces pasting a bot token or an incoming webhook. |
| Jira Cloud | ✅ | Atlassian OAuth 2.0 (3LO) | **Jira Data Center has no OAuth** — keep the personal access token form for it. |
| Notion | ✅ | Public integration OAuth; the user picks pages/databases on Notion's screen | Replaces the "internal integration" token. |
| ClickUp | ✅ | OAuth app | Replaces the personal API token. |
| PagerDuty | ✅ | Scoped OAuth app | A *public* app needs PagerDuty's approval; a *private* app is per PagerDuty account. |
| Resend | ✅ (new) | OAuth 2.1 + PKCE, scope `emails:send` | Third-party clients are currently pre-registered by Resend — we would have to ask them. |
| WhatsApp | ✅ | Meta Embedded Signup | Ibrahim must become a Meta Tech Provider (business verification). Large, but the only friendly path. |
| Microsoft Teams | ⚠️ | Office 365 connectors were retired in 2026; users now paste a **Workflows** webhook URL | Real OAuth means shipping a Teams bot app (Entra app + Teams manifest). Bigger job, low priority. |
| Email (SMTP) | ⚠️ | Gmail and Microsoft 365 accept OAuth (XOAUTH2) | Any other mail server: username + password only. |
| Telegram | ❌ | Bot token from @BotFather | No OAuth exists. |

### Cloud accounts and deploy targets

| Integration | Possible? | Flow | Notes |
|---|---|---|---|
| Cloudflare | ✅ (new, June 2026) | Self-managed OAuth apps; the user picks which accounts on Cloudflare's consent screen | Replaces API tokens for cloud accounts (built, §4.6), not R2 keys. An account admin can block third-party apps. |
| DigitalOcean | ✅ | OAuth API, scopes `read` / `write` (or granular `droplet:read` …), PKCE, 30-day token + single-use refresh | Cloud account built (read by default), §4.8. Creating servers keeps its pasted-token account. |
| Linode (Akamai) | ✅ | OAuth client via login.linode.com | |
| Vultr | ✅ | OAuth 2.0, 1-hour access token + refresh | |
| Railway | ✅ | "Login with Railway" (OAuth + OIDC, refresh tokens; user picks workspaces/projects) | Deploy target. |
| Vercel | ✅ | Vercel Integration (OAuth install) | Deploy target. |
| AWS | ❌ OAuth · ✅ one click | No OAuth. The standard "Connect AWS" is a **CloudFormation quick-create link** that creates a cross-account IAM role trusting our account, with an external ID; we then `sts:AssumeRole`. | Built (read-only role), §4.7. No long-lived keys stored. Needs an AWS identity of ours to be trusted — see §2. |
| Azure | ⚠️ | Multi-tenant Entra app + admin consent | A role (Reader / Contributor) must still be granted on the subscription — doable through ARM with the consenting user's token, but it is a second step. |
| Google Cloud | ⚠️ | Google OAuth with `cloud-platform` | A *sensitive* scope: Google app verification required. The service-account key stays the robust option. |
| Hetzner | ❌ | API token per project | No OAuth found. |
| Kubernetes | ❌ | Kubeconfig / setup script | Managed clusters (EKS/GKE/AKS) can later come through the cloud account instead. |

### Data sources

| Integration | Possible? | Notes |
|---|---|---|
| Supabase | ⚠️ | OAuth to the Management API lists projects and keys, but **cannot return the database password** — querying still needs it typed once. |
| Google Drive | ⚠️ | Google OAuth works, but `drive.readonly` is a *restricted* scope (paid security assessment). `drive.file` + the Google Picker avoids that: the user picks the exact files. The service-account choice was deliberate (a 3am refresh has nobody to consent) — OAuth refresh tokens answer that, the restricted scope is the real cost. |
| AWS S3 | ⚠️ | No OAuth; reuse the AWS cross-account role once it exists. |
| Postgres · MySQL · MariaDB · MSSQL · Oracle · SQL Account · Firebird · CockroachDB · TimescaleDB · MongoDB · Elasticsearch · MinIO · Cloudflare R2 keys · Apache Fineract · Bearer token | ❌ | Databases and generic HTTP have no OAuth. Credentials stay. |

---

## 2. One rule that decides the design: who owns the app registration

Every flow above starts from an **app registered with the provider** (a GitHub
App, a Slack app, an Atlassian OAuth app…). A registration has three things that
are fixed when it is created:

1. **Callback URLs** — where the provider sends the browser back after consent.
2. **A webhook URL** (where the provider has one) — where events are POSTed.
3. **Secrets** — a client secret, a private key, a webhook signing secret.

All three belong to **one** Ibrahim deployment. That is fine for the hosted
edition (`ibrahim-public-service`): we register each app once, every customer
clicks Install, done. It is the problem for **self-hosted** Ibrahim (installed
with `ibrahimctl plane install` at, say, `api.customer.com`):

- The provider cannot send the browser back to `api.customer.com` unless that URL
  is registered on the app.
- The provider cannot deliver webhooks to a server on a private network.
- We cannot ship our secrets to them: our private key would let anyone holding it
  act on **every** customer's installation.

So every provider needs one of three answers for self-hosted:

| Answer | How | Fits |
|---|---|---|
| **A · The deployment registers its own app** | An admin of the self-hosted Ibrahim creates the app with the provider once, and pastes the client ID/secret into Ibrahim (`/settings`). After that, every user in that deployment gets the one-click flow. | Everyone. GitHub makes this two clicks (manifest flow, §3.3); GitLab self-managed admins register apps anyway. |
| B · A relay we host | Our hosted app receives callbacks/webhooks and forwards them to the customer's Ibrahim. | Rejected: every self-hosted customer would depend on our uptime, and we would see their tokens. |
| C · Keep pasting tokens | The existing forms. | Always kept as the fallback. |

**Rule:** the hosted edition ships with registered apps; a self-hosted deployment
takes answer A (with a guided setup per provider), and the token form stays for
everything.

---

## 3. GitHub — the design

### 3.1 Why a GitHub App and not an OAuth App

| | OAuth App (what login uses) | **GitHub App** |
|---|---|---|
| Access | Everything the **user** can see (`repo` scope = all their private repos, every org) | Only the repositories the installer **picked** |
| Permissions | Coarse scopes | Fine-grained: contents read, pull requests write, statuses write… |
| Token | Long-lived, tied to a person — breaks when they leave the company | Minted on demand from the app's private key, **expires in 1 hour**, owned by the installation |
| Who approves | Each user | An org owner installs once; members just use it |
| Webhooks | Must be created per repository with the user's token (today's `createWebhook`) | Delivered automatically for every installed repository to **one** URL |
| Rate limit | Per user | Per installation, scales with repos |

GitHub themselves recommend GitHub Apps for this. The OAuth App stays for login.

### 3.2 What "per deployment" means

A GitHub App is registered against **one** Ibrahim — its callback URL, setup URL
and webhook URL all point at that Ibrahim's API, and the private key lives in that
Ibrahim's vault.

- **Hosted edition:** we register one App, *"Ibrahim"*. Every customer workspace
  clicks *Connect with GitHub*, installs it on their org, done. Nothing per customer.
- **Self-hosted:** the customer's Ibrahim at `api.customer.com` cannot use our App
  (GitHub would send callbacks and webhooks to our servers, and we cannot hand out
  our private key). So **each self-hosted deployment creates its own App, once.**
  Not once per workspace, not once per user — once per Ibrahim installation. After
  that it behaves exactly like the hosted one: every workspace and org in that
  deployment just installs it.
- **GitHub Enterprise Server:** an App lives on one GitHub instance, so a
  deployment that talks to both github.com and a GHES needs one App on each.

Creating that App is not a form to fill in by hand — GitHub's **manifest flow**
does it:

### 3.3 Flow A — admin sets up the App (once per deployment)

```
Settings → Git → GitHub App → "Create GitHub App"
  1. Ibrahim POSTs a manifest to github.com/settings/apps/new
     (or /organizations/<org>/settings/apps/new):
       name            "Ibrahim (<deployment host>)"
       url             https://app.customer.com
       callback_urls   https://api.customer.com/api/v1/git/github-app/setup
       setup_url       https://api.customer.com/api/v1/git/github-app/setup
       hook_attributes { url: https://api.customer.com/api/v1/hooks/github-app }
       redirect_url    https://api.customer.com/api/v1/git/github-app/manifest/callback
       public          false (true if other orgs must install it)
       default_permissions { contents: read, metadata: read,
                             pull_requests: write, statuses: write }
       default_events  [push, pull_request, create]
  2. The admin sees GitHub's page with everything filled in, clicks "Create".
  3. GitHub redirects to redirect_url?code=…
  4. Ibrahim POSTs /app-manifests/{code}/conversions (within 1 hour) and gets
     app id, slug, client id/secret, private key (PEM), webhook secret.
  5. All of it goes to the vault (owner: platform). Done.
```

Two clicks for the admin. The hosted edition skips this — the App is configured
from environment (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, …).

Caveat: the webhook URL must be reachable from github.com. A self-hosted Ibrahim
on a private network can still **connect and build** (Ibrahim calls GitHub), but
push-to-deploy needs `/hooks/github-app` to be public (or a manual Deploy /
rebuild). The setup page must say so instead of silently never building.

### 3.4 Flow B — a workspace connects (every team, one click)

```
Settings → Git → "Connect with GitHub"   (also in /apps/new → pick repository)
  1. Ibrahim creates a one-time `state` (Redis, 10 min) = { workspaceId, userId, returnTo }
  2. Browser → https://github.com/apps/<slug>/installations/new?state=…
  3. The user picks an org/account and "All repositories" or "Only select repositories"
  4. GitHub → setup_url?installation_id=…&setup_action=install&state=…
  5. Ibrahim checks `state`, then VERIFIES the installation is real and belongs to
     this user (GET /user/installations with a user token from the same redirect's
     `code`, or at least GET /app/installations/{id} with the app JWT) — never
     trust installation_id from a query string alone.
  6. Creates a git connection { provider: github, authType: 'app', installationId,
     account login } and returns the browser to `returnTo`.
```

If an org requires owner approval, GitHub sends `setup_action=request`; the
connection is created as *pending* and the webhook `installation.created` completes it.

### 3.5 Using the connection — tokens

```
app JWT        RS256, iss = app id, exp ≤ 10 min, signed with the private key (jose)
installation   POST /app/installations/{id}/access_tokens  (with the app JWT)
token          valid 1 hour → cache in Redis for ~50 min, key per installation
```

The GitHub driver in `providers.ts` changes from "a token string" to "a function
that returns a token" — for `pat`/`oauth` it returns the vault value, for `app` it
mints or reads the cached installation token. Everything else in the driver stays.
Specific changes:

| Driver call | PAT today | GitHub App |
|---|---|---|
| `whoami` | `GET /user` + `x-oauth-scopes` | `GET /app/installations/{id}` → account + granted permissions |
| `listRepos` | `GET /user/repos` | `GET /installation/repositories` |
| `createWebhook` / `findWebhook` / `deleteWebhook` | Per repo | **No-op** — the App's webhook already covers every installed repo |
| clone / archive | `x-access-token:<token>` | Same, with the installation token |
| PR comment, commit diff, files | unchanged | unchanged |

### 3.6 Webhooks

One route, `POST /hooks/github-app` (root-mounted, like the support hooks):

1. Verify `X-Hub-Signature-256` against the App's webhook secret, over the raw body.
2. Dedup on `X-GitHub-Delivery`.
3. `installation` / `installation_repositories` events → update or disable the
   connection (uninstalled, suspended, repositories added/removed).
4. `push` / `pull_request` / `create` / `delete` → find projects by
   `installation.id` + `repository.full_name` and hand the payload to the
   **existing** pipelines webhook handler (`pipelines/webhooks.ts`). No second
   build-trigger path.

### 3.7 Data model

No new table needed:

- **App registration** — vault, owner `platform`, keys `github_app:<host>` →
  `{ appId, slug, clientId, clientSecret, privateKey, webhookSecret, host }`
  (`host` = github.com or a GHES base URL).
- **Connection** — the existing git connection row gains `authType: 'app'` and
  `installationId` / `accountLogin` in its config jsonb. The token column stays
  empty for app connections.
- `createGitConnectionSchema` widens to the discriminated union
  `pat | oauth | app`; `app` is only ever created by the setup callback, never
  by a client POST with an arbitrary `installationId`.

### 3.8 Security checklist

- `state` is single-use, bound to the user and workspace, 10-minute expiry.
- An `installation_id` is accepted only after GitHub confirms it (§3.4 step 5) —
  otherwise anyone could attach someone else's installation to their workspace.
- One installation may be connected to one workspace only; a second claim is
  refused unless the first is removed.
- The private key never leaves the vault; installation tokens never reach the browser.
- `installation.deleted` / `suspend` disables the connection and its projects
  report "GitHub access was removed" instead of failing builds mysteriously.
- Permissions requested are the minimum the driver uses; adding one later
  makes GitHub ask org owners to re-approve — document each addition.

### 3.9 Frontend

- `/settings?tab=integrations` → Git: **Connect with GitHub** (primary when an App
  is configured), the token form behind "Use a personal access token instead".
- When no App exists yet and the viewer is an admin: a **Set up GitHub App** card
  that runs the manifest flow (§3.3). Non-admins see "Ask an admin to set up GitHub".
- `/apps/new`, repository step: the same button inline, returning to the wizard
  with the new connection selected.
- A connection row shows the account, *All repositories* or *N selected*, and a
  **Manage on GitHub** link (`https://github.com/settings/installations/<id>`)
  for adding repositories later.

### 3.10 Build order

1. Backend: app JWT + installation token cache; driver token-as-function; `listRepos` via installation.
2. Backend: manifest create + conversion route; env-configured App for the hosted edition.
3. Backend: install/setup callback with `state` and verification; `authType: 'app'` connection.
4. Backend: `/hooks/github-app` → existing webhook handler; installation lifecycle events.
5. Frontend: Settings → Git button + admin setup card; `/apps/new` inline connect.
6. Later: use the same App for **login** (user-to-server tokens), retiring the separate login OAuth App.

Tests: manifest conversion (stubbed GitHub), JWT shape, token cache expiry, state
replay refused, foreign installation refused, signature verification, `push`
reaching the existing handler, uninstall disabling the connection.

### 3.11 What was built (2026-12-16)

Where the build differs from the design above, the build wins:

- **Migration `0113_github_app`** — `git_auth_type` gains `app`, `git_connections`
  gains `installation_id bigint` with a partial **unique** index, so one
  installation belongs to one workspace on this deployment. Applied to the local
  test DB only, not Supabase. (The local test DB keeps its enums in `public`, so
  the `ALTER TYPE` was run against `public.git_auth_type` there by hand.)
- **Registration** — `pipelines/github-app.ts`. Env (`GITHUB_APP_*`) wins; else
  the vault, owner `platform`, ONE key `github_app` (no per-host key: GHES is not
  supported yet). `GITHUB_APP_SELF_SETUP` (default on) decides whether an owner may
  create one from Settings; it is off whenever env configures the App.
- **Routes** — `pipelines/github-app-routes.ts`: `GET /git/github-app` (status),
  `POST …/manifest` (owner, session), `GET …/manifest/callback`, `DELETE
  /git/github-app` (owner, vault only, refused while app connections exist),
  `POST …/install` (editor), `GET …/setup`. Both GETs are browser navigations: the
  user and workspace come from the Redis `state`, which must match the signed-in
  session, and they always end in a redirect to the web app with
  `github_app=connected|created|requested|updated` or `github_app_error=<code>`.
- **Installer check** — `installerCanSee`: the OAuth code is exchanged and
  `/user/installations` must list the id. An App without client id/secret cannot
  connect at all (`github_app_cannot_verify`) rather than skipping the check.
- **Driver** — `githubAppDriver` wraps the shipped GitHub driver and asks for an
  installation token per call (cached in-process until 5 min before expiry);
  `listRepos` reads `/installation/repositories`; per-repo webhook calls are no-ops
  and the webhook status is synthetic (`installed: true`, the App's URL).
- **Webhook** — `POST /api/v1/hooks/github-app` in `pipelines/webhooks.ts`. The
  per-project handler's body was extracted into `processGitEvent` and both routes
  call it, so there is still one build-trigger path. `installation*` events are
  logged and acknowledged, not stored: an uninstalled App shows up as
  `github_app_installation_gone` (424) on the next call. A delivery that fails is
  un-deduplicated so GitHub's retry gets through.
- **Frontend** — `components/settings/GithubAppConnect.tsx`: Settings →
  Integrations → Git → GitHub shows **Connect with GitHub** first, the token form
  behind "Use a personal access token instead", and (owner, no App yet) **Set up
  Connect with GitHub**, which POSTs the manifest form to GitHub. A connection
  row links **Manage on GitHub**. `/apps/new` offers the same Connect inline and
  preselects the new connection on return.
- **Tests** — `test/github-app.test.ts` (JWT, manifest, token cache, uninstall,
  installer check, signature, driver) and `test/pipelines.test.ts` → "github app
  connect + webhook" (foreign installation, wrong user, state replay, another
  workspace, push routed once per delivery, forged signature, delete refused).

Not done: GitHub Enterprise Server, using the App for login (§3.10 step 6),
disabling a connection on `installation.deleted`, and a real run against
github.com.

---

## 4. After GitHub — order and shape

Every other provider is a plain **OAuth authorization-code flow**, so build one
shared piece and each provider becomes configuration:

```
GET  /api/v1/connect/:provider/start     → state in Redis, redirect to the provider
GET  /api/v1/connect/:provider/callback  → check state, exchange code, store tokens in the vault
```

plus a refresh helper (most providers issue 1-hour access tokens with a refresh
token) and per-provider config: authorize URL, token URL, scopes, PKCE yes/no,
and how to turn the response into the existing connector's credential shape.
Each provider's client ID/secret follows §2 — environment in the hosted edition,
`/settings` → "Register app" for self-hosted.

### 4.1 What was built (2026-12-19)

Where the build differs from the sketch above, the build wins:

- **No migration.** A connected GitLab/Bitbucket account is the SAME git connection
  row the token form makes (`authType: 'oauth'`); the vault holds `token` (the access
  token every reader already used) and `oauth` (`{provider, host, refreshToken,
  expiresAt, scopes}`). A row with no `oauth` key is a pasted token.
- **Provider table** — `connect/providers.ts`: authorize/token URL, scopes, PKCE,
  client auth (`body` for GitLab, `basic` for Bitbucket), whether `redirect_uri` is
  sent (Bitbucket refuses one), where to register, env pair, API base for a host.
  Imports no feature module. Adding a provider = one entry + its `target`.
- **Engine** — `connect/oauth.ts`: registration (env `GITLAB_OAUTH_*` /
  `BITBUCKET_OAUTH_*` wins; else vault `platform` key `oauth_app:<provider>`;
  `CONNECT_APPS_SELF_SETUP`, default on, off whenever env configures it), authorize
  URL + PKCE S256, code exchange, refresh, and `oauthAccessToken(ref)`: refreshes
  under 5 min left, single-flight per credential in-process, and on `invalid_grant`
  re-reads the vault first (another replica may have rotated the refresh token)
  before answering `oauth_reconnect_required` (424).
- **Refresh hook** — `pipelines/service.ts` → `driverForConnection` asks
  `oauthAccessToken` instead of reading the vault. That is the only place a git
  token was read, so every driver call, clone and webhook call is covered.
- **Routes** — `connect/routes.ts`, mounted inside the pipelines plugin while git is
  the only target: `GET /connect/providers`, `PUT|DELETE /connect/:provider/app`
  (owner session), `POST /connect/:provider/start` (editor session — a POST, not the
  GET sketched above, because the browser navigation carries no X-Workspace-Id), and
  `GET /connect/:provider/callback`. State is single-use Redis (10 min) holding user,
  workspace, `returnTo` and the PKCE verifier; it must match the signed-in session.
  The callback ends in a redirect with `connect=connected|reconnected` or
  `connect_error=<code>`, plus `provider` and `connection`.
- **Reconnect** — connecting the same account on the same host again refreshes that
  row's tokens instead of adding a row.
- **Registration guard** — changing the client id or host, or deleting the
  registration, is refused (`connect_app_in_use`) while a connection made with it
  exists; rotating the secret of the same application is allowed.
- **Self-managed GitLab** — the registration carries the host; the connection's
  `baseUrl` becomes `<host>/api/v4` (null for gitlab.com). The token endpoint is
  called on that owner-typed host, like the token form already does.
- **Frontend** — `components/settings/OAuthConnect.tsx`: Settings → Integrations →
  Git → GitLab/Bitbucket shows **Connect with X** once an application exists, the
  token form behind "Use a personal access token instead"; an owner without one
  sees **Set up Connect with X** (link to the provider's form, hint, callback URL to
  copy, id/secret/host). `/apps/new` shows the compact Connect for both.
- **Tests** — `test/connect-oauth.test.ts` (authorize URLs, both client-auth styles,
  refresh, single-flight, rotation race, reconnect) and `test/connect-routes.test.ts`
  (against a local GitLab mock: register, PKCE, connect, repos, refresh, reconnect,
  replay, wrong user, denied, registration guard).

Not done: a real run against gitlab.com / bitbucket.org; a connection row does not
yet show "Reconnect" on its own (the 424 says so).

### 4.2 Slack (2026-12-19)

The first provider whose target is not a git connection.

- **Target `data_source`** — `connect/data-source-target.ts` creates the SAME `slack`
  connector row the form creates (`createDataSource`): `config.channel` = the channel
  the installer picked on Slack's screen (`incoming_webhook.channel_id`), plus
  `channelName`, `teamId`, `teamName`, `botUserId`, `connectedVia: oauth`; secrets
  `botToken` (xoxb) and `webhookUrl`. Alerts, workflow actions and support replies
  read it unchanged — `sendSlack` already prefers bot token + channel. Same team and
  channel again = that connector's secrets are replaced, not a second row.
- **Scopes** `incoming-webhook, chat:write, chat:write.public` (comma-joined — the
  provider table gained `scopeSeparator`). No PKCE. Bot tokens do not expire (token
  rotation off), so nothing refreshes and removing the registration strands nothing
  (`refreshes: false`).
- **Engine** — tokens carry the provider's `raw` answer for the target; Slack's
  HTTP-200 `ok: false` answers are refusals (424), and `invalid_code` /
  `code_already_used` read as `oauth_invalid_grant`.
- **Routes moved** out of the pipelines plugin into their own core plugin
  (`connectRoutes`, module `null`): each provider's target belongs to a different
  module. Read is viewer, start is editor, registration owner — all session-only for
  writes. The callback redirects with `source=<id>` for a connector target.
- **Env** `SLACK_OAUTH_CLIENT_ID` / `_SECRET` (hosted); `SLACK_WEB_BASE` for tests.
- **Frontend** — Settings → Integrations → Slack (new connector) shows **Connect with
  Slack** above the form; coming back opens the connector it made.
- **Tests** — `test/connect-routes.test.ts` → "connect with slack" (scopes, connector
  shape, reconnect vs. second channel, `ok:false`, missing webhook scope, removal).

Not covered: Slack **inbound** for the support desk. Events reach
`/hooks/support/:token` per channel, but a Slack app has ONE Event Subscriptions URL,
so a shared app would need one door that routes by `team_id` — a support change, not
a connect one. Until then support channels keep the pasted signing secret + door URL.

### 4.3 Jira Cloud (2026-12-19)

Atlassian OAuth 2.0 (3LO). Jira Data Center has no OAuth here — its form keeps the
personal access token, and the Cloud API-token form stays too.

- **Consent** — `auth.atlassian.com/authorize` with `audience=api.atlassian.com`,
  `prompt=consent` (the provider table gained `authorizeParams`), scopes
  `read:jira-work write:jira-work read:jira-user offline_access`. The token endpoint
  takes JSON (`tokenBody: 'json'`). Access tokens live an hour; refresh tokens rotate.
  A dead refresh token is Atlassian's 403 `unauthorized_client` "refresh_token is
  invalid", read as `oauth_invalid_grant` → `oauth_reconnect_required`.
- **Which site** — one sign-in reaches every site the person can see, so the site is
  read from `api.atlassian.com/oauth/token/accessible-resources` (Jira-scoped entries
  only), never taken from the browser. One site connects straight away. Several park
  the tokens in Redis (`connect:pick:<id>`, 10 min, bound to user + workspace) and
  the callback redirects with `connect=choose&pick=…`; `GET /connect/:provider/pick/:pick`
  lists the sites again from Atlassian (a read, never a write), `POST …/pick/:pick
  {choice}` connects one that list contains and is single-use on success (a choice
  not listed is refused and the pick stays). No site at all → `connect_no_site`.
- **Connector** — the ordinary `jira` data source (`deployment: cloud`) with
  `cloudId`, `siteUrl` (links + issue refs), `siteName`, `connectedVia: oauth`; the
  config's "Cloud needs an email" rule now applies only without a `cloudId`. The
  access token is stored as `token` + `oauth` meta under the connector (same keys as
  git), not as a form secret. Same `cloudId` again = reconnect that connector.
- **Calls** — `trackers/jira/client.ts`: a connector with `cloudId` is called at
  `api.atlassian.com/ex/jira/<cloudId>/rest/api/3` with `Bearer <oauthAccessToken>`,
  resolved per request (outside the fetch `try`, so a refused refresh is not
  reported as "could not reach"). `TrackerConn` gained `connectorId`, set by
  `loadTracker`, the tracker webhook door and the connector Test/health check
  (`PingContext.sourceId`). Still through `guardedFetch`.
- **Registration guard** — counts `data_source` connectors whose `oauth` meta names
  the provider, so the Jira app cannot be swapped or removed while connectors
  refresh through it.
- **Not changed** — inbound Jira webhooks still need a site admin to add the
  webhook in Jira (`webhookToken` / `webhookSecret`); a 3LO app's dynamic webhooks
  expire every 30 days and are JQL-only, so they were not used.
- **Frontend** — Settings → Integrations → Jira (new connector) shows **Connect with
  Jira Cloud** above the form; several sites open a "Which Jira Cloud site?" dialog
  (`ConnectPickDialog`).
- **Tests** — `test/connect-jira.test.ts` (consent URL, JSON exchange, connector
  shape, gateway call with bearer, Test button, refresh + rotation, reconnect,
  multi-site pick incl. a site not listed and another user, no site, guard, the
  token form's email rule).

### 4.4 Notion (2026-12-19)

Notion public integration OAuth. The internal-integration token form stays.

- **Consent** — `api.notion.com/v1/oauth/authorize` with `owner=user` and no
  scopes: Notion asks for capabilities on the integration itself, and the person
  picks the pages and databases to share on Notion's own screen. The exchange is
  `POST /v1/oauth/token` with a JSON body and HTTP Basic client auth
  (`tokenBody: 'json'`, `clientAuth: 'basic'`), `redirect_uri` included.
- **Connector** — the ordinary `notion` data source with `notionWorkspaceId`,
  `workspaceName`, `botId`, `connectedVia: oauth`. The answer must carry
  `workspace_id` and `bot_id`, else `connect_unexpected_answer`. Same Notion
  workspace again = reconnect that connector. The token is stored as `token` +
  `oauth` meta under the connector, never as `integrationToken`.
- **Refresh** — Notion's classic tokens do not expire and come with no refresh
  token; newer integrations may get `expires_in` + `refresh_token`. Both are handled
  by the shared `oauthAccessToken`: no expiry = used as is, an expiry = refreshed
  under 5 minutes left (`refreshes: true`).
- **Calls** — `trackers/notion/client.ts` → `notionToken`: a connector with `oauth`
  meta and a `connectorId` resolves the token through `oauthAccessToken` (before the
  fetch `try`); a form-made connector keeps its `integrationToken`.
- **Registration guard** — counts only connectors whose `oauth` meta names Notion
  AND holds a refresh token. A non-expiring token does not need the registration
  after the exchange, so the app can be removed or swapped while only those exist.
- **Frontend** — Settings → Integrations → Notion (new connector) shows **Connect
  with Notion** above the form. **Test** on any connector made by a sign-in
  (`config.connectedVia === 'oauth'`, also Slack and Jira) now tests the SAVED source
  (`POST /data-sources/:id/test`), because the form never holds a vault token.
- **Tests** — `test/connect-notion.test.ts` (consent URL, JSON + Basic exchange,
  connector shape, tracker call with the connected token, guard with and without a
  refresh token, refresh on expiry, form token unchanged).

### 4.5 ClickUp (2026-12-21)

ClickUp OAuth app. The personal-token form stays.

- **Consent** — `app.clickup.com/api?client_id&redirect_uri&state`: no scopes; the
  person ticks the workspaces the app may reach. The exchange is a JSON
  `POST api.clickup.com/api/v2/oauth/token` with the client id and secret in the body.
  An app can only be created by a ClickUp workspace owner or admin
  (Settings → Apps), and it needs a redirect URL.
- **Which workspace** — read from `GET /team` with the new token, never from the
  browser. One connects straight away; several go through the same pick as Jira's
  sites (§4.3). None → `connect_no_workspace`.
- **Connector** — the ordinary `clickup` data source with `teamId`, `workspaceName`,
  `connectedVia: oauth`, token stored as `token` + `oauth` meta. Same workspace again
  = reconnect. A connector made with a **personal token** for that workspace is left
  alone (`connectedVia` is part of the identity): taking it over would silently
  change who its tasks and comments are written as.
- **Calls** — `trackers/clickup/client.ts` → `authorization`: a connected token is
  `Bearer <token>`, a personal token stays bare. A 401 on a connected one says to
  connect again.
- **Expiry** — ClickUp's docs: the token "currently does not expire. This is subject
  to change", and no refresh token is mentioned. So it is used as stored, and the
  registration can be removed while connectors exist.
- **Frontend** — Settings → Integrations → ClickUp (new connector) shows **Connect
  with ClickUp** above the form.
- **Not verified** — the docs do not show the token answer or its errors;
  `access_token` and ClickUp's usual `{ err, ECODE }` are assumed.
- **Tests** — `test/connect-clickup.test.ts`.

### 4.6 Cloudflare (2026-12-21)

Self-managed OAuth client → an ordinary **cloud account**. The API-token form stays.

- **Consent** — `dash.cloudflare.com/oauth2/auth` and `/oauth2/token`, form body,
  client id + secret in the body ("Client Secret POST"), PKCE S256. The person picks the
  accounts on Cloudflare's screen.
- **Registering it** — Manage Account → OAuth clients, grant types **Authorization Code
  and Refresh Token**. A new client is private: only members of the account that owns it
  can sign in. Making it public needs a verified domain and cannot be undone.
- **Scopes** — they go in the URL and must be selected on the client. Cloudflare's list
  (`GET /oauth/scopes`) needs a login, so the defaults are only ids seen in published
  integrations: `account-settings.read zone.read dns.read dns.write analytics.read`.
  Cache purge, firewall, SSL and Workers are **not** in the default. An owner selects
  them on the client and adds their ids to the registration (Settings → Edit, or
  `CLOUDFLARE_OAUTH_SCOPES`). `offline_access` is always added. People already connected
  sign in again to get new ones.
- **Which account** — read from `GET /accounts`, never from the browser. One connects
  straight away, several use the pick from §4.3. None → `connect_no_account`. No refresh
  token → `connect_no_refresh_token`, because the account would stop working in hours.
- **Cloud account** — `provider: cloudflare` with `accountId`, `accountName`,
  `connectedVia: oauth`; vault keys `token` + `oauth`. Same account again = reconnect. An
  account added with an API token is left alone. `connectedVia` cannot be set through the
  cloud-accounts API, and a connected account's config and secrets cannot be patched or
  revealed.
- **Calls** — `loadAccountSecrets` answers `{ apiToken: <current access token> }`, refreshed
  when needed, so /cloudflare, app domains, inventory and the assistant are unchanged.
- **Liveness** — `/user/tokens/verify` is for API tokens. A connected account is checked by
  reading its account, where a 403 still means the token is live.
- **Cloud access** — start, callback and pick ask for the same Cloud module level as
  `POST /cloud-accounts`, because the connect routes sit outside the module gate.
- **R2 is not covered** — R2's S3 key is the id of an API token plus a hash of its value,
  and Cloudflare documents no way to get one from an OAuth token. The R2 connector keeps
  its key form.
- **Not verified** — never run against Cloudflare. The docs do not show the token answer,
  its lifetime, or whether `GET /accounts` lists only the accounts granted. The API and
  worker processes can refresh the same token at once; Cloudflare says it tolerates a
  quick repeat, but a late one can revoke the grant (then: sign in again).
- **Tests** — `test/connect-cloudflare.test.ts`.

### 4.7 AWS (2026-12-21)

No OAuth. A CloudFormation stack in the customer's account makes one **read-only** IAM
role that trusts our identity, with an external id minted per connection. The account is
the ordinary AWS cloud account in role mode, so nothing that reads it changed. The
access-key and role-ARN form stays.

- **Our identity** — `AWS_CONNECT_PRINCIPAL_ARN`, else `AWS_PROVISIONING_PRINCIPAL_ARN`.
  Neither set = the button is hidden. Hosted: the platform's role. Self-hosted: the IAM role
  or user the API runs as, which needs `sts:AssumeRole` on the customer roles. We assume
  with the platform's ambient AWS credentials (`fromNodeProviderChain`).
- **Template** — `GET /connect/aws/template`, no secret in it. One role with
  `Describe*`/`List*`/`Get*` for EC2, ELB, Auto Scaling, RDS, ElastiCache, S3 bucket
  metadata, Lambda, ECS, EKS, DynamoDB, CloudFront, CloudWatch metrics, Cost Explorer and
  Budgets. Nothing that writes, and no `s3:GetObject` or secret reads. The ALB traffic
  router and EKS kube access need more and keep their own setup. Stack name
  `ibrahim-read-<id>`, so two workspaces can connect one AWS account.
- **Quick-create** — only when the template is published to S3 (`AWS_CONNECT_TEMPLATE_URL`).
  CloudFormation takes a `templateURL` only from S3. Without it: download, upload, and type
  the parameter values the screen shows.
- **Getting the role back** — when `PUBLIC_URL` is a public https address, the stack also
  makes a small inline Lambda (custom resource) that POSTs `{ token, roleArn }` to
  `POST /connect/aws/callback`. The token is one-time per connection, held in Redis by
  hash for 24 h. The Lambda always answers SUCCESS, so our outage never rolls the stack
  back. Otherwise, or when nothing arrives, the person pastes the `RoleArn` output
  (`POST /connect/aws/pending/:id/role`, only by the person who started it).
- **Proof before storing** — the role is assumed with this connection's external id
  (5 tries, 3 s apart, because a new role takes a moment to become assumable). A role that
  does not trust us with this id is `aws_role_not_assumable`. The screen polls
  `GET /connect/aws/pending/:id` and shows the reason.
- **Cloud account** — `provider: aws`, config `region · roleArn · externalId ·
  awsAccountId · connectedVia: cloudformation`, no secrets. Same AWS account connected this
  way again = the same row with the new role, and the earlier region is kept. Only `region`
  can be patched; keys, role and external id are refused (`account_connected`), as are
  reveal and setting `connectedVia` by hand.
- **Not a provisioning account** — the role from §7A N2 (create servers) is a different,
  write-scoped stack. A Connect AWS row is never offered for creating servers, and the
  provisioning role route refuses it.
- **Cloud access** — start and finish ask for the Cloud module level of `POST /cloud-accounts`.
- **Not verified** — never run against AWS. The Lambda's Python and the quick-create
  parameters follow the documented shapes but were not executed.
- **Tests** — `test/connect-aws.test.ts` (STS mocked).

### 4.8 DigitalOcean (2026-12-21)

OAuth application → an ordinary **cloud account**, read-only by default. The token form stays.

- **Consent** — `cloud.digitalocean.com/v1/oauth/authorize` and `/v1/oauth/token`, client id
  + secret in a form body, PKCE S256. DigitalOcean's examples put the exchange's parameters
  in the query string; the refresh example uses a form body, so the engine's form body is
  assumed to work for both (not verified).
- **Registering it** — API → OAuth Applications → Register OAuth Application, with the
  callback URL `<PUBLIC_URL>/api/v1/connect/digitalocean/callback`. Env
  `DIGITALOCEAN_OAUTH_CLIENT_ID` / `_SECRET` on the hosted edition.
- **Scopes** — `read` by default: inventory, cost, metrics and Kubernetes kubeconfigs need
  nothing more. The list is configurable (Settings → Edit, or `DIGITALOCEAN_OAUTH_SCOPES`),
  and accepts DigitalOcean's granular ids (`droplet:read`, `account:read` …). `write` is the
  owner's choice, never the default.
- **Which team** — one team per grant, picked on DigitalOcean's consent screen. Read from
  `GET /v2/account` with the new token (`account.team`), never from the browser. An account
  with no team is identified by its own uuid and named by its email.
- **Cloud account** — `provider: digitalocean`, config `teamUuid · teamName · connectedVia:
  oauth`, vault keys `token` + `oauth`. Same team again = reconnect. An account added with a
  pasted token is left alone. Config and secrets cannot be patched or revealed.
- **Calls** — `loadAccountSecrets` answers `{ token: <current access token> }` (the form's
  key; Cloudflare's stays `apiToken`), so /cloud, cost, the assistant and DOKS kubeconfigs
  are unchanged.
- **Refresh** — access tokens last 30 days. A refresh token works exactly once, so the
  rotated one is stored at once and a replica that lost the race reads it back (the shared
  engine, §4.1). No refresh token → `connect_no_refresh_token`.
- **Not a provisioning account** — creating servers needs `write` and keeps its own
  pasted-token account (`provisioning: 'true'`). A connected row is never offered there.
- **Not verified** — never run against DigitalOcean.
- **Tests** — `test/connect-digitalocean.test.ts`.

Suggested order (value ÷ effort):

1. ~~**GitLab, Bitbucket**~~ — built, §4.1.
2. ~~**Slack**~~ (§4.2), ~~**Jira Cloud**~~ (§4.3), ~~**Notion**~~ (§4.4), ~~**ClickUp**~~ (§4.5) — support desk and alert delivery.
3. ~~**Cloudflare**~~ — cloud account built, §4.6. R2 keeps its key form.
4. ~~**AWS**~~ — read-only CloudFormation role built, §4.7. Creating servers keeps its own write-scoped stack.
5. ~~**DigitalOcean**~~ (§4.8) · **Linode, Vultr, Railway, Vercel** — cloud accounts and deploy targets.
6. **PagerDuty, Resend, Gmail/M365 SMTP** — when asked for.
7. **WhatsApp Embedded Signup, Teams bot** — only with a business reason; both need provider-side approval.

Never removed: the token / key forms. They remain the path for self-hosted
deployments that have not registered an app, for GitHub Enterprise Server without
one, for Jira Data Center, and for scripts.

---

## 5. Sources

- GitHub App manifest flow — https://docs.github.com/en/enterprise-server@3.23/apps/sharing-github-apps/registering-a-github-app-from-a-manifest
- Cloudflare OAuth for all — https://blog.cloudflare.com/oauth-for-all/ · public OAuth clients — https://developers.cloudflare.com/changelog/post/2026-06-03-public-oauth-clients/
- Railway OAuth — https://docs.railway.com/integrations/oauth
- Supabase OAuth integration — https://supabase.com/docs/guides/integrations/build-a-supabase-oauth-integration
- Resend OAuth — https://resend.com/changelog/oauth-support · https://resend.com/docs/guides/building-a-resend-oauth-client
- Vultr OAuth — https://docs.vultr.com/platform/iam/oauth · Hetzner API tokens — https://docs.hetzner.com/cloud/api/getting-started/generating-api-token
- Bitbucket app password deprecation — https://www.atlassian.com/blog/bitbucket/bitbucket-cloud-transitions-to-api-tokens-enhancing-security-with-app-password-deprecation
- Teams connectors retirement — https://devblogs.microsoft.com/microsoft365dev/retirement-of-office-365-connectors-within-microsoft-teams/
- DigitalOcean OAuth — https://docs.digitalocean.com/reference/api/oauth/ · Linode API — https://techdocs.akamai.com/linode-api/reference/get-started · PagerDuty scoped OAuth — https://support.pagerduty.com/docs/scoped-oauth-apps
