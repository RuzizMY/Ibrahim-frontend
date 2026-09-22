import { describe, expect, it } from "vitest";

import { splitStatements, statementAt, statementLabel } from "./sql-statements";

/**
 * The console splits a script client-side and sends each statement to the
 * single-statement execute route. Everything that matters is therefore about
 * where a `;` does NOT end a statement — inside a literal, an identifier, a
 * comment or a dollar-quoted body — because a wrong cut here is a query the
 * server runs in halves.
 */

const texts = (sql: string, dialect?: string) => splitStatements(sql, dialect).map((s) => s.text);

describe("splitStatements", () => {
  it("splits on the statement terminator and drops the trailing one", () => {
    expect(texts("SELECT 1;\nSELECT 2;")).toEqual(["SELECT 1", "SELECT 2"]);
  });

  it("treats a buffer with no terminator as one statement", () => {
    expect(texts("SELECT 1")).toEqual(["SELECT 1"]);
  });

  it("returns nothing for whitespace or comments alone", () => {
    expect(texts("   \n\n ")).toEqual([]);
    expect(texts("-- just a note\n/* and another */")).toEqual([]);
    expect(texts("SELECT 1;\n-- done")).toEqual(["SELECT 1"]);
  });

  it("keeps a `;` inside a string literal", () => {
    expect(texts("SELECT ';' AS a; SELECT 2")).toEqual(["SELECT ';' AS a", "SELECT 2"]);
    expect(texts("SELECT 'it''s; fine' AS a")).toEqual(["SELECT 'it''s; fine' AS a"]);
  });

  it("keeps a `;` inside a quoted identifier", () => {
    expect(texts('SELECT * FROM "odd;name"')).toEqual(['SELECT * FROM "odd;name"']);
    expect(texts("SELECT * FROM `odd;name`", "mysql")).toEqual(["SELECT * FROM `odd;name`"]);
  });

  it("keeps a `;` inside comments", () => {
    expect(texts("SELECT 1 -- ; not a split\n; SELECT 2")).toEqual(["SELECT 1 -- ; not a split", "SELECT 2"]);
    expect(texts("SELECT /* ; */ 1; SELECT 2")).toEqual(["SELECT /* ; */ 1", "SELECT 2"]);
    expect(texts("SELECT 1 # ; nope\n", "mysql")).toEqual(["SELECT 1 # ; nope"]);
  });

  it("keeps a whole dollar-quoted body together", () => {
    const fn = "CREATE FUNCTION f() RETURNS int AS $$\nBEGIN\n  RETURN 1;\nEND;\n$$ LANGUAGE plpgsql;\nSELECT f()";
    expect(texts(fn)).toEqual([
      "CREATE FUNCTION f() RETURNS int AS $$\nBEGIN\n  RETURN 1;\nEND;\n$$ LANGUAGE plpgsql",
      "SELECT f()",
    ]);
  });

  it("does not mistake a `$1` placeholder for a dollar quote", () => {
    expect(texts("SELECT $1; SELECT $2")).toEqual(["SELECT $1", "SELECT $2"]);
  });

  it("honours backslash escapes only where the dialect has them", () => {
    // MySQL: the `\'` is an escaped quote, so the literal runs on past the `;`.
    expect(texts("SELECT 'a\\'; b' AS x", "mysql")).toEqual(["SELECT 'a\\'; b' AS x"]);
    // PostgreSQL: the literal closed at the second quote, so the `;` splits.
    expect(texts("SELECT 'a\\'; b AS x", "postgresql")).toEqual(["SELECT 'a\\'", "b AS x"]);
    // …unless it is an E'' string, where the backslash escapes again.
    expect(texts("SELECT E'a\\'; b' AS x", "postgresql")).toEqual(["SELECT E'a\\'; b' AS x"]);
  });

  it("nests block comments for postgres and not for mysql", () => {
    expect(texts("SELECT /* a /* b */ ; */ 1")).toEqual(["SELECT /* a /* b */ ; */ 1"]);
    expect(texts("SELECT /* a /* b */ 1", "mysql")).toEqual(["SELECT /* a /* b */ 1"]);
  });

  it("swallows the rest of the buffer on an unterminated literal", () => {
    expect(texts("SELECT 'oops; SELECT 2")).toEqual(["SELECT 'oops; SELECT 2"]);
  });

  it("reports offsets that address the statement in the original buffer", () => {
    const sql = "  SELECT 1;\n\n  SELECT 2;\n";
    const [a, b] = splitStatements(sql);
    expect(sql.slice(a.start, a.end)).toBe("SELECT 1");
    expect(sql.slice(b.start, b.end)).toBe("SELECT 2");
  });

  it("keeps a leading comment with the statement it documents", () => {
    expect(texts("-- why\nSELECT 1;")).toEqual(["-- why\nSELECT 1"]);
  });
});

describe("statementAt", () => {
  const sql = "SELECT 1;\nSELECT 2;\nSELECT 3";

  it("finds the statement the cursor is inside", () => {
    expect(statementAt(sql, 12)?.text).toBe("SELECT 2");
  });

  it("falls back to the statement just before a cursor between two", () => {
    // Right after the first `;`, before the newline that follows it.
    expect(statementAt(sql, 9)?.text).toBe("SELECT 1");
  });

  it("claims the cursor sitting on a statement's first character", () => {
    expect(statementAt(sql, 10)?.text).toBe("SELECT 2");
  });

  it("answers null for a buffer with nothing to run", () => {
    expect(statementAt("-- nothing here", 3)).toBeNull();
  });
});

describe("statementLabel", () => {
  it("collapses a statement to one line without its comments", () => {
    expect(statementLabel("-- note\nSELECT\n  a,\n  b\nFROM t")).toBe("SELECT a, b FROM t");
  });

  it("truncates past the limit", () => {
    expect(statementLabel("SELECT a FROM some_quite_long_table_name", 12)).toBe("SELECT a FR…");
  });
});
