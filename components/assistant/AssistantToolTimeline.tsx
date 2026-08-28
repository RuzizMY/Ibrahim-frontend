"use client";

import { useState } from "react";
import { AlertTriangle, Check, ChevronRight, Loader2, Wrench } from "lucide-react";
import type { AssistantToolCall } from "@/lib/api/endpoints/assistant";
import type { LiveToolCall } from "@/hooks/api/useAssistant";
import { cn } from "@/lib/utils";

/**
 * PLAN_9 N3 — what the answer was built from.
 *
 * Every number in an answer is supposed to come from one of these, so the timeline
 * is not decoration: an answer with an empty timeline is one the model produced
 * without reading anything, and the thread says so.
 */
export function AssistantToolTimeline({
  calls,
}: {
  calls: Array<AssistantToolCall | LiveToolCall>;
}) {
  if (calls.length === 0) return null;
  return (
    <div className="space-y-1 rounded-md border border-border/60 bg-muted/30 p-2">
      {calls.map((call, index) => (
        <ToolRow key={"id" in call ? call.id : `${call.name}-${index}`} call={call} />
      ))}
    </div>
  );
}

function ToolRow({ call }: { call: AssistantToolCall | LiveToolCall }) {
  const [open, setOpen] = useState(false);
  const output = "output" in call ? call.output : undefined;
  const expandable = output != null || Object.keys(call.input ?? {}).length > 0;

  return (
    <div className="text-xs">
      <button
        type="button"
        className="flex w-full items-center gap-2 text-left"
        onClick={() => expandable && setOpen((prev) => !prev)}
      >
        <StatusIcon status={call.status} />
        <Wrench className="h-3 w-3 text-muted-foreground" />
        <span className="font-medium">{call.name}</span>
        {call.durationMs != null && <span className="text-muted-foreground">{call.durationMs}ms</span>}
        {call.error && <span className="truncate text-destructive">{call.error}</span>}
        {expandable && (
          <ChevronRight
            className={cn("ml-auto h-3 w-3 text-muted-foreground transition-transform", open && "rotate-90")}
          />
        )}
      </button>
      {open && (
        <div className="mt-1 space-y-1 pl-7">
          <Block label="input" value={call.input} />
          {output != null && <Block label="result" value={output} />}
        </div>
      )}
    </div>
  );
}

function Block({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <pre className="max-h-48 overflow-auto rounded bg-background p-2 text-[11px] leading-relaxed">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

function StatusIcon({ status }: { status: string }) {
  if (status === "failed") return <AlertTriangle className="h-3 w-3 text-destructive" />;
  if (status === "succeeded") return <Check className="h-3 w-3 text-emerald-500" />;
  return <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />;
}
