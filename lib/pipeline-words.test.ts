import { describe, expect, it } from "vitest";

import type { PipelineJobDef } from "./api/endpoints/applications";
import { describeJob, describeStep, describeTriggers, expandLibrarySteps, parseLibraryRef, waves } from "./pipeline-words";

const job = (id: string, needs: string[] = [], extra: Partial<PipelineJobDef> = {}): PipelineJobDef => ({
  id,
  name: id,
  runsOn: "node-20",
  needs,
  steps: [],
  ...extra,
});

describe("describeStep", () => {
  it("says what a built-in is for, naming the environment on a deploy", () => {
    expect(describeStep({ uses: "docker-push" }).text).toBe("Upload the packaged app");
    expect(describeStep({ uses: "deploy" }, "production").text).toBe("Put it live on production");
  });

  it("keeps a typed command as written rather than guessing what it does", () => {
    const w = describeStep({ run: "# lint\nnpm run lint\nnpm test" });
    expect(w).toMatchObject({ text: "npm run lint", kind: "command" });
    expect(describeStep({ name: "Lint", run: "npm run lint" }).text).toBe("Lint");
  });

  it("names a library step and its version, and the controls laid over it", () => {
    const w = describeStep({ uses: "ws/lint-node@2", retry: { attempts: 3 }, continueOnError: true });
    expect(w.kind).toBe("library");
    expect(w.text).toBe("Lint node");
    expect(w.notes).toEqual(["from your library, version 2", "tries up to 3 times", "a failure here does not stop the build"]);
  });
});

describe("parseLibraryRef", () => {
  it("splits a pinned reference and refuses an unpinned one", () => {
    expect(parseLibraryRef("ws/node-ci@12")).toEqual({ name: "node-ci", version: 12 });
    expect(parseLibraryRef("ws/node-ci")).toBeNull();
    expect(parseLibraryRef("checkout")).toBeNull();
  });
});

describe("describeTriggers", () => {
  it("joins every way a build starts into one sentence", () => {
    expect(
      describeTriggers({ triggers: { push: { branches: ["main"] }, pullRequest: {}, manual: true }, jobs: [] }),
    ).toBe("It runs when someone pushes to “main”, a pull request is opened or updated or you press Run build.");
    expect(describeTriggers({ triggers: { manual: false }, jobs: [] })).toBe("This pipeline never starts by itself.");
  });
});

describe("waves", () => {
  it("groups jobs that can run together, in dependency order", () => {
    const out = waves([job("deploy", ["build"]), job("lint"), job("test"), job("build", ["lint", "test"])]);
    expect(out.map((w) => w.map((j) => j.id))).toEqual([["lint", "test"], ["build"], ["deploy"]]);
  });

  it("does not loop on a cycle", () => {
    expect(waves([job("a", ["b"]), job("b", ["a"])]).flat()).toHaveLength(2);
  });
});

describe("describeJob", () => {
  it("counts matrix copies and names a library stage", () => {
    expect(describeJob(job("t", [], { uses: "ws/node-test@1", matrix: { node: [18, 20] } }))).toEqual([
      "uses the “Node test” stage from your library, version 1",
      "runs 2 times, once for each node",
    ]);
  });
});

describe("expandLibrarySteps", () => {
  it("fills inputs and marks the ones still empty", () => {
    const steps = expandLibrarySteps(
      { steps: [{ name: "Lint", run: "cd ${{ inputs.dir }} && eslint --max-warnings=${{ inputs.max }}" }] },
      { dir: "apps/web" },
    );
    expect(steps[0]!.run).toBe("cd apps/web && eslint --max-warnings=‹max›");
  });
});
