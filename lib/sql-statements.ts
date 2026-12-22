/**
 * Splitting a SQL buffer into statements, in the browser.
 *
 * `POST /query/sql/:id/execute` takes ONE statement per call and answers
 * `multi_statement` (400) for anything else, because it wraps what it is given
 * in `SELECT * FROM (…) AS _proxy_q LIMIT n` inside a read-only transaction —
 * a second statement cannot live inside a subquery. So a console that wants to
 * run a two-statement script splits it HERE and makes two calls: every
 * statement still reaches the database through the one guarded path, with its
 * own read-only transaction, LIMIT wrap and statement timeout. Nothing about
 * the server's contract moves.
 *
 * This file never rewrites SQL. It only finds the `;` that separate statements,
 * which means knowing every construct a `;` can hide inside: string literals,
 * quoted identifiers, line and block comments, and PostgreSQL dollar-quoted
 * bodies (`$$ … $$`), where a `;` is the normal case rather than the exception.
 */

export type SqlDialect = "postgresql" | "mysql" | (string & {}) | null | undefined;

export interface SqlStatement {
  /** The statement, trimmed, without its terminating `;` — what execute accepts. */
  text: string;
  /** Offset of the first character of `text` in the buffer it came from. */
  start: number;
  /** Offset one past its last character. */
  end: number;
}

const isSpace = (c: string): boolean =>
  c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v";

/** Past the end of a `--` (or MySQL `#`) comment. */
function skipLineComment(sql: string, i: number): number {
  const nl = sql.indexOf("\n", i);
  return nl === -1 ? sql.length : nl + 1;
}

/** Past the end of a block comment. PostgreSQL nests them; MySQL does not. */
function skipBlockComment(sql: string, i: number, nests: boolean): number {
  if (!nests) {
    const end = sql.indexOf("*/", i + 2);
    return end === -1 ? sql.length : end + 2;
  }
  let depth = 0;
  let j = i;
  while (j < sql.length) {
    if (sql[j] === "/" && sql[j + 1] === "*") {
      depth++;
      j += 2;
      continue;
    }
    if (sql[j] === "*" && sql[j + 1] === "/") {
      depth--;
      j += 2;
      if (depth === 0) return j;
      continue;
    }
    j++;
  }
  return sql.length;
}

/**
 * Past the closing quote. A doubled quote (`''`, `""`, ` `` `) is one literal
 * character and never a close; a backslash escapes only where the dialect says
 * it does. An unterminated literal swallows the rest of the buffer — which is
 * the right answer: a `;` typed after an unclosed quote is inside a string.
 */
function skipQuoted(sql: string, i: number, quote: string, backslash: boolean): number {
  let j = i + 1;
  while (j < sql.length) {
    const c = sql[j];
    if (backslash && c === "\\") {
      j += 2;
      continue;
    }
    if (c === quote) {
      if (sql[j + 1] === quote) {
        j += 2;
        continue;
      }
      return j + 1;
    }
    j++;
  }
  return sql.length;
}

// `$tag$` / `$$`. Sticky so scanning stays linear; a bare `$1` placeholder has
// no closing `$` and so never matches.
const DOLLAR_TAG = /\$([A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/y;

/** Past a dollar-quoted body, or `i` unchanged when this `$` opens nothing. */
function skipDollarQuoted(sql: string, i: number): number {
  DOLLAR_TAG.lastIndex = i;
  const m = DOLLAR_TAG.exec(sql);
  if (!m || m.index !== i) return i;
  const tag = m[0];
  const close = sql.indexOf(tag, i + tag.length);
  return close === -1 ? sql.length : close + tag.length;
}

/** `E'…'` takes backslash escapes in PostgreSQL; a plain `'…'` does not. */
function isEscapeStringStart(sql: string, i: number): boolean {
  const p = sql[i - 1];
  if (p !== "e" && p !== "E") return false;
  const before = sql[i - 2];
  return before === undefined || !/[A-Za-z0-9_$]/.test(before);
}

/**
 * Every statement in `sql`, in order. Whitespace-only and comment-only stretches
 * produce nothing — a trailing `;` or a closing comment is not a statement
 * somebody meant to run.
 */
export function splitStatements(sql: string, dialect?: SqlDialect): SqlStatement[] {
  const mysql = dialect === "mysql";
  const out: SqlStatement[] = [];
  let i = 0;
  let start = 0;
  // Whether anything but whitespace and comments has been seen since `start`.
  let hasCode = false;

  const push = (stop: number, next: number) => {
    if (hasCode) {
      let a = start;
      let b = stop;
      while (a < b && isSpace(sql[a])) a++;
      while (b > a && isSpace(sql[b - 1])) b--;
      if (b > a) out.push({ text: sql.slice(a, b), start: a, end: b });
    }
    start = next;
    hasCode = false;
  };

  while (i < sql.length) {
    const c = sql[i];
    if (c === "-" && sql[i + 1] === "-") {
      i = skipLineComment(sql, i);
      continue;
    }
    if (mysql && c === "#") {
      i = skipLineComment(sql, i);
      continue;
    }
    if (c === "/" && sql[i + 1] === "*") {
      i = skipBlockComment(sql, i, !mysql);
      continue;
    }
    if (c === "'") {
      i = skipQuoted(sql, i, "'", mysql || isEscapeStringStart(sql, i));
      hasCode = true;
      continue;
    }
    if (c === '"') {
      i = skipQuoted(sql, i, '"', false);
      hasCode = true;
      continue;
    }
    if (c === "`") {
      i = skipQuoted(sql, i, "`", false);
      hasCode = true;
      continue;
    }
    if (c === "$" && !mysql) {
      const j = skipDollarQuoted(sql, i);
      if (j > i) {
        i = j;
        hasCode = true;
        continue;
      }
    }
    if (c === ";") {
      push(i, i + 1);
      i++;
      continue;
    }
    if (!isSpace(c)) hasCode = true;
    i++;
  }
  push(sql.length, sql.length);
  return out;
}

/**
 * The statement a cursor sits in. With the cursor on the blank line after a `;`
 * it is the statement just before — that is what somebody means by "run this
 * one" after finishing a line.
 */
export function statementAt(sql: string, cursor: number, dialect?: SqlDialect): SqlStatement | null {
  const stmts = splitStatements(sql, dialect);
  if (stmts.length === 0) return null;
  for (const s of stmts) if (cursor >= s.start && cursor <= s.end) return s;
  let prev: SqlStatement | null = null;
  for (const s of stmts) if (s.end <= cursor) prev = s;
  return prev ?? stmts[0];
}

/** A one-line label for a statement, for a tab or a chip. */
export function statementLabel(text: string, max = 32): string {
  const oneLine = text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const body = oneLine || text.replace(/\s+/g, " ").trim();
  return body.length > max ? `${body.slice(0, max - 1)}…` : body;
}
