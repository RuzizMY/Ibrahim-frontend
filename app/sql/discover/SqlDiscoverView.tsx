"use client";

import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronRight,
  ChevronLeft,
  Database,
  KeyRound,
  Link2,
  Plus,
  Trash2,
  RotateCcw,
  RefreshCw,
  Search,
  Copy,
  Eye,
  Play,
  X,
  AlertTriangle,
  MoreVertical,
  Edit,
  Expand,
  Check,
  FileCode2,
  Loader2,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useLayoutStore } from "@/lib/store";
import { api, isApiError, type SqlStatement } from "@/lib/api";
import { toast } from "@/components/api/toast";
import { FilterBar } from "@/components/query/FilterBar";
import { ResultGrid, type GridColumn } from "@/components/query/ResultGrid";
import { DiscoverToolbar, ToolbarTitle, ToolbarDivider, ToolbarSpacer, ToolbarCount } from "@/components/query/DiscoverToolbar";
import { ResultExportButtons } from "@/components/query/ResultExportButtons";
import type { ResultSet } from "@/lib/sheet-export";
import { useQueryFilters } from "@/hooks/useQueryFilters";
import {
  quoteIdent,
  toSqlOrderBy,
  toSqlWhere,
  type AppliedQuery,
  type FieldDef,
  type FieldType,
  type FilterCond,
} from "@/lib/query-filter";
import { RecordDrawer, type RecordFieldDef } from "@/components/query/RecordDrawer";
import {
  CellExpandButton,
  ValueEditorDialog,
  binaryPreview,
  decodeBufferJson,
  isExpandableText,
  isJsonColumnType,
  looksLikeJson,
  toMutateValue,
} from "@/components/query/ValueEditor";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// ══════════════════════════════════════════════════════════════════
// TYPES
// ══════════════════════════════════════════════════════════════════

type SqlType =
  | "int4"
  | "int8"
  | "varchar"
  | "text"
  | "bool"
  | "timestamp"
  | "uuid"
  | "jsonb"
  | "decimal";

const SQL_TYPES: SqlType[] = [
  "int4", "int8", "varchar", "text", "bool",
  "timestamp", "uuid", "jsonb", "decimal",
];

const PAGE_SIZES = [10, 25, 50, 100, 200, 500];

/** Map a SQL column type onto the neutral FieldType the filter compilers use. */
function toFieldType(t: SqlType): FieldType {
  if (t === "int4" || t === "int8" || t === "decimal") return "number";
  if (t === "bool") return "bool";
  if (t === "timestamp") return "date";
  if (t === "jsonb") return "json";
  return "string";
}

const toFieldDefs = (columns: ColumnDef[]): FieldDef[] =>
  columns.map((c) => ({ name: c.name, type: toFieldType(c.type) }));

interface ColumnDef {
  name: string;
  type: SqlType;
  nullable: boolean;
  defaultValue: string | null;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  references?: { table: string; column: string };
  isUnique: boolean;
}

type CellValue = string | number | boolean | null;

interface TableRow {
  _rowId: string;
  [key: string]: CellValue;
}

interface DirtyRow {
  type: "insert" | "update" | "delete";
  original: TableRow;
  current: TableRow;
  changedCells: string[];
}

interface TableDef {
  name: string;
  schema: string;
  columns: ColumnDef[];
  rows: TableRow[];
}

interface SchemaGroup {
  name: string;
  tables: TableDef[];
}

interface ContextMenuState {
  type: "row" | "table";
  x: number;
  y: number;
  rowId?: string;
  tableName?: string;
  tableSchema?: string;
}

interface ColEditorState {
  colName: string;
  x: number;
  y: number;
}

// ══════════════════════════════════════════════════════════════════
// LIVE DATA PARSING (introspection + query results, shapes vary)
// ══════════════════════════════════════════════════════════════════

let _seq = 0;
function nextId() { return `r${++_seq}`; }

function firstStr(...vals: unknown[]): string {
  for (const v of vals) if (typeof v === "string" && v !== "") return v;
  for (const v of vals) if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

function firstBool(...vals: unknown[]): boolean | undefined {
  for (const v of vals) {
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (v === "YES" || v === "yes" || v === "true") return true;
    if (v === "NO" || v === "no" || v === "false") return false;
  }
  return undefined;
}

function mapType(raw: string): SqlType {
  const t = raw.toLowerCase();
  if (!t) return "text";
  if (t.includes("bool")) return "bool";
  if (t.includes("uuid")) return "uuid";
  if (t.includes("json")) return "jsonb";
  if (t.includes("bigint") || t === "int8") return "int8";
  if (t.includes("serial") || t.includes("int")) return "int4";
  if (t.includes("numeric") || t.includes("decimal") || t.includes("real") ||
      t.includes("double") || t.includes("float") || t.includes("money")) return "decimal";
  if (t.includes("timestamp") || t.includes("date") || t.includes("time")) return "timestamp";
  if (t.includes("varchar") || t.includes("char")) return "varchar";
  return "text";
}

function inferType(v: unknown): SqlType {
  if (typeof v === "boolean") return "bool";
  if (typeof v === "number") return Number.isInteger(v) ? "int4" : "decimal";
  return "varchar";
}

function coerceCell(v: unknown): CellValue {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  try { return JSON.stringify(v); } catch { return String(v); }
}

function parseRef(v: unknown): { table: string; column: string } | undefined {
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const table = firstStr(o.table, o.referencedTable, o.foreignTable, o.refTable);
    const column = firstStr(o.column, o.referencedColumn, o.foreignColumn, o.refColumn);
    if (table) return { table, column };
  }
  return undefined;
}

function baseCol(name: string): ColumnDef {
  return { name, type: "text", nullable: true, defaultValue: null, isPrimaryKey: false, isForeignKey: false, isUnique: false };
}

/** Parse a table description (shape varies) into ColumnDef[]. Best-effort. */
function parseColumns(desc: unknown): ColumnDef[] {
  let arr: unknown[] = [];
  if (Array.isArray(desc)) arr = desc;
  else if (desc && typeof desc === "object") {
    const o = desc as Record<string, unknown>;
    const c = o.columns ?? o.fields ?? o.schema ?? o.cols;
    if (Array.isArray(c)) arr = c;
  }
  return arr
    .map((it): ColumnDef | null => {
      if (typeof it === "string") return baseCol(it);
      if (it && typeof it === "object") {
        const o = it as Record<string, unknown>;
        const name = firstStr(o.name, o.column, o.field, o.columnName, o.column_name);
        if (!name) return null;
        const rawDefault = o.default ?? o.defaultValue ?? o.column_default;
        const ref = parseRef(o.references ?? o.ref ?? o.foreignKey);
        return {
          name,
          type: mapType(firstStr(o.type, o.dataType, o.data_type, o.udtName, o.udt_name)),
          nullable: firstBool(o.nullable, o.is_nullable, o.isNullable) ?? true,
          defaultValue: rawDefault === null || rawDefault === undefined ? null : String(rawDefault),
          isPrimaryKey: firstBool(o.isPrimaryKey, o.primaryKey, o.pk, o.is_primary_key) ?? false,
          isForeignKey: (firstBool(o.isForeignKey, o.foreignKey, o.fk) ?? false) || !!ref,
          isUnique: firstBool(o.isUnique, o.unique) ?? false,
          references: ref,
        };
      }
      return null;
    })
    .filter((c): c is ColumnDef => c !== null);
}

/** Normalize the /sql/schemas payload into SchemaGroup[] (table stubs, columns lazy). */
function buildSchemaGroups(items: unknown[]): SchemaGroup[] {
  return items
    .map((it): SchemaGroup | null => {
      if (typeof it === "string") return { name: it, tables: [] };
      if (it && typeof it === "object") {
        const o = it as Record<string, unknown>;
        const name = firstStr(o.name, o.schema, o.database);
        if (!name) return null;
        const tablesRaw = Array.isArray(o.tables) ? o.tables : [];
        const tables = tablesRaw
          .map((t): TableDef | null => {
            if (typeof t === "string") return { name: t, schema: name, columns: [], rows: [] };
            if (t && typeof t === "object") {
              const to = t as Record<string, unknown>;
              const tname = firstStr(to.name, to.table);
              if (!tname) return null;
              const columns = to.columns !== undefined ? parseColumns(to) : [];
              return { name: tname, schema: name, columns, rows: [] };
            }
            return null;
          })
          .filter((t): t is TableDef => t !== null);
        return { name, tables };
      }
      return null;
    })
    .filter((s): s is SchemaGroup => s !== null && s.name !== "");
}

/** Narrow an execute() response into rows + ordered field names. */
function parseResult(res: unknown): { rows: unknown[]; fields: string[] } {
  const o = (res && typeof res === "object" && !Array.isArray(res) ? res : {}) as Record<string, unknown>;
  const fieldsRaw = o.fields ?? o.columns ?? o.cols ?? o.schema;
  let fields: string[] = [];
  if (Array.isArray(fieldsRaw)) {
    fields = fieldsRaw
      .map((f) => {
        if (typeof f === "string") return f;
        if (f && typeof f === "object") {
          const fo = f as Record<string, unknown>;
          return firstStr(fo.name, fo.column, fo.field, fo.columnName);
        }
        return "";
      })
      .filter(Boolean);
  }
  let rowsRaw: unknown = o.rows ?? o.data ?? o.results ?? o.records;
  if (!Array.isArray(rowsRaw)) rowsRaw = Array.isArray(res) ? res : [];
  return { rows: rowsRaw as unknown[], fields };
}

function toTableRow(raw: unknown, fields: string[]): TableRow {
  const obj: Record<string, unknown> = Array.isArray(raw)
    ? Object.fromEntries(fields.map((f, i) => [f, raw[i]]))
    : (raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {});
  const out: TableRow = { _rowId: nextId() };
  for (const [k, v] of Object.entries(obj)) out[k] = coerceCell(v);
  return out;
}

/** Derive ColumnDef[] from result fields/rows when introspection gave nothing. */
function deriveColumns(rows: unknown[], fields: string[]): ColumnDef[] {
  let names = fields;
  if (names.length === 0 && rows.length > 0 && rows[0] && typeof rows[0] === "object" && !Array.isArray(rows[0])) {
    names = Object.keys(rows[0] as Record<string, unknown>);
  }
  const sampleObj = (r: unknown, i: number): unknown => {
    if (Array.isArray(r)) return r[i];
    if (r && typeof r === "object") return (r as Record<string, unknown>)[names[i]];
    return undefined;
  };
  return names.map((n, i) => {
    let sample: unknown = null;
    for (const r of rows) { const s = sampleObj(r, i); if (s !== null && s !== undefined) { sample = s; break; } }
    return {
      name: n,
      type: inferType(sample),
      nullable: true,
      defaultValue: null,
      // First column is a best-effort primary-key fallback for WHERE clauses.
      isPrimaryKey: i === 0,
      isForeignKey: false,
      isUnique: i === 0,
    };
  });
}

function resolvePk(columns: ColumnDef[]): string | undefined {
  return columns.find((c) => c.isPrimaryKey)?.name ?? columns[0]?.name;
}

// ══════════════════════════════════════════════════════════════════
// SQL GENERATOR
// ══════════════════════════════════════════════════════════════════

function sqlVal(v: CellValue): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "string") return `'${v.replace(/'/g, "''")}'`;
  return String(v);
}

function generateSQL(tableName: string, schema: string, dirtyRows: DirtyRow[], columns: ColumnDef[], sourceType?: string | null): string {
  const q  = (n: string) => quoteIdent(n, sourceType);
  const fq = `${q(schema)}.${q(tableName)}`;
  const pk = columns.find((c) => c.isPrimaryKey)?.name ?? "id";
  return dirtyRows.map((d) => {
    if (d.type === "insert") {
      const cols = columns.filter((c) => !c.isPrimaryKey);
      const names = cols.map((c) => q(c.name)).join(", ");
      const vals  = cols.map((c) => sqlVal(d.current[c.name])).join(", ");
      return `INSERT INTO ${fq} (${names})\nVALUES (${vals});`;
    }
    if (d.type === "update") {
      const sets = d.changedCells.map((col) => `  ${q(col)} = ${sqlVal(d.current[col])}`).join(",\n");
      return `UPDATE ${fq}\n  SET\n${sets}\n  WHERE ${q(pk)} = ${sqlVal(d.original[pk])};`;
    }
    return `DELETE FROM ${fq}\n  WHERE ${q(pk)} = ${sqlVal(d.original[pk])};`;
  }).join("\n\n");
}

// ══════════════════════════════════════════════════════════════════
// SQL SYNTAX HIGHLIGHT
// ══════════════════════════════════════════════════════════════════

function SQLHighlight({ sql }: { sql: string }) {
  type Tok = { text: string; cls: string };
  const tokens: Tok[] = [];
  const pattern = /('(?:[^']|'')*')|("(?:[^"])*")|(\b(?:INSERT|INTO|VALUES|UPDATE|SET|WHERE|DELETE|FROM|AND|OR|NOT|NULL)\b)|(\b\d+(?:\.\d+)?\b)|([\s\S])/g;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(sql)) !== null) {
    if      (m[1]) tokens.push({ text: m[1], cls: "text-ok" });
    else if (m[2]) tokens.push({ text: m[2], cls: "text-foreground" });
    else if (m[3]) tokens.push({ text: m[3], cls: "text-primary" });
    else if (m[4]) tokens.push({ text: m[4], cls: "text-foreground" });
    else           tokens.push({ text: m[5], cls: "" });
  }
  return <>{tokens.map((t, i) => <span key={i} className={t.cls}>{t.text}</span>)}</>;
}

// ══════════════════════════════════════════════════════════════════
// STRUCTURE TAB
// ══════════════════════════════════════════════════════════════════

function StructureTab({ table, onDropColumn }: { table: TableDef; onDropColumn: (col: string) => void }) {
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-3 h-9 border-b border-border/40 bg-card shrink-0">
        <span className="text-xs font-medium text-muted-foreground">{table.columns.length} columns</span>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1.5">
          <Plus className="h-3.5 w-3.5" /> Add Column
        </Button>
      </div>
      <ScrollArea className="flex-1">
        <table className="w-full text-xs border-collapse">
          <thead className="sticky top-0 z-10">
            <tr className="bg-card border-b border-border/40">
              <th className="text-center px-3 py-2 font-medium text-muted-foreground w-8">#</th>
              <th className="text-left px-3 py-2 font-medium text-muted-foreground min-w-[120px]">Column</th>
              <th className="text-left px-3 py-2 font-medium text-muted-foreground min-w-[80px]">Type</th>
              <th className="text-left px-3 py-2 font-medium text-muted-foreground">Nullable</th>
              <th className="text-left px-3 py-2 font-medium text-muted-foreground min-w-[120px]">Default</th>
              <th className="text-left px-3 py-2 font-medium text-muted-foreground min-w-[140px]">Constraints</th>
              <th className="text-left px-3 py-2 font-medium text-muted-foreground min-w-[160px]">References</th>
              <th className="w-8 px-2"></th>
            </tr>
          </thead>
          <tbody>
            {table.columns.map((col, i) => (
              <tr key={col.name} className="border-b border-border/30 hover:bg-muted/20">
                <td className="px-3 py-2 text-muted-foreground text-center tabular-nums">{i + 1}</td>
                <td className="px-3 py-2 font-medium">
                  <div className="flex items-center gap-1.5">
                    {col.isPrimaryKey && <KeyRound className="h-3 w-3 text-warn shrink-0" />}
                    {col.isForeignKey && !col.isPrimaryKey && <Link2 className="h-3 w-3 text-fg-subtle shrink-0" />}
                    {col.name}
                  </div>
                </td>
                <td className="px-3 py-2 text-muted-foreground">{col.type}</td>
                <td className="px-3 py-2">
                  {col.nullable ? <span className="text-muted-foreground/50">YES</span> : <span className="text-error">NO</span>}
                </td>
                <td className="px-3 py-2 text-muted-foreground">
                  {col.defaultValue ?? <span className="italic opacity-30">NULL</span>}
                </td>
                <td className="px-3 py-2">
                  <div className="flex gap-1 flex-wrap">
                    {col.isPrimaryKey && <Badge variant="outline" className="text-[11px] border-border-strong text-foreground h-4 px-1">PK</Badge>}
                    {col.isForeignKey  && <Badge variant="outline" className="text-[11px] border-border text-muted-foreground h-4 px-1">FK</Badge>}
                    {col.isUnique && !col.isPrimaryKey && <Badge variant="outline" className="text-[11px] border-border text-muted-foreground h-4 px-1">UQ</Badge>}
                    {!col.nullable     && <Badge variant="outline" className="text-[11px] border-border text-fg-subtle h-4 px-1">NN</Badge>}
                  </div>
                </td>
                <td className="px-3 py-2 text-muted-foreground/60 text-[11px]">
                  {col.references ? `${col.references.table}(${col.references.column})` : ""}
                </td>
                <td className="px-2 py-2">
                  <button
                    className="text-muted-foreground/20 hover:text-error transition-colors"
                    onClick={() => onDropColumn(col.name)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollArea>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// EDIT ROW PANEL
// ══════════════════════════════════════════════════════════════════

/**
 * One field of the row panel.
 *
 * The panel is 320px wide, so a single-line `<Input>` shows less of a value
 * than the grid cell it was opened from — the opposite of what opening a panel
 * is for. A column that holds prose gets a textarea, a binary column gets a
 * decoded read-only preview, and the full editor is a LABELLED button in the
 * field's own header rather than an icon revealed on hover: a 5px target at the
 * clipped end of a full input is not something anybody finds.
 */
function FieldEditor({ col, value, onChange, onExpand }: {
  col: ColumnDef;
  value: string;
  onChange: (next: string) => void;
  onExpand: () => void;
}) {
  const binary = decodeBufferJson(value);
  const multiline =
    binary !== null ||
    value.includes("\n") ||
    value.length > 64 ||
    looksLikeJson(value) ||
    isJsonColumnType(col.type) ||
    /text|char|xml/i.test(col.type);
  const canExpand = !col.isPrimaryKey && (binary !== null || value.length > 0 || multiline);

  return (
    <div>
      <label className="text-xs text-muted-foreground flex items-center gap-1.5 mb-1">
        {col.isPrimaryKey && <KeyRound className="h-3 w-3 text-warn" />}
        {col.isForeignKey && !col.isPrimaryKey && <Link2 className="h-3 w-3 text-fg-subtle" />}
        <span>{col.name}</span>
        <span className="text-muted-foreground/40 text-[11px]">{col.type}</span>
        {!col.nullable && <span className="text-error text-[11px] font-bold">NN</span>}
        <span className="flex-1" />
        {binary && <span className="text-fg-subtle text-[11px]">{binary.bytes} bytes</span>}
        {canExpand && (
          <button
            type="button"
            onClick={onExpand}
            className="flex items-center gap-1 text-[11px] text-fg-subtle hover:text-foreground"
          >
            <Expand className="h-3 w-3" />
            {binary ? (binary.encoding === "hex" ? "View" : "Edit") : "Expand"}
          </button>
        )}
      </label>
      {binary ? (
        // Shown decoded; edits go through the full editor, which writes the
        // text back as bytes rather than as the `{"type":"Buffer"…}` string.
        <div className="rounded-md border border-border bg-elev-2 px-2 py-1.5 font-mono text-[11px] text-muted-foreground line-clamp-3 break-all">
          {binary.text.slice(0, 200) || "(empty)"}
        </div>
      ) : multiline ? (
        <Textarea
          className="min-h-16 text-xs font-mono leading-relaxed"
          rows={3}
          placeholder={col.isPrimaryKey ? "(auto)" : (col.defaultValue ?? "NULL")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={col.isPrimaryKey}
          spellCheck={false}
        />
      ) : (
        <Input
          className="h-8 text-xs"
          placeholder={col.isPrimaryKey ? "(auto)" : (col.defaultValue ?? "NULL")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={col.isPrimaryKey}
        />
      )}
    </div>
  );
}

function EditRowPanel({ row, columns, onSave, onClose }: {
  row: TableRow;
  columns: ColumnDef[];
  onSave: (updates: Record<string, CellValue>) => void;
  onClose: () => void;
}) {
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const c of columns) {
      const v = row[c.name];
      init[c.name] = v === null || v === undefined ? "" : String(v);
    }
    return init;
  });
  // Which field is open in the full-size editor. A w-80 right panel is even
  // narrower than the grid cell, so the panel needs the escape hatch more.
  const [expanded, setExpanded] = useState<ColumnDef | null>(null);

  const save = () => {
    const out: Record<string, CellValue> = {};
    for (const c of columns) {
      const raw = vals[c.name];
      if (raw === "") {
        out[c.name] = null;
      } else if (c.type === "int4" || c.type === "int8") {
        const n = parseInt(raw);
        out[c.name] = isNaN(n) ? raw : n;
      } else if (c.type === "decimal") {
        const n = parseFloat(raw);
        out[c.name] = isNaN(n) ? raw : n;
      } else {
        out[c.name] = raw;
      }
    }
    onSave(out);
  };

  return (
    <div className="flex flex-col h-full">
      <ScrollArea className="flex-1 p-4">
        <div className="space-y-3">
          {columns.map((col) => (
            <FieldEditor
              key={col.name}
              col={col}
              value={vals[col.name]}
              onChange={(next) => setVals((p) => ({ ...p, [col.name]: next }))}
              onExpand={() => setExpanded(col)}
            />
          ))}
        </div>
      </ScrollArea>
      <div className="p-4 border-t border-border/40 flex gap-2 shrink-0">
        <Button variant="outline" size="sm" className="flex-1 h-8 text-xs" onClick={onClose}>Cancel</Button>
        <Button size="sm" className="flex-1 h-8 text-xs gap-1.5" onClick={save}>
          <Check className="h-3.5 w-3.5" /> Save
        </Button>
      </div>

      {/* Edits the draft, not the row: the panel's own Save is still what
          writes, so expanding a field never sneaks past the confirm. */}
      {expanded && (
        <ValueEditorDialog
          open
          field={expanded.name}
          columnType={expanded.type}
          context="Editing the row draft — Save on the panel still applies it"
          initial={vals[expanded.name] ?? ""}
          onSetNull={() => {
            setVals((p) => ({ ...p, [expanded.name]: "" }));
            setExpanded(null);
          }}
          onSave={(text) => {
            setVals((p) => ({ ...p, [expanded.name]: text }));
            setExpanded(null);
          }}
          onClose={() => setExpanded(null)}
        />
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
// ONE TAB
// ══════════════════════════════════════════════════════════════════

/**
 * One SQL Discover tab. Source + `schema.table` arrive as props, so several
 * instances stay mounted at once — each keeps its own rows, paging, filters
 * and (importantly) its own uncommitted dirty rows.
 */
export function SqlDiscoverView({
  sourceId,
  sourceType,
  target,
  onDropped,
}: {
  sourceId: string;
  sourceType: string;
  /** `schema.table` */
  target: string;
  /** Called after a successful DROP TABLE so the host can close this tab. */
  onDropped?: () => void;
}) {
  // Selector-scoped on purpose: destructuring the whole store subscribes this
  // view to every panel change, so opening the drawer would re-render it.
  const setRightPanel = useLayoutStore((s) => s.setRightPanel);
  const closeRightPanel = useLayoutStore((s) => s.closeRightPanel);

  const [targetSchema, targetName] = useMemo(() => {
    const dot = target.indexOf(".");
    return dot === -1 ? ["public", target] : [target.slice(0, dot), target.slice(dot + 1)];
  }, [target]);

  const [schemas,         setSchemas        ] = useState<SchemaGroup[]>([]);
  const [activeTable,     setActiveTable    ] = useState<TableDef | null>(null);
  const [activeTab,       setActiveTab      ] = useState<"data" | "structure">("data");
  const [rows,            setRows           ] = useState<TableRow[]>([]);
  const [tableLoading,    setTableLoading   ] = useState(false);
  const [tableError,      setTableError     ] = useState<string | null>(null);
  const [dirty,           setDirty          ] = useState<Map<string, DirtyRow>>(new Map());
  const [selectedRows,    setSelectedRows   ] = useState<Set<string>>(new Set());
  const [editingCell,     setEditingCell    ] = useState<{ rowId: string; colName: string } | null>(null);
  const [editValue,       setEditValue      ] = useState("");
  // The cell open in the full-size editor. Separate from `editingCell`: the
  // dialog can be opened straight off a cell nobody is inline-editing, and the
  // inline editor stays mounted underneath so cancelling returns to it.
  const [expandedCell,    setExpandedCell   ] = useState<{ rowId: string; colName: string; text: string } | null>(null);
  const [filter,          setFilter         ] = useState("");
  const [ctxMenu,         setCtxMenu        ] = useState<ContextMenuState | null>(null);
  const [colEditor,       setColEditor      ] = useState<ColEditorState | null>(null);
  const [colEditorData,   setColEditorData  ] = useState<Partial<ColumnDef>>({});
  const [previewOpen,     setPreviewOpen    ] = useState(false);
  const [dropTarget,      setDropTarget     ] = useState<{ name: string; schema: string } | null>(null);
  const [dropConfirm,     setDropConfirm    ] = useState("");
  const [applying,        setApplying       ] = useState(false);
  const [pageLimit,       setPageLimit      ] = useState(10);
  const [pageOffset,      setPageOffset     ] = useState(0);
  const [hasMore,         setHasMore        ] = useState(false);
  const [openRowId,       setOpenRowId      ] = useState<string | null>(null);
  // Pushing the drawer is a state-diff effect, so re-expanding the row that is
  // already the cursor changes nothing and a drawer somebody closed would never
  // come back — fatal on a one-row result, where there is no other row to
  // bounce off. This counter makes every expand click a distinct edit.
  const [expandNonce,     setExpandNonce    ] = useState(0);
  const openRow = (rowId: string) => { setOpenRowId(rowId); setExpandNonce((n) => n + 1); };

  // Applied column filters + sort are mirrored to a ref so pagination/refresh
  // re-runs keep the same WHERE / ORDER BY without re-creating loadTable.
  const appliedRef = useRef<AppliedQuery>({ filters: [], sorts: [] });

  const cellRef = useRef<HTMLInputElement>(null);
  // This view loads exactly one table (its tab's target) — guards the effect
  // from re-firing when the schema payload resolves again.
  const loadedRef = useRef(false);

  // ── Schema introspection (shared cache across tabs on the same source) ──
  const schemasQuery = useQuery({
    queryKey: ["sql-schemas", sourceId],
    queryFn: () => api.dataSources.sqlSchemas(sourceId),
  });

  useEffect(() => {
    if (schemasQuery.data) setSchemas(buildSchemaGroups(schemasQuery.data.items));
  }, [schemasQuery.data]);

  const isNew       = (id: string) => dirty.get(id)?.type === "insert";
  const isDeleted   = (id: string) => dirty.get(id)?.type === "delete";
  const isDirtyCell = (id: string, col: string) => {
    const d = dirty.get(id);
    return d?.type === "update" && d.changedCells.includes(col);
  };

  // ── Load a table: columns (lazy introspection) + rows (live query) ──
  // `keep` is the topbar refresh: re-read the same page in place — the rows on
  // screen, the tab, the text filter and an open drawer all stay.
  const loadTable = useCallback(async (t: TableDef, opts?: { limit?: number; offset?: number; keep?: boolean }): Promise<boolean> => {
    // Fixed integer inputs (dropdown values / computed offsets) — safe to inline into SQL.
    const limit  = Math.max(1, Math.floor(opts?.limit  ?? pageLimit));
    const offset = Math.max(0, Math.floor(opts?.offset ?? pageOffset));
    const keep = opts?.keep ?? false;
    if (!keep) {
      setActiveTable(t);
      setRows([]);
      setDirty(new Map());
      setSelectedRows(new Set());
      setEditingCell(null);
      setFilter("");
      setActiveTab("data");
      setTableLoading(true);
      closeRightPanel();
    }
    setTableError(null);
    setPageLimit(limit);
    setPageOffset(offset);
    try {
      let columns = t.columns;
      if (columns.length === 0) {
        try {
          const desc = await api.dataSources.sqlTable(sourceId, t.schema, t.name);
          columns = parseColumns(desc);
        } catch { /* fall back to deriving from result fields */ }
      }
      // Fetch one extra row to detect whether a next page exists, without a COUNT(*).
      const rel = `${quoteIdent(t.schema, sourceType)}.${quoteIdent(t.name, sourceType)}`;
      const where = toSqlWhere(appliedRef.current.filters, toFieldDefs(columns), sourceType);
      const order = toSqlOrderBy(appliedRef.current.sorts, sourceType);
      const res = await api.query.sql.execute(sourceId, {
        query: `SELECT * FROM ${rel}${where}${order} LIMIT ${limit + 1} OFFSET ${offset}`,
      });
      const { rows: rawRows, fields } = parseResult(res);
      const more     = rawRows.length > limit;
      const pageRows = more ? rawRows.slice(0, limit) : rawRows;
      setHasMore(more);
      if (columns.length === 0) columns = deriveColumns(pageRows, fields);
      const tableRows = pageRows.map((r) => toTableRow(r, fields));
      const loaded: TableDef = { ...t, columns, rows: tableRows };
      setActiveTable(loaded);
      setRows(tableRows);
      setSchemas((prev) =>
        prev.map((s) =>
          s.name === t.schema
            ? { ...s, tables: s.tables.map((x) => (x.name === t.name ? loaded : x)) }
            : s
        )
      );
      return true;
    } catch (e) {
      const msg = isApiError(e) ? e.message : "Failed to load table";
      setTableError(msg);
      toast.error(msg);
      return false;
    } finally {
      setTableLoading(false);
    }
  }, [sourceId, sourceType, closeRightPanel, pageLimit, pageOffset]);

  // ── Topbar refresh ──
  // The open table joins the query cache as an observer, so the topbar's
  // "refresh data" re-reads it like any hook-backed view. `initialData` +
  // `staleTime: Infinity` mean it never fetches on its own — the first load
  // and paging stay with loadTable; this only answers an invalidation.
  // Unsaved edits win: refreshing would discard them, so it is skipped and said.
  const refreshRef = useRef({ activeTable, dirtyCount: dirty.size, loadTable });
  useEffect(() => {
    refreshRef.current = { activeTable, dirtyCount: dirty.size, loadTable };
  }, [activeTable, dirty, loadTable]);
  useQuery({
    queryKey: ["sql-discover-view", sourceId, targetSchema, targetName],
    queryFn: async () => {
      const { activeTable: t, dirtyCount, loadTable: load } = refreshRef.current;
      if (!t) return Date.now();
      if (dirtyCount > 0) {
        toast.info(`${t.name} not refreshed — it has unsaved changes. Save or discard them first.`);
        return Date.now();
      }
      if (!(await load(t, { keep: true }))) throw new Error("Failed to refresh table");
      return Date.now();
    },
    initialData: 0,
    staleTime: Infinity,
    retry: false,
  });

  // ── Shared filter + sort control; every commit re-runs the query at page 0. ──
  const filterFields = useMemo(() => toFieldDefs(activeTable?.columns ?? []), [activeTable]);
  const filterCtl = useQueryFilters({
    fields: filterFields,
    onApply: (committed) => {
      appliedRef.current = committed;
      if (activeTable) loadTable(activeTable, { offset: 0 });
    },
  });

  // ── Load this tab's table once the schema list resolves ──
  useEffect(() => {
    if (loadedRef.current || schemas.length === 0) return;
    loadedRef.current = true;
    const known = schemas.find((s) => s.name === targetSchema)?.tables.find((x) => x.name === targetName);
    // Unknown to the introspection payload → still loadable; loadTable
    // describes the table itself and falls back to result-derived columns.
    loadTable(known ?? { name: targetName, schema: targetSchema, columns: [], rows: [] }, { offset: 0 });
  }, [schemas, targetSchema, targetName, loadTable]);

  useEffect(() => {
    if (editingCell && cellRef.current) {
      cellRef.current.focus();
      cellRef.current.select();
    }
  }, [editingCell]);

  const commitCell = useCallback((rowId: string, colName: string, rawVal: string) => {
    const row = rows.find((r) => r._rowId === rowId);
    if (!row) return;
    const col = activeTable?.columns.find((c) => c.name === colName);
    let parsed: CellValue = rawVal === "" ? null : rawVal;
    if (col && (col.type === "int4" || col.type === "int8") && rawVal !== "") {
      const n = parseInt(rawVal);
      if (!isNaN(n)) parsed = n;
    } else if (col && col.type === "decimal" && rawVal !== "") {
      const n = parseFloat(rawVal);
      if (!isNaN(n)) parsed = n;
    }
    const existing = dirty.get(rowId);
    // Leaving a cell without changing it is not an edit. Without this, opening
    // the full-size editor blurs the inline input and would mark the cell dirty
    // before the reader has typed anything — and "1 changed" with no change is
    // a prompt to write an UPDATE nobody asked for.
    if (parsed === row[colName] && existing?.type !== "insert") {
      setEditingCell(null);
      return;
    }
    const updatedRow: TableRow = { ...row, [colName]: parsed };
    setRows((p) => p.map((r) => (r._rowId === rowId ? updatedRow : r)));
    if (existing?.type === "insert") {
      setDirty((p) => { const n = new Map(p); n.set(rowId, { ...existing, current: updatedRow }); return n; });
    } else {
      const prev = existing?.changedCells ?? [];
      const changedCells = prev.includes(colName) ? prev : [...prev, colName];
      setDirty((p) => {
        const n = new Map(p);
        n.set(rowId, { type: "update", original: (existing?.original ?? row) as TableRow, current: updatedRow, changedCells });
        return n;
      });
    }
    setEditingCell(null);
  }, [rows, dirty, activeTable]);

  const addRow = useCallback(() => {
    if (!activeTable) return;
    const newId = `new_${Date.now()}`;
    const newRow: TableRow = { _rowId: newId };
    for (const c of activeTable.columns) newRow[c.name] = null;
    setRows((p) => [...p, newRow]);
    setDirty((p) => {
      const n = new Map(p);
      n.set(newId, { type: "insert", original: { ...newRow }, current: { ...newRow }, changedCells: [] });
      return n;
    });
    const firstEditable = activeTable.columns.find((c) => !c.isPrimaryKey);
    if (firstEditable) {
      setTimeout(() => { setEditingCell({ rowId: newId, colName: firstEditable.name }); setEditValue(""); }, 30);
    }
  }, [activeTable]);

  const deleteRow = useCallback((rowId: string) => {
    const row = rows.find((r) => r._rowId === rowId);
    if (!row) return;
    if (dirty.get(rowId)?.type === "insert") {
      setRows((p) => p.filter((r) => r._rowId !== rowId));
      setDirty((p) => { const n = new Map(p); n.delete(rowId); return n; });
    } else {
      setDirty((p) => {
        const n = new Map(p);
        n.set(rowId, { type: "delete", original: row, current: row, changedCells: [] });
        return n;
      });
    }
  }, [rows, dirty]);

  const deleteSelected = useCallback(() => {
    for (const id of selectedRows) deleteRow(id);
    setSelectedRows(new Set());
  }, [selectedRows, deleteRow]);

  const revert = useCallback(() => {
    if (!activeTable) return;
    setRows(activeTable.rows);
    setDirty(new Map());
    setSelectedRows(new Set());
    setEditingCell(null);
  }, [activeTable]);

  // ── Apply dirty changes via live mutate ──
  const applyChanges = useCallback(async () => {
    if (!activeTable) return;
    const dvals = [...dirty.values()];
    if (dvals.length === 0) return;
    const pk = resolvePk(activeTable.columns);
    const statements: SqlStatement[] = [];
    for (const d of dvals) {
      if (d.type === "insert") {
        const values: Record<string, unknown> = {};
        for (const c of activeTable.columns) {
          if (c.isPrimaryKey) continue;
          values[c.name] = toMutateValue(d.current[c.name]);
        }
        statements.push({ type: "insert", schema: activeTable.schema, table: activeTable.name, values });
      } else if (d.type === "update") {
        const values: Record<string, unknown> = {};
        for (const col of d.changedCells) values[col] = toMutateValue(d.current[col]);
        statements.push({
          type: "update", schema: activeTable.schema, table: activeTable.name,
          values, where: pk ? { [pk]: toMutateValue(d.original[pk]) } : {},
        });
      } else {
        statements.push({
          type: "delete", schema: activeTable.schema, table: activeTable.name,
          where: pk ? { [pk]: toMutateValue(d.original[pk]) } : {},
        });
      }
    }
    setApplying(true);
    try {
      const result = await api.query.sql.mutate(sourceId, { statements });
      toast.success(`Applied ${result.applied ?? statements.length}`);
      setPreviewOpen(false);
      await loadTable(activeTable);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Failed to apply changes");
    } finally {
      setApplying(false);
    }
  }, [activeTable, sourceId, dirty, loadTable]);

  const dropTable = useCallback(async (name: string, schema: string) => {
    try {
      await api.query.sql.execute(sourceId, { query: `DROP TABLE ${quoteIdent(schema, sourceType)}.${quoteIdent(name, sourceType)}` });
      toast.success(`Dropped ${schema}.${name}`);
      setDropTarget(null);
      setDropConfirm("");
      // The tab's whole subject is gone — let the host close it.
      onDropped?.();
      return;
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Failed to drop table");
    }
    setDropTarget(null);
    setDropConfirm("");
  }, [sourceId, sourceType, onDropped]);

  const copyAsInsert = (rowId: string) => {
    if (!activeTable) return;
    const row = rows.find((r) => r._rowId === rowId);
    if (!row) return;
    const d: DirtyRow = { type: "insert", original: row, current: row, changedCells: [] };
    navigator.clipboard.writeText(generateSQL(activeTable.name, activeTable.schema, [d], activeTable.columns, sourceType));
  };

  const copyAsJSON = (rowId: string) => {
    const row = rows.find((r) => r._rowId === rowId);
    if (!row) return;
    const data: Record<string, CellValue> = {};
    for (const k of Object.keys(row)) { if (k !== "_rowId") data[k] = row[k]; }
    navigator.clipboard.writeText(JSON.stringify(data, null, 2));
  };

  const editRowInPanel = (rowId: string) => {
    const row = rows.find((r) => r._rowId === rowId);
    if (!row || !activeTable) return;
    setRightPanel("Edit Row",
      <EditRowPanel
        row={row}
        columns={activeTable.columns}
        onSave={(updates) => {
          const changedCells: string[] = [];
          const updated: TableRow = { ...row };
          for (const [k, v] of Object.entries(updates)) {
            if (updated[k] !== v) changedCells.push(k);
            updated[k] = v;
          }
          setRows((p) => p.map((r) => (r._rowId === rowId ? updated : r)));
          if (changedCells.length > 0) {
            const existing = dirty.get(rowId);
            setDirty((p) => {
              const n = new Map(p);
              const allChanged = [...new Set([...(existing?.changedCells ?? []), ...changedCells])];
              n.set(rowId, {
                type: existing?.type === "insert" ? "insert" : "update",
                original: (existing?.original ?? row) as TableRow,
                current: updated,
                changedCells: allChanged,
              });
              return n;
            });
          }
          closeRightPanel();
        }}
        onClose={closeRightPanel}
      />
    );
  };

  const saveColumn = () => {
    if (!colEditor || !activeTable) return;
    const cols = activeTable.columns.map((c) => c.name === colEditor.colName ? ({ ...c, ...colEditorData } as ColumnDef) : c);
    const updated = { ...activeTable, columns: cols };
    setSchemas((p) => p.map((s) => ({ ...s, tables: s.tables.map((t) => (t.name === activeTable.name && t.schema === activeTable.schema ? updated : t)) })));
    setActiveTable(updated);
    setColEditor(null);
  };

  // Memoised: the drawer effect below depends on this list, and rebuilding it
  // every render would re-push the right panel on every render.
  const filteredRows = useMemo(
    () =>
      filter
        ? rows.filter((r) => Object.values(r).some((v) => v !== null && String(v).toLowerCase().includes(filter.toLowerCase())))
        : rows,
    [filter, rows],
  );

  // ── Row drawer ────────────────────────────────────────────────────────────
  //
  // A wide table is unreadable in a grid that truncates every cell at 240px.
  // Clicking a row opens the whole record in the right panel — the same move
  // the Elasticsearch Discover screen has always made for a document.

  const drawerFields = useMemo<RecordFieldDef[]>(
    () =>
      (activeTable?.columns ?? []).map((c) => ({
        name: c.name,
        type: c.type,
        isPrimaryKey: c.isPrimaryKey,
        isForeignKey: c.isForeignKey,
      })),
    [activeTable],
  );

  // useQueryFilters returns a new object on every render, so depending on it
  // directly would make this callback — and the panel effect below — unstable.
  const filterCtlRef = useRef(filterCtl);
  filterCtlRef.current = filterCtl;

  const addFilterFromRow = useCallback((cond: FilterCond) => {
    // load() commits, which fires onApply → loadTable → closeRightPanel, so the
    // drawer goes away with the result set it described.
    filterCtlRef.current.load({
      filters: [...appliedRef.current.filters, cond],
      sorts: appliedRef.current.sorts,
    });
  }, []);

  // A row can vanish under the drawer (row filter typed, page turned, table
  // reloaded). Drop the cursor rather than pinning a record that is no longer
  // in the result.
  useEffect(() => {
    if (openRowId && !filteredRows.some((r) => r._rowId === openRowId)) setOpenRowId(null);
  }, [openRowId, filteredRows]);

  useEffect(() => {
    if (!openRowId) return;
    const index = filteredRows.findIndex((r) => r._rowId === openRowId);
    if (index === -1) return;
    setRightPanel(
      "Row",
      <RecordDrawer
        noun="row"
        records={filteredRows}
        index={index}
        fields={drawerFields}
        meta={
          activeTable
            ? [{ label: "table", value: `${activeTable.schema}.${activeTable.name}` }]
            : undefined
        }
        onAddFilter={addFilterFromRow}
        onIndexChange={(i) => {
          const next = filteredRows[i];
          if (next) setOpenRowId(next._rowId);
        }}
        onEdit={(i) => {
          const next = filteredRows[i];
          if (!next) return;
          // Hand the panel over to the editor — leaving the cursor set would
          // let the next row change re-push the drawer over an open edit.
          setOpenRowId(null);
          editRowInPanel(next._rowId);
        }}
      />,
    );
    // editRowInPanel closes over `rows`/`dirty` and is re-created every render;
    // depending on it would re-push the panel on every keystroke in the grid.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRowId, expandNonce, filteredRows, drawerFields, activeTable, addFilterFromRow, setRightPanel]);

  /**
   * Export payload for CSV / Sheet. It is the grid as shown — current page,
   * row filter applied, uncommitted edits included — not a re-query, so what
   * lands in Excel matches what is on screen.
   */
  const buildExportSet = useCallback((): ResultSet | null => {
    if (!activeTable) return null;
    const fields = activeTable.columns.map((c) => c.name);
    return {
      name: `${activeTable.schema}.${activeTable.name}`,
      fields,
      rows: filteredRows.map((r) => Object.fromEntries(fields.map((f) => [f, r[f]]))),
      origin: `${activeTable.schema}.${activeTable.name} · rows ${
        filteredRows.length === 0 ? 0 : `${pageOffset + 1}–${pageOffset + filteredRows.length}`
      }`,
      backHref: "/sql/discover",
      backLabel: "SQL Discover",
    };
  }, [activeTable, filteredRows, pageOffset]);

  const dv = [...dirty.values()];
  const insertCount = dv.filter((d) => d.type === "insert").length;
  const updateCount = dv.filter((d) => d.type === "update").length;
  const deleteCount = dv.filter((d) => d.type === "delete").length;
  const totalDirty  = insertCount + updateCount + deleteCount;
  const previewSQL  = activeTable ? generateSQL(activeTable.name, activeTable.schema, dv, activeTable.columns, sourceType) : "";

  /**
   * Columns for the shared `ResultGrid`. The header (key / FK marks, type, NOT
   * NULL) and the cell (inline editor, dirty shading, NULL styling) are what
   * make a SQL grid a SQL grid; everything around them is the shared chrome.
   */
  const gridColumns: GridColumn<TableRow>[] = (activeTable?.columns ?? []).map((col) => ({
    key: col.name,
    header: (
      <div className="flex items-center gap-1.5">
        {col.isPrimaryKey && <KeyRound className="h-3 w-3 text-warn shrink-0" />}
        {col.isForeignKey && !col.isPrimaryKey && <Link2 className="h-3 w-3 text-fg-subtle shrink-0" />}
        <span>{col.name}</span>
        <span className="text-muted-foreground/40 font-normal text-[11px]">{col.type}</span>
        {!col.nullable && <span className="text-error/60 font-bold text-[11px]">NN</span>}
      </div>
    ),
    onHeaderContextMenu: (e) => {
      e.preventDefault(); e.stopPropagation();
      setColEditorData({ ...col });
      setColEditor({ colName: col.name, x: e.clientX, y: e.clientY });
    },
    onHeaderClick: (e) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      setColEditorData({ ...col });
      setColEditor({ colName: col.name, x: rect.left, y: rect.bottom + 2 });
    },
    cellClassName: (row) => cn("group/cell relative", isDirtyCell(row._rowId, col.name) && "bg-warn/15"),
    onCellDoubleClick: (row, _i, e) => {
      e.stopPropagation();
      if (isDeleted(row._rowId)) return;
      const v = row[col.name];
      const text = v === null || v === undefined ? "" : String(v);
      // A binary cell is shown decoded, so it is edited in the full editor,
      // which encodes the text back into bytes; an inline input would hand the
      // raw `{"type":"Buffer"…}` string to whoever typed in it.
      if (decodeBufferJson(text)) {
        setExpandedCell({ rowId: row._rowId, colName: col.name, text });
        return;
      }
      setEditingCell({ rowId: row._rowId, colName: col.name });
      setEditValue(text);
    },
    render: (row) => {
      const v      = row[col.name];
      const isNull = v === null || v === undefined;
      const del    = isDeleted(row._rowId);
      if (editingCell?.rowId === row._rowId && editingCell?.colName === col.name) {
        return (
          <>
          <input
            ref={cellRef}
            className="w-full h-7 bg-primary/5 border border-primary outline-none pl-1 pr-6 text-xs tabular-nums"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={() => commitCell(row._rowId, col.name, editValue)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { commitCell(row._rowId, col.name, editValue); }
              else if (e.key === "Escape") { setEditingCell(null); }
              else if (e.key === "Tab") {
                e.preventDefault();
                commitCell(row._rowId, col.name, editValue);
                const ci = activeTable!.columns.findIndex((c) => c.name === col.name);
                const nc = activeTable!.columns[ci + 1];
                if (nc) {
                  const nv = row[nc.name];
                  setEditingCell({ rowId: row._rowId, colName: nc.name });
                  setEditValue(nv === null || nv === undefined ? "" : String(nv));
                }
              }
            }}
            onClick={(e) => e.stopPropagation()}
          />
          {/* Mid-edit escape hatch: an input forty characters wide is the wrong
              place to write a JSON document. */}
          <CellExpandButton
            title="Open in editor"
            className="opacity-100"
            onClick={() => setExpandedCell({ rowId: row._rowId, colName: col.name, text: editValue })}
          />
          </>
        );
      }
      const text = isNull ? "" : String(v);
      // `bytea` reaches the browser as a list of byte numbers; nobody reads a
      // column that way, so the cell shows what the bytes decode to.
      const binary = isNull ? null : binaryPreview(text);
      return (
        <>
          <span className={`tabular-nums ${isNull ? "text-muted-foreground/30 italic" : del ? "line-through text-muted-foreground/50" : binary ? "text-muted-foreground" : ""}`}>
            {isNull ? "NULL" : (binary ?? text)}
          </span>
          {/* Offered only where the grid is actually hiding something — a
              20-character cell is fully readable and a button on it is noise. */}
          {!del && isExpandableText(text, col.type) && (
            <CellExpandButton
              title="Expand value"
              onClick={() => setExpandedCell({ rowId: row._rowId, colName: col.name, text })}
            />
          )}
        </>
      );
    },
  }));

  return (
    <div className="flex h-full w-full overflow-hidden bg-background text-foreground" onClick={() => { setCtxMenu(null); setColEditor(null); }}>

      {/* ── Main ── */}
      {!activeTable ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-muted-foreground">
          {schemasQuery.isError ? (
            <>
              <AlertTriangle className="h-8 w-8 text-destructive/70" />
              <p className="text-sm">Failed to load schemas</p>
            </>
          ) : (
            <>
              <Loader2 className="h-6 w-6 animate-spin" />
              <p className="text-sm">Opening {target}…</p>
            </>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">

          {/* Toolbar */}
          <DiscoverToolbar>
            <ToolbarTitle icon={Database} segments={[activeTable.schema, activeTable.name]} />
            <ToolbarDivider />
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1" onClick={addRow}>
              <Plus className="h-3.5 w-3.5" /> Add Row
            </Button>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1" onClick={deleteSelected} disabled={selectedRows.size === 0}>
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1" onClick={revert} disabled={totalDirty === 0}>
              <RotateCcw className="h-3.5 w-3.5" /> Revert
            </Button>
            <Button
              variant="ghost" size="sm"
              className="h-7 px-2 text-xs gap-1 text-ok hover:text-ok hover:bg-ok/10"
              onClick={applyChanges}
              disabled={totalDirty === 0 || applying}
            >
              <Check className="h-3.5 w-3.5" /> Apply
            </Button>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => loadTable(activeTable)}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            <ToolbarSpacer />
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
              <Input
                className="h-7 pl-6 pr-2 text-xs w-44 bg-background border-border/50"
                placeholder="Filter rows..."
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
            <ToolbarCount>{filteredRows.length} rows</ToolbarCount>
            <ResultExportButtons getResult={buildExportSet} disabled={filteredRows.length === 0} />

            {/* Pagination (backend LIMIT / OFFSET) */}
            <ToolbarDivider />
            <Select
              value={String(pageLimit)}
              disabled={tableLoading}
              onValueChange={(v) => v && loadTable(activeTable, { limit: Number(v), offset: 0 })}
            >
              <SelectTrigger size="sm" className="shrink-0 text-xs tabular-nums" title="Rows per page"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)} className="text-xs tabular-nums">{n} / page</SelectItem>)}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground shrink-0 tabular-nums px-1">
              {rows.length === 0 ? "0" : `${pageOffset + 1}–${pageOffset + rows.length}`}
            </span>
            <Button
              variant="ghost" size="icon" className="h-7 w-7"
              disabled={tableLoading || pageOffset === 0}
              onClick={() => loadTable(activeTable, { offset: Math.max(0, pageOffset - pageLimit) })}
              title="Previous page"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost" size="icon" className="h-7 w-7"
              disabled={tableLoading || !hasMore}
              onClick={() => loadTable(activeTable, { offset: pageOffset + pageLimit })}
              title="Next page"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost" size="icon" className="h-7 w-7"
              onClick={(e) => {
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                setCtxMenu({ type: "table", x: r.left, y: r.bottom + 4, tableName: activeTable.name, tableSchema: activeTable.schema });
              }}
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </Button>
          </DiscoverToolbar>

          {/* ── Filter + sort bar (shared with Mongo / ES Discover) ── */}
          <FilterBar control={filterCtl} fields={filterFields} />

          {/* Tabs */}
          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "data" | "structure")} className="flex-1 flex flex-col overflow-hidden">
            {/* The same strip Elasticsearch Discover draws. It used to hand-roll
                an underline with `data-[state=active]:…`, which is Radix's
                attribute — base-ui writes `data-active`, so those classes never
                matched and the default pill showed through half-styled. */}
            <div className="border-b border-border bg-card shrink-0 px-4 py-2">
              <TabsList>
                <TabsTrigger value="data" className="px-3 text-xs">
                  Data
                </TabsTrigger>
                <TabsTrigger value="structure" className="px-3 text-xs">
                  Structure
                </TabsTrigger>
              </TabsList>
            </div>

            {/* ─── Data Tab ─── */}
            <TabsContent value="data" className="flex-1 flex flex-col overflow-hidden m-0">
              {tableLoading ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-3 text-muted-foreground">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <p className="text-sm">Loading rows…</p>
                </div>
              ) : tableError ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-3 text-muted-foreground">
                  <AlertTriangle className="h-8 w-8 text-destructive/70" />
                  <p className="text-sm">{tableError}</p>
                  <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5" onClick={() => loadTable(activeTable)}>
                    <RefreshCw className="h-3.5 w-3.5" /> Retry
                  </Button>
                </div>
              ) : (
                <>
                  <ResultGrid
                    rows={filteredRows}
                    columns={gridColumns}
                    rowId={(row) => row._rowId}
                    selected={selectedRows}
                    onSelectedChange={setSelectedRows}
                    expandedId={openRowId}
                    onExpand={(row) => openRow(row._rowId)}
                    rowActions={(row) => (
                      <button
                        type="button"
                        className="text-muted-foreground/30 hover:text-primary opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                        title="Edit this row"
                        onClick={(e) => { e.stopPropagation(); editRowInPanel(row._rowId); }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    rowClassName={(row) => (isDeleted(row._rowId) ? "opacity-40" : undefined)}
                    rowStyle={(row) => (isNew(row._rowId) ? { boxShadow: "inset 3px 0 0 0 rgb(16 185 129)" } : undefined)}
                    onRowClick={(row, _i, e) => {
                      // The gutter's expand icon opens the drawer; a modifier click
                      // keeps the grid's multi-select for bulk actions.
                      if (e.metaKey || e.ctrlKey || e.shiftKey) {
                        setSelectedRows((p) => { const n = new Set(p); n.has(row._rowId) ? n.delete(row._rowId) : n.add(row._rowId); return n; });
                      }
                    }}
                    onRowContextMenu={(row, _i, e) => {
                      e.preventDefault(); e.stopPropagation();
                      setCtxMenu({ type: "row", x: e.clientX, y: e.clientY, rowId: row._rowId });
                    }}
                  />

                  {/* Bottom Action Bar */}
                  {totalDirty > 0 && (
                    <div className="shrink-0 border-t border-border/40 bg-card px-4 min-h-10 py-1.5 md:py-0 md:h-10 flex flex-wrap md:flex-nowrap items-center gap-3 text-xs">
                      <div className="flex items-center gap-3 flex-1">
                        {insertCount > 0 && <span className="text-ok">+{insertCount} added</span>}
                        {updateCount > 0 && <span className="text-warn">~{updateCount} modified</span>}
                        {deleteCount > 0 && <span className="text-error">-{deleteCount} deleted</span>}
                      </div>
                      <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 border-border/50" onClick={() => setPreviewOpen(true)}>
                        <Eye className="h-3.5 w-3.5" /> Preview SQL
                      </Button>
                      <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5" onClick={revert}>
                        <RotateCcw className="h-3.5 w-3.5" /> Revert
                      </Button>
                      <Button size="sm" className="h-7 text-xs gap-1.5" onClick={applyChanges} disabled={applying}>
                        <Check className="h-3.5 w-3.5" /> Apply Changes
                      </Button>
                    </div>
                  )}
                </>
              )}
            </TabsContent>

            {/* ─── Structure Tab ─── */}
            {/* `flex` was only ever in the dead `data-[state=active]:` class, so this
                panel has been a block with an ignored `flex-col` since it shipped. */}
            <TabsContent value="structure" className="flex-1 overflow-hidden m-0 flex flex-col">
              <StructureTab
                table={activeTable}
                onDropColumn={(colName) => {
                  const cols    = activeTable.columns.filter((c) => c.name !== colName);
                  const updated = { ...activeTable, columns: cols };
                  setSchemas((p) => p.map((s) => ({ ...s, tables: s.tables.map((t) => (t.name === activeTable.name && t.schema === activeTable.schema ? updated : t)) })));
                  setActiveTable(updated);
                }}
              />
            </TabsContent>
          </Tabs>
        </div>
      )}

      {/* ══ Context Menu ══ */}
      {ctxMenu && (
        <div
          className="fixed z-50 bg-card border border-border/60 rounded-md shadow-2xl py-1 min-w-[180px] text-xs"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {ctxMenu.type === "row" && ctxMenu.rowId && (
            <>
              <button className="w-full text-left px-3 py-1.5 hover:bg-muted flex items-center gap-2" onClick={() => { editRowInPanel(ctxMenu.rowId!); setCtxMenu(null); }}>
                <Edit className="h-3.5 w-3.5 text-muted-foreground" /> Edit Row
              </button>
              <button className="w-full text-left px-3 py-1.5 hover:bg-muted flex items-center gap-2 text-error" onClick={() => { deleteRow(ctxMenu.rowId!); setCtxMenu(null); }}>
                <Trash2 className="h-3.5 w-3.5" /> Delete Row
              </button>
              <div className="my-1 border-t border-border/40" />
              <button className="w-full text-left px-3 py-1.5 hover:bg-muted flex items-center gap-2" onClick={() => { copyAsInsert(ctxMenu.rowId!); setCtxMenu(null); }}>
                <FileCode2 className="h-3.5 w-3.5 text-muted-foreground" /> Copy as INSERT
              </button>
              <button className="w-full text-left px-3 py-1.5 hover:bg-muted flex items-center gap-2" onClick={() => { copyAsJSON(ctxMenu.rowId!); setCtxMenu(null); }}>
                <Copy className="h-3.5 w-3.5 text-muted-foreground" /> Copy as JSON
              </button>
            </>
          )}
          {ctxMenu.type === "table" && ctxMenu.tableName && (
            <button
              className="w-full text-left px-3 py-1.5 hover:bg-muted flex items-center gap-2 text-error"
              onClick={() => { setDropTarget({ name: ctxMenu.tableName!, schema: ctxMenu.tableSchema ?? activeTable?.schema ?? "public" }); setCtxMenu(null); }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Drop Table
            </button>
          )}
        </div>
      )}

      {/* ══ Column Editor Popover ══ */}
      {colEditor && (
        <div
          className="fixed z-50 bg-card border border-border/60 rounded-md shadow-2xl p-4 w-72 max-w-[calc(100vw-2rem)] text-xs"
          style={{ left: colEditor.x, top: colEditor.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="font-medium">Column: <span className="text-primary">{colEditor.colName}</span></span>
            <button onClick={() => setColEditor(null)} className="text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
          </div>
          <div className="space-y-3">
            <div>
              <label className="text-muted-foreground block mb-1">Name</label>
              <Input className="h-7 text-xs" value={colEditorData.name ?? ""} onChange={(e) => setColEditorData((p) => ({ ...p, name: e.target.value }))} />
            </div>
            <div>
              <label className="text-muted-foreground block mb-1">Type</label>
              <Select
                value={colEditorData.type ?? "varchar"}
                onValueChange={(v) => v && setColEditorData((p) => ({ ...p, type: v as SqlType }))}
              >
                <SelectTrigger size="sm" className="w-full text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SQL_TYPES.map((t) => <SelectItem key={t} value={t} className="text-xs">{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-muted-foreground block mb-1">Default / Expression</label>
              <Input className="h-7 text-xs font-mono" placeholder="e.g. now(), 'user', 0" value={colEditorData.defaultValue ?? ""} onChange={(e) => setColEditorData((p) => ({ ...p, defaultValue: e.target.value || null }))} />
            </div>
            <div className="flex items-center gap-4 flex-wrap">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" className="accent-primary h-3 w-3" checked={!colEditorData.nullable} onChange={(e) => setColEditorData((p) => ({ ...p, nullable: !e.target.checked }))} />
                NOT NULL
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" className="accent-primary h-3 w-3" checked={colEditorData.isPrimaryKey ?? false} onChange={(e) => setColEditorData((p) => ({ ...p, isPrimaryKey: e.target.checked }))} />
                Primary Key
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" className="accent-primary h-3 w-3" checked={colEditorData.isUnique ?? false} onChange={(e) => setColEditorData((p) => ({ ...p, isUnique: e.target.checked }))} />
                Unique
              </label>
            </div>
            <div>
              <label className="flex items-center gap-1.5 cursor-pointer mb-2">
                <input
                  type="checkbox" className="accent-primary h-3 w-3"
                  checked={colEditorData.isForeignKey ?? false}
                  onChange={(e) => setColEditorData((p) => ({ ...p, isForeignKey: e.target.checked, references: e.target.checked ? (p.references ?? { table: "", column: "" }) : undefined }))}
                />
                Foreign Key
              </label>
              {colEditorData.isForeignKey && (
                <div className="grid grid-cols-2 gap-2">
                  <Input className="h-7 text-xs" placeholder="ref table"  value={colEditorData.references?.table  ?? ""} onChange={(e) => setColEditorData((p) => ({ ...p, references: { table: e.target.value, column: p.references?.column ?? "" } }))} />
                  <Input className="h-7 text-xs" placeholder="ref column" value={colEditorData.references?.column ?? ""} onChange={(e) => setColEditorData((p) => ({ ...p, references: { table: p.references?.table ?? "", column: e.target.value } }))} />
                </div>
              )}
            </div>
            <Button size="sm" className="w-full h-7 text-xs gap-1.5" onClick={saveColumn}>
              <Check className="h-3.5 w-3.5" /> Save Column
            </Button>
          </div>
        </div>
      )}

      {/* ══ Preview SQL Modal ══ */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 bg-background/80 flex items-center justify-center" onClick={() => setPreviewOpen(false)}>
          <div className="bg-card border border-border/60 rounded-md shadow-2xl w-[640px] max-w-[calc(100vw-2rem)] max-h-[70vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-border/40 shrink-0">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">Preview SQL Changes</span>
                <Badge variant="outline" className="text-xs border-border/50 ml-1">{totalDirty} statement{totalDirty !== 1 ? "s" : ""}</Badge>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5" onClick={() => navigator.clipboard.writeText(previewSQL)}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </Button>
                <Button size="sm" className="h-7 text-xs gap-1.5" onClick={applyChanges} disabled={applying}>
                  <Play className="h-3.5 w-3.5" /> Execute
                </Button>
                <button className="text-muted-foreground hover:text-foreground ml-1" onClick={() => setPreviewOpen(false)}><X className="h-4 w-4" /></button>
              </div>
            </div>
            <ScrollArea className="flex-1 p-4">
              <pre className="font-mono text-xs leading-6 whitespace-pre-wrap bg-elev-2 rounded p-4">
                <SQLHighlight sql={previewSQL} />
              </pre>
            </ScrollArea>
          </div>
        </div>
      )}

      {/* ══ Drop Table Dialog ══ */}
      {dropTarget && (
        <div className="fixed inset-0 z-50 bg-background/80 flex items-center justify-center" onClick={() => { setDropTarget(null); setDropConfirm(""); }}>
          <div className="bg-card border border-border/60 rounded-md shadow-2xl w-[480px] max-w-[calc(100vw-2rem)] p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="h-5 w-5 text-error shrink-0" />
              <h2 className="font-semibold text-sm text-error">Drop Table — Irreversible</h2>
            </div>
            <p className="text-xs text-muted-foreground mb-3">The following SQL will be executed:</p>
            <div className="bg-error/12 rounded px-3 py-2 font-mono text-xs text-error mb-4">
              DROP TABLE &quot;{dropTarget.schema}&quot;.&quot;{dropTarget.name}&quot;;
            </div>
            <p className="text-xs text-muted-foreground mb-2">
              Type <span className="text-foreground">{dropTarget.name}</span> to confirm:
            </p>
            <Input className="h-8 text-xs mb-4" placeholder={dropTarget.name} value={dropConfirm} onChange={(e) => setDropConfirm(e.target.value)} autoFocus />
            <div className="flex gap-2 justify-end">
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => { setDropTarget(null); setDropConfirm(""); }}>Cancel</Button>
              <Button variant="destructive" size="sm" className="h-8 text-xs gap-1.5" disabled={dropConfirm !== dropTarget.name} onClick={() => dropTable(dropTarget.name, dropTarget.schema)}>
                <Trash2 className="h-3.5 w-3.5" /> Drop Table
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ══ Full-size value editor ══
          Commits through `commitCell`, the same path the inline input uses, so
          a long value and a short one become dirty by exactly one rule. */}
      {expandedCell && (
        <ValueEditorDialog
          open
          field={expandedCell.colName}
          context={`${activeTable?.schema}.${activeTable?.name}`}
          columnType={activeTable?.columns.find((c) => c.name === expandedCell.colName)?.type}
          initial={expandedCell.text}
          readOnly={isDeleted(expandedCell.rowId)}
          onSetNull={() => {
            commitCell(expandedCell.rowId, expandedCell.colName, "");
            setExpandedCell(null);
          }}
          onSave={(text) => {
            commitCell(expandedCell.rowId, expandedCell.colName, text);
            setExpandedCell(null);
          }}
          onClose={() => { setExpandedCell(null); setEditingCell(null); }}
        />
      )}
    </div>
  );
}
