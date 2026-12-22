# APP_STORAGE — persistent storage for applications

Status: **S1–S3 built** (2026-12-03; migration `0105` not yet applied to Supabase); S4 not started. Kubernetes first (S1–S3); host targets later (S4).

## 1. Problem

An application deployed to a `kubernetes` target can't keep files. `newDeploymentBody` and
`deploymentPatch` in `ibrahim-service/src/modules/deployments/drivers.ts` write an image, a port, env
(`envFrom` Secret), resources and a pull secret. They write **no** `volumes`, `volumeMounts` or
PersistentVolumeClaim. Uploads, SQLite files and anything else written to disk disappear on every
redeploy, restart or reschedule.

The only way around it today is a PVC and volumes added by hand through `/kubernetes` → Apply manifest
and Edit YAML. They survive because a redeploy only patches the image. Nothing on the app knows they
exist, and nothing stops the next rolling update from deadlocking on them (§4).

## 2. Shape

A **volume** belongs to one application and one **environment**. Staging never mounts production's
data: the same rule as `env-workload.ts`, where every slot gets its own workload.

```
app_volumes (migration 0105)
  id, workspace_id, app_id, environment_id
  name          text   -- [a-z0-9-]{1,20}, unique per (app, env)
  mount_path    text   -- absolute, normalized, not /, /proc, /sys, /dev, /etc, /var/run/secrets
  size_gb       int    -- 1..1024; may only grow (§4)
  storage_class text   -- null = the cluster default, which must exist (§4)
  access_mode   text   -- 'ReadWriteOnce' (default) | 'ReadWriteMany'
  fs_group      int    -- null = unset; see §4 "non-root images"
  applied_at, last_error, created_at, updated_at
  unique (app_id, environment_id, name)
  unique (app_id, environment_id, mount_path)
```

It is a new table, not jsonb on `app_scaling`. A volume has its own lifecycle: it is created, resized
and detached, and its data outlives the row. It also has an apply state of its own (`applied_at` /
`last_error`), like `app_scaling` has.

PVC name: `workloadNameFor(slug, slot) + '-' + name` (fits under 63 because `MAX_NAME` = 52 leaves
room). Labels: `app.kubernetes.io/managed-by: ibrahim`, `ibrahim.io/app-id`, `ibrahim.io/env-slot`,
`ibrahim.io/volume`.

## 3. Deploy path (kubernetes driver)

1. **Before** the Deployment is created or patched: `ensureVolumes(kc, ctx)`.
   - Read each PVC. If missing → create it with the labels above.
   - If present without our labels → **refuse** (`volume_name_taken`). A PVC we didn't create is never
     adopted, the same rule as preview namespaces.
   - If present and smaller than `size_gb` → patch `resources.requests.storage` (expansion; §4).
2. Into `newDeploymentBody` **and** `deploymentPatch`, pass a `volumes` option:
   - `spec.template.spec.volumes[]`: `{ name: 'ibr-<name>', persistentVolumeClaim: { claimName } }`.
     Strategic merge keys on `name`, so volumes somebody else added survive.
   - `containers[0].volumeMounts[]`: `{ name: 'ibr-<name>', mountPath }`. Merge key is `mountPath`.
   - A detached volume is sent as a `$patch: delete` for both entries, found by the `ibr-` prefix on the
     live spec. That is the `portMove` pattern already in the file.
   - `securityContext.fsGroup` on the pod when any volume sets `fs_group`.
3. If any volume is ReadWriteOnce → set `spec.strategy: { type: Recreate, rollingUpdate: null }`. The
   deploy log says so: *"this app has a single-node volume, so each deploy stops the old copy before
   starting the new one (a few seconds of downtime)"*. Back to RollingUpdate once no RWO volume is left.
4. The readiness wait is unchanged. A pod stuck on an unbound PVC surfaces through it, and the failure
   explanation (PLAN_6 A3) gets a new reason: `volume_pending` → *"storage `data` is waiting for the
   cluster to provide a disk — usually no default StorageClass"*.

The env-workload projection already gives each slot its own Deployment, so per-environment PVCs fall
out of using `ctx.deploymentName` as the prefix.

## 4. Rules (refused at write time, not discovered at deploy time)

| Rule | Why | Where checked |
|---|---|---|
| RWO volume ⇒ `instances = 1`, no autoscale | Two pods on different nodes can't attach one RWO disk ("Multi-Attach error"); the HPA would add exactly that pod | `PUT …/storage` **and** `saveScaling`, so neither side can sneak past the other |
| RWO volume ⇒ deploy strategy `recreate`, not canary / blue-green | Both run two versions at once, so the second one would hang on the attach | volume save + strategy save |
| `storage_class` null ⇒ cluster must have a default StorageClass | Otherwise the PVC is Pending forever | volume save reads `storageclasses` through `k8s/reader.ts` (`isDefault` is already computed) |
| `size_gb` can only grow, and only if the class has `allowVolumeExpansion` | Kubernetes can't shrink a PVC; expanding on a class that doesn't allow it is a 422 | volume save |
| `storage_class` can't change after creation | A claim's class is immutable; add a new disk instead | volume save (`storage_class_immutable`) |
| A deploy with a single-node disk and strategy ≠ rolling fails before touching anything | Covers a strategy changed after the disk was saved | kubernetes driver |
| RWX only on a class we can't prove RWO-only | We can't reliably know, so: allowed, with a warning naming the class | volume save (warning, not refusal) |
| Target is not `kubernetes` ⇒ refused (until S4) | — | `storage_unsupported_target`, by name |
| `mount_path` not over system paths, not nested in another volume's path | Mounting over `/etc` breaks the image; nested mounts shadow each other | schema |

**Non-root images.** Most block volumes mount as root-owned, so an image running as `node` (uid 1000)
can't write to them. The form offers "the app runs as a non-root user" → `fs_group: 1000` (editable).
The first failed write is the common support case, so the default for Node/Python recipes is 1000.

## 5. Data lifecycle — data is never deleted as a side effect

| Action | PVC |
|---|---|
| Detach a volume (delete the row) | **kept**, unmounted; listed as "detached disks" with Re-attach · Delete data |
| Stop environment (`power.ts`, scale 0) | kept |
| Delete environment | kept, listed on the app as "left behind" |
| Delete application | kept; the shipped dialog already says the workload is untouched, now it names the disks too |
| **Delete data** | separate action, admin, type the volume name back (production: the env name too, as today), audited `app_volume.delete_data`; deletes only a PVC that still carries our labels |

## 6. API (backend first, then `lib/api/endpoints/applications.ts`)

As built: the environment rides as `environmentId` (query on GET, body elsewhere), the same shape
as `/applications/:id/scaling`, plus `confirmEnvironment` for production.

```
GET    /applications/:id/storage?environmentId=  → { supported, reason, volumes[+live], detached, classes, claimPrefix, clusterError }
PUT    /applications/:id/storage/:name           → create / resize / change fs_group   { volume, created, warnings, applies }
DELETE /applications/:id/storage/:name           → detach (PVC kept)                     { detached, applies, dataKept }
POST   /applications/:id/storage/:name/delete-data → delete the PVC (admin, body.confirmName)
```

Code: `deployments/volumes.ts` (claim + Deployment patch, `ensureVolumes`), `applications/storage-rules.ts`
(§4, pure), `applications/storage.ts` (rows, cluster reads, `volumesForService` for the runner),
`applications/storage-routes.ts`. Test: `test/applications-storage.test.ts`.

- `live` is read from the cluster on every GET, never stored: PVC `phase`, `capacity`, bound volume,
  and which pod mounts it. Reading it from the cluster is the `power.ts` rule.
- `classes`: the cluster's StorageClasses with `isDefault`, `allowVolumeExpansion` and provisioner, so
  the form never offers a class that would be refused.
- Saving does **not** deploy. The response says `applies: 'next_deploy'`, plus a "Deploy now" button,
  the same flow as start-command changes.
- Editor-gated; Delete data is admin. Scopes: `read:applications` / `write:applications`.

## 7. Frontend

- As built: a **Storage** card on `/apps/[id]/scaling` (nav: "Scaling & storage"), under the instance controls — that page already follows the context bar's environment, and the rule that ties the two together is visible on one screen. `components/apps/StorageCard.tsx`.
- ~~`/apps/[id]/settings` → a **Storage** card beside Scaling.~~ Scaling was folded into Settings in
  PLAN_13, so the two rules that interact sit on the same screen.
- Each row is a sentence: *"`data` — 10 GB at `/app/data`, single node, bound · 2.1 GB used¹"*, with
  Change · Detach. Add disk → name, mount path, size, class (`Select` over `classes`, default marked),
  "shared by several copies" (RWX), "runs as non-root".
- When the scaling card would conflict: *"Instances are fixed at 1 because `data` is a single-node
  disk"*, with the control disabled rather than refused after Save.
- Hooks in `hooks/api/useApplications.ts` with `queryKeys.appStorage(appId, envId)`. Mutations
  invalidate that key and `appScaling`.
- Overview "needs attention": a PVC `Pending` > 2 min, or usage¹ > 85%.

¹ Usage comes from kubelet `volume_stats` and is only shown when metrics are reported. Otherwise it is
"not reported", never 0%.

## 8. Phases

| Phase | Scope | Tests |
|---|---|---|
| **S1** | Table + migration, schemas, the four routes, `ensureVolumes`, volumes in create + patch bodies, Recreate switch, the §4 refusals including the `saveScaling` side | `test/applications-storage.test.ts`: body shape, strategic-merge deletes, foreign PVC refused, RWO × instances both directions, shrink refused |
| **S2** | Storage card, scaling conflict text, detached-disk list, Delete data dialog | `npm run build` clean; manual check on a single-node k3s (local-path class) |
| **S3** | `volume_pending` failure reason, overview attention item, usage from `volume_stats`, timeline entries (`volume.created/resized/detached/deleted`) | story/timeline tests |
| **S4** *(later)* | Host targets: the generated `ssh` / `agent` docker script gets `-v <workload>-<name>:<mount>` (named docker volume); `docker_swarm` volumes; `script` runtime gets a persistent dir outside the install dir. Only for **generated** scripts (the `reconcileRuntimeConfig` rule); a hand-written script is told, not edited. `vercel` / `railway` stay refused. | per-driver |

## 9. Out of scope

- Snapshots and backups (VolumeSnapshot needs a CSI driver we can't assume); later, as its own plan.
- Object storage (S3 buckets) for apps. That is a different noun: a credential, not a disk.
- Moving data between environments ("copy production's disk to staging").
- StatefulSets for apps. One RWO disk + Recreate covers the single-instance case. Several copies
  each with their own disk is a database, and databases are marketplace stacks (`apps/stack-k8s.ts`).

## 10. S3 as built

- **Why a disk isn't ready** — `explainVolume` (pure) + `diagnoseVolumes` in `deployments/volumes.ts` read the claim,
  the namespace's events, the workload's pods and the storage classes, and answer one of: no default class · class not
  found · quota · provider refused (its own words kept) · waiting for the provisioner (named) · created when the pod
  starts (`WaitForFirstConsumer`, info — not a problem) · Multi-Attach · mount failed · lost · resize pending. The
  newest event wins, and pod events count only for this workload's pods and this disk.
- **Failed deploys say it too** — when a kubernetes deploy with disks fails, the driver runs the same diagnosis, writes
  `storage <name>: <sentence>` into the deploy log and appends the first line to the error. Five catalog rules
  (`storage_no_class` · `storage_provisioning_failed` · `storage_multi_attach` · `storage_mount_failed` ·
  `storage_foreign_claim`, priority 96–99) outrank `health_check_timeout`, so the failure card names the disk instead
  of "the rollout timed out".
- **Usage** — the kubelet's `stats/summary` through the API server's node proxy, per node a pod runs on, 4 s each.
  Needs `nodes/proxy`; refused or unreachable is "not reported" (`usageNote`), never 0%.
- **Overview** — a disk with an error/warn problem, ≥ 85% full (≥ 95% = error), or a `lastError` is a "needs
  attention" item linking to Scaling & storage. Read only when the environment has disks; bounded at 4 s like metrics.
- **Timeline** — `storage_change` entries from the audit rows (`app_volume.create · update · detach · delete_data`),
  "grown from 10 GB to 20 GB" when the size rose. What the cluster did with a change is already on the timeline as the
  deploy and as live Kubernetes warnings (a claim is `<deployment>-<disk>`, so the workload's event filter matches it).
