import { describe, expect, it } from "vitest";
import { didYouMean, thresholdScale, toShown, toStored, type MetricGuide } from "./metric-guide";

const guide = (over: Partial<MetricGuide>): MetricGuide => ({
  key: "m",
  label: "m",
  meaning: "",
  sample: null,
  unitLabel: "",
  range: null,
  direction: "high-bad",
  suggestion: null,
  ...over,
});

describe("thresholdScale", () => {
  it("types a 0–1 share as a percentage", () => {
    const s = thresholdScale(guide({ range: { min: 0, max: 1 } }), "avg");
    expect(s.factor).toBe(100);
    expect(s.suffix).toBe("%");
    expect(toStored("80", s)).toBe("0.8");
    expect(toShown("0.07", s)).toBe("7"); // not 7.000000000000001
  });

  it("keeps a 0/1 flag as 0 or 1", () => {
    const s = thresholdScale(guide({ range: { min: 0, max: 1, discrete: true } }), "min");
    expect(s.factor).toBe(1);
  });

  it("a summed share is no longer 0–1, so it is not a percentage", () => {
    expect(thresholdScale(guide({ range: { min: 0, max: 1 } }), "sum").factor).toBe(1);
  });

  it("a real percentage stays 0–100", () => {
    const s = thresholdScale(guide({ unitLabel: "%", range: { min: 0, max: 100 } }), "avg");
    expect(s.factor).toBe(1);
    expect(s.suffix).toBe("%");
  });
});

describe("didYouMean", () => {
  it("catches a fraction typed into a percentage box", () => {
    const s = thresholdScale(guide({ range: { min: 0, max: 1 } }), "avg");
    expect(didYouMean(0.8, s, null)).toBe(80);
  });

  it("uses the live value when the scale is unknown", () => {
    const s = thresholdScale(guide({}), "avg");
    expect(didYouMean(80, s, 0.42)).toBe(0.8);
    expect(didYouMean(80, s, 37)).toBeNull();
  });
});
