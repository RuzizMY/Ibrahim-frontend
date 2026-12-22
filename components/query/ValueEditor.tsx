"use client";

/**
 * One full-size editor for ONE cell value — the thing a 240px-wide grid cell
 * cannot be.
 *
 * Both Discover grids truncate a cell to one clipped line, which is right for
 * scanning a table and useless the moment a column holds a paragraph, a stack
 * trace or a JSON document: the inline `<input>` shows about forty characters
 * of it and scrolls sideways through the rest. This is the same value in a
 * dialog, with the two shapes that actually turn up given their own treatment —
 * plain text in a mono textarea, JSON in Monaco with validation and formatting.
 *
 * What it deliberately does NOT do is write. It hands back a STRING and the
 * caller commits it through the path it already owns (SQL's dirty-row map,
 * Mongo's `$set`). A second write path here would be a second set of rules
 * about what is dirty — the reasoning `RecordDrawer` states for staying
 * read-only, applied to an editor that does edit.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import { AlertTriangle, Braces, Check, Expand, Eraser, Minimize2, Type, Wand2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { IBRAHIM_MONACO_THEME, defineIbrahimTheme } from "@/lib/monaco-theme";
import { cn } from "@/lib/utils";

// ── Detection ────────────────────────────────────────────────────────────────

/** Past this, a cell is clipped in the grid and worth an expand affordance. */
export const EXPAND_MIN_CHARS = 48;

/**
 * JSON is decided on the TEXT, never on the column type alone: a `text` column
 * full of JSON is the common case (every app that ever stored a payload before
 * anyone reached for `jsonb`), and a `jsonb` column is allowed to hold `42`.
 * Only an object or an array counts — treating a bare `"a"` or `12` as JSON
 * would open Monaco on every string cell in the table.
 */
export function looksLikeJson(text: string): boolean {
  const t = text.trim();
  if (t.length < 2) return false;
  const open = t[0];
  const close = t[t.length - 1];
  if (!((open === "{" && close === "}") || (open === "[" && close === "]"))) return false;
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
  }
}

/** `json` · `jsonb` · `json[]` · mysql `json` — the types the database parses. */
export function isJsonColumnType(type?: string | null): boolean {
  if (!type) return false;
  return /json/i.test(type);
}

/** Worth offering the expand button for: long, multi-line, or structured. */
export function isExpandableText(text: string, columnType?: string | null): boolean {
  if (text.length > EXPAND_MIN_CHARS || text.includes("\n")) return true;
  if (BUFFER_SHAPE.test(text.trim())) return true;
  return isJsonColumnType(columnType) ? text.trim().length > 0 : looksLikeJson(text);
}

// ── Binary columns ───────────────────────────────────────────────────────────

/**
 * `bytea` / `varbinary` arrives from the query proxy as node's JSON view of a
 * Buffer — `{"type":"Buffer","data":[123,34,…]}` — and the grid stringifies it,
 * so the cell reads as a list of byte numbers. That is unreadable AND unsafe to
 * edit: writing the string back would store the literal `{"type":"Buffer"…}`
 * text into the column. So decode it for reading and refuse the write.
 */
export interface DecodedBinary {
  text: string;
  encoding: "utf-8" | "hex";
  bytes: number;
}

const BUFFER_SHAPE = /^\{\s*"type"\s*:\s*"Buffer"\s*,/;

function toHex(bytes: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    out.push(
      [...bytes.slice(i, i + 16)].map((b) => b.toString(16).padStart(2, "0")).join(" "),
    );
  }
  return out.join("\n");
}

export function decodeBufferJson(text: string): DecodedBinary | null {
  const t = text.trim();
  if (!BUFFER_SHAPE.test(t)) return null;
  try {
    const o = JSON.parse(t) as { type?: string; data?: unknown };
    if (o?.type !== "Buffer" || !Array.isArray(o.data)) return null;
    const bytes = Uint8Array.from(o.data as number[]);
    const utf8 = new TextDecoder("utf-8").decode(bytes);
    // A replacement char or a stray control byte means these bytes are not
    // text, and showing mojibake would be a worse lie than showing hex.
    const printable = ![...utf8].some(
      (ch) => ch === "\uFFFD" || (ch < " " && ch !== "\n" && ch !== "\r" && ch !== "\t"),
    );
    return printable
      ? { text: utf8, encoding: "utf-8", bytes: bytes.length }
      : { text: toHex(bytes), encoding: "hex", bytes: bytes.length };
  } catch {
    return null;
  }
}

/**
 * The inverse of {@link decodeBufferJson} for a UTF-8 edit: the edited text,
 * encoded back into the same Buffer JSON the cell arrived as. Keeping one
 * representation means the grid still renders the cell decoded and dirty
 * tracking still compares strings; only the save turns it into a wire value.
 */
export function encodeBufferJson(text: string): string {
  return JSON.stringify({ type: "Buffer", data: [...new TextEncoder().encode(text)] });
}

/**
 * What the mutate route is sent for one cell. A Buffer JSON string becomes
 * `{ $binary: <base64> }`, which the backend binds as exact bytes. Sent as a
 * string it would be stored as the literal `{"type":"Buffer"…}` text.
 */
export function toMutateValue(v: unknown): unknown {
  if (typeof v !== "string" || !BUFFER_SHAPE.test(v.trim())) return v;
  try {
    const o = JSON.parse(v) as { type?: string; data?: unknown };
    if (o?.type !== "Buffer" || !Array.isArray(o.data)) return v;
    let bin = "";
    for (const b of o.data as number[]) bin += String.fromCharCode(b);
    return { $binary: btoa(bin) };
  } catch {
    return v;
  }
}

/**
 * One clipped line for the grid, in place of the byte list.
 *
 * Cached because this runs in a cell renderer: a page is fifty rows wide and a
 * `bytea` of any size would be re-parsed on every keystroke elsewhere in the
 * grid. The cache is bounded and keyed by the text itself, so a reload or an
 * edit simply misses.
 */
const previewCache = new Map<string, string | null>();

export function binaryPreview(text: string): string | null {
  if (!BUFFER_SHAPE.test(text.trim())) return null;
  const hit = previewCache.get(text);
  if (hit !== undefined) return hit;
  const d = decodeBufferJson(text);
  const out = d
    ? d.encoding === "utf-8"
      ? d.text.replace(/\s+/g, " ").slice(0, 120)
      : `${d.bytes} bytes · ${d.text.replace(/\s+/g, " ").slice(0, 120)}`
    : null;
  if (previewCache.size > 500) previewCache.clear();
  previewCache.set(text, out);
  return out;
}

type Mode = "json" | "text";

function initialMode(text: string, columnType?: string | null): Mode {
  if (looksLikeJson(text)) return "json";
  // An empty `jsonb` cell should open ready to type a document rather than
  // making the reader find the mode switch first.
  if (isJsonColumnType(columnType) && text.trim() === "") return "json";
  return "text";
}

function jsonError(text: string): string | null {
  const t = text.trim();
  if (t === "") return null;
  try {
    JSON.parse(t);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Invalid JSON";
  }
}

// ── Expand affordance ────────────────────────────────────────────────────────

/**
 * The button a grid cell reveals on hover. It is its own export so both grids
 * get the same target size and the same icon for the same act.
 */
export function CellExpandButton({
  onClick,
  title = "Expand",
  className,
}: {
  onClick: (e: React.MouseEvent) => void;
  title?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      // The inline cell editor commits on blur, which would unmount this button
      // between mousedown and mouseup and swallow the click. Keeping focus
      // where it is means the click actually lands.
      onMouseDown={(e) => e.preventDefault()}
      className={cn(
        "absolute right-0.5 top-1/2 -translate-y-1/2 z-10 grid h-5 w-5 place-items-center",
        "rounded border border-border bg-elev-3 text-fg-subtle opacity-0 shadow-sm transition",
        "hover:border-border-strong hover:text-foreground focus-visible:opacity-100",
        "group-hover/cell:opacity-100",
        className,
      )}
    >
      <Expand className="h-3 w-3" />
    </button>
  );
}

// ── Dialog ───────────────────────────────────────────────────────────────────

export interface ValueEditorDialogProps {
  open: boolean;
  /** Column or field name — the dialog heading. */
  field: string;
  /** `public.users · row 12`, a collection name, an `_id` … */
  context?: string;
  /** SQL column type. Drives the default mode and whether bad JSON blocks Save. */
  columnType?: string | null;
  /** The value as text. `""` is an empty value, not a missing one. */
  initial: string;
  readOnly?: boolean;
  /** Absent → the NULL button is not offered (Mongo's unset is a different act). */
  onSetNull?: () => void;
  onSave: (text: string) => void;
  onClose: () => void;
}

export function ValueEditorDialog({
  open,
  field,
  context,
  columnType,
  initial,
  readOnly = false,
  onSetNull,
  onSave,
  onClose,
}: ValueEditorDialogProps) {
  const [mode, setMode] = useState<Mode>("text");
  const [text, setText] = useState("");

  // Seed once per opening. Re-seeding on every render would throw away whatever
  // is being typed; seeding on `initial` alone would not re-open on the same
  // value twice.
  const binary = decodeBufferJson(initial);

  useEffect(() => {
    if (!open) return;
    // A binary column opens DECODED. The byte list is what the column is, not
    // what anybody came to read.
    const seed = binary ? binary.text : initial;
    setText(seed);
    setMode(initialMode(seed, binary ? undefined : columnType));
    // `initial`/`columnType` are the opening snapshot on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, field, context]);

  // A binary value that decodes as UTF-8 text is editable: the save encodes
  // the text back into bytes (see `encodeBufferJson`), so what is written is
  // the bytes of what is on screen, not a description of them. A hex dump is
  // a rendering of bytes that are not text, so it stays read-only.
  const locked = readOnly || binary?.encoding === "hex";

  const err = mode === "json" ? jsonError(text) : null;
  // A text column holding malformed JSON is still a valid text value, so the
  // error is a warning there. A real json/jsonb column would be refused by the
  // database, so refuse it here where the reader can still fix it.
  const blocked = err !== null && isJsonColumnType(columnType);
  const changed = text !== (binary ? binary.text : initial);

  const save = useCallback(() => {
    if (locked || blocked) return;
    // Unchanged bytes go back exactly as they came, so opening and saving a
    // blob never marks the cell dirty.
    if (binary) onSave(text === binary.text ? initial : encodeBufferJson(text));
    else onSave(text);
  }, [locked, blocked, onSave, text, binary, initial]);

  // Monaco swallows key events, so ⌘/Ctrl+Enter is registered on the editor
  // itself; a ref keeps the command calling the CURRENT save, not the one that
  // existed when the editor mounted.
  const saveRef = useRef(save);
  saveRef.current = save;

  const onMount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => saveRef.current());
  };

  const format = () => {
    try {
      setText(JSON.stringify(JSON.parse(text), null, 2));
    } catch {
      /* the error line already says why */
    }
  };
  const minify = () => {
    try {
      setText(JSON.stringify(JSON.parse(text)));
    } catch {
      /* same */
    }
  };

  const lines = text === "" ? 0 : text.split("\n").length;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-5xl p-0 gap-0">
        <DialogHeader className="px-4 pt-4 pb-3 border-b border-border">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <span className="font-mono">{field}</span>
            {columnType && (
              <span className="text-[11px] font-normal text-fg-subtle">{columnType}</span>
            )}
            {binary ? (
              <span className="text-[11px] font-normal text-fg-subtle">
                binary · {binary.bytes} bytes · decoded as {binary.encoding}
                {binary.encoding === "hex" && " · read-only"}
              </span>
            ) : (
              readOnly && <span className="text-[11px] font-normal text-fg-subtle">read-only</span>
            )}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {context ?? "Edit this value"}
          </DialogDescription>
        </DialogHeader>

        {/* Mode switch + JSON actions. The switch is offered even when detection
            already chose, because detection reads the text and the reader knows
            the column. */}
        <div className="flex items-center gap-1.5 border-b border-border bg-elev-2 px-3 py-1.5">
          <div
            role="group"
            aria-label="Value format"
            className="flex items-center gap-0.5 rounded-md border border-border/60 bg-muted/30 p-0.5"
          >
            <Button
              variant={mode === "text" ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={mode === "text"}
              className="h-6 px-2 text-xs gap-1.5"
              onClick={() => setMode("text")}
            >
              <Type className="h-3 w-3" /> Text
            </Button>
            <Button
              variant={mode === "json" ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={mode === "json"}
              className="h-6 px-2 text-xs gap-1.5"
              onClick={() => setMode("json")}
            >
              <Braces className="h-3 w-3" /> JSON
            </Button>
          </div>

          {/* Offered read-only too: formatting a decoded blob is how you read it. */}
          {mode === "json" && (
            <>
              <Button variant="ghost" size="sm" className="h-6 px-2 text-xs gap-1.5" onClick={format}>
                <Wand2 className="h-3 w-3" /> Format
              </Button>
              <Button variant="ghost" size="sm" className="h-6 px-2 text-xs gap-1.5" onClick={minify}>
                <Minimize2 className="h-3 w-3" /> Minify
              </Button>
            </>
          )}

          <div className="flex-1" />
          <span className="text-[11px] text-fg-subtle tabular-nums">
            {text.length} chars · {lines} lines
          </span>
        </div>

        <div className="h-[65vh]">
          {mode === "json" ? (
            <Editor
              height="100%"
              defaultLanguage="json"
              language="json"
              theme={IBRAHIM_MONACO_THEME}
              beforeMount={defineIbrahimTheme}
              onMount={onMount}
              value={text}
              onChange={(next) => setText(next ?? "")}
              options={{
                readOnly: locked,
                minimap: { enabled: false },
                fontSize: 13,
                fontFamily: "var(--font-mono)",
                scrollBeyondLastLine: false,
                padding: { top: 12, bottom: 12 },
                wordWrap: "on",
                tabSize: 2,
              }}
            />
          ) : (
            <Textarea
              autoFocus
              readOnly={locked}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  save();
                }
              }}
              spellCheck={false}
              className="h-full w-full resize-none rounded-none border-0 bg-transparent font-mono text-xs leading-relaxed focus-visible:ring-0"
            />
          )}
        </div>

        {err && (
          <div
            className={cn(
              "flex items-start gap-2 border-t px-3 py-2 text-xs",
              blocked ? "border-error/30 bg-error/12 text-error" : "border-warn/30 bg-warn/12 text-warn",
            )}
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {err}
              {!blocked && " — saved as text"}
            </span>
          </div>
        )}

        <DialogFooter className="flex-row items-center gap-2 border-t border-border px-4 py-3">
          {onSetNull && !locked && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs gap-1.5 text-muted-foreground"
              onClick={onSetNull}
            >
              <Eraser className="h-3.5 w-3.5" /> Set NULL
            </Button>
          )}
          <div className="flex-1" />
          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onClose}>
            {locked ? "Close" : "Cancel"}
          </Button>
          {!locked && (
            <Button
              size="sm"
              className="h-8 text-xs gap-1.5"
              disabled={blocked || !changed}
              onClick={save}
              title={blocked ? "Fix the JSON first" : "Save (⌘↵)"}
            >
              <Check className="h-3.5 w-3.5" /> Save
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
