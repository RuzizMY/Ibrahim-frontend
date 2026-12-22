# Deploying an application — what to prepare, per target type

Ibrahim never installs or runs a runtime for you. Every deploy target is a
**credential plus an address**: the platform is a client of a cluster, a host or
a provider that already exists. This document is what you have to have in place
before `Deploy` can succeed, one section per target type.

Source of truth in the backend: `src/modules/deployments/drivers.ts` (kubernetes ·
ssh), `swarm.ts`, `agent.ts`, `providers.ts` (Vercel · Railway), and
`src/modules/applications/provision.ts` for what an Application writes into the
deploy service.

---

## 1. What "Deploy" actually does

```
git push / Deploy button
   → pipeline run          build the image in a Docker container, push it to the registry
   → release               one immutable row: version, commit, image digest
   → deployment            one deploy driver call against the environment's target
   → traffic router        optional; moves users from the old release to the new one
```

Both halves have their own prerequisites. The build half is the same for every
target; only the second half differs.

From PLAN_14 onward, keep two concepts separate:

| Concept | Meaning | Example |
|---|---|---|
| **Deploy target** | Where the app runs | Kubernetes cluster, Swarm manager, SSH host, Fleet Agent host |
| **Traffic router** | How users reach one release or another | Kubernetes ingress, AWS ALB target groups, host proxy, none |

An AWS ALB is **not** a deploy target. It does not run the app. It is the router
in front of the app, so it is configured once on the environment and every deploy
reuses it.

---

## 2. Prerequisites shared by every target

| What | Why | Where |
|---|---|---|
| **A Docker daemon the API server can reach** | Every pipeline job, every sidecar service and every scan runs as a container. `new Docker()` autodetects the socket, so `DOCKER_HOST` is honoured — a remote daemon works | `PIPELINE_*` env, `pipelines/dockerhost.ts` |
| **A container registry** | The image has to be pullable from wherever it will run. Blank `REGISTRY_SERVER` makes provisioning refuse rather than build something nothing can pull | `REGISTRY_SERVER`, `REGISTRY_USERNAME`, `REGISTRY_PASSWORD`, or `REGISTRY_DRIVER=harbor` + `REGISTRY_HARBOR_API` |
| **A git connection** | `/settings` → Git. One connection is an account (a PAT), not a repository — every repo the token can see becomes importable | `git_connections` |
| **A reachable `PUBLIC_URL`** | The repo webhook is installed against it; without it, push-to-deploy never fires and only the manual Deploy button works | `PUBLIC_URL` |
| **A deploy target on the environment** | `POST /applications/:id/deploy` refuses with `target_required` when the environment has none and the workspace has no default | `/settings` → Infrastructure → Deploy targets |

Image-only applications (no repository) skip the build half entirely and still
need everything in the second column of the table below.

---

## 3. Which machine does it deploy to?

There is no single "server" field, because the six target types name a machine in
six different ways — and two of them do not name one at all.

| Target | How the machine is named | Do you type an IP? |
|---|---|---|
| kubernetes | the **kubeconfig** carries the API server URL, and the cluster schedules the pod onto whichever node it likes | no |
| ssh | `config.host` + `config.user` (+ port) | yes — hostname or IP |
| docker_swarm | `config.host` = a **manager** node; the swarm then places tasks across the cluster | yes — hostname or IP of the manager |
| agent | a dropdown of enrolled Fleet Agent nodes; the agent dialled us, so we already know how to reach it | no |
| vercel | `config.project` — Vercel owns the machines | no |
| railway | the service + environment ids on the deployable service | no |

Two consequences worth stating:

- **We never scan or discover servers.** A host becomes deployable because you
  enrolled an agent on it, or because you typed its address into an ssh or swarm
  target. Nothing else makes a machine visible to the platform.
- **The address must be reachable from the API server**, not from your browser.
  A private host is legitimate — that is what the workspace egress allow-list is
  for (`/settings` → Server Egress); the swarm driver runs `config.host` through
  the same SSRF guard every other outbound target goes through.

---

## 4. How the app actually runs — a container by default

Every container target runs **the image the pipeline built**. Nothing runs your
source on the host, and nothing supervises processes with pm2, systemd or
forever.

```
build job (a container)         install → test → build → publish-static
   → Dockerfile                 the repo's own, or one generated for the stack
   → docker-build + push        an OCI image in the registry
   → deploy                     docker run / a k8s Deployment / a swarm service
```

**The Dockerfile.** If the repository has one, it is used unchanged. If it does
not, the build writes one (`applications/templates.ts` → `generateDockerfile`):

| Detected stack | Generated image |
|---|---|
| node (incl. Next.js, Nuxt, Vite, Express) | `node:<major>-slim`, `COPY . .`, `EXPOSE <port>`, `CMD <start command>` (default `npm start`) |
| python | `python:3.12-slim` + `pip install -r requirements.txt` |
| go | `debian:bookworm-slim` |
| java | `eclipse-temurin:21-jre` |
| static | `nginx:alpine`, files under `/usr/share/nginx/html` |

The Dockerfile is written **after** install/build have already run in the job
container, so `COPY . .` picks up `node_modules` and `.next` — the image is the
built workspace, not a second build.

**So a Next.js app runs as `next start` (whatever your `start` script is) as PID
1 in a container.** Restarts are the runtime's job, not a process manager's:

| Target | What restarts a crashed app |
|---|---|
| agent · ssh | `docker run --restart unless-stopped` |
| kubernetes | the kubelet, per the Deployment's pod spec |
| docker_swarm | the swarm scheduler re-creates the task |
| vercel · railway | the provider |

No process manager is involved in any of this: nothing generated by the platform
starts your app with pm2, systemd or forever. (You can deliberately choose that
instead — see §5 — and load shedding can separately stop and restart a
pm2-managed service you already run yourself on a Fleet Agent host.)

**Next.js specifics**: the pipeline exports `ASSET_PREFIX` /
`NEXT_PUBLIC_ASSET_PREFIX` into the build step and publishes `.next/static` to
the per-release asset store, so the previous release's hashed files keep being
served after a new one goes live. A repo whose config never reads that variable
is simply unaffected.

## 5. Deploying without containers (pm2 · systemd · plain files)

An `ssh` or `agent` target runs **whatever shell script is in the service's
`deployConfig.deployScript`** — Docker appears there only because the generated
script used to. Since PLAN_13 this is a question the product asks: on
`/apps/[id]/environment` → **How it runs**, pick **Process on the host** and a
recipe (pm2 · systemd · plain process · python venv · write it myself). The rest
of the platform is unchanged: timeline, health checks, rollback, releases, drain
and the deployment log all work the same way.

The generated script is a starting point and is yours to edit; once you have
edited it the platform never regenerates over it. Picking **Write it myself**
generates nothing at all.

What the script gets, exported ahead of it:

| Variable | What it is |
|---|---|
| every environment variable and secret group of that environment | your own config |
| `IBRAHIM_ENVIRONMENT` · `IBRAHIM_VERSION` · `IBRAHIM_COMMIT_SHA` · `IBRAHIM_DEPLOYMENT_ID` | which release this is |
| `IBRAHIM_ARTIFACT_URL` · `IBRAHIM_ARTIFACT_NAME` · `IBRAHIM_ARTIFACT_SHA256` | the release's single build output, presigned for the length of the rollout |
| `IBRAHIM_ARTIFACTS` | a JSON array of `{name, url, sha256, sizeBytes}` — **always** the complete answer |
| `IBRAHIM_APP_ID` · `OTEL_*` | the application identity, so logs and traces still correlate |

**When a build produced more than one artifact, the singular variables are not
set.** "The artifact" has no meaning then, and picking the first would silently
deploy whichever one the pipeline happened to upload first — use
`IBRAHIM_ARTIFACTS` and pick by name. The URLs are bearer credentials: they are
never written to the deployment log (only artifact names are), and the agent
audit row stores a hash of the command, not its body.

**The pipeline has to upload one — and choosing the runtime does that for you.**
A `script` or `static` runtime ends the build job with `upload-artifact` instead
of `docker-build` + `docker-push`, so no registry is in the path and
`REGISTRY_SERVER` is not required. `script` ships the whole checkout (the process
runs from it); `static` ships only what the build wrote. A pipeline you edited by
hand still needs the swap made by hand.

A pm2 deploy script, in full — this is close to what the **pm2** recipe
generates:

```sh
set -e
curl -fsSL "$IBRAHIM_ARTIFACT_URL" -o /tmp/app.tgz
echo "$IBRAHIM_ARTIFACT_SHA256  /tmp/app.tgz" | sha256sum -c -
rm -rf /srv/app.new && mkdir -p /srv/app.new
tar xzf /tmp/app.tgz -C /srv/app.new
ln -sfn /srv/app.new /srv/app
cd /srv/app && pm2 reload ecosystem.config.js --update-env || pm2 start ecosystem.config.js
```

systemd is the same shape with `systemctl restart <unit>` on the last line.

Two limits worth knowing before you choose this:

- **The build still runs in containers.** Every pipeline job is a container on
  the runner host — that is the platform's own runtime, not your application's,
  and it does not change with the target.
- **Kubernetes and Swarm targets are containers by definition.** This section is
  about `ssh` and `agent` only, and the runtime picker refuses the combination
  rather than accepting a configuration whose only outcome is a failed release.
  Vercel and Railway never touch Docker at all; they run whatever their own build
  produces.

---

## 6. Kubernetes

**We do not install Kubernetes and we do not run a control plane.** The driver
loads a kubeconfig out of the vault and talks to the API server
(`@kubernetes/client-node`). A single-node k3s / minikube / kubeadm box is a
perfectly good target — install it yourself, then paste its kubeconfig. Ibrahim
never counts nodes.

**Prepare**

1. A cluster, any size, reachable from the API server's network.
2. A kubeconfig whose user can, in the target namespace: get/create/patch
   `deployments`, get/create `services`, get/create `secrets`, and list
   `ingressclasses` (the traffic-routing probe). Domains additionally need
   `ingresses`; autoscaling needs `horizontalpodautoscalers`.
3. The namespace itself — `test()` reads it and fails if it does not exist.

**Target fields** — `secrets.kubeconfig` (required), `config.namespace`
(default `default`), `config.context` (optional; otherwise the kubeconfig's
current context).

**What Ibrahim creates for you**

- The image pull secret `ibrahim-registry` in the namespace, at provision time.
- **The Deployment itself, on first deploy, when it does not exist** — one
  container named after the app, the detected port, a TCP readiness probe, one
  replica, the pull secret. A ClusterIP Service on the same name and port is
  created alongside it, but only on that create path: a Deployment somebody else
  wrote is left exactly as it is, and only its image is patched.
- The Ingress + `cert-manager` annotation when you add a domain
  (`APP_ACME_CLUSTER_ISSUER` must name an issuer for TLS to be requested).
- An HPA when you switch on autoscaling.

**What it never does**: install a controller, an ingress, cert-manager or a
registry; pick a storage class; create the namespace.

**Traffic**: real weighted canaries when `ingress-nginx` or Traefik is installed
(probed on `Test` and cached on the target). Anything else falls back to
scaling replicas and reports `honored: false` — the strip says "2 of 5
instances", never "40% of traffic".

---

## 7. Fleet Agent (`agent`)

Deploy onto a host that already runs an Ibrahim agent, over the signed command
channel — no inbound sshd, no second key.

**Prepare**

1. The agent enrolled on that host and online (`/infrastructure`).
2. Docker installed on the host, and the agent's user able to use it.
3. The node policy must allow `run-script`. `Test` reports this rather than
   claiming `ok` in front of a locked door.
4. If the node policy keeps `run-script` under dual control (the default), an
   admin who is **not** the service's creator approves it in advance:
   `/apps/[id]/environment` (or `/settings` → Infrastructure → Deploy services) → the service card. The approval is pinned to a
   hash of the script, so editing the script revokes it and the next deploy
   fails closed with `approval_required`.
5. **The host must be able to pull the image.** The generated script runs
   `docker pull` with whatever credentials the host already holds — `docker
   login` on that host for a private registry.

**Target fields** — `config.nodeId` (an enrolled node), optional `config.cwd`
(absolute). **No secret**: the credential is the node's enrollment.

**What runs**: `docker pull` → `docker rm -f <slug>` → `docker run -d --name
<slug> -p <port>:<port>` with the application identity env injected. One host,
one container.

**Traffic**: by itself, `none`. There is no weight to honour, and the driver says
so. When the environment has an external traffic router such as `aws_alb`, the
driver must run the new release beside the old one (versioned container/process,
different host port), then let the router shift traffic before the old release is
drained. Autoscaling and domains are Kubernetes-only; the app's scaling tab says
as much.

**Note**: `run-script` returns one result when the script finishes, so the
deployment log fills in at the end rather than streaming.

---

## 8. SSH

Identical to the agent path, reached over sshd instead of the command channel.
Use it for a host you do not want to enroll.

**Prepare**

1. Docker on the host, usable by the SSH user without an interactive password
   (`sudo` prompts will hang the script).
2. `docker login` on the host for a private registry.
3. A key or password for that user.

**Target fields** — `config.host`, `config.user` (both required),
`config.port` (optional, default 22), and `secrets.sshKey` **or**
`secrets.sshPassword` — the dialog's toggle picks one, and only that one is
sent.

Env is passed as an inline `export` prefix, because `AcceptEnv` is usually
locked down. Traffic is the same as agent: by itself `none`; with an external
router the SSH script must start a versioned release on a new port and leave the
current one running until the router promotes the new target group.

---

## 9. Docker Swarm

**Prepare**

1. An initialised swarm and a **manager** node to talk to.
2. The manager's Docker API reachable from the API server. Plain
   `:2375` works but is unauthenticated — prefer TLS on `:2376`.
3. Client TLS material: all three of `dockerCa`, `dockerCert`, `dockerKey`, or
   none. A partial set is refused at target creation, because a half-configured
   mTLS client fails at connect time with an error that names nothing.
4. A private registry needs `docker login` on the manager — no registry auth is
   sent with the service spec.

**Target fields** — `config.host` (required), `config.port` (default 2376 with
TLS, 2375 without), the three TLS secrets.

**What Ibrahim creates for you**: the Swarm service itself, on first deploy,
when it does not exist — image, one replica, the published port on the ingress
mesh, the identity labels and env. After that a deploy is a spec **update**:
the existing spec is read and edited, never replaced wholesale, so networks,
mounts, secrets and placement constraints survive.

**Traffic**: `replicas`. Swarm's mesh balances evenly across a service's tasks,
so a "weight" is approximated by task count and reported as unhonoured.

With an external `aws_alb` router, prefer two Swarm services during rollout:
`<service>-stable` and `<service>-canary`, each registered in a separate target
group. The ALB rule owns the actual user-facing weight; Swarm replica counts only
own capacity inside each color.

---

## 10. Vercel

**Prepare** — a Vercel account, a project, and an API token.

**Target fields** — `secrets.token` (required), `config.project`,
`config.teamId` (optional; also settable per service).

Anything that is not the production environment deploys as a **preview**, and
promotion is an alias move over the same immutable deployment — the same
"never rebuild between environments" rule the container targets follow.

**Traffic**: `none` — Vercel cannot split traffic by weight.

---

## 11. Railway

**Prepare** — a Railway account, a service and an environment inside a project,
and an API token.

**Target fields** — `secrets.token` (required), `config.serviceId`,
`config.environmentId` (both required before an application can be provisioned
onto this target — provisioning refuses with `railway_ids_required` rather than
failing mid-deploy). A deployable service may override either in its own
`deployConfig`.

**Traffic**: `none`.

---

## 12. Capability matrix

| | kubernetes | agent | ssh | docker_swarm | vercel | railway |
|---|---|---|---|---|---|---|
| Weighted canary | ingress-nginx / Traefik | with external router | with external router | approximated by task count, or external router | ✗ | ✗ |
| Canary metric analysis | ✓ | ✗ | ✗ | over an approximated shift | ✗ | ✗ |
| Instances / autoscale (HPA) | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| Domains + SSL (cert-manager) | ✓ | manual DNS | manual DNS | manual DNS | provider | provider |
| Graceful drain | preStop + grace period | ✗ | ✗ | stop grace period | provider | provider |
| Workload created for you | ✓ (first deploy) | container per deploy | container per deploy | ✓ (first deploy) | provider | provider |
| Credential | kubeconfig | node enrollment | ssh key/password | docker TLS | API token | API token |

Analysis itself is target-agnostic — it reads `ibrahim-traces` server spans, or
the `requests`/`errors`/`latency` metric keys — but it can only judge a shift
that actually happened, so on a `none`-routing target there is nothing to judge.

---

## 12.1 Traffic routers

Traffic routers are configured once per application environment. The UI asks for
the outcome:

| User choice | Router config | What deploys do |
|---|---|---|
| Instant deploy | `{ type: "none", strategy: "instant" }` | Current driver behavior |
| Zero-downtime update | `{ type: "none", strategy: "rolling" }` | Use the runtime's native rolling behavior when it has one |
| Gradual rollout | `{ type: "aws_alb", strategy: "gradual", preset, aws }` or k8s ingress | Start new beside old, shift traffic in steps, then drain old |

The environment stores the router, not the deployment:

```json
{
  "type": "aws_alb",
  "strategy": "gradual",
  "preset": "5-25-50-100",
  "autoRollback": true,
  "healthCheckPath": "/",
  "aws": {
    "cloudAccountId": "cloud-account-id",
    "region": "ap-southeast-1",
    "ruleArn": "arn:aws:elasticloadbalancing:...",
    "stableTargetGroupArn": "arn:aws:elasticloadbalancing:...:targetgroup/app-blue/...",
    "canaryTargetGroupArn": "arn:aws:elasticloadbalancing:...:targetgroup/app-green/..."
  }
}
```

`cloudAccountId` points at the existing vault-backed AWS cloud account. Do not
put AWS access keys on the application or the deploy target.

### AWS ALB router driver

Required IAM actions on the selected AWS cloud account:

- `elasticloadbalancing:RegisterTargets`
- `elasticloadbalancing:DeregisterTargets`
- `elasticloadbalancing:DescribeTargetHealth`
- `elasticloadbalancing:DescribeRules`
- `elasticloadbalancing:ModifyRule`
- `elasticloadbalancing:ModifyListener` when the default listener action is used

For SSH/Agent runtimes, a gradual deployment must be versioned:

```
old: myapp-v104 on hostA:4104, stable target group
new: myapp-v105 on hostA:4105, canary target group
```

The rollout state machine:

1. Build and create the immutable release.
2. Start the new version without stopping the current version.
3. Register the new host:port in `canaryTargetGroupArn`.
4. Poll `DescribeTargetHealth` until every required new target is healthy.
5. Use `ModifyRule` to set target-group weights, according to the preset.
6. After each step, run health/metric analysis. On failure, set stable to `100`
   and canary to `0`, then deregister the canary targets.
7. At `100%` canary, swap logical colors in Ibrahim's state: the canary target
   group is now stable for the environment.
8. Deregister the old targets and wait for ALB draining before stopping the old
   release.

Never shift traffic into an empty or unhealthy target group. ALB weighted target
groups do not automatically fail over from an unhealthy weighted group to a
healthy one, so the rollout controller must own that safety check.

---

## 13. What the "New target" dialog covers, and what it does not

`/settings` → Infrastructure → **New target** asks per type — the fields are the
ones the driver validates, so a target created there connects:

| Type | Dialog asks |
|---|---|
| kubernetes | kubeconfig (YAML), namespace, context |
| ssh | **private key or password** (a toggle — one or the other, never both), host, user, port |
| docker_swarm | manager host, port, CA + client cert + client key (all three or none) |
| agent | a dropdown of **enrolled** nodes, optional working directory — no secret |
| vercel | token, project, team id |
| railway | token, **service id, environment id** |

Press **Test** before saving anything else: it opens a real connection
(kubernetes reads the version and the namespace; swarm inspects the swarm; agent
checks enrollment, liveness and whether the node policy allows `run-script`).

Two things the dialog deliberately does not do:

1. **It does not edit an existing target's secret.** Rotating a credential is a
   `PATCH`; the dialog creates.
2. **It does not name a per-service destination.** A target says which Vercel
   project or Railway service+environment an application deploys to, because one
   of those IS one application — the way one Kubernetes Deployment is. A
   deployable service can still override either, under **Config** on its card.

Everything a driver reads out of a service's `deployConfig` is editable from
`/apps/[id]/environment` (or `/settings` → Infrastructure → Deploy services) → **Config**: the k8s deployment/container/image or a
raw manifest, the ssh and agent scripts, swarm's service name and ports, and the
provider ids. Blank fields are removed, keys the form does not know are kept
untouched, and editing a script warns that it revokes the approval pinned to its
hash.

For Vercel and Railway an API token is the only supported credential — no OAuth
app, no CLI login. Both are read from the vault; nothing is stored in the browser.

---

## 14. First-deploy failures and what they mean

| Symptom | Cause | Fix |
|---|---|---|
| `registry_unconfigured` | `REGISTRY_SERVER` is blank | configure the registry before provisioning |
| `target_required` | environment has no target and the workspace has no default | pick one on the Environment tab, or flag a workspace default under `/settings` → Infrastructure → Deploy targets |
| `ImagePullBackOff` / `pull access denied` | the runtime cannot authenticate to the registry | k8s: check the `ibrahim-registry` secret; host targets: `docker login` on the host or manager |
| `approval_required` (agent) | dual control, or the deploy script changed after approval | re-approve on the service card, as an admin who is not the creator |
| `kubernetes deployConfig requires { deployment, image }` | a hand-written deploy service missing fields | set them on the service, or supply `deployConfig.manifest` |
| `docker_swarm deployConfig requires { service, image }` | a swarm service provisioned before the config shape was fixed | re-run provisioning (Deploy) — it repairs the config in place, as long as the script is still the generated one |
| `railway_ids_required` | the Railway target names no service + environment | fill both on the target under `/settings` → Infrastructure → Deploy targets |
| `railway deployConfig requires { serviceId, environmentId }` | a hand-made service whose config has neither, on a target that has neither | set them on the service (**Config**) or the target |
| `vercel deployConfig requires { project }` | neither the target nor the service names a project | fill `config.project` on the target, or the service's **Config** |
| ssh script hangs to timeout | `sudo` or a host key prompt waiting for a human | make the user's docker access non-interactive |
