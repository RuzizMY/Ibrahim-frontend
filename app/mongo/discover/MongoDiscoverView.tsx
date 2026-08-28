"use client";

import { useCallback, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { JsonViewer } from "@/components/ui/json-viewer";
import { QueryState } from "@/components/api/QueryState";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Leaf, Play, RefreshCw, ChevronLeft, ChevronRight, LayoutList, Braces, Pencil, Check, X, Code2, SlidersHorizontal } from "lucide-react";
import { api } from "@/lib/api";
import type { MongoFindInput, MongoUpdateInput } from "@/lib/api/endpoints/query";
import { toast } from "@/components/api/toast";
import { cn } from "@/lib/utils";
import { FilterBar } from "@/components/query/FilterBar";
import { ResultExportButtons } from "@/components/query/ResultExportButtons";
import type { ResultSet } from "@/lib/sheet-export";
import { useQueryFilters } from "@/hooks/useQueryFilters";
import { inferFieldType, toMongoFilter, toMongoSort, type FieldDef } from "@/lib/query-filter";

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

  // Raw-JSON escape hatch: the structured bar covers the common cases, this
  // keeps `$expr`, `$elemMatch`, etc. reachable. Editor state (uncommitted)
  // vs. `submitted` (drives the request).
  const [rawMode, setRawMode] = useState(false);
  const [filterText, setFilterText] = useState("{}");
  const [sortText, setSortText] = useState("");
  const [submitted, setSubmitted] = useState<{ filter: MongoDoc; sort?: MongoDoc; nonce: number }>(
    { filter: {}, nonce: 0 },
  );

  // Editing state
  const [editingCell, setEditingCell] = useState<{ row: number; col: string } | null>(null);
  const [cellValue, setCellValue] = useState("");
  const [editingDoc, setEditingDoc] = useState<number | null>(null);
  const [docText, setDocText] = useState("");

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

  const commitCell = () => {
    if (!editingCell) return;
    const doc = docs[editingCell.row];
    const col = editingCell.col;
    const id = doc?._id;
    setEditingCell(null);
    if (id === undefined || id === null) {
      toast.error("Document has no _id; cannot update");
      return;
    }
    const value = parseValue(cellValue);
    if (same(value, doc[col])) return; // unchanged
    updateM.mutate({ collection, filter: { _id: id }, set: { [col]: value } });
  };

  const beginDoc = (row: number, doc: MongoDoc) => {
    setEditingDoc(row);
    setDocText(JSON.stringify(doc, null, 2));
  };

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
    const seen = new Set<string>();
    for (const d of docs) {
      if (d && typeof d === "object") for (const k of Object.keys(d)) seen.add(k);
    }
    const fields = [...seen].sort((a, b) => (a === "_id" ? -1 : b === "_id" ? 1 : 0));
    return {
      name: collection,
      fields,
      rows: docs,
      origin: `${collection} · page ${page + 1} · ${
        rawMode ? JSON.stringify(submitted.filter) : `${appliedFilters.length} filter(s)`
      }`,
      backHref: "/mongo/discover",
      backLabel: "Mongo Discover",
    };
  }, [docs, collection, page, rawMode, submitted.filter, appliedFilters]);

  return (
    <div className="flex h-full w-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border px-6 py-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Leaf className="h-4 w-4 text-primary shrink-0" />
          <span className="font-semibold truncate">{collection}</span>
          <Badge variant="outline" className="text-[10px] font-mono shrink-0">mongo</Badge>
        </div>
        <div className="flex items-center gap-2">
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
          <Button variant="ghost" size="icon" onClick={() => q.refetch()} disabled={q.isFetching}>
            <RefreshCw className={cn("h-4 w-4", q.isFetching && "animate-spin")} />
          </Button>
        </div>
      </div>

      {/* Query bar — structured filter + sort, or the raw JSON escape hatch */}
      {rawMode ? (
        <div className="border-b border-border px-6 py-3 space-y-2 shrink-0">
          <div className="flex items-start gap-2">
            <div className="flex-1 space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Filter (JSON)</span>
              <Input
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && run()}
                placeholder='{ "status": "active" }'
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="w-64 space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Sort (JSON)</span>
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
          <Tabs defaultValue="table" className="flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between px-6 pt-3 shrink-0">
              <TabsList>
                <TabsTrigger value="table" className="text-xs">
                  <LayoutList className="h-3.5 w-3.5" />
                  Table
                </TabsTrigger>
                <TabsTrigger value="json" className="text-xs">
                  <Braces className="h-3.5 w-3.5" />
                  JSON
                </TabsTrigger>
              </TabsList>
              <div className="flex items-center gap-3">
                <span className="text-[10px] text-muted-foreground">Double-click a cell to edit</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {docs.length} doc{docs.length === 1 ? "" : "s"} · page {page + 1}
                </span>
                <ResultExportButtons getResult={buildExportSet} disabled={docs.length === 0} />
              </div>
            </div>

            {/* Table view */}
            <TabsContent value="table" className="flex-1 min-h-0 mt-2">
              <ScrollArea className="h-full">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {columns.map((c) => (
                        <TableHead key={c} className="text-xs font-mono whitespace-nowrap">{c}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {docs.map((doc, i) => (
                      <TableRow key={i}>
                        {columns.map((c) => {
                          const isEditing = editingCell?.row === i && editingCell.col === c;
                          const immutable = c === "_id";
                          return (
                            <TableCell
                              key={c}
                              className={cn(
                                "text-xs font-mono max-w-xs",
                                !isEditing && "truncate",
                                !immutable && !isEditing && "cursor-text hover:bg-muted/50",
                              )}
                              onDoubleClick={() => beginCell(i, c, doc[c])}
                            >
                              {isEditing ? (
                                <Input
                                  autoFocus
                                  value={cellValue}
                                  onChange={(e) => setCellValue(e.target.value)}
                                  onBlur={commitCell}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") commitCell();
                                    if (e.key === "Escape") setEditingCell(null);
                                  }}
                                  className="h-6 text-xs font-mono px-1"
                                />
                              ) : (
                                cellText(doc[c])
                              )}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollArea>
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
    </div>
  );
}
