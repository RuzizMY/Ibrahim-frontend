import { describe, expect, it } from "vitest";
import { suggestPanel, matchesSuggestion } from "./panel-suggest";
import type { MetricMapping, PanelConfig } from "@/lib/api/endpoints/observe";

/** A mapping shaped like the mysqld_exporter direct-scrape template. */
const mapping: MetricMapping = {
  up: { expr: "mysql_up", label: "MySQL reachable", unit: "none", agg: "last" },
  connections: { expr: "sum(mysql_global_status_threads_connected)", label: "Threads connected", unit: "count", agg: "avg" },
  max_connections: { expr: "max(mysql_global_variables_max_connections)", label: "Max connections", unit: "count", agg: "last" },
  connections_pct: { expr: "ratio(a, b)", label: "Connection pool used", unit: "percent", agg: "avg" },
  queries: { expr: "rate(mysql_global_status_queries)", label: "Queries/s", unit: "ops", agg: "avg" },
  slow_queries: { expr: "rate(mysql_global_status_slow_queries)", label: "Slow queries/s", unit: "ops", agg: "avg" },
  reads: { expr: "rate(a)", label: "SELECT/s", unit: "ops", agg: "avg" },
  writes: { expr: "rate(b)", label: "Writes/s", unit: "ops", agg: "avg" },
  rollbacks: { expr: "rate(c)", label: "Rollbacks/s", unit: "ops", agg: "avg" },
  network_in: { expr: "rate(d)", label: "Bytes in/s", unit: "bytes", agg: "avg" },
  network_out: { expr: "rate(e)", label: "Bytes out/s", unit: "bytes", agg: "avg" },
  latency: { expr: "p95", label: "Latency", unit: "ms", agg: "p95" },
};

const s = (keys: string[], service?: { slo: { p95LatencyMs: number; errorRatePct: number; uptimePct: number } }) =>
  suggestPanel(keys, mapping, { service })!;

describe("panel suggestion", () => {
  it("answers nothing for a key the service does not map", () => {
    expect(suggestPanel(["nope"], mapping)).toBeNull();
  });

  it("draws a percentage as a gauge pinned to 0–100, with the template bands", () => {
    const { panel } = s(["connections_pct"]);
    expect(panel.type).toBe("gauge");
    expect([panel.min, panel.max]).toEqual([0, 100]);
    expect(panel.thresholds).toEqual([
      { value: 70, color: "amber" },
      { value: 85, color: "red" },
    ]);
  });

  it("draws a rate as an area starting at zero, never with an invented threshold", () => {
    const { panel } = s(["queries"]);
    expect(panel.type).toBe("area");
    expect(panel.unit).toBe("ops");
    expect(panel.min).toBe(0);
    expect(panel.max).toBeUndefined();
    expect(panel.thresholds).toEqual([]);
  });

  it("reads a 0/1 flag as a stat, not a gauge of half-up", () => {
    const { panel } = s(["up"]);
    expect(panel.type).toBe("stat");
    expect(panel.layout).toMatchObject({ w: 4, h: 6 });
  });

  it("stacks a breakdown that adds up", () => {
    const { panel } = s(["reads", "writes", "rollbacks"]);
    expect(panel.stacked).toBe(true);
  });

  it("refuses to stack a series against its own ceiling", () => {
    const { panel } = s(["connections", "max_connections"]);
    expect(panel.stacked).toBe(false);
    // and the limit is drawn flat rather than as another contribution
    expect(panel.series.find((x) => x.key === "max_connections")!.color).toBe("slate");
  });

  it("colours failure red and leaves the headline series alone", () => {
    const { panel } = s(["queries", "slow_queries"]);
    expect(panel.series.map((x) => x.color)).toEqual(["primary", "red"]);
  });

  it("names the panel from what the series have in common", () => {
    expect(s(["network_in", "network_out"]).panel.title).toBe("Bytes");
    expect(s(["queries"]).panel.title).toBe("Queries/s");
  });

  it("warns instead of guessing when two units share one axis", () => {
    const out = s(["connections", "queries"]);
    expect(out.warning).toContain("do not share a unit");
    expect(out.panel.unit).toBeUndefined();
    expect(out.panel.min).toBeUndefined();
  });

  it("puts the red line at the SLO the service declared, and nowhere without one", () => {
    expect(s(["latency"]).panel.thresholds).toEqual([]);
    const withSlo = s(["latency"], { slo: { p95LatencyMs: 200, errorRatePct: 1, uptimePct: 99.9 } });
    expect(withSlo.panel.thresholds).toEqual([{ value: 200, color: "red" }]);
    expect(withSlo.panel.percentiles).toBe(true);
  });

  it("widens to the full row once too many series share it", () => {
    expect(s(["queries", "slow_queries", "reads", "writes"]).panel.layout.w).toBe(12);
    expect(s(["queries", "slow_queries"]).panel.layout.w).toBe(6);
  });

  it("says why, one line per decision", () => {
    expect(s(["connections_pct"]).reasons.length).toBeGreaterThan(1);
  });

  it("keeps the caller id and position, so applying never moves the panel", () => {
    const base: PanelConfig = {
      id: "panel-7",
      title: "mine",
      type: "line",
      series: [{ key: "queries" }],
      stacked: false,
      percentiles: false,
      thresholds: [],
      layout: { x: 6, y: 24, w: 6, h: 8 },
    };
    const { panel } = suggestPanel(["queries"], mapping, { base })!;
    expect(panel.id).toBe("panel-7");
    expect([panel.layout.x, panel.layout.y]).toEqual([6, 24]);
  });

  it("goes quiet once the draft already matches", () => {
    const { panel } = s(["queries"]);
    expect(matchesSuggestion(panel, panel)).toBe(true);
    expect(matchesSuggestion({ ...panel, type: "bar" }, panel)).toBe(false);
    // a title the user typed is not part of the shape, so it never un-applies the strip
    expect(matchesSuggestion({ ...panel, title: "Traffic" }, panel)).toBe(true);
  });
});
