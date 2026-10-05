// K6_TESTING L2 — one run against its test's baseline.
//
// A comparison is only as good as the claim "same test, same load". When that
// does not hold — another version of the test, a different number of users — the
// table still shows, with the difference NAMED above it: hiding the numbers
// would be worse, and presenting them as like-for-like would be a lie.
import type { LoadTestRunBrief, LoadTestSummary } from "@/lib/api/endpoints/loadtests";

export type Verdict = "better" | "same" | "worse" | "unknown";

export interface CompareRow {
  key: string;
  label: string;
  unit: "ms" | "rate" | "rps";
  base: number | null;
  now: number | null;
  /** relative change, 0.12 = 12% higher; null when either side is missing or the base is 0 */
  change: number | null;
  verdict: Verdict;
}

/** Latency must move by both a share AND an absolute amount: 2ms → 3ms is +50% and is noise. */
const LATENCY_SHARE = 0.1;
const LATENCY_MS = 5;
/** error rate is compared in percentage points, 0.005 = half a point */
const ERROR_POINTS = 0.005;
const THROUGHPUT_SHARE = 0.1;

const change = (base: number | null, now: number | null): number | null =>
  base == null || now == null || base === 0 ? null : (now - base) / base;

function latencyVerdict(base: number | null, now: number | null): Verdict {
  if (base == null || now == null) return "unknown";
  const diff = now - base;
  if (Math.abs(diff) < LATENCY_MS || Math.abs(diff) < base * LATENCY_SHARE) return "same";
  return diff > 0 ? "worse" : "better";
}

function latencyRow(key: string, label: string, base: number | null | undefined, now: number | null | undefined): CompareRow {
  const b = base ?? null;
  const n = now ?? null;
  return { key, label, unit: "ms", base: b, now: n, change: change(b, n), verdict: latencyVerdict(b, n) };
}

export function compareSummaries(base: LoadTestSummary, now: LoadTestSummary): CompareRow[] {
  const errorDiff = now.failedRate - base.failedRate;
  const rpsChange = change(base.rps, now.rps);
  return [
    latencyRow("p50", "Median", base.latency.med, now.latency.med),
    latencyRow("p95", "p95", base.latency.p95, now.latency.p95),
    latencyRow("p99", "p99", base.latency.p99, now.latency.p99),
    {
      key: "errors",
      label: "Error rate",
      unit: "rate",
      base: base.failedRate,
      now: now.failedRate,
      change: change(base.failedRate, now.failedRate),
      verdict: Math.abs(errorDiff) < ERROR_POINTS ? "same" : errorDiff > 0 ? "worse" : "better",
    },
    {
      key: "rps",
      label: "Requests per second",
      unit: "rps",
      base: base.rps,
      now: now.rps,
      change: rpsChange,
      // fewer requests under the same load is the system slowing down
      verdict: rpsChange == null ? "unknown" : Math.abs(rpsChange) < THROUGHPUT_SHARE ? "same" : rpsChange < 0 ? "worse" : "better",
    },
  ];
}

/** Steps present in both runs, matched by name, compared on p95; worst regression first. */
export function compareSteps(base: LoadTestSummary, now: LoadTestSummary): CompareRow[] {
  const before = new Map(base.steps.map((s) => [s.name, s]));
  return now.steps
    .flatMap((step) => {
      const old = before.get(step.name);
      return old ? [latencyRow(`step:${step.name}`, step.name, old.p95, step.p95)] : [];
    })
    .sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
}

/** Why the two runs are not like for like — empty when they are. */
export function compareCaveats(base: LoadTestRunBrief, now: LoadTestRunBrief): string[] {
  const out: string[] = [];
  if (base.testVersion !== now.testVersion) {
    out.push(`the test changed in between (baseline ran version ${base.testVersion}, this run version ${now.testVersion})`);
  }
  const b = base.summary?.vusMax ?? 0;
  const n = now.summary?.vusMax ?? 0;
  if (b !== n) out.push(`the load differs (${b} users then, ${n} now)`);
  if (base.runnerLabel !== now.runnerLabel) out.push(`a different load generator (${base.runnerLabel} then, ${now.runnerLabel} now)`);
  if (base.environment !== now.environment) out.push(`a different environment (${base.environment} then, ${now.environment} now)`);
  return out;
}

export type WindowRange = "15m" | "1h" | "6h" | "24h" | "7d";
const RANGE_MS: Array<[WindowRange, number]> = [
  ["15m", 15 * 60_000],
  ["1h", 3_600_000],
  ["6h", 6 * 3_600_000],
  ["24h", 24 * 3_600_000],
  ["7d", 7 * 24 * 3_600_000],
];

/**
 * The metric charts only answer relative ranges ("the last hour"). This is the
 * smallest one that still reaches back to when a run started — or null when the
 * run is older than any of them, which the panel says rather than drawing empty.
 */
export function rangeCovering(startedAtMs: number, nowMs: number): WindowRange | null {
  const age = nowMs - startedAtMs + 60_000;
  return RANGE_MS.find(([, ms]) => ms >= age)?.[0] ?? null;
}

/** Peak and mean of the points inside a window; null when none fall in it. */
export function windowStats(points: Array<{ ts: number; value: number | null }>, fromMs: number, toMs: number): { peak: number; avg: number; samples: number } | null {
  const inside = points.filter((p) => p.ts >= fromMs && p.ts <= toMs && p.value != null).map((p) => p.value as number);
  if (inside.length === 0) return null;
  return { peak: Math.max(...inside), avg: inside.reduce((sum, v) => sum + v, 0) / inside.length, samples: inside.length };
}
