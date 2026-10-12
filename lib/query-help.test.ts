import { describe, expect, it } from "vitest";
import { queryGuide, queryHelpFamily } from "./query-help";

const TYPES = [
  "postgresql", "supabase", "cockroachdb", "timescaledb", "mysql", "mariadb",
  "mssql", "oracle", "firebird", "sql_account", "mongodb", "elasticsearch", "bearer",
];

describe("queryGuide", () => {
  it("has a guide for every connector a query can be written against", () => {
    for (const type of TYPES) {
      const guide = queryGuide(type, "dataset");
      expect(guide, type).not.toBeNull();
      expect(guide!.examples.length, type).toBeGreaterThan(3);
      expect(guide!.parts.length, type).toBeGreaterThan(2);
    }
  });

  it("has none for a connector that takes no query", () => {
    expect(queryHelpFamily("slack")).toBeNull();
    expect(queryGuide("google_drive", "dataset")).toBeNull();
    expect(queryGuide(null, "console")).toBeNull();
  });

  it("writes every JSON example as JSON that parses, carrying its required key", () => {
    const required = { mongodb: "collection", elasticsearch: "index", bearer: "path" } as const;
    for (const [type, key] of Object.entries(required)) {
      for (const example of queryGuide(type, "dataset")!.examples) {
        const parsed = JSON.parse(example.snippet) as Record<string, unknown>;
        expect(typeof parsed[key], `${type}: ${example.title}`).toBe("string");
      }
    }
  });

  it("never sends a Mongo pipeline alongside filter, projection or sort", () => {
    for (const example of queryGuide("mongodb", "dataset")!.examples) {
      const parsed = JSON.parse(example.snippet) as Record<string, unknown>;
      if (parsed.pipeline) expect(Object.keys(parsed).sort()).toEqual(["collection", "pipeline"]);
    }
  });

  it("spells the row limit the way each SQL engine does", () => {
    const first = (type: string) => queryGuide(type, "console")!.examples[0]!.snippet;
    expect(first("postgresql")).toContain("LIMIT 100");
    expect(first("mariadb")).toContain("LIMIT 100");
    expect(first("mssql")).toBe("SELECT TOP 100 *\nFROM orders");
    expect(first("oracle")).toContain("FETCH FIRST 100 ROWS ONLY");
    expect(first("sql_account")).toBe("SELECT FIRST 100 *\nFROM orders");
    for (const type of ["mssql", "oracle", "firebird"]) {
      for (const example of queryGuide(type, "console")!.examples) {
        expect(example.snippet, `${type}: ${example.title}`).not.toMatch(/\bLIMIT\b/);
      }
    }
  });

  it("only mentions variables where they exist — in a dataset", () => {
    const has = (context: "dataset" | "console") =>
      queryGuide("postgresql", context)!.examples.some((e) => e.snippet.includes("$status"));
    expect(has("dataset")).toBe(true);
    expect(has("console")).toBe(false);
  });
});
