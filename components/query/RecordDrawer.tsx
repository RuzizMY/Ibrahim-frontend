"use client";

// One right-panel view of ONE record — a SQL row or a Mongo document.
//
// The Elasticsearch Discover screen has had a document drawer since it shipped
// (`DocDetails` / `LogDocDrawer`); the SQL and Mongo grids had nothing, so a row
// wider than the viewport could only be read by scrolling sideways. This is the
// same idea generalised: field/value table, filter-for and filter-out straight
// from a value, raw JSON, and prev/next so reading one row does not mean closing
// the panel to open the row underneath.
//
// It is deliberately NOT an editor. The SQL grid already owns editing (cell
// double-click, EditRowPanel) and a second write path would be a second set of
// rules about what is dirty.

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  KeyRound,
  Link2,
  Minus,
  Pencil,
  Plus,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { newFilter, type FilterCond, type FilterOp } from "@/lib/query-filter";

/** One column/key of the record, in the order the grid shows it. */
export interface RecordFieldDef {
  name: string;
  /** Shown next to the name — a SQL type, or nothing for a schemaless document. */
  type?: string;
  isPrimaryKey?: boolean;
  isForeignKey?: boolean;
  /** Value cannot be filtered on or edited (Mongo `_id` in an update, say). */
  immutable?: boolean;
}

export type RecordValue = unknown;
export type RecordLike = Record<string, RecordValue>;

export interface RecordDrawerProps {
  /** Every record on the current page — prev/next walks this. */
  records: RecordLike[];
  /** Which one to open on. */
  index: number;
  fields: RecordFieldDef[];
  /** Chips above the field table: "public.users", "orders", an _id, … */
  meta?: Array<{ label: string; value: string; mono?: boolean }>;
  /** Absent = a read-only drawer (no filter buttons). */
  onAddFilter?: (filter: FilterCond) => void;
  /** Absent = the "Edit row" button is not offered. */
  onEdit?: (index: number) => void;
  /** Called as the reader pages through, so the grid can keep its highlight. */
  onIndexChange?: (index: number) => void;
  /** Label for the position readout — "row" (SQL) or "document" (Mongo). */
  noun?: string;
}

const str = (v: RecordValue): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
};

const isEmpty = (v: RecordValue) => v === null || v === undefined || v === "";

export function RecordDrawer({
  records,
  index: initialIndex,
  fields,
  meta,
  onAddFilter,
  onEdit,
  onIndexChange,
  noun = "row",
}: RecordDrawerProps) {
  // The right panel stores a ReactNode, so this component owns the cursor —
  // paging cannot come from the page's state without re-mounting the panel.
  const [index, setIndex] = useState(initialIndex);
  const [hideEmpty, setHideEmpty] = useState(false);

  const bounded = Math.min(Math.max(index, 0), Math.max(records.length - 1, 0));
  // Memoised so the empty-record fallback is not a fresh object each render —
  // it feeds the field-list memo below.
  const record = useMemo<RecordLike>(() => records[bounded] ?? {}, [records, bounded]);

  useEffect(() => {
    onIndexChange?.(bounded);
    // onIndexChange is a closure captured at open time; re-running on identity
    // changes would fire for a callback the reader never caused.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounded]);

  // A record may carry keys the derived column list missed (Mongo caps the grid
  // at 30 keys). The drawer is where you go to see everything, so append them.
  const entries = useMemo(() => {
    const defined = fields.map((f) => ({ field: f, value: record[f.name] }));
    const known = new Set(fields.map((f) => f.name));
    const extra = Object.keys(record)
      .filter((k) => !known.has(k) && !k.startsWith("_rowId"))
      .map((k) => ({ field: { name: k } as RecordFieldDef, value: record[k] }));
    const all = [...defined, ...extra];
    return hideEmpty ? all.filter((e) => !isEmpty(e.value)) : all;
  }, [fields, record, hideEmpty]);

  const filterFor = (name: string, value: RecordValue, op: FilterOp) => {
    if (!onAddFilter) return;
    if (isEmpty(value)) {
      onAddFilter({ ...newFilter(name, "is"), value: op === "eq" ? "NULL" : "NOT NULL" });
      return;
    }
    onAddFilter({ ...newFilter(name, op), value: str(value) });
  };

  return (
    <div className="flex h-full flex-col p-4">
      <div className="shrink-0 space-y-3">
        {meta && meta.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {meta.map((m) => (
              <span
                key={m.label}
                className="inline-flex h-6 max-w-full items-center gap-1 rounded-md border border-border bg-elev-2 px-2 text-[11px]"
                title={`${m.label}: ${m.value}`}
              >
                <span className="text-fg-subtle">{m.label}</span>
                <span className={cn("truncate text-foreground", m.mono !== false && "tabular-nums")}>{m.value}</span>
              </span>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="h-7 w-7"
            disabled={bounded <= 0}
            onClick={() => setIndex(bounded - 1)}
            title={`Previous ${noun}`}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <span className="text-[11px] tabular-nums text-fg-subtle">
            {records.length === 0 ? "—" : `${bounded + 1} of ${records.length}`}
          </span>
          <Button
            variant="outline"
            size="icon"
            className="h-7 w-7"
            disabled={bounded >= records.length - 1}
            onClick={() => setIndex(bounded + 1)}
            title={`Next ${noun}`}
          >
            <ChevronRight className="size-3.5" />
          </Button>

          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setHideEmpty((v) => !v)}
              title="Hide fields that are null or empty"
            >
              {hideEmpty ? "Show empty" : "Hide empty"}
            </Button>
            {onEdit && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={() => onEdit(bounded)}
              >
                <Pencil className="size-3.5 text-fg-subtle" />
                Edit
              </Button>
            )}
          </div>
        </div>
      </div>

      <Separator className="my-3 shrink-0 bg-border" />

      <Tabs defaultValue="fields" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="h-8 shrink-0 gap-1 bg-transparent p-0">
          <TabsTrigger value="fields" className="h-7 rounded-md px-2 text-xs text-fg-subtle hover:text-foreground data-active:bg-elev-3 data-active:text-foreground dark:data-active:border-transparent dark:data-active:bg-elev-3">
            Fields
          </TabsTrigger>
          <TabsTrigger value="json" className="h-7 rounded-md px-2 text-xs text-fg-subtle hover:text-foreground data-active:bg-elev-3 data-active:text-foreground dark:data-active:border-transparent dark:data-active:bg-elev-3">
            JSON
          </TabsTrigger>
        </TabsList>

        <TabsContent value="fields" className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {entries.length === 0 ? (
            <p className="text-xs text-fg-subtle">
              {hideEmpty ? "Every field on this record is empty." : "This record has no fields."}
            </p>
          ) : (
            <div className="divide-y divide-border rounded-md border border-border">
              {entries.map(({ field, value }) => (
                <FieldRow
                  key={field.name}
                  field={field}
                  value={value}
                  onFilter={onAddFilter && !field.immutable ? filterFor : undefined}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="json" className="mt-3 min-h-0 flex-1 overflow-y-auto rounded-md border border-border bg-elev-2 p-2">
          <JsonViewer data={record} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function FieldRow({
  field,
  value,
  onFilter,
}: {
  field: RecordFieldDef;
  value: RecordValue;
  onFilter?: (name: string, value: RecordValue, op: FilterOp) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const text = str(value);
  const long = text.length > 160;

  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };

  return (
    <div className="group grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-2 px-2 py-1.5 transition-colors hover:bg-elev-3">
      <div className="flex min-w-0 items-start gap-1">
        {field.isPrimaryKey && <KeyRound className="mt-0.5 h-3 w-3 shrink-0 text-warn" />}
        {field.isForeignKey && !field.isPrimaryKey && (
          <Link2 className="mt-0.5 h-3 w-3 shrink-0 text-info" />
        )}
        <span className="truncate tabular-nums text-[11px] text-fg-subtle" title={field.name}>
          {field.name}
        </span>
        {field.type && (
          <span className="inline-flex h-4 shrink-0 items-center rounded border border-border bg-elev-2 px-1 tabular-nums text-[10px] text-fg-subtle">
            {field.type}
          </span>
        )}
      </div>

      <div className="min-w-0">
        <div className="flex items-start gap-1">
          <button
            type="button"
            onClick={() => long && setExpanded((v) => !v)}
            className={cn(
              "min-w-0 flex-1 text-left tabular-nums text-xs text-foreground break-words",
              !expanded && "line-clamp-3",
              isEmpty(value) && "italic text-fg-subtle/70",
              long && "cursor-pointer hover:text-primary",
            )}
            title={long ? (expanded ? "Collapse" : "Expand") : undefined}
          >
            {isEmpty(value) ? (value === "" ? "(empty)" : "NULL") : text}
          </button>

          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            {onFilter && (
              <>
                <button
                  type="button"
                  className="rounded p-0.5 text-fg-subtle hover:text-foreground"
                  title={`Filter for ${field.name}`}
                  onClick={() => onFilter(field.name, value, "eq")}
                >
                  <Plus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  className="rounded p-0.5 text-fg-subtle hover:text-error"
                  title={`Filter out ${field.name}`}
                  onClick={() => onFilter(field.name, value, "neq")}
                >
                  <Minus className="h-3 w-3" />
                </button>
              </>
            )}
            <button
              type="button"
              className="rounded p-0.5 text-fg-subtle hover:text-foreground"
              title="Copy value"
              onClick={copy}
            >
              {copied ? <Check className="h-3 w-3 text-ok" /> : <Copy className="h-3 w-3" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
