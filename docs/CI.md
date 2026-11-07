Not yet as a CI Insights product. Ibrahim is stronger as an integrated delivery workspace; Mergify is much stronger at answering “Is CI reliable, slow, flaky, expensive, or blocked?”

Ibrahim currently provides:

- Visual pipeline authoring, templates, app/environment deployment flow, approvals, retries, live logs, artifacts, releases, test reports, security scans, signing, and a Performance-test pipeline step.
- Per-run and per-step status/duration, plus retry and timeout controls.
- A direct connection between build, release, deployment, security, and application operations.

Mergify CI Insights focuses on CI observability: job health scores, historical duration/failure trends, flakiness detection, automatic targeted retries, PR summaries, notifications, CI issue tracking, runner fleet health, queue time, and job-level cost attribution. It supports CI data across GitHub Actions, Jenkins, and Buildkite, with CircleCI planned. [Mergify CI Insights](https://mergify.com/product/ci-insights)

| Capability | Ibrahim today | Mergify CI Insights |
|---|---|---|
| Build and deploy pipelines | Strong | Not its core purpose |
| Visual pipeline configuration | Strong | Limited / external CI remains source of truth |
| Build logs, artifacts, releases | Strong | Secondary |
| Test and security result display | Strong | More CI-health focused |
| Per-step retries | Present | Present, plus flaky-aware automatic retry |
| Job health over time | Missing | Core feature |
| Flaky test / job detection | Missing | Core feature |
| Duration regression detection | Missing | Core feature |
| Queue-time analysis | Missing | Core feature |
| Runner fleet analysis | Missing | Core feature |
| CI cost per runner/job | Missing | Core feature |
| PR-level CI summaries | Missing | Core feature |
| CI issue tracking / external sync | Missing | Core feature |
| Multi-CI-provider observability | Limited | Core feature |

The key difference is this:

```text
Ibrahim today:
Build → Test → Scan → Release → Deploy

CI Insights benchmark:
Historical job events → health / flake / slowdown / queue / cost analysis
                         → automatic retry / alert / PR summary / issue
```

Your data model already has a good foundation: run status, run duration, job/step status and duration, attempts, test failures, and logs. To compete with the CI Insights side, add a separate **CI Health** layer rather than overcrowding the existing Pipeline builder.

Recommended structure:

```text
Application
├── Pipeline              Configure how this app ships
├── Builds                Inspect individual runs
├── CI health             Understand reliability and speed over time
│   ├── Overview
│   ├── Jobs
│   ├── Flaky failures
│   ├── Runners
│   └── Cost & efficiency
└── Releases / Deployments
```

Highest-value roadmap:

1. Capture job-level events for every run: queued, started, ended, runner, retry reason, conclusion, commit/PR, branch, and estimated cost.

2. Add CI Health overview:
   - success rate;
   - median / p95 queue time;
   - median / p95 job duration;
   - failed runs;
   - flaky jobs;
   - time wasted retrying;
   - trend versus prior period.

3. Add a Job health table:

   | Job | Health | Failure rate | Flaky rate | p95 duration | Queue time | Trend |
   |---|---:|---:|---:|---:|---:|---|
   | Unit tests | Needs attention | 12% | 8% | 14m | 3m | Slower |

4. Detect flaky jobs conservatively:
   - same commit succeeds after retry;
   - same job fails intermittently in a rolling window;
   - failures without meaningful code changes;
   - classify as “possible flake” until enough evidence exists.

5. Use targeted auto-retry:
   - retry only an approved flaky job;
   - never silently retry deployment, release, security-gate, or destructive steps;
   - show: “Retried automatically because this job has succeeded on retry in 7 of its last 9 failures.”

6. Add PR / commit summaries:
   - “Build passed in 11m 42s.”
   - “Integration test retried once and passed.”
   - “This build is 3m slower than its usual duration.”
   - “Security scan found 1 high-severity issue.”

7. Add runner intelligence if Ibrahim owns or observes runners:
   - availability, queue time, failure rate, p95 duration, utilisation, cost, and degraded-runner alerts.

I would position Ibrahim as:

> **Delivery control plane with CI intelligence**

—not as a direct Mergify clone. Your advantage is that you can relate CI problems to security findings, load tests, releases, deployments, infrastructure, and runtime health. Mergify’s advantage is mature historical CI analytics and automated remediation.
---

## Built — CI health (2026-11-05)

Shipped as `/ci` (sidebar → Applications → CI health) and `/apps/[id]/ci` (Pipeline → CI health), one
component (`components/ci/CiInsights.tsx`) with the project pinned on the app tab. Backend module
`ibrahim-service/src/modules/ci-insights/`, migration `0093_ci_insights`.

| Tab | What it answers | Source |
|---|---|---|
| Overview | success rate, executions, failures, median/p95 duration, median/p95 queue, flaky jobs, time lost to flakes, estimated cost — each against the previous period of equal length; four charts with the previous period dashed | `GET /ci/summary` |
| Jobs | per (pipeline, job): executions, failure %, flaky %, median/p95/total duration, queue, health + reasons, last-12 trend dots, auto-retry approval | `GET /ci/jobs` |
| Executions | every job that ran to an end; drawer shows steps as duration bars, tests, runner, and the build summary | `GET /ci/executions` |
| Tests | failing tests from `test-report` steps; flaky = same job + step on the same commit did not list it | `GET /ci/tests` |
| Runners | per Docker host: labels, p95 queue, avg duration, jobs/hr, vs fleet, success rate, health; expands into duration / queue / activity percentiles | `GET /ci/runners` |
| Settings | runner cost per minute (admin), workspace auto-retry switch, approved jobs, recent automatic retries | `/ci/settings` · `/ci/policies` · `/ci/auto-retries` |

Rules the code enforces (`analysis.ts`, pinned by `test/ci-insights-analysis.test.ts`):

- **An execution is a job inside a run.** Skipped/queued jobs are not executions; canceled ones do not count against the success rate.
- **Flaky is evidence**: a step that passed on retry, or the same job failing and passing on the same commit. One observation = `possible flake`, two = `flaky`. A job failing on every commit is `broken`, never flaky. Fewer than 3 executions = `too few runs`.
- **Queue time belongs to the run** (`startedAt − createdAt`), counted once per run.
- **Slower** = median ≥ 20% *and* ≥ 30s above the previous period.
- **Cost is null until a rate is set** — never shown as free.
- A window is at most 90 days and reads at most 5,000 runs; past that the response says `truncated`.

Runner identity: from now on the runner stamps `runner { host, label, image, worker }` on each job in
`pipeline_runs.jobs` (host = the `DOCKER_HOST` machine). Older runs are counted as `unattributed`, not guessed.

Automatic retry (`autoretry.ts`): off by default (workspace switch, admin) and per job (editor approval).
After a build fails, a **new build of the same commit** is queued only when every failed job is approved,
none of them holds `deploy · docker-push · publish-static · security-gate · load-test · http-test · scan`
(refused at approval for visual pipelines, re-checked at run time for YAML), nothing shipped in that build,
and the per-commit cap (1–3) is not used up. Each retry writes a `ci_auto_retries` row with the evidence
sentence and a `BuildAutoRetried` timeline event; the build summary shows it.

PR/commit summaries: `GET /ci/runs/:runId/summary` — shown in the build panel on `/apps/[id]/pipeline`
and in the execution drawer. Posting it as a PR comment on the git provider is **not** built yet.

Not built: multi-CI-provider ingest (GitHub Actions / Jenkins / Buildkite), CI issue tracking / external
sync, alert rules on CI health, posting summaries to the provider.
