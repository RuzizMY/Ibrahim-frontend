"use client";

// PLAN_6 A3 §15 (+ the PLAN_7 seam) — one log surface, three readings.
//
//   [ Simple ] [ Technical ] [ Runtime ]
//
// Simple is a rule-based summary produced by the backend from the same catalog
// the failure classifier uses, so the two can never contradict each other.
// Technical is exactly what the runner wrote, streamed live while the attempt
// is still running. Beginners get sentences; operators get the stream.
//
// Runtime is a DIFFERENT stream and says so: Simple and Technical are the build
// and deploy attempt, Runtime is what the process has printed since it went live,
// read out of our own telemetry store (PLAN_7 T2) filtered to this application.
// One tab, because "show me the logs" is one question a user should not have to
// know the plumbing to ask.

import { useEffect, useRef } from "react";
import { Activity, Loader2, ScrollText, Sparkles } from "lucide-react";
import { EdgeFade, LiveIndicator } from "@/components/ops";
import type { AppLogs } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

export type LogMode = "simple" | "technical" | "runtime";

/** The two the build-log API understands; Runtime is served by telemetry instead. */
export type BuildLogMode = "simple" | "technical";

const MODE_ICON = {
  simple: Sparkles,
  technical: ScrollText,
  runtime: Activity,
} as const;

const MODE_HINT: Record<LogMode, string> = {
  simple: "What went wrong, in sentences",
  technical: "Everything the build and deploy printed",
  runtime: "What the app has printed since it went live",
};

/** Segmented control in the FilterChips voice: active = elev-3 + fg. */
export function LogModeToggle({
  mode,
  onChange,
  className,
}: {
  mode: LogMode;
  onChange: (mode: LogMode) => void;
  className?: string;
}) {
  return (
    <div className={cn("inline-flex items-center gap-1 rounded-md border border-border bg-elev-2 p-0.5", className)}>
      {(["simple", "technical", "runtime"] as const).map((value) => {
        const Icon = MODE_ICON[value];
        const active = mode === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(value)}
            title={MODE_HINT[value]}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[5px] px-2 py-1 text-xs capitalize transition-colors duration-200",
              active ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
            )}
          >
            <Icon className="size-3" />
            {value}
          </button>
        );
      })}
    </div>
  );
}

const STREAM_TONE: Record<string, string> = {
  stderr: "text-error",
  system: "text-fg-subtle",
  stdout: "text-foreground",
};

/** `14:02:11` off an ISO stamp; blank when the stamp is not a date. */
function clock(t: string): string {
  const d = new Date(t);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

/** Technical mode: the raw stream, newest at the bottom, pinned while live (§5.9 log tail). */
export function TechnicalLogView({ logs, live }: { logs: AppLogs; live: boolean }) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const lines = logs.mode === "technical" ? logs.lines : [];

  useEffect(() => {
    if (live) endRef.current?.scrollIntoView({ block: "end" });
  }, [lines.length, live]);

  if (lines.length === 0) {
    return <p className="py-8 text-center text-[13px] text-muted-foreground">No log output for this attempt.</p>;
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      {live && (
        <div className="flex items-center gap-2 border-b border-border px-4 py-2">
          <LiveIndicator status="ok" label="tail -f" />
        </div>
      )}
      <EdgeFade>
        <div className="max-h-[60vh] overflow-auto px-4 py-2">
          <ul className="font-mono text-[11px] leading-6">
            {lines.map((line, i) => (
              <li
                key={`${line.t}-${i}`}
                className={cn("flex gap-3", live && "animate-log-in")}
              >
                <span className="w-16 shrink-0 select-none tabular-nums text-fg-subtle">{clock(line.t)}</span>
                <span className={cn("min-w-0 whitespace-pre-wrap break-words", STREAM_TONE[line.stream] ?? "text-foreground")}>
                  {line.line}
                </span>
              </li>
            ))}
          </ul>
          <div ref={endRef} />
        </div>
      </EdgeFade>
    </div>
  );
}

/** Simple mode: one to three sentences, with the matched lines as evidence. */
export function SimpleLogView({ logs }: { logs: AppLogs }) {
  if (logs.mode !== "simple") return null;
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {logs.sentences.map((sentence, i) => (
          <p key={i} className={cn("text-[13px]", i === 0 ? "text-foreground" : "text-muted-foreground")}>
            {sentence}
          </p>
        ))}
        {logs.sentences.length === 0 && (
          <p className="text-[13px] text-muted-foreground">Nothing to summarize yet.</p>
        )}
      </div>

      {logs.evidence.length > 0 && (
        <div className="rounded-lg border border-border bg-elev-2 p-3.5">
          <p className="pb-2 text-xs font-medium text-foreground">From the log</p>
          <pre className="overflow-auto font-mono text-[11px] leading-6 text-muted-foreground">
            {logs.evidence.join("\n")}
          </pre>
        </div>
      )}

      <p className="tabular-nums text-[11px] text-fg-subtle">
        Summarized from {logs.lineCount} log line{logs.lineCount === 1 ? "" : "s"}. Switch to Technical for all of
        them.
      </p>
    </div>
  );
}

/** "live" ribbon shared by both modes. */
export function LiveBadge({ live }: { live: boolean }) {
  if (!live) return null;
  return (
    <LiveIndicator status="deploy" label="streaming" />
  );
}

export function LogSpinner() {
  return (
    <div className="flex items-center justify-center py-10 text-fg-subtle">
      <Loader2 className="size-4 animate-spin" />
    </div>
  );
}
