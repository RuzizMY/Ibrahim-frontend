"use client";

// PLAN_10 Phase 5 — the case ↔ workflow seam: every run this case started
// (support-triggered or manual), each linking to the shipped run page, plus a
// picker to run any active workflow against the case by hand. The runs come
// from the timeline's workflow.started entries — the timeline IS the link.

import Link from "next/link";
import { useState } from "react";
import { ExternalLink, Play, Workflow as WorkflowIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel, StatusPill, statusTone, type Status, confirmAction } from "@/components/ops";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useRunCaseWorkflow, useSupportCaseWorkflowRuns } from "@/hooks/api/useSupport";
import { useWorkflows } from "@/hooks/api/useWorkflows";
import { timeAgo } from "@/components/support/shared";

function RunStatusBadge({ status }: { status: string | undefined }) {
  // running is in flight (deploy), not a warning — same vocabulary as the run pages
  const tone: Status = !status ? "neutral" : status === "running" ? "deploy" : statusTone(status);
  return (
    <StatusPill status={tone} className="w-[64px] justify-center">
      {status ?? "unknown"}
    </StatusPill>
  );
}

export function CaseAutomationPanel({ caseId }: { caseId: string }) {
  const runsQuery = useSupportCaseWorkflowRuns(caseId);
  const workflowsQuery = useWorkflows({ status: "active" });
  const runWorkflow = useRunCaseWorkflow();
  const [workflowId, setWorkflowId] = useState<string>("");

  const runs = runsQuery.data?.items ?? [];
  const workflows = workflowsQuery.data?.items ?? [];

  const start = async () => {
    if (!workflowId) return;
    const wfName = workflows.find((w) => w.id === workflowId)?.name ?? "this workflow";
    if (
      !(await confirmAction({
        title: `Run ${wfName} on this case?`,
        description: "The workflow starts now with this case as its input.",
        confirmLabel: "Run workflow",
      }))
    )
      return;
    try {
      const res = await runWorkflow.mutateAsync({ id: caseId, workflowId });
      if (res.status === "skipped") {
        toast.error("Run skipped — the workflow's concurrency policy dropped it");
      } else {
        toast.success("Workflow started");
      }
      void runsQuery.refetch();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to start the workflow");
    }
  };

  return (
    <Panel title="Automation" icon={<WorkflowIcon />} meta={runs.length > 0 ? `${runs.length} runs` : undefined}>
      <div className="space-y-3">
        {runs.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            No workflow has run for this case. Workflows with a Support trigger start here
            automatically; you can also run one by hand below.
          </p>
        ) : (
          <div className="-mx-1">
            {runs.map((entry) => (
              <div
                key={entry.runId}
                className="flex items-center justify-between gap-2 rounded-md px-1 py-1.5 transition-colors hover:bg-elev-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs text-foreground">
                    {entry.workflowName || "workflow"}
                  </div>
                  <div className="tabular-nums text-[11px] text-fg-subtle">
                    {entry.event ?? "event"} · {timeAgo(entry.run?.createdAt ?? "")}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <RunStatusBadge status={entry.run?.status} />
                  <Link
                    href={`/workflows/runs/${entry.runId}`}
                    title="Open run"
                    className="inline-flex size-6 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-elev-3 hover:text-foreground"
                  >
                    <ExternalLink className="size-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <Select value={workflowId} onValueChange={(v) => setWorkflowId(v ?? "")}>
            <SelectTrigger className="h-8 flex-1 text-xs">
              <SelectValue
                placeholder={workflows.length ? "Run a workflow…" : "No active workflows"}
              />
            </SelectTrigger>
            <SelectContent>
              {workflows.map((wf) => (
                <SelectItem key={wf.id} value={wf.id} className="text-xs">
                  {wf.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            className="h-8"
            disabled={!workflowId || runWorkflow.isPending}
            onClick={start}
          >
            <Play className="size-3.5" />
            Run
          </Button>
        </div>
        <p className="text-[11px] text-fg-subtle">
          The case is handed to the run as its input — tasks read it as{" "}
          <code className="font-mono">{"{{ctx.caseId}}"}</code>, guards as{" "}
          <code className="font-mono">ctx.priority</code>.
        </p>
      </div>
    </Panel>
  );
}
