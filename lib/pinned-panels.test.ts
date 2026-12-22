import { describe, expect, it } from "vitest";
import { pinLevel } from "./pinned-panels";

describe("pinLevel", () => {
  it("has no opinion without a threshold or without a number", () => {
    expect(pinLevel(5, undefined)).toBeNull();
    expect(pinLevel(5, { direction: "above", warn: null, critical: null })).toBeNull();
    expect(pinLevel(null, { direction: "above", warn: 1, critical: 10 })).toBeNull();
  });

  it("reports the worst threshold reached when higher is worse", () => {
    const t = { direction: "above" as const, warn: 1, critical: 10 };
    expect(pinLevel(0, t)).toBe("ok");
    expect(pinLevel(1, t)).toBe("warn");
    expect(pinLevel(10, t)).toBe("critical");
  });

  it("reports the worst threshold reached when lower is worse", () => {
    const t = { direction: "below" as const, warn: 99, critical: 95 };
    expect(pinLevel(99.9, t)).toBe("ok");
    expect(pinLevel(99, t)).toBe("warn");
    expect(pinLevel(90, t)).toBe("critical");
  });

  it("works with only one of the two set", () => {
    expect(pinLevel(3, { direction: "above", warn: null, critical: 1 })).toBe("critical");
    expect(pinLevel(0, { direction: "above", warn: null, critical: 1 })).toBe("ok");
  });
});
