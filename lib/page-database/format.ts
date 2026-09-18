import type {
  DbDateCell,
  DbProperty,
  DbPropertyConfig,
  DbRollupFunction,
} from "@/lib/api/endpoints/page-databases";
import { keyToLocalDate } from "./dates";

// Display formatting for cell values. Pure so the table, board cards, row
// panel and rollups all print a value the same way.

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Number cells by the property's format. Percent shows the stored number as
 * the percentage (50 → "50%"), which is what a person typed; rollup
 * percentChecked is a 0–1 fraction and is scaled by formatRollup instead.
 */
export function formatNumber(value: number, config?: Pick<DbPropertyConfig, "format" | "currency">): string {
  switch (config?.format) {
    case "integer":
      return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
    case "percent":
      return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value)}%`;
    case "currency":
      try {
        return new Intl.NumberFormat("en-US", { style: "currency", currency: config.currency || "USD" }).format(value);
      } catch {
        // an unknown currency code must not take the whole cell down
        return `${config.currency ?? ""} ${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value)}`.trim();
      }
    default:
      return new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(value);
  }
}

const DATE_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const TIME_FMT = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });

/** "Sep 18, 2026", plus the local time for datetimes when `includeTime`. */
export function formatDateValue(value: string, includeTime?: boolean): string {
  if (DATE_ONLY.test(value)) return DATE_FMT.format(keyToLocalDate(value));
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return value;
  const d = new Date(ms);
  return includeTime ? `${DATE_FMT.format(d)} ${TIME_FMT.format(d)}` : DATE_FMT.format(d);
}

export function isDateCell(value: unknown): value is DbDateCell {
  return typeof value === "object" && value !== null && typeof (value as DbDateCell).start === "string";
}

export function formatDateCell(value: DbDateCell, includeTime?: boolean): string {
  const start = formatDateValue(value.start, includeTime);
  return value.end ? `${start} → ${formatDateValue(value.end, includeTime)}` : start;
}

/** Empty in the backend's sense: no value, empty string, empty list. `false` is a value. */
export function isEmptyValue(value: unknown): boolean {
  return value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
}

export interface FormatContext {
  memberName?: (userId: string) => string | undefined;
  relatedTitle?: (rowId: string) => string | undefined;
}

/**
 * Plain-text rendering of a cell — used where chips do not fit (tooltips,
 * rollup "show original", search-ish summaries).
 */
export function cellToText(property: Pick<DbProperty, "type" | "config">, value: unknown, ctx: FormatContext = {}): string {
  if (isEmptyValue(value)) return "";
  const optionName = (id: unknown) =>
    property.config.options?.find((o) => o.id === id)?.name ?? String(id);
  switch (property.type) {
    case "number":
      return typeof value === "number" ? formatNumber(value, property.config) : String(value);
    case "select":
    case "status":
      return optionName(value);
    case "multiSelect":
      return Array.isArray(value) ? value.map(optionName).join(", ") : "";
    case "date":
      return isDateCell(value) ? formatDateCell(value, property.config.includeTime) : "";
    case "checkbox":
      return value === true ? "Checked" : "Unchecked";
    case "person":
      return Array.isArray(value) ? value.map((id) => ctx.memberName?.(String(id)) ?? "Unknown user").join(", ") : "";
    case "relation":
      return Array.isArray(value) ? value.map((id) => ctx.relatedTitle?.(String(id)) || "Untitled").join(", ") : "";
    default:
      return Array.isArray(value) ? value.join(", ") : String(value);
  }
}

export const ROLLUP_LABELS: Record<DbRollupFunction, string> = {
  count: "Count all",
  countValues: "Count values",
  countEmpty: "Count empty",
  countNotEmpty: "Count not empty",
  sum: "Sum",
  average: "Average",
  min: "Min",
  max: "Max",
  earliest: "Earliest date",
  latest: "Latest date",
  percentChecked: "Percent checked",
  showOriginal: "Show original",
};

/**
 * Rollup display. `target` is the rolled-up property in the related database
 * (when known) so sums keep its number format and "show original" can resolve
 * option names; without it values print raw.
 */
export function formatRollup(
  value: unknown,
  fn: DbRollupFunction | undefined,
  target?: Pick<DbProperty, "type" | "config"> | null,
  ctx: FormatContext = {},
): string {
  if (value === null || value === undefined) return "";
  switch (fn) {
    case "percentChecked":
      return typeof value === "number" ? `${Math.round(value * 1000) / 10}%` : "";
    case "count":
    case "countValues":
    case "countEmpty":
    case "countNotEmpty":
      return typeof value === "number" ? String(value) : "";
    case "sum":
    case "average":
    case "min":
    case "max":
      if (typeof value !== "number") return "";
      return target?.type === "number"
        ? formatNumber(fn === "average" ? Math.round(value * 100) / 100 : value, target.config)
        : formatNumber(Math.round(value * 100) / 100);
    case "earliest":
    case "latest":
      return typeof value === "string" ? formatDateValue(value, target?.config.includeTime) : "";
    case "showOriginal":
    default: {
      const items = Array.isArray(value) ? value : [value];
      if (!target) return items.map((v) => (isDateCell(v) ? formatDateCell(v) : String(v))).join(", ");
      return items
        .map((v) => {
          // flattened list values (option ids, user ids, row ids) arrive one per entry
          const wrapped = target.type === "multiSelect" || target.type === "person" || target.type === "relation" ? [v] : v;
          return cellToText(target, wrapped, ctx);
        })
        .filter(Boolean)
        .join(", ");
    }
  }
}

/** Relaxed parse for a number cell input: "", "1,234.5", "12%" → number | null | NaN (invalid). */
export function parseNumberInput(raw: string): number | null {
  const s = raw.trim().replace(/[,\s%]/g, "").replace(/^\$/, "");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : Number.NaN;
}

/** Normalize a URL cell for an <a href>: bare domains get https://; anything else non-http is not linked. */
export function hrefForUrl(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(v)) return `https://${v}`;
  return null;
}
