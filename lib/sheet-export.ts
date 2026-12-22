// "Take this result set elsewhere" — CSV download and spreadsheet hand-off,
// shared by every result grid (SQL console, SQL / Mongo / ES Discover) so a CSV
// exported from one page is byte-identical to one exported from another.

import { stashSheet } from "@/lib/sheet-transfer";

export interface ResultSet {
  /** Sheet title / CSV file stem, e.g. "public.orders". */
  name: string;
  /** Column order. Columns missing from a row export as empty. */
  fields: string[];
  rows: Record<string, unknown>[];
  /** Free-text provenance shown in the sheet header (query, index, filters …). */
  origin?: string;
  /** Where the sheet's "back" link should point; defaults to the SQL console. */
  backHref?: string;
  backLabel?: string;
}

/** Grid cell → text. Objects and arrays keep their JSON so nothing is lost. */
export function fmtSheetCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function csvCell(v: unknown): string {
  const s = fmtSheetCell(v);
  // Excel and Sheets evaluate a cell starting with =, + or @ as a formula, so a
  // value out of a database would run as code. A leading "-" is left alone —
  // that would mangle every negative number.
  const safe = /^[=+@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(fields: string[], rows: Record<string, unknown>[]): string {
  const header = fields.map((f) => csvCell(f)).join(",");
  const body = rows.map((r) => fields.map((f) => csvCell(r[f])).join(",")).join("\n");
  return `${header}\n${body}`;
}

/** Filesystem-safe stem from a sheet/table name. */
export function slugify(name: string): string {
  return (name.replace(/[^\w.-]+/g, "-").toLowerCase() || "result").replace(/^-+|-+$/g, "");
}

/** Download the rows as a CSV file (opens directly in Excel / Sheets). */
export function downloadCsv(set: Pick<ResultSet, "name" | "fields" | "rows">) {
  // BOM so Excel reads the file as UTF-8 instead of the local ANSI codepage.
  const blob = new Blob(["﻿", toCsv(set.fields, set.rows)], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slugify(set.name)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Stash the rows and open them in the spreadsheet page. Throws if the payload
 * does not fit in localStorage — callers surface that as a toast.
 */
export function openInSheet(set: ResultSet) {
  const id = stashSheet({
    name: set.name,
    fields: set.fields,
    rows: set.rows,
    origin: set.origin,
    backHref: set.backHref,
    backLabel: set.backLabel,
  });
  window.open(`/sheet?id=${id}`, "_blank", "noopener");
}
