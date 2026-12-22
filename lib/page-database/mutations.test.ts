import { describe, expect, it } from "vitest";
import type { DbProperty, DbRow } from "@/lib/api/endpoints/page-databases";
import {
  actionResultMessage,
  applyMutation,
  applyMutations,
  assignMe,
  describeDynamic,
  dueIn,
  dynamicChoicesFor,
  isDynamicValue,
  opsFor,
  rangeBetween,
  summarizeAutomation,
  summarizeMutation,
  summarizeTrigger,
  unassignMe,
} from "./mutations";

const prop = (id: string, type: DbProperty["type"], config: DbProperty["config"] = {}): DbProperty => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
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
const owner = prop("owner", "person");
const due = prop("due", "date");
const points = prop("points", "number");
const doneBox = prop("flag", "checkbox");
const tags = prop("tags", "multiSelect", { options: [{ id: "a", name: "Alpha", color: "blue" }] });
const props = [status, owner, due, points, doneBox, tags, prop("sum", "rollup")];

const row: DbRow = {
  id: "r1",
  title: "Task",
  icon: null,
  position: "a0",
  properties: { owner: ["u2"], points: 3, tags: ["a"] },
  createdAt: "",
  updatedAt: "",
  createdBy: "u9",
  lastEditedBy: null,
};
const ctx = { me: "u1", today: "2026-09-18", now: "2026-09-18T10:00:00.000Z" };

describe("ops per type", () => {
  it("matches the contract", () => {
    expect(opsFor("person")).toEqual(["set", "add", "remove", "clear"]);
    expect(opsFor("number")).toContain("increment");
    expect(opsFor("checkbox")).toContain("toggle");
    expect(opsFor("title")).toEqual(["set"]);
    expect(opsFor("rollup")).toEqual([]);
    expect(dynamicChoicesFor("date")).toEqual(["today", "now"]);
    expect(dynamicChoicesFor("person")).toEqual(["me", "creator"]);
    expect(dynamicChoicesFor("text")).toEqual([]);
  });

  it("recognises dynamic values", () => {
    expect(isDynamicValue({ $: "today", offsetDays: 1 })).toBe(true);
    expect(isDynamicValue({ $: "yesterday" })).toBe(false);
    expect(isDynamicValue(["me"])).toBe(false);
  });
});

describe("applyMutation", () => {
  it("resolves me/creator/today locally", () => {
    expect(applyMutation(row, owner, assignMe("owner"), ctx)!.properties.owner).toEqual(["u2", "u1"]);
    expect(applyMutation(row, owner, unassignMe("owner"), { ...ctx, me: "u2" })!.properties.owner).toBeNull();
    expect(applyMutation(row, owner, { propertyId: "owner", value: { $: "creator" } }, ctx)!.properties.owner).toEqual(["u9"]);
    expect(applyMutation(row, due, dueIn("due", 7), ctx)!.properties.due).toEqual({ start: "2026-09-25" });
    expect(applyMutation(row, due, { propertyId: "due", value: { $: "now" } }, ctx)!.properties.due).toEqual({
      start: ctx.now,
    });
  });

  it("handles increment, toggle, clear, remove and title", () => {
    expect(applyMutation(row, points, { propertyId: "points", op: "increment", value: -2 }, ctx)!.properties.points).toBe(1);
    expect(applyMutation(row, points, { propertyId: "points", op: "increment" }, ctx)!.properties.points).toBe(4);
    expect(applyMutation(row, doneBox, { propertyId: "flag", op: "toggle" }, ctx)!.properties.flag).toBe(true);
    expect(applyMutation(row, status, { propertyId: "status", op: "clear" }, ctx)!.properties.status).toBeNull();
    expect(applyMutation(row, tags, { propertyId: "tags", op: "remove", value: "a" }, ctx)!.properties.tags).toBeNull();
    expect(applyMutation(row, "title", { propertyId: "title", value: "Renamed" }, ctx)!.title).toBe("Renamed");
  });

  it("gives up when the result is not knowable locally", () => {
    expect(applyMutation(row, owner, assignMe("owner"), { ...ctx, me: undefined })).toBeNull();
    expect(applyMutation(row, status, { propertyId: "status", op: "toggle" }, ctx)).toBeNull();
    expect(applyMutations(row, props, [{ propertyId: "gone", value: 1 }], ctx)).toBeNull();
    expect(applyMutations(row, props, [dueIn("due", 1), { propertyId: "points", op: "increment", value: 2 }], ctx)).toMatchObject({
      properties: { due: { start: "2026-09-19" }, points: 5 },
    });
  });
});

describe("summaries", () => {
  it("describes dynamic values", () => {
    expect(describeDynamic({ $: "today" })).toBe("today");
    expect(describeDynamic({ $: "today", offsetDays: 1 })).toBe("tomorrow");
    expect(describeDynamic({ $: "today", offsetDays: 3 })).toBe("today + 3 days");
    expect(describeDynamic({ $: "today", offsetDays: -2 })).toBe("today − 2 days");
    expect(describeDynamic({ $: "creator" })).toBe("the row creator");
  });

  it("describes mutations and automations", () => {
    expect(summarizeMutation(dueIn("due", 0), props)).toBe("set Due to today");
    expect(summarizeMutation(assignMe("owner"), props)).toBe("add me to Owner");
    expect(summarizeMutation({ propertyId: "status", value: "done" }, props)).toBe("set Status to Done");
    expect(summarizeMutation({ propertyId: "points", op: "increment", value: -1 }, props)).toBe("decrease Points by 1");
    expect(summarizeMutation({ propertyId: "owner", value: ["u1"] }, props, { memberName: () => "Ada" })).toBe("set Owner to Ada");
    expect(summarizeTrigger({ type: "rowCreated" }, props)).toBe("When a row is created");
    expect(summarizeTrigger({ type: "propertyChanged", propertyId: "status" }, props)).toBe("When Status changes");
    expect(
      summarizeAutomation(
        {
          trigger: { type: "propertyChanged", propertyId: "status", to: "done" },
          condition: null,
          actions: [dueIn("due", 0), { propertyId: "flag", op: "toggle" }],
        },
        props,
      ),
    ).toBe("When Status → Done, set Due to today and toggle Flag");
  });

  it("formats action results", () => {
    expect(actionResultMessage({ type: "updateRows", updated: 4, rowIds: [] })).toBe("Updated 4 rows");
    expect(actionResultMessage({ type: "archiveRows", archived: 1, rowIds: ["x"] })).toBe("Deleted 1 row");
    expect(actionResultMessage({ type: "duplicateRows", created: ["a", "b"] })).toBe("Duplicated 2 rows");
  });

  it("selects shift-click ranges in either direction", () => {
    expect(rangeBetween(["a", "b", "c", "d"], "b", "d")).toEqual(["b", "c", "d"]);
    expect(rangeBetween(["a", "b", "c", "d"], "c", "a")).toEqual(["a", "b", "c"]);
    expect(rangeBetween(["a", "b"], "zz", "b")).toEqual(["b"]);
  });
});
