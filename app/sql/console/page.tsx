"use client";

import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import {
  Play,
  Database,
  Loader2,
  AlertTriangle,
  Table2,
  Download,
  Trash2,
  PanelRightOpen,
  Check,
  Lock,
  Grid3x3,
  Save,
  FilePlus2,
  ChevronDown,
  Pencil,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Eyebrow, StatusDot, StatusPill, type Status } from "@/components/ops";
import { DiscoverFrame } from "@/components/query/DiscoverFrame";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api, isApiError } from "@/lib/api";
import { useDataSources, useSqlSchemas, useSqlTable } from "@/hooks/api/useDataSources";
import {
  useCreateSqlScript,
  useDeleteSqlScript,
  useSqlScripts,
  useUpdateSqlScript,
} from "@/hooks/api/useSqlScripts";
import type { SqlScript } from "@/lib/api/endpoints/sql-scripts";
import type { SqlStatement } from "@/lib/api/endpoints/query";
import {
  ScriptLibrary,
  ScriptSaveDialog,
  useFilteredScripts,
  type ScriptDraft,
} from "@/components/sql/ScriptLibrary";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { splitStatements, statementAt, statementLabel } from "@/lib/sql-statements";
import { toast } from "@/components/api/toast";
import { downloadCsv, openInSheet as openSheetTab } from "@/lib/sheet-export";
import {
  READONLY_SQL_ENGINES,
  isSqlConsoleType,
  isSqlSourceType,
  parseSqlColumns,
  parseSqlSchemas,
  sqlDialectOf,
} from "@/lib/sql-introspect";
import { LAB_ENGINES, LAB_TYPE_LABEL, labEngineOf } from "@/lib/query-labs";
import { EsConsole } from "@/components/elasticsearch/EsConsole";
import { QueryHelpButton } from "@/components/query-help/QueryHelpButton";
import { MongoLab } from "@/components/query-labs/MongoLab";
import { SheetLab } from "@/components/query-labs/SheetLab";

// ── Result parsing (proxy responses are `unknown`) ──────────────────────────

function firstStr(...vals: unknown[]): string {
  for (const v of vals) if (typeof v === "string" && v) return v;
  return "";
}

function fmtCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

interface SqlResult {
  fields: string[];
  rows: Record<string, unknown>[];
  /** The server cut the result at its row limit — there were more rows. */
  truncated: boolean;
}

function parseResult(res: unknown): SqlResult {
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
  const rows = (rowsRaw as unknown[]).map((raw): Record<string, unknown> => {
    if (Array.isArray(raw)) return Object.fromEntries(fields.map((f, i) => [f, raw[i]]));
    if (raw && typeof raw === "object") return raw as Record<string, unknown>;
    return { value: raw };
  });
  // Derive fields from rows when the payload gave none.
  if (fields.length === 0 && rows.length > 0) fields = Object.keys(rows[0]);
  return { fields, rows, truncated: o.truncated === true };
}

// What the execute route accepts: 1000 is its default, 10 000 its hard cap.
const ROW_LIMITS = [100, 1000, 5000, 10000];
const DEFAULT_ROW_LIMIT = 1000;
const DEFAULT_EDITOR_HEIGHT = 160;
const MIN_EDITOR_HEIGHT = 64;

// ── A run is per statement ─────────────────────────────────────────────────
// The execute route takes one statement per call, so a script of three is three
// calls and three answers. Keeping them as a list — rather than overwriting one
// result three times — is what lets the console say WHICH statement failed and
// still show the rows an earlier one returned.

type RunStatus = "pending" | "running" | "ok" | "error" | "skipped";

interface StatementRun {
  text: string;
  status: RunStatus;
  result: SqlResult | null;
  elapsed: number | null;
  error: string | null;
}

const RUN_TONE: Record<RunStatus, Status> = {
  pending: "neutral",
  running: "info",
  ok: "ok",
  error: "error",
  skipped: "neutral",
};

const SAMPLE = "SELECT * FROM information_schema.tables\nLIMIT 100;";

// The starter query in each read-only engine's own SQL — none of them has LIMIT.
const ENGINE_SAMPLES: Record<string, string> = {
  mssql: "SELECT TOP 100 * FROM INFORMATION_SCHEMA.TABLES;",
  oracle: "SELECT owner, table_name FROM all_tables\nFETCH FIRST 100 ROWS ONLY;",
  firebird: "SELECT FIRST 100 TRIM(RDB$RELATION_NAME) AS TABLE_NAME FROM RDB$RELATIONS\nWHERE RDB$SYSTEM_FLAG = 0;",
};
const STARTERS = new Set([SAMPLE, ...Object.values(ENGINE_SAMPLES)]);

function sampleFor(type: string | null | undefined): string {
  const engine = type ? READONLY_SQL_ENGINES[type as keyof typeof READONLY_SQL_ENGINES] : undefined;
  return (engine && ENGINE_SAMPLES[engine]) || SAMPLE;
}

// ── Row edit helpers ────────────────────────────────────────────────────────
// An edit is saved through the row-editor route (`/query/sql/:id/mutate`), the
// same one SQL Discover uses: the execute route runs inside a read-only
// transaction, so an UPDATE sent there can never succeed.

const isScalar = (v: unknown) =>
  v === null || v === undefined || ["string", "number", "boolean"].includes(typeof v);

/** The typed text, given back as the original value's JS type. Empty means NULL. */
function typedValue(text: string, orig: unknown): unknown {
  if (text === "") return null;
  const t = text.trim();
  if (typeof orig === "number" && t !== "" && Number.isFinite(Number(t))) return Number(t);
  if (typeof orig === "boolean") {
    if (t.toLowerCase() === "true") return true;
    if (t.toLowerCase() === "false") return false;
  }
  return text;
}

function stripLeadingComments(query: string): string {
  let s = query.trimStart();
  for (;;) {
    if (s.startsWith("--") || s.startsWith("#")) {
      const n = s.indexOf("\n");
      s = n === -1 ? "" : s.slice(n + 1).trimStart();
    } else if (s.startsWith("/*")) {
      const e = s.indexOf("*/");
      s = e === -1 ? "" : s.slice(e + 2).trimStart();
    } else return s;
  }
}

interface TableRef {
  schema: string | null;
  table: string;
}

const IDENT = String.raw`(?:"(?:[^"]|"")+"|\`(?:[^\`]|\`\`)+\`|[A-Za-z_][\w$]*)`;
const FROM_RE = new RegExp(String.raw`\bfrom\s+(${IDENT})(?:\s*\.\s*(${IDENT}))?`, "i");

/** A quoted identifier is taken as written; a bare one folds the way the engine folds it. */
function identName(token: string, dialect: string | null | undefined): string {
  if (token.startsWith('"')) return token.slice(1, -1).replace(/""/g, '"');
  if (token.startsWith("`")) return token.slice(1, -1).replace(/``/g, "`");
  return dialect === "mysql" ? token : token.toLowerCase();
}

/**
 * The one table a plain SELECT reads, so its rows can be edited. Null for
 * anything whose rows do not map one-to-one onto a table row — a join, a
 * union, a grouping, DISTINCT, or a subquery in FROM.
 */
function detectTable(query: string, dialect: string | null | undefined): TableRef | null {
  const q = stripLeadingComments(query).trim().replace(/;+\s*$/, "");
  if (!/^select\b/i.test(q)) return null;
  if (q.includes(";")) return null;
  if (/\b(join|union|intersect|except|group\s+by|distinct)\b/i.test(q)) return null;
  const m = q.match(FROM_RE);
  if (!m) return null;
  return m[2]
    ? { schema: identName(m[1], dialect), table: identName(m[2], dialect) }
    : { schema: null, table: identName(m[1], dialect) };
}

// ── Row details drawer (editable, Supabase-style) ───────────────────────────

function RowDrawer({
  fields,
  row,
  editable,
  editableFields,
  readOnlyReason,
  saving,
  onSave,
  onClose,
  onOpenSheet,
}: {
  fields: string[];
  row: Record<string, unknown>;
  editable: boolean;
  /** Columns of the backing table that are not its primary key. */
  editableFields: Set<string>;
  readOnlyReason: string | null;
  saving: boolean;
  onSave: (changes: Record<string, string>) => void;
  onClose: () => void;
  onOpenSheet: () => void;
}) {
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f, fmtCell(row[f])])),
  );

  const save = () => {
    const changes: Record<string, string> = {};
    for (const f of fields) {
      if (!isScalar(row[f]) || !editableFields.has(f)) continue; // JSON/object columns are view-only
      if (vals[f] !== fmtCell(row[f])) changes[f] = vals[f];
    }
    onSave(changes);
  };

  const dirtyCount = fields.filter(
    (f) => isScalar(row[f]) && editableFields.has(f) && vals[f] !== fmtCell(row[f]),
  ).length;

  return (
    <div className="flex flex-col h-full">
      {!editable && (
        <div className="mx-4 mt-4 flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-[11px] text-warn">
          <Lock className="mt-0.5 size-3.5 shrink-0" />
          <span>Read-only — {readOnlyReason ?? "this result can't be edited."}</span>
        </div>
      )}
      <ScrollArea className="flex-1 p-4">
        <div className="space-y-3">
          {fields.map((f) => {
            const obj = !isScalar(row[f]);
            const locked = !editable || obj || !editableFields.has(f);
            return (
              <div key={f}>
                <label className="mb-1 flex items-center gap-1.5 text-[11px] text-fg-subtle">
                  <span className="text-muted-foreground">{f}</span>
                  {obj && <span className="text-[11px] text-fg-subtle/70">json</span>}
                </label>
                <Input
                  className="h-8 text-xs"
                  value={vals[f]}
                  placeholder="NULL"
                  disabled={locked}
                  onChange={(e) => setVals((p) => ({ ...p, [f]: e.target.value }))}
                />
              </div>
            );
          })}
        </div>
      </ScrollArea>
      <div className="px-4 pt-3 shrink-0">
        <Button variant="outline" size="sm" className="w-full h-8 text-xs gap-1.5" onClick={onOpenSheet}>
          <Grid3x3 className="h-3.5 w-3.5" />
          Open row in Sheet
        </Button>
      </div>
      <div className="flex shrink-0 gap-2 border-t border-border p-4">
        <Button variant="outline" size="sm" className="flex-1 h-8 text-xs" onClick={onClose}>
          {editable ? "Cancel" : "Close"}
        </Button>
        {editable && (
          <Button
            size="sm"
            className="flex-1 h-8 text-xs gap-1.5"
            onClick={save}
            disabled={saving || dirtyCount === 0}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            Save{dirtyCount > 0 ? ` (${dirtyCount})` : ""}
          </Button>
        )}
      </div>
    </div>
  );
}

export default function SqlConsolePage() {
  const { selectedSource, selectedSourceType, setSelection, setRightPanel, closeRightPanel } =
    useLayoutStore();

  const { data: sourcesPage } = useDataSources();
  // Every connection the labs can query; `sqlSources` is the subset the script
  // library and the statement editor work against.
  const labSources = useMemo(
    () => (sourcesPage?.items ?? []).filter((s) => labEngineOf(s.type) !== null),
    [sourcesPage],
  );
  const sqlSources = useMemo(() => labSources.filter((s) => isSqlConsoleType(s.type)), [labSources]);

  // Active source: sidebar selection wins if the labs can query it, else local pick.
  const sidebarIsLab = !!selectedSource && labEngineOf(selectedSourceType) !== null;
  const [localSource, setLocalSource] = useState<string>("");
  const sourceId = sidebarIsLab ? selectedSource! : localSource;
  const activeSource = labSources.find((s) => s.id === sourceId) ?? null;
  // Which pane is on screen. With nothing picked it is the SQL one, so the
  // script library stays reachable before a connection is.
  const engine = labEngineOf(activeSource?.type ?? (sidebarIsLab ? selectedSourceType : null)) ?? "sql";

  const [sql, setSql] = useState(SAMPLE);
  const [running, setRunning] = useState(false);
  // ── Saved scripts: the console's library ──
  // `savedSql` is the text as the SERVER last saw it, so "unsaved changes" is a
  // comparison and never a flag someone has to remember to clear.
  const [activeScriptId, setActiveScriptId] = useState<string | null>(null);
  const [savedSql, setSavedSql] = useState<string | null>(null);
  const [scriptSearch, setScriptSearch] = useState("");
  const [dialog, setDialog] = useState<
    | null
    | { mode: "saveAs"; title: string; initial: ScriptDraft; sql: string }
    | { mode: "rename"; title: string; initial: ScriptDraft; id: string }
  >(null);
  // One entry per statement of the last run, and which of them is on screen.
  // Everything the result pane reads is derived from that entry, so "the result"
  // and "the statement that produced it" can never drift apart.
  const [runs, setRuns] = useState<StatementRun[]>([]);
  const [activeRun, setActiveRun] = useState(0);
  const [saving, setSaving] = useState(false);
  // Whether the editor has a selection right now, so Run can say what it will do
  // before it is pressed.
  const [hasSelection, setHasSelection] = useState(false);
  // Rows fetched per statement; applies to the next run, not the one on screen.
  const [rowLimit, setRowLimit] = useState(DEFAULT_ROW_LIMIT);
  const textRef = useRef<HTMLTextAreaElement>(null);
  // The editor/result split. The editor owns a pixel height; the result takes
  // whatever is left, so dragging the bar moves both.
  const paneRef = useRef<HTMLDivElement>(null);
  const [editorHeight, setEditorHeight] = useState(DEFAULT_EDITOR_HEIGHT);
  const startResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startY = e.clientY;
      const startHeight = editorHeight;
      // Leave the result enough room for its header and a few rows.
      const max = Math.max(MIN_EDITOR_HEIGHT, (paneRef.current?.clientHeight ?? 600) - 200);
      const move = (ev: PointerEvent) =>
        setEditorHeight(Math.min(max, Math.max(MIN_EDITOR_HEIGHT, startHeight + ev.clientY - startY)));
      const stop = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", stop);
        document.body.style.userSelect = "";
      };
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", stop);
    },
    [editorHeight],
  );

  const shown = runs[activeRun] ?? null;
  const result = shown?.result ?? null;
  const error = shown?.error ?? null;
  const elapsed = shown?.elapsed ?? null;
  const ranQuery = shown?.text ?? "";

  const scriptsQuery = useSqlScripts({ limit: 200 });
  const scripts = useMemo(() => scriptsQuery.data?.items ?? [], [scriptsQuery.data]);
  const visibleScripts = useFilteredScripts(scripts, scriptSearch);
  const createScript = useCreateSqlScript();
  const updateScript = useUpdateSqlScript();
  const deleteScript = useDeleteSqlScript();
  const activeScript = scripts.find((s) => s.id === activeScriptId) ?? null;
  const dirty = savedSql !== null && sql !== savedSql;
  const scriptBusy = createScript.isPending || updateScript.isPending;

  const dialect = activeSource?.type ?? selectedSourceType;
  // Row edits are written as Postgres or MySQL, so a read-only engine has none.
  const canEdit = isSqlSourceType(dialect);

  // An untouched starter follows the connection, so the first Run is not a
  // syntax error in an engine that has no LIMIT. Anything typed is left alone.
  useEffect(() => {
    setSql((current) => (STARTERS.has(current) ? sampleFor(dialect) : current));
  }, [dialect]);
  // The table backing the statement on screen — enables row edits when detectable.
  const tableRef = useMemo(() => (canEdit ? detectTable(ranQuery, sqlDialectOf(dialect)) : null), [canEdit, ranQuery, dialect]);
  // An unqualified table is looked up in the introspected schemas (public first),
  // and its columns tell us the primary key an UPDATE can target.
  const needSchemas = !!sourceId && !!tableRef && !tableRef.schema;
  const schemasQuery = useSqlSchemas(sourceId, needSchemas);
  const editSchema = useMemo(() => {
    if (!tableRef) return null;
    if (tableRef.schema) return tableRef.schema;
    const holders = parseSqlSchemas(schemasQuery.data?.items ?? []).filter((sc) =>
      sc.tables.some((t) => t.name === tableRef.table),
    );
    return (holders.find((sc) => sc.name === "public") ?? holders[0])?.name ?? null;
  }, [tableRef, schemasQuery.data]);
  const tableQuery = useSqlTable(sourceId, editSchema ?? "", tableRef?.table ?? "", !!sourceId && !!tableRef && !!editSchema);
  const editTarget = useMemo(() => {
    if (!tableRef || !editSchema || !tableQuery.data) return null;
    const cols = parseSqlColumns(tableQuery.data);
    return {
      schema: editSchema,
      table: tableRef.table,
      columns: new Set(cols.map((c) => c.name)),
      pk: cols.filter((c) => c.isPrimaryKey).map((c) => c.name),
    };
  }, [tableRef, editSchema, tableQuery.data]);

  // Why the result on screen is read-only, or null when it can be edited.
  const readOnlyReason = useMemo((): string | null => {
    if (!result) return null;
    if (!canEdit) return "this engine is read-only here.";
    if (!tableRef) return "editing needs a plain SELECT from one table (no joins, unions, grouping or DISTINCT).";
    if (schemasQuery.isLoading || tableQuery.isLoading) return "checking the table…";
    if (!editSchema) return `table ${tableRef.table} was not found in this connection's schemas.`;
    if (tableQuery.isError || !editTarget) return "the table's columns could not be read.";
    if (editTarget.pk.length === 0) return "the table has no primary key, so a row can't be targeted safely.";
    const missing = editTarget.pk.filter((k) => !result.fields.includes(k));
    if (missing.length > 0) return `include the primary key (${missing.join(", ")}) in the SELECT to edit rows.`;
    return null;
  }, [result, canEdit, tableRef, schemasQuery.isLoading, tableQuery.isLoading, tableQuery.isError, editSchema, editTarget]);
  const rowsEditable = !!result && readOnlyReason === null;
  const editableFields = useMemo(
    () =>
      new Set(
        rowsEditable && editTarget && result
          ? result.fields.filter((f) => editTarget.columns.has(f) && !editTarget.pk.includes(f))
          : [],
      ),
    [rowsEditable, editTarget, result],
  );

  // Pending inline edits on the result on screen: row index → field → typed text.
  const [edits, setEdits] = useState<Map<number, Record<string, string>>>(new Map());
  const [editingCell, setEditingCell] = useState<{ row: number; field: string } | null>(null);
  const [editValue, setEditValue] = useState("");
  // A new result is a new set of rows; edits against the old one mean nothing.
  useEffect(() => {
    setEdits(new Map());
    setEditingCell(null);
  }, [result]);
  const editCount = useMemo(() => [...edits.values()].reduce((n, ch) => n + Object.keys(ch).length, 0), [edits]);

  const commitCell = useCallback(
    (rowIdx: number, field: string, text: string) => {
      setEditingCell(null);
      const orig = result?.rows[rowIdx]?.[field];
      setEdits((prev) => {
        const next = new Map(prev);
        const ch = { ...(next.get(rowIdx) ?? {}) };
        // Typing the value back is not an edit.
        if (text === fmtCell(orig)) delete ch[field];
        else ch[field] = text;
        if (Object.keys(ch).length === 0) next.delete(rowIdx);
        else next.set(rowIdx, ch);
        return next;
      });
    },
    [result],
  );

  const pickSource = (id: string) => {
    setLocalSource(id);
    const s = labSources.find((x) => x.id === id);
    if (s) setSelection(s.id, s.type);
  };

  /**
   * Run a list of statements in order, one execute call each. A failure stops
   * the batch: the statements after it were written against the state the failed
   * one was meant to leave behind, so running them anyway would be guessing.
   */
  const runStatements = useCallback(
    async (list: string[]) => {
      if (!sourceId) {
        toast.error("Select a data source first");
        return;
      }
      const queries = list.map((q) => q.trim()).filter(Boolean);
      if (queries.length === 0) {
        toast.error("Nothing to run");
        return;
      }
      setRunning(true);
      // Seed every statement up front, so a long script shows what is queued
      // rather than appearing one row at a time.
      let state: StatementRun[] = queries.map((text) => ({
        text,
        status: "pending",
        result: null,
        elapsed: null,
        error: null,
      }));
      setRuns(state);
      setActiveRun(0);
      const at = (i: number, patch: Partial<StatementRun>) => {
        state = state.map((r, j) => (j === i ? { ...r, ...patch } : r));
        setRuns(state);
      };
      try {
        for (let i = 0; i < queries.length; i++) {
          at(i, { status: "running" });
          setActiveRun(i);
          const started = performance.now();
          try {
            const res = await api.query.sql.execute(sourceId, { query: queries[i], maxRows: rowLimit });
            at(i, {
              status: "ok",
              result: parseResult(res),
              elapsed: Math.round(performance.now() - started),
            });
          } catch (e) {
            const msg = isApiError(e) ? e.message : "Query failed";
            state = state.map((r, j) =>
              j === i
                ? { ...r, status: "error" as const, error: msg, elapsed: Math.round(performance.now() - started) }
                : j > i
                  ? { ...r, status: "skipped" as const }
                  : r,
            );
            setRuns(state);
            setActiveRun(i);
            return;
          }
        }
        // Land on the last statement that actually returned columns — after
        // `DROP …; SELECT …` the rows are what somebody is looking for.
        const backwards = [...state].reverse().findIndex((r) => r.result && r.result.fields.length > 0);
        setActiveRun(backwards === -1 ? state.length - 1 : state.length - 1 - backwards);
      } finally {
        setRunning(false);
      }
    },
    [sourceId, rowLimit],
  );

  /** One statement, re-run — used to refresh the table after a row edit. */
  const runQuery = useCallback((query: string) => runStatements([query]), [runStatements]);

  // The statements currently in the editor, so Run can say how many it will run.
  const bufferStatements = useMemo(() => splitStatements(sql, dialect), [sql, dialect]);

  /**
   * Run: the selection when there is one, otherwise the whole editor. Either way
   * the text is split first, so "two statements" is two calls and never the
   * server's `multi_statement` refusal.
   */
  const run = useCallback(() => {
    const el = textRef.current;
    const selected =
      el && el.selectionStart !== el.selectionEnd ? sql.slice(el.selectionStart, el.selectionEnd) : "";
    const target = selected.trim() ? selected : sql;
    const stmts = splitStatements(target, dialect);
    if (stmts.length === 0) {
      toast.error("Nothing to run");
      return;
    }
    runStatements(stmts.map((st) => st.text));
  }, [sql, dialect, runStatements]);

  /** Run only the statement the caret sits in. */
  const runCurrentStatement = useCallback(() => {
    const el = textRef.current;
    const stmt = statementAt(sql, el?.selectionStart ?? sql.length, dialect);
    if (!stmt) {
      toast.error("Nothing to run");
      return;
    }
    runStatements([stmt.text]);
  }, [sql, dialect, runStatements]);

  // ── Script library ────────────────────────────────────────────────────────

  /** Open a saved script: its text becomes the editor, its source the console's. */
  const openScript = useCallback(
    (script: SqlScript) => {
      setSql(script.sql);
      setSavedSql(script.sql);
      setActiveScriptId(script.id);
      setRuns([]);
      setActiveRun(0);
      // A script remembers where it was written; switch to it when that source
      // still exists, and otherwise leave the current pick alone rather than
      // clearing it — a missing connection is a hint gone stale, not a reset.
      if (script.sourceId && sqlSources.some((x) => x.id === script.sourceId)) {
        pickSource(script.sourceId);
      }
    },
    // pickSource closes over sqlSources/setSelection only
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sqlSources],
  );

  const newScript = useCallback(() => {
    setActiveScriptId(null);
    setSavedSql(null);
    setSql("");
    setRuns([]);
    setActiveRun(0);
  }, []);

  /** Create (save-as / duplicate) or rename — one submit path, one 409 handler. */
  const submitDialog = useCallback(
    async (draft: ScriptDraft) => {
      if (!dialog) return;
      try {
        if (dialog.mode === "rename") {
          await updateScript.mutateAsync({
            id: dialog.id,
            body: { name: draft.name, description: draft.description },
          });
          toast.success("Script renamed");
        } else {
          const created = await createScript.mutateAsync({
            name: draft.name,
            description: draft.description,
            sql: dialog.sql,
            sourceId: sourceId || null,
          });
          // Only follow the new script when it is the text on screen — a
          // duplicate of some other script must not hijack the editor.
          if (dialog.sql === sql) {
            setActiveScriptId(created.id);
            setSavedSql(created.sql);
          }
          toast.success(`Saved "${created.name}"`);
        }
        setDialog(null);
      } catch (e) {
        toast.error(isApiError(e) ? e.message : "Could not save the script");
      }
    },
    [dialog, updateScript, createScript, sourceId, sql],
  );

  const openSaveAs = useCallback(
    (from?: SqlScript) => {
      setDialog({
        mode: "saveAs",
        title: from ? "Duplicate script" : "Save script",
        initial: {
          name: from ? `${from.name} copy` : "",
          description: from?.description ?? "",
        },
        sql: from ? from.sql : sql,
      });
    },
    [sql],
  );

  /** Save over the open script; with none open, name it first. */
  const saveScript = useCallback(async () => {
    if (!sql.trim()) {
      toast.error("Nothing to save");
      return;
    }
    if (!activeScriptId) {
      openSaveAs();
      return;
    }
    try {
      await updateScript.mutateAsync({
        id: activeScriptId,
        body: { sql, sourceId: sourceId || null },
      });
      setSavedSql(sql);
      toast.success("Script saved");
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not save the script");
    }
  }, [sql, activeScriptId, openSaveAs, updateScript, sourceId]);

  const removeScript = useCallback(
    async (script: SqlScript) => {
      if (!window.confirm(`Delete "${script.name}"? This cannot be undone.`)) return;
      try {
        await deleteScript.mutateAsync(script.id);
        // The editor keeps the text — deleting the library entry must not also
        // throw away what is on screen.
        if (script.id === activeScriptId) {
          setActiveScriptId(null);
          setSavedSql(null);
        }
        toast.success("Script deleted");
      } catch (e) {
        toast.error(isApiError(e) ? e.message : "Could not delete the script");
      }
    },
    [deleteScript, activeScriptId],
  );

  // ── Persist row edits through the row-editor route, keyed on the primary key ──
  const saveEdits = useCallback(
    async (list: Map<number, Record<string, string>>) => {
      if (!sourceId || !result || !editTarget || !rowsEditable || list.size === 0) return;
      const statements: SqlStatement[] = [];
      for (const [i, changes] of list) {
        const row = result.rows[i];
        if (!row) continue;
        const values = Object.fromEntries(
          Object.entries(changes)
            .filter(([k]) => editableFields.has(k))
            .map(([k, v]) => [k, typedValue(v, row[k])]),
        );
        if (Object.keys(values).length === 0) continue;
        statements.push({
          type: "update",
          schema: editTarget.schema,
          table: editTarget.table,
          values,
          where: Object.fromEntries(editTarget.pk.map((k) => [k, row[k]])),
        });
      }
      if (statements.length === 0) return;
      setSaving(true);
      try {
        let applied = 0;
        // The route takes at most 50 statements per call.
        for (let i = 0; i < statements.length; i += 50) {
          const res = await api.query.sql.mutate(sourceId, { statements: statements.slice(i, i + 50) });
          applied += res.applied ?? 0;
        }
        toast.success(applied === 1 ? "Row updated" : `${applied} rows updated`);
        closeRightPanel();
        // Re-read only the statement on screen, so the rest of a script's results stay.
        const at = activeRun;
        const res = await api.query.sql.execute(sourceId, { query: ranQuery, maxRows: rowLimit });
        setRuns((prev) => prev.map((r, j) => (j === at ? { ...r, result: parseResult(res) } : r)));
      } catch (e) {
        toast.error(isApiError(e) ? e.message : "Failed to update rows");
      } finally {
        setSaving(false);
      }
    },
    [sourceId, result, editTarget, rowsEditable, editableFields, activeRun, ranQuery, rowLimit, closeRightPanel],
  );

  // ── Hand the result (or one row) to the spreadsheet page ──
  const openInSheet = useCallback(
    (rows?: Record<string, unknown>[]) => {
      if (!result) return;
      const data = rows ?? result.rows;
      if (data.length === 0) return;
      try {
        openSheetTab({
          name: activeSource ? `${activeSource.name} — result` : "Query result",
          fields: result.fields,
          rows: data,
          origin: ranQuery.replace(/\s+/g, " ").slice(0, 200),
          backHref: "/sql/console",
          backLabel: "SQL console",
        });
      } catch {
        toast.error("Result too large to open in a sheet");
      }
    },
    [result, activeSource, ranQuery],
  );

  const openRowDrawer = useCallback(
    (row: Record<string, unknown>, index: number) => {
      if (!result) return;
      setRightPanel(
        "Row Details",
        <RowDrawer
          fields={result.fields}
          row={row}
          editable={rowsEditable}
          editableFields={editableFields}
          readOnlyReason={readOnlyReason}
          saving={saving}
          onSave={(changes) => saveEdits(new Map([[index, changes]]))}
          onClose={closeRightPanel}
          onOpenSheet={() => openInSheet([row])}
        />,
      );
    },
    [result, rowsEditable, editableFields, readOnlyReason, saving, saveEdits, setRightPanel, closeRightPanel, openInSheet],
  );

  // Clean up the drawer when leaving the page.
  useEffect(() => () => closeRightPanel(), [closeRightPanel]);

  // Ctrl/Cmd + Enter runs what the Run button would; add Shift to run only the
  // statement under the caret.
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) runCurrentStatement();
      else run();
    }
  };

  // Ctrl/Cmd + S saves the open script. It is a window listener rather than a
  // textarea one because the browser's own Save dialog is what opens otherwise,
  // wherever the focus happens to be on this page.
  useEffect(() => {
    // Only the SQL pane has a script to save; the others keep the browser default.
    if (engine !== "sql") return;
    const onSaveKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        void saveScript();
      }
    };
    window.addEventListener("keydown", onSaveKey);
    return () => window.removeEventListener("keydown", onSaveKey);
  }, [saveScript, engine]);

  // Clear stale results when the source changes.
  useEffect(() => {
    setRuns([]);
    setActiveRun(0);
  }, [sourceId]);

  const exportCsv = () => {
    if (!result || result.rows.length === 0) return;
    downloadCsv({ name: "query-result", fields: result.fields, rows: result.rows });
  };

  const sourceTone: Status | null = activeSource
    ? activeSource.status === "connected"
      ? "ok"
      : activeSource.status === "error"
        ? "error"
        : "warn"
    : null;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header: title + data source picker */}
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-4 pt-4">
        <div className="min-w-0">
          <Eyebrow>data · {engine}</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Query Labs</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Query any connection — SQL, Elasticsearch, MongoDB or a Google Sheet — and keep the SQL worth keeping.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="shrink-0 text-[11px] text-fg-subtle">Data source</span>
          <Select value={sourceId} onValueChange={(v) => pickSource(v ?? "")}>
            <SelectTrigger className="h-8 w-44 text-xs sm:w-56">
              <SelectValue placeholder="Choose a connection…" />
            </SelectTrigger>
            <SelectContent>
              {labSources.length === 0 ? (
                <div className="px-2 py-3 text-xs text-muted-foreground">No queryable sources configured</div>
              ) : (
                LAB_ENGINES.map(({ engine: group, label }) => {
                  const members = labSources.filter((s) => labEngineOf(s.type) === group);
                  if (members.length === 0) return null;
                  return (
                    <div key={group}>
                      <div className="px-2 pb-1 pt-2 text-[11px] text-fg-subtle">{label}</div>
                      {members.map((s) => (
                        <SelectItem key={s.id} value={s.id} className="text-xs">
                          <span className="inline-flex items-center gap-2">
                            <Database className="size-3 text-fg-subtle" />
                            {s.name}
                            <span className="text-[11px] text-fg-subtle">{LAB_TYPE_LABEL[s.type] ?? s.type}</span>
                          </span>
                        </SelectItem>
                      ))}
                    </div>
                  );
                })
              )}
            </SelectContent>
          </Select>
          {activeSource && sourceTone && (
            <StatusPill status={sourceTone} className="w-[74px] justify-center">
              {activeSource.status}
            </StatusPill>
          )}
        </div>
      </div>

      <DiscoverFrame
        crumbs={[engine, activeSource?.name ?? "no connection", "console"]}
        right={
          <span className="hidden text-[11px] text-fg-subtle md:inline">
            <kbd className="rounded border border-border bg-elev-2 px-1 py-px text-[11px]">
              {typeof navigator !== "undefined" && navigator.platform.includes("Mac") ? "⌘" : "Ctrl"}
            </kbd>
            {" + "}
            <kbd className="rounded border border-border bg-elev-2 px-1 py-px text-[11px]">Enter</kbd> to run
          </span>
        }
      >
      {/* A non-SQL connection gets its own pane; `key` drops the previous
          connection's draft and response when the pick changes. */}
      {engine === "elasticsearch" ? (
        <EsConsole key={sourceId} sourceId={sourceId} className="flex-1" />
      ) : engine === "mongodb" ? (
        <MongoLab key={sourceId} sourceId={sourceId} className="flex-1" />
      ) : engine === "sheets" ? (
        <SheetLab key={sourceId} sourceId={sourceId} className="flex-1" />
      ) : (
      /* Body: the script library beside the editor. The rail stays mounted with
          no connection picked — finding a saved script is not a thing that
          needs a database open. */
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <ScriptLibrary
          scripts={visibleScripts}
          loading={scriptsQuery.isLoading}
          activeId={activeScriptId}
          dirty={dirty}
          search={scriptSearch}
          onSearch={setScriptSearch}
          onOpen={openScript}
          onNew={newScript}
          onRename={(sc) =>
            setDialog({
              mode: "rename",
              title: "Rename script",
              initial: { name: sc.name, description: sc.description },
              id: sc.id,
            })
          }
          onDuplicate={(sc) => openSaveAs(sc)}
          onDelete={removeScript}
        />

      {/* Guard: no source picked */}
      {!sourceId ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon={<Database />}
            title="Select a data source to begin"
            description="Pick a connection above (or from the sidebar), then write your query."
          />
        </div>
      ) : (
        // min-w-0: without it a wide result widens this column instead of scrolling.
        <div ref={paneRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Editor: §5.8 toolbar (script name left, actions + inverted Run right) */}
          <div className="shrink-0 border-b border-border">
            <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2 sm:px-4">
              {/* Which script is on screen, and whether it still matches what
                  was saved. */}
              <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-fg-subtle">
                <span className="truncate">{activeScript ? activeScript.name : "Untitled"}</span>
                {activeScript && dirty && <span className="shrink-0 text-warn">· unsaved</span>}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {/* With no connection picked the pane is still SQL; the common
                    dialect is the useful thing to show. An example is added
                    under what is already written — a script is many statements. */}
                <QueryHelpButton
                  type={dialect ?? "postgresql"}
                  context="console"
                  useLabel="Add to editor"
                  onUse={(snippet) =>
                    setSql((current) =>
                      !current.trim() || STARTERS.has(current) ? `${snippet};` : `${current.replace(/\s+$/, "")}\n\n${snippet};`,
                    )
                  }
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setSql("")}
                  disabled={!sql}
                >
                  <Trash2 className="size-3.5" />
                  Clear
                </Button>
                {/* Save writes over the open script; with none open it names
                    one first, so "Save" always means the same thing. */}
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={saveScript}
                  disabled={scriptBusy || !sql.trim()}
                  title={activeScript ? `Save over "${activeScript.name}"` : "Save as a new script"}
                >
                  {scriptBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                  Save
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger className="inline-flex h-7 items-center justify-center rounded-md border border-border-strong px-1.5 text-xs text-muted-foreground outline-none transition-colors hover:bg-elev-2 hover:text-foreground">
                    <ChevronDown className="size-3.5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem
                      className="text-xs"
                      onClick={() => openSaveAs()}
                      disabled={!sql.trim()}
                    >
                      <Save className="mr-2 size-3.5" />
                      Save as new script
                    </DropdownMenuItem>
                    <DropdownMenuItem className="text-xs" onClick={newScript}>
                      <FilePlus2 className="mr-2 size-3.5" />
                      New empty script
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Select value={String(rowLimit)} onValueChange={(v) => setRowLimit(Number(v ?? DEFAULT_ROW_LIMIT))}>
                  <SelectTrigger className="h-7 w-[104px] text-xs" title="Rows fetched per statement">
                    <SelectValue>{(v: string | null) => `${Number(v ?? rowLimit).toLocaleString()} rows`}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {ROW_LIMITS.map((n) => (
                      <SelectItem key={n} value={String(n)} className="text-xs">
                        {n.toLocaleString()} rows
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {/* The label says what pressing it will do: a selection runs by
                    itself, and a script of several statements says how many. */}
                <Button
                  size="sm"
                  className="h-7 text-xs"
                  onClick={run}
                  disabled={running}
                  title="⌘/Ctrl + Enter · add Shift to run only the statement under the cursor"
                >
                  {running ? <Loader2 className="size-3 animate-spin" /> : <Play className="size-3" />}
                  {hasSelection
                    ? "Run selection"
                    : bufferStatements.length > 1
                      ? `Run all (${bufferStatements.length})`
                      : "Run"}
                </Button>
              </div>
            </div>
            <textarea
              ref={textRef}
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={onKeyDown}
              onSelect={(e) => {
                const el = e.currentTarget;
                setHasSelection(el.selectionStart !== el.selectionEnd);
              }}
              onBlur={() => setHasSelection(false)}
              spellCheck={false}
              placeholder="SELECT * FROM ..."
              style={{ height: editorHeight }}
              className="block w-full resize-none bg-transparent px-4 py-3 font-mono text-xs leading-5 text-muted-foreground outline-none placeholder:text-fg-subtle/60 [scrollbar-width:thin]"
            />
          </div>

          {/* Drag to trade height between the editor and the result. */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize editor"
            title="Drag to resize · double-click to reset"
            onPointerDown={startResize}
            onDoubleClick={() => setEditorHeight(DEFAULT_EDITOR_HEIGHT)}
            className="group/split -my-1 flex h-2 shrink-0 cursor-row-resize touch-none items-center justify-center"
          >
            <span className="h-0.5 w-10 rounded-full bg-border-strong transition-colors group-hover/split:bg-primary" />
          </div>

          {/* One chip per statement of the last run — the only place that can say
              which of three statements is the one on screen, and which failed. */}
          {runs.length > 1 && (
            <div className="flex h-9 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border bg-card px-3 sm:px-4 [scrollbar-width:none]">
              <span className="shrink-0 text-[11px] text-fg-subtle">{runs.length} statements</span>
              {runs.map((r, i) => (
                <button
                  key={i}
                  onClick={() => setActiveRun(i)}
                  title={r.error ?? r.text}
                  className={cn(
                    "flex h-6 shrink-0 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors",
                    i === activeRun
                      ? "border-border-strong bg-elev-3 text-foreground"
                      : "border-border text-muted-foreground hover:bg-elev-2 hover:text-foreground",
                  )}
                >
                  <StatusDot status={RUN_TONE[r.status]} pulse={r.status === "running"} />
                  <span className="tabular-nums">{i + 1}</span>
                  <span className="max-w-[140px] truncate text-fg-subtle">{statementLabel(r.text)}</span>
                  {r.status === "skipped" ? (
                    <span className="text-fg-subtle">not run</span>
                  ) : (
                    r.elapsed !== null && <span className="tabular-nums text-fg-subtle">{r.elapsed} ms</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Result meta: duration · rows, then the result's own actions */}
          {(elapsed !== null || result) && (
            <div className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-border bg-elev-2 px-3 text-xs sm:px-4">
              <span className="font-medium text-foreground">Result</span>
              <div className="flex items-center gap-3 tabular-nums text-[11px] text-fg-subtle">
                {result && (
                  <span
                    className={result.truncated ? "text-warn" : undefined}
                    title={
                      result.truncated
                        ? "The query matched more rows than the row limit. Raise the limit beside Run, or add a WHERE or LIMIT/OFFSET."
                        : undefined
                    }
                  >
                    {result.truncated
                      ? `first ${result.rows.length.toLocaleString()} rows · more not shown`
                      : `${result.rows.length.toLocaleString()} rows`}
                  </span>
                )}
                {result && result.rows.length > 0 && (
                  <span
                    className="hidden items-center gap-1 md:inline-flex"
                    title={readOnlyReason ? `Read-only — ${readOnlyReason}` : "Double-click a cell to edit it"}
                  >
                    {readOnlyReason ? (
                      <>
                        <Lock className="size-3" />
                        read-only
                      </>
                    ) : (
                      <>
                        <Pencil className="size-3" />
                        double-click a cell to edit
                      </>
                    )}
                  </span>
                )}
                {elapsed !== null && <span>{elapsed} ms</span>}
                {result && result.rows.length > 0 && (
                  <>
                    <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={exportCsv}>
                      <Download className="size-3.5" />
                      CSV
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 text-xs"
                      onClick={() => openInSheet()}
                      title="Open results in a spreadsheet with formulas"
                    >
                      <Grid3x3 className="size-3.5" />
                      Open in Sheet
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Results */}
          <div className="flex min-h-0 flex-1 flex-col">
            {error ? (
              <div className="space-y-2 p-4">
                {runs.length > 1 && (
                  <p className="text-[11px] text-fg-subtle">
                    Statement {activeRun + 1} of {runs.length} failed
                    {activeRun < runs.length - 1 ? " — the statements after it were not run." : "."}
                  </p>
                )}
                <div className="flex items-start gap-2 rounded-md bg-error/12 px-2.5 py-2 text-error">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  <pre className="whitespace-pre-wrap font-mono text-xs">{error}</pre>
                </div>
                {runs.length > 1 && (
                  <pre className="overflow-x-auto rounded-md bg-elev-2 px-2.5 py-2 font-mono text-[11px] text-muted-foreground">
                    {ranQuery}
                  </pre>
                )}
              </div>
            ) : !result ? (
              <div className="flex flex-1 items-center justify-center">
                <EmptyState icon={<Table2 />} title="Run a query to see results" />
              </div>
            ) : result.rows.length === 0 ? (
              <div className="flex flex-1 items-center justify-center">
                <EmptyState icon={<Table2 />} title="Query returned no rows" />
              </div>
            ) : (
              /* One scroller for both axes: the table's own container would
                  otherwise take the horizontal scroll and unstick the header. */
              <>
              {edits.size > 0 && (
                <div className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-border bg-warn/12 px-3 text-xs sm:px-4">
                  <span className="tabular-nums text-warn">
                    {editCount} {editCount === 1 ? "change" : "changes"} in {edits.size}{" "}
                    {edits.size === 1 ? "row" : "rows"} · {editTarget?.schema}.{editTarget?.table}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 text-xs"
                      disabled={saving}
                      onClick={() => {
                        setEdits(new Map());
                        setEditingCell(null);
                      }}
                    >
                      <Undo2 className="size-3.5" />
                      Discard
                    </Button>
                    <Button size="sm" className="h-6 text-xs" disabled={saving} onClick={() => saveEdits(edits)}>
                      {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                      Save changes
                    </Button>
                  </div>
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-auto [scrollbar-width:thin] [&_[data-slot=table-container]]:overflow-visible">
                <Table className="text-xs">
                  <TableHeader className="sticky top-0 z-10 bg-elev-2">
                    <TableRow className="text-[11px]">
                      <TableHead className="w-8" />
                      <TableHead className="w-12 text-right font-normal text-fg-subtle">#</TableHead>
                      {result.fields.map((f) => (
                        <TableHead key={f} className="whitespace-nowrap font-normal text-fg-subtle">
                          {f}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.rows.map((row, i) => (
                      <TableRow key={i} className="group transition-colors hover:bg-elev-3">
                        <TableCell className="w-8 px-1 text-center align-top">
                          <button
                            className="text-fg-subtle opacity-0 transition-opacity hover:text-primary group-hover:opacity-100"
                            title="Open row details"
                            onClick={() => openRowDrawer(row, i)}
                          >
                            <PanelRightOpen className="size-3.5" />
                          </button>
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-[11px] text-fg-subtle">
                          {i + 1}
                        </TableCell>
                        {result.fields.map((f, fi) => {
                          const pending = edits.get(i)?.[f];
                          const val = pending ?? fmtCell(row[f]);
                          const cellEditable = editableFields.has(f) && isScalar(row[f]);
                          if (editingCell?.row === i && editingCell.field === f) {
                            return (
                              <TableCell key={f} className="p-0.5 align-top">
                                <input
                                  autoFocus
                                  className="h-7 w-full min-w-[120px] border border-primary bg-primary/5 px-1.5 text-xs tabular-nums outline-none"
                                  value={editValue}
                                  placeholder="NULL"
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) => setEditValue(e.target.value)}
                                  onBlur={() => commitCell(i, f, editValue)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") commitCell(i, f, editValue);
                                    else if (e.key === "Escape") setEditingCell(null);
                                    else if (e.key === "Tab") {
                                      e.preventDefault();
                                      commitCell(i, f, editValue);
                                      const next = result.fields.slice(fi + 1).find(
                                        (nf) => editableFields.has(nf) && isScalar(row[nf]),
                                      );
                                      if (next) {
                                        setEditingCell({ row: i, field: next });
                                        setEditValue(edits.get(i)?.[next] ?? fmtCell(row[next]));
                                      }
                                    }
                                  }}
                                />
                              </TableCell>
                            );
                          }
                          return (
                            <TableCell
                              key={f}
                              className={cn(
                                "max-w-[400px] truncate align-top tabular-nums text-muted-foreground",
                                pending !== undefined && "bg-warn/15 text-foreground",
                                cellEditable && "cursor-text",
                              )}
                              title={val}
                              onDoubleClick={
                                cellEditable
                                  ? () => {
                                      setEditingCell({ row: i, field: f });
                                      setEditValue(val);
                                    }
                                  : undefined
                              }
                            >
                              {val || <span className="text-fg-subtle">{pending !== undefined ? "NULL" : "—"}</span>}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              </>
            )}
          </div>
        </div>
      )}
      </div>
      )}
      </DiscoverFrame>

      {dialog && (
        <ScriptSaveDialog
          open
          title={dialog.title}
          initial={dialog.initial}
          saving={scriptBusy}
          sourceName={activeSource?.name ?? null}
          onOpenChange={(o) => {
            if (!o) setDialog(null);
          }}
          onSubmit={submitDialog}
        />
      )}
    </div>
  );
}
