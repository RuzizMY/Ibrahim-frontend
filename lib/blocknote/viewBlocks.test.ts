import { describe, expect, it } from "vitest";
import { BlockNoteEditor } from "@blocknote/core";
import type { BlockRow, DocBlock } from "@/lib/api";
import { diffSnapshot, isEmpty } from "./diff";
import { buildTree, flatten, rowsFromSnapshot, snapshotFromRows } from "./mapping";
import { knownBlockTypes, knownInlineTypes, schema } from "./schema";
import { actionResultMessage } from "@/lib/page-database/mutations";
import { actionForKind, actionKind, actionProblem, mutationsOf, readButtonAction } from "./buttonAction";
import {
  applyFilters,
  laneValues,
  readViewConfig,
  sortRows,
  type ViewRow,
} from "./viewModel";

/**
 * The NOTION_STYLE custom blocks must survive a load → save round trip
 * byte-for-byte. The backend's template fixtures write them (including ARRAY
 * props, which BlockNote's PropSpec cannot type), and the autosave persists
 * whatever the editor hands back — so any prop the editor drops or rewrites is
 * data loss that nothing else would catch.
 */

const text = (t: string): unknown => [{ type: "text", text: t, styles: {} }];

/** Shaped exactly like `kanban('Sprint board', { sourceKey: 'all', groupBy: 'status', filters: [...] })`. */
const kanbanRow: BlockRow = {
  id: "b1",
  parentId: null,
  type: "kanbanView",
  props: {
    title: "Sprint board",
    source: "children",
    sourcePageId: "7f1d2c9e-0000-4000-8000-000000000001",
    filters: [
      { property: "sprint", operator: "equals", value: "Sprint 1" },
      { property: "assignee", operator: "equals", value: "@me" },
    ],
    groupBy: "status",
    properties: ["assignee", "dueDate", "priority"],
  },
  content: text("Sprint board"),
  position: "a0",
};

/** A button whose `action` is a nested OBJECT: updateRows with a filter group and dynamic values. */
const buttonRow: BlockRow = {
  id: "btn1",
  parentId: null,
  type: "button",
  props: {
    label: "Start sprint",
    databaseId: "7f1d2c9e-0000-4000-8000-000000000003",
    color: "green",
    action: {
      type: "updateRows",
      target: {
        filter: {
          and: [
            { property: "prop_status", operator: "equals", value: "opt_todo" },
            { or: [{ property: "prop_owner", operator: "contains", value: "@me" }, { property: "prop_owner", operator: "isEmpty" }] },
          ],
        },
      },
      set: [
        { propertyId: "prop_status", op: "set", value: "opt_doing" },
        { propertyId: "prop_owner", op: "add", value: { $: "me" } },
        { propertyId: "prop_due", op: "set", value: { $: "today", offsetDays: 7 } },
        { propertyId: "prop_started", op: "set", value: { $: "now" } },
        { propertyId: "prop_points", op: "increment", value: -1 },
        { propertyId: "prop_flag", op: "toggle" },
      ],
    },
  },
  content: [],
  position: "b0",
};

/** One of every custom type, with the props the fixtures write. */
const fixtureRows: BlockRow[] = [
  kanbanRow,
  {
    id: "b2",
    parentId: null,
    type: "tableView",
    props: {
      title: "Completed this week",
      source: "children",
      sortBy: "updatedAt",
      sortDirection: "desc",
      filters: [
        { property: "status", operator: "equals", value: "Done" },
        { property: "updatedAt", operator: "withinDays", value: 7 },
      ],
    },
    content: text("Completed this week"),
    position: "a1",
  },
  { id: "b3", parentId: null, type: "callout", props: { icon: "📌" }, content: text("Note"), position: "a2" },
  {
    id: "b4",
    parentId: null,
    type: "linkedPage",
    props: { pageId: "7f1d2c9e-0000-4000-8000-000000000002" },
    content: text("All Tasks"),
    position: "a3",
  },
  {
    id: "b5",
    parentId: null,
    type: "metric",
    props: { label: "MRR", value: null, unit: "USD" },
    content: text("MRR"),
    position: "a4",
  },
  { id: "b6", parentId: null, type: "metric", props: { label: "Active users", value: null }, content: text("Active users"), position: "a5" },
  { id: "b7", parentId: null, type: "decision", props: { status: "proposed" }, content: text("Why"), position: "a6" },
  {
    id: "b8",
    parentId: null,
    type: "timelineView",
    props: { title: "Roadmap", source: "children", filters: [], dateProperty: "start", endDateProperty: "end" },
    content: text("Roadmap"),
    position: "a7",
  },
  {
    id: "b9",
    parentId: null,
    type: "calendarView",
    props: { title: "Meetings", source: "children", filters: [], dateProperty: "date" },
    content: text("Meetings"),
    position: "a8",
  },
  { id: "b10", parentId: null, type: "database", props: { databaseId: "7f1d2c9e-0000-4000-8000-000000000003" }, content: [], position: "a9" },
  // a template page pinned to one view ("My tasks") — viewId must survive the round trip
  {
    id: "b10v",
    parentId: null,
    type: "database",
    props: { databaseId: "7f1d2c9e-0000-4000-8000-000000000003", viewId: "7f1d2c9e-0000-4000-8000-000000000009" },
    content: [],
    position: "a9V",
  },
  buttonRow,
];

function loadIntoEditor(rows: BlockRow[]) {
  const tree = buildTree(rows, knownBlockTypes, knownInlineTypes);
  return BlockNoteEditor.create({ schema, initialContent: tree as never });
}

describe("custom block round trip", () => {
  it("registers every NOTION_STYLE block type", () => {
    for (const t of ["callout", "linkedPage", "metric", "decision", "tableView", "kanbanView", "calendarView", "timelineView", "database", "button"]) {
      expect(knownBlockTypes.has(t)).toBe(true);
    }
  });

  it("a fixture-shaped kanbanView keeps its array props through buildTree → flatten", () => {
    const tree = buildTree([kanbanRow], knownBlockTypes, knownInlineTypes);
    expect(tree[0]!.type).toBe("kanbanView");
    const again = rowsFromSnapshot(flatten(tree, snapshotFromRows([kanbanRow])));
    expect(again).toEqual([kanbanRow]);
  });

  it("a fixture-shaped kanbanView survives the real editor unchanged", () => {
    const editor = loadIntoEditor([kanbanRow]);
    const doc = editor.document as unknown as DocBlock[];
    expect(doc[0]!.props).toEqual(kanbanRow.props);
    // same array value, not a stringified copy
    expect(Array.isArray(doc[0]!.props.filters)).toBe(true);

    const again = rowsFromSnapshot(flatten(doc, snapshotFromRows([kanbanRow])));
    expect(again).toEqual([kanbanRow]);
  });

  it("loading every custom type produces no autosave delta", () => {
    const editor = loadIntoEditor(fixtureRows);
    const prev = snapshotFromRows(fixtureRows);
    const next = flatten(editor.document as unknown as DocBlock[], prev);
    const ops = diffSnapshot(prev, next);
    expect(ops.upserts).toEqual([]);
    expect(isEmpty(ops)).toBe(true);
  });

  it("a button's nested action object survives the real editor unchanged", () => {
    const editor = loadIntoEditor([buttonRow]);
    const doc = editor.document as unknown as DocBlock[];
    expect(doc[0]!.props).toEqual(buttonRow.props);
    const again = rowsFromSnapshot(flatten(doc, snapshotFromRows([buttonRow])));
    expect(again).toEqual([buttonRow]);

    // relabelling keeps the action object intact
    editor.updateBlock("btn1", { props: { label: "Go" } } as never);
    const props = (editor.document[0] as unknown as DocBlock).props;
    expect(props.label).toBe("Go");
    expect(props.action).toEqual(buttonRow.props.action);
  });

  it("editing one prop leaves the array props intact", () => {
    const editor = loadIntoEditor([kanbanRow]);
    editor.updateBlock("b1", { props: { groupBy: "priority" } } as never);
    const props = (editor.document[0] as unknown as DocBlock).props;
    expect(props.groupBy).toBe("priority");
    expect(props.filters).toEqual(kanbanRow.props.filters);
    expect(props.properties).toEqual(kanbanRow.props.properties);
  });
});

describe("button action", () => {
  it("reads the stored action and describes its result", () => {
    const action = readButtonAction(buttonRow.props.action);
    expect(action?.type).toBe("updateRows");
    expect(actionKind(action)).toBe("updateFiltered");
    expect(actionProblem("db", action)).toBeNull();
    expect(readButtonAction("[object Object]")).toBeNull();
    // result text is the database UI's (shared toast wording)
    expect(actionResultMessage({ type: "updateRows", updated: 4, rowIds: [] })).toBe("Updated 4 rows");
  });

  it("switching action type keeps the authored changes", () => {
    const action = readButtonAction(buttonRow.props.action);
    const asCreate = actionForKind("createRow", action);
    expect(asCreate.type).toBe("createRow");
    expect(mutationsOf(asCreate)).toEqual(mutationsOf(action));
    const asView = actionForKind("updateView", asCreate, { viewId: "v1" });
    expect(asView).toEqual({ type: "updateRows", target: { viewId: "v1" }, set: mutationsOf(action) });
  });

  it("refuses an update with no target", () => {
    expect(actionProblem("db", { type: "updateRows", target: {}, set: [{ propertyId: "x", op: "clear" }] })).toMatch(/view or add a filter/);
    expect(actionProblem("", { type: "createRow" })).toMatch(/database/);
  });
});

describe("view model", () => {
  const row = (id: string, properties: Record<string, unknown>, updatedAt = "2026-09-17T10:00:00Z"): ViewRow => ({
    id,
    title: id,
    icon: null,
    properties,
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt,
  });

  it("reads fixture props, tolerating a stringified array from a paste", () => {
    const c = readViewConfig(kanbanRow.props);
    expect(c.groupBy).toBe("status");
    expect(c.filters).toHaveLength(2);
    expect(c.properties).toEqual(["assignee", "dueDate", "priority"]);
    expect(readViewConfig({ filters: "[object Object]" }).filters).toEqual([]);
  });

  it("applies equals / notEquals / @me / withinDays", () => {
    const rows = [
      row("a", { status: "Done", assignee: "u1" }, "2026-09-16T00:00:00Z"),
      row("b", { status: "Done", assignee: null }, "2026-08-01T00:00:00Z"),
      row("c", { status: "Doing", assignee: ["u1", "u2"] }),
    ];
    const now = new Date("2026-09-18T00:00:00Z");
    const done = applyFilters(
      rows,
      [
        { property: "status", operator: "equals", value: "Done" },
        { property: "updatedAt", operator: "withinDays", value: 7 },
      ],
      { now },
    );
    expect(done.map((r) => r.id)).toEqual(["a"]);

    const mine = applyFilters(rows, [{ property: "assignee", operator: "equals", value: "@me" }], { userId: "u1" });
    expect(mine.map((r) => r.id)).toEqual(["a", "c"]);

    const open = applyFilters(rows, [{ property: "status", operator: "notEquals", value: "Done" }]);
    expect(open.map((r) => r.id)).toEqual(["c"]);
  });

  it("sorts by schema option order with empties last", () => {
    const schema = { priority: { type: "select", options: ["Low", "Medium", "High", "Urgent"] } };
    const rows = [row("a", { priority: "High" }), row("b", { priority: null }), row("c", { priority: "Low" }), row("d", { priority: "Urgent" })];
    expect(sortRows(rows, "priority", "asc", schema).map((r) => r.id)).toEqual(["c", "a", "d", "b"]);
    expect(sortRows(rows, "priority", "desc", schema).map((r) => r.id)).toEqual(["d", "a", "c", "b"]);
  });

  it("builds kanban lanes from schema options, then seen values, then the empty lane", () => {
    const schema = { status: { options: ["Todo", "Done"] } };
    const rows = [row("a", { status: "Blocked" }), row("b", { status: "" }), row("c", { status: "Done" })];
    expect(laneValues(rows, "status", schema)).toEqual(["Todo", "Done", "Blocked", ""]);
  });
});
