# INFRA_STACKS.md — creating infrastructure from Ibrahim, with OpenTofu as the engine

Status: **plan only, nothing built** (2026-11-25). Decisions D1–D4 taken 2026-11-25 (§12). Next free migration: `0105` (`0104_partition_append_only` is the
latest in `ibrahim-service/drizzle`).

Goal: an operator picks a template ("Kubernetes cluster on AWS", "VM with the agent", "managed Postgres"), fills a
short form, reviews a plan with a cost estimate, gets an approval, and the infrastructure is created. Then — and this
is the part no Terraform UI does — every resource the stack created is **registered into the Ibrahim feature that
runs it**: a VM becomes a Fleet Agent node and a deploy target, a cluster becomes a Kubernetes cluster, a database
becomes a data source, and all of it shows in cloud inventory, cost and topology from minute one.

One line: **OpenTofu builds it; Ibrahim runs it.**

---

## 0. Why OpenTofu, and why only for this

Terraform/OpenTofu is the established tool for *creating* long-lived infrastructure from a declared end state. It is
not a CI system, a deploy engine, a host runtime or an observability tool, so it replaces none of Ibrahim's other
modules. It is the right engine for exactly one job here: provisioning a **set** of related cloud resources
(network + cluster + database + DNS) that must be created, changed and destroyed together.

| Question | Answer |
|---|---|
| Terraform or OpenTofu? | **OpenTofu.** Same HCL, same providers, MPL licence. Terraform is BSL since 2023, which restricts embedding it in a commercial product that offers provisioning — that is this feature. |
| Replace `cloud-servers`? | **Not now.** `cloud-servers` (one VM, direct API, seconds) stays for the quick path. Stacks are for multi-resource sets. Revisit in phase S6 (§10). |
| Let users upload any HCL? | **Not in v1.** Curated templates only. Arbitrary HCL means arbitrary providers — third-party code — running beside customer credentials. Bring-your-own module is phase S5, sandboxed and admin-gated. |
| Manage infrastructure the customer already has in Terraform? | **No.** A stack only ever manages what it created. Reading a customer's own state (to warn before an Ibrahim write overwrites a Terraform-managed resource) is a separate, read-only track — §9. |

---

## 1. What already exists (read before building)

| Piece | Where (`ibrahim-service`) | Reused for |
|---|---|---|
| Cloud accounts — `provider` (aws · gcp · azure · digitalocean · linode · cloudflare), credentials in the vault | `db/schema/cloud-accounts.ts`, `cloud-accounts/*` | The credential a stack runs with. No second credential store. |
| Server create for AWS + DigitalOcean: grant checks, preflight (quota · price), `ibrahim:managed` tags, cloud-init with a 1-hour join token | `cloud-servers/*`, `infra/onboarding.ts` | The cloud-init + join-token handoff a stack VM uses to become a node. Tag convention. |
| Second-admin approval, solo-workspace rule | `lib/approvals.ts` | Plan → approve → apply. |
| OIDC tokens (RS256 key in the vault, issuer `PUBLIC_URL/oidc`, `awsRoleArn`) | `pipelines/oidc.ts` | Short-lived cloud credentials for the job instead of handing it a long-lived key. |
| Isolated tool container: pinned image, empty `Env`, no docker socket | `pipelines/scan.ts` (`PIPELINE_SCANNER_IMAGE`) | The runner pattern for `tofu` (§4). |
| List prices (Vantage catalogue) + equivalence | `cloud/catalog.ts`, `capacity/prices.ts` | Cost estimate on the plan screen. |
| Kubernetes cluster registry | `k8s/service.ts` → `createCluster` | Registering a created cluster. |
| Data sources + vault secrets | `data-sources/service.ts` | Registering a created database / bucket. |
| Deploy targets, `resolveDefaultTargetId` | `deployments/*` | A created VM or cluster becoming a deploy target. |
| Cloud inventory, overview findings, topology, blast radius | `cloud/overview.ts`, `cloud-accounts/relations.ts` | Showing stack resources; drift as a finding. |
| Audit log, events store, SSE realtime | `lib/audit.ts`, events, `realtime` | Every plan/apply/destroy audited; live run logs. |

Missing everywhere: any HCL, any state storage, any `tofu` runner, any notion of a resource *set* with one lifecycle.

---

## 2. Principles (each has a precedent here)

1. **Curated templates, typed inputs.** A template declares its inputs as a schema (region from a list, size from the
   catalogue, CIDR validated). The caller sends **values, never HCL** — D3's "a request carries values, never
   structure". The template's HCL is ours, pinned and versioned.
2. **Plan is the preview, and apply applies that plan.** `tofu plan -out` is stored; apply runs **the saved plan
   file**, never a fresh plan. If the inputs or the template version changed since the plan, apply is refused
   (`plan_stale`) — the Cloudflare C4 / k8s apply "drift since preview" rule.
3. **Approval before anything costs money.** Every apply and every destroy needs an **admin** approval through
   `lib/approvals.ts` (D3). A plan is free and editor-gated.
4. **One state per stack, ours, never shared.** Encrypted in our object storage, locked during a run. A customer's
   own Terraform state is never written to.
5. **Ownership is by tag.** Every resource gets `ibrahim:managed=true`, `ibrahim:stack=<id>`,
   `ibrahim:workspace=<id>` (the `cloud-servers` convention). Registration, inventory and destroy all key on it.
6. **Registration is a step, not a side effect.** After apply, outputs are mapped to Ibrahim objects through a
   declared table in the template (§6). A failed registration never fails the apply — the infrastructure exists and
   costs money; the stack says what was not registered and offers a retry (the "PR comment never fails a build" rule).
7. **Destroy unregisters first.** Destroy removes the node, cluster, data source and deploy target it created, then
   runs `tofu destroy`. It refuses while something depends on them (an application deploying to the target) unless
   the operator acknowledges it by name.
8. **Unknown is not zero.** A cost the catalogue cannot price is shown as "not priced", never `$0` (D2).
9. **Editors plan, admins approve (D3).** Planning costs nothing and is editor-gated; every apply and destroy needs an
   admin approval through `lib/approvals.ts`.
10. **Every workspace has a cap (D4).** A plan that would exceed the workspace's stack or resource cap is refused
    before it runs (§8.1).

---

## 3. Concepts

| Term | Meaning |
|---|---|
| **Template** | A versioned, curated OpenTofu module + an input schema + an output→registration map + required cloud permissions. Lives in code, like dashboard and pipeline templates. |
| **Stack** | One instance of a template in a workspace: inputs, cloud account, state, status, the resources it owns. |
| **Run** | One `plan`, `apply`, `destroy` or `refresh` of a stack. Has logs, the plan file, a summary, and an approval when it changes anything. |
| **Registration** | The Ibrahim object a stack output became (node · cluster · data source · deploy target · DNS link). |

### Stack lifecycle

```
draft ─plan→ planned ─approve+apply→ applying ─→ active ─plan→ planned ─apply→ active
                                         │                 │
                                         └─→ failed        └─destroy(approved)→ destroying ─→ destroyed
active ─refresh (scheduled)→ active | drifted
```

---

## 4. The runner

| Concern | Decision |
|---|---|
| Where | A BullMQ queue `infra-stacks`, worker in the existing worker process. One run per stack at a time (Redis lock + the state lock). |
| How | `tofu` in its **own container**: pinned image `INFRA_STACKS_TOFU_IMAGE`, no docker socket, empty base `Env`, read-only template mount, a per-run scratch volume removed at the end — the `scan.ts` shape. |
| Providers | **Pre-baked** into the image with a provider lock file and `plugin_cache_dir`; `-plugin-dir` so `tofu init` never downloads at run time. Only providers in the image can run (aws · google · azurerm · digitalocean · linode · cloudflare · kubernetes · helm · random · tls). |
| Network | Egress allowed to the cloud provider APIs only; the platform's own network and metadata endpoints are blocked (the `guardedFetch` stance). |
| Credentials | AWS: OIDC web-identity token from `pipelines/oidc.ts` + the account's role ARN (preferred), else the vaulted keys. Others: the vaulted key as provider env vars. Written to the container env only, never to the plan file, logs or DB. Log lines are masked. |
| State | `http` backend? No — a **plane-side state endpoint** is a second API to secure. Use the S3 backend against our object storage, key `infra-stacks/<workspace>/<stack>/terraform.tfstate`, server-side encryption, a short-lived presigned/scoped credential per run, lock in Redis. State versions kept (last 20) for recovery. |
| Plan | `tofu plan -out=plan.bin` + `tofu show -json plan.bin` → stored. The JSON is what the UI renders; the binary is what apply consumes. |
| Timeouts | Per run `INFRA_STACKS_RUN_TIMEOUT_MINUTES` (default 60; EKS/GKE take ~15–20). On timeout: the run is `failed`, the state lock is released, the stack is marked `needs_attention` — never silently retried, since a half-applied stack needs a human. |
| Logs | Streamed line by line to the events store + SSE (`infra-stacks:run:<id>`), the way deployment logs stream. |

---

## 5. Templates (v1 catalogue)

| Id | Provider | Creates | Main inputs |
|---|---|---|---|
| `vm-agent` | aws · digitalocean · linode · gcp · azure | VPC/network (or default), firewall, one or N VMs with cloud-init installing the agent | region, size (from catalogue), count, disk, ssh key (optional), open ports |
| `k8s-cluster` | aws (EKS) · digitalocean (DOKS) · gcp (GKE) · azure (AKS) · linode (LKE) | network, managed cluster, one node pool, ingress-nginx + cert-manager via helm | region, k8s version, node size, min/max nodes |
| `postgres` | aws (RDS) · digitalocean · gcp (Cloud SQL) · azure | managed Postgres, private networking where available, generated password | region, size, storage GB, version, backups on/off |
| `bucket` | aws (S3) · cloudflare (R2) · digitalocean (Spaces) · gcp · azure | bucket, lifecycle rule, access key scoped to it | name, region, retention days |
| `dns-zone` | cloudflare | zone or records for an existing zone | domain, records |
| `app-env` (composite) | aws · digitalocean | `k8s-cluster` + `postgres` + `bucket` + DNS in one stack | combines the above |

Each template ships:
- `main.tf` / `variables.tf` / `outputs.tf`, version-pinned providers
- `template.json`: input schema (labels, defaults, which inputs come from the catalogue), the **registration map**
  (§6), the cloud permissions it needs (checked before plan, the `cloud-servers` grant-check pattern), and whether it
  can change in place or only replace
- a test: `tofu validate` + a plan against a mocked provider in CI

---

## 6. Integration points — where the outputs go

The core of this plan. Each template output that has a registration is turned into an Ibrahim object **by the
owning module's own service function**, as the user who approved the apply, so that module's role checks and
validation run (the PLAN_9 N6 "approve executes the owning module's function" rule).

| Template output | Registered via | Becomes | Then available in |
|---|---|---|---|
| `vm.*` (instance id, public/private IP) + cloud-init join token | `infra/onboarding.ts` — join token minted **before** apply and passed as a sensitive input; the node enrols itself | Fleet Agent node (`infra_nodes`, `onboarding` = stack id) | `/infrastructure`, terminal, files, metrics, Auto-Fix, BARE_HOST web hosting |
| same VM, once enrolled | `deploy_targets` insert, type `agent` | Deploy target (first one in the workspace takes `is_default`) | `/apps` → New application, environments |
| `cluster.kubeconfig` (sensitive), `cluster.endpoint` | `k8s/service.ts` → `createCluster`, kubeconfig to the vault | Kubernetes cluster | `/kubernetes/*`, workload insights, cost, capacity forecast |
| same cluster | `deploy_targets` insert, type `kubernetes`, `k8s_clusters.deploy_target_id` | Deploy target | `/apps` deploys, previews, canary |
| `db.host/port/name/user/password` | `data-sources/service.ts` create, type `postgresql` (password to the vault) | Data source | SQL Discover/Console, datasets, dashboards, SQL APIs |
| `bucket.name/endpoint/keys` | data-sources create, type `aws_s3` · `cloudflare_r2` · `minio` | Object-storage source | dataset uploads/URIs, backups (BARE_HOST §6) |
| `dns.zone_id/records` | link to the Cloudflare cloud account | Zone in `/cloudflare` | app domains, DNS, firewall, analytics |
| every resource (tags) | nothing to write — `cloud/overview.ts` reads tags | Inventory rows grouped by stack | `/cloud` inventory, cost by tag `ibrahim:stack`, topology, blast radius |
| app endpoint / health URL (composite) | `observe` monitored service | Monitored service | `/observe`, SLO, alerts |

Rules:
- A registration records `{ stackId, output, objectType, objectId }` (table in §8) so destroy knows what to remove
  and the stack page can link to each object.
- An object created by a stack shows a **"Created by stack <name>"** chip on its own page, and edits that the stack
  owns (e.g. deleting the cluster from `/kubernetes`) point to the stack instead.
- Sensitive outputs (`kubeconfig`, passwords, keys) go straight to the vault and are never stored in `infra_stack_runs`
  or shown in logs; `tofu output -json` is read in the container and only non-sensitive values leave it in clear.

---

## 7. Plan screen (what the approver sees)

| Section | Source |
|---|---|
| Summary sentence: "Creates 14 resources in ap-southeast-1, changes 0, destroys 0" | plan JSON |
| Resource list grouped by type, each with create · update · replace · delete | plan JSON `resource_changes` |
| **Replaces** and **deletes** called out at the top in `error` tone | plan JSON |
| Monthly cost estimate per resource + total, with "not priced" rows named (D2: managed-k8s control-plane fees, load balancers, egress, and anything else Vantage does not list) | Vantage catalogue (`cloud/catalog.ts`); list price, labelled as such. The total says "+ N items not priced" whenever any row is unpriced, never a total that looks complete |
| Workspace cap check: "2 of 5 stacks · 14 + 14 of 200 resources" | §8.1 |
| What will be registered in Ibrahim (node, cluster, data source…) | template registration map |
| Permissions check result | grant check |
| Approve / reject (second admin) | `lib/approvals.ts` |

---

## 8. Data model (migration `0105`)

| Table | Key columns |
|---|---|
| `infra_stacks` | `id`, `workspace_id`, `name`, `template_id`, `template_version`, `cloud_account_id`, `inputs` jsonb (non-sensitive only), `status` (`draft · planned · applying · active · drifted · failed · needs_attention · destroying · destroyed`), `state_key`, `last_applied_run_id`, `created_by`, timestamps |
| `infra_stack_runs` | `id`, `stack_id`, `kind` (`plan · apply · destroy · refresh`), `status`, `plan_key` (object storage), `plan_summary` jsonb (counts + resource changes, no secrets), `cost_estimate` jsonb, `inputs_hash`, `template_version`, `approval_id`, `started_by`, `started_at`, `finished_at`, `error` |
| `infra_stack_resources` | `stack_id`, `address` (`module.x.aws_instance.y`), `provider_type`, `cloud_id`, `region` — refreshed after every apply/refresh, read by inventory and destroy |
| `infra_stack_registrations` | `stack_id`, `output`, `object_type` (`infra_node · k8s_cluster · data_source · deploy_target · monitored_service · cloudflare_zone`), `object_id`, `status` (`registered · failed · removed`), `error` |

State files and plan binaries live in object storage, not Postgres.

### 8.1 Workspace caps (D4)

Three nullable columns on the shipped `workspace_limits` table (MULTI_TENANT T1.6's table, already used by telemetry
limits) — not a new table:

| Column | Default when `null` (env) | Checked |
|---|---|---|
| `infra_max_active_stacks` | `INFRA_STACKS_DEFAULT_MAX_STACKS` = 5 | at plan, for a new stack. `destroyed` stacks do not count |
| `infra_max_resources` | `INFRA_STACKS_DEFAULT_MAX_RESOURCES` = 200 | at plan: current resources across active stacks + this plan's creates − its deletes |
| `infra_max_monthly_estimate` | `INFRA_STACKS_DEFAULT_MAX_MONTHLY_USD` = unset (no cap) | at plan, against the **priced** part of the estimate; the refusal says unpriced items are not counted |

Rules:
- Over a cap ⇒ the plan is refused with `409 stack_limit_reached`, naming the cap, the current usage and the number
  the plan would reach. The cap is checked again at apply, since another stack may have been applied in between.
- Destroy and refresh are never refused by a cap — a cap must never stop someone reducing their bill.
- **Same rule as telemetry limits: no workspace write route.** A workspace admin raising their own cap would make it
  decorative, so caps are set by the platform operator (a row in `workspace_limits`); the stacks page shows the cap
  and current usage read-only.

---

## 9. Side track — respecting the customer's own Terraform (read-only)

Separate from stacks and smaller. Many customers already manage DNS, clusters and servers with their own Terraform.
If an operator edits one of those in Ibrahim, the next `terraform apply` silently reverts it.

| Step | What |
|---|---|
| T1 | A cloud account can name a **Terraform state location** (S3/GCS/Azure blob key, or Terraform Cloud workspace + token in the vault). Read-only. |
| T2 | A scheduled read parses the state and maps resources to Ibrahim objects by cloud id (Cloudflare record id, instance id, cluster name). |
| T3 | Those objects show **"Managed by Terraform: `module.dns.cloudflare_record.api`"**, and Ibrahim write paths (Cloudflare DNS/firewall, k8s apply, cloud-servers) **warn and require an acknowledgement** before changing them. |
| T4 | CI step-library item `terraform-plan`: runs `tofu`/`terraform plan` in a pipeline and puts the plan in the PR comment. `apply` is a shipping step (approval, never on fork PRs). Uses the shipped OIDC tokens. |

Never: writing to the customer's state, running their apply from the platform outside a pipeline they wrote.

---

## 10. Phases

| Phase | Scope | Done when |
|---|---|---|
| **S0 — runner** | `tofu` image with pre-baked providers, `infra-stacks` queue, state in object storage + Redis lock, plan/apply/destroy for a stack, log streaming, migration `0105` (incl. the §8.1 cap columns), editor-plan / admin-approve. One template: `vm-agent` on **DigitalOcean** (D1). No registration yet. | A DO droplet is planned, approved, applied and destroyed from the API; state survives a worker restart; a second run on the same stack waits for the lock. |
| **S1 — registration + UI** | `/infra-stacks` list + new-stack wizard (template → account → inputs → plan screen → approve), stack detail (resources, runs, registrations). Registration for `vm-agent` → node → deploy target. "Created by stack" chip. | A VM created from the UI enrols as a Fleet node and an application deploys to it with no other step. |
| **S2 — more templates** | Provider order (D1): finish every template on **DigitalOcean** (`k8s-cluster` = DOKS, `postgres`, `bucket` = Spaces) → **AWS** (EC2, EKS, RDS, S3) → **GCP** (Compute, GKE, Cloud SQL, GCS). `dns-zone` on Cloudflare alongside DO. Linode and Azure after GCP, not scheduled. Registrations, permission pre-checks and the cost estimate (with "not priced" rows) per template. | Each template plans/applies/destroys in a real account (manual check, recorded in this doc), provider by provider in that order. |
| **S3 — changes + drift** | Edit inputs → plan → apply on an active stack; replace/delete callouts; scheduled `refresh` (`INFRA_STACKS_REFRESH_HOURS`, default 24) → `drifted` + a Cloud Overview finding; template version upgrade with a plan. | Changing a node pool size from the UI updates the cluster; a resource edited in the cloud console shows as drift within a refresh. |
| **S4 — composite + assistant** | `app-env` composite template; assistant read tools (`listStacks`, `getStackRun`) and a **draft** tool that proposes a stack (inputs only) for human approval — never an apply. | "Give me a staging environment on DO" → a proposed stack the user reviews and approves. |
| **S5 — bring-your-own module** | Admin uploads/links a module (git ref, pinned commit); provider allow-list enforced at `init`; same sandbox; registration map written by the admin. | A custom module runs only with allow-listed providers; an unknown provider is refused before any credential is injected. |
| **S6 — revisit `cloud-servers`** | Decide whether single-VM create moves onto `vm-agent` (one engine) or stays direct (faster). Data: run times and failure rates from S0–S3. | A written decision here. |
| **T1–T4** (§9) | Read-only customer Terraform awareness + `terraform-plan` CI step. Independent of S-phases; can run in parallel. | An Ibrahim DNS edit on a Terraform-managed record asks for acknowledgement. |

---

## 11. Refused on purpose

- **Our own provisioning engine** (HCL parser, state format, providers). OpenTofu exists.
- **Terraform (BSL) embedded.** OpenTofu only.
- **Arbitrary HCL in v1.** Curated templates until S5's sandbox and allow-list exist.
- **Runtime provider downloads.** Pre-baked image only.
- **Apply without a stored plan**, or a plan applied after its inputs or template changed.
- **Writing to or adopting a customer's existing Terraform state.** Read-only awareness only (§9).
- **App deploys through Terraform.** Deploys stay on the deployment runner (canary, rollback, drain); a stack makes
  the target, it does not ship releases.
- **Generating HCL from things built in Ibrahim** ("export as Terraform"). Half-correct HCL is worse than none.
- **The assistant applying anything.** Draft only; a human approves.

---

## 12. Decisions (2026-11-25)

| # | Question | Decision |
|---|---|---|
| D1 | Provider order | **DigitalOcean first, AWS second, Google Cloud third.** Linode and Azure later, unscheduled. |
| D2 | Costs the catalogue cannot price (managed-k8s control plane, load balancers, egress) | **Shown as "not priced".** No static price table; the total always says how many items it leaves out. |
| D3 | Who may create stacks | **Editors plan, admins approve** every apply and destroy. |
| D4 | Per-workspace cap | **Yes**: max active stacks, max resources, optional monthly estimate cap, on `workspace_limits`, operator-set (§8.1). |
