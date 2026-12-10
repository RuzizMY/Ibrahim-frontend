import { beforeEach, describe, expect, it } from "vitest";
import { isDataPath, parseCollectionNames, parseIndexNames, parseSqlSchemaEntries, surfaceOf } from "./data-objects";
import { useDiscoverTabs } from "./discover-tabs";

describe("data objects", () => {
  it("maps connection types to a Discover surface", () => {
    expect(surfaceOf("elasticsearch")).toBe("es");
    expect(surfaceOf("postgresql")).toBe("sql");
    expect(surfaceOf("mongodb")).toBe("mongo");
    expect(surfaceOf("telegram")).toBeNull();
    expect(surfaceOf(null)).toBeNull();
  });

  it("knows which pages browse a connection", () => {
    expect(isDataPath("/sql/discover")).toBe(true);
    expect(isDataPath("/data-sources/abc")).toBe(true);
    expect(isDataPath("/data-sources")).toBe(false);
    expect(isDataPath("/sqlish")).toBe(false);
  });

  it("parses loosely-shaped introspection payloads", () => {
    expect(parseIndexNames(["a", { name: "b" }, { index: "c" }, {}])).toEqual(["a", "b", "c"]);
    expect(parseCollectionNames([{ collection: "users" }, "orders"])).toEqual(["users", "orders"]);
    expect(parseSqlSchemaEntries([{ schema: "public", tables: ["orders", 1] }, "empty"])).toEqual([
      { name: "public", tables: ["orders", "1"] },
      { name: "empty", tables: [] },
    ]);
  });
});

describe("discover tabs: replaceActive", () => {
  const tab = (index: string) => ({ sourceId: "s1", sourceType: "postgresql", index });

  beforeEach(() => {
    useDiscoverTabs.setState({ tabs: { es: [], sql: [], mongo: [] }, active: { es: null, sql: null, mongo: null } });
  });

  it("opens a tab when none is open", () => {
    useDiscoverTabs.getState().replaceActive("sql", tab("public.a"));
    const st = useDiscoverTabs.getState();
    expect(st.tabs.sql.map((t) => t.index)).toEqual(["public.a"]);
    expect(st.active.sql).toBe("s1::public.a");
  });

  it("swaps the active tab's target in place", () => {
    const s = useDiscoverTabs.getState();
    s.openTab("sql", tab("public.a"));
    s.openTab("sql", tab("public.b"));
    s.setActive("sql", "s1::public.a");
    useDiscoverTabs.getState().replaceActive("sql", tab("public.c"));
    const st = useDiscoverTabs.getState();
    expect(st.tabs.sql.map((t) => t.index)).toEqual(["public.c", "public.b"]);
    expect(st.active.sql).toBe("s1::public.c");
  });

  it("focuses a target that is already open instead of duplicating it", () => {
    const s = useDiscoverTabs.getState();
    s.openTab("sql", tab("public.a"));
    s.openTab("sql", tab("public.b"));
    useDiscoverTabs.getState().replaceActive("sql", tab("public.a"));
    const st = useDiscoverTabs.getState();
    expect(st.tabs.sql.map((t) => t.index)).toEqual(["public.a", "public.b"]);
    expect(st.active.sql).toBe("s1::public.a");
  });
});
