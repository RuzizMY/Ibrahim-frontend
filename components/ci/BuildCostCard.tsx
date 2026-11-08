"use client";

// docs/CI_GAPS.md B4 — what the build cost, beside what the thing it builds costs
// to RUN, and what this change adds to that. Each figure is left unpriced rather
// than guessed: no runner rate means minutes only, no cluster rate means "not
// priced", and requests never set on the platform are "not set", not zero.

import { Coins } from "lucide-react";
import { StatusDot } from "@/components/ops";
import { useCiRunCost } from "@/hooks/api/useCi";

export function BuildCostCard({ runId }: { runId: string }) {
  const { data, isLoading, error } = useCiRunCost(runId);
  if (error) return null;
  return (
    <div className="rounded-lg border border-border bg-elev-2 px-3 py-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] text-fg-subtle">
        <Coins className="size-3.5" /> Cost
      </div>
      {isLoading || !data ? (
        <div className="h-10 animate-pulse rounded bg-muted/50" />
      ) : (
        <>
          <ul className="space-y-1">
            {data.lines.map((l, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-foreground">
                <StatusDot status={l.tone === "warn" ? "warn" : l.tone === "ok" ? "ok" : "neutral"} className="mt-1" />
                <span className="min-w-0">{l.text}</span>
              </li>
            ))}
          </ul>
          {data.change && data.change.files.length > 0 && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-muted-foreground">Manifests read ({data.change.files.length})</summary>
              <ul className="mt-1 space-y-0.5 pl-4 tabular-nums">
                {data.change.files.map((f) => (
                  <li key={f.path} className="text-foreground">
                    {f.path}
                    <span className="text-muted-foreground">
                      {" "}
                      · {f.before ? `${f.before.cpu} vCPU / ${f.before.memoryGib} GiB` : "none"} → {f.after ? `${f.after.cpu} vCPU / ${f.after.memoryGib} GiB` : "none"}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
