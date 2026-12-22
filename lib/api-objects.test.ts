import { describe, expect, it } from "vitest";
import { newApiRequest, type ApiCollection } from "./api-collections";
import { collectionOf, collectionRequests, collectionTarget, isApiCollectionPath } from "./api-objects";

const col: ApiCollection = {
  id: "c1",
  name: "Billing",
  items: [
    { id: "f1", type: "folder", name: "Invoices", requests: [newApiRequest({ id: "r2", name: "List invoices" })] },
    newApiRequest({ id: "r1", name: "Health" }),
  ],
};

describe("api-objects", () => {
  it("flattens root requests first, then each folder's, grouped by folder", () => {
    expect(collectionRequests(col).map((o) => [o.id, o.group])).toEqual([
      ["r1", null],
      ["r2", "Invoices"],
    ]);
  });

  it("finds the collection holding a request, folder or not", () => {
    expect(collectionOf("r2", [col])?.id).toBe("c1");
    expect(collectionOf("r1", [col])?.id).toBe("c1");
    expect(collectionOf("nope", [col])).toBeNull();
    expect(collectionOf(null, [col])).toBeNull();
  });

  it("lands on the collection home when nothing was opened, or the last request is gone", () => {
    expect(collectionTarget(col, undefined).href).toBe("/api/collections/c1");
    expect(collectionTarget(col, "deleted").href).toBe("/api/collections/c1");
    expect(collectionTarget(col, "r2").href).toBe("/api/request");
    const sql = { ...col, items: [newApiRequest({ id: "s1", name: "Q", source: "sql" })] };
    expect(collectionTarget(sql, "s1").href).toBe("/api/mock");
  });

  it("scopes only the client and a collection page", () => {
    expect(isApiCollectionPath("/api/request")).toBe(true);
    expect(isApiCollectionPath("/api/collections/c1")).toBe(true);
    expect(isApiCollectionPath("/api/mock")).toBe(false);
  });
});
