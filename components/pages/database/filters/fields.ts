import type { DbProperty } from "@/lib/api";
import {
  PSEUDO_LABELS,
  PSEUDO_PROPERTIES,
  isFilterable,
  isSortable,
  type FieldKind,
} from "@/lib/page-database/operators";

export interface Field {
  id: string;
  label: string;
  kind: FieldKind;
  property?: DbProperty;
}

/** Filter/sort targets: Name first, then the schema, then the time pseudo-properties. */
export function allFields(properties: DbProperty[]): Field[] {
  return [
    { id: "title", label: PSEUDO_LABELS.title, kind: "title" },
    ...properties.map((p) => ({ id: p.id, label: p.name, kind: p.type, property: p })),
    ...PSEUDO_PROPERTIES.filter((p) => p !== "title").map((p) => ({ id: p, label: PSEUDO_LABELS[p], kind: p })),
  ];
}

export const filterableFields = (properties: DbProperty[]) => allFields(properties).filter((f) => isFilterable(f.kind));
export const sortableFields = (properties: DbProperty[]) => allFields(properties).filter((f) => isSortable(f.kind));
