import { describe, expect, it } from "vitest";
import { nameAffinity, suggestJoinPairs } from "./dataset-lab";

const customers = Array.from({ length: 60 }, (_, i) => ({
  id: i + 1,
  name: `Customer ${i + 1}`,
  status: i % 2 ? "active" : "inactive",
}));
const orders = Array.from({ length: 200 }, (_, i) => ({
  id: i + 1,
  customer_id: (i % 50) + 1,
  quantity: (i % 5) + 1,
  status: i % 2 ? "active" : "inactive",
}));

const suggest = (over: Partial<Parameters<typeof suggestJoinPairs>[0]> = {}) =>
  suggestJoinPairs({
    leftRows: orders,
    rightRows: customers,
    leftColumns: ["id", "customer_id", "quantity", "status"],
    rightColumns: ["id", "name", "status"],
    leftLabel: "Orders",
    rightLabel: "Customers",
    ...over,
  });

describe("nameAffinity", () => {
  it("reads a reference column against the other side's id", () => {
    expect(nameAffinity("customer_id", "id", "Orders", "Customers")).toBe(1);
    expect(nameAffinity("id", "customer_id", "Customers", "Orders")).toBe(1);
    expect(nameAffinity("owner_id", "id", "Orders", "Customers")).toBe(0.5);
  });

  it("treats two bare ids as saying nothing", () => {
    expect(nameAffinity("id", "id", "Orders", "Customers")).toBe(0);
    expect(nameAffinity("email", "Email", "A", "B")).toBe(1);
  });
});

describe("suggestJoinPairs", () => {
  it("takes the reference column over two sequences that happen to overlap", () => {
    const out = suggest();
    expect(out.best).toMatchObject({ left: "customer_id", right: "id", matched: 50 });
    expect(out.confident).toBe(true);
  });

  it("works from the other side", () => {
    const out = suggest({
      leftRows: customers,
      rightRows: orders,
      leftColumns: ["id", "name", "status"],
      rightColumns: ["id", "customer_id", "quantity", "status"],
      leftLabel: "Customers",
      rightLabel: "Orders",
    });
    expect(out.best).toMatchObject({ left: "id", right: "customer_id" });
    expect(out.confident).toBe(true);
  });

  it("is not confident when only id ↔ id and a status column line up", () => {
    const out = suggest({ leftColumns: ["id", "status"], rightColumns: ["id", "status"] });
    expect(out.best).not.toBeNull();
    expect(out.confident).toBe(false);
  });

  it("is not confident on a handful of rows without a name to go by", () => {
    const out = suggestJoinPairs({
      leftRows: [{ ref: "a" }, { ref: "b" }, { ref: "c" }],
      rightRows: [{ code: "a" }, { code: "b" }, { code: "c" }],
      leftColumns: ["ref"],
      rightColumns: ["code"],
      leftLabel: "Left",
      rightLabel: "Right",
    });
    expect(out.best).toMatchObject({ left: "ref", right: "code", matched: 3 });
    expect(out.confident).toBe(false);
  });

  it("returns nothing when no values are shared", () => {
    const out = suggest({ rightRows: [{ id: "x-1" }, { id: "x-2" }], rightColumns: ["id"] });
    expect(out.best).toBeNull();
    expect(out.confident).toBe(false);
    expect(out.candidates).toEqual([]);
  });

  it("never offers a right-hand column the compiler cannot address", () => {
    const out = suggest({
      rightRows: customers.map((c) => ({ "customer id": c.id })),
      rightColumns: ["customer id"],
    });
    expect(out.best).toBeNull();
  });
});
