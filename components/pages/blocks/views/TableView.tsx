"use client";

import { columnsFor, formatValue, humanize, laneOf, laneValues, type ViewRow } from "@/lib/blocknote/viewModel";
import { EmptyRows, RowIcon, type ViewBodyProps } from "./shared";

/** Rows as a table; `groupBy` splits it into titled sections. */
export function TableView({ config, rows, schema, editable, onOpen }: ViewBodyProps) {
  const columns = columnsFor(rows, config, schema);
  if (rows.length === 0) return <EmptyRows editable={editable} />;

  const groups: Array<{ key: string; rows: ViewRow[] }> = config.groupBy
    ? laneValues(rows, config.groupBy, schema)
        .map((lane) => ({ key: lane, rows: rows.filter((r) => laneOf(r, config.groupBy!) === lane) }))
        .filter((g) => g.rows.length > 0)
    : [{ key: "", rows }];

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse text-sm">
        <thead>
          <tr className="border-b border-border/60 text-left text-xs text-muted-foreground">
            <th className="px-3 py-2 font-medium">Name</th>
            {columns.map((c) => (
              <th key={c} className="px-3 py-2 font-medium">
                {humanize(c)}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.key || "∅"}>
            {config.groupBy && (
              <tr className="bg-muted/30">
                <td colSpan={columns.length + 1} className="px-3 py-1.5 text-xs font-medium text-muted-foreground">
                  {g.key || `No ${humanize(config.groupBy).toLowerCase()}`}
                  <span className="ml-2 text-muted-foreground/60">{g.rows.length}</span>
                </td>
              </tr>
            )}
            {g.rows.map((row) => (
              <tr
                key={row.id}
                onClick={() => onOpen(row.id)}
                className="cursor-pointer border-b border-border/40 hover:bg-accent/40"
              >
                <td className="max-w-80 px-3 py-2">
                  <span className="flex items-center gap-2">
                    <RowIcon icon={row.icon} />
                    <span className="truncate font-medium text-foreground">{row.title || "Untitled"}</span>
                  </span>
                </td>
                {columns.map((c) => (
                  <td key={c} className="max-w-60 truncate px-3 py-2 text-muted-foreground">
                    {formatValue(c === "updatedAt" || c === "createdAt" ? shortDate(row[c]) : row.properties[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString();
}
