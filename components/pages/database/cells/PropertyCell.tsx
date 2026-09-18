"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import type { DbDateCell, DbProperty, DbRelatedPage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { isDateCell, parseNumberInput } from "@/lib/page-database/format";
import { Popover } from "../ui/Popover";
import { CellValue } from "./CellValue";
import { DateEditor } from "./DateEditor";
import { OptionPicker } from "./OptionPicker";
import { PersonPicker } from "./PersonPicker";
import { RelationPicker } from "./RelationPicker";

const INLINE_TYPES = new Set(["text", "url", "email", "phone", "number"]);
const INPUT_TYPE: Record<string, string> = { url: "url", email: "email", phone: "tel", number: "text" };

const asIds = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * One editable cell. Text-like types edit in place (Enter/blur commits,
 * Escape cancels); checkboxes toggle; everything else opens a picker popover
 * anchored to the cell. The resting cell is a div with role="button" rather
 * than a <button> because values can contain links (URLs, relations).
 */
export function PropertyCell({
  databaseId,
  property,
  schema,
  value,
  relatedPages,
  editable,
  onChange,
  variant = "table",
  className,
}: {
  databaseId: string;
  property: DbProperty;
  schema: DbProperty[];
  value: unknown;
  relatedPages?: Record<string, DbRelatedPage>;
  editable: boolean;
  onChange: (value: unknown) => void;
  variant?: "table" | "panel";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const readOnly = !editable || property.type === "rollup";

  const shell = cn(
    "flex min-h-8 w-full min-w-0 items-center rounded-sm px-2 text-left text-sm outline-none",
    variant === "table" ? "h-full" : "py-1",
    !readOnly && "cursor-pointer hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50",
    className,
  );
  const empty = variant === "panel" && !readOnly ? <span className="text-muted-foreground/70">Empty</span> : null;
  const rendered = (
    <CellValue property={property} value={value} schema={schema} relatedPages={relatedPages} wrap={variant === "panel"} />
  );

  if (readOnly) {
    return (
      <div className={shell} aria-label={property.name}>
        {rendered}
      </div>
    );
  }

  if (property.type === "checkbox") {
    return (
      <div className={shell}>
        <button
          type="button"
          role="checkbox"
          aria-checked={value === true}
          aria-label={property.name}
          onClick={() => onChange(!(value === true))}
          className="rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {rendered}
        </button>
      </div>
    );
  }

  if (INLINE_TYPES.has(property.type)) {
    if (draft !== null) {
      const commit = () => {
        const text = draft;
        setDraft(null);
        if (property.type === "number") {
          const n = parseNumberInput(text);
          if (Number.isNaN(n)) return; // not a number: keep the old value rather than clear it
          if (n !== value) onChange(n);
        } else if (text !== (value ?? "")) {
          onChange(text === "" ? null : text);
        }
      };
      return (
        <input
          autoFocus
          type={INPUT_TYPE[property.type] ?? "text"}
          inputMode={property.type === "number" ? "decimal" : undefined}
          aria-label={property.name}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setDraft(null);
          }}
          className={cn(
            "min-h-8 w-full rounded-sm bg-background px-2 text-sm outline-none ring-2 ring-ring/60",
            variant === "table" && "h-full",
            property.type === "number" && "text-right tabular-nums",
          )}
        />
      );
    }
    const start = () => setDraft(value === null || value === undefined ? "" : String(value));
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={`Edit ${property.name}`}
        className={cn(shell, property.type === "number" && variant === "table" && "justify-end")}
        onClick={start}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === "F2") {
            e.preventDefault();
            start();
          }
        }}
      >
        {value === null || value === undefined || value === "" ? empty : rendered}
      </div>
    );
  }

  const editor = (() => {
    switch (property.type) {
      case "select":
      case "status":
      case "multiSelect": {
        const multi = property.type === "multiSelect";
        return (
          <OptionPicker
            databaseId={databaseId}
            property={property}
            multi={multi}
            allowCreate
            value={multi ? asIds(value) : typeof value === "string" ? [value] : []}
            onChange={(ids) => {
              onChange(multi ? (ids.length ? ids : null) : (ids[0] ?? null));
              if (!multi) setOpen(false);
            }}
          />
        );
      }
      case "person":
        return <PersonPicker multi value={asIds(value)} onChange={(ids) => onChange(ids.length ? ids : null)} />;
      case "relation":
        return (
          <RelationPicker
            multi
            targetDatabaseId={property.config.databaseId}
            value={asIds(value)}
            relatedPages={relatedPages}
            onChange={(ids) => onChange(ids.length ? ids : null)}
          />
        );
      case "date":
        return (
          <DateEditor
            value={isDateCell(value) ? value : null}
            includeTime={Boolean(property.config.includeTime)}
            onChange={(cell: DbDateCell | null) => onChange(cell)}
            onDone={() => setOpen(false)}
          />
        );
      default:
        return null;
    }
  })();

  const isEmpty = value === null || value === undefined || (Array.isArray(value) && value.length === 0);
  return (
    <>
      <div
        ref={anchorRef}
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Edit ${property.name}`}
        className={shell}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {isEmpty ? empty : rendered}
      </div>
      {open && (
        <Popover open={open} onOpenChange={setOpen} anchor={anchorRef} className={property.type === "date" ? "w-64" : "w-72"}>
          {editor}
        </Popover>
      )}
    </>
  );
}
