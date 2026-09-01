// Bridge live API payloads (VizData / DatasetResult: { fields, rows }) into the
// VizDataset shape that ChartRenderer/GraphRenderer already know how to draw.
// Field and row shapes vary by source, so both normalizers are defensive.

import type { VizDataset, VizField } from "./viz-types";

type Cell = string | number;

function coerce(v: unknown): Cell {
  if (v == null) return "";
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return String(v);
  if (typeof v === "string") {
    // Keep numeric strings numeric so charts treat them as metrics.
    const n = Number(v);
    return v.trim() !== "" && !Number.isNaN(n) ? n : v;
  }
  return JSON.stringify(v);
}

const SEMANTIC_TYPES = new Set([
  "text", "number", "currency", "percentage", "date",
  "datetime", "boolean", "geo", "email", "phone", "id",
]);

function normalizeFields(fields: unknown[]): VizField[] {
  return fields
    .map((f): VizField => {
      if (typeof f === "string") return { key: f, label: f, kind: "dimension" };
      const o = (f ?? {}) as Record<string, unknown>;
      const key = String(o.key ?? o.name ?? o.field ?? "");
      const label = String(o.label ?? o.name ?? key);
      const kind = o.kind === "metric" || o.kind === "dimension" ? o.kind : undefined;
      // PLAN_12 D0/D2 — a result that came through the semantic layer carries
      // what its columns MEAN; a raw dataset result does not, and the panels
      // fall back to sniffing. Carried through rather than re-derived, so a
      // currency column stays currency even when every value happens to be 0.
      const semanticType =
        typeof o.semanticType === "string" && SEMANTIC_TYPES.has(o.semanticType)
          ? (o.semanticType as VizField["semanticType"])
          : undefined;
      const format = o.format && typeof o.format === "object" ? (o.format as VizField["format"]) : undefined;
      return { key, label, kind: kind ?? "dimension", semanticType, format };
    })
    .filter((f) => f.key);
}

function normalizeRows(rows: unknown[], fields: VizField[]): Record<string, Cell>[] {
  return rows.map((r) => {
    const out: Record<string, Cell> = {};
    if (Array.isArray(r)) {
      fields.forEach((f, i) => (out[f.key] = coerce(r[i])));
    } else if (r && typeof r === "object") {
      const o = r as Record<string, unknown>;
      for (const f of fields) out[f.key] = coerce(o[f.key]);
    }
    return out;
  });
}

/**
 * Infer metric vs dimension when the backend didn't label field kinds. A field
 * carrying a `semanticType` came through the semantic layer, which already
 * knows: re-deriving it would let a month of all-numeric ids become a metric.
 */
function inferKinds(fields: VizField[], rows: Record<string, Cell>[]): VizField[] {
  if (rows.length === 0) return fields;
  return fields.map((f) => {
    if (f.semanticType) return f;
    const numeric = rows.filter((row) => typeof row[f.key] === "number").length;
    const kind = numeric >= rows.length / 2 ? "metric" : "dimension";
    return { ...f, kind };
  });
}

export interface RawData {
  fields: unknown[];
  rows: unknown[];
}

/** Build a ChartRenderer-ready dataset from a live { fields, rows } payload. */
export function toVizDataset(
  meta: { id: string; label: string; sourceId: string; query?: string },
  data: RawData,
): VizDataset {
  const baseFields = normalizeFields(data.fields ?? []);
  const rows = normalizeRows(data.rows ?? [], baseFields);
  const fields = inferKinds(baseFields, rows);
  return {
    id: meta.id,
    label: meta.label,
    sourceId: meta.sourceId,
    query: meta.query ?? "",
    fields,
    rows,
  };
}
