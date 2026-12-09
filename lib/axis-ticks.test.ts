import { describe, expect, it } from "vitest";
import { decimalsFor, niceStep, yAxisScale } from "./axis-ticks";

const labels = (values: number[], unit: Parameters<typeof yAxisScale>[1]) => {
  const scale = yAxisScale(values, unit);
  return scale.ticks.map(scale.format);
};

const distinct = (xs: string[]) => new Set(xs).size === xs.length;

describe("yAxisScale", () => {
  it("a flat 1-instance series gets whole, distinct ticks", () => {
    expect(labels([1, 1, 1, 1], "count")).toEqual(["0", "1"]);
  });

  it("an all-zero count series still draws an axis", () => {
    expect(labels([0, 0, 0], "count")).toEqual(["0", "1"]);
  });

  it("counts never get fractional ticks", () => {
    const out = labels([0, 2, 3], "count");
    expect(out.every((l) => /^\d+$/.test(l))).toBe(true);
    expect(distinct(out)).toBe(true);
  });

  it("narrow ms range keeps labels apart", () => {
    const out = labels([0.4, 0.8, 1.2], "ms");
    expect(distinct(out)).toBe(true);
    expect(out).toContain("0.5 ms");
  });

  it("bytes use one unit for every tick", () => {
    const out = labels([400 * 1024 ** 2, 512 * 1024 ** 2], "bytes");
    expect(out.every((l) => l.endsWith(" MB"))).toBe(true);
    expect(distinct(out)).toBe(true);
  });

  it("millicores switch to cores past 1000m", () => {
    const out = labels([800, 1400], "millicores");
    expect(out.every((l) => l.endsWith(" cores"))).toBe(true);
    expect(distinct(out)).toBe(true);
  });

  it("small millicores stay in m", () => {
    const out = labels([1, 3], "millicores");
    expect(out.every((l) => l.endsWith("m"))).toBe(true);
    expect(distinct(out)).toBe(true);
  });

  it("domain covers the data", () => {
    const { domain } = yAxisScale([0, 37], "count");
    expect(domain[0]).toBe(0);
    expect(domain[1]).toBeGreaterThanOrEqual(37);
  });

  it("ignores nulls", () => {
    expect(labels([null as unknown as number, 2], "count").length).toBeGreaterThan(1);
  });
});

describe("helpers", () => {
  it("niceStep", () => {
    expect(niceStep(0.3)).toBe(0.5);
    expect(niceStep(2.2)).toBe(2.5);
    expect(niceStep(7)).toBe(10);
  });
  it("decimalsFor", () => {
    expect(decimalsFor(1)).toBe(0);
    expect(decimalsFor(0.25)).toBe(2);
    expect(decimalsFor(2.5)).toBe(1);
  });
});
