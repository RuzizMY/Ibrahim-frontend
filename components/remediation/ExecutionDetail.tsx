"use client";

// One remediation run, step by step (PLAN_2 P4).
//
// The interesting rows are the ones that did NOT happen: a `skipped` execution
// names the guard that refused it, and a dry-run step shows `wouldIssue` in place
// of a command id. Both are rendered as first-class content, not as an empty state.

import { Loader2 } from "lucide-react";

import { Meta, Panel, Pill, StatusPill } from "@/components/ops";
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
    <Panel className="space-y-2 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex size-5 items-center justify-center rounded-md bg-elev-3 tabular-nums text-[11px] text-muted-foreground">
          {step.index + 1}
        </span>
        <Pill className="px-2 py-0 text-[11px]">{step.type}</Pill>
        {step.branch === "escalation" && (
          <StatusPill status="warn">escalation</StatusPill>
        )}
        <StatusBadge status={step.status} />
        <span className="ml-auto tabular-nums text-[11px] text-fg-subtle">
          {duration(step.startedAt, step.finishedAt)}
        </span>
      </div>

      {wouldIssue && (
        <p className="text-xs text-muted-foreground">
          would issue{" "}
          <span className="text-foreground">{wouldIssue.action}</span>{" "}
          <code className="font-mono text-[11px]">
            {JSON.stringify(wouldIssue.params ?? {})}
          </code>
        </p>
      )}
      {wouldSend && (
        <p className="text-xs text-muted-foreground">
          would send: {wouldSend.text}
        </p>
      )}
      {commandId && (
        <p className="tabular-nums text-[11px] text-fg-subtle">
          command {commandId.slice(0, 8)} · {String(step.detail.status ?? "")}
          {step.detail.exitCode !== null && step.detail.exitCode !== undefined
            ? ` · exit ${String(step.detail.exitCode)}`
            : ""}
        </p>
      )}
      {Boolean(step.detail.halted) && (
        <p className="text-xs text-error">
          Halted mid-execution by the kill-switch.
        </p>
      )}
      {Boolean(step.detail.error) && (
        <p className="text-xs text-error">
          {String(step.detail.error)}
        </p>
      )}
      {Boolean(step.detail.stderr) && (
        <pre className="max-h-32 overflow-auto rounded-md border border-border bg-card p-2 font-mono text-[11px] leading-5 text-error">
          {String(step.detail.stderr)}
        </pre>
      )}
      {Boolean(step.detail.stdout) && (
        <pre className="max-h-32 overflow-auto rounded-md border border-border bg-card p-2 font-mono text-[11px] leading-5 text-muted-foreground">
          {String(step.detail.stdout)}
        </pre>
      )}
      {Array.isArray(step.detail.attempts) &&
        (step.detail.attempts as unknown[]).length > 1 && (
          <p className="tabular-nums text-[11px] text-fg-subtle">
            {(step.detail.attempts as unknown[]).length} attempts
          </p>
        )}
    </Panel>
  );
}

export function ExecutionDetail({ executionId }: { executionId: string }) {
  const { data, isLoading } = useRemediationExecution(executionId);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 p-4 text-[13px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-fg-subtle" /> Loading execution…
      </div>
    );
  }
  if (!data)
    return (
      <p className="p-4 text-[13px] text-muted-foreground">Execution not found.</p>
    );

  return (
    <div className="space-y-3 p-4 text-[13px]">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={data.status} />
          {data.dryRun && <StatusPill status="info">shadow</StatusPill>}
          <Meta
            parts={[
              new Date(data.startedAt).toLocaleString(),
              duration(data.startedAt, data.finishedAt),
            ]}
          />
        </div>
        <p className="break-all text-[11px] text-fg-subtle">
          node {data.nodeId.slice(0, 8)} · trigger{" "}
          <code className="font-mono">{JSON.stringify(data.trigger)}</code>
        </p>
      </div>

      {data.skipReason && (
        <Panel title="Guard refused this run">
          <p className="text-xs text-muted-foreground">{data.skipReason}</p>
        </Panel>
      )}
      {data.error && (
        <Panel
          title={
            <span className="flex items-center gap-2">
              <StatusPill status="error">error</StatusPill>
              Run failed
            </span>
          }
        >
          <p className="text-xs text-error">{data.error}</p>
        </Panel>
      )}

      {data.steps.length > 0 && (
        <>
          <div className="space-y-2 border-t border-border pt-3">
            {data.steps.map((step, i) => (
              <StepRow key={`${step.branch}-${step.index}-${i}`} step={step} />
            ))}
          </div>
        </>
      )}

      {data.commandIds.length > 0 && (
        <p className="text-[11px] text-fg-subtle">
          Issued {data.commandIds.length} command
          {data.commandIds.length === 1 ? "" : "s"} — see the node&apos;s
          command history for their full transcripts.
        </p>
      )}
    </div>
  );
}
