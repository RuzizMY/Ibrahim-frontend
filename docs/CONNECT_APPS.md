# Connect apps — "Connect with X" instead of pasting a token

Status: **GitHub App built** (2026-12-16) — backend + Settings + `/apps/new`, see
§3.11. Every other provider is still research.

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
| Cloudflare | ✅ (new, June 2026) | Self-managed OAuth apps; the user picks which accounts on Cloudflare's consent screen | Replaces API tokens for cloud accounts (and R2). An account admin can block third-party apps. |
| DigitalOcean | ✅ | OAuth API, scopes `read` / `write` | |
| Linode (Akamai) | ✅ | OAuth client via login.linode.com | |
| Vultr | ✅ | OAuth 2.0, 1-hour access token + refresh | |
| Railway | ✅ | "Login with Railway" (OAuth + OIDC, refresh tokens; user picks workspaces/projects) | Deploy target. |
| Vercel | ✅ | Vercel Integration (OAuth install) | Deploy target. |
| AWS | ❌ OAuth · ✅ one click | No OAuth. The standard "Connect AWS" is a **CloudFormation quick-create link** that creates a cross-account IAM role trusting our account, with an external ID; we then `sts:AssumeRole`. | No long-lived keys stored. Needs an AWS account of ours to be trusted — see §2. |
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

Suggested order (value ÷ effort):

1. **GitLab, Bitbucket** — same git connection model; finishes "connect your code".
2. **Slack, Jira Cloud, Notion, ClickUp** — support desk and alert delivery.
3. **Cloudflare** — cloud account + R2.
4. **AWS** — CloudFormation quick-create role (not OAuth; needs our trusted AWS account in hosted, the customer's own in self-hosted).
5. **DigitalOcean, Linode, Vultr, Railway, Vercel** — cloud accounts and deploy targets.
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
