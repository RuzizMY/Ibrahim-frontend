import { describe, expect, it } from "vitest";
import { caseResultValues } from "./field-values";

describe("caseResultValues", () => {
  it("reads the answers of a yes/no field", () => {
    expect(caseResultValues("CASE WHEN _j0.row_id IS NULL THEN 'no' ELSE 'yes' END")).toEqual(["no", "yes"]);
  });

  it("reads every branch of a drift field, not the literals it compares against", () => {
    expect(
      caseResultValues(
        "CASE WHEN _j0.id IS NULL THEN 'missing_in_b' WHEN id IS NULL THEN 'missing_in_a' " +
          "WHEN COALESCE(CAST(t AS VARCHAR), '') <> COALESCE(CAST(_j0.t AS VARCHAR), '') THEN 'mismatch' ELSE 'in_sync' END",
      ),
    ).toEqual(["missing_in_b", "missing_in_a", "mismatch", "in_sync"]);
  });

  it("has nothing to offer for a plain column or a numeric CASE", () => {
    expect(caseResultValues("status")).toEqual([]);
    expect(caseResultValues('_j0."title"')).toEqual([]);
    expect(caseResultValues("CASE WHEN a > 1 THEN 1 ELSE 0 END")).toEqual([]);
  });

  it("unescapes a doubled quote", () => {
    expect(caseResultValues("CASE WHEN a THEN 'it''s' ELSE 'ok' END")).toEqual(["it's", "ok"]);
  });
});
