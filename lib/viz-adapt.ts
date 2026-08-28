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

function normalizeFields(fields: unknown[]): VizField[] {
  return fields
    .map((f): VizField => {
      if (typeof f === "string") return { key: f, label: f, kind: "dimension" };
      const o = (f ?? {}) as Record<string, unknown>;
      const key = String(o.key ?? o.name ?? o.field ?? "");
      const label = String(o.label ?? o.name ?? key);
      const kind = o.kind === "metric" || o.kind === "dimension" ? o.kind : undefined;
      return { key, label, kind: kind ?? "dimension" };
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

/** Infer metric vs dimension when the backend didn't label field kinds. */
function inferKinds(fields: VizField[], rows: Record<string, Cell>[]): VizField[] {
  if (rows.length === 0) return fields;
  return fields.map((f) => {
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
