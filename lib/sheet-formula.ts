// Spreadsheet formula engine — Excel/Sheets-style expressions over an A1 grid.
//
// Supports: numbers, strings, booleans, cell refs (A1, $B$2), ranges (A1:C10),
// operators + - * / ^ & % and comparisons, and a function library (SUM, IF,
// VLOOKUP, …). Evaluation is lazy with memoisation and cycle detection, so a
// cell only computes the cells it actually depends on.

export type CellVal = number | string | boolean | null;
export type Matrix = CellVal[][];
export type Val = CellVal | Matrix;

export class FormulaError extends Error {
  constructor(public code: string) {
    super(code);
    this.name = "FormulaError";
  }
}

// ─── A1 addressing ──────────────────────────────────────────────────────────

/** 0 → "A", 25 → "Z", 26 → "AA" */
export function colName(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/** "A" → 0, "AA" → 26 */
export function colIndex(name: string): number {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function cellRef(row: number, col: number): string {
  return `${colName(col)}${row + 1}`;
}

export function parseRef(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?([0-9]{1,7})$/.exec(ref.trim());
  if (!m) return null;
  return { row: Number(m[2]) - 1, col: colIndex(m[1]) };
}

const normRef = (ref: string) => ref.replace(/\$/g, "").toUpperCase();

// ─── Tokenizer ──────────────────────────────────────────────────────────────

type TokKind = "num" | "str" | "ref" | "name" | "op" | "punc";
interface Tok {
  k: TokKind;
  v: string;
}

const OPS2 = ["<=", ">=", "<>"];
const OPS1 = ["+", "-", "*", "/", "^", "&", "=", "<", ">", "%"];

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      if (/[eE]/.test(src[j] ?? "") && /[0-9+-]/.test(src[j + 1] ?? "")) {
        j += 2;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      }
      toks.push({ k: "num", v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let out = "";
      let closed = false;
      while (j < src.length) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            out += '"';
            j += 2;
            continue;
          }
          j++;
          closed = true;
          break;
        }
        out += src[j++];
      }
      if (!closed) throw new FormulaError("#ERROR!");
      toks.push({ k: "str", v: out });
      i = j;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_$.]/.test(src[j])) j++;
      const word = src.slice(i, j);
      toks.push({ k: /^\$?[A-Za-z]{1,3}\$?[0-9]{1,7}$/.test(word) ? "ref" : "name", v: word });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (OPS2.includes(two)) {
      toks.push({ k: "op", v: two });
      i += 2;
      continue;
    }
    if (OPS1.includes(c)) {
      toks.push({ k: "op", v: c });
      i++;
      continue;
    }
    if ("(),:;".includes(c)) {
      toks.push({ k: "punc", v: c === ";" ? "," : c });
      i++;
      continue;
    }
    throw new FormulaError("#ERROR!");
  }
  return toks;
}

// ─── Parser ─────────────────────────────────────────────────────────────────

type Node =
  | { k: "lit"; v: CellVal }
  | { k: "ref"; ref: string }
  | { k: "range"; a: string; b: string }
  | { k: "bin"; op: string; l: Node; r: Node }
  | { k: "neg"; e: Node }
  | { k: "pct"; e: Node }
  | { k: "call"; name: string; args: Node[] };

class Parser {
  private i = 0;
  constructor(private toks: Tok[]) {}

  private peek(): Tok | undefined {
    return this.toks[this.i];
  }
  private eat(v: string): boolean {
    const t = this.peek();
    if (t && (t.k === "op" || t.k === "punc") && t.v === v) {
      this.i++;
      return true;
    }
    return false;
  }
  private expect(v: string) {
    if (!this.eat(v)) throw new FormulaError("#ERROR!");
  }

  parse(): Node {
    const node = this.comparison();
    if (this.i < this.toks.length) throw new FormulaError("#ERROR!");
    return node;
  }

  private comparison(): Node {
    let l = this.concat();
    for (;;) {
      const t = this.peek();
      if (t?.k === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(t.v)) {
        this.i++;
        l = { k: "bin", op: t.v, l, r: this.concat() };
      } else return l;
    }
  }

  private concat(): Node {
    let l = this.additive();
    while (this.peek()?.k === "op" && this.peek()?.v === "&") {
      this.i++;
      l = { k: "bin", op: "&", l, r: this.additive() };
    }
    return l;
  }

  private additive(): Node {
    let l = this.multiplicative();
    for (;;) {
      const t = this.peek();
      if (t?.k === "op" && (t.v === "+" || t.v === "-")) {
        this.i++;
        l = { k: "bin", op: t.v, l, r: this.multiplicative() };
      } else return l;
    }
  }

  private multiplicative(): Node {
    let l = this.unary();
    for (;;) {
      const t = this.peek();
      if (t?.k === "op" && (t.v === "*" || t.v === "/")) {
        this.i++;
        l = { k: "bin", op: t.v, l, r: this.unary() };
      } else return l;
    }
  }

  private unary(): Node {
    const t = this.peek();
    if (t?.k === "op" && t.v === "-") {
      this.i++;
      return { k: "neg", e: this.unary() };
    }
    if (t?.k === "op" && t.v === "+") {
      this.i++;
      return this.unary();
    }
    return this.power();
  }

  private power(): Node {
    const base = this.postfix();
    if (this.peek()?.k === "op" && this.peek()?.v === "^") {
      this.i++;
      return { k: "bin", op: "^", l: base, r: this.unary() };
    }
    return base;
  }

  private postfix(): Node {
    let e = this.primary();
    while (this.peek()?.k === "op" && this.peek()?.v === "%") {
      this.i++;
      e = { k: "pct", e };
    }
    return e;
  }

  private primary(): Node {
    const t = this.peek();
    if (!t) throw new FormulaError("#ERROR!");
    if (t.k === "num") {
      this.i++;
      return { k: "lit", v: Number(t.v) };
    }
    if (t.k === "str") {
      this.i++;
      return { k: "lit", v: t.v };
    }
    if (t.k === "ref") {
      this.i++;
      const a = normRef(t.v);
      if (this.peek()?.k === "punc" && this.peek()?.v === ":") {
        this.i++;
        const b = this.peek();
        if (b?.k !== "ref") throw new FormulaError("#REF!");
        this.i++;
        return { k: "range", a, b: normRef(b.v) };
      }
      return { k: "ref", ref: a };
    }
    if (t.k === "name") {
      this.i++;
      const upper = t.v.toUpperCase();
      if (upper === "TRUE") return { k: "lit", v: true };
      if (upper === "FALSE") return { k: "lit", v: false };
      if (this.peek()?.k === "punc" && this.peek()?.v === "(") {
        this.i++;
        const args: Node[] = [];
        if (!this.eat(")")) {
          do {
            args.push(this.comparison());
          } while (this.eat(","));
          this.expect(")");
        }
        return { k: "call", name: upper, args };
      }
      throw new FormulaError("#NAME?");
    }
    if (t.k === "punc" && t.v === "(") {
      this.i++;
      const e = this.comparison();
      this.expect(")");
      return e;
    }
    throw new FormulaError("#ERROR!");
  }
}

const parseCache = new Map<string, Node>();

function parseFormula(src: string): Node {
  const hit = parseCache.get(src);
  if (hit) return hit;
  const node = new Parser(tokenize(src)).parse();
  parseCache.set(src, node);
  return node;
}

// ─── Coercion ───────────────────────────────────────────────────────────────

function toNum(v: Val): number {
  if (Array.isArray(v)) return toNum(v[0]?.[0] ?? null);
  if (v === null || v === "") return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  const n = Number(String(v).trim());
  if (Number.isNaN(n)) throw new FormulaError("#VALUE!");
  return n;
}

function toStr(v: Val): string {
  if (Array.isArray(v)) return toStr(v[0]?.[0] ?? null);
  if (v === null) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return String(v);
}

function toBool(v: Val): boolean {
  if (Array.isArray(v)) return toBool(v[0]?.[0] ?? null);
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (v === null || v === "") return false;
  const s = String(v).trim().toUpperCase();
  if (s === "TRUE") return true;
  if (s === "FALSE") return false;
  return true;
}

const scalar = (v: Val): CellVal => (Array.isArray(v) ? (v[0]?.[0] ?? null) : v);

function flat(vals: Val[]): CellVal[] {
  const out: CellVal[] = [];
  for (const v of vals) {
    if (Array.isArray(v)) for (const row of v) out.push(...row);
    else out.push(v);
  }
  return out;
}

/** Numbers only — strings/blanks ignored, matching SUM/AVERAGE semantics. */
function nums(vals: Val[]): number[] {
  return flat(vals)
    .map((v) => {
      if (typeof v === "number") return v;
      if (typeof v === "boolean") return v ? 1 : 0;
      if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
      return null;
    })
    .filter((n): n is number => n !== null);
}

function compare(a: CellVal, b: CellVal): number {
  if (typeof a === "number" && typeof b === "number") return a === b ? 0 : a < b ? -1 : 1;
  const sa = toStr(a).toLowerCase();
  const sb = toStr(b).toLowerCase();
  return sa === sb ? 0 : sa < sb ? -1 : 1;
}

/** Criteria as in COUNTIF/SUMIF: "> 5", "<>x", "abc", 42. */
function matchCriteria(value: CellVal, criteria: CellVal): boolean {
  const raw = toStr(criteria).trim();
  const m = /^(<=|>=|<>|=|<|>)\s*(.*)$/.exec(raw);
  const op = m ? m[1] : "=";
  const target: CellVal = m ? m[2] : raw;
  const t: CellVal = target !== "" && !Number.isNaN(Number(target)) ? Number(target) : target;
  const c = compare(value, t);
  switch (op) {
    case "=": return c === 0;
    case "<>": return c !== 0;
    case "<": return c < 0;
    case "<=": return c <= 0;
    case ">": return c > 0;
    case ">=": return c >= 0;
    default: return false;
  }
}

// ─── Function library ───────────────────────────────────────────────────────

type Fn = (args: Val[]) => CellVal;

const FUNCS: Record<string, Fn> = {
  SUM: (a) => nums(a).reduce((x, y) => x + y, 0),
  PRODUCT: (a) => nums(a).reduce((x, y) => x * y, 1),
  AVERAGE: (a) => {
    const n = nums(a);
    if (!n.length) throw new FormulaError("#DIV/0!");
    return n.reduce((x, y) => x + y, 0) / n.length;
  },
  MIN: (a) => (nums(a).length ? Math.min(...nums(a)) : 0),
  MAX: (a) => (nums(a).length ? Math.max(...nums(a)) : 0),
  COUNT: (a) => nums(a).length,
  COUNTA: (a) => flat(a).filter((v) => v !== null && v !== "").length,
  COUNTBLANK: (a) => flat(a).filter((v) => v === null || v === "").length,
  MEDIAN: (a) => {
    const n = nums(a).sort((x, y) => x - y);
    if (!n.length) throw new FormulaError("#DIV/0!");
    const mid = Math.floor(n.length / 2);
    return n.length % 2 ? n[mid] : (n[mid - 1] + n[mid]) / 2;
  },
  STDEV: (a) => {
    const n = nums(a);
    if (n.length < 2) throw new FormulaError("#DIV/0!");
    const mean = n.reduce((x, y) => x + y, 0) / n.length;
    return Math.sqrt(n.reduce((s, v) => s + (v - mean) ** 2, 0) / (n.length - 1));
  },
  ABS: (a) => Math.abs(toNum(a[0])),
  ROUND: (a) => {
    const p = a.length > 1 ? toNum(a[1]) : 0;
    const f = 10 ** p;
    return Math.round(toNum(a[0]) * f) / f;
  },
  ROUNDUP: (a) => {
    const f = 10 ** (a.length > 1 ? toNum(a[1]) : 0);
    return Math.ceil(toNum(a[0]) * f) / f;
  },
  ROUNDDOWN: (a) => {
    const f = 10 ** (a.length > 1 ? toNum(a[1]) : 0);
    return Math.floor(toNum(a[0]) * f) / f;
  },
  CEILING: (a) => Math.ceil(toNum(a[0])),
  FLOOR: (a) => Math.floor(toNum(a[0])),
  INT: (a) => Math.trunc(toNum(a[0])),
  SQRT: (a) => {
    const n = toNum(a[0]);
    if (n < 0) throw new FormulaError("#NUM!");
    return Math.sqrt(n);
  },
  POWER: (a) => toNum(a[0]) ** toNum(a[1]),
  MOD: (a) => {
    const d = toNum(a[1]);
    if (d === 0) throw new FormulaError("#DIV/0!");
    return toNum(a[0]) % d;
  },
  LOG: (a) => Math.log(toNum(a[0])) / Math.log(a.length > 1 ? toNum(a[1]) : 10),
  LN: (a) => Math.log(toNum(a[0])),
  EXP: (a) => Math.exp(toNum(a[0])),
  RANDBETWEEN: (a) => {
    const lo = toNum(a[0]);
    const hi = toNum(a[1]);
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  },
  AND: (a) => flat(a).every((v) => toBool(v)),
  OR: (a) => flat(a).some((v) => toBool(v)),
  NOT: (a) => !toBool(a[0]),
  CONCAT: (a) => flat(a).map((v) => toStr(v)).join(""),
  CONCATENATE: (a) => flat(a).map((v) => toStr(v)).join(""),
  TEXTJOIN: (a) => {
    const sep = toStr(a[0]);
    const skipEmpty = toBool(a[1]);
    const parts = flat(a.slice(2)).map((v) => toStr(v));
    return (skipEmpty ? parts.filter((p) => p !== "") : parts).join(sep);
  },
  LEN: (a) => toStr(a[0]).length,
  UPPER: (a) => toStr(a[0]).toUpperCase(),
  LOWER: (a) => toStr(a[0]).toLowerCase(),
  TRIM: (a) => toStr(a[0]).trim(),
  LEFT: (a) => toStr(a[0]).slice(0, a.length > 1 ? toNum(a[1]) : 1),
  RIGHT: (a) => {
    const n = a.length > 1 ? toNum(a[1]) : 1;
    return n <= 0 ? "" : toStr(a[0]).slice(-n);
  },
  MID: (a) => toStr(a[0]).substr(Math.max(0, toNum(a[1]) - 1), toNum(a[2])),
  FIND: (a) => {
    const idx = toStr(a[1]).indexOf(toStr(a[0]));
    if (idx === -1) throw new FormulaError("#VALUE!");
    return idx + 1;
  },
  SUBSTITUTE: (a) => toStr(a[0]).split(toStr(a[1])).join(toStr(a[2])),
  VALUE: (a) => toNum(a[0]),
  ISNUMBER: (a) => typeof scalar(a[0]) === "number",
  ISTEXT: (a) => typeof scalar(a[0]) === "string",
  ISBLANK: (a) => {
    const v = scalar(a[0]);
    return v === null || v === "";
  },
  COUNTIF: (a) => flat([a[0]]).filter((v) => matchCriteria(v, scalar(a[1]))).length,
  SUMIF: (a) => {
    const range = flat([a[0]]);
    const crit = scalar(a[1]);
    const sumRange = a.length > 2 ? flat([a[2]]) : range;
    let total = 0;
    range.forEach((v, i) => {
      if (matchCriteria(v, crit)) {
        const target = sumRange[i];
        if (typeof target === "number") total += target;
        else if (typeof target === "string" && target !== "" && !Number.isNaN(Number(target))) total += Number(target);
      }
    });
    return total;
  },
  AVERAGEIF: (a) => {
    const range = flat([a[0]]);
    const crit = scalar(a[1]);
    const src = a.length > 2 ? flat([a[2]]) : range;
    const picked = range.map((v, i) => (matchCriteria(v, crit) ? src[i] : null)).filter((v) => v !== null);
    const n = nums(picked as CellVal[]);
    if (!n.length) throw new FormulaError("#DIV/0!");
    return n.reduce((x, y) => x + y, 0) / n.length;
  },
  VLOOKUP: (a) => {
    const needle = scalar(a[0]);
    const table = Array.isArray(a[1]) ? (a[1] as Matrix) : [[scalar(a[1])]];
    const col = toNum(a[2]);
    for (const row of table) {
      if (compare(row[0] ?? null, needle) === 0) {
        const v = row[col - 1];
        return v === undefined ? null : v;
      }
    }
    throw new FormulaError("#N/A");
  },
  TODAY: () => new Date().toISOString().slice(0, 10),
  NOW: () => new Date().toISOString().replace("T", " ").slice(0, 19),
};

export const FUNCTION_NAMES = Object.keys(FUNCS).sort();

// ─── Evaluation ─────────────────────────────────────────────────────────────

interface Ctx {
  cell: (ref: string) => CellVal;
}

function evalNode(n: Node, ctx: Ctx): Val {
  switch (n.k) {
    case "lit":
      return n.v;
    case "ref":
      return ctx.cell(n.ref);
    case "range": {
      const a = parseRef(n.a);
      const b = parseRef(n.b);
      if (!a || !b) throw new FormulaError("#REF!");
      const r1 = Math.min(a.row, b.row);
      const r2 = Math.max(a.row, b.row);
      const c1 = Math.min(a.col, b.col);
      const c2 = Math.max(a.col, b.col);
      if ((r2 - r1 + 1) * (c2 - c1 + 1) > 200_000) throw new FormulaError("#REF!");
      const out: Matrix = [];
      for (let r = r1; r <= r2; r++) {
        const row: CellVal[] = [];
        for (let c = c1; c <= c2; c++) row.push(ctx.cell(cellRef(r, c)));
        out.push(row);
      }
      return out;
    }
    case "neg":
      return -toNum(evalNode(n.e, ctx));
    case "pct":
      return toNum(evalNode(n.e, ctx)) / 100;
    case "bin": {
      const l = evalNode(n.l, ctx);
      const r = evalNode(n.r, ctx);
      switch (n.op) {
        case "+": return toNum(l) + toNum(r);
        case "-": return toNum(l) - toNum(r);
        case "*": return toNum(l) * toNum(r);
        case "/": {
          const d = toNum(r);
          if (d === 0) throw new FormulaError("#DIV/0!");
          return toNum(l) / d;
        }
        case "^": return toNum(l) ** toNum(r);
        case "&": return toStr(l) + toStr(r);
        case "=": return compare(scalar(l), scalar(r)) === 0;
        case "<>": return compare(scalar(l), scalar(r)) !== 0;
        case "<": return compare(scalar(l), scalar(r)) < 0;
        case "<=": return compare(scalar(l), scalar(r)) <= 0;
        case ">": return compare(scalar(l), scalar(r)) > 0;
        case ">=": return compare(scalar(l), scalar(r)) >= 0;
        default: throw new FormulaError("#ERROR!");
      }
    }
    case "call": {
      // Lazy branches first — these must not evaluate every argument.
      if (n.name === "IF") {
        const cond = toBool(evalNode(n.args[0], ctx));
        const branch = cond ? n.args[1] : n.args[2];
        if (!branch) return cond;
        return evalNode(branch, ctx);
      }
      if (n.name === "IFERROR") {
        try {
          return evalNode(n.args[0], ctx);
        } catch {
          return n.args[1] ? evalNode(n.args[1], ctx) : null;
        }
      }
      const fn = FUNCS[n.name];
      if (!fn) throw new FormulaError("#NAME?");
      return fn(n.args.map((a) => evalNode(a, ctx)));
    }
  }
}

/** Parse a typed literal out of raw cell text (Excel-ish coercion). */
export function parseLiteral(raw: string): CellVal {
  const s = raw.trim();
  if (s === "") return null;
  const upper = s.toUpperCase();
  if (upper === "TRUE") return true;
  if (upper === "FALSE") return false;
  const n = Number(s);
  // Only coerce when the text round-trips, so "007" and "1e" stay text.
  if (!Number.isNaN(n) && String(n) === s) return n;
  return s;
}

/**
 * Re-point the relative refs in a formula by (dr, dc) — what copy/paste and
 * fill-down do. `$` anchors stay put; refs that fall off the grid become #REF!.
 */
export function shiftFormula(raw: string, dr: number, dc: number): string {
  if (!raw.startsWith("=") || (dr === 0 && dc === 0)) return raw;
  const body = raw.slice(1);
  let out = "";
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '"') {
      // String literal — copied verbatim so it never looks like a ref.
      let j = i + 1;
      while (j < body.length) {
        if (body[j] === '"') {
          if (body[j + 1] === '"') {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      out += body.slice(i, j);
      i = j;
      continue;
    }
    const prev = body[i - 1] ?? "";
    const m = /^(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})/.exec(body.slice(i));
    if (m && !/[A-Za-z0-9_$.]/.test(prev)) {
      const after = body[i + m[0].length] ?? "";
      // "LOG10(" is a function, "A1B" is a name — neither is a ref.
      if (!/[A-Za-z0-9_(]/.test(after)) {
        const col = colIndex(m[2]) + (m[1] ? 0 : dc);
        const row = Number(m[4]) - 1 + (m[3] ? 0 : dr);
        out += col < 0 || row < 0 ? "#REF!" : `${m[1]}${colName(col)}${m[3]}${row + 1}`;
        i += m[0].length;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return `=${out}`;
}

export interface EvalCell {
  value: CellVal;
  error?: string;
}

export interface SheetEvaluator {
  get: (ref: string) => EvalCell;
  display: (ref: string) => string;
}

/** Format a computed value the way the grid shows it. */
export function formatVal(v: CellVal): string {
  if (v === null) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return "#NUM!";
    if (Number.isInteger(v)) return String(v);
    return String(Math.round(v * 1e10) / 1e10);
  }
  return v;
}

/**
 * Build an evaluator over a raw cell map ("A1" → text). Results memoise per
 * instance, so callers create a fresh evaluator whenever cells change.
 */
export function makeEvaluator(raw: Record<string, string>): SheetEvaluator {
  const cache = new Map<string, EvalCell>();
  const visiting = new Set<string>();

  function get(refIn: string): EvalCell {
    const ref = normRef(refIn);
    const hit = cache.get(ref);
    if (hit) return hit;
    if (visiting.has(ref)) return { value: null, error: "#CYCLE!" };

    const src = raw[ref];
    if (src === undefined || src === "") {
      const empty: EvalCell = { value: null };
      cache.set(ref, empty);
      return empty;
    }
    if (!src.startsWith("=")) {
      const lit: EvalCell = { value: parseLiteral(src) };
      cache.set(ref, lit);
      return lit;
    }

    visiting.add(ref);
    let out: EvalCell;
    try {
      const node = parseFormula(src.slice(1));
      const v = evalNode(node, {
        cell: (r) => {
          const res = get(r);
          if (res.error) throw new FormulaError(res.error);
          return res.value;
        },
      });
      out = { value: scalar(v) };
    } catch (e) {
      out = { value: null, error: e instanceof FormulaError ? e.code : "#ERROR!" };
    } finally {
      visiting.delete(ref);
    }
    cache.set(ref, out);
    return out;
  }

  return {
    get,
    display: (ref) => {
      const r = get(ref);
      return r.error ?? formatVal(r.value);
    },
  };
}
