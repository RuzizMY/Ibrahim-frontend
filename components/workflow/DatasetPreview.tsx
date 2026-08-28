"use client";

// WORKFLOW_DAG W3 — what a task produced when it produced too much to store.
//
// The output tab's promise ("debugging never requires S3 access") has to survive
// the payload leaving Postgres. So a spilled output reads here as a real table:
// schema, row count, the first 100 rows, and a way to take the rest away.

import { useState } from "react";
import { Download, FileJson, HardDrive } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/api/toast";
import { useWorkflowDatasetPreview } from "@/hooks/api/useWorkflows";
import { api, isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { DataRef } from "@/lib/api/endpoints/workflows";

const PAGE = 100;

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

const cell = (v: unknown): string =>
  v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

export function DatasetPreview({ dataRef }: { dataRef: DataRef }) {
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const datasetId = dataRef.datasetId;
  const preview = useWorkflowDatasetPreview(datasetId, offset, PAGE);

  // A ref whose registry row never landed (or was swept) still has a uri worth
  // showing — it just cannot be paged through.
  if (!datasetId) {
    return (
      <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1">
        <p className="text-xs text-muted-foreground">
          This output is stored as a dataset, but it is no longer in the registry — preview and
          download are unavailable.
        </p>
        <p className="font-mono text-[11px] break-all">{dataRef.uri}</p>
      </div>
    );
  }

  const rows = preview.data?.rows ?? [];
  const schema = preview.data?.schema ?? dataRef.schema ?? [];
  const columns = schema.map((f) => f.name);
  const total = preview.data?.dataset.rows ?? dataRef.rows ?? null;

  async function downloadNdjson() {
    setBusy(true);
    try {
      const { url } = await api.workflows.datasetDownload(datasetId!);
      window.open(url, "_blank", "noopener");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to sign a download link");
    } finally {
      setBusy(false);
    }
  }

  async function downloadCsv() {
    setBusy(true);
    try {
      const csv = await api.workflows.datasetCsv(datasetId!);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${preview.data?.dataset.taskId ?? "dataset"}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to build the CSV");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge variant="outline" className="border-sky-500 text-sky-500 text-[10px]">
              <HardDrive className="mr-1 h-3 w-3" />
              dataset
            </Badge>
            <Badge variant="outline" className="font-mono text-[10px]">
              {dataRef.format}
            </Badge>
            {dataRef.truncated && (
              <Badge variant="outline" className="border-amber-500 text-amber-500 text-[10px]">
                partial — hit the row cap
              </Badge>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {total !== null ? `${total.toLocaleString()} rows` : "rows unknown"} ·{" "}
            {formatBytes(preview.data?.dataset.bytes ?? dataRef.bytes)}
            {preview.data?.dataset.expiresAt && (
              <> · expires {new Date(preview.data.dataset.expiresAt).toLocaleDateString()}</>
            )}
          </p>
          <p className="font-mono text-[10px] text-muted-foreground break-all">{dataRef.uri}</p>
        </div>
        <div className="flex flex-col gap-1 shrink-0">
          <Button variant="outline" size="sm" className="h-7" disabled={busy} onClick={downloadNdjson}>
            <Download className="mr-2 h-3.5 w-3.5" />
            NDJSON
          </Button>
          <Button variant="ghost" size="sm" className="h-7" disabled={busy} onClick={downloadCsv}>
            <FileJson className="mr-2 h-3.5 w-3.5" />
            CSV
          </Button>
        </div>
      </div>

      {schema.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {schema.map((f) => (
            <span
              key={f.name}
              className="rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px]"
            >
              {f.name}
              <span className="text-muted-foreground"> :{f.type}</span>
            </span>
          ))}
        </div>
      )}

      {preview.isLoading ? (
        <p className="text-xs text-muted-foreground">Reading the first rows…</p>
      ) : preview.error ? (
        <p className="text-xs text-destructive">
          {isApiError(preview.error) ? preview.error.message : "Failed to read the dataset"}
        </p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">This dataset is empty.</p>
      ) : (
        <div className="max-h-72 overflow-auto rounded-md border border-border">
          <table className="w-full text-[11px]">
            <thead className="sticky top-0 bg-muted/80 backdrop-blur">
              <tr>
                {columns.map((c) => (
                  <th key={c} className="px-2 py-1 text-left font-mono font-medium whitespace-nowrap">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i} className={cn("border-t border-border/60", i % 2 === 1 && "bg-muted/20")}>
                  {columns.map((c) => (
                    <td key={c} className="px-2 py-1 font-mono max-w-[220px] truncate">
                      {cell((row as Record<string, unknown>)?.[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>
          Rows {rows.length === 0 ? 0 : offset + 1}–{offset + rows.length}
          {total !== null ? ` of ${total.toLocaleString()}` : ""}
        </span>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE))}
          >
            Previous
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2"
            disabled={!preview.data?.hasMore}
            onClick={() => setOffset(offset + PAGE)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
