import { describe, expect, it } from "vitest";

import { ApiError } from "./api/errors";
import { queryBarIssue, queryWarningText } from "./iql";

describe("queryBarIssue", () => {
  it("reads the plane's named refusal", () => {
    const err = new ApiError(400, "invalid_query", "Fuzzy matching (~) is not supported", {
      reason: "fuzzy_unsupported",
      position: 10,
    });
    expect(queryBarIssue(err)).toEqual({
      reason: "fuzzy_unsupported",
      label: "Fuzzy matching (~) is not supported",
      message: "Fuzzy matching (~) is not supported",
      position: 10,
    });
  });

  it("ignores anything that is not a query-bar refusal", () => {
    expect(queryBarIssue(new ApiError(504, "query_timeout", "slow"))).toBeNull();
    // the customer ES proxy's invalid_query carries no reason
    expect(queryBarIssue(new ApiError(400, "invalid_query", "bad"))).toBeNull();
    expect(queryBarIssue(new Error("x"))).toBeNull();
  });
});

describe("queryWarningText", () => {
  it("one line per known warning, nothing for an unknown one", () => {
    expect(queryWarningText("contains_unindexed:host.name")).toMatch(/host\.name is not indexed/);
    expect(queryWarningText("iql_fallback:regex_unsupported")).toMatch(/^Regular expressions are not supported\. .*stop working/);
    expect(queryWarningText("something_new:x")).toBeNull();
  });
});
