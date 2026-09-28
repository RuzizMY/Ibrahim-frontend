"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { JsonViewer } from "@/components/ui/json-viewer";
import { QueryState } from "@/components/api/QueryState";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Leaf, Play, RefreshCw, ChevronLeft, ChevronRight, LayoutList, Braces, Pencil, Check, X, Code2, Expand, SlidersHorizontal } from "lucide-react";
import { api } from "@/lib/api";
import type { MongoFindInput, MongoUpdateInput } from "@/lib/api/endpoints/query";
import { toast } from "@/components/api/toast";
import { cn } from "@/lib/utils";
import { FilterBar } from "@/components/query/FilterBar";
import { ResultExportButtons } from "@/components/query/ResultExportButtons";
import { ResultGrid, type GridColumn } from "@/components/query/ResultGrid";
import { DiscoverToolbar, ToolbarTitle, ToolbarSpacer, ToolbarDivider, ToolbarCount } from "@/components/query/DiscoverToolbar";
import type { ResultSet } from "@/lib/sheet-export";
import { useQueryFilters } from "@/hooks/useQueryFilters";
import { inferFieldType, toMongoFilter, toMongoSort, type FieldDef, type FilterCond } from "@/lib/query-filter";
import { RecordDrawer, type RecordFieldDef } from "@/components/query/RecordDrawer";
import {
  CellExpandButton,
  ValueEditorDialog,
  isExpandableText,
} from "@/components/query/ValueEditor";
import { useLayoutStore } from "@/lib/store";

// ---- Defensive parsers (proxy response is `unknown`) ------------------------

type MongoDoc = Record<string, unknown>;

/** Mongo find responses vary by proxy: array, {items}, {documents}, or {data}. */
function parseDocs(res: unknown): MongoDoc[] {
  if (Array.isArray(res)) return res as MongoDoc[];
  if (res && typeof res === "object") {
    const o = res as Record<string, unknown>;
    for (const key of ["items", "documents", "data", "results"]) {
      if (Array.isArray(o[key])) return o[key] as MongoDoc[];
    }
  }
  return [];
}

/** Union of top-level keys across docs, `_id` first, capped for a sane grid. */
function deriveColumns(docs: MongoDoc[]): string[] {
  const seen = new Set<string>();
  for (const doc of docs) {
    if (doc && typeof doc === "object") {
      for (const k of Object.keys(doc)) seen.add(k);
    }
  }
  const cols = [...seen];
  cols.sort((a, b) => (a === "_id" ? -1 : b === "_id" ? 1 : 0));
  return cols.slice(0, 30);
}

/** Render a cell value compactly; objects/arrays fall back to JSON. */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Editable-cell text: scalars raw, objects/arrays as JSON so they round-trip. */
function editText(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

/** Parse an edited cell back to a typed value (numbers/bools/objects via JSON). */
function parseValue(raw: string): unknown {
  const t = raw.trim();
  if (t === "") return "";
  try {
    return JSON.parse(t);
  } catch {
    return raw;
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const PAGE_SIZE = 50;

/**
 * One Mongo Discover tab. Source + collection arrive as props, so several
 * instances stay mounted at once, each keeping its own filters, page and
 * in-progress cell/document edits.
 */
export function MongoDiscoverView({ sourceId, collection }: { sourceId: string; collection: string }) {
  const [page, setPage] = useState(0);
  const [view, setView] = useState("table");
  const [openDocIndex, setOpenDocIndex] = useState<number | null>(null);
  // See SqlDiscoverView: re-expanding the document already under the cursor is
  // not a state change, so a closed drawer would never re-open. Counting the
  // clicks makes each one an edit the effect can see.
  const [expandNonce, setExpandNonce] = useState(0);
  const openDoc = (i: number) => { setOpenDocIndex(i); setExpandNonce((n) => n + 1); };
  // Selector-scoped on purpose: destructuring the whole store subscribes this
  // view to every panel change, so opening the drawer would re-render it.
  const setRightPanel = useLayoutStore((s) => s.setRightPanel);
  const closeRightPanel = useLayoutStore((s) => s.closeRightPanel);

  // Raw-JSON escape hatch: the structured bar covers the common cases, this
  // keeps `$expr`, `$elemMatch`, etc. reachable. Editor state (uncommitted)
  // vs. `submitted` (drives the request).
  const [rawMode, setRawMode] = useState(false);
  const [filterText, setFilterText] = useState("{}");
  const [sortText, setSortText] = useState("");
  const [submitted, setSubmitted] = useState<{ filter: MongoDoc; sort?: MongoDoc; nonce: number }>(
    { filter: {}, nonce: 0 },
  );

  // Selection — Mongo has no bulk write path, so a checked row is an export
  // scope and nothing else.
  const [selectedDocs, setSelectedDocs] = useState<Set<string>>(new Set());

  // Editing state
  const [editingCell, setEditingCell] = useState<{ row: number; col: string } | null>(null);
  const [cellValue, setCellValue] = useState("");
  const [editingDoc, setEditingDoc] = useState<number | null>(null);
  const [docText, setDocText] = useState("");
  // The value open in the full-size editor. A grid cell clips a nested document
  // to one line of JSON, which is the one shape you cannot read that way.
  const [expandedCell, setExpandedCell] = useState<{ row: number; col: string; text: string } | null>(null);
  // The whole document, opened from the JSON view's inline editor.
  const [expandedDoc, setExpandedDoc] = useState(false);

  const filterCtl = useQueryFilters({
    onApply: () => {
      setEditingCell(null);
      setEditingDoc(null);
      setPage(0);
    },
  });
  const { filters: appliedFilters, sorts: appliedSorts } = filterCtl.appliedQuery;

  const findBody: MongoFindInput = {
    collection,
    // No schema to type values against — the compiler auto-detects numeric and
    // boolean literals so `qty > 10` doesn't compare against the string "10".
    filter: rawMode ? submitted.filter : toMongoFilter(appliedFilters),
    sort: rawMode ? submitted.sort : toMongoSort(appliedSorts),
    limit: PAGE_SIZE,
    skip: page * PAGE_SIZE,
  };

  const q = useQuery({
    queryKey: rawMode
      ? ["mongo-find", sourceId, collection, "raw", submitted.nonce, page]
      : ["mongo-find", sourceId, collection, appliedFilters, appliedSorts, page],
    queryFn: () => api.query.mongo.find(sourceId, findBody),
  });

  const docs = useMemo(() => parseDocs(q.data), [q.data]);
  const columns = useMemo(() => deriveColumns(docs), [docs]);

  // Column picker for the filter bar, typed by sampling the current page.
  const fields = useMemo<FieldDef[]>(
    () =>
      columns.map((name) => {
        const sample = docs.find((d) => d[name] !== null && d[name] !== undefined)?.[name];
        return { name, type: sample === undefined ? undefined : inferFieldType(sample) };
      }),
    [columns, docs],
  );

  const updateM = useMutation({
    mutationFn: (body: MongoUpdateInput) => api.query.mongo.update(sourceId, body),
    onSuccess: (res) => {
      if (res.matched === 0) toast.error("No document matched the _id");
      else toast.success(`Updated ${res.modified} document${res.modified === 1 ? "" : "s"}`);
      q.refetch();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Update failed"),
  });

  /** Raw-JSON mode only — parse the two editors and commit them. */
  const run = () => {
    let filter: MongoDoc = {};
    let sort: MongoDoc | undefined;
    try {
      filter = filterText.trim() ? JSON.parse(filterText) : {};
    } catch {
      toast.error("Filter is not valid JSON");
      return;
    }
    if (sortText.trim()) {
      try {
        sort = JSON.parse(sortText);
      } catch {
        toast.error("Sort is not valid JSON");
        return;
      }
    }
    setEditingCell(null);
    setEditingDoc(null);
    setPage(0);
    setSubmitted((s) => ({ filter, sort, nonce: s.nonce + 1 }));
  };

  // ---- Editing helpers ------------------------------------------------------

  const beginCell = (row: number, col: string, current: unknown) => {
    if (col === "_id") return; // immutable
    setEditingCell({ row, col });
    setCellValue(editText(current));
  };

  /**
   * Write one field. Split out of `commitCell` so the inline input and the
   * full-size editor share ONE update path — a second `$set` caller would be a
   * second place for "what counts as unchanged" to drift.
   */
  const commitCellValue = (rowIndex: number, col: string, raw: string) => {
    const doc = docs[rowIndex];
    const id = doc?._id;
    if (id === undefined || id === null) {
      toast.error("Document has no _id; cannot update");
      return;
    }
    const value = parseValue(raw);
    if (same(value, doc[col])) return; // unchanged
    updateM.mutate({ collection, filter: { _id: id }, set: { [col]: value } });
  };

  const commitCell = () => {
    if (!editingCell) return;
    const { row, col } = editingCell;
    setEditingCell(null);
    commitCellValue(row, col, cellValue);
  };

  const beginDoc = (row: number, doc: MongoDoc) => {
    setEditingDoc(row);
    setDocText(JSON.stringify(doc, null, 2));
  };

  // ---- Document drawer ------------------------------------------------------
  //
  // The grid caps itself at 30 columns and truncates every cell, so a document
  // is only ever half-readable there. Clicking a row opens the whole thing in
  // the right panel — the Elasticsearch Discover behaviour, over Mongo.

  // The panel stores a ReactNode, so the callbacks inside it are closures taken
  // at open time. A ref keeps "filter for this value" appending to the filters
  // that are applied NOW rather than the ones that were applied when it opened.
  const appliedRef = useRef({ filters: appliedFilters, sorts: appliedSorts });
  appliedRef.current = { filters: appliedFilters, sorts: appliedSorts };

  const drawerFields = useMemo<RecordFieldDef[]>(
    () =>
      fields.map((f) => ({
        name: f.name,
        type: f.type,
        // `_id` is the update key, so filtering on it from the drawer is fine
        // but editing it is not — the grid already refuses that.
        isPrimaryKey: f.name === "_id",
      })),
    [fields],
  );

  // useQueryFilters returns a new object on every render, so depending on it
  // directly would make this callback — and the panel effect below — unstable,
  // which is an infinite setRightPanel → render → effect loop.
  const filterCtlRef = useRef(filterCtl);
  filterCtlRef.current = filterCtl;
  const rawModeRef = useRef(rawMode);
  rawModeRef.current = rawMode;

  const addFilterFromDoc = useCallback((cond: FilterCond) => {
    // Raw mode has no structured filter list to append to; switching the reader
    // out of their hand-written query would throw it away.
    if (rawModeRef.current) {
      toast.error("Switch to Basic mode to filter from a document");
      return;
    }
    setPage(0);
    filterCtlRef.current.load({
      filters: [...appliedRef.current.filters, cond],
      sorts: appliedRef.current.sorts,
    });
  }, []);

  // Re-push the panel whenever the page's documents change, so a drawer left
  // open across a refetch shows the current document rather than a stale copy.
  useEffect(() => {
    if (openDocIndex === null) return;
    if (docs.length === 0) {
      setOpenDocIndex(null);
      closeRightPanel();
      return;
    }
    setRightPanel(
      "Document",
      <RecordDrawer
        noun="document"
        records={docs}
        index={Math.min(openDocIndex, docs.length - 1)}
        fields={drawerFields}
        meta={[{ label: "collection", value: collection }]}
        onAddFilter={addFilterFromDoc}
        onIndexChange={setOpenDocIndex}
        onEdit={(i) => {
          // Editing lives in the JSON tab; the drawer hands off rather than
          // becoming a second write path for the same document.
          setOpenDocIndex(null);
          closeRightPanel();
          setView("json");
          beginDoc(i, docs[i]);
        }}
      />,
    );
    // `beginDoc` is a plain closure over setState only — stable in practice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openDocIndex, expandNonce, docs, drawerFields, collection, addFilterFromDoc]);

  // Leaving the tab (or switching collection) must not leave a document from a
  // collection nobody is looking at pinned open.
  useEffect(() => () => closeRightPanel(), [closeRightPanel]);

  const commitDoc = (orig: MongoDoc) => {
    let next: MongoDoc;
    try {
      next = JSON.parse(docText);
    } catch {
      toast.error("Document is not valid JSON");
      return;
    }
    const id = orig._id;
    if (id === undefined || id === null) {
      toast.error("Document has no _id; cannot update");
      return;
    }
    const set: Record<string, unknown> = {};
    const unset: string[] = [];
    for (const k of Object.keys(next)) {
      if (k === "_id") continue;
      if (!same(next[k], orig[k])) set[k] = next[k];
    }
    for (const k of Object.keys(orig)) {
      if (k === "_id") continue;
      if (!(k in next)) unset.push(k);
    }
    setEditingDoc(null);
    if (Object.keys(set).length === 0 && unset.length === 0) {
      toast.info("No changes to save");
      return;
    }
    updateM.mutate({
      collection,
      filter: { _id: id },
      set: Object.keys(set).length ? set : undefined,
      unset: unset.length ? unset : undefined,
    });
  };

  const atLastPage = docs.length < PAGE_SIZE;

  /**
   * Export payload for CSV / Sheet — the current page as returned. Columns are
   * the full key union, not the 30 the grid shows, so exporting never drops a
   * field silently. Nested values keep their JSON.
   */
  const buildExportSet = useCallback((): ResultSet | null => {
    if (docs.length === 0) return null;
    // Checked rows are an export scope; nothing checked means the whole page.
    const scope = selectedDocs.size
      ? docs.filter((d, i) => selectedDocs.has(d?._id === undefined || d?._id === null ? `#${i}` : String(d._id)))
      : docs;
    if (scope.length === 0) return null;
    const seen = new Set<string>();
    for (const d of scope) {
      if (d && typeof d === "object") for (const k of Object.keys(d)) seen.add(k);
    }
    const fields = [...seen].sort((a, b) => (a === "_id" ? -1 : b === "_id" ? 1 : 0));
    return {
      name: collection,
      fields,
      rows: scope,
      origin: `${collection} · page ${page + 1} · ${
        rawMode ? JSON.stringify(submitted.filter) : `${appliedFilters.length} filter(s)`
      }`,
      backHref: "/mongo/discover",
      backLabel: "Mongo Discover",
    };
  }, [docs, selectedDocs, collection, page, rawMode, submitted.filter, appliedFilters]);

  /**
   * A document's grid identity. `_id` is the update key everywhere else in this
   * view, so it is the identity here too; a document without one falls back to
   * its position, which is stable for as long as the page is.
   */
  const docId = (doc: MongoDoc, i: number) =>
    doc?._id === undefined || doc?._id === null ? `#${i}` : String(doc._id);

  // A page of new documents is a new set of rows — keeping the old ids checked
  // would export something the reader is no longer looking at.
  useEffect(() => { setSelectedDocs((prev) => (prev.size ? new Set() : prev)); }, [docs]);

  const gridColumns: GridColumn<MongoDoc>[] = columns.map((c) => ({
    key: c,
    cellClassName: (_doc, i) =>
      cn(
        "tabular-nums group/cell relative",
        c !== "_id" && !(editingCell?.row === i && editingCell.col === c) && "cursor-text hover:bg-muted/40",
      ),
    // `_id` is the filter this view updates by, so it is not editable.
    onCellDoubleClick: (doc, i, e) => {
      e.stopPropagation();
      if (c === "_id") return;
      beginCell(i, c, doc[c]);
    },
    render: (doc, i) => {
      if (editingCell?.row === i && editingCell.col === c) {
        return (
          <>
            <Input
              autoFocus
              value={cellValue}
              onChange={(e) => setCellValue(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onBlur={commitCell}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitCell();
                if (e.key === "Escape") setEditingCell(null);
              }}
              className="h-6 text-xs tabular-nums pl-1 pr-6"
            />
            <CellExpandButton
              title="Open in editor"
              className="opacity-100"
              onClick={() => setExpandedCell({ row: i, col: c, text: cellValue })}
            />
          </>
        );
      }
      const text = cellText(doc[c]);
      return (
        <>
          <span className="tabular-nums">{text}</span>
          {/* `_id` expands too — it is read-only everywhere, and a compound one
              is exactly the value the grid cannot show. */}
          {isExpandableText(text) && (
            <CellExpandButton
              title={c === "_id" ? "View value" : "Expand value"}
              onClick={() => setExpandedCell({ row: i, col: c, text: editText(doc[c]) })}
            />
          )}
        </>
      );
    },
  }));

  return (
    <div className="flex h-full w-full flex-col">
      {/* Toolbar — same strip as SQL / ES Discover */}
      <DiscoverToolbar>
        <ToolbarTitle icon={Leaf} segments={[collection]} badge="mongo" />
        <ToolbarSpacer />
        <div className="flex items-center gap-1.5">
          {/* Mode switch — the active segment is the mode you are in, so there is
              no ambiguity about which filter editor is showing. */}
          <div
            role="group"
            aria-label="Filter mode"
            className="flex items-center gap-0.5 rounded-md border border-border/60 bg-muted/30 p-0.5"
          >
            <Button
              variant={rawMode ? "ghost" : "secondary"}
              size="sm"
              aria-pressed={!rawMode}
              className="h-7 px-2 text-xs gap-1.5"
              onClick={() => setRawMode(false)}
              title="Basic — structured filter and sort builder"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Basic
            </Button>
            <Button
              variant={rawMode ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={rawMode}
              className="h-7 px-2 text-xs gap-1.5"
              onClick={() => setRawMode(true)}
              title="Advanced — raw JSON filter and sort ($expr, $elemMatch, …)"
            >
              <Code2 className="h-3.5 w-3.5" />
              Advanced
            </Button>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => q.refetch()} disabled={q.isFetching}>
            <RefreshCw className={cn("h-3.5 w-3.5", q.isFetching && "animate-spin")} />
          </Button>
          <ToolbarDivider />
          <ToolbarCount>
            {docs.length} doc{docs.length === 1 ? "" : "s"} · page {page + 1}
          </ToolbarCount>
          <ResultExportButtons getResult={buildExportSet} disabled={docs.length === 0} />
        </div>
      </DiscoverToolbar>

      {/* Query bar — structured filter + sort, or the raw JSON escape hatch */}
      {rawMode ? (
        <div className="border-b border-border px-4 sm:px-6 py-3 space-y-2 shrink-0">
          <div className="flex flex-wrap items-start gap-2 md:flex-nowrap">
            <div className="min-w-0 flex-1 basis-full md:basis-0 space-y-1">
              <span className="text-[11px] text-muted-foreground">Filter (JSON)</span>
              <Input
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && run()}
                placeholder='{ "status": "active" }'
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="min-w-0 flex-1 md:w-64 md:flex-none space-y-1">
              <span className="text-[11px] text-muted-foreground">Sort (JSON)</span>
              <Input
                value={sortText}
                onChange={(e) => setSortText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && run()}
                placeholder='{ "createdAt": -1 }'
                className="h-8 text-xs font-mono"
              />
            </div>
            <Button size="sm" className="mt-[18px]" onClick={run} disabled={q.isFetching}>
              <Play className="h-3.5 w-3.5" />
              Run
            </Button>
          </div>
        </div>
      ) : (
        <FilterBar control={filterCtl} fields={fields} className="px-6" emptyText="No filters or sort applied" />
      )}

      {/* Results */}
      <div className="flex-1 min-h-0 flex flex-col">
        <QueryState
          isLoading={q.isLoading}
          isError={q.isError}
          error={q.error}
          isEmpty={docs.length === 0}
          emptyIcon={Leaf}
          emptyTitle="No documents"
          emptyText="This query returned no documents."
          onRetry={() => q.refetch()}
        >
          <Tabs value={view} onValueChange={(v) => setView(v ?? "table")} className="flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between border-b border-border bg-card shrink-0 px-4 py-2">
              <TabsList>
                <TabsTrigger value="table" className="px-3 text-xs">
                  <LayoutList className="size-3.5" />
                  Table
                </TabsTrigger>
                <TabsTrigger value="json" className="px-3 text-xs">
                  <Braces className="size-3.5" />
                  JSON
                </TabsTrigger>
              </TabsList>
              <span className="text-[11px] text-muted-foreground">
                Expand a row to read it · double-click a cell to edit
              </span>
            </div>

            {/* Table view */}
            <TabsContent value="table" className="flex-1 min-h-0 mt-0 flex flex-col">
              <ResultGrid
                rows={docs}
                columns={gridColumns}
                rowId={docId}
                startIndex={page * PAGE_SIZE}
                selected={selectedDocs}
                onSelectedChange={setSelectedDocs}
                expandedId={openDocIndex === null ? null : docId(docs[openDocIndex] ?? {}, openDocIndex)}
                onExpand={(_doc, i) => openDoc(i)}
              />
            </TabsContent>

            {/* JSON view */}
            <TabsContent value="json" className="flex-1 min-h-0 mt-2">
              <ScrollArea className="h-full">
                <div className="px-6 pb-6 space-y-2">
                  {docs.map((doc, i) => {
                    const isEditing = editingDoc === i;
                    return (
                      <div key={i} className="rounded-md border border-border/60 bg-muted/30 p-3">
                        {isEditing ? (
                          <div className="space-y-2">
                            <Textarea
                              autoFocus
                              value={docText}
                              onChange={(e) => setDocText(e.target.value)}
                              rows={Math.min(20, docText.split("\n").length + 1)}
                              className="text-xs font-mono"
                            />
                            <div className="flex justify-end gap-2">
                              <Button variant="ghost" size="sm" onClick={() => setExpandedDoc(true)}>
                                <Expand className="h-3.5 w-3.5" />
                                Expand
                              </Button>
                              <Button variant="outline" size="sm" onClick={() => setEditingDoc(null)}>
                                <X className="h-3.5 w-3.5" />
                                Cancel
                              </Button>
                              <Button size="sm" disabled={updateM.isPending} onClick={() => commitDoc(doc)}>
                                <Check className="h-3.5 w-3.5" />
                                Save
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="relative group">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="absolute right-0 top-0 h-6 w-6 opacity-0 group-hover:opacity-100"
                              onClick={() => beginDoc(i, doc)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <JsonViewer data={doc} initiallyExpanded={false} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </QueryState>

        {/* Pagination */}
        <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0 || q.isFetching}
            onClick={() => {
              setEditingCell(null);
              setEditingDoc(null);
              setPage((p) => Math.max(0, p - 1));
            }}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Prev
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={atLastPage || q.isFetching}
            onClick={() => {
              setEditingCell(null);
              setEditingDoc(null);
              setPage((p) => p + 1);
            }}
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* ══ Full-size value editor ══
          One field, through `commitCellValue` — the same `$set` the inline
          input issues. `_id` opens read-only: it is the update filter. */}
      {expandedCell && (
        <ValueEditorDialog
          open
          field={expandedCell.col}
          context={collection}
          // No column type on purpose. A Mongo field is not declared json, and
          // `parseValue` already falls back to the raw string when a value does
          // not parse — so malformed JSON here is a warning, never a refusal.
          initial={expandedCell.text}
          readOnly={expandedCell.col === "_id"}
          onSave={(text) => {
            commitCellValue(expandedCell.row, expandedCell.col, text);
            setExpandedCell(null);
            setEditingCell(null);
          }}
          onClose={() => setExpandedCell(null)}
        />
      )}

      {/* ══ Whole document ══
          Writes the draft only; the JSON view's own Save still diffs it into
          `$set`/`$unset`, so expanding never becomes a second write path. */}
      {expandedDoc && editingDoc !== null && (
        <ValueEditorDialog
          open
          field="document"
          context={`${collection} · the panel's Save still applies it`}
          columnType="json"
          initial={docText}
          onSave={(text) => { setDocText(text); setExpandedDoc(false); }}
          onClose={() => setExpandedDoc(false)}
        />
      )}
    </div>
  );
}
