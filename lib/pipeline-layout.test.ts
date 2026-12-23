import { describe, expect, it } from "vitest";
import { jobColumns, layoutStages } from "./pipeline-layout";

const OPTS = { cardWidth: 100, gapX: 50, gapY: 10 };

describe("jobColumns", () => {
  it("puts a job one column right of the longest chain it waits for", () => {
    const cols = jobColumns([
      { id: "build", needs: [] },
      { id: "lint", needs: [] },
      { id: "test", needs: ["build"] },
      { id: "deploy", needs: ["test", "lint"] },
    ]);
    expect(cols).toEqual({ build: 0, lint: 0, test: 1, deploy: 2 });
  });

  it("ignores unknown needs and survives a cycle", () => {
    expect(jobColumns([{ id: "a", needs: ["ghost"] }])).toEqual({ a: 0 });
    const cyc = jobColumns([
      { id: "a", needs: ["b"] },
      { id: "b", needs: ["a"] },
    ]);
    expect(Object.keys(cyc).sort()).toEqual(["a", "b"]);
  });
});

describe("layoutStages", () => {
  it("stacks parallel jobs and centres the shorter column", () => {
    const layout = layoutStages(
      [
        { id: "build", needs: [], height: 100 },
        { id: "lint", needs: [], height: 60 },
        { id: "deploy", needs: ["build", "lint"], height: 50 },
      ],
      OPTS,
    );
    expect(layout.height).toBe(170);
    expect(layout.width).toBe(250);
    expect(layout.positions.build).toEqual({ x: 0, y: 0 });
    expect(layout.positions.lint).toEqual({ x: 0, y: 110 });
    expect(layout.positions.deploy).toEqual({ x: 150, y: 60 });
  });

  it("is empty for no jobs", () => {
    expect(layoutStages([], OPTS)).toEqual({ positions: {}, column: {}, width: 0, height: 0 });
  });
});
