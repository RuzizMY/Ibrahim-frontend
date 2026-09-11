"use client";

import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import {
  Play,
  Database,
  Server,
  Loader2,
  AlertTriangle,
  Table2,
  Download,
  Trash2,
  Clock,
  PanelRightOpen,
  Check,
  Lock,
  Grid3x3,
  Save,
  FilePlus2,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
import { useDataSources } from "@/hooks/api/useDataSources";
import {
  useCreateSqlScript,
  useDeleteSqlScript,
  useSqlScripts,
  useUpdateSqlScript,
} from "@/hooks/api/useSqlScripts";
import type { SqlScript } from "@/lib/api/endpoints/sql-scripts";
import {
  ScriptLibrary,
  ScriptSaveDialog,
  useFilteredScripts,
  type ScriptDraft,
} from "@/components/sql/ScriptLibrary";
import { useLayoutStore } from "@/lib/store";
import { toast } from "@/components/api/toast";
import { downloadCsv, openInSheet as openSheetTab } from "@/lib/sheet-export";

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
  return { fields, rows };
}

const SQL_LABEL: Record<string, string> = { postgresql: "postgres", mysql: "mysql" };

const SAMPLE = "SELECT * FROM information_schema.tables\nLIMIT 100;";

// ── Row edit helpers (build UPDATE for the details drawer) ──────────────────

function quoteIdent(name: string, sourceType?: string | null): string {
  if (sourceType === "mysql") return "`" + name.replace(/`/g, "``") + "`";
  return '"' + name.replace(/"/g, '""') + '"';
}

const isScalar = (v: unknown) =>
  v === null || v === undefined || ["string", "number", "boolean"].includes(typeof v);

/** SET literal: type the new string against the original value's JS type. */
function setLit(newVal: string, orig: unknown): string {
  if (newVal === "") return "NULL";
  if (typeof orig === "number" && /^-?\d+(\.\d+)?$/.test(newVal.trim())) return newVal.trim();
  if (typeof orig === "boolean") {
    const b = newVal.trim().toLowerCase();
    if (b === "true" || b === "false") return b.toUpperCase();
  }
  return `'${newVal.replace(/'/g, "''")}'`;
}

/** WHERE literal for a known original value (used to target the exact row). */
function whereLit(v: unknown): string {
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return `'${String(v).replace(/'/g, "''")}'`;
}

/**
 * Detect the single source table for a plain SELECT, so the row drawer can
 * build an UPDATE. Returns the relation token verbatim (already qualified by
 * the user), or null when the query isn't a safely-updatable single-table SELECT.
 */
function detectTable(query: string): string | null {
  const q = query.trim().replace(/;+\s*$/, "");
  if (!/^select\b/i.test(q)) return null;
  if (/\bjoin\b/i.test(q)) return null;
  // Bail on multiple statements.
  if (q.includes(";")) return null;
  const m = q.match(/\bfrom\s+([`"\w.]+)/i);
  return m ? m[1] : null;
}

// ── Row details drawer (editable, Supabase-style) ───────────────────────────

function RowDrawer({
  fields,
  row,
  editable,
  saving,
  onSave,
  onClose,
  onOpenSheet,
}: {
  fields: string[];
  row: Record<string, unknown>;
  editable: boolean;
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
      if (!isScalar(row[f])) continue; // JSON/object columns are view-only
      if (vals[f] !== fmtCell(row[f])) changes[f] = vals[f];
    }
    onSave(changes);
  };

  const dirtyCount = fields.filter(
    (f) => isScalar(row[f]) && vals[f] !== fmtCell(row[f]),
  ).length;

  return (
    <div className="flex flex-col h-full">
      {!editable && (
        <div className="mx-4 mt-4 flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-500">
          <Lock className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span>Read-only — editing needs a single-table SELECT (no joins).</span>
        </div>
      )}
      <ScrollArea className="flex-1 p-4">
        <div className="space-y-3">
          {fields.map((f) => {
            const obj = !isScalar(row[f]);
            const locked = !editable || obj;
            return (
              <div key={f}>
                <label className="text-xs text-muted-foreground flex items-center gap-1.5 mb-1">
                  <span className="font-mono">{f}</span>
                  {obj && <span className="text-muted-foreground/40 text-[10px]">json</span>}
                </label>
                <Input
                  className="h-8 text-xs font-mono"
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
      <div className="p-4 border-t border-border/40 flex gap-2 shrink-0">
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
  const sqlSources = useMemo(
    () => (sourcesPage?.items ?? []).filter((s) => s.type === "postgresql" || s.type === "mysql"),
    [sourcesPage],
  );

  // Active source: sidebar selection wins if it's a SQL source, else local pick.
  const sidebarIsSql =
    !!selectedSource && (selectedSourceType === "postgresql" || selectedSourceType === "mysql");
  const [localSource, setLocalSource] = useState<string>("");
  const sourceId = sidebarIsSql ? selectedSource! : localSource;
  const activeSource = sqlSources.find((s) => s.id === sourceId) ?? null;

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
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SqlResult | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [ranQuery, setRanQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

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
  // The table backing the *last run* query — enables row edits when detectable.
  const editTable = useMemo(() => detectTable(ranQuery), [ranQuery]);

  const pickSource = (id: string) => {
    setLocalSource(id);
    const s = sqlSources.find((x) => x.id === id);
    if (s) setSelection(s.id, s.type);
  };

  const runQuery = useCallback(
    async (query: string) => {
      if (!sourceId) {
        toast.error("Select a data source first");
        return;
      }
      const q = query.trim();
      if (!q) return;
      setRunning(true);
      setError(null);
      const started = performance.now();
      try {
        const res = await api.query.sql.execute(sourceId, { query: q });
        setResult(parseResult(res));
        setRanQuery(q);
        setElapsed(Math.round(performance.now() - started));
      } catch (e) {
        const msg = isApiError(e) ? e.message : "Query failed";
        setError(msg);
        setResult(null);
        setElapsed(null);
      } finally {
        setRunning(false);
      }
    },
    [sourceId],
  );

  const run = useCallback(() => runQuery(sql), [runQuery, sql]);

  // ── Script library ────────────────────────────────────────────────────────

  /** Open a saved script: its text becomes the editor, its source the console's. */
  const openScript = useCallback(
    (script: SqlScript) => {
      setSql(script.sql);
      setSavedSql(script.sql);
      setActiveScriptId(script.id);
      setResult(null);
      setError(null);
      setElapsed(null);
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
    setResult(null);
    setError(null);
    setElapsed(null);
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

  // ── Persist a single-row edit from the drawer via an UPDATE ──
  const saveRow = useCallback(
    async (original: Record<string, unknown>, changes: Record<string, string>) => {
      if (!sourceId || !editTable || Object.keys(changes).length === 0) return;
      const setParts = Object.entries(changes).map(
        ([k, v]) => `${quoteIdent(k, dialect)} = ${setLit(v, original[k])}`,
      );
      const whereParts = Object.entries(original)
        .filter(([, v]) => isScalar(v))
        .map(([k, v]) =>
          v === null || v === undefined
            ? `${quoteIdent(k, dialect)} IS NULL`
            : `${quoteIdent(k, dialect)} = ${whereLit(v)}`,
        );
      if (whereParts.length === 0) {
        toast.error("No scalar columns to match this row on");
        return;
      }
      const q = `UPDATE ${editTable} SET ${setParts.join(", ")} WHERE ${whereParts.join(" AND ")}`;
      setSaving(true);
      try {
        await api.query.sql.execute(sourceId, { query: q });
        toast.success("Row updated");
        closeRightPanel();
        await runQuery(ranQuery);
      } catch (e) {
        toast.error(isApiError(e) ? e.message : "Failed to update row");
      } finally {
        setSaving(false);
      }
    },
    [sourceId, editTable, dialect, ranQuery, runQuery, closeRightPanel],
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
    (row: Record<string, unknown>) => {
      if (!result) return;
      setRightPanel(
        "Row Details",
        <RowDrawer
          fields={result.fields}
          row={row}
          editable={!!editTable}
          saving={saving}
          onSave={(changes) => saveRow(row, changes)}
          onClose={closeRightPanel}
          onOpenSheet={() => openInSheet([row])}
        />,
      );
    },
    [result, editTable, saving, saveRow, setRightPanel, closeRightPanel, openInSheet],
  );

  // Clean up the drawer when leaving the page.
  useEffect(() => () => closeRightPanel(), [closeRightPanel]);

  // Ctrl/Cmd + Enter runs.
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      run();
    }
  };

  // Ctrl/Cmd + S saves the open script. It is a window listener rather than a
  // textarea one because the browser's own Save dialog is what opens otherwise,
  // wherever the focus happens to be on this page.
  useEffect(() => {
    const onSaveKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        void saveScript();
      }
    };
    window.addEventListener("keydown", onSaveKey);
    return () => window.removeEventListener("keydown", onSaveKey);
  }, [saveScript]);

  // Clear stale results when the source changes.
  useEffect(() => {
    setResult(null);
    setError(null);
    setElapsed(null);
  }, [sourceId]);

  const exportCsv = () => {
    if (!result || result.rows.length === 0) return;
    downloadCsv({ name: "query-result", fields: result.fields, rows: result.rows });
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header: title + data source picker */}
      <div className="bg-card border-b border-border px-4 py-3 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <Server className="h-4 w-4 text-primary" />
            <h1 className="text-sm font-bold tracking-tight">SQL Console</h1>
          </div>
          <span className="text-muted-foreground text-xs shrink-0">Data source</span>
          <Select value={sourceId} onValueChange={(v) => pickSource(v ?? "")}>
            <SelectTrigger className="h-8 text-xs w-56">
              <SelectValue placeholder="Choose a SQL connection…" />
            </SelectTrigger>
            <SelectContent>
              {sqlSources.length === 0 ? (
                <div className="px-2 py-3 text-xs text-muted-foreground">No SQL sources configured</div>
              ) : (
                sqlSources.map((s) => (
                  <SelectItem key={s.id} value={s.id} className="text-xs">
                    <span className="inline-flex items-center gap-2">
                      <Database className="h-3 w-3 text-sky-400/70" />
                      {s.name}
                      <span className="font-mono text-[9px] text-muted-foreground/70">
                        {SQL_LABEL[s.type] ?? s.type}
                      </span>
                    </span>
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
          {activeSource && (
            <Badge
              variant="outline"
              className={
                activeSource.status === "connected"
                  ? "border-emerald-500 text-emerald-500"
                  : activeSource.status === "error"
                    ? "border-destructive text-destructive"
                    : "border-amber-500 text-amber-500"
              }
            >
              {activeSource.status}
            </Badge>
          )}
        </div>
        <div className="text-[11px] text-muted-foreground shrink-0 hidden md:block">
          <kbd className="px-1.5 py-0.5 bg-muted rounded-md font-mono border border-border">
            {typeof navigator !== "undefined" && navigator.platform.includes("Mac") ? "⌘" : "Ctrl"}
          </kbd>{" "}
          +{" "}
          <kbd className="px-1.5 py-0.5 bg-muted rounded-md font-mono border border-border">Enter</kbd>{" "}
          to run
        </div>
      </div>

      {/* Body: the script library beside the editor. The rail stays mounted with
          no connection picked — finding a saved script is not a thing that
          needs a database open. */}
      <div className="flex flex-1 min-h-0">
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
          <div className="flex flex-col items-center gap-3 text-center px-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
              <Database className="h-6 w-6 text-muted-foreground" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">Select a data source to begin</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                Pick a PostgreSQL or MySQL connection above (or from the sidebar), then write your query.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col flex-1 min-h-0">
          {/* Editor */}
          <div className="border-b border-border bg-card shrink-0">
            <textarea
              ref={textRef}
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={onKeyDown}
              spellCheck={false}
              placeholder="SELECT * FROM ..."
              className="w-full h-40 resize-none bg-transparent px-4 py-3 font-mono text-sm text-foreground outline-none placeholder:text-muted-foreground [scrollbar-width:thin]"
            />
            <div className="flex items-center justify-between px-4 py-2 border-t border-border/60">
              <div className="flex items-center gap-2">
                <Button size="sm" className="h-8" onClick={run} disabled={running}>
                  {running ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="mr-2 h-4 w-4" />
                  )}
                  Run
                </Button>
                {/* Save writes over the open script; with none open it names
                    one first, so "Save" always means the same thing. */}
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={saveScript}
                  disabled={scriptBusy || !sql.trim()}
                  title={activeScript ? `Save over "${activeScript.name}"` : "Save as a new script"}
                >
                  {scriptBusy ? (
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-3.5 w-3.5" />
                  )}
                  Save
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger className="inline-flex h-8 items-center justify-center rounded-md border border-border px-2 text-xs outline-none hover:bg-accent">
                    <ChevronDown className="h-3.5 w-3.5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-48">
                    <DropdownMenuItem
                      className="text-xs"
                      onClick={() => openSaveAs()}
                      disabled={!sql.trim()}
                    >
                      <Save className="mr-2 h-3.5 w-3.5" />
                      Save as new script
                    </DropdownMenuItem>
                    <DropdownMenuItem className="text-xs" onClick={newScript}>
                      <FilePlus2 className="mr-2 h-3.5 w-3.5" />
                      New empty script
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={() => setSql("")}
                  disabled={!sql}
                >
                  <Trash2 className="mr-2 h-3.5 w-3.5" />
                  Clear
                </Button>
                {/* Which script is on screen, and whether it still matches what
                    was saved. */}
                <span className="ml-1 truncate text-xs text-muted-foreground">
                  {activeScript ? (
                    <>
                      {activeScript.name}
                      {dirty && <span className="ml-1 text-amber-500">• unsaved</span>}
                    </>
                  ) : (
                    "Untitled"
                  )}
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                {elapsed !== null && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {elapsed} ms
                  </span>
                )}
                {result && (
                  <span className="tabular-nums">{result.rows.length} rows</span>
                )}
                {result && result.rows.length > 0 && (
                  <>
                    <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={exportCsv}>
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      CSV
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => openInSheet()}
                      title="Open results in a spreadsheet with formulas"
                    >
                      <Grid3x3 className="mr-1.5 h-3.5 w-3.5" />
                      Open in Sheet
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Results */}
          <div className="flex-1 min-h-0 flex flex-col">
            {error ? (
              <div className="p-4">
                <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <pre className="whitespace-pre-wrap font-mono text-xs">{error}</pre>
                </div>
              </div>
            ) : !result ? (
              <div className="flex flex-1 items-center justify-center text-muted-foreground">
                <div className="flex flex-col items-center gap-2 text-center">
                  <Table2 className="h-10 w-10 opacity-20" />
                  <p className="text-sm">Run a query to see results</p>
                </div>
              </div>
            ) : result.rows.length === 0 ? (
              <div className="flex flex-1 items-center justify-center text-muted-foreground">
                <div className="flex flex-col items-center gap-2 text-center">
                  <Table2 className="h-10 w-10 opacity-20" />
                  <p className="text-sm">Query returned no rows</p>
                </div>
              </div>
            ) : (
              <ScrollArea className="flex-1">
                <Table>
                  <TableHeader className="sticky top-0 bg-background z-10 shadow-sm">
                    <TableRow>
                      <TableHead className="w-8" />
                      <TableHead className="w-12 text-right text-muted-foreground">#</TableHead>
                      {result.fields.map((f) => (
                        <TableHead key={f} className="whitespace-nowrap font-mono text-xs">
                          {f}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.rows.map((row, i) => (
                      <TableRow key={i} className="group hover:bg-muted/50">
                        <TableCell className="w-8 px-1 text-center align-top">
                          <button
                            className="text-muted-foreground/30 hover:text-primary opacity-0 group-hover:opacity-100 transition-opacity"
                            title="Open row details"
                            onClick={() => openRowDrawer(row)}
                          >
                            <PanelRightOpen className="h-3.5 w-3.5" />
                          </button>
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                          {i + 1}
                        </TableCell>
                        {result.fields.map((f) => {
                          const val = fmtCell(row[f]);
                          return (
                            <TableCell
                              key={f}
                              className="font-mono text-xs align-top max-w-[400px] truncate"
                              title={val}
                            >
                              {val || <span className="text-muted-foreground">—</span>}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollArea>
            )}
          </div>
        </div>
      )}
      </div>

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
