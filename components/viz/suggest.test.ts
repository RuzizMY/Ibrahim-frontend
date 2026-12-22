import { describe, expect, it } from "vitest";
import { suggestVizTypes, type QueryShape } from "./suggest";

const shape = (over: Partial<QueryShape>): QueryShape => ({
  dimensions: 0,
  metrics: 0,
  timeSeries: false,
  categories: null,
  ...over,
});
const types = (over: Partial<QueryShape>) => suggestVizTypes(shape(over)).map((s) => s.def.type);

describe("suggestVizTypes", () => {
  it("recommends a KPI for one ungrouped measure", () => {
    expect(types({ metrics: 1 })[0]).toBe("kpi");
  });

  it("recommends a line for a measure over time", () => {
    expect(types({ dimensions: 1, metrics: 1, timeSeries: true })[0]).toBe("line");
  });

  it("recommends a donut only when the categories are known to be few", () => {
    expect(types({ dimensions: 1, metrics: 1, categories: 4 })[0]).toBe("donut");
    expect(types({ dimensions: 1, metrics: 1, categories: 40 })[0]).toBe("bar");
    expect(types({ dimensions: 1, metrics: 1, categories: null })[0]).toBe("bar");
  });

  it("recommends a table when there is nothing to measure", () => {
    expect(types({ dimensions: 3 })).toEqual(["table"]);
  });

  it("recommends a pivot for two groupings of one measure", () => {
    expect(types({ dimensions: 2, metrics: 1 })[0]).toBe("pivot");
  });

  it("never offers a form the registry says cannot draw the query", () => {
    // a part-of-whole chart takes exactly one metric; a graph needs a mapping
    const offered = types({ dimensions: 1, metrics: 3 });
    expect(offered).not.toContain("donut");
    expect(offered).not.toContain("kpi");
    expect(types({ dimensions: 2, metrics: 1 })).not.toContain("graph");
  });
});
