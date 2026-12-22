import { describe, expect, it } from "vitest";
import { matchKeys, planJoinFields, slugKey, type JoinPlanInput } from "./dataset-join-plan";

const input = (over: Partial<JoinPlanInput> = {}): JoinPlanInput => ({
  alias: "_j0",
  kind: "left",
  pairs: [{ left: "_id", right: "conversation_id" }],
  columns: [
    { key: "title", label: "title", kind: "dimension" },
    { key: "message_count", label: "message_count", kind: "metric" },
  ],
  ownColumns: ["_id", "title", "createdAt"],
  datasetLabel: "Mongo conversations",
  targetLabel: "MySQL conversations",
  takenKeys: ["_id", "title", "createdAt"],
  compare: true,
  ...over,
});

describe("slugKey", () => {
  it("turns a label into a field-key prefix", () => {
    expect(slugKey("MySQL Conversations")).toBe("mysql_conversations");
    expect(slugKey("2024 orders")).toBe("_2024_orders");
    expect(slugKey("—")).toBe("joined");
  });
});

describe("planJoinFields", () => {
  it("exposes each picked column under the alias, prefixed by the target", () => {
    const plan = planJoinFields(input());
    expect(plan.fields.map((f) => [f.key, f.expression, f.semanticType])).toEqual([
      ["in_mysql_conversations", "CASE WHEN _j0.conversation_id IS NULL THEN 'no' ELSE 'yes' END", "text"],
      ["mysql_conversations_title", '_j0."title"', "text"],
      ["mysql_conversations_message_count", '_j0."message_count"', "number"],
    ]);
    expect(plan.keyField).toBe("_id");
    expect(plan.matchedField).toBe("in_mysql_conversations");
    expect(plan.driftField).toBeNull();
  });

  it("never reuses a key the dataset already has", () => {
    const plan = planJoinFields(input({ takenKeys: ["mysql_conversations_title"] }));
    expect(plan.columnFields[0]).toBe("mysql_conversations_title_2");
  });

  it("skips a column the compiler could not address", () => {
    const plan = planJoinFields(input({ columns: [{ key: "first name", label: "first name", kind: "dimension" }] }));
    expect(plan.columnFields).toEqual([]);
  });

  it("adds a key and a drift field to a full join", () => {
    const plan = planJoinFields(input({ kind: "full" }));
    expect(plan.keyField).toBe("record_key");
    expect(plan.driftField).toBe("drift");
    expect(plan.matchedField).toBeNull();
    const byKey = new Map(plan.fields.map((f) => [f.key, f.expression]));
    expect(byKey.get("record_key")).toBe("COALESCE(CAST(_id AS VARCHAR), CAST(_j0.conversation_id AS VARCHAR))");
    expect(byKey.get("drift")).toBe(
      "CASE WHEN _j0.conversation_id IS NULL THEN 'missing_in_mysql_conversations' " +
        "WHEN _id IS NULL THEN 'missing_in_mongo_conversations' " +
        "WHEN COALESCE(CAST(title AS VARCHAR), '') <> COALESCE(CAST(_j0.title AS VARCHAR), '') THEN 'mismatch' " +
        "ELSE 'in_sync' END",
    );
  });

  it("leaves mismatch out when nothing is compared", () => {
    const drift = planJoinFields(input({ kind: "full", compare: false })).fields.find((f) => f.key === "drift");
    expect(drift?.expression).not.toContain("mismatch");
  });
});

describe("matchKeys", () => {
  const pairs = [{ left: "_id", right: "conversation_id" }];

  it("counts distinct keys present on both sides and samples the rest", () => {
    const result = matchKeys(
      [{ _id: "a1" }, { _id: "a2" }, { _id: "a3" }, { _id: "a1" }],
      [{ conversation_id: "a1" }, { conversation_id: "a2" }, { conversation_id: "z9" }],
      pairs,
    );
    expect(result).toEqual({ leftKeys: 3, rightKeys: 3, matched: 2, leftOnly: ["a3"], rightOnly: ["z9"] });
  });

  it("treats a number and its string as the same key, as the broker does", () => {
    expect(matchKeys([{ _id: 42 }], [{ conversation_id: "42" }], pairs).matched).toBe(1);
  });

  it("ignores rows with no key", () => {
    expect(matchKeys([{ _id: null }, {}], [{ conversation_id: "" }], pairs)).toMatchObject({ leftKeys: 0, rightKeys: 0 });
  });

  it("matches a composite key on every part", () => {
    const composite = [
      { left: "tenant", right: "tenant_id" },
      { left: "ref", right: "ref" },
    ];
    const result = matchKeys(
      [{ tenant: 1, ref: "x" }, { tenant: 2, ref: "x" }],
      [{ tenant_id: 1, ref: "x" }],
      composite,
    );
    expect(result.matched).toBe(1);
    expect(result.leftOnly).toEqual(["2 · x"]);
  });
});
