import { describe, expect, it } from "vitest";
import type { DbProperty } from "@/lib/api/endpoints/page-databases";
import {
  fieldKind,
  isConditionComplete,
  newCondition,
  operatorsFor,
  valueEditorFor,
  withOperator,
} from "./operators";
import {
  andFilters,
  appendAt,
  completeFilter,
  countConditions,
  fromRootGroup,
  removeAt,
  setConjunctionAt,
  toRootGroup,
  updateAt,
} from "./filter-tree";
import {
  addDays,
  addMonths,
  barGeometry,
  cellSpan,
  diffDays,
  layoutWeek,
  monthGrid,
  reschedule,
  setDay,
  shiftDateCell,
  startOfWeek,
  timelineTicks,
  weekday,
} from "./dates";
import { cellToText, formatNumber, formatRollup, hrefForUrl, isEmptyValue, parseNumberInput } from "./format";
import { lanesFor, lanesOfValue, NO_VALUE_LANE, toggleVisible, valueForLaneMove, visibleProperties } from "./board";

const prop = (id: string, type: DbProperty["type"], config: DbProperty["config"] = {}): DbProperty => ({
  id,
  name: id,
  type,
  config,
  position: "a0",
});

const status = prop("status", "status", {
  options: [
    { id: "todo", name: "To do", color: "gray" },
    { id: "done", name: "Done", color: "green" },
  ],
});
const props = [prop("n", "number"), prop("d", "date"), status, prop("r", "rollup"), prop("tags", "multiSelect")];

describe("operators", () => {
  it("follows the contract table per type", () => {
    expect(operatorsFor("title")).toContain("startsWith");
    expect(operatorsFor("number")).toContain("greaterThanOrEqual");
    expect(operatorsFor("status")).toEqual(["equals", "notEquals", "in", "notIn", "isEmpty", "isNotEmpty"]);
    expect(operatorsFor("person")).toEqual(["contains", "notContains", "isEmpty", "isNotEmpty"]);
    expect(operatorsFor("updatedAt")).toContain("withinPastDays");
    expect(operatorsFor("checkbox")).toEqual(["equals"]);
    expect(operatorsFor("rollup")).toEqual([]);
  });

  it("resolves pseudo and real properties", () => {
    expect(fieldKind("title", props)).toBe("title");
    expect(fieldKind("n", props)).toBe("number");
    expect(fieldKind("gone", props)).toBeNull();
  });

  it("picks value editors", () => {
    expect(valueEditorFor("status", "in")).toBe("options");
    expect(valueEditorFor("status", "equals")).toBe("option");
    expect(valueEditorFor("date", "withinNextDays")).toBe("days");
    expect(valueEditorFor("text", "isEmpty")).toBe("none");
  });

  it("keeps or resets values when switching operators", () => {
    const c = { property: "status", operator: "equals" as const, value: "todo" };
    expect(withOperator(c, "status", "notEquals").value).toBe("todo");
    expect(withOperator(c, "status", "in").value).toEqual(["todo"]);
    expect(withOperator(c, "status", "isEmpty")).toEqual({ property: "status", operator: "isEmpty" });
    const d = { property: "d", operator: "before" as const, value: "2026-01-01" };
    expect(withOperator(d, "date", "withinPastDays").value).toBe(7);
  });

  it("builds complete defaults where it can", () => {
    expect(newCondition("chk", "checkbox")).toEqual({ property: "chk", operator: "equals", value: true });
    expect(isConditionComplete(newCondition("title", "title"), "title")).toBe(false);
    expect(isConditionComplete({ property: "n", operator: "equals", value: 3 }, "number")).toBe(true);
    expect(isConditionComplete({ property: "n", operator: "contains", value: 3 }, "number")).toBe(false);
  });
});

describe("filter tree", () => {
  const a = { property: "n", operator: "equals" as const, value: 1 };
  const b = { property: "title", operator: "contains" as const, value: "x" };

  it("wraps and unwraps the root", () => {
    expect(toRootGroup(null)).toEqual({ and: [] });
    expect(toRootGroup(a)).toEqual({ and: [a] });
    expect(fromRootGroup({ and: [] })).toBeNull();
    expect(fromRootGroup({ or: [a, { and: [] }] })).toEqual({ or: [a] });
  });

  it("edits nested paths immutably", () => {
    let root = toRootGroup(null);
    root = appendAt(root, [], a);
    root = appendAt(root, [], { or: [] });
    root = appendAt(root, [1], b);
    expect(root).toEqual({ and: [a, { or: [b] }] });
    const updated = updateAt(root, [1, 0], (n) => ({ ...n, value: "y" }) as typeof b);
    expect(updated).toEqual({ and: [a, { or: [{ ...b, value: "y" }] }] });
    expect(root).toEqual({ and: [a, { or: [b] }] });
    expect(removeAt(root, [0])).toEqual({ and: [{ or: [b] }] });
    expect(setConjunctionAt(root, [], "or")).toEqual({ or: [a, { or: [b] }] });
    expect(countConditions(root)).toBe(2);
  });

  it("drops incomplete conditions for the query", () => {
    const partial = { and: [a, { property: "title", operator: "contains" as const }, { or: [{ property: "gone", operator: "isEmpty" as const }] }] };
    expect(completeFilter(partial, props)).toEqual({ and: [a] });
    expect(completeFilter({ and: [] }, props)).toBeNull();
    expect(andFilters(null, a)).toBe(a);
    expect(andFilters(a, b)).toEqual({ and: [a, b] });
  });
});

describe("dates", () => {
  it("does day arithmetic across month/year/DST boundaries", () => {
    expect(addDays("2026-03-28", 3)).toBe("2026-03-31");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02");
    expect(diffDays("2026-02-27", "2026-03-01")).toBe(2);
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-01");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-01");
    expect(weekday("2026-09-18")).toBe(5); // a Friday
    expect(startOfWeek("2026-09-18")).toBe("2026-09-13");
    expect(startOfWeek("2026-09-18", 1)).toBe("2026-09-14");
  });

  it("builds whole-week month grids", () => {
    const grid = monthGrid("2026-09-18");
    expect(grid[0][0]).toBe("2026-08-30");
    expect(grid.at(-1)!.at(-1)).toBe("2026-10-03");
    expect(grid.every((w) => w.length === 7)).toBe(true);
    expect(monthGrid("2026-02-01")).toHaveLength(4); // Feb 2026 starts on a Sunday
  });

  it("derives spans from a cell and an optional end property", () => {
    expect(cellSpan({ start: "2026-09-01" })).toEqual({ start: "2026-09-01", end: "2026-09-01" });
    expect(cellSpan({ start: "2026-09-01", end: "2026-09-04" })).toEqual({ start: "2026-09-01", end: "2026-09-04" });
    expect(cellSpan({ start: "2026-09-01" }, { start: "2026-09-10" })).toEqual({ start: "2026-09-01", end: "2026-09-10" });
    expect(cellSpan({ start: "2026-09-05", end: "2026-09-01" })).toEqual({ start: "2026-09-05", end: "2026-09-05" });
    expect(cellSpan(null)).toBeNull();
  });

  it("packs week segments into lanes", () => {
    const segs = layoutWeek("2026-09-13", [
      { id: "a", start: "2026-09-10", end: "2026-09-15" },
      { id: "b", start: "2026-09-14", end: "2026-09-14" },
      { id: "c", start: "2026-09-16", end: "2026-09-25" },
      { id: "x", start: "2026-10-01", end: "2026-10-01" },
    ]);
    expect(segs).toEqual([
      { id: "a", startCol: 0, endCol: 2, lane: 0, continuesBefore: true, continuesAfter: false },
      { id: "b", startCol: 1, endCol: 1, lane: 1, continuesBefore: false, continuesAfter: false },
      { id: "c", startCol: 3, endCol: 6, lane: 0, continuesBefore: false, continuesAfter: true },
    ]);
  });

  it("shifts cells keeping duration and time of day", () => {
    expect(shiftDateCell({ start: "2026-09-01", end: "2026-09-03" }, 5)).toEqual({ start: "2026-09-06", end: "2026-09-08" });
    expect(shiftDateCell({ start: "2026-09-01T10:30:00.000Z" }, -1)).toEqual({ start: "2026-08-31T10:30:00.000Z" });
    expect(setDay("2026-09-01", "2026-09-20")).toBe("2026-09-20");
    expect(setDay(null, "2026-09-20")).toBe("2026-09-20");
  });

  it("computes timeline ticks and bar geometry", () => {
    const month = timelineTicks("2026-07-01", 120, "month");
    expect(month.map((t) => t.key)).toEqual(["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01"]);
    const week = timelineTicks("2026-09-13", 14, "week");
    expect(week.map((t) => t.key)).toEqual(["2026-09-14", "2026-09-21"]);
    expect(barGeometry({ start: "2026-09-02", end: "2026-09-04" }, "2026-09-01", 30, 10)).toEqual({
      left: 10,
      width: 30,
      clippedStart: false,
      clippedEnd: false,
    });
    expect(barGeometry({ start: "2026-08-20", end: "2026-09-01" }, "2026-09-01", 30, 10)).toMatchObject({ left: 0, width: 10, clippedStart: true });
    expect(barGeometry({ start: "2026-10-20", end: "2026-10-21" }, "2026-09-01", 30, 10)).toBeNull();
  });
});

describe("format", () => {
  it("formats numbers by config", () => {
    expect(formatNumber(1234.5)).toBe("1,234.5");
    expect(formatNumber(1234.5, { format: "integer" })).toBe("1,235");
    expect(formatNumber(50, { format: "percent" })).toBe("50%");
    expect(formatNumber(3, { format: "currency", currency: "EUR" })).toBe("€3.00");
    expect(formatNumber(3, { format: "currency", currency: "NOPE!" })).toContain("3");
  });

  it("renders cells as text", () => {
    expect(cellToText(status, "done")).toBe("Done");
    expect(cellToText(prop("m", "multiSelect", status.config), ["todo", "done"])).toBe("To do, Done");
    expect(cellToText(prop("d", "date"), { start: "2026-09-18", end: "2026-09-20" })).toBe("Sep 18, 2026 → Sep 20, 2026");
    expect(cellToText(prop("p", "person"), ["u1"], { memberName: () => "Ada" })).toBe("Ada");
    expect(cellToText(prop("c", "checkbox"), false)).toBe("Unchecked");
    expect(isEmptyValue(false)).toBe(false);
    expect(isEmptyValue([])).toBe(true);
  });

  it("formats rollups per function", () => {
    expect(formatRollup(0.5, "percentChecked")).toBe("50%");
    expect(formatRollup(3, "count")).toBe("3");
    expect(formatRollup(10 / 3, "average")).toBe("3.33");
    expect(formatRollup(1500, "sum", prop("n", "number", { format: "currency", currency: "USD" }))).toBe("$1,500.00");
    expect(formatRollup("2026-09-18", "earliest")).toBe("Sep 18, 2026");
    expect(formatRollup(["todo", "done"], "showOriginal", prop("m", "multiSelect", status.config))).toBe("To do, Done");
    expect(formatRollup(null, "sum")).toBe("");
  });

  it("parses loose number input and links URLs safely", () => {
    expect(parseNumberInput("1,234.5")).toBe(1234.5);
    expect(parseNumberInput("  ")).toBeNull();
    expect(parseNumberInput("abc")).toBeNaN();
    expect(hrefForUrl("example.com/x")).toBe("https://example.com/x");
    expect(hrefForUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("board lanes", () => {
  it("builds lanes and places values", () => {
    const lanes = lanesFor(status);
    expect(lanes.map((l) => l.id)).toEqual(["todo", "done", NO_VALUE_LANE]);
    const ids = new Set(lanes.map((l) => l.id));
    expect(lanesOfValue(status, "done", ids)).toEqual(["done"]);
    expect(lanesOfValue(status, "deleted-option", ids)).toEqual([NO_VALUE_LANE]);
    const person = prop("p", "person");
    const pl = new Set(lanesFor(person, [{ userId: "u1", name: "A" }, { userId: "u2", name: "B" }]).map((l) => l.id));
    expect(lanesOfValue(person, ["u1", "u2"], pl)).toEqual(["u1", "u2"]);
  });

  it("computes the value a lane move writes", () => {
    expect(valueForLaneMove(status, "todo", "todo", "done")).toBe("done");
    expect(valueForLaneMove(status, "todo", "todo", NO_VALUE_LANE)).toBeNull();
    expect(valueForLaneMove(prop("c", "checkbox"), false, "false", "true")).toBe(true);
    const person = prop("p", "person");
    expect(valueForLaneMove(person, ["u1", "u2"], "u1", "u3")).toEqual(["u2", "u3"]);
    expect(valueForLaneMove(person, ["u1"], "u1", NO_VALUE_LANE)).toBeNull();
  });

  it("handles visibility lists", () => {
    expect(visibleProperties(props, { config: {} })).toHaveLength(props.length);
    expect(visibleProperties(props, { config: { visiblePropertyIds: ["d", "n"] } }).map((p) => p.id)).toEqual(["n", "d"]);
    expect(toggleVisible(props, undefined, "n")).not.toContain("n");
    expect(toggleVisible(props, ["d"], "n")).toEqual(["d", "n"]);
  });
});

describe("timeline reschedule", () => {
  it("moves a bar keeping its duration", () => {
    expect(reschedule({ start: "2026-09-01", end: "2026-09-03" }, null, false, "move", 2)).toEqual({
      date: { start: "2026-09-03", end: "2026-09-05" },
    });
    expect(reschedule({ start: "2026-09-01" }, { start: "2026-09-05" }, true, "move", -1)).toEqual({
      date: { start: "2026-08-31" },
      end: { start: "2026-09-04" },
    });
  });

  it("resizes the end without crossing the start", () => {
    expect(reschedule({ start: "2026-09-01" }, null, false, "end", 3)).toEqual({
      date: { start: "2026-09-01", end: "2026-09-04" },
    });
    expect(reschedule({ start: "2026-09-01", end: "2026-09-03" }, null, false, "end", -10)).toEqual({
      date: { start: "2026-09-01" },
    });
    expect(reschedule({ start: "2026-09-01" }, { start: "2026-09-05" }, true, "end", 2)).toEqual({
      date: { start: "2026-09-01" },
      end: { start: "2026-09-07" },
    });
  });

  it("resizes the start without crossing the end", () => {
    expect(reschedule({ start: "2026-09-05" }, null, false, "start", -2)).toEqual({
      date: { start: "2026-09-03", end: "2026-09-05" },
    });
    expect(reschedule({ start: "2026-09-01", end: "2026-09-03" }, null, false, "start", 9)).toEqual({
      date: { start: "2026-09-03" },
    });
  });
});
