// What a join needs AFTER it is declared, worked out so nobody types it.
//
// Declaring a join used to be the first of several steps: every column of the
// other side then had to be exposed by hand as a calculated field
// (`_j0."title"`), and a reconciliation needed a CASE expression copied in.
// This plans those fields from what the join dialog already knows, and checks
// the keys against real rows before anything is saved.

import type { CreateSemanticFieldInput, DatasetJoinKind } from "@/lib/api/endpoints/analytics";

/** A column the compiler can address as `_jN.column` — a bare identifier. */
export const COLUMN_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The semantic layer caps an expression at 2000 characters; a CASE over every column would not fit. */
const MAX_COMPARED_COLUMNS = 8;

/** A label as a field-key prefix: `MySQL Conversations` → `mysql_conversations`. */
export function slugKey(label: string, fallback = "joined"): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  if (!slug) return fallback;
  return /^[a-z_]/.test(slug) ? slug : `_${slug}`;
}

function uniqueKey(base: string, taken: Set<string>): string {
  let key = base;
  for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`;
  taken.add(key);
  return key;
}

export interface JoinPlanInput {
  alias: string;
  kind: DatasetJoinKind;
  pairs: { left: string; right: string }[];
  /** the target's columns to expose on this dataset */
  columns: { key: string; label: string; kind: "dimension" | "metric" }[];
  /** this dataset's own column keys — a same-named column is what `compare` compares */
  ownColumns: string[];
  datasetLabel: string;
  targetLabel: string;
  /** field keys this dataset already has */
  takenKeys: string[];
  /** full join only: also flag rows whose brought-in columns differ */
  compare: boolean;
}

export interface JoinPlan {
  fields: CreateSemanticFieldInput[];
  /** the field that identifies a row whichever side it came from */
  keyField: string;
  /** full join only */
  driftField: string | null;
  /** left join only — 'yes'/'no': does the row have a match on the other side */
  matchedField: string | null;
  columnFields: string[];
}

const asText = (expression: string) => `CAST(${expression} AS VARCHAR)`;

export function planJoinFields(input: JoinPlanInput): JoinPlan {
  const { alias, kind, pairs, columns, datasetLabel, targetLabel } = input;
  const taken = new Set(input.takenKeys);
  const own = new Set(input.ownColumns);
  const prefix = slugKey(targetLabel);
  const fields: CreateSemanticFieldInput[] = [];
  const first = pairs[0];

  let keyField = first?.left ?? "";
  let driftField: string | null = null;
  let matchedField: string | null = null;

  if (kind === "left" && first) {
    // "Which rows here are NOT there" is the commonest reason to join at all,
    // and the answer is the other side's key being NULL — a column nobody
    // thinks to bring across, because it is the one they already have.
    matchedField = uniqueKey(`in_${prefix}`.slice(0, 64), taken);
    fields.push({
      key: matchedField,
      label: `In ${targetLabel}`,
      description: `Whether ${targetLabel} has a row for this record.`,
      kind: "dimension",
      expression: `CASE WHEN ${alias}.${first.right} IS NULL THEN 'no' ELSE 'yes' END`,
      semanticType: "text",
    });
  }

  if (kind === "full" && first) {
    // A row missing on this side has no key of its own; without this a
    // reconciliation table shows a blank where the id should be. Both sides are
    // cast because the two systems rarely agree on the key's type.
    keyField = uniqueKey("record_key", taken);
    fields.push({
      key: keyField,
      label: "Record key",
      description: `The join key from whichever side has the row.`,
      kind: "dimension",
      expression: `COALESCE(${asText(first.left)}, ${asText(`${alias}.${first.right}`)})`,
      semanticType: "text",
    });

    const here = slugKey(datasetLabel, "here");
    const there = slugKey(targetLabel, "target");
    const missingThere = here === there ? "missing_in_target" : `missing_in_${there}`;
    const missingHere = here === there ? "missing_here" : `missing_in_${here}`;
    const compared = input.compare
      ? columns.filter((column) => own.has(column.key)).slice(0, MAX_COMPARED_COLUMNS)
      : [];
    // Compared as text, with NULL read as empty: a number in one system and its
    // string in the other is not a difference, and `NULL <> 'x'` is not TRUE.
    const differs = compared
      .map((c) => `COALESCE(${asText(c.key)}, '') <> COALESCE(${asText(`${alias}.${c.key}`)}, '')`)
      .join(" OR ");
    driftField = uniqueKey("drift", taken);
    fields.push({
      key: driftField,
      label: "Drift",
      description: `Where ${datasetLabel} and ${targetLabel} disagree.`,
      kind: "dimension",
      expression:
        `CASE WHEN ${alias}.${first.right} IS NULL THEN '${missingThere}' ` +
        `WHEN ${first.left} IS NULL THEN '${missingHere}' ` +
        (differs ? `WHEN ${differs} THEN 'mismatch' ` : "") +
        `ELSE 'in_sync' END`,
      semanticType: "text",
    });
  }

  const columnFields: string[] = [];
  for (const column of columns) {
    if (!COLUMN_RE.test(column.key)) continue;
    const key = uniqueKey(`${prefix}_${column.key}`.slice(0, 64), taken);
    columnFields.push(key);
    fields.push({
      key,
      label: `${column.label} (${targetLabel})`,
      kind: "dimension",
      expression: `${alias}."${column.key}"`,
      semanticType: column.kind === "metric" ? "number" : "text",
    });
  }

  return { fields, keyField, driftField, matchedField, columnFields };
}

// ── key check ───────────────────────────────────────────────────────────────

export interface KeyMatch {
  leftKeys: number;
  rightKeys: number;
  matched: number;
  /** a few keys only one side has — what to look at when the count is wrong */
  leftOnly: string[];
  rightOnly: string[];
}

const SEPARATOR = "\u0001";
const SAMPLES = 3;

/**
 * One key part as the broker compares it: a number and its string are equal
 * there (it casts), so they are here too.
 */
export function keyPart(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return /^-?\d+(\.\d+)?$/.test(value) ? String(Number(value)) : value;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function keysOf(rows: unknown[], columns: string[]): Set<string> {
  const out = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const parts = columns.map((column) => keyPart((row as Record<string, unknown>)[column]));
    if (parts.some((part) => part === null)) continue;
    out.add(parts.join(SEPARATOR));
  }
  return out;
}

/** How the two sides' keys line up, over the rows each dataset returned. */
export function matchKeys(leftRows: unknown[], rightRows: unknown[], pairs: { left: string; right: string }[]): KeyMatch {
  const left = keysOf(leftRows, pairs.map((p) => p.left));
  const right = keysOf(rightRows, pairs.map((p) => p.right));
  const show = (key: string) => key.split(SEPARATOR).join(" · ");
  const leftOnly: string[] = [];
  let matched = 0;
  for (const key of left) {
    if (right.has(key)) matched += 1;
    else if (leftOnly.length < SAMPLES) leftOnly.push(show(key));
  }
  const rightOnly: string[] = [];
  for (const key of right) {
    if (rightOnly.length >= SAMPLES) break;
    if (!left.has(key)) rightOnly.push(show(key));
  }
  return { leftKeys: left.size, rightKeys: right.size, matched, leftOnly, rightOnly };
}
