"use client";

import type { DbProperty, DbRelatedPage, DbRow } from "@/lib/api";
import { isEmptyValue } from "@/lib/page-database/format";
import { CellValue } from "../cells/CellValue";

/** Non-empty visible properties of a row as a compact stack — board and gallery cards. */
export function CardProperties({
  row,
  properties,
  schema,
  relatedPages,
}: {
  row: DbRow;
  properties: DbProperty[];
  schema: DbProperty[];
  relatedPages?: Record<string, DbRelatedPage>;
}) {
  const shown = properties.filter((p) =>
    p.type === "checkbox" ? row.properties[p.id] === true : p.type === "rollup" || !isEmptyValue(row.properties[p.id]),
  );
  if (shown.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-col gap-1 text-xs">
      {shown.map((p) => (
        <div key={p.id} className="flex min-w-0 items-center gap-1.5" title={p.name}>
          <span className="sr-only">{p.name}: </span>
          <CellValue property={p} value={row.properties[p.id]} schema={schema} relatedPages={relatedPages} wrap />
        </div>
      ))}
    </div>
  );
}
