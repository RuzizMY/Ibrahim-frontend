import { describe, expect, it } from "vitest";
import { newMockRoute, type MockServer } from "./api-mock";
import { editorSelection, isMockPath, serverIdFromPath, serverTarget } from "./mock-objects";

const a: MockServer = {
  id: "srv-a",
  name: "A",
  baseUrl: "https://mock/a",
  routes: [newMockRoute({ id: "r1", path: "/one" }), newMockRoute({ id: "r2", path: "/two" })],
};
const b: MockServer = { id: "srv-b", name: "B", baseUrl: "https://mock/b", routes: [] };

describe("mock objects", () => {
  it("reads the server a home path names, and only the editor + homes are mock scope", () => {
    expect(serverIdFromPath("/api/mock/servers/srv-a")).toBe("srv-a");
    expect(serverIdFromPath("/api/mock")).toBeNull();
    expect(isMockPath("/api/mock")).toBe(true);
    expect(isMockPath("/api/mock/servers/srv-a")).toBe(true);
    expect(isMockPath("/api/request")).toBe(false);
  });

  it("falls back the way the editor does: first server, first route", () => {
    expect(editorSelection([a, b], null, null)).toMatchObject({ server: { id: "srv-a" }, route: { id: "r1" } });
    expect(editorSelection([a, b], "srv-a", "r2").route?.id).toBe("r2");
    expect(editorSelection([a, b], "srv-b", "r1")).toMatchObject({ server: { id: "srv-b" }, route: null });
    expect(editorSelection([], null, null)).toEqual({ server: null, route: null });
  });

  it("opens a server on its last route if it still exists, else its home page", () => {
    expect(serverTarget(a, "r2").href).toBe("/api/mock");
    expect(serverTarget(a, "gone").href).toBe("/api/mock/servers/srv-a");
    expect(serverTarget(b, undefined).href).toBe("/api/mock/servers/srv-b");
  });
});
