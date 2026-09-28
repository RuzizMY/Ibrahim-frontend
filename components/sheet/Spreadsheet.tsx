"use client";

// Google-Sheets-style grid: A1 addressing, live formulas, range selection,
// keyboard navigation, copy/paste (relative refs re-pointed), fill-down,
// column resize, row/column insert-delete and cell formatting.
//
// Rows are windowed, so a 20k-row query result stays responsive.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  cellRef,
  colIndex,
  colName,
  makeEvaluator,
  shiftFormula,
  type CellVal,
} from "@/lib/sheet-formula";
import type { CellFormat, SheetDoc } from "@/lib/sheet-transfer";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  Bold,
  Columns3,
  Copy,
  Download,
  Italic,
  Rows3,
  Trash2,
} from "lucide-react";

const ROW_H = 26;
const HEAD_H = 28;
const NUM_W = 56;
export const DEFAULT_COL_W = 132;
const OVERSCAN = 12;

interface Pos {
  r: number;
  c: number;
}

interface ClipSnapshot {
  tsv: string;
  cells: string[][];
  origin: Pos;
}

export function Spreadsheet({
  doc,
  onChange,
  fileName = "sheet",
}: {
  doc: SheetDoc;
  onChange: (next: SheetDoc) => void;
  fileName?: string;
}) {
  const [sel, setSel] = useState<Pos>({ r: 0, c: 0 });
  const [anchor, setAnchor] = useState<Pos>({ r: 0, c: 0 });
  const [editing, setEditing] = useState<Pos | null>(null);
  const [draft, setDraft] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(600);
  const [dragging, setDragging] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const clipRef = useRef<ClipSnapshot | null>(null);

  const evaluator = useMemo(() => makeEvaluator(doc.cells), [doc.cells]);

  const width = useCallback((c: number) => doc.colWidths[c] ?? DEFAULT_COL_W, [doc.colWidths]);
  const totalWidth = useMemo(() => {
    let w = NUM_W;
    for (let c = 0; c < doc.colCount; c++) w += width(c);
    return w;
  }, [doc.colCount, width]);

  const range = useMemo(
    () => ({
      r1: Math.min(sel.r, anchor.r),
      r2: Math.max(sel.r, anchor.r),
      c1: Math.min(sel.c, anchor.c),
      c2: Math.max(sel.c, anchor.c),
    }),
    [sel, anchor],
  );

  // ── Doc mutation helpers ────────────────────────────────────────────────

  const setCells = useCallback(
    (patch: Record<string, string>) => {
      const cells = { ...doc.cells };
      for (const [ref, val] of Object.entries(patch)) {
        if (val === "") delete cells[ref];
        else cells[ref] = val;
      }
      onChange({ ...doc, cells });
    },
    [doc, onChange],
  );

  const setCell = useCallback((ref: string, val: string) => setCells({ [ref]: val }), [setCells]);

  const rawAt = useCallback((r: number, c: number) => doc.cells[cellRef(r, c)] ?? "", [doc.cells]);

  const shownAt = useCallback(
    (r: number, c: number) => evaluator.display(cellRef(r, c)),
    [evaluator],
  );

  // ── Editing ─────────────────────────────────────────────────────────────

  const beginEdit = useCallback(
    (pos: Pos, initial?: string) => {
      setEditing(pos);
      setDraft(initial ?? rawAt(pos.r, pos.c));
    },
    [rawAt],
  );

  const commit = useCallback(
    (move: Pos | null) => {
      if (editing) setCell(cellRef(editing.r, editing.c), draft);
      setEditing(null);
      if (move) {
        setSel(move);
        setAnchor(move);
      }
      scrollRef.current?.focus();
    },
    [editing, draft, setCell],
  );

  const cancel = useCallback(() => {
    setEditing(null);
    scrollRef.current?.focus();
  }, []);

  // ── Navigation ──────────────────────────────────────────────────────────

  const clamp = useCallback(
    (p: Pos): Pos => ({
      r: Math.max(0, Math.min(doc.rowCount - 1, p.r)),
      c: Math.max(0, Math.min(doc.colCount - 1, p.c)),
    }),
    [doc.rowCount, doc.colCount],
  );

  const moveTo = useCallback(
    (p: Pos, extend: boolean) => {
      const next = clamp(p);
      setSel(next);
      if (!extend) setAnchor(next);
      // Keep the cursor in view vertically.
      const el = scrollRef.current;
      if (el) {
        const top = HEAD_H + next.r * ROW_H;
        if (top < el.scrollTop + HEAD_H) el.scrollTop = top - HEAD_H;
        else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
      }
    },
    [clamp],
  );

  // ── Clipboard ───────────────────────────────────────────────────────────

  const copySelection = useCallback(() => {
    const cells: string[][] = [];
    for (let r = range.r1; r <= range.r2; r++) {
      const row: string[] = [];
      for (let c = range.c1; c <= range.c2; c++) row.push(rawAt(r, c));
      cells.push(row);
    }
    const tsv = cells.map((row) => row.join("\t")).join("\n");
    clipRef.current = { tsv, cells, origin: { r: range.r1, c: range.c1 } };
    void navigator.clipboard?.writeText(tsv).catch(() => undefined);
  }, [range, rawAt]);

  const pasteGrid = useCallback(
    (cells: string[][], origin: Pos | null) => {
      const patch: Record<string, string> = {};
      let maxR = doc.rowCount;
      let maxC = doc.colCount;
      cells.forEach((row, dr) => {
        row.forEach((raw, dc) => {
          const r = sel.r + dr;
          const c = sel.c + dc;
          maxR = Math.max(maxR, r + 1);
          maxC = Math.max(maxC, c + 1);
          const shifted =
            origin && raw.startsWith("=")
              ? shiftFormula(raw, sel.r - origin.r, sel.c - origin.c)
              : raw;
          patch[cellRef(r, c)] = shifted;
        });
      });
      const next = { ...doc, cells: { ...doc.cells } };
      for (const [ref, val] of Object.entries(patch)) {
        if (val === "") delete next.cells[ref];
        else next.cells[ref] = val;
      }
      next.rowCount = maxR;
      next.colCount = maxC;
      onChange(next);
    },
    [doc, onChange, sel],
  );

  const onPaste = useCallback(
    (e: React.ClipboardEvent) => {
      if (editing) return;
      e.preventDefault();
      const text = e.clipboardData.getData("text/plain");
      const snap = clipRef.current;
      if (snap && snap.tsv === text) {
        pasteGrid(snap.cells, snap.origin);
        return;
      }
      if (!text) return;
      pasteGrid(
        text.replace(/\r/g, "").split("\n").map((line) => line.split("\t")),
        null,
      );
    },
    [editing, pasteGrid],
  );

  /** Ctrl/Cmd+D — copy the top row of the selection down, re-pointing refs. */
  const fillDown = useCallback(() => {
    if (range.r2 === range.r1) return;
    const patch: Record<string, string> = {};
    for (let c = range.c1; c <= range.c2; c++) {
      const src = rawAt(range.r1, c);
      for (let r = range.r1 + 1; r <= range.r2; r++) {
        patch[cellRef(r, c)] = src.startsWith("=") ? shiftFormula(src, r - range.r1, 0) : src;
      }
    }
    setCells(patch);
  }, [range, rawAt, setCells]);

  const clearSelection = useCallback(() => {
    const patch: Record<string, string> = {};
    for (let r = range.r1; r <= range.r2; r++)
      for (let c = range.c1; c <= range.c2; c++) patch[cellRef(r, c)] = "";
    setCells(patch);
  }, [range, setCells]);

  // ── Structure edits (contents shift; formulas keep their original refs) ──

  const shiftCells = useCallback(
    (kind: "row" | "col", at: number, delta: 1 | -1) => {
      const cells: Record<string, string> = {};
      for (const [ref, val] of Object.entries(doc.cells)) {
        const m = /^([A-Z]+)([0-9]+)$/.exec(ref);
        if (!m) continue;
        let r = Number(m[2]) - 1;
        let c = colIndex(m[1]);
        if (kind === "row") {
          if (delta === -1 && r === at) continue;
          if (r >= at) r += delta;
        } else {
          if (delta === -1 && c === at) continue;
          if (c >= at) c += delta;
        }
        if (r < 0 || c < 0) continue;
        cells[cellRef(r, c)] = val;
      }
      onChange({
        ...doc,
        cells,
        rowCount: kind === "row" ? Math.max(1, doc.rowCount + delta) : doc.rowCount,
        colCount: kind === "col" ? Math.max(1, doc.colCount + delta) : doc.colCount,
      });
    },
    [doc, onChange],
  );

  const applyFormat = useCallback(
    (patch: CellFormat) => {
      const formats = { ...doc.formats };
      for (let r = range.r1; r <= range.r2; r++) {
        for (let c = range.c1; c <= range.c2; c++) {
          const ref = cellRef(r, c);
          const next = { ...(formats[ref] ?? {}), ...patch };
          if (!next.bold && !next.italic && !next.align) delete formats[ref];
          else formats[ref] = next;
        }
      }
      onChange({ ...doc, formats });
    },
    [doc, onChange, range],
  );

  const selFormat = doc.formats[cellRef(sel.r, sel.c)] ?? {};

  const exportCsv = useCallback(() => {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines: string[] = [];
    for (let r = 0; r < doc.rowCount; r++) {
      const row: string[] = [];
      for (let c = 0; c < doc.colCount; c++) row.push(esc(shownAt(r, c)));
      lines.push(row.join(","));
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [doc.rowCount, doc.colCount, shownAt, fileName]);

  // ── Keyboard ────────────────────────────────────────────────────────────

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "c") {
      e.preventDefault();
      copySelection();
      return;
    }
    if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      fillDown();
      return;
    }
    switch (e.key) {
      case "ArrowUp":
        e.preventDefault();
        moveTo({ r: sel.r - 1, c: sel.c }, e.shiftKey);
        return;
      case "ArrowDown":
        e.preventDefault();
        moveTo({ r: sel.r + 1, c: sel.c }, e.shiftKey);
        return;
      case "ArrowLeft":
        e.preventDefault();
        moveTo({ r: sel.r, c: sel.c - 1 }, e.shiftKey);
        return;
      case "ArrowRight":
        e.preventDefault();
        moveTo({ r: sel.r, c: sel.c + 1 }, e.shiftKey);
        return;
      case "Tab":
        e.preventDefault();
        moveTo({ r: sel.r, c: sel.c + (e.shiftKey ? -1 : 1) }, false);
        return;
      case "Enter":
      case "F2":
        e.preventDefault();
        beginEdit(sel);
        return;
      case "Delete":
      case "Backspace":
        e.preventDefault();
        clearSelection();
        return;
      case "Home":
        e.preventDefault();
        moveTo({ r: sel.r, c: 0 }, e.shiftKey);
        return;
      case "Escape":
        setAnchor(sel);
        return;
    }
    if (!mod && e.key.length === 1) {
      e.preventDefault();
      beginEdit(sel, e.key);
    }
  };

  // ── Column resize ───────────────────────────────────────────────────────

  const startResize = (c: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = width(c);
    const move = (ev: MouseEvent) => {
      const next = Math.max(48, startW + ev.clientX - startX);
      onChange({ ...doc, colWidths: { ...doc.colWidths, [c]: next } });
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // ── Windowing ───────────────────────────────────────────────────────────

  // Drag-select must end even when the mouse is released outside the grid.
  useEffect(() => {
    const up = () => setDragging(false);
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewH(el.clientHeight));
    ro.observe(el);
    setViewH(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  const startRow = Math.max(0, Math.floor((scrollTop - HEAD_H) / ROW_H) - OVERSCAN);
  const endRow = Math.min(doc.rowCount, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN);
  const rows = useMemo(
    () => Array.from({ length: Math.max(0, endRow - startRow) }, (_, i) => startRow + i),
    [startRow, endRow],
  );
  const cols = useMemo(() => Array.from({ length: doc.colCount }, (_, i) => i), [doc.colCount]);

  // ── Selection stats ─────────────────────────────────────────────────────

  const stats = useMemo(() => {
    const values: CellVal[] = [];
    for (let r = range.r1; r <= range.r2; r++)
      for (let c = range.c1; c <= range.c2; c++) values.push(evaluator.get(cellRef(r, c)).value);
    const numbers = values.filter((v): v is number => typeof v === "number");
    const filled = values.filter((v) => v !== null && v !== "").length;
    const sum = numbers.reduce((a, b) => a + b, 0);
    return { count: filled, sum, avg: numbers.length ? sum / numbers.length : null, numeric: numbers.length };
  }, [range, evaluator]);

  const selRef = cellRef(sel.r, sel.c);
  const multi = range.r1 !== range.r2 || range.c1 !== range.c2;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-card px-2 py-1.5">
        <ToolBtn label="Insert row" onClick={() => shiftCells("row", sel.r, 1)} icon={<Rows3 className="size-3.5" />} />
        <ToolBtn label="Delete row" onClick={() => shiftCells("row", sel.r, -1)} icon={<Trash2 className="size-3.5" />} />
        <Sep />
        <ToolBtn label="Insert column" onClick={() => shiftCells("col", sel.c, 1)} icon={<Columns3 className="size-3.5" />} />
        <ToolBtn
          label="Delete column"
          onClick={() => shiftCells("col", sel.c, -1)}
          icon={<Trash2 className="size-3.5 rotate-90" />}
        />
        <Sep />
        <ToolBtn
          label="Bold"
          active={selFormat.bold}
          onClick={() => applyFormat({ bold: !selFormat.bold })}
          icon={<Bold className="size-3.5" />}
        />
        <ToolBtn
          label="Italic"
          active={selFormat.italic}
          onClick={() => applyFormat({ italic: !selFormat.italic })}
          icon={<Italic className="size-3.5" />}
        />
        <ToolBtn
          label="Align left"
          active={selFormat.align === "left"}
          onClick={() => applyFormat({ align: "left" })}
          icon={<AlignLeft className="size-3.5" />}
        />
        <ToolBtn
          label="Align center"
          active={selFormat.align === "center"}
          onClick={() => applyFormat({ align: "center" })}
          icon={<AlignCenter className="size-3.5" />}
        />
        <ToolBtn
          label="Align right"
          active={selFormat.align === "right"}
          onClick={() => applyFormat({ align: "right" })}
          icon={<AlignRight className="size-3.5" />}
        />
        <Sep />
        <ToolBtn label="Fill down (⌘D)" onClick={fillDown} icon={<ArrowDownToLine className="size-3.5" />} />
        <ToolBtn label="Copy (⌘C)" onClick={copySelection} icon={<Copy className="size-3.5" />} />
        <div className="ml-auto flex items-center gap-1 shrink-0">
          <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5" onClick={() => onChange({ ...doc, rowCount: doc.rowCount + 50 })}>
            +50 rows
          </Button>
          <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5" onClick={() => onChange({ ...doc, colCount: doc.colCount + 5 })}>
            +5 cols
          </Button>
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={exportCsv}>
            <Download className="size-3.5" /> CSV
          </Button>
        </div>
      </div>

      {/* Formula bar */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-2 py-1.5">
        <span className="w-16 shrink-0 rounded-md border border-border bg-elev-2 px-2 py-0.5 text-center tabular-nums text-xs text-foreground">
          {selRef}
        </span>
        <span className="shrink-0 font-mono text-xs italic text-fg-subtle">fx</span>
        <Input
          key={`${selRef}-${editing ? "edit" : "view"}`}
          className="h-7 font-mono text-xs"
          value={editing && editing.r === sel.r && editing.c === sel.c ? draft : rawAt(sel.r, sel.c)}
          onChange={(e) => {
            if (!editing) beginEdit(sel, e.target.value);
            else setDraft(e.target.value);
          }}
          onFocus={() => { if (!editing) beginEdit(sel); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit({ r: sel.r + 1, c: sel.c });
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancel();
            }
          }}
          placeholder="Value or =SUM(A1:A10)"
        />
      </div>

      {/* Grid */}
      <div
        ref={scrollRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
        onMouseUp={() => setDragging(false)}
        className="min-h-0 flex-1 select-none overflow-auto bg-card outline-none"
      >
        <div style={{ width: totalWidth }} className="relative">
          {/* Column headers */}
          <div className="sticky top-0 z-20 flex bg-elev-2" style={{ height: HEAD_H }}>
            <div
              className="sticky left-0 z-30 shrink-0 border-b border-r border-border bg-elev-2"
              style={{ width: NUM_W, height: HEAD_H }}
            />
            {cols.map((c) => (
              <div
                key={c}
                onMouseDown={() => {
                  setSel({ r: 0, c });
                  setAnchor({ r: doc.rowCount - 1, c });
                }}
                className={cn(
                  "relative shrink-0 cursor-pointer border-b border-r border-border text-center text-[11px] font-medium leading-[28px] transition-colors duration-200",
                  c >= range.c1 && c <= range.c2 ? "bg-elev-3 text-foreground" : "bg-elev-2 text-fg-subtle hover:text-foreground",
                )}
                style={{ width: width(c), height: HEAD_H }}
              >
                {colName(c)}
                <div
                  onMouseDown={(e) => startResize(c, e)}
                  className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-primary/50"
                />
              </div>
            ))}
          </div>

          <div style={{ height: startRow * ROW_H }} />

          {rows.map((r) => (
            <div key={r} className="flex" style={{ height: ROW_H }}>
              <div
                onMouseDown={() => {
                  setSel({ r, c: 0 });
                  setAnchor({ r, c: doc.colCount - 1 });
                }}
                className={cn(
                  "sticky left-0 z-10 shrink-0 cursor-pointer border-b border-r border-border text-center text-[11px] leading-[26px] tabular-nums transition-colors duration-200",
                  r >= range.r1 && r <= range.r2 ? "bg-elev-3 text-foreground" : "bg-elev-2 text-fg-subtle hover:text-foreground",
                )}
                style={{ width: NUM_W, height: ROW_H }}
              >
                {r + 1}
              </div>
              {cols.map((c) => {
                const inRange = r >= range.r1 && r <= range.r2 && c >= range.c1 && c <= range.c2;
                const isCursor = r === sel.r && c === sel.c;
                const isEditing = editing?.r === r && editing?.c === c;
                const fmt = doc.formats[cellRef(r, c)] ?? {};
                const cell = evaluator.get(cellRef(r, c));
                const text = cell.error ?? (cell.value === null ? "" : shownAt(r, c));
                const numeric = typeof cell.value === "number";
                return (
                  <div
                    key={c}
                    onMouseDown={(e) => {
                      if (isEditing) return;
                      if (editing) commit(null);
                      setDragging(true);
                      setSel({ r, c });
                      if (!e.shiftKey) setAnchor({ r, c });
                      scrollRef.current?.focus();
                    }}
                    onMouseEnter={() => {
                      if (dragging) setSel({ r, c });
                    }}
                    onDoubleClick={() => beginEdit({ r, c })}
                    className={cn(
                      "relative shrink-0 truncate border-b border-r border-border px-1.5 text-xs leading-[26px] tabular-nums text-muted-foreground",
                      inRange && !isCursor && "bg-primary/8 text-foreground",
                      isCursor && "z-10 bg-elev-2 text-foreground outline outline-2 -outline-offset-1 outline-primary",
                      cell.error && "text-error",
                      fmt.bold && "font-semibold text-foreground",
                      fmt.italic && "italic",
                      fmt.align === "center" && "text-center",
                      fmt.align === "right" && "text-right",
                      !fmt.align && numeric && "text-right",
                    )}
                    style={{ width: width(c), height: ROW_H }}
                    title={text}
                  >
                    {isEditing ? (
                      <input
                        autoFocus
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onBlur={() => commit(null)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commit({ r: r + 1, c });
                          } else if (e.key === "Tab") {
                            e.preventDefault();
                            commit({ r, c: c + (e.shiftKey ? -1 : 1) });
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            cancel();
                          }
                        }}
                        className="absolute inset-0 z-20 w-full bg-elev-2 px-1.5 text-xs tabular-nums text-foreground outline outline-2 -outline-offset-1 outline-primary"
                      />
                    ) : (
                      text
                    )}
                  </div>
                );
              })}
            </div>
          ))}

          <div style={{ height: Math.max(0, (doc.rowCount - endRow) * ROW_H) }} />
        </div>
      </div>

      {/* Status bar */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-card px-3 py-1.5 tabular-nums text-[11px] text-fg-subtle">
        <span className="text-muted-foreground">
          {multi ? `${cellRef(range.r1, range.c1)}:${cellRef(range.r2, range.c2)}` : selRef}
        </span>
        {multi && (
          <>
            <span className="tabular-nums">Count {stats.count}</span>
            {stats.numeric > 0 && (
              <>
                <span className="tabular-nums">Sum {Math.round(stats.sum * 1e6) / 1e6}</span>
                <span className="tabular-nums">Avg {stats.avg !== null ? Math.round(stats.avg * 1e6) / 1e6 : "—"}</span>
              </>
            )}
          </>
        )}
        <span className="ml-auto tabular-nums">
          {doc.rowCount} rows × {doc.colCount} cols
        </span>
      </div>
    </div>
  );
}

function ToolBtn({
  label,
  icon,
  onClick,
  active,
}: {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      title={label}
      onClick={onClick}
      className={cn("size-7 shrink-0 text-fg-subtle hover:text-foreground", active && "bg-elev-3 text-foreground")}
    >
      {icon}
    </Button>
  );
}

const Sep = () => <div className="mx-1 h-5 w-px shrink-0 bg-border" />;
