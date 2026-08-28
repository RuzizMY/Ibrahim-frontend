"use client";

// One remediation run, step by step (PLAN_2 P4).
//
// The interesting rows are the ones that did NOT happen: a `skipped` execution
// names the guard that refused it, and a dry-run step shows `wouldIssue` in place
// of a command id. Both are rendered as first-class content, not as an empty state.

import { Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { StatusBadge } from "@/components/remediation/KillSwitch";
import { useRemediationExecution } from "@/hooks/api/useRemediation";
import type { StepRecord } from "@/lib/api/endpoints/remediation";

const duration = (from: string, to: string | null): string => {
  if (!to) return "—";
  const ms = new Date(to).getTime() - new Date(from).getTime();
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
};

function StepRow({ step }: { step: StepRecord }) {
  const wouldIssue = step.detail.wouldIssue as
    { action?: string; params?: unknown } | undefined;
  const wouldSend = step.detail.wouldSend as { text?: string } | undefined;
  const commandId = step.detail.commandId as string | undefined;

  return (
    <div className="rounded-lg border border-border/60 p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
          {step.index + 1}
        </span>
        <Badge variant="outline">{step.type}</Badge>
        {step.branch === "escalation" && (
          <Badge variant="outline" className="border-amber-500 text-amber-500">
            escalation
          </Badge>
        )}
        <StatusBadge status={step.status} />
        <span className="ml-auto text-[11px] text-muted-foreground">
          {duration(step.startedAt, step.finishedAt)}
        </span>
      </div>

      {wouldIssue && (
        <p className="font-mono text-xs text-muted-foreground">
          would issue{" "}
          <span className="text-foreground">{wouldIssue.action}</span>{" "}
          {JSON.stringify(wouldIssue.params ?? {})}
        </p>
      )}
      {wouldSend && (
        <p className="font-mono text-xs text-muted-foreground">
          would send: {wouldSend.text}
        </p>
      )}
      {commandId && (
        <p className="font-mono text-[11px] text-muted-foreground">
          command {commandId.slice(0, 8)} · {String(step.detail.status ?? "")}
          {step.detail.exitCode !== null && step.detail.exitCode !== undefined
            ? ` · exit ${String(step.detail.exitCode)}`
            : ""}
        </p>
      )}
      {Boolean(step.detail.halted) && (
        <p className="text-xs text-destructive">
          Halted mid-execution by the kill-switch.
        </p>
      )}
      {Boolean(step.detail.error) && (
        <p className="font-mono text-xs text-destructive">
          {String(step.detail.error)}
        </p>
      )}
      {Boolean(step.detail.stderr) && (
        <pre className="max-h-32 overflow-auto rounded bg-muted/50 p-2 font-mono text-[11px] text-destructive">
          {String(step.detail.stderr)}
        </pre>
      )}
      {Boolean(step.detail.stdout) && (
        <pre className="max-h-32 overflow-auto rounded bg-muted/50 p-2 font-mono text-[11px]">
          {String(step.detail.stdout)}
        </pre>
      )}
      {Array.isArray(step.detail.attempts) &&
        (step.detail.attempts as unknown[]).length > 1 && (
          <p className="text-[11px] text-muted-foreground">
            {(step.detail.attempts as unknown[]).length} attempts
          </p>
        )}
    </div>
  );
}

export function ExecutionDetail({ executionId }: { executionId: string }) {
  const { data, isLoading } = useRemediationExecution(executionId);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading execution…
      </div>
    );
  }
  if (!data)
    return (
      <p className="p-4 text-sm text-muted-foreground">Execution not found.</p>
    );

  return (
    <div className="space-y-4 p-1">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={data.status} />
          {data.dryRun && (
            <Badge variant="outline" className="border-primary text-primary">
              shadow
            </Badge>
          )}
          <span className="text-xs text-muted-foreground">
            {new Date(data.startedAt).toLocaleString()} ·{" "}
            {duration(data.startedAt, data.finishedAt)}
          </span>
        </div>
        <p className="font-mono text-[11px] text-muted-foreground">
          node {data.nodeId.slice(0, 8)} · trigger{" "}
          {JSON.stringify(data.trigger)}
        </p>
      </div>

      {data.skipReason && (
        <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
          <p className="text-xs font-medium">Guard refused this run</p>
          <p className="mt-1 font-mono text-xs text-muted-foreground">
            {data.skipReason}
          </p>
        </div>
      )}
      {data.error && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3">
          <p className="font-mono text-xs text-destructive">{data.error}</p>
        </div>
      )}

      {data.steps.length > 0 && (
        <>
          <Separator />
          <div className="space-y-2">
            {data.steps.map((step, i) => (
              <StepRow key={`${step.branch}-${step.index}-${i}`} step={step} />
            ))}
          </div>
        </>
      )}

      {data.commandIds.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          Issued {data.commandIds.length} command
          {data.commandIds.length === 1 ? "" : "s"} — see the node&apos;s
          command history for their full transcripts.
        </p>
      )}
    </div>
  );
}
