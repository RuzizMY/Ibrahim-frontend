# PLAN_13 — One noun: Apps, and the two questions a deploy actually asks

Status: **shipped** (S0–S4). No migration. Frontend `website/ibrahim` + backend `backend-service/ibrahim-service`.

---

## 1. The defect

Three separate defects wear one coat ("apps and deployments are confusing"):

**1.1 Two nouns for one thing.** `/apps` is the application. `/deployments` is a 2038-line
page holding four unrelated tabs — `deployments · services · targets · secrets`. Deploy
history appears in both places, and `services` exposes a **third entity nobody asked to
create**: the `services_deploy` row that `provisionApplication` writes on the user's behalf.
A beginner meets a machine registry on the way to their first deploy; an operator edits an
app's deploy script on a page that never names the app.

**1.2 The product asks WHERE and never HOW.** `deploy_targets` answers *which machine*.
Nothing answers *what runs there*. Every hint in `components/apps/DeployTargetPicker.tsx`
says "container", and `deployConfigFor()` in `applications/provision.ts` hard-codes
`docker pull && docker run` for `ssh`/`agent`. But the ssh and agent drivers execute
**arbitrary shell**, and the deploy runner already exports `IBRAHIM_ARTIFACT_URL` /
`IBRAHIM_ARTIFACTS` (`deployments/runner.ts:304`). The capability to deploy bare — pm2,
systemd, a venv, a binary — is *shipped and unreachable*, because no screen asks the
question and no template emits a pipeline that produces an artifact instead of an image.

**1.3 Eleven tabs.** `components/apps/AppTabs.tsx` scrolls sideways. That is not a layout
problem, it is the absence of grouping.

## 2. What this plan refuses to build

Stated first, so nobody re-derives them:

- **No global Beginner/Advanced toggle.** PLAN_11_IMPLT §2 already refused it and the
  reason still holds: a mode makes every screen ask "which of me am I", and the person who
  needs one advanced control is not a different person. Disclosure is per-object —
  `components/apps/AdvancedSection.tsx` — and stays that way.
- **No second deploy engine.** `runtime: script` is a different `deployConfig` and a
  different pipeline tail. It is not a new driver, not a new runner, not a new table.
- **No new "environment runtime" column.** The answer lives in `app_environments.config`
  / `services_deploy.deployConfig` jsonb, which both already exist. No migration.
- **No deletion of `/deployments` data.** Targets, services and secrets keep their APIs
  and their rows untouched. This plan moves *where they are asked for*, not what they are.

---

## 3. The shape

### 3.1 One noun

| Today | Tomorrow | Why |
|---|---|---|
| `/deployments` → Targets | `/settings` → **Infrastructure** | A workspace machine registry, configured once, beside Git / Cloud / Signing where every other credential is already asked for |
| `/deployments` → Secrets | `/settings` → Infrastructure (groups) + `/apps/[id]/environment` (values) | Secret groups are workspace furniture; a variable belongs to an environment |
| `/deployments` → Services | `/apps/[id]/settings` → Advanced → **How it runs** | The service is the app's deploy config. Shown as the app's, never as its own noun |
| `/deployments` → Deployments feed | `/apps` → **Activity** tab | Workspace-wide history belongs with the workspace-wide app list |
| `/deployments` (route) | 302 → `/apps`, `?tab=targets` → `/settings?tab=infrastructure` | Every shipped pointer keeps landing somewhere true |

Sidebar "Applications" section loses `Deploy History` and holds one item: **Apps**.

### 3.2 The two questions

Every environment answers two, not one:

```
Where it runs   target      kubernetes · docker_swarm · ssh · agent · vercel · railway
How it runs     runtime     container · script · static · managed
```

`runtime` lives in `AppConfig` (`applications/schemas.ts`) and is mirrored into
`servicesDeploy.deployConfig.runtime` at provision time.

| runtime | Means | Valid targets | Pipeline tail | Deploy config |
|---|---|---|---|---|
| `container` (default) | Image built, pushed, pulled, run | all | `docker-build` → `scan` → `docker-push` | today's, unchanged |
| `script` | Build artifacts, ship them, run a process manager | `ssh`, `agent` only | `upload-artifact` (no Dockerfile, no image) | `deployScript` from a **recipe** |
| `static` | Build to files, serve them | `ssh`, `agent`, `vercel` | `publish-static` + `upload-artifact` | `deployScript` that unpacks to a web root |
| `managed` | The provider builds and runs it | `vercel`, `railway` | no image steps | provider ids |

**A runtime a target cannot honour is refused at write time**, not at deploy time — the
`honored: false` precedent from PLAN_11 R3 applies to traffic, where an approximation is
still a deploy; here an approximation is a lie.

### 3.3 Script recipes

`runtime: script` needs a starting script or the flexibility is a blank textarea. Five, in
`applications/recipes.ts`, each a pure function of `(slug, cfg, artifactStyle)`:

- **pm2** — `pm2 startOrReload` an ecosystem entry, `pm2 save`
- **systemd** — write a unit, `systemctl daemon-reload && restart`
- **plain** — nohup/`setsid` a process, pidfile, kill the old one
- **python-venv** — venv create/activate, `pip install -r`, then one of the above
- **custom** — whatever the operator typed; we generate nothing and validate nothing but
  its presence

Each recipe consumes `$IBRAHIM_ARTIFACT_URL`, `$IBRAHIM_APP_ID`, `$IBRAHIM_ENVIRONMENT`,
`$IBRAHIM_RELEASE_VERSION`. The identity block stays (`IDENTITY_SCRIPT_MARKER`) so the
app's Logs and Metrics tabs keep attributing.

Dual control is unchanged and it matters more here: `agent` targets hash the script and an
edit revokes the approval. A recipe change *is* a script change.

### 3.4 Wizard: 4 steps → 2

`app/apps/new/page.tsx` today: `What you're deploying · Where the code lives · Review
configuration · How it gets built`. Step 0 asks a kind that step 1's detection then
answers again.

New: **1. Connect the repo** → **2. Confirm & deploy**. Step 2 is a summary of sentences,
each with an inline `Change`:

```
Next.js app, built with `npm run build`                         Change
Deploys to  prod-cluster  as a container                        Change
Builds on every push to  main                                   Change
```

`Change` on line 2 opens **Where × How** — the only place a technical user has to click,
and the beginner never does because `resolveDefaultTargetId` already answered.

### 3.5 App tabs 11 → 6

```
Overview · Deployments · Observability · Pipeline · Domains · Settings
```

- `Releases` folds into Deployments as a section (what CAN ship, beside what HAS).
- `Logs` + `Metrics` + `Traffic` become sub-tabs of **Observability**; routes stay so
  every deep link survives.
- `Environment` + `Scaling` fold into **Settings** as sections; routes stay.

Nothing is deleted, no route 404s; `AppTabs` groups, and each group's landing page carries
its own sub-nav.

---

## 4. Phases

| Phase | What | Repo | Migration |
|---|---|---|---|
| **S0** ✅ | `runtime` in `AppConfig` + `applications/recipes.ts` + artifact pipeline tail + `deployConfigFor` branch + `assertRuntimeCompatible` on all four write paths + `GET /applications/runtimes` + `POST /applications/runtime-script` | backend | none |
| **S1** ✅ | `components/apps/RunPlacement.tsx` (Where × How + recipe + editable script); the Environment tab and the wizard both use it | frontend | — |
| **S2** ✅ | `/deployments` dismantled: page → `components/deployments/panels.tsx`, targets + secrets + services → `/settings` → Infrastructure, feed → `/apps` → Activity, route redirects by `?tab=` | frontend | — |
| **S3** ✅ | Wizard 4 → 2 steps; step 2 is sentences with per-line `Change` | frontend | — |
| **S4** ✅ | App tabs 11 → 6 groups + a second row for the open group | frontend | — |

S0 ships first because S1 has nothing to ask for without it. S2–S4 are independent of each
other and of S0.

## 5. Definition of done

- A workspace with one `ssh` target can deploy a Node app with **pm2 and no Docker** —
  wizard, no YAML typed, no `/deployments` visit.
- A workspace with a k8s target deploys a container exactly as it does today; every stored
  app keeps working, because `runtime` absent reads as `container`.
- `/deployments` is not in the sidebar and every shipped link into it lands correctly.
- `npm run build` clean in both repos; `test/deployments-agent.test.ts` and the pipeline
  template tests still pass.

---

## 6. What shipped that was not in the plan

**A `{version}` bug, found on the way.** `sshDeployScript` has always written
`docker pull <image>:{version}`, and nothing ever substituted it — `cfg.image` is
interpolated for kubernetes, Swarm and Railway, but the ssh and agent drivers ran
the script verbatim. Every application provisioned onto an ssh or agent target
was pulling a tag called `{version}`. Both drivers now substitute, and the agent
does it **after** `hashScript`, so the dual-control approval is still taken on the
stored script and a new release does not void it.

**A registry is no longer required to deploy.** `provisionApplication` refused
outright without `REGISTRY_SERVER`. A `script` or `static` runtime publishes an
artifact the host fetches, so there is no registry in the path and demanding one
would have refused the one shape that needs no container infrastructure at all.

**A runtime can be changed after provisioning.** `reconcileRuntimeConfig` rewrites
the deploy config when the declared runtime moves — but only while the stored
script is still byte-identical to the one we generated for the runtime currently
recorded. The moment an operator has edited it, their script is the answer and a
"reconcile" that discarded it would be data loss.

## 7. Tests

`ibrahim-service/test/applications-runtime.test.ts` — 14 pure assertions: an
absent runtime reads as `container`, `script` on kubernetes is refused, the build
tail swaps to `upload-artifact`, install/build still run for a `script` runtime
with a committed Dockerfile, `static` uploads only the build output while `script`
uploads the checkout, `custom` generates nothing, an operator's script is never
regenerated over, and kubernetes/Swarm configs are untouched by the field.
