"use client";

// docs/CI.md §6 — one build in sentences, the way a pull-request comment would
// say it: passed in how long, what retried, slower than usual, tests, security,
// and whether it was (or caused) an automatic retry.

import { MessageSquareText } from "lucide-react";
import { StatusDot } from "@/components/ops";
import { useCiRunSummary } from "@/hooks/api/useCi";

export function RunSummaryCard({ runId }: { runId: string }) {
  const { data, isLoading, error } = useCiRunSummary(runId);
  if (error) return null;
  return (
    <div className="rounded-lg border border-border bg-elev-2 px-3 py-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] text-fg-subtle">
        <MessageSquareText className="size-3.5" /> Build summary
      </div>
      {isLoading || !data ? (
        <div className="h-10 animate-pulse rounded bg-muted/50" />
      ) : (
        <ul className="space-y-1">
          {data.lines.map((l, i) => (
            <li key={i} className="flex items-start gap-2 text-xs text-foreground">
              <StatusDot status={l.tone} className="mt-1" />
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
