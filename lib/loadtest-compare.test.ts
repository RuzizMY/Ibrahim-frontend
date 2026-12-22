import { describe, expect, it } from "vitest";
import type { LoadTestRunBrief, LoadTestSummary } from "@/lib/api/endpoints/loadtests";
import { compareCaveats, compareSteps, compareSummaries, rangeCovering, windowStats } from "./loadtest-compare";

const summary = (over: Partial<LoadTestSummary> & { p95?: number; med?: number }): LoadTestSummary => ({
  durationMs: 60_000,
  requests: 1000,
  rps: 100,
  failedRate: 0,
  latency: { avg: 50, min: 1, med: over.med ?? 40, max: 900, p90: 90, p95: over.p95 ?? 100, p99: 200 },
  vusMax: 10,
  iterations: 100,
  checks: { passes: 1, fails: 0 },
  dataReceivedBytes: 0,
  dataSentBytes: 0,
  steps: [],
  ...over,
});

const verdicts = (base: LoadTestSummary, now: LoadTestSummary) =>
  Object.fromEntries(compareSummaries(base, now).map((r) => [r.key, r.verdict]));

describe("compareSummaries", () => {
  it("calls a latency change a regression only when it is large both ways", () => {
    // +50% but one millisecond: noise
    expect(verdicts(summary({ med: 2 }), summary({ med: 3 })).p50).toBe("same");
    // +8ms on 100ms: under the 10% share
    expect(verdicts(summary({ p95: 100 }), summary({ p95: 108 })).p95).toBe("same");
    expect(verdicts(summary({ p95: 100 }), summary({ p95: 140 })).p95).toBe("worse");
    expect(verdicts(summary({ p95: 100 }), summary({ p95: 70 })).p95).toBe("better");
  });

  it("compares the error rate in points and throughput as a share", () => {
    expect(verdicts(summary({ failedRate: 0 }), summary({ failedRate: 0.004 })).errors).toBe("same");
    expect(verdicts(summary({ failedRate: 0 }), summary({ failedRate: 0.02 })).errors).toBe("worse");
    expect(verdicts(summary({ rps: 100 }), summary({ rps: 80 })).rps).toBe("worse");
    // a rise from nothing has no percentage, and says so rather than +Infinity
    expect(compareSummaries(summary({ failedRate: 0 }), summary({ failedRate: 0.02 })).find((r) => r.key === "errors")?.change).toBeNull();
  });

  it("says unknown when a side is missing", () => {
    const blank = summary({});
    blank.latency.p99 = null;
    expect(verdicts(blank, summary({})).p99).toBe("unknown");
  });
});

describe("compareSteps", () => {
  it("matches by name and puts the worst regression first", () => {
    const step = (name: string, p95: number) => ({ name, requests: 1, failedRate: 0, avg: p95, min: 1, med: p95, max: p95, p90: p95, p95, p99: p95 });
    const rows = compareSteps(
      summary({ steps: [step("Login", 100), step("Orders", 100), step("Gone", 100)] }),
      summary({ steps: [step("Login", 105), step("Orders", 300), step("New", 50)] }),
    );
    expect(rows.map((r) => [r.label, r.verdict])).toEqual([
      ["Orders", "worse"],
      ["Login", "same"],
    ]);
  });
});

describe("compareCaveats", () => {
  const brief = (over: Partial<LoadTestRunBrief>): LoadTestRunBrief =>
    ({ testVersion: 3, runnerLabel: "Platform", environment: "staging", summary: summary({}), ...over }) as LoadTestRunBrief;

  it("is empty for like-for-like runs and names every difference otherwise", () => {
    expect(compareCaveats(brief({}), brief({}))).toEqual([]);
    const caveats = compareCaveats(brief({}), brief({ testVersion: 4, summary: summary({ vusMax: 50 }), runnerLabel: "edge-1" }));
    expect(caveats.join(" | ")).toMatch(/version 3.*version 4.*10 users then, 50 now.*Platform then, edge-1 now/);
  });
});

describe("run window helpers", () => {
  it("picks the smallest range that reaches the start of the run", () => {
    const now = 10_000_000_000;
    expect(rangeCovering(now - 5 * 60_000, now)).toBe("15m");
    expect(rangeCovering(now - 15 * 60_000, now)).toBe("1h");
    expect(rangeCovering(now - 3 * 3_600_000, now)).toBe("6h");
    expect(rangeCovering(now - 8 * 24 * 3_600_000, now)).toBeNull();
  });

  it("reads peak and mean inside the window only", () => {
    const points = [
      { ts: 5, value: 99 },
      { ts: 10, value: 20 },
      { ts: 15, value: null },
      { ts: 20, value: 40 },
      { ts: 30, value: 99 },
    ];
    expect(windowStats(points, 10, 20)).toEqual({ peak: 40, avg: 30, samples: 2 });
    expect(windowStats(points, 100, 200)).toBeNull();
  });
});
