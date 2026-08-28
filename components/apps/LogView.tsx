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
import { Activity, Loader2, Radio, ScrollText, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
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
    <div className={cn("inline-flex rounded-lg border border-border/60 p-0.5", className)}>
      {(["simple", "technical", "runtime"] as const).map((value) => {
        const Icon = MODE_ICON[value];
        return (
          <Button
            key={value}
            size="xs"
            variant={mode === value ? "default" : "ghost"}
            onClick={() => onChange(value)}
            className="capitalize"
            title={MODE_HINT[value]}
          >
            <Icon className="h-3.5 w-3.5" />
            {value}
          </Button>
        );
      })}
    </div>
  );
}

const STREAM_TONE: Record<string, string> = {
  stderr: "text-destructive",
  system: "text-muted-foreground",
  stdout: "text-foreground",
};

/** Technical mode: the raw stream, newest at the bottom, pinned while live. */
export function TechnicalLogView({ logs, live }: { logs: AppLogs; live: boolean }) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const lines = logs.mode === "technical" ? logs.lines : [];

  useEffect(() => {
    if (live) endRef.current?.scrollIntoView({ block: "end" });
  }, [lines.length, live]);

  if (lines.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No log output for this attempt.</p>;
  }

  return (
    <div className="max-h-[60vh] overflow-auto rounded-lg border border-border/60 bg-muted/30 p-3">
      <pre className="font-mono text-[11px] leading-relaxed">
        {lines.map((line, i) => (
          <div key={`${line.t}-${i}`} className={cn("whitespace-pre-wrap", STREAM_TONE[line.stream] ?? "")}>
            {line.line}
          </div>
        ))}
      </pre>
      <div ref={endRef} />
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
          <p key={i} className={cn("text-sm", i === 0 ? "text-foreground" : "text-muted-foreground")}>
            {sentence}
          </p>
        ))}
        {logs.sentences.length === 0 && (
          <p className="text-sm text-muted-foreground">Nothing to summarize yet.</p>
        )}
      </div>

      {logs.evidence.length > 0 && (
        <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
          <p className="pb-1.5 text-xs uppercase tracking-wide text-muted-foreground">From the log</p>
          <pre className="overflow-auto font-mono text-[11px] leading-relaxed text-muted-foreground">
            {logs.evidence.join("\n")}
          </pre>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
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
    <span className="inline-flex items-center gap-1.5 text-xs text-amber-500">
      <Radio className="h-3.5 w-3.5 animate-pulse" />
      streaming
    </span>
  );
}

export function LogSpinner() {
  return (
    <div className="flex items-center justify-center py-10 text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
    </div>
  );
}
