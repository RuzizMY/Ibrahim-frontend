"use client";

// One log console for an application's build, deploy and runtime output.
//
// A collapsible section per stream (one per instance at runtime, one per attempt
// for build/deploy), a toolbar of toggles — timestamps · follow · colour · wrap ·
// full screen · copy · download · refresh · pause — a "Find in logs" box that
// highlights every match (the funnel narrows to matching lines only), and a
// Lines count. The lines sit directly on the page: no fade, no shadow, nothing
// laid over the text, and the pane is tall enough to read a stack trace whole.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Filter,
  Loader2,
  Maximize2,
  Minimize2,
  Paintbrush,
  Pause,
  Play,
  RefreshCw,
  Search,
  WrapText,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type LogTone = "error" | "warn" | "muted" | "default";

export interface ConsoleLine {
  /** ISO timestamp, when the source has one */
  t?: string | null;
  text: string;
  /** what the source said about the line (stderr, system) — colour adds level words on top */
  tone?: LogTone;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** `2026-Sep-11 16:18:10` in local time; blank when the stamp is not a date. */
function stamp(t: string | null | undefined): string {
  if (!t) return "";
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${MONTHS[d.getMonth()]}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const LEVEL_ERROR = /\b(error|err|fatal|panic|exception|critical|failed|traceback)\b/i;
const LEVEL_WARN = /\b(warn|warning|deprecated)\b/i;

function toneOf(line: ConsoleLine, colorize: boolean): LogTone {
  if (line.tone && line.tone !== "default") return line.tone;
  if (!colorize) return "default";
  if (LEVEL_ERROR.test(line.text)) return "error";
  if (LEVEL_WARN.test(line.text)) return "warn";
  return "default";
}

const TONE_CLASS: Record<LogTone, string> = {
  error: "text-error",
  warn: "text-warn",
  muted: "text-fg-subtle",
  default: "text-foreground/90",
};

/** Splits an RFC 3339 prefix off a line (`kubectl logs --timestamps`). */
export function splitTimestamp(raw: string): ConsoleLine {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}))\s?(.*)$/.exec(raw);
  return m ? { t: m[1], text: m[2] ?? "" } : { text: raw };
}

function Highlight({ text, needle }: { text: string; needle: string }) {
  if (!needle) return <>{text}</>;
  const lower = text.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  let at = lower.indexOf(needle);
  while (at !== -1) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(
      <mark key={at} className="rounded-[2px] bg-warn/30 text-foreground">
        {text.slice(at, at + needle.length)}
      </mark>,
    );
    from = at + needle.length;
    at = lower.indexOf(needle, from);
  }
  if (from < text.length) parts.push(text.slice(from));
  return <>{parts}</>;
}

function ToolButton({
  title,
  active,
  onClick,
  disabled,
  children,
}: {
  title: string;
  active?: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md transition-colors duration-150 disabled:opacity-40 [&_svg]:size-4",
        active ? "bg-brand text-white" : "text-muted-foreground hover:bg-elev-3 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export function LogConsole({
  title,
  meta,
  lines,
  defaultOpen = true,
  follow,
  onFollowChange,
  lineLimit,
  onLineLimitChange,
  onRefresh,
  refreshing,
  downloadName = "logs",
  empty,
  className,
}: {
  title: ReactNode;
  /** chips beside the title — status, restarts, namespace */
  meta?: ReactNode;
  lines: ConsoleLine[];
  defaultOpen?: boolean;
  /** live polling/stream on or off — the play/pause button. Absent = no button */
  follow?: boolean;
  onFollowChange?: (v: boolean) => void;
  /** how many lines to show (and, for a tail, to read). Absent = show all */
  lineLimit?: number;
  onLineLimitChange?: (n: number) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  downloadName?: string;
  /** shown in the pane when there are no lines */
  empty?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [showTime, setShowTime] = useState(true);
  const [stick, setStick] = useState(true);
  const [colorize, setColorize] = useState(true);
  const [wrap, setWrap] = useState(true);
  const [full, setFull] = useState(false);
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [find, setFind] = useState("");
  const [copied, setCopied] = useState(false);
  // null while not being edited — the input then shows the live limit
  const [draft, setDraft] = useState<string | null>(null);
  const pane = useRef<HTMLDivElement>(null);

  const needle = find.trim().toLowerCase();
  const hasTime = useMemo(() => lines.some((l) => !!l.t), [lines]);
  const tail = useMemo(
    () => (lineLimit && lines.length > lineLimit ? lines.slice(lines.length - lineLimit) : lines),
    [lines, lineLimit],
  );
  const matches = useMemo(
    () => (needle ? tail.filter((l) => l.text.toLowerCase().includes(needle)).length : 0),
    [tail, needle],
  );
  const shown = useMemo(
    () => (needle && onlyMatches ? tail.filter((l) => l.text.toLowerCase().includes(needle)) : tail),
    [tail, needle, onlyMatches],
  );

  // newest line in view while "scroll to bottom" is on, the way a terminal does
  useEffect(() => {
    if (stick && open && pane.current) pane.current.scrollTop = pane.current.scrollHeight;
  }, [shown, stick, open, full]);

  // Escape leaves full screen
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const asText = () => shown.map((l) => (showTime && l.t ? `${stamp(l.t)} ${l.text}` : l.text)).join("\n");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(asText());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard refused — nothing to undo */
    }
  };

  const download = () => {
    const blob = new Blob([asText()], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${downloadName}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const commitLimit = () => {
    const n = Number.parseInt(draft ?? "", 10);
    if (Number.isFinite(n) && n > 0 && n !== lineLimit) onLineLimitChange?.(Math.min(n, 5000));
    setDraft(null);
  };

  return (
    <section
      className={cn(
        "flex flex-col rounded-xl border border-border bg-card",
        full && "fixed inset-0 z-50 rounded-none border-0",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-12 w-full items-center gap-2.5 px-4 text-left"
      >
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
        <span className="truncate font-mono text-sm text-foreground">{title}</span>
        {meta && <span className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] text-fg-subtle">{meta}</span>}
        <span className="ml-auto shrink-0 tabular-nums text-[11px] text-fg-subtle">
          {lines.length} line{lines.length === 1 ? "" : "s"}
        </span>
      </button>

      {open && (
        <>
          <div className="flex flex-wrap items-center gap-1 border-y border-border bg-elev-2 px-3 py-2">
            <ToolButton
              title={onlyMatches ? "Show all lines" : "Show only lines that match the search"}
              active={onlyMatches}
              onClick={() => setOnlyMatches((v) => !v)}
            >
              <Filter />
            </ToolButton>
            {hasTime && (
              <ToolButton title="Timestamps" active={showTime} onClick={() => setShowTime((v) => !v)}>
                <Clock />
              </ToolButton>
            )}
            <ToolButton title="Keep the newest line in view" active={stick} onClick={() => setStick((v) => !v)}>
              <ArrowDown />
            </ToolButton>
            <ToolButton title="Colour errors and warnings" active={colorize} onClick={() => setColorize((v) => !v)}>
              <Paintbrush />
            </ToolButton>
            <ToolButton title="Wrap long lines" active={wrap} onClick={() => setWrap((v) => !v)}>
              <WrapText />
            </ToolButton>
            <ToolButton title={full ? "Exit full screen (Esc)" : "Full screen"} onClick={() => setFull((v) => !v)}>
              {full ? <Minimize2 /> : <Maximize2 />}
            </ToolButton>
            <ToolButton title="Copy lines" onClick={copy} disabled={shown.length === 0}>
              {copied ? <Check /> : <Copy />}
            </ToolButton>
            <ToolButton title="Download" onClick={download} disabled={shown.length === 0}>
              <Download />
            </ToolButton>
            {onRefresh && (
              <ToolButton title="Refresh" onClick={onRefresh} disabled={refreshing}>
                {refreshing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              </ToolButton>
            )}
            {onFollowChange && (
              <ToolButton
                title={follow ? "Pause live updates" : "Resume live updates"}
                onClick={() => onFollowChange(!follow)}
              >
                {follow ? <Pause /> : <Play />}
              </ToolButton>
            )}

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                <input
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                  placeholder="Find in logs"
                  className="h-8 w-56 rounded-md border border-border bg-background pl-8 pr-16 text-xs text-foreground outline-none placeholder:text-fg-subtle focus:border-border-strong sm:w-72"
                />
                {needle && (
                  <span className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
                    <span className="tabular-nums text-[10px] text-fg-subtle">{matches}</span>
                    <button
                      type="button"
                      onClick={() => setFind("")}
                      aria-label="Clear search"
                      className="text-fg-subtle hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  </span>
                )}
              </div>
              {onLineLimitChange && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  Lines
                  <input
                    inputMode="numeric"
                    value={draft ?? String(lineLimit ?? "")}
                    onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
                    onBlur={commitLimit}
                    onKeyDown={(e) => e.key === "Enter" && commitLimit()}
                    className="h-8 w-20 rounded-md border border-border bg-background px-2 text-center text-xs tabular-nums text-foreground outline-none focus:border-border-strong"
                  />
                </label>
              )}
            </div>
          </div>

          <div
            ref={pane}
            onWheel={(e) => {
              // scrolling up to read stops the pin; reaching the bottom restores it
              if (e.deltaY < 0 && stick) setStick(false);
            }}
            className={cn(
              "overflow-auto bg-background px-4 py-3 font-mono text-[12px] leading-6",
              full ? "min-h-0 flex-1" : "h-[calc(100vh-15rem)] min-h-[520px] rounded-b-xl",
            )}
          >
            {shown.length === 0 ? (
              <div className="py-10 text-center font-sans text-[13px] text-muted-foreground">
                {needle && onlyMatches ? `No line contains “${find.trim()}”.` : (empty ?? "No log output.")}
              </div>
            ) : (
              <ul className={cn(!wrap && "w-max min-w-full")}>
                {shown.map((line, i) => (
                  <li key={i} className="flex gap-4 hover:bg-elev-2/60">
                    {showTime && hasTime && (
                      <span className="w-[10.5rem] shrink-0 select-none tabular-nums text-fg-subtle">
                        {stamp(line.t)}
                      </span>
                    )}
                    <span
                      className={cn(
                        "min-w-0",
                        wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
                        TONE_CLASS[toneOf(line, colorize)],
                      )}
                    >
                      <Highlight text={line.text} needle={needle} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
