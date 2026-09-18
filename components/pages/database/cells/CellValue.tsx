"use client";

import { Check, Square } from "lucide-react";
import type { DbProperty, DbRelatedPage } from "@/lib/api";
import { useDatabase } from "@/hooks/api";
import { cn } from "@/lib/utils";
import { formatDateCell, formatNumber, formatRollup, hrefForUrl, isDateCell, isEmptyValue } from "@/lib/page-database/format";
import { useWorkspaceMembers } from "../useWorkspaceMembers";
import { OptionRef, PersonChip, RelationChip } from "./chips";

/**
 * Read-only rendering of one cell. Editors (PropertyCell) wrap this for the
 * resting state, so a value looks identical in the table, on board cards and
 * in the row page's property panel.
 */
export function CellValue({
  property,
  value,
  schema,
  relatedPages,
  wrap = false,
}: {
  property: DbProperty;
  value: unknown;
  /** the database's properties — rollups resolve their relation through it */
  schema?: DbProperty[];
  relatedPages?: Record<string, DbRelatedPage>;
  /** wrap chips onto several lines (panel/cards) instead of clipping (table) */
  wrap?: boolean;
}) {
  if (property.type === "rollup") return <RollupValue property={property} value={value} schema={schema} />;
  if (property.type === "checkbox") {
    return value === true ? (
      <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-primary text-primary-foreground">
        <Check className="h-3 w-3" aria-label="Checked" />
      </span>
    ) : (
      <Square className="h-4 w-4 text-muted-foreground" aria-label="Unchecked" />
    );
  }
  if (isEmptyValue(value)) return null;

  const list = cn("flex min-w-0 gap-1", wrap ? "flex-wrap" : "overflow-hidden");

  switch (property.type) {
    case "number":
      return <span className="tabular-nums">{typeof value === "number" ? formatNumber(value, property.config) : String(value)}</span>;
    case "select":
    case "status":
      return <OptionRef id={String(value)} options={property.config.options} />;
    case "multiSelect":
      return (
        <span className={list}>
          {(value as string[]).map((id) => (
            <OptionRef key={id} id={id} options={property.config.options} />
          ))}
        </span>
      );
    case "date":
      return isDateCell(value) ? <span>{formatDateCell(value, property.config.includeTime)}</span> : null;
    case "person":
      return <PersonList ids={value as string[]} className={list} />;
    case "relation":
      return (
        <span className={list}>
          {(value as string[]).map((id) => (
            <RelationChip key={id} id={id} title={relatedPages?.[id]?.title ?? ""} icon={relatedPages?.[id]?.icon} />
          ))}
        </span>
      );
    case "url": {
      const href = hrefForUrl(String(value));
      return href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          onClick={(e) => e.stopPropagation()}
          className="truncate underline decoration-muted-foreground/40 underline-offset-2 hover:text-primary"
        >
          {String(value)}
        </a>
      ) : (
        <span className="truncate">{String(value)}</span>
      );
    }
    case "email":
      return (
        <a
          href={`mailto:${String(value)}`}
          onClick={(e) => e.stopPropagation()}
          className="truncate underline decoration-muted-foreground/40 underline-offset-2 hover:text-primary"
        >
          {String(value)}
        </a>
      );
    case "phone":
      return (
        <a href={`tel:${String(value)}`} onClick={(e) => e.stopPropagation()} className="truncate hover:text-primary">
          {String(value)}
        </a>
      );
    default:
      return <span className={cn(wrap ? "whitespace-pre-wrap break-words" : "truncate")}>{String(value)}</span>;
  }
}

function PersonList({ ids, className }: { ids: string[]; className: string }) {
  const { nameOf } = useWorkspaceMembers();
  return (
    <span className={className}>
      {ids.map((id) => (
        <PersonChip key={id} name={nameOf(id) ?? "Unknown user"} />
      ))}
    </span>
  );
}

/** Rollups are computed server-side; the target property only refines formatting. */
function RollupValue({ property, value, schema }: { property: DbProperty; value: unknown; schema?: DbProperty[] }) {
  const relation = schema?.find((p) => p.id === property.config.relationPropertyId);
  const { data: target } = useDatabase(relation?.config.databaseId);
  const targetProp = target?.properties.find((p) => p.id === property.config.targetPropertyId) ?? null;
  const { nameOf } = useWorkspaceMembers();
  const text = formatRollup(value, property.config.function, targetProp, { memberName: nameOf });
  if (!text) return null;
  return <span className="truncate tabular-nums text-muted-foreground">{text}</span>;
}
