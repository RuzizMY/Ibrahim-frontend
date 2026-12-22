# CI gaps — Ibrahim vs CircleCI (and the rest of the field)

What a developer choosing a CI tool compares, where Ibrahim stands on each, and
what to build to close the gaps — plus the things only an integrated platform
can do, which is where Ibrahim should win rather than catch up.

Companion to [`CI.md`](./CI.md) (CI health: job health, flaky detection, runner
fleet, PR comments). Grounded in `ibrahim-service/src/modules/pipelines/` as of
2026-11-08.

---

## 1. Why developers pick a CI tool

Nobody picks CI for YAML. They pick it for four things, in roughly this order:

1. **Speed** — minutes from push to green. Caching, parallelism, fast machines.
2. **Fit** — runs on the machine the code needs (Linux, macOS, ARM, GPU, own hardware).
3. **Reuse** — write a job once, use it in 40 repos.
4. **Debuggability** — when it is red, how fast can I find out why.

Convenience decides the rest: GitHub Actions wins small teams because it is
already in the repo. CircleCI wins teams where build minutes are a real cost
or the test suite is long.

---

## 2. Comparison

Legend: ✅ shipped · 🟡 partial · ❌ missing · ➖ not the tool's job

### 2.1 Speed

| Capability | CircleCI | GitHub Actions | GitLab CI | Ibrahim today |
|---|---|---|---|---|
| Dependency cache (npm · pip · go · maven · gradle) | ✅ `save_cache`/`restore_cache`, keyed by lockfile checksum | ✅ `actions/cache` + `setup-*` built-in caching | ✅ `cache:` with `key:files` | ✅ per-project volume, every JS/Python/Go/JVM manager; PR builds read a copy (§3a) — no eviction yet |
| Docker layer cache | ✅ DLC (paid) | 🟡 `cache-from: type=gha` | ✅ registry cache | ✅ BuildKit inline cache at `<repo>:buildcache`, read-only for PRs (§3b); final stage only |
| Test splitting across N machines by timing | ✅ `circleci tests split --split-by=timings` | 🟡 third-party | ✅ `parallel:` + plugins | ✅ `parallelism: N` + `test-split` step, per-file timings from `test-report` (§3b) |
| Matrix (one job × N versions) | ✅ `matrix:` parameters | ✅ `strategy.matrix` | ✅ `parallel:matrix` | ✅ `matrix` / `strategy.matrix` + `exclude`, refused on shipping jobs (§3b) |
| Skip work when nothing relevant changed (path filters) | ✅ dynamic config + path-filtering orb | ✅ `on.push.paths` | ✅ `rules:changes` | ✅ `paths` / `pathsIgnore` on push + PR (§3a); no per-job filter |
| Cancel superseded builds on the same branch | ✅ auto-cancel | ✅ `concurrency.cancel-in-progress` | ✅ `interruptible` | ✅ PRs + branches that deploy nowhere; never past a started deploy (§3a) |
| Workspaces (pass files job → job without re-building) | ✅ `persist_to_workspace` | 🟡 artifacts | ✅ artifacts | ✅ `persist` / `attach` over a per-run volume (§3a) |

### 2.2 Fit (where it runs)

| Capability | CircleCI | GitHub Actions | GitLab CI | Ibrahim today |
|---|---|---|---|---|
| Docker image per job | ✅ | ✅ | ✅ | ✅ `runsOn` — aliases (`node-20`, `python-3.12`, `java-21`, `go-1.23`, `rust`…) or any image |
| Machine size per job | ✅ resource classes | ✅ larger runners | ✅ | ✅ `resources { cpus, memoryMb, diskMb }` |
| Full VM (not a container) | ✅ `machine` | ✅ | ✅ | ❌ |
| macOS / iOS | ✅ | ✅ | ✅ | ❌ |
| Windows | ✅ | ✅ | ✅ | ❌ (the Fleet Agent runs on Windows; placed jobs are bash — §3d) |
| ARM | ✅ | ✅ | ✅ | ✅ any Fleet Agent host, `placement.label` (§3d) |
| GPU | ✅ | ✅ | 🟡 | ✅ `placement.gpus` on the customer's own GPU host (§3d) |
| Self-hosted runners | ✅ | ✅ | ✅ | ✅ `placement` / GH `runs-on: [self-hosted, <label>]` on Fleet Agent hosts, approved per job (§3d) |
| Sidecar services (Postgres, Redis) | ✅ secondary images | ✅ `services:` | ✅ `services:` | ✅ `services:` on a per-job network, host-side readiness |

### 2.3 Reuse and config

| Capability | CircleCI | GitHub Actions | GitLab CI | Ibrahim today |
|---|---|---|---|---|
| Public reusable packages | ✅ orbs | ✅ Marketplace | 🟡 CI/CD catalog | ❌ **deliberately** — see §4 |
| Private reusable steps/jobs for an org | ✅ private orbs | ✅ reusable workflows, composite actions | ✅ `include:` + components | ✅ workspace step library — `uses: ws/<name>@<version>` steps and job templates (§3c) |
| Parameters / reusable commands | ✅ `parameters`, `commands` | ✅ inputs | ✅ `extends`, anchors | ✅ typed `inputs` on library items (§3c) |
| Dynamic config (generate the pipeline at run time) | ✅ setup workflows | 🟡 matrix from JSON | ✅ child pipelines | ❌ |
| Conditional steps | ✅ `when:` | ✅ `if:` expressions | ✅ `rules:` | ✅ `if:` on steps and jobs over a closed language (§3c) |
| Config as a file in the repo | ✅ | ✅ | ✅ | ✅ `.ibrahim/pipeline.yml`, GH spellings accepted |
| Visual editor | ❌ | ❌ | 🟡 | ✅ canvas + YAML over one definition |
| Templates | 🟡 orbs | 🟡 starter workflows | 🟡 | ✅ 4 templates, model-proposed pipeline diffed against the template |

### 2.4 Debuggability

| Capability | CircleCI | GitHub Actions | GitLab CI | Ibrahim today |
|---|---|---|---|---|
| Live logs per step | ✅ | ✅ | ✅ | ✅ |
| Rerun failed jobs only | ✅ | ✅ | ✅ | 🟡 retry a build; per-step `retry`; auto-retry of approved flaky jobs |
| SSH into a failed build | ✅ "Rerun with SSH" | 🟡 tmate action | 🟡 web terminal (self-managed) | ✅ "Debug this job" — browser terminal in the job's container, stopped before the failing step (§3c) |
| Test results UI | ✅ | 🟡 | ✅ | ✅ `test-report` → `test_runs`, failing cases |
| Flaky test detection | ✅ | ❌ | 🟡 | ✅ same-commit evidence (`/ci`) |
| Insights: duration, success rate, queue time | ✅ | 🟡 | ✅ | ✅ `/ci` — p95 queue, runner fleet, cost per runner minute |
| PR summary comment | 🟡 | 🟡 | ✅ | ✅ one comment, edited per build |
| AI failure explanation | 🟡 | 🟡 Copilot | 🟡 Duo | ✅ PLAN_6 A3 failure explanations + auto-fix |

### 2.5 Security and supply chain

| Capability | CircleCI | GitHub Actions | GitLab CI | Ibrahim today |
|---|---|---|---|---|
| Secrets scoped to a group | ✅ contexts | ✅ environments | ✅ protected vars | ✅ secret groups, vault |
| Secrets withheld from PR builds | ✅ | ✅ | ✅ | ✅ (and no dep cache for PRs) |
| OIDC to cloud (no stored keys) | ✅ | ✅ | ✅ | ✅ `oidc:` per job, GitHub-shaped subjects, `awsRoleArn` wires the AWS SDK (§3d) |
| Vulnerability / secret / dependency scan as a gate | 🟡 orbs | 🟡 actions | ✅ (Ultimate) | ✅ `scan` step, sandboxed Trivy, cannot be excused |
| Artifact signing | 🟡 | 🟡 | 🟡 | ✅ cosign, vault key, signs the digest |
| Third-party code inside the build | ⚠️ orbs | ⚠️ actions (tj-actions 2025) | ⚠️ | ✅ none — built-ins only |

### 2.6 After the build (where CI tools stop)

| Capability | CircleCI | GitHub Actions | GitLab CI | Ibrahim today |
|---|---|---|---|---|
| Deploy targets | ➖ you script it | 🟡 environments | 🟡 environments | ✅ k8s · swarm · ssh · agent · Vercel · Railway |
| Immutable release, promote without rebuild | ➖ | ➖ | 🟡 | ✅ `releases`, promote by id |
| Weighted canary + metric analysis + auto-rollback | ➖ | ➖ | ❌ | ✅ PLAN_11 R3 |
| Post-deploy tests against the real environment | ➖ | ➖ | 🟡 | ✅ `http-test`, `load-test`, `security-gate` |
| Logs · traces · alerts of what was shipped | ➖ | ➖ | 🟡 | ✅ same platform, same app id |

**Reading the tables:** Ibrahim already beats CircleCI on everything after the
build and on supply-chain safety. It loses on **speed** (§2.1) and **fit**
(§2.2), and partly on **reuse** (§2.3). Those are the gaps a developer feels on
day one.

---

## 3. Features to build

Ordered by how much a developer feels it ÷ how much it costs. Every item keeps
the invariants already shipped: `deploy`/`docker-push` cannot be excused, a
gating scan cannot be skipped, PR builds get no secrets and no shared cache.

### G1 — Caching that covers every stack  · *speed* · small

The volume exists; only two tools are pointed at it.

- Extend `dependencyCache` env to npm (`npm_config_cache`), pnpm (`PNPM_STORE_DIR`),
  yarn (`YARN_CACHE_FOLDER`), pip (`PIP_CACHE_DIR`), poetry, uv, Go
  (`GOMODCACHE`, `GOCACHE`), Cargo (`CARGO_HOME`). A variable nothing reads costs nothing.
- Key by lockfile, not only by project: a `cache` key on the job
  (`key: deps-{{ checksum "package-lock.json" }}`) selecting a sub-directory, with
  fall-back to the newest key — CircleCI's restore order.
- PR builds: **read-only** restore from the default branch's cache (copy-on-start
  into a throwaway layer), never write. Today they get nothing, which makes PR
  builds the slowest ones — and PRs are where speed matters most.
- Show it: "restored cache `deps-ab12` (412 MB, saved 2m 10s)" in the step log
  and a hit rate on `/ci`.

### G2 — Docker layer cache  · *speed* · medium

- `docker-build` uses BuildKit with `--cache-from`/`--cache-to type=registry` to
  `<image>:buildcache` in the app's own registry. No new storage, works across
  runner hosts.
- PR builds: `cache-from` only.
- Builds that only change source (not the lockfile) go from minutes to seconds.

### G3 — Cancel superseded builds  · *speed* · small

- Per-pipeline setting `cancelSuperseded` (default ON for branches, OFF for the
  default branch): a new push to a branch cancels its queued/running build.
- Never cancel a run past a `deploy` step — a half-shipped release is worse than
  a slow one.

### G4 — Path filters  · *speed* · small

- `triggers.push.paths` / `paths-ignore` (GH spelling) and per-job `when.changed`.
- Monorepo: an app with `rootDir` gets `paths: [rootDir/**]` by default, so two
  apps in one repo stop building each other.
- The changed-file list comes from the webhook (GitHub/GitLab send it) or the
  compare API we already call for commit diffs.

### G5 — Matrix  · *speed + fit* · medium

```yaml
jobs:
  test:
    matrix:
      node: [18, 20, 22]
    runsOn: node-${{ matrix.node }}
    steps: [{ uses: checkout }, { run: npm test }]
```

- Expands at normalize time into N jobs (`test (node 18)`…), so the runner,
  canvas, `/ci` job health and test reports all see ordinary jobs.
- `needs: test` waits for all of them.
- Refused on a job that ships: one deploy per matrix cell is never what was meant.

### G6 — Test splitting by timing  · *speed* · medium

The data is already stored: `test_runs` has per-case durations.

- `parallelism: 4` on a job runs 4 copies; each gets `IBRAHIM_NODE_INDEX` /
  `IBRAHIM_NODE_TOTAL` and a file `IBRAHIM_TEST_FILES` — the slice of test files
  balanced by last-known duration (greedy bin-packing), falling back to file
  size, then name.
- A `test-split` helper in the runner images (`ibrahim tests split`) for runners
  that need the list on stdin (jest, pytest, go test, rspec).
- `/ci` shows "4 nodes, slowest 3m 10s, fastest 2m 55s" — evidence the split is balanced.
- This is the single feature that makes CircleCI customers stay. We can do it
  better because the timing data lives next to the flaky data: a known-flaky
  case is spread across nodes, not clustered.

### G7 — Debug a failed job  · *debug* · medium

- "Debug this job" on a failed job: re-runs it with the same image, env (secrets
  re-checked against the requester's role) and checkout, stops before the failing
  step, and opens a browser terminal into the container. Uses the shipped pty
  plumbing (agent terminal / pod shell), not SSH keys.
- Container is killed after 30 min idle or 2 h total; every session is audited.
- Refused for PR builds from forks, and for jobs whose failing step is `deploy`.

### G8 — Workspace step library (private orbs)  · *reuse* · medium

The safe version of orbs: reuse without third-party code.

- A workspace defines a **step** (`uses: ws/lint-node@2`) or a **job** template
  with typed `inputs`, stored versioned like workflow versions (WORKFLOW_DAG W7).
- Expanded at normalize time, so the runner never sees a reference and the
  shipping/gating invariants are checked on the expanded result.
- Pinned by version; updating the library shows which pipelines use which
  version and offers the diff.
- Built-ins stay the only things that run host-side; a library step is shell +
  built-ins composed.

### G9 — Conditions  · *reuse* · small

- `if:` on steps and jobs over a small, closed expression language: `branch`,
  `tag`, `trigger`, `env`, `changed('path/**')`, `success()`, `failure()`,
  `always()`. No arbitrary JS.
- Refused on shipping steps except `branch ==`/`tag` (so "deploy only from main"
  works, "deploy even on failure" never does).
- Replaces today's "only `if: always()` is understood" warning.

### G10 — Runner placement: own hosts, ARM, GPU  · *fit* · large

- `runsOn: { image: node-20, on: { label: gpu } }` places a job on a Fleet Agent
  node carrying that label, executed through the signed command channel — the
  same path workflow tasks use (WORKFLOW_DAG W5), not a second exec path.
- Gives self-hosted, ARM and GPU for free wherever the customer has the machine.
- Needs a per-node `run-pipeline-job` capability in the node policy (default off)
  and the dual-control rule the agent deploy target already uses.
- macOS/Windows **VM** runners stay out of scope: owning a Mac fleet is a
  business, not a feature. A customer's own Mac with the agent installed is in.

### G11 — OIDC to cloud  · *security* · medium

- The platform signs a short-lived JWT per job (`sub: repo:<repo>:ref:<ref>:env:<env>`)
  and exposes it as `IBRAHIM_OIDC_TOKEN`; AWS/GCP/Azure trust the issuer, so a
  pipeline deploys to the cloud with **no stored key**.
- JWKS served from `PUBLIC_URL/.well-known/openid-configuration`.

### G12 — Workspaces between jobs  · *speed* · small

- `persist: [dist/**]` on a job and `attach: true` on its dependants: files flow
  over the same S3 path `upload-artifact` uses, scoped to the run, deleted with
  it. Saves re-running `npm run build` in every downstream job.

---

## 3a. Built — phase 1 (2026-11-08)

No migration. Backend `ibrahim-service/src/modules/pipelines/`; tests in
`test/pipelines-ci-speed.test.ts` + `test/pipelines-depcache.test.ts`.

| Item | What shipped | Where it differs from §3 |
|---|---|---|
| **G1 cache** | `dependencyCache` now aims npm · pnpm (`PNPM_HOME`) · yarn 1 + berry · bun · Go modules · `XDG_CACHE_HOME` (pip, uv, poetry, Go build cache, Cypress/Puppeteer downloads) at the project volume, beside Maven/Gradle. **PR builds get a read-only copy**: the volume is mounted `:ro` at `/ibrahim-cache-seed` and only download subfolders are copied into the container (never `gradle/` or `m2/` themselves, where `gradle.properties` / `settings.xml` live); writes die with the container. `PIPELINE_DEP_CACHE_PR_SEED=false` turns that off (GitHub Actions lets a PR read base-branch caches the same way; turn it off where fork contributors must not read private packages). An image whose `User` is not root gets **no cache** and the log says so — a root-owned folder would fail npm outright. The job log names what the job got. | No lockfile-keyed `cache:` block: every cache enabled here is content-addressed, so a key buys nothing. Cargo left out (`CARGO_HOME` holds the rust image's toolchain proxies). **No eviction** yet — the volume grows until a host prunes it, as Maven/Gradle already did. No hit-rate on `/ci`. |
| **G3 cancel superseded** | The shipped `autoCancelSuperseded` (default on) now also covers **pushes to a branch that deploys nowhere** (not the default branch, no branch rule) — a branch that ships keeps every build. A building run is flagged `superseded` (`PIPELINE_CANCEL_SUPERSEDED`), not killed outright: the runner honours it only until a `deploy` step starts, then logs that it is finishing. A person's cancel always wins and is never overwritten (`SET … NX`). The run's error reads "superseded by a newer run". | For an Application, a push to a branch with no rule is ignored before it builds, so in practice G3 widens it for bare projects; PRs were already covered. |
| **G4 path filters** | `triggers.push.paths` / `pathsIgnore` and the same on `pullRequest` (GH `paths-ignore` accepted; both together refused). Globs: `*` · `**` · `?`, a trailing `/` = the folder. The changed-file list comes from the provider's compare API (`getCommitDiff`) against `compareBase` — the push's `before` sha or the PR's target branch, stamped on the run's `commit` jsonb by the webhook — falling back to the default branch for a new branch. **A build is skipped only when the list is complete and nothing in it is relevant**; a truncated list, an API failure or nothing to compare with builds, and says why. A skipped run finishes `canceled` with `skipped: …`. | No per-job `when.changed` (that is G9's condition language). No automatic `paths: [rootDir/**]` for monorepo apps — a shared library outside `rootDir` would stop triggering builds. |
| **G12 workspaces** | `persist: [dist, node_modules]` on a job, `attach: true` on a later one. One docker volume per run (`ibrahim-run-<runId>`, only created when some job persists), removed when the run ends. A job's paths are copied into its slot after its steps succeed — a missing path fails THAT job; `attach` copies every upstream job's slot into `/workspace` before the first step, farthest first so the nearest wins. Paths are relative, no `..`, a narrow alphabet; `attach` with nothing upstream persisting is refused (`attach_nothing`). The YAML tier renders and accepts both keys. | Local volume, not S3: one worker runs the whole run on one docker host, so it is a copy instead of an upload + download. No canvas control yet — set it in YAML. |

Frontend: `PipelineDefinition` types gained the fields; the build-settings
checkbox now says which builds it cancels. Not yet tested against a live
docker host or real webhooks.

## 3b. Built — phase 2 (2026-11-08)

Migration `0097_test_file_timings` (`test_runs.file_timings` jsonb, additive) —
applied to the local test DB only, not yet to Supabase. Backend
`ibrahim-service/src/modules/pipelines/` → `fanout.ts` · `testsplit.ts` ·
`layercache.ts`; tests in `test/pipelines-ci-scale.test.ts`.

| Item | What shipped | Where it differs from §3 |
|---|---|---|
| **G2 layer cache** | `docker-build` to a tag that names a registry (`ghcr.io/acme/web:…`, `registry.local:5000/…`) builds with **BuildKit** through the Engine API (dockerode 5's session + log decoding), `cachefrom: [<repo>:buildcache]` and `BUILDKIT_INLINE_CACHE=1`; registry credentials ride the BuildKit session. A non-PR build tags the result `:buildcache` and `docker-push` pushes it after the image — best-effort, a refused cache push never fails the release. **PR builds read the cache and never write it**, so a PR cannot plant layers a release starts from. `with.cache: false` opts out per step, `with.cacheRef` names another cache, `PIPELINE_DOCKER_LAYER_CACHE=false` turns it off for the deployment. A bare tag (`web:abc`, `acme/web`) gets no remote cache — it would be resolved against Docker Hub — and keeps the classic builder and the host's own cache, as before; a daemon older than API 1.39 says so and builds without one. | **Inline** cache, not `--cache-to type=registry`: the Engine API `/build` has `cachefrom` but no cache export (that is buildx). Consequence: only the **final stage** of a multi-stage Dockerfile is cached. Builds that gain the cache move from the classic builder to BuildKit, so their log lines read differently. |
| **G5 matrix** | `matrix: { node: [18, 20, 22] }` on a job (or GH `strategy.matrix`), up to 4 axes, `exclude` entries, ≤ 16 copies per job and ≤ 64 jobs per run. `${{ matrix.<axis> }}` is substituted in `runsOn`, steps, services and names; each copy gets `IBRAHIM_MATRIX_<AXIS>`. Copies are `test-18` / "test (18)"; `needs: test` waits for all of them. **Refused** on a job carrying `deploy` · `docker-push` · `publish-static` · `load-test` · `security-gate` (`fanout_ships`) and on a job that `persist`s (`fanout_persist` — every copy would write the same paths); an unknown `matrix.x` is `unknown_matrix_key`. | Expanded when the **run starts** (and inside `validateDag`), not in the stored definition — so the YAML a person wrote is the YAML they get back. The run row, `/ci` job health, test reports and auto-retry see ordinary jobs; each job state carries `group: { of, matrix?, node? }`. The canvas draws ONE card with "3 copies" and the worst copy's status (`copies[]` on the job view). No `include`, no `fail-fast` (siblings never cancel each other). |
| **G6 test splitting** | `parallelism: N` (≤ 16, combinable with a matrix) runs N copies with `IBRAHIM_NODE_INDEX` (0-based) / `IBRAHIM_NODE_TOTAL`. A host-side **`test-split`** step (`with.glob: "src/**/*.test.ts"`) lists the checkout (`find` + `stat -c`, dependency/VCS folders pruned), weighs each file by its last-known duration, and greedy-packs longest-first; this node's list lands at `$IBRAHIM_TEST_FILES` (`npx jest $(cat $IBRAHIM_TEST_FILES)`). Timings come from `test-report`: JUnit cases are summed per `file` attribute (jest-junit, vitest, pytest) or per classname (surefire), and a Java/Python file is matched to its classname. Untimed files are weighed by size × the median observed ms/byte; no timings at all → size; ties round-robin by name. Every node reads only timings recorded **before this run**, so all N arrive at the same partition. The log says "node 2/4: 37 of 148 files, ~3m 10s expected" and the spread across nodes. Zero matching files fails the step; a node handed nothing is warned that an empty list may run everything. | No `ibrahim tests split` binary in the runner images — host-side means nothing to install. Known-flaky cases are **not** yet spread across nodes. `/ci` does not yet group the copies into "4 nodes, slowest … fastest" (the step log does). |

Frontend: `PipelineJobDef` gained `matrix` / `parallelism`, the job view
`copies`, and the canvas tags a fanned-out job's first card. Not yet tested
against a live docker host or a real registry.

## 3c. Built — phase 3 (2026-11-08)

Migration `0098_pipeline_library` (`pipeline_library_items` +
`pipeline_library_versions`, two new tables) — applied to the local test DB
only, not yet to Supabase. Backend `ibrahim-service/src/modules/pipelines/` →
`conditions.ts` · `library.ts` + `library-routes.ts` · `debug.ts`; tests in
`test/pipelines-ci-reuse.test.ts` + `test/pipelines-library-routes.test.ts`.

| Item | What shipped | Where it differs from §3 |
|---|---|---|
| **G9 conditions** | `if:` on steps and jobs. Values: `branch` · `tag` · `trigger` · `env.NAME` (the job's env — secrets, CI vars, matrix values, step env) and GitHub's `github.ref` / `ref_name` / `event_name` / `head_ref`. Functions: `changed('glob', …)` · `success()` · `failure()` · `always()`. Operators: `== != && \|\| ! ( )`, a `${{ }}` wrapper optional, a literal with `*` compares as a glob (`branch == 'release/*'`), `trigger == 'pull_request'` means our `pr`. Without a status function a condition is ANDed with `success()`. On a job, `failure()` means a job it needs failed, and a job condition is decided once every need has finished, so `notify: { needs: test, if: failure() }` works. `changed()` reads the same compare the path filter uses; an unknown list reads as changed. `if: always()` alone is still stored as `always: true`. Refused at write time: anything outside the closed set (named), a step that ships (`deploy`, `docker-push`) or a job containing one using a status function, `changed()` or `env` (only `branch` / `tag` / `trigger`), and any `if` on a gating scan. A shipping step never runs after a failure whatever its condition says, re-checked in the runner. | No per-job `when.changed` from G4 as a separate key — `if: changed('…')` is that. |
| **G8 step library** | `/ci` → **Library** tab, `/pipeline-library` routes. An item is a **step** (`steps:` — expands in place of `uses: ws/<name>@<N>`, the referencing step's `env` / `if` / `always` / `timeoutSeconds` / `retry` / `continueOnError` laid over each expanded step) or a **job template** (`job:` — `jobs.<id>.uses: ws/<name>@<N>` gets the body; the caller keeps id, name, needs, `if`, matrix, parallelism, attach). Typed `inputs` (`string` / `number` / `boolean`, required, default) substituted as `${{ inputs.x }}`; unknown, missing and mistyped inputs are refused by name, and a `${{ matrix.x }}` value passes through to the matrix. Versions are **immutable**: editing publishes the next, a pipeline pins one, and the version is required in the reference. Written as YAML in the editor (GitHub spellings normalized server-side). Publishing checks the item would make a valid pipeline; a library item may not reference another (`library_nested`). References are expanded in `resolvePipelineDef` and **re-normalized**, so every invariant is checked on what runs (a library step hiding a `deploy` inside a matrix job is refused), and every save path (canvas, YAML pane, `PATCH /projects`) refuses a reference that does not exist (`unknown_library_ref`). The item page lists which stored pipelines pin which version and how far behind they are, diffs any two versions line by line, and refuses delete while pinned (`library_in_use`). | A pipeline whose file lives in its repository is read at run time, so usage cannot list it — the page says how many. No "upgrade this pipeline" button: moving a pin is a pipeline edit. |
| **G7 debug a job** | **Debug &lt;job&gt;** on each failed job in the build panel (editor+). The server resolves the definition at the build's commit, starts the same image with the job's sidecars, checks out, replays every step **before** the failing one — shell steps and in-container built-ins only; anything that acts outside the container (`upload-artifact`, `docker-build`/`-push`, `deploy`, `scan`, `http-test`, `test-split`…) is skipped with a line saying so — and writes the failing step to `.ibrahim/failing-step.sh`. Then a browser terminal (xterm over a ticketed WebSocket, `/ws/pipeline-debug`) attaches a real TTY. **Refused**: a build that did not fail, a job whose failing step ships, a definition that no longer matches the build, a pull request unless the webhook said it is **not** from a fork (`commit.fork`, newly stamped by all three providers — older PR builds are refused), and past `PIPELINE_DEBUG_MAX_PER_WORKSPACE` open sessions. **Secrets are the requester's**: an admin's session gets the job's secrets, anyone else's gets none, a PR's never. The container ends after `PIPELINE_DEBUG_IDLE_MINUTES` (30) with no keystroke and nobody attached, or `PIPELINE_DEBUG_MAX_MINUTES` (120) total; a reaper removes containers and networks **by label**, so an API restart cannot leak one. Only the requester can attach; they or an admin can end it. Start, connect and end are audited (`pipeline_debug.*`). | Run from the **API** process (it needs the same `DOCKER_HOST` the runner uses). Upstream jobs' persisted workspaces (G12) are gone once a run ends, so an `attach` job starts without them. No transcript recording. |

Frontend: `DebugTerminal` (dialog + xterm, reconnect, end, countdown) in the
build panel; `StepLibrary` on `/ci` → Library; `PipelineStepDef.if`,
`PipelineJobDef.if` / `uses` / `with`. Not yet tested against a live docker
host.

## 3d. Built — phase 4 (2026-11-08)

Migration `0099_pipeline_placement_approvals` (one new table) — applied to the
local test DB only, not yet to Supabase. Backend
`ibrahim-service/src/modules/pipelines/` → `placement.ts` · `oidc.ts` (+ the
runner); tests in `test/pipelines-ci-reach.test.ts` (which RUNS the generated
host program under bash against a local HTTP server) and
`test/pipelines-placement-routes.test.ts`.

| Item | What shipped | Where it differs from §3 |
|---|---|---|
| **G10 runner placement** | `placement: { label \| node, container, gpus }` on a job, also spelled `runsOn: { image, on: { label }, gpus }` and GitHub's `runs-on: [self-hosted, gpu]` (= the bare host). The job runs on a matching online Fleet Agent host — matrix / parallel copies spread round-robin — as **one `run-script` command** through the signed channel, so the node's allowlist, the kill-switch (actor is the pipeline), the Ed25519 envelope and the command audit row all apply; a node without `run-script` allowed refuses it, by name. `container: true` pulls `runsOn`'s image on that host's Docker and `docker exec`s each step (`--gpus` when asked); `false` runs the steps with bash on the host. **Dual control, pre-taken**: an admin who is not the pipeline's creator approves the job on `/apps/[id]/settings` → *Jobs on your hosts*; the approval is pinned to a hash of the job as written (runsOn, placement, steps, oidc), so editing it fails the next build closed. **Nothing secret enters the command row** (which is stored): the source archive and an env file (secrets, OIDC token) go to object storage behind URLs that expire with the job and are deleted after it. Conditions, `always`, `continueOnError`, retries and step timeouts all hold: each step's "should I run" is decided on the platform for both outcomes of "has anything failed", so the host only picks between two booleans. Refused: any step other than shell, `checkout`, `setup-*`, `install`, `test`, `build` (`placement_unsupported_step` — so a host never deploys, pushes or scans), sidecar services, `persist`/`attach`, and a pull request not known to be from the same repository. | **No new `run-pipeline-job` capability** — that needed a new agent action in agent-go; reusing `run-script` keeps one exec path and the existing per-node grant. Output arrives when the job **finishes** (`run-script` returns one result), not streamed; the step log lines are attributed from markers. A canceled run does not stop a job already dispatched to a host. Bash hosts only (no Windows/PowerShell). Needs object storage (S3_*). |
| **G11 OIDC** | `oidc: true` (or `{ audience, awsRoleArn }`, or GitHub's `permissions: { id-token: write }`) gives the job an RS256 JWT in `IBRAHIM_OIDC_TOKEN` and at `IBRAHIM_OIDC_TOKEN_FILE`; with `awsRoleArn` it also sets `AWS_ROLE_ARN` / `AWS_WEB_IDENTITY_TOKEN_FILE` / `AWS_ROLE_SESSION_NAME`, so the AWS CLI and SDKs assume the role with no script. Issuer `PUBLIC_URL/oidc`, served without a session at `/oidc/.well-known/openid-configuration` and `/oidc/jwks`. Subjects are GitHub's shapes — `repo:<repo>:environment:<env>` for a job whose own `deploy` step ships there, else `repo:<repo>:ref:refs/heads/<branch>` / `refs/tags/<tag>`, and `repo:<repo>:pull_request` — so an existing trust policy changes only its issuer; `ref`, `sha`, `environment`, `workspace_id`, `project_id`, `run_id`, `job_id` are claims too. The key is created on first use in the vault (platform owner) and the JWKS lists every stored key. Tokens live `PIPELINE_OIDC_TTL_SECONDS` (15 min, never past the job timeout), are masked in the run log from the moment they are minted, and every mint is audited (`pipeline.oidc_token`). **A pull request not known to come from the same repository never gets one.** `/apps/[id]/settings` → Advanced → *Cloud identity* shows the issuer, the AWS provider URL and the audience, and warns when the issuer is not public https. | Opt-in per job rather than on every job: a job that never calls a cloud should hold no cloud identity. The environment in `sub` comes from the job's own deploy step, not from the branch rule — a test job on `main` must not get the production subject. No key rotation route yet (the JWKS already supports several keys). |

Frontend: `HostJobsCard` + `OidcIssuerCard` on app settings,
`PipelineJobDef.placement` / `oidc`. Not yet tested against a live Fleet Agent
host or a real cloud.

## 4. What we will not build, and why

| Not building | Why |
|---|---|
| Public marketplace / third-party actions in the build | Every supply-chain incident in CI since 2021 came through this door. G8 gives the reuse without it. |
| A general expression language in `if:` | It becomes a programming language nobody can audit. G9's closed set covers what pipelines actually branch on. |
| Hosted macOS/GPU fleet | Capital and ops cost we cannot win on. G10 runs on the customer's own machines. |
| CircleCI config import | Orbs and `parameters` do not map one-to-one; a half-working import is worse than the GH-spelling compatibility we already have. Revisit if customers ask. |

---

## 5. Beyond CircleCI — what only an integrated platform can do

CircleCI ends at "build passed". Ibrahim also owns the deploy, the runtime
telemetry, the alerts and the cases. These features need that, so no CI tool
can copy them.

### B1 — Test impact from production traces

We know which code paths production actually exercises (`ibrahim-traces`) and
which tests failed when which files changed (`test_runs` + commit diffs). Run
the tests touching changed files first, all tests after — failure feedback in
the first minute instead of the tenth.

### B2 — "Is this safe to ship?" as one verdict

One line on the build: tests, flaky-adjusted (a known flake does not block),
scan gate, load test vs the previous release's latency, open incidents on the
service, error budget left. Green means *ship*, not *compiled*. Kubernetes
already has "safe to ship" on the cluster; this is the same idea per build.

### B3 — Build ↔ incident link

When an alert fires after a deploy, the incident case already links the
deployment; extend it back to the build's diff, test changes and skipped tests.
"This release skipped `checkout.test.ts` (flaky, auto-retried)" is often the answer.

### B4 — Cost per build, against the cost of running it

`/ci` already prices runner minutes. Put it beside what the release costs to
*run* (cloud cost, cluster requests) — "this PR adds 0.5 vCPU to production"
in the PR comment, the way bundle-size bots work.

### B5 — Pipeline that fixes itself

PLAN_6 A3 explains failures; with G8 + G9 the assistant can propose the
pipeline change ("add `cache` keyed on `pnpm-lock.yaml` — saves ~2 min per
build, based on the last 30 runs") as a diff through the shipped
action-request approval. Same safety as model-proposed pipelines:
`enforcePipelineInvariants` decides, not the prompt.

### B6 — Preview environments per PR

Build → release → deploy a PR to an ephemeral environment on the same target,
torn down on merge, URL in the PR comment. Vercel's best feature, available
here on any target we already deploy to (k8s namespace, swarm stack, Railway
preview).

## 5a. Built — B2 safe to ship (2026-11-08)

No migration, nothing stored. Backend `ibrahim-service/src/modules/ci-insights/ship-verdict.ts`
+ `GET /ci/runs/:runId/verdict`; tests in `test/ci-ship-verdict.test.ts` (the
judgements) and `test/ci-insights-routes.test.ts` (the route).

| Check | Read from | pass · warn · fail |
|---|---|---|
| **Build** | the run row + 30 days of the project's runs | passed · failed ONLY in jobs that failed-then-passed on one commit ≥ 2× recently (retry it) · any other failure, or canceled |
| **Tests** | `step.tests` + this run's `test_runs` failures, flakiness from `testReport` over the same 30 days | clean · every failing case passed on the same commit elsewhere · a real failure (a count with no case names cannot be excused) |
| **Security gate** | this run's `scan_runs` | nothing high/critical · high/critical in a reporting-only scan · a gate tripped |
| **Load test** | load tests related to the app, the run's `releases` row, healthy `deployments` of that release | the run that started while this release was live, p95 within 20% of the previous release · ≥ 20% slower · thresholds failed |
| **Incidents** | open `support_cases` of type `incident` on the production environment's monitored services | none · open, not P1 · P1 / critical ("ship only if this is the fix") |
| **Error budget** | the services' SLOs (`getSloStatus`), else the service's own 24h error-rate target | budget left · at risk / above target · exhausted |

Verdict: `hold` on any fail, `caution` on any warn, `pending` while the build
runs, else `ship`. **A check that cannot be answered is `unknown`, never a
pass**: it does not move the verdict and is named in `unchecked` and in the
headline. One exception moves it: a green build with **no test report** is
`caution` — green there only means it compiled, which is the thing B2 exists not
to call "ship". Incidents and budget ride `read:support` / `read:observe` on top
of `read:pipelines`; a token without them gets `unknown` for that check, never a
403. Slow SLO/metric reads time out at 4s into `unknown`.

Shown: a **Safe to ship?** card above the build summary (`/apps/[id]/pipeline`
build panel and `/ci` executions), refreshed every minute, and as the first
block of the pull-request comment (non-pass checks in a `<details>`). A verdict
that fails to compute never costs the PR its summary. A PR build makes no
release, so its load-test check is `unknown` with that reason. Not tested against
live incidents/SLOs yet.

## 5b. Built — B6 preview environments per PR (2026-11-08)

Migration `0100_app_previews` (one new table) — applied to the local test DB
only, not yet to Supabase. Backend `ibrahim-service/src/modules/applications/previews.ts`
+ `preview-routes.ts`, queue `app-previews`; tests in `test/applications-previews.test.ts`.

| Piece | What shipped |
|---|---|
| **Settings** | `config.previews` on the application (no column): on/off, target (default: the staging environment's, else the app's), a wildcard **base domain**, `ttlHours` (72), `maxOpen` (5). `PUT /applications/:id/previews/settings` refuses a target that is not Kubernetes or Vercel. `/apps/[id]/settings` → **Pull request previews**, which also says when the pipeline has no `pullRequest` trigger (no preview would ever start). |
| **Request** | A green PR build calls the preview hook from the runner **before** the PR comment is posted, so the comment already reads "deploying". The deploy itself is queued. **A fork never gets one**, and neither does a PR whose origin the provider did not state (G7/G10/G11's rule): a preview runs the PR's code with the app's staging variables. Past `maxOpen`, the PR is refused with the limit named. |
| **Kubernetes** | Namespace `<slug>-pr-<n>` (a DNS label, slug cut to fit 63), created with `ibrahim.io/preview-app` + `ibrahim.io/preview-pr` labels. A namespace with that name that we did not label is a **refusal, never a takeover**. The registry pull secret is copied in from the app's namespace. The release's image runs through the shipped kubernetes driver with 1 replica, and an Ingress for `pr-<n>.<baseDomain>` is written with the shipped `ingressManifest`. Refused for a hand-written `manifest` (it names its own namespace) and for a build that pushed no image. |
| **Vercel** | The shipped driver, with any `vercelTarget`/`alias` override stripped so a PR can never go to production. The URL Vercel returns is now kept (`ctx.providerUrl`), and the deployment id is stored for removal. |
| **Teardown** | The webhook now reads PR **closed/merged** (GitHub `closed`, GitLab `close`/`merge`, Bitbucket `fulfilled`/`rejected`) and queues removal of that PR's previews. A Kubernetes namespace is deleted only while it still carries this app's and this PR's labels. On Vercel, `DELETE /v13/deployments/:id` is called (404 = already gone). Also removable by hand, and a 15-minute sweep removes anything past `expires_at`, `failed` included, in case the close event never arrived. |
| **PR comment** | A preview line under the verdict: deploying · the URL · running with no domain · failed + why · not created + why · removed (merged / closed / expired / by hand). It is re-rendered when the preview changes state. |
| **Safety around it** | With previews on, a PR build's `deploy` step is **skipped**: `stepEnvironment` falls back to `production`, so a PR could otherwise ship to production. Auto-deploy after a green build no longer fires for PR builds at all, for any app; the push of that branch already deploys. |

Not done: Docker Swarm, SSH, Fleet Agent and Railway previews, which are refused
by name. No preview logs page: the last driver line rides on the error. The
generated templates still trigger only on push, so a pull-request trigger has to
be added in YAML. Not tested against a live cluster, a real Vercel project or
real close webhooks.


## 5c. Built — B1 test impact · B3 build ↔ incident · B4 cost · B5 self-fixing pipeline (2026-11-08)

Migration `0101_test_skipped_cases` (`test_runs.skipped_cases` jsonb, additive) —
applied to the local test DB only, not yet to Supabase. Backend
`pipelines/test-impact.ts` · `ci-insights/what-shipped.ts` ·
`ci-insights/build-cost.ts` · `ci-insights/suggestions.ts`; tests in
`test/ci-integrated.test.ts` (the judgements), `test/ci-insights-routes.test.ts`
(cost + suggestions over real runs) and `test/support-correlation.test.ts`
(what shipped).

| Item | What shipped | Where it differs from §5 |
|---|---|---|
| **B1 test impact** | `test-split` now ORDERS each node's slice impacted-first and writes a second list, `$IBRAHIM_IMPACTED_TEST_FILES` (always present, possibly empty), so a pipeline can run `$(cat $IBRAHIM_IMPACTED_TEST_FILES)` as its own fast step before the full suite. A test file is impacted by evidence only: it **changed**; its name **covers** a changed file (`cart.ts` ↔ `cart.test.ts` · `test_cart.py` · `cart_test.go` · `CartTest.java`); it **failed before when that file changed** (co-failure over this project's last 200 builds); and among those, files **production runs** (span counts on `attributes.code.filepath` / `code.file.path` in `ibrahim-traces*` for the app, 7 days, 3 s timeout) go first. Every test still runs and nothing is dropped; the partition is still `planSplit`'s, so parallel nodes cannot disagree about which files they own. `with.impact: false` keeps path order. History needs two new records: the runner now writes the **complete** changed-file list onto `commit.changedFiles` the first time it reads one (one shared read for the path filter, `changed()` and `test-split`; a truncated list is never recorded, ≤ 500 paths), and `test-report` stores the failing case's `file` beside its classname. The step log names the top five with their reasons; the canvas card says "N of M test files run first". | Ordering, not selection: running only impacted tests would make "green" mean "the tests we guessed passed". Production traces only break ties among impacted files — traffic says a change matters, not which test covers it. Needs a `test-split` step (no `test-split` ⇒ no ordering). |
| **B3 build ↔ incident** | `GET /support/cases/:id/what-shipped` (`read:support` + `read:pipelines`) and a **What shipped** tab in the case's technical panel. The deployment the case links — or, when none is linked, the last healthy deploy of the case's application within 3 h before its first symptom, labelled "not linked" — is read back through its release to the build, and the build is asked what it did NOT do: tests it **skipped** (by name, from the new `skipped_cases`), a test **step/job skipped** by a condition, a step that **passed only on a retry**, a failure **tolerated** by `continueOnError`, an **automatic retry** of a flaky failure (`ci_auto_retries`), a job that **failed on another build of the same commit**, and — from the provider's compare against the release it replaced — test files the change **deleted** and source changed with **no test beside it**. The verdict card (B2) for that build renders underneath. The same lines ride into the case AI context for incidents and cases with a linked deployment. | Read on demand, never stored and never auto-linked: the fallback deployment is shown as a correlation the person can link, not written onto the case. A case finds its application by `applicationId`, by its monitored service's `app-<slug>-<slot>` slug, or by the deploy service it names. A truncated compare never claims "no test changed". |
| **B4 cost per build vs running it** | `GET /ci/runs/:runId/cost`, a **Cost** card under the verdict (build panel + `/ci` executions) and a **Cost** block in the PR comment. Three figures, each refusing to guess: **build** runner minutes × the `/ci` rate against the median of the last 20 default-branch builds (minutes only until a rate is set); **running it** — production's requested footprint from `app_scaling` (instances, or the autoscaler minimum, × per-instance requests) priced by the cluster's own `k8s_cost_rates` row; **this change** — Kubernetes workloads (`Deployment`/`StatefulSet`/`ReplicaSet`/`Rollout`: `replicas × Σ requests`) and compose services (`deploy.replicas × reservations`) in YAML files the change touches, read at the compare base and the head: "this change adds +0.5 vCPU and +0.5 GiB of requests — about +$16.43/month". | No catalogue fallback for the price: a requests-based per-core rate exists only where an operator set one, and a list-price guess per vCPU would be a number nobody can budget against. Helm templates (`{{ }}`) are named and left unread. Resources set on the platform cannot change in a PR, which the line says; a cost that cannot be read never costs the PR its comment. |
| **B5 pipeline that fixes itself** | `GET /ci/projects/:projectId/suggestions` + `POST …/suggestions/apply`, a **Suggested from your builds** panel on `/apps/[id]/pipeline`, and two assistant tools in the application scope: `getPipelineSuggestions` (read) and `proposePipelineChange` (write — an action request a person approves). Suggestions are derived from 30 days of run rows, each with its evidence sentence, the runner minutes it would have saved and a YAML diff: **retry a flaky step** (failed then passed on one commit ≥ 2×; `retry: { attempts: 2 }`), **skip documentation-only pushes** (≥ 3 and ≥ 10% of the pushes with a recorded file list; `pathsIgnore: ['**/*.md', 'docs/**']`), **time out a step that hung** (> 10× its median and > 10 min; 3× its p95), and — advisory only, no patch — **split a slow test job** (median > 8 min with test reports). The model never writes the change: apply sends an id and the definition `hash`, the server recomputes the suggestion NOW, applies its typed patch, and `enforceChangeInvariants` decides — the stored definition may differ only in `retry` / `timeoutSeconds` on non-shipping, non-gating steps and `triggers.push.pathsIgnore`; jobs, steps, commands and every other trigger must be byte-identical, then the shipped normalizer runs. Audited (`ci.suggestion_apply`). | Not `enforcePipelineInvariants`: that re-pins a *generated* pipeline and would rewrite triggers on an existing one. An edit gets the narrower diff validator. No dependency-cache suggestion — G1 made the cache automatic. A pipeline in the repository gets the diff to commit, not an Apply. Jobs built from library items are not patched by index. |

Frontend: `WhatShipped` (case panel tab), `BuildCostCard`, `PipelineSuggestions`,
the canvas impact line, and the API layer in `lib/api/endpoints/{ci,support}.ts`.
Not tested against a live git provider, a real cluster rate or real traces.

---

## 6. Suggested order

| Phase | Items | Why first |
|---|---|---|
| 1 — fast feels | G1 cache · G3 cancel superseded · G4 path filters · G12 workspaces | Small, every build gets faster, no new concepts in the UI |
| 2 — scale tests | G2 layer cache · G5 matrix · G6 test splitting | The CircleCI headline features; G6 reuses data we already store |
| 3 — reuse + debug | G8 step library · G9 conditions · G7 debug a job | Turns one-pipeline users into many-pipeline orgs |
| 4 — reach | G10 runner placement · G11 OIDC | Unlocks GPU/ARM/self-hosted and keyless cloud deploys |
| 5 — differentiate | ~~B2 safe-to-ship~~ (built, §5a) · ~~B6 previews~~ (built, §5b) · ~~B1 test impact · B3–B5~~ (built, §5c) | What no CI tool can copy |

After phase 2 the honest pitch is: *as fast as CircleCI, and it also deploys,
canaries, watches and rolls back what it built.*
