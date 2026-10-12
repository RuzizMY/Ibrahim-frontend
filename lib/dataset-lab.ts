// Datasets Lab — working out a join so nobody has to describe one.
//
// The join editor asks which column on each side matches. Somebody who does
// not think in keys cannot answer that, but the rows can: the pair of columns
// whose VALUES overlap, where one side reads like an identifier, is the join.
// This ranks every pair and says whether the best one is safe to take without
// asking. When it is not, the Lab asks — with the guess already filled in.

import { COLUMN_RE, keyPart } from "@/lib/dataset-join-plan";

export interface JoinCandidate {
  left: string;
  right: string;
  /** distinct values the two columns share */
  matched: number;
  leftKeys: number;
  rightKeys: number;
  score: number;
}

export interface JoinSuggestion {
  best: JoinCandidate | null;
  /** true ⇒ take `best` without asking */
  confident: boolean;
  /** best first, `best` included */
  candidates: JoinCandidate[];
}

export interface SuggestInput {
  leftRows: unknown[];
  rightRows: unknown[];
  leftColumns: string[];
  rightColumns: string[];
  leftLabel: string;
  rightLabel: string;
}

/** Rows read per side. A key that lines up shows it long before this. */
const MAX_ROWS = 5000;
/** Below this many distinct values an overlap is as likely chance as a key. */
const TRUSTED_KEYS = 20;
const MAX_CANDIDATES = 5;

interface ColumnValues {
  key: string;
  values: Set<string>;
  /** rows where the column has a value */
  filled: number;
}

function columnValues(rows: unknown[], keys: string[]): ColumnValues[] {
  const out = keys.map((key) => ({ key, values: new Set<string>(), filled: 0 }));
  for (const row of rows.slice(0, MAX_ROWS)) {
    if (!row || typeof row !== "object") continue;
    for (const column of out) {
      const part = keyPart((row as Record<string, unknown>)[column.key]);
      if (part === null) continue;
      column.values.add(part);
      column.filled += 1;
    }
  }
  return out;
}

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const singular = (word: string) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word);
const isBareId = (key: string) => squash(key) === "id";

/** `customer_id` → `customer`; null when the column is not named like a reference. */
function referenceStem(key: string): string | null {
  const flat = squash(key);
  if (flat.length <= 2 || !flat.endsWith("id")) return null;
  return singular(flat.slice(0, -2));
}

function labelTokens(label: string): string[] {
  return label
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1)
    .map(singular);
}

/**
 * How much the NAMES say these two columns are the same thing, 0..1.
 * Two bare `id` columns say nothing: every table has one, and two sequences
 * that both start at 1 overlap completely while meaning different records.
 */
export function nameAffinity(left: string, right: string, leftLabel: string, rightLabel: string): number {
  const a = squash(left);
  const b = squash(right);
  if (isBareId(left) && isBareId(right)) return 0;
  if (a === b) return 1;
  // `orders.customer_id` ↔ `customers.id`, read from either side.
  const reference = (ref: string, id: string, idLabel: string) => {
    if (!isBareId(id)) return 0;
    const stem = referenceStem(ref);
    if (!stem) return 0;
    return labelTokens(idLabel).some((token) => token === stem || token.includes(stem) || stem.includes(token)) ? 1 : 0.5;
  };
  return Math.max(reference(left, right, rightLabel), reference(right, left, leftLabel));
}

export function suggestJoinPairs(input: SuggestInput): JoinSuggestion {
  const lefts = columnValues(input.leftRows, input.leftColumns).filter((c) => c.values.size > 0);
  // The right side is addressed as `_jN.column`, so it must be a bare identifier.
  const rights = columnValues(
    input.rightRows,
    input.rightColumns.filter((key) => COLUMN_RE.test(key)),
  ).filter((c) => c.values.size > 0);

  const scored: Array<JoinCandidate & { coverage: number; unique: number; name: number; trusted: boolean }> = [];
  for (const left of lefts) {
    for (const right of rights) {
      const [small, large] = left.values.size <= right.values.size ? [left.values, right.values] : [right.values, left.values];
      let matched = 0;
      for (const value of small) if (large.has(value)) matched += 1;
      if (matched === 0) continue;
      const coverage = matched / small.size;
      // A join needs one side to identify a row; a status column never does.
      const unique = Math.max(left.values.size / left.filled, right.values.size / right.filled);
      const name = nameAffinity(left.key, right.key, input.leftLabel, input.rightLabel);
      const bothBareIds = isBareId(left.key) && isBareId(right.key);
      const size = Math.min(1, Math.log(small.size + 1) / Math.log(TRUSTED_KEYS + 1));
      scored.push({
        left: left.key,
        right: right.key,
        matched,
        leftKeys: left.values.size,
        rightKeys: right.values.size,
        coverage,
        unique,
        name,
        trusted: small.size >= TRUSTED_KEYS,
        score: coverage * size * (0.5 + 0.3 * unique + 0.2 * name) * (bothBareIds ? 0.5 : 1),
      });
    }
  }
  scored.sort((x, y) => y.score - x.score);

  const best = scored[0] ?? null;
  const second = scored[1] ?? null;
  const confident =
    !!best &&
    best.coverage >= 0.5 &&
    best.unique >= 0.9 &&
    !(isBareId(best.left) && isBareId(best.right)) &&
    // Either the names agree, or the values leave no real runner-up.
    (best.name >= 1 || (best.trusted && (!second || best.score - second.score >= 0.15)));

  const strip = ({ left, right, matched, leftKeys, rightKeys, score }: JoinCandidate): JoinCandidate => ({
    left,
    right,
    matched,
    leftKeys,
    rightKeys,
    score,
  });
  return { best: best ? strip(best) : null, confident, candidates: scored.slice(0, MAX_CANDIDATES).map(strip) };
}
