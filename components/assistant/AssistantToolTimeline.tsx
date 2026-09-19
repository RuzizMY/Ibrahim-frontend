"use client";

import { useState } from "react";
import { ChevronRight, Loader2 } from "lucide-react";
import { Meta, StatusPill } from "@/components/ops";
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
    <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-elev-2">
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
        className={cn(
          "flex min-h-[52px] w-full items-center gap-3 px-3 py-2 text-left transition-colors duration-200",
          expandable && "hover:bg-elev-3",
        )}
        onClick={() => expandable && setOpen((prev) => !prev)}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-foreground">{call.name}</p>
          {call.error ? (
            <p className="truncate text-[11px] text-error">{call.error}</p>
          ) : (
            <Meta
              parts={["tool", call.durationMs != null ? `${call.durationMs}ms` : null]}
              className="block truncate"
            />
          )}
        </div>
        <StatusChip status={call.status} />
        {expandable && (
          <ChevronRight
            className={cn("size-3 shrink-0 text-fg-subtle transition-transform", open && "rotate-90")}
          />
        )}
      </button>
      {open && (
        <div className="space-y-2 px-3 pb-3">
          <Block label="Input" value={call.input} />
          {output != null && <Block label="Result" value={output} />}
        </div>
      )}
    </div>
  );
}

function Block({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <p className="mb-1 text-[11px] text-fg-subtle">{label}</p>
      <pre className="max-h-48 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-[11px] leading-relaxed text-muted-foreground">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

function StatusChip({ status }: { status: string }) {
  if (status === "failed")
    return (
      <StatusPill status="error" className="w-[74px] justify-center">
        failed
      </StatusPill>
    );
  if (status === "succeeded")
    return (
      <StatusPill status="ok" className="w-[74px] justify-center">
        succeeded
      </StatusPill>
    );
  if (status === "requires_approval")
    return (
      <StatusPill status="warn" className="w-[74px] justify-center">
        approval
      </StatusPill>
    );
  return (
    <StatusPill status="deploy" className="w-[74px] justify-center gap-1">
      <Loader2 className="size-3 animate-spin" />
      {status === "pending" ? "pending" : "running"}
    </StatusPill>
  );
}
