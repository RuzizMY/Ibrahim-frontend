"use client";

// Authoring a dataset — the step PLAN_12 assumed had already shipped.
//
// `datasets` had full CRUD on the server and a client for it, and nothing in the
// UI called any of it: a dataset could only be created by hand with an HTTP
// request, while every later phase (D0 semantic fields, D2 panels, D5 policies)
// builds on top of one. This dialog is that missing step, and it is deliberately
// the SAME dialog for create and edit — the fields are identical, and two
// components would be two places for a validation rule to drift.
//
// Two ways in, because a dataset is a query and most people do not want to write
// one: pick a table (the statement is generated, with every identifier quoted by
// us) or write the query yourself. Preview is not decoration — the server derives
// `fields` from the result columns, so running one is how the dataset learns what
// it holds without anybody typing a column name.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Database, Hash, Loader2, Play, Plus, Table2, Tag, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/api/toast";
import {
  useCreateDataset,
  usePreviewDataset,
  useUpdateDataset,
} from "@/hooks/api/useDatasets";
import { useDataSources, useEsIndices, useSqlSchemas, useSqlTable } from "@/hooks/api/useDataSources";
import { isApiError } from "@/lib/api";
import type { Dataset, DatasetField } from "@/lib/api/endpoints/datasets";
import type { Source } from "@/lib/api/endpoints/data-sources";
import {
  SQL_SOURCE_TYPES,
  TABULAR_SOURCE_TYPES,
  parseSqlColumns,
  parseSqlSchemas,
  sqlTableRef,
} from "@/lib/sql-introspect";
import { cn } from "@/lib/utils";

const PREVIEW_ROWS = 20;
const DEFAULT_TTL = 300;

/** What a fresh table pick produces. Bounded, because a dataset is previewed a lot. */
function selectStatement(schema: string, table: string, source?: Source): string {
  return `SELECT *\nFROM ${sqlTableRef(schema, table, source?.type)}\nLIMIT 500`;
}

function esStarter(index: string): string {
  return JSON.stringify({ index, size: 500 }, null, 2);
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function DatasetEditorDialog({
  open,
  onOpenChange,
  dataset,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present = edit that dataset; absent = create a new one. */
  dataset?: Dataset | null;
  onSaved?: (dataset: Dataset) => void;
}) {
  const editing = !!dataset;
  const sourcesQuery = useDataSources({ limit: 100 });
  const create = useCreateDataset();
  const update = useUpdateDataset();
  const preview = usePreviewDataset();

  const [label, setLabel] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [query, setQuery] = useState("");
  const [fields, setFields] = useState<DatasetField[]>([]);
  const [ttl, setTtl] = useState<number | null>(null);
  const [tableRef, setTableRef] = useState("");
  const [rows, setRows] = useState<unknown[] | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Only a source a dataset can actually be run against — the server refuses the
  // rest, so offering them would only produce a late error.
  const sources = useMemo(
    () => (sourcesQuery.data?.items ?? []).filter((s) => TABULAR_SOURCE_TYPES.includes(s.type)),
    [sourcesQuery.data],
  );
  const source = useMemo(() => sources.find((s) => s.id === sourceId), [sources, sourceId]);
  const isSql = !!source && SQL_SOURCE_TYPES.has(source.type);
  const isEs = source?.type === "elasticsearch";

  // Reset to the dataset being edited (or to empty) every time the dialog opens,
  // so a cancelled edit never leaks into the next one.
  useEffect(() => {
    if (!open) return;
    setLabel(dataset?.label ?? "");
    setSourceId(dataset?.sourceId ?? "");
    setQuery(dataset?.query ?? "");
    setFields(dataset?.fields ?? []);
    setTtl(dataset?.cache?.ttlSeconds ?? null);
    setTableRef("");
    setRows(null);
    setPreviewError(null);
  }, [open, dataset]);

  const schemasQuery = useSqlSchemas(sourceId, open && isSql);
  const schemas = useMemo(
    () => parseSqlSchemas(schemasQuery.data?.items ?? []),
    [schemasQuery.data],
  );
  const tables = useMemo(() => schemas.flatMap((s) => s.tables), [schemas]);
  const [pickedSchema, pickedTable] = useMemo(() => {
    const dot = tableRef.indexOf(".");
    return dot < 0 ? ["", ""] : [tableRef.slice(0, dot), tableRef.slice(dot + 1)];
  }, [tableRef]);

  const tableQuery = useSqlTable(sourceId, pickedSchema, pickedTable, open && isSql);
  const columns = useMemo(() => parseSqlColumns(tableQuery.data), [tableQuery.data]);

  const indicesQuery = useEsIndices(sourceId, open && isEs);
  const indices = indicesQuery.data?.items ?? [];

  const pickTable = (ref: string) => {
    setTableRef(ref);
    const dot = ref.indexOf(".");
    if (dot < 0) return;
    setQuery(selectStatement(ref.slice(0, dot), ref.slice(dot + 1), source));
    if (!label.trim()) setLabel(ref.slice(dot + 1));
  };

  const runPreview = useCallback(async () => {
    if (!sourceId || !query.trim()) return;
    setPreviewError(null);
    try {
      const result = await preview.mutateAsync({ sourceId, query });
      setRows(result.rows ?? []);
      // The server already derived a field per result column. Adopt them when
      // the dataset has none; otherwise keep what the author curated and only
      // add columns that appeared since — overwriting a curated label with a
      // column name is the one thing a preview must never do.
      setFields((current) => {
        if (current.length === 0) return result.fields;
        const known = new Set(current.map((f) => f.key));
        return [...current, ...result.fields.filter((f) => !known.has(f.key))];
      });
    } catch (err) {
      setRows(null);
      setPreviewError(isApiError(err) ? err.message : "Preview failed.");
    }
  }, [preview, query, sourceId]);

  const setField = (key: string, patch: Partial<DatasetField>) =>
    setFields((current) => current.map((f) => (f.key === key ? { ...f, ...patch } : f)));

  const removeField = (key: string) => setFields((current) => current.filter((f) => f.key !== key));

  const saving = create.isPending || update.isPending;
  const canSave = !!label.trim() && !!sourceId && !!query.trim() && !saving;

  const close = () => onOpenChange(false);

  const save = async () => {
    if (!canSave) return;
    const body = {
      label: label.trim(),
      sourceId,
      query: query.trim(),
      fields,
      cache: ttl && ttl > 0 ? { ttlSeconds: ttl } : null,
    };
    try {
      const saved = dataset
        ? await update.mutateAsync({ id: dataset.id, body })
        : await create.mutateAsync(body);
      toast.success(dataset ? "Dataset updated." : "Dataset created.");
      onSaved?.(saved);
      close();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the dataset.");
    }
  };

  const previewColumns = useMemo(() => {
    const first = (rows ?? [])[0];
    if (!first || typeof first !== "object" || Array.isArray(first)) return [];
    return Object.keys(first as Record<string, unknown>).slice(0, 10);
  }, [rows]);

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="flex max-h-[88vh] w-full max-w-[calc(100%-2rem)] flex-col sm:max-w-4xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>{editing ? "Edit dataset" : "New dataset"}</DialogTitle>
          <DialogDescription>
            A dataset is a saved query over one connected source. Preview it to learn its columns —
            everything downstream (fields, charts, policies) hangs off them.
          </DialogDescription>
        </DialogHeader>

        <div className="-mr-1 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Name</Label>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Orders by branch"
                className="h-9 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Source</Label>
              <Select value={sourceId || undefined} onValueChange={(v) => setSourceId(v ?? "")}>
                <SelectTrigger className="h-9 w-full text-sm">
                  <SelectValue placeholder="Pick a source" />
                </SelectTrigger>
                <SelectContent>
                  {sources.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} · {s.type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {sources.length === 0 && !sourcesQuery.isLoading && (
            <p className="text-xs text-muted-foreground">
              No PostgreSQL, MySQL or Elasticsearch source connected yet — connect one under Data
              Sources first.
            </p>
          )}

          {source && (
            <Tabs defaultValue={isSql ? "table" : "query"} className="space-y-3">
              <TabsList>
                {isSql && <TabsTrigger value="table">Pick a table</TabsTrigger>}
                <TabsTrigger value="query">
                  {isEs ? "Search body" : "Write the query"}
                </TabsTrigger>
              </TabsList>

              {isSql && (
                <TabsContent value="table" className="space-y-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Table</Label>
                    <Select
                      value={tableRef || undefined}
                      onValueChange={(v) => pickTable(v ?? "")}
                      disabled={schemasQuery.isLoading}
                    >
                      <SelectTrigger className="h-9 w-full text-sm">
                        <SelectValue
                          placeholder={
                            schemasQuery.isLoading
                              ? "Reading the schema..."
                              : tables.length === 0
                                ? "No tables found"
                                : "Pick a table"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {tables.map((t) => (
                          <SelectItem key={`${t.schema}.${t.name}`} value={`${t.schema}.${t.name}`}>
                            {t.schema}.{t.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {schemasQuery.isError && (
                      <p className="text-xs text-destructive">
                        Could not read the schema — test the connection under Data Sources.
                      </p>
                    )}
                  </div>

                  {tableRef && (
                    <div className="rounded-md border border-border bg-muted/20 p-3">
                      <p className="text-xs text-muted-foreground">
                        {tableQuery.isFetching
                          ? "Reading columns..."
                          : `${columns.length} columns`}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {columns.map((c) => (
                          <Badge key={c.name} variant="outline" className="text-[10px]">
                            {c.name}
                            {c.isPrimaryKey ? " · pk" : c.isForeignKey ? " · fk" : ""}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </TabsContent>
              )}

              <TabsContent value="query" className="space-y-3">
                {isEs && indices.length > 0 && (
                  <div className="space-y-1.5">
                    <Label className="text-xs">Index</Label>
                    <Select
                      value={undefined}
                      onValueChange={(v) => {
                        if (!v) return;
                        setQuery(esStarter(v));
                        if (!label.trim()) setLabel(v);
                      }}
                    >
                      <SelectTrigger className="h-9 w-full text-sm">
                        <SelectValue placeholder="Start from an index" />
                      </SelectTrigger>
                      <SelectContent>
                        {indices.map((index) => (
                          <SelectItem key={index} value={index}>
                            {index}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label className="text-xs">
                    {isEs ? 'Search body — JSON with a string "index"' : "Query"}
                  </Label>
                  <Textarea
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    spellCheck={false}
                    rows={8}
                    placeholder={
                      isEs
                        ? '{ "index": "logs-app-*", "size": 500 }'
                        : "SELECT status, COUNT(*) AS orders FROM orders GROUP BY status"
                    }
                    className="min-h-40 font-mono text-xs"
                  />
                  <p className="text-xs text-muted-foreground">
                    {"{{variable}}"} placeholders are bound as parameters at run time — never
                    concatenated into the statement.
                  </p>
                </div>
              </TabsContent>
            </Tabs>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              disabled={!sourceId || !query.trim() || preview.isPending}
              onClick={runPreview}
            >
              {preview.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Play className="mr-2 h-4 w-4" />
              )}
              Preview
            </Button>
            <div className="flex items-center gap-2">
              <Label className="text-xs">Cache for</Label>
              <Input
                type="number"
                min={0}
                value={ttl ?? ""}
                onChange={(e) => setTtl(e.target.value === "" ? null : Number(e.target.value))}
                placeholder={String(DEFAULT_TTL)}
                className="h-8 w-24 text-xs"
              />
              <span className="text-xs text-muted-foreground">
                seconds {ttl && ttl > 0 ? "" : "· live query"}
              </span>
            </div>
          </div>

          {previewError && (
            <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
              {previewError}
            </p>
          )}

          {rows && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                {rows.length} rows returned{rows.length > PREVIEW_ROWS ? ` · showing ${PREVIEW_ROWS}` : ""}
              </p>
              {previewColumns.length > 0 ? (
                <div className="max-h-56 overflow-auto rounded-md border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {previewColumns.map((c) => (
                          <TableHead key={c}>{c}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.slice(0, PREVIEW_ROWS).map((row, i) => (
                        <TableRow key={i}>
                          {previewColumns.map((c) => (
                            <TableCell key={c} className="max-w-56 truncate text-xs">
                              {cellText((row as Record<string, unknown>)[c])}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Query returned no rows.</p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Fields</Label>
              <span className="text-xs text-muted-foreground">
                {fields.length === 0
                  ? "Preview to derive them"
                  : `${fields.length} declared`}
              </span>
            </div>
            {fields.length === 0 ? (
              <p className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">
                A dataset with no declared fields still works — the columns are derived from each
                result. Declaring them here fixes the labels and says which columns are measures.
              </p>
            ) : (
              <div className="space-y-1.5">
                {fields.map((field) => (
                  <div
                    key={field.key}
                    className="flex items-center gap-2 rounded-md border border-border p-2"
                  >
                    <span className="w-40 shrink-0 truncate font-mono text-xs text-muted-foreground">
                      {field.key}
                    </span>
                    <Input
                      value={field.label}
                      onChange={(e) => setField(field.key, { label: e.target.value })}
                      className="h-8 flex-1 text-xs"
                    />
                    <div className="flex shrink-0 overflow-hidden rounded-md border border-border">
                      {(["dimension", "metric"] as const).map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => setField(field.key, { kind })}
                          className={cn(
                            "flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] transition-colors",
                            field.kind === kind
                              ? "bg-primary/10 text-primary"
                              : "text-muted-foreground hover:bg-muted",
                          )}
                        >
                          {kind === "metric" ? (
                            <Hash className="h-3 w-3" />
                          ) : (
                            <Tag className="h-3 w-3" />
                          )}
                          {kind}
                        </button>
                      ))}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => removeField(field.key)}
                      title="Remove field"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="shrink-0">
          <Button variant="outline" size="sm" onClick={close}>
            Cancel
          </Button>
          <Button size="sm" disabled={!canSave} onClick={save}>
            {saving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : editing ? (
              <Table2 className="mr-2 h-4 w-4" />
            ) : (
              <Plus className="mr-2 h-4 w-4" />
            )}
            {editing ? "Save changes" : "Create dataset"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Trigger + dialog, for a page that only needs the create path. */
export function NewDatasetButton({ onCreated }: { onCreated?: (dataset: Dataset) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Database className="mr-2 h-4 w-4" />
        New dataset
      </Button>
      <DatasetEditorDialog open={open} onOpenChange={setOpen} onSaved={onCreated} />
    </>
  );
}
