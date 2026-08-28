"use client";

// Spreadsheet workspace — opened from a query-result grid ("Open in Sheet") or
// blank. The imported result is a snapshot; edits are kept per sheet id in
// localStorage so a refresh or a second visit resumes where you left off.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Spreadsheet } from "@/components/sheet/Spreadsheet";
import { cellRef } from "@/lib/sheet-formula";
import {
  clearSheetDoc,
  readSheetDoc,
  readSheetPayload,
  writeSheetDoc,
  MAX_SHEET_ROWS,
  type SheetDoc,
  type SheetPayload,
} from "@/lib/sheet-transfer";
import { Grid3x3, RotateCcw, Table2 } from "lucide-react";

const EXTRA_ROWS = 30;
const EXTRA_COLS = 4;

function fmtCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** Header row + one row per record, with slack rows/columns to work in. */
function docFromPayload(payload: SheetPayload): SheetDoc {
  const cells: Record<string, string> = {};
  const formats: SheetDoc["formats"] = {};
  payload.fields.forEach((f, c) => {
    cells[cellRef(0, c)] = f;
    formats[cellRef(0, c)] = { bold: true };
  });
  payload.rows.forEach((row, r) => {
    payload.fields.forEach((f, c) => {
      const val = fmtCell(row[f]);
      if (val !== "") cells[cellRef(r + 1, c)] = val;
    });
  });
  return {
    cells,
    formats,
    rowCount: payload.rows.length + 1 + EXTRA_ROWS,
    colCount: payload.fields.length + EXTRA_COLS,
    colWidths: {},
  };
}

function blankDoc(): SheetDoc {
  return { cells: {}, formats: {}, rowCount: 100, colCount: 12, colWidths: {} };
}

function SheetWorkspace() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";

  const [payload, setPayload] = useState<SheetPayload | null>(null);
  const [doc, setDoc] = useState<SheetDoc | null>(null);
  const [missing, setMissing] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load once on mount: saved edits win over the imported snapshot.
  useEffect(() => {
    if (!id) {
      setDoc(blankDoc());
      return;
    }
    const p = readSheetPayload(id);
    setPayload(p);
    const saved = readSheetDoc(id);
    if (saved) setDoc(saved);
    else if (p) setDoc(docFromPayload(p));
    else setMissing(true);
  }, [id]);

  const onChange = useCallback(
    (next: SheetDoc) => {
      setDoc(next);
      if (!id) return;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => writeSheetDoc(id, next), 300);
    },
    [id],
  );

  const resetToResult = useCallback(() => {
    if (!payload || !id) return;
    clearSheetDoc(id);
    setDoc(docFromPayload(payload));
  }, [payload, id]);

  const fileName = useMemo(
    () => (payload?.name ?? "sheet").replace(/[^\w.-]+/g, "-").toLowerCase(),
    [payload],
  );

  if (missing) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <Table2 className="h-10 w-10 text-muted-foreground/30" />
        <div className="space-y-1">
          <p className="text-sm font-medium">This sheet is no longer available</p>
          <p className="max-w-sm text-xs text-muted-foreground">
            Imported results are kept locally and the oldest ones are dropped. Re-run the query and
            open it in a sheet again.
          </p>
        </div>
        <Link href="/sql/console">
          <Button size="sm" variant="outline" className="h-8 text-xs">Back to SQL console</Button>
        </Link>
      </div>
    );
  }

  if (!doc) {
    return <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Loading sheet…</div>;
  }

  const truncated = payload && payload.rows.length >= MAX_SHEET_ROWS;

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="flex items-center justify-between gap-4 border-b border-border bg-card px-4 py-2.5 shrink-0">
        <div className="flex min-w-0 items-center gap-3">
          <Grid3x3 className="h-4 w-4 shrink-0 text-primary" />
          <h1 className="truncate text-sm font-bold tracking-tight">{payload?.name ?? "Untitled sheet"}</h1>
          {payload?.origin && (
            <span className="hidden truncate font-mono text-[11px] text-muted-foreground md:block">
              {payload.origin}
            </span>
          )}
          {truncated && (
            <Badge variant="outline" className="border-amber-500 text-amber-500 shrink-0">
              first {MAX_SHEET_ROWS.toLocaleString()} rows
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {payload && (
            <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={resetToResult}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset to result
            </Button>
          )}
          <Link href={payload?.backHref ?? "/sql/console"}>
            <Button variant="ghost" size="sm" className="h-7 text-xs">
              {payload?.backLabel ?? "SQL console"}
            </Button>
          </Link>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <Spreadsheet doc={doc} onChange={onChange} fileName={fileName} />
      </div>
    </div>
  );
}

export default function SheetPage() {
  return (
    <Suspense fallback={<div className="flex h-full items-center justify-center text-xs text-muted-foreground">Loading…</div>}>
      <SheetWorkspace />
    </Suspense>
  );
}
