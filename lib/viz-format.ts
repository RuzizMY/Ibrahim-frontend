// PLAN_12 D2 — value formatting for the panel registry (§11).
//
// One formatter, fed from two places: the field's own `format` (curated on the
// semantic layer in D0) and the panel's config override. The field wins on
// meaning — a currency column stays a currency column — and the panel wins on
// presentation, so the same metric can read as "1.2M" in a KPI and "1,234,567"
// in a table without two sources of truth about what it is.

import type { NumberFormat, SemanticType, VizField } from "./viz-types";

const COMPACT = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

/** Merge a field's curated format with the panel's override; the panel wins per key. */
export function mergeFormat(field?: VizField | null, override?: NumberFormat): NumberFormat {
  return { ...(field?.format ?? {}), ...(override ?? {}) };
}

function formatNumber(value: number, fmt: NumberFormat, semanticType?: SemanticType): string {
  // A percentage column carries percent units (42 ⇒ "42%"), never a fraction:
  // guessing between the two would silently multiply somebody's numbers by 100.
  const percent = fmt.percent ?? semanticType === "percentage";
  const currency = fmt.currency ?? (semanticType === "currency" ? "USD" : undefined);
  const n = value;

  if (fmt.compact && Math.abs(n) >= 1000) {
    return `${fmt.prefix ?? ""}${COMPACT.format(n)}${suffixOf(fmt, percent)}`;
  }

  const decimals = fmt.decimals ?? (Number.isInteger(n) ? 0 : 2);
  const body = currency
    ? new Intl.NumberFormat(undefined, {
        style: "currency",
        currency,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(n)
    : new Intl.NumberFormat(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(n);

  return `${fmt.prefix ?? ""}${body}${suffixOf(fmt, percent)}`;
}

function suffixOf(fmt: NumberFormat, percent: boolean): string {
  if (fmt.suffix) return fmt.suffix;
  if (percent) return "%";
  if (fmt.unit) return ` ${fmt.unit}`;
  return "";
}

const DATE_ONLY = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "2-digit" });
const DATE_TIME = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDate(value: string | number, semanticType: SemanticType): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return semanticType === "date" ? DATE_ONLY.format(date) : DATE_TIME.format(date);
}

/**
 * Render one cell. Nulls read as "—" rather than as an empty cell, because an
 * empty cell in a table is indistinguishable from a rendering bug.
 */
export function formatValue(
  value: unknown,
  opts: { field?: VizField | null; override?: NumberFormat; semanticType?: SemanticType } = {},
): string {
  if (value === null || value === undefined || value === "") return "—";
  const semanticType = opts.semanticType ?? opts.field?.semanticType;
  const fmt = mergeFormat(opts.field, opts.override);

  if (typeof value === "boolean") return value ? "Yes" : "No";
  if ((semanticType === "date" || semanticType === "datetime") && (typeof value === "string" || typeof value === "number")) {
    return formatDate(value, semanticType);
  }
  if (typeof value === "number") return formatNumber(value, fmt, semanticType);
  if (typeof value === "string") {
    const n = Number(value);
    if (value.trim() !== "" && !Number.isNaN(n) && (semanticType === undefined || isNumericType(semanticType))) {
      return formatNumber(n, fmt, semanticType);
    }
    return value;
  }
  return JSON.stringify(value);
}

function isNumericType(type: SemanticType): boolean {
  return type === "number" || type === "currency" || type === "percentage";
}

/** Numeric coercion for the panels that must do arithmetic on a cell. */
export function toNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/** Signed percentage change, or null when the baseline cannot support one. */
export function deltaPercent(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function formatDelta(pct: number): string {
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(Math.abs(pct) >= 10 ? 0 : 1)}%`;
}
