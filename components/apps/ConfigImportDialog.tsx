"use client";

// Import variables from a config file the project already has — `.env`, a Spring
// `application.properties` / `application.yml`, a .NET `appsettings.json`.
//
// Three things this dialog is careful about:
//
//   · The file is read in the BROWSER (`file.text()`), never uploaded. Values
//     leave this page only through the same save the typed rows use, so an
//     import opens no new route for a credential.
//   · Nothing is written on drop. The parse is a PROPOSAL: every row can be
//     unticked, renamed keys are shown next to what the file called them, and a
//     key that already exists is flagged as a replacement before you commit.
//   · What could not be parsed is printed, not swallowed. A YAML list or a block
//     scalar is named as skipped rather than flattened into a plausible-looking
//     string.

import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  FileUp,
  Loader2,
  Upload,
} from "lucide-react";
import { Pill, StatusPill } from "@/components/ops";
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
import {
  CONFIG_FILE_ACCEPT,
  FORMAT_LABEL,
  parseConfigFile,
  type ParsedEntry,
  type ParseResult,
} from "@/lib/config-import";
import { cn } from "@/lib/utils";

export interface ImportedVar {
  key: string;
  value: string;
  isSecret: boolean;
}

interface Row extends ParsedEntry {
  include: boolean;
}

/** 1MB. A config file is kilobytes; anything larger is the wrong file. */
const MAX_BYTES = 1_000_000;

export function ConfigImportDialog({
  open,
  onOpenChange,
  onImport,
  existingKeys = [],
  /** true where every value goes to the vault regardless (build secrets) */
  alwaysSecret = false,
  destination,
  pending = false,
  extra,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (vars: ImportedVar[]) => void;
  existingKeys?: string[];
  alwaysSecret?: boolean;
  /** where these land, named in the footer — "Production", "the build", … */
  destination: string;
  pending?: boolean;
  /** caller-owned controls shown under the parsed rows, e.g. where the values go */
  extra?: ReactNode;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [filename, setFilename] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [paste, setPaste] = useState("");
  const [reveal, setReveal] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const existing = useMemo(() => new Set(existingKeys), [existingKeys]);

  const reset = () => {
    setRows([]);
    setResult(null);
    setFilename(null);
    setError(null);
    setPaste("");
    setReveal(false);
  };

  const ingest = (name: string, text: string) => {
    const parsed = parseConfigFile(name, text);
    setResult(parsed);
    setFilename(name);
    setRows(
      parsed.entries.map((e) => ({
        ...e,
        secret: alwaysSecret ? true : e.secret,
        include: true,
      })),
    );
    setError(parsed.entries.length === 0 ? "Nothing in this file reads as a key and a value." : null);
  };

  const readFile = async (file: File) => {
    setError(null);
    if (file.size > MAX_BYTES) {
      setError(`${file.name} is ${(file.size / 1_000_000).toFixed(1)}MB — that is not a config file.`);
      return;
    }
    try {
      ingest(file.name, await file.text());
    } catch {
      setError("Could not read that file.");
    }
  };

  const selected = rows.filter((r) => r.include);
  const replacing = selected.filter((r) => existing.has(r.key)).length;

  const setRow = (index: number, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const commit = () => {
    onImport(selected.map((r) => ({ key: r.key, value: r.value, isSecret: r.secret })));
    reset();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import from a config file</DialogTitle>
          <DialogDescription>
            Drop a <span>.env</span>,{" "}
            <span>application.properties</span>,{" "}
            <span>application.yml</span> or{" "}
            <span>appsettings.json</span>. It is read here in your browser —
            nothing is sent until you press Import.
          </DialogDescription>
        </DialogHeader>

        {rows.length === 0 ? (
          <div className="min-w-0 space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void readFile(file);
              }}
              onClick={() => fileRef.current?.click()}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-8 text-center transition-colors duration-200",
                dragging ? "border-primary bg-elev-3" : "border-border-strong bg-elev-2 hover:border-primary/50 hover:bg-elev-3",
              )}
            >
              <FileUp className="size-6 text-fg-subtle" />
              <p className="text-[13px] font-medium text-foreground">Drop a config file, or click to choose one</p>
              <p className="text-[11px] text-fg-subtle">
                .env · .properties · .yml · .yaml · .json — dotted keys become{" "}
                <span>UPPER_SNAKE_CASE</span>
              </p>
              <input
                ref={fileRef}
                type="file"
                accept={CONFIG_FILE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void readFile(file);
                }}
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] text-fg-subtle">or paste the contents</p>
              <Textarea
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder={"DATABASE_URL=postgres://…\nspring.datasource.password=…"}
                className="h-28 max-h-[40vh] w-full resize-y field-sizing-fixed overflow-auto font-mono text-xs break-all whitespace-pre-wrap"
              />
              <Button
                variant="outline"
                size="sm"
                disabled={paste.trim().length === 0}
                onClick={() => ingest("pasted", paste)}
              >
                <Upload className="size-3.5" />
                Read what I pasted
              </Button>
            </div>

            {error && (
              <p className="flex items-start gap-2 text-xs text-error">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {error}
              </p>
            )}
          </div>
        ) : (
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <Pill className="px-2 py-0 text-[11px]">{result ? FORMAT_LABEL[result.format] : "config"}</Pill>
                <span className="text-muted-foreground">{filename}</span>
                <span className="tabular-nums text-fg-subtle">
                  {rows.length} value{rows.length === 1 ? "" : "s"} found
                </span>
              </div>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="xs" onClick={() => setReveal((v) => !v)}>
                  {reveal ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  {reveal ? "Hide secrets" : "Show secrets"}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setRows((prev) => prev.map((r) => ({ ...r, include: true })))}
                >
                  Select all
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setRows((prev) => prev.map((r) => ({ ...r, include: false })))}
                >
                  None
                </Button>
                <Button variant="ghost" size="xs" onClick={reset}>
                  Choose another file
                </Button>
              </div>
            </div>

            <div className="max-h-[46vh] divide-y divide-border overflow-y-auto rounded-lg border border-border bg-elev-2">
              {rows.map((row, index) => {
                const replaces = existing.has(row.key);
                return (
                  <div key={`${row.key}-${index}`} className="flex items-center gap-2 px-3 py-2">
                    <input
                      type="checkbox"
                      checked={row.include}
                      onChange={(e) => setRow(index, { include: e.target.checked })}
                      className="size-3.5 accent-[var(--primary)]"
                      aria-label={`Import ${row.key}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs text-foreground">{row.key}</span>
                        {replaces && (
                          <StatusPill status="warn">replaces</StatusPill>
                        )}
                      </div>
                      {/* The file's own spelling, when it differs — so a reader
                          can see WHY `spring.datasource.url` became a shouty name. */}
                      {row.sourceKey !== row.key && (
                        <span className="truncate text-[11px] tabular-nums text-fg-subtle">
                          {row.sourceKey}
                        </span>
                      )}
                    </div>
                    <span
                      className={cn(
                        "hidden max-w-[40%] flex-1 truncate text-xs tabular-nums text-muted-foreground sm:block",
                        !row.include && "opacity-40",
                      )}
                      title={row.secret && !reveal ? undefined : row.value}
                    >
                      {row.secret && !reveal ? "••••••••" : row.value || '""'}
                    </span>
                    <Button
                      variant={row.secret ? "outline" : "ghost"}
                      size="xs"
                      disabled={alwaysSecret}
                      className={cn(row.secret && "border-warn/40 text-warn")}
                      onClick={() => setRow(index, { secret: !row.secret })}
                      title={row.secret ? "Stored in the vault" : "Stored in plain text"}
                    >
                      {row.secret ? "secret" : "plain"}
                    </Button>
                  </div>
                );
              })}
            </div>

            {extra}

            {result && result.warnings.length > 0 && (
              <div className="space-y-1 rounded-lg border border-border bg-elev-2 p-3">
                <p className="flex items-center gap-2 text-xs text-warn">
                  <AlertTriangle className="size-3.5" />
                  {result.warnings.length} line{result.warnings.length === 1 ? "" : "s"} could not be read as a
                  variable and {result.warnings.length === 1 ? "was" : "were"} left out
                </p>
                <ul className="max-h-24 space-y-0.5 overflow-y-auto pl-5 text-[11px] text-fg-subtle">
                  {result.warnings.slice(0, 20).map((w, i) => (
                    <li key={i} className="list-disc">
                      {w}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="tabular-nums text-[11px] text-fg-subtle">
            {rows.length > 0
              ? `${selected.length} of ${rows.length} → ${destination}${replacing > 0 ? ` · ${replacing} replace an existing key` : ""}`
              : "Values are parsed in your browser."}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={selected.length === 0 || pending} onClick={commit}>
              {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              Import {selected.length > 0 ? selected.length : ""}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
