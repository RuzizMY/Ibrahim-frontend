"use client";

import { useMemo, useState } from "react";
import { Play, Loader2, Search, Sheet } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isApiError } from "@/lib/api";
import type { DatasetFileFormat, DriveFile } from "@/lib/api/endpoints/datasets";
import { useDriveFiles, useDriveSheets, usePreviewDataset } from "@/hooks/api/useDatasets";
import { toast } from "@/components/api/toast";
import { EmptyState, StatusPill } from "@/components/ops";
import { ResultGrid, type GridColumn } from "@/components/query/ResultGrid";
import { ResultExportButtons } from "@/components/query/ResultExportButtons";
import { fmtSheetCell } from "@/lib/sheet-export";

type Row = Record<string, unknown>;

function inferFormat(name: string): DatasetFileFormat {
  const lower = name.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) return "excel";
  if (lower.endsWith(".parquet")) return "parquet";
  return "csv";
}

/**
 * Google Drive pane: read one tab (or one file) as a table.
 *
 * There is no statement to write — a sheet has no query language of its own —
 * so "the query" is which file, which tab and which A1 range, and the filter
 * box narrows the rows that came back. The read goes through the dataset
 * preview route, which is what caps it.
 */
export function SheetLab({ sourceId, className }: { sourceId: string; className?: string }) {
  const [search, setSearch] = useState("");
  const [file, setFile] = useState<DriveFile | null>(null);
  const [tab, setTab] = useState("");
  const [range, setRange] = useState("");
  const [filter, setFilter] = useState("");
  const [result, setResult] = useState<{ fields: string[]; rows: Row[]; elapsedMs?: number; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filesQuery = useDriveFiles(sourceId, search);
  const files = useMemo(() => filesQuery.data?.items ?? [], [filesQuery.data]);
  const tabsQuery = useDriveSheets(sourceId, file?.id ?? "", !!file?.isSheet);
  const tabs = tabsQuery.data?.items ?? [];
  const preview = usePreviewDataset();

  const pickFile = (id: string) => {
    setFile(files.find((f) => f.id === id) ?? null);
    setTab("");
    setRange("");
  };

  const handleRun = async () => {
    if (preview.isPending) return;
    if (!file) {
      toast.error("Pick a file first");
      return;
    }
    setError(null);
    try {
      const res = await preview.mutateAsync({
        source: {
          kind: "google_drive",
          connectorId: sourceId,
          fileId: file.id,
          fileName: file.name,
          mimeType: file.mimeType,
          ...(file.isSheet ? {} : { format: inferFormat(file.name) }),
          ...(tab ? { sheet: tab } : {}),
          ...(file.isSheet && range.trim() ? { range: range.trim().toUpperCase() } : {}),
        },
      });
      const rows = (res.rows ?? []).filter((r): r is Row => typeof r === "object" && r !== null);
      const fields = res.fields?.length ? res.fields.map((f) => f.key) : Object.keys(rows[0] ?? {});
      setResult({ fields, rows, elapsedMs: res.elapsedMs, name: tab ? `${file.name} · ${tab}` : file.name });
    } catch (err) {
      const message = isApiError(err) ? err.message : "Request failed";
      toast.error(message);
      setResult(null);
      setError(message);
    }
  };

  const shownRows = useMemo(() => {
    if (!result) return [];
    const needle = filter.trim().toLowerCase();
    if (!needle) return result.rows;
    return result.rows.filter((r) => result.fields.some((f) => fmtSheetCell(r[f]).toLowerCase().includes(needle)));
  }, [result, filter]);

  const columns = useMemo<GridColumn<Row>[]>(
    () =>
      (result?.fields ?? []).map((f) => ({
        key: f,
        cellClassName: "max-w-80 truncate border-r border-border px-2 py-1.5",
        render: (row) => fmtSheetCell(row[f]),
      })),
    [result],
  );

  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleRun();
    }
  };

  return (
    <div className={`flex h-full min-h-0 flex-col ${className ?? ""}`}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2 sm:px-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-fg-subtle" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Drive…"
            className="h-7 w-36 pl-7 text-[11px]"
          />
        </div>
        <Select value={file?.id ?? null} onValueChange={(v) => pickFile(v ?? "")}>
          <SelectTrigger className="h-7 w-56 text-[11px]">
            <SelectValue placeholder={filesQuery.isLoading ? "Loading files…" : "Choose a file…"}>
              {() => file?.name ?? ""}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {files.length === 0 ? (
              <div className="px-2 py-3 text-xs text-muted-foreground">
                {filesQuery.isLoading ? "Loading…" : "Nothing shared with this service account"}
              </div>
            ) : (
              files.map((f) => (
                <SelectItem key={f.id} value={f.id} className="text-xs">
                  <span className="inline-flex items-center gap-2">
                    {f.name}
                    <span className="text-[11px] text-fg-subtle">{f.isSheet ? "sheet" : inferFormat(f.name)}</span>
                  </span>
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
        {file?.isSheet ? (
          <>
            <Select value={tab || null} onValueChange={(v) => setTab(v ?? "")}>
              <SelectTrigger className="h-7 w-36 text-[11px]">
                <SelectValue placeholder={tabsQuery.isLoading ? "Reading tabs…" : "First tab"} />
              </SelectTrigger>
              <SelectContent>
                {tabs.map((t) => (
                  <SelectItem key={t} value={t} className="text-xs">
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              value={range}
              onChange={(e) => setRange(e.target.value)}
              onKeyDown={onEnter}
              placeholder="Range, e.g. B2:H"
              className="h-7 w-32 tabular-nums text-[11px]"
            />
          </>
        ) : (
          file &&
          inferFormat(file.name) === "excel" && (
            <Input
              value={tab}
              onChange={(e) => setTab(e.target.value)}
              onKeyDown={onEnter}
              placeholder="Sheet1"
              className="h-7 w-32 text-[11px]"
            />
          )
        )}
        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={preview.isPending || !file}
          className="ml-auto inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-foreground px-2.5 text-[11px] font-medium text-background transition-colors hover:bg-foreground/90 disabled:opacity-50"
        >
          {preview.isPending ? <Loader2 className="size-3 animate-spin" /> : <Play className="size-3" />}
          Run
        </button>
      </div>

      {error ? (
        <div className="p-4 text-xs text-error">{error}</div>
      ) : !result ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon={<Sheet />}
            title={file ? "Run to read the sheet" : "Pick a file to begin"}
            description="Choose a file shared with this connection's service account, then a tab and an optional A1 range."
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-3 text-xs sm:px-4">
            <StatusPill status="ok">
              {shownRows.length === result.rows.length
                ? `${result.rows.length} rows`
                : `${shownRows.length} of ${result.rows.length} rows`}
            </StatusPill>
            {typeof result.elapsedMs === "number" && (
              <span className="tabular-nums text-[11px] text-fg-subtle">{result.elapsedMs}ms</span>
            )}
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter rows…"
              className="ml-auto h-6 w-40 text-[11px]"
            />
            <ResultExportButtons
              compact
              getResult={() => ({
                name: result.name,
                fields: result.fields,
                rows: shownRows,
                origin: `google drive · ${result.name}`,
                backHref: "/sql/console",
                backLabel: "Query Labs",
              })}
            />
          </div>
          <div className="min-h-0 flex-1">
            <ResultGrid columns={columns} rows={shownRows} rowId={(_, i) => String(i)} />
          </div>
        </div>
      )}
    </div>
  );
}
