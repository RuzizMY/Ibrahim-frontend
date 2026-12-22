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

import { useCallback, useMemo, useState } from "react";
import {
  Cloud,
  Database,
  FileSpreadsheet,
  HardDrive,
  Hash,
  Loader2,
  Play,
  Plus,
  Search,
  Table2,
  Tag,
  Trash2,
  Upload,
} from "lucide-react";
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
import { QueryHelpButton } from "@/components/query-help/QueryHelpButton";
import { toast } from "@/components/api/toast";
import { Pill } from "@/components/ops";
import {
  useCreateDataset,
  useDriveFiles,
  useDriveSheets,
  usePreviewDataset,
  useUploadDatasetFile,
  useUpdateDataset,
} from "@/hooks/api/useDatasets";
import {
  useDataSources,
  useEsIndices,
  useMongoCollections,
  useSqlSchemas,
  useSqlTable,
} from "@/hooks/api/useDataSources";
import { isApiError } from "@/lib/api";
import type {
  Dataset,
  DatasetField,
  DatasetFileFormat,
  DatasetSource,
  DatasetStorageProvider,
  DatasetUploadResult,
  DriveFile,
} from "@/lib/api/endpoints/datasets";
import type { Source } from "@/lib/api/endpoints/data-sources";
import {
  DATASET_SOURCE_TYPES,
  SQL_SOURCE_TYPES,
  parseSqlColumns,
  parseSqlSchemas,
  sqlTableRef,
} from "@/lib/sql-introspect";
import { cn } from "@/lib/utils";

const PREVIEW_ROWS = 20;
const DEFAULT_TTL = 300;
const FILE_FORMATS: DatasetFileFormat[] = ["csv", "excel", "parquet"];
const STORAGE_PROVIDERS: DatasetStorageProvider[] = ["s3", "r2", "minio"];

/** What a fresh table pick produces. Bounded, because a dataset is previewed a lot. */
function selectStatement(schema: string, table: string, source?: Source): string {
  return `SELECT *\nFROM ${sqlTableRef(schema, table, source?.type)}\nLIMIT 500`;
}

function esStarter(index: string): string {
  return JSON.stringify({ index, size: 500 }, null, 2);
}

/**
 * A Mongo dataset is a JSON find. The starter carries a relative `$date`
 * because that is the part nobody guesses: JSON has no date, and "the last
 * three days" has to stay the last three days tomorrow.
 */
function mongoStarter(collection: string): string {
  return JSON.stringify(
    { collection, filter: { createdAt: { $gte: { $date: "now-3d" } } }, sort: { createdAt: -1 } },
    null,
    2,
  );
}

const HTTP_STARTER = JSON.stringify({ method: "GET", path: "/v1/items", rowsPath: "data" }, null, 2);

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function inferFormat(name: string): DatasetFileFormat {
  const lower = name.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) return "excel";
  if (lower.endsWith(".parquet")) return "parquet";
  return "csv";
}

type SourceMode = "connection" | "file" | "object_storage" | "google_drive";

function sourceModeOf(dataset: Dataset | null): SourceMode {
  return dataset?.source?.kind ?? "connection";
}

function sourceText(source: DatasetSource | null): string {
  if (!source) return "";
  if (source.kind === "connection") return source.query;
  if (source.kind === "file") return source.filename;
  if (source.kind === "google_drive") return source.fileName;
  return source.uri;
}

function fileSize(bytes: number): string {
  if (!bytes) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] w-full max-w-[calc(100%-2rem)] flex-col sm:max-w-4xl">
        {/* The form mounts with the dataset as its initial state and is keyed by
            it, so opening the dialog is what resets it — no effect writing five
            pieces of state back on every open. */}
        {open && (
          <DatasetForm
            key={dataset?.id ?? "new"}
            dataset={dataset ?? null}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DatasetForm({
  dataset,
  onClose,
  onSaved,
}: {
  dataset: Dataset | null;
  onClose: () => void;
  onSaved?: (dataset: Dataset) => void;
}) {
  const editing = !!dataset;
  const sourcesQuery = useDataSources({ limit: 100 });
  const create = useCreateDataset();
  const update = useUpdateDataset();
  const preview = usePreviewDataset();
  const uploadFile = useUploadDatasetFile();

  const [label, setLabel] = useState(dataset?.label ?? "");
  const [sourceMode, setSourceMode] = useState<SourceMode>(() => sourceModeOf(dataset));
  const [sourceId, setSourceId] = useState(
    dataset?.source?.kind === "connection" ? dataset.source.sourceId : dataset?.sourceId ?? "",
  );
  const [query, setQuery] = useState(
    dataset?.source?.kind === "connection" ? dataset.source.query : dataset?.query ?? "",
  );
  const [file, setFile] = useState<File | null>(null);
  const [uploaded, setUploaded] = useState<DatasetUploadResult | null>(
    dataset?.source?.kind === "file"
      ? {
          uploadRef: dataset.source.uploadRef,
          filename: dataset.source.filename,
          sizeBytes: 0,
          format: dataset.source.format,
        }
      : null,
  );
  const [fileFormat, setFileFormat] = useState<DatasetFileFormat>(
    dataset?.source?.kind === "file" ? dataset.source.format : "csv",
  );
  const [storageProvider, setStorageProvider] = useState<DatasetStorageProvider>(
    dataset?.source?.kind === "object_storage" ? dataset.source.provider : "s3",
  );
  const [storageUri, setStorageUri] = useState(
    dataset?.source?.kind === "object_storage" ? dataset.source.uri : "",
  );
  const [storageFormat, setStorageFormat] = useState<DatasetFileFormat>(
    dataset?.source?.kind === "object_storage" ? dataset.source.format : "parquet",
  );
  const [sheet, setSheet] = useState(
    dataset?.source?.kind === "file" || dataset?.source?.kind === "object_storage"
      ? dataset.source.sheet ?? ""
      : "",
  );
  const [delimiter, setDelimiter] = useState(
    dataset?.source?.kind === "file" || dataset?.source?.kind === "object_storage"
      ? dataset.source.delimiter ?? ","
      : ",",
  );
  const [driveConnectorId, setDriveConnectorId] = useState(
    dataset?.source?.kind === "google_drive" ? dataset.source.connectorId : "",
  );
  const [driveFile, setDriveFile] = useState<DriveFile | null>(
    dataset?.source?.kind === "google_drive"
      ? {
          id: dataset.source.fileId,
          name: dataset.source.fileName,
          mimeType: dataset.source.mimeType ?? "",
          sizeBytes: 0,
          modifiedTime: null,
          isSheet: !dataset.source.format,
        }
      : null,
  );
  const [driveSearch, setDriveSearch] = useState("");
  const [driveTab, setDriveTab] = useState(
    dataset?.source?.kind === "google_drive" ? dataset.source.sheet ?? "" : "",
  );
  const [driveRange, setDriveRange] = useState(
    dataset?.source?.kind === "google_drive" ? dataset.source.range ?? "" : "",
  );
  const [fields, setFields] = useState<DatasetField[]>(dataset?.fields ?? []);
  const [ttl, setTtl] = useState<number | null>(dataset?.cache?.ttlSeconds ?? null);
  const [tableRef, setTableRef] = useState("");
  const [rows, setRows] = useState<unknown[] | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Only a source a dataset can actually be run against — the server refuses the
  // rest, so offering them would only produce a late error.
  const sources = useMemo(
    () => (sourcesQuery.data?.items ?? []).filter((s) => DATASET_SOURCE_TYPES.includes(s.type)),
    [sourcesQuery.data],
  );
  const source = useMemo(() => sources.find((s) => s.id === sourceId), [sources, sourceId]);
  const isSql = !!source && SQL_SOURCE_TYPES.has(source.type);
  const isEs = source?.type === "elasticsearch";
  const isMongo = source?.type === "mongodb";
  const isHttp = source?.type === "bearer";
  const isConnection = sourceMode === "connection";
  const isFile = sourceMode === "file";
  const isStorage = sourceMode === "object_storage";
  const isDrive = sourceMode === "google_drive";

  // Drive connectors are a different list from the tabular ones above: a
  // dataset either queries a database or reads a file, and offering both in one
  // picker would ask people to know which is which.
  const driveConnectors = useMemo(
    () => (sourcesQuery.data?.items ?? []).filter((s) => s.type === "google_drive"),
    [sourcesQuery.data],
  );
  const driveFilesQuery = useDriveFiles(driveConnectorId, driveSearch, isDrive);
  const driveSheetsQuery = useDriveSheets(
    driveConnectorId,
    driveFile?.id ?? "",
    isDrive && !!driveFile?.isSheet,
  );
  const driveTabs = driveSheetsQuery.data?.items ?? [];

  const schemasQuery = useSqlSchemas(sourceId, isSql);
  const schemas = useMemo(
    () => parseSqlSchemas(schemasQuery.data?.items ?? []),
    [schemasQuery.data],
  );
  const tables = useMemo(() => schemas.flatMap((s) => s.tables), [schemas]);
  const [pickedSchema, pickedTable] = useMemo(() => {
    const dot = tableRef.indexOf(".");
    return dot < 0 ? ["", ""] : [tableRef.slice(0, dot), tableRef.slice(dot + 1)];
  }, [tableRef]);

  const tableQuery = useSqlTable(sourceId, pickedSchema, pickedTable, isSql);
  const columns = useMemo(() => parseSqlColumns(tableQuery.data), [tableQuery.data]);

  const indicesQuery = useEsIndices(sourceId, isEs);
  const indices = indicesQuery.data?.items ?? [];

  const collectionsQuery = useMongoCollections(sourceId, isMongo);
  const collections = useMemo(
    () =>
      (collectionsQuery.data?.items ?? [])
        .map((item) => (item as { name?: unknown }).name)
        .filter((name): name is string => typeof name === "string"),
    [collectionsQuery.data],
  );

  const pickTable = (ref: string) => {
    setTableRef(ref);
    const dot = ref.indexOf(".");
    if (dot < 0) return;
    setQuery(selectStatement(ref.slice(0, dot), ref.slice(dot + 1), source));
    if (!label.trim()) setLabel(ref.slice(dot + 1));
  };

  const buildSource = useCallback(
    async (): Promise<DatasetSource | null> => {
      if (sourceMode === "connection") {
        if (!sourceId || !query.trim()) return null;
        return { kind: "connection", sourceId, query: query.trim() };
      }
      if (sourceMode === "file") {
        let current = uploaded;
        if (!current && file) current = await uploadFile.mutateAsync(file);
        if (!current) return null;
        setUploaded(current);
        return {
          kind: "file",
          uploadRef: current.uploadRef,
          filename: current.filename,
          format: fileFormat,
          ...(sheet.trim() ? { sheet: sheet.trim() } : {}),
          ...(fileFormat === "csv" && delimiter ? { delimiter } : {}),
        };
      }
      if (sourceMode === "google_drive") {
        if (!driveConnectorId || !driveFile) return null;
        return {
          kind: "google_drive",
          connectorId: driveConnectorId,
          fileId: driveFile.id,
          fileName: driveFile.name,
          ...(driveFile.mimeType ? { mimeType: driveFile.mimeType } : {}),
          // A native Sheet declares no format — it has none, and the server
          // reads it through the Sheets API rather than downloading bytes.
          ...(driveFile.isSheet ? {} : { format: inferFormat(driveFile.name) }),
          ...(driveTab.trim() ? { sheet: driveTab.trim() } : {}),
          ...(driveRange.trim() ? { range: driveRange.trim().toUpperCase() } : {}),
        };
      }
      if (!storageUri.trim()) return null;
      return {
        kind: "object_storage",
        provider: storageProvider,
        uri: storageUri.trim(),
        format: storageFormat,
        ...(sheet.trim() ? { sheet: sheet.trim() } : {}),
        ...(storageFormat === "csv" && delimiter ? { delimiter } : {}),
      };
    },
    [
      delimiter,
      driveConnectorId,
      driveFile,
      driveRange,
      driveTab,
      file,
      fileFormat,
      query,
      sheet,
      sourceId,
      sourceMode,
      storageFormat,
      storageProvider,
      storageUri,
      uploadFile,
      uploaded,
    ],
  );

  const runPreview = useCallback(async () => {
    setPreviewError(null);
    try {
      const sourceDef = await buildSource();
      if (!sourceDef) {
        setPreviewError("Choose a source before previewing.");
        return;
      }
      const result = await preview.mutateAsync(
        sourceDef.kind === "connection"
          ? { sourceId: sourceDef.sourceId, query: sourceDef.query, source: sourceDef }
          : { source: sourceDef },
      );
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
  }, [buildSource, preview]);

  const setField = (key: string, patch: Partial<DatasetField>) =>
    setFields((current) => current.map((f) => (f.key === key ? { ...f, ...patch } : f)));

  const removeField = (key: string) => setFields((current) => current.filter((f) => f.key !== key));

  const saving = create.isPending || update.isPending;
  const hasSource =
    sourceMode === "connection"
      ? !!sourceId && !!query.trim()
      : sourceMode === "file"
        ? !!uploaded || !!file
        : sourceMode === "google_drive"
          ? !!driveConnectorId && !!driveFile
          : !!storageUri.trim();
  const canSave = !!label.trim() && hasSource && !saving && !uploadFile.isPending;

  const save = async () => {
    if (!canSave) return;
    const sourceDef = await buildSource();
    if (!sourceDef) {
      toast.error("Choose a source before saving.");
      return;
    }
    const body = {
      label: label.trim(),
      ...(sourceDef.kind === "connection" ? { sourceId: sourceDef.sourceId, query: sourceDef.query } : {}),
      ...(sourceDef.kind !== "connection" ? { query: sourceText(sourceDef) } : {}),
      source: sourceDef,
      fields,
      cache: ttl && ttl > 0 ? { ttlSeconds: ttl } : null,
    };
    try {
      const saved = dataset ? await update.mutateAsync({ id: dataset.id, body }) : await create.mutateAsync(body);
      toast.success(dataset ? "Dataset updated." : "Dataset created.");
      onSaved?.(saved);
      onClose();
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
    <>
      <DialogHeader className="shrink-0">
        <DialogTitle>{editing ? "Edit dataset" : "New dataset"}</DialogTitle>
        <DialogDescription>
          A dataset can come from a connected query — SQL, Elasticsearch, MongoDB or an HTTP API —
          an uploaded file, an object-storage URI, or a file in Google Drive.
          Preview it to learn its columns before charts, policies and alerts use them.
        </DialogDescription>
      </DialogHeader>

      <div className="-mr-1 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { value: "connection", label: "Connection", icon: Database },
            { value: "file", label: "Upload", icon: Upload },
            { value: "object_storage", label: "Storage URI", icon: Cloud },
            { value: "google_drive", label: "Google Drive", icon: HardDrive },
          ].map((mode) => {
            const Icon = mode.icon;
            return (
              <button
                key={mode.value}
                type="button"
                onClick={() => {
                  setSourceMode(mode.value as typeof sourceMode);
                  setRows(null);
                  setPreviewError(null);
                }}
                aria-pressed={sourceMode === mode.value}
                className={cn(
                  "flex cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-2 text-[13px] transition-colors duration-200",
                  sourceMode === mode.value
                    ? "border-border-strong bg-elev-3 text-foreground"
                    : "border-border text-fg-subtle hover:bg-elev-2 hover:text-foreground",
                )}
              >
                <Icon className={cn("size-4", sourceMode === mode.value ? "text-primary" : "text-fg-subtle")} />
                {mode.label}
              </button>
            );
          })}
        </div>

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
          {isConnection && (
            <div className="space-y-1.5">
              <Label className="text-xs">Source</Label>
              <Select value={sourceId || null} onValueChange={(v) => setSourceId(v ?? "")}>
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
          )}
        </div>

        {isConnection && sources.length === 0 && !sourcesQuery.isLoading && (
          <p className="text-xs text-fg-subtle">
            No PostgreSQL, MySQL, Elasticsearch, MongoDB or HTTP source connected yet — connect one
            under Data Sources first.
          </p>
        )}

        {isFile && (
          <div className="grid gap-3 rounded-lg border border-border bg-elev-2 p-3.5 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">File</Label>
              <Input
                type="file"
                accept=".csv,.tsv,.xlsx,.xls,.parquet"
                onChange={(e) => {
                  const next = e.target.files?.[0] ?? null;
                  setFile(next);
                  setUploaded(null);
                  setRows(null);
                  if (next) {
                    setFileFormat(inferFormat(next.name));
                    if (!label.trim()) setLabel(next.name.replace(/\.[^.]+$/, ""));
                  }
                }}
                className="h-9 text-sm"
              />
              <p className="text-[11px] text-fg-subtle">
                CSV, Excel and Parquet uploads are stored as dataset source metadata; large data
                stays outside Postgres.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Format</Label>
              <Select value={fileFormat} onValueChange={(v) => setFileFormat((v as DatasetFileFormat) ?? "csv")}>
                <SelectTrigger className="h-9 w-full text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FILE_FORMATS.map((format) => (
                    <SelectItem key={format} value={format}>
                      {format}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {fileFormat === "excel" && (
              <div className="space-y-1.5">
                <Label className="text-xs">Sheet</Label>
                <Input value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder="Sheet1" />
              </div>
            )}
            {fileFormat === "csv" && (
              <div className="space-y-1.5">
                <Label className="text-xs">Delimiter</Label>
                <Input value={delimiter} onChange={(e) => setDelimiter(e.target.value)} placeholder="," />
              </div>
            )}
            {uploaded && (
              <div className="rounded-md border border-border bg-elev-3 px-3 py-2 sm:col-span-3">
                <p className="text-xs tabular-nums text-muted-foreground">
                  Uploaded {uploaded.filename} · {uploaded.sizeBytes.toLocaleString()} bytes
                </p>
              </div>
            )}
          </div>
        )}

        {isDrive && (
          <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Google Drive connection</Label>
                <Select
                  value={driveConnectorId || null}
                  onValueChange={(v) => {
                    setDriveConnectorId(v ?? "");
                    setDriveFile(null);
                    setDriveTab("");
                    setRows(null);
                  }}
                >
                  <SelectTrigger className="h-9 w-full text-sm">
                    <SelectValue placeholder="Pick a connection" />
                  </SelectTrigger>
                  <SelectContent>
                    {driveConnectors.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Find a file</Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                  <Input
                    value={driveSearch}
                    onChange={(e) => setDriveSearch(e.target.value)}
                    placeholder="Q3 orders"
                    className="h-9 pl-8 text-sm"
                    disabled={!driveConnectorId}
                  />
                </div>
              </div>
            </div>

            {driveConnectors.length === 0 && !sourcesQuery.isLoading && (
              <p className="text-xs text-fg-subtle">
                No Google Drive connection yet — add one under Settings → Data Sources, then share
                the files you want with its service account address.
              </p>
            )}

            {driveConnectorId && (
              <div className="max-h-56 overflow-y-auto rounded-md border border-border bg-card">
                {driveFilesQuery.isLoading && (
                  <p className="p-3 text-xs text-fg-subtle">Reading Drive…</p>
                )}
                {driveFilesQuery.error && (
                  <p className="p-3 text-xs text-error">
                    {isApiError(driveFilesQuery.error)
                      ? driveFilesQuery.error.message
                      : "Could not list Drive files."}
                  </p>
                )}
                {/* An empty list is the normal first state, and it means one
                    specific thing: nothing has been shared with the service
                    account yet. Saying "no files" would send people looking for
                    a broken connection instead. */}
                {!driveFilesQuery.isLoading &&
                  !driveFilesQuery.error &&
                  (driveFilesQuery.data?.items.length ?? 0) === 0 && (
                    <p className="p-3 text-xs text-fg-subtle">
                      This service account cannot see any spreadsheet yet. Open the file in Google
                      Drive, press Share, and add the connection&apos;s client_email address as a
                      Viewer.
                    </p>
                  )}
                {(driveFilesQuery.data?.items ?? []).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setDriveFile(item);
                      setDriveTab("");
                      setRows(null);
                      setPreviewError(null);
                      if (!label.trim()) setLabel(item.name.replace(/\.[^.]+$/, ""));
                    }}
                    className={cn(
                      "flex h-9 w-full cursor-pointer items-center gap-2 border-b border-border px-3 text-left text-[13px] last:border-b-0 transition-colors duration-200 hover:bg-elev-3",
                      driveFile?.id === item.id ? "bg-elev-3 text-foreground" : "text-muted-foreground",
                    )}
                  >
                    <FileSpreadsheet
                      className={cn("size-3.5 shrink-0", driveFile?.id === item.id ? "text-primary" : "text-fg-subtle")}
                    />
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">
                      {item.isSheet ? "Sheet" : fileSize(item.sizeBytes) || inferFormat(item.name)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {driveFile && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">Tab</Label>
                  {driveFile.isSheet ? (
                    <Select
                      value={driveTab || null}
                      onValueChange={(v) => {
                        setDriveTab(v ?? "");
                        setRows(null);
                      }}
                    >
                      <SelectTrigger className="h-9 w-full text-sm">
                        <SelectValue placeholder={driveSheetsQuery.isLoading ? "Reading tabs…" : "First tab"} />
                      </SelectTrigger>
                      <SelectContent>
                        {driveTabs.map((tab) => (
                          <SelectItem key={tab} value={tab}>
                            {tab}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      value={driveTab}
                      onChange={(e) => setDriveTab(e.target.value)}
                      placeholder="Sheet1 (Excel only)"
                      className="h-9 text-sm"
                    />
                  )}
                </div>
                {driveFile.isSheet && (
                  <div className="space-y-1.5">
                    <Label className="text-xs">Range (optional)</Label>
                    <Input
                      value={driveRange}
                      onChange={(e) => setDriveRange(e.target.value)}
                      placeholder="B2:H"
                      className="h-9 tabular-nums text-xs"
                    />
                    <p className="text-[11px] text-fg-subtle">
                      For a sheet whose table does not start at A1. The first row in range is the
                      header.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {isStorage && (
          <div className="grid gap-3 rounded-lg border border-border bg-elev-2 p-3.5 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Provider</Label>
              <Select
                value={storageProvider}
                onValueChange={(v) => setStorageProvider((v as DatasetStorageProvider) ?? "s3")}
              >
                <SelectTrigger className="h-9 w-full text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STORAGE_PROVIDERS.map((provider) => (
                    <SelectItem key={provider} value={provider}>
                      {provider.toUpperCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Format</Label>
              <Select
                value={storageFormat}
                onValueChange={(v) => setStorageFormat((v as DatasetFileFormat) ?? "parquet")}
              >
                <SelectTrigger className="h-9 w-full text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FILE_FORMATS.map((format) => (
                    <SelectItem key={format} value={format}>
                      {format}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-3">
              <Label className="text-xs">URI</Label>
              <Input
                value={storageUri}
                onChange={(e) => {
                  setStorageUri(e.target.value);
                  setRows(null);
                  if (!label.trim()) setLabel(e.target.value.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "");
                }}
                placeholder="s3://bucket/path/table.parquet"
                className="text-xs"
              />
            </div>
            {storageFormat === "excel" && (
              <div className="space-y-1.5">
                <Label className="text-xs">Sheet</Label>
                <Input value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder="Sheet1" />
              </div>
            )}
            {storageFormat === "csv" && (
              <div className="space-y-1.5">
                <Label className="text-xs">Delimiter</Label>
                <Input value={delimiter} onChange={(e) => setDelimiter(e.target.value)} placeholder="," />
              </div>
            )}
          </div>
        )}

        {isConnection && source && (
          // Keyed by the editor it shows: the tab state is uncontrolled, and a
          // switch from a SQL source to a JSON one would otherwise leave the
          // vanished "table" tab selected and the panel blank.
          <Tabs key={isSql ? "sql" : "json"} defaultValue={isSql ? "table" : "query"} className="space-y-3">
            <TabsList>
              {isSql && <TabsTrigger value="table">Pick a table</TabsTrigger>}
              <TabsTrigger value="query">
                {isEs ? "Search body" : isMongo ? "Find" : isHttp ? "Request" : "Write the query"}
              </TabsTrigger>
            </TabsList>

            {isSql && (
              <TabsContent value="table" className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Table</Label>
                  <Select
                    value={tableRef || null}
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
                    <p className="text-xs text-error">
                      Could not read the schema — test the connection under Data Sources.
                    </p>
                  )}
                </div>

                {tableRef && (
                  <div className="rounded-lg border border-border bg-elev-2 p-3.5">
                    <p className="text-[11px] tabular-nums text-fg-subtle">
                      {tableQuery.isFetching ? "Reading columns..." : `${columns.length} columns`}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {columns.map((c) => (
                        <Pill key={c.name} className="px-2 text-[11px]">
                          {c.name}
                          {c.isPrimaryKey ? " · pk" : c.isForeignKey ? " · fk" : ""}
                        </Pill>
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
                  {/* An action picker, not a field: it seeds the query and keeps
                      showing its placeholder, so the value stays null for the
                      lifetime of the component rather than flipping to controlled. */}
                  <Select
                    value={null}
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
              {isMongo && collections.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-xs">Collection</Label>
                  <Select
                    value={null}
                    onValueChange={(v) => {
                      if (!v) return;
                      setQuery(mongoStarter(v));
                      if (!label.trim()) setLabel(v);
                    }}
                  >
                    <SelectTrigger className="h-9 w-full text-sm">
                      <SelectValue placeholder="Start from a collection" />
                    </SelectTrigger>
                    <SelectContent>
                      {collections.map((name) => (
                        <SelectItem key={name} value={name}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {isHttp && !query.trim() && (
                <Button variant="outline" size="sm" onClick={() => setQuery(HTTP_STARTER)}>
                  <Plus className="size-3.5" />
                  Start from a GET request
                </Button>
              )}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs">
                    {isEs
                      ? 'Search body — JSON with a string "index"'
                      : isMongo
                        ? 'Find — JSON with a string "collection"'
                        : isHttp
                          ? 'Request — JSON with a "path" on this connection'
                          : "Query"}
                  </Label>
                  {/* An example replaces the box: a JSON query cannot be appended to. */}
                  <QueryHelpButton
                    type={source?.type}
                    context="dataset"
                    onUse={setQuery}
                    useLabel={query.trim() ? "Replace query" : "Use this"}
                  />
                </div>
                <Textarea
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  spellCheck={false}
                  rows={8}
                  placeholder={
                    isEs
                      ? '{ "index": "logs-app-*", "size": 500 }'
                      : isMongo
                        ? '{ "collection": "conversations", "filter": { "createdAt": { "$gte": { "$date": "now-3d" } } } }'
                        : isHttp
                          ? '{ "path": "/v1/orders", "rowsPath": "data.items" }'
                          : "SELECT status, COUNT(*) AS orders FROM orders GROUP BY status"
                  }
                  className="min-h-40 font-mono text-xs"
                />
                {isMongo ? (
                  <p className="text-[11px] text-fg-subtle">
                    <code className="font-mono">filter</code>, <code className="font-mono">projection</code>,{" "}
                    <code className="font-mono">sort</code> and <code className="font-mono">limit</code>, or a{" "}
                    <code className="font-mono">pipeline</code> instead. Write a date as{" "}
                    <code className="font-mono">{'{ "$date": "now-3d" }'}</code> and an id as{" "}
                    <code className="font-mono">{'{ "$oid": "…" }'}</code>; an ObjectId comes back as its
                    text, so it matches the id another database stored.
                  </p>
                ) : isHttp ? (
                  <p className="text-[11px] text-fg-subtle">
                    GET or POST against the connection&apos;s base URL, with its token attached by the
                    server. <code className="font-mono">rowsPath</code> says where the array of rows sits
                    in the response; leave it out when the response is the array.
                  </p>
                ) : (
                  <p className="text-[11px] text-fg-subtle">
                    {"{{variable}}"} placeholders are bound as parameters at run time — never
                    concatenated into the statement.
                  </p>
                )}
              </div>
            </TabsContent>
          </Tabs>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={!hasSource || preview.isPending || uploadFile.isPending}
            onClick={runPreview}
          >
            {preview.isPending || uploadFile.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Play className="size-3.5" />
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
              className="h-8 w-24 tabular-nums text-xs"
            />
            <span className="text-xs text-fg-subtle">
              seconds {ttl && ttl > 0 ? "" : "· live query"}
            </span>
          </div>
        </div>

        {previewError && (
          <p className="rounded-md bg-error/12 px-3 py-2 text-xs text-error">
            {previewError}
          </p>
        )}

        {rows && (
          <div className="space-y-2">
            <p className="text-[11px] tabular-nums text-fg-subtle">
              {rows.length} rows returned
              {rows.length > PREVIEW_ROWS ? ` · showing ${PREVIEW_ROWS}` : ""}
            </p>
            {previewColumns.length > 0 ? (
              <div className="max-h-56 overflow-auto rounded-md border border-border bg-elev-2">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow className="border-border hover:bg-transparent">
                      {previewColumns.map((c) => (
                        <TableHead key={c} className="h-8 text-[11px] font-normal text-fg-subtle">
                          {c}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.slice(0, PREVIEW_ROWS).map((row, i) => (
                      <TableRow key={i} className="border-border">
                        {previewColumns.map((c) => (
                          <TableCell key={c} className="max-w-56 truncate py-1.5 tabular-nums text-xs text-muted-foreground">
                            {cellText((row as Record<string, unknown>)[c])}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p className="text-xs text-fg-subtle">Query returned no rows.</p>
            )}
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Fields</Label>
            <span className="text-[11px] tabular-nums text-fg-subtle">
              {fields.length === 0 ? "Preview to derive them" : `${fields.length} declared`}
            </span>
          </div>
          {fields.length === 0 ? (
            <p className="rounded-md border border-dashed border-border p-3 text-xs text-fg-subtle">
              A dataset with no declared fields still works — the columns are derived from each
              result. Declaring them here fixes the labels and says which columns are measures.
            </p>
          ) : (
            <div className="space-y-1.5">
              {fields.map((field) => (
                <div
                  key={field.key}
                  className="flex items-center gap-2 rounded-md border border-border bg-elev-2 p-2"
                >
                  <span className="w-24 shrink-0 truncate text-xs text-muted-foreground sm:w-40">
                    {field.key}
                  </span>
                  <Input
                    value={field.label}
                    onChange={(e) => setField(field.key, { label: e.target.value })}
                    className="h-8 flex-1 text-xs"
                  />
                  <div className="flex shrink-0 gap-0.5 rounded-md border border-border p-0.5">
                    {(["dimension", "metric"] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => setField(field.key, { kind })}
                        title={kind}
                        className={cn(
                          "flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors duration-200",
                          field.kind === kind
                            ? "bg-elev-3 text-foreground"
                            : "text-fg-subtle hover:text-foreground",
                        )}
                      >
                        {kind === "metric" ? (
                          <Hash className="size-3" />
                        ) : (
                          <Tag className="size-3" />
                        )}
                        <span className="hidden sm:inline">{kind}</span>
                      </button>
                    ))}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => removeField(field.key)}
                    title="Remove field"
                    className="text-fg-subtle hover:text-error"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <DialogFooter className="shrink-0">
        <Button variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button size="sm" disabled={!canSave} onClick={save}>
          {saving ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : editing ? (
            <Table2 className="size-3.5" />
          ) : (
            <Plus className="size-3.5" />
          )}
          {editing ? "Save changes" : "Create dataset"}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Trigger + dialog, for a page that only needs the create path. */
export function NewDatasetButton({
  onCreated,
  className,
}: {
  onCreated?: (dataset: Dataset) => void;
  /** e.g. `cta` where this is the screen's one brand call to action. */
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" className={className} onClick={() => setOpen(true)}>
        <Database className="size-3.5" />
        New dataset
      </Button>
      <DatasetEditorDialog open={open} onOpenChange={setOpen} onSaved={onCreated} />
    </>
  );
}
