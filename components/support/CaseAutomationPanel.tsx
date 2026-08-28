"use client";

// PLAN_10 Phase 5 — the case ↔ workflow seam: every run this case started
// (support-triggered or manual), each linking to the shipped run page, plus a
// picker to run any active workflow against the case by hand. The runs come
// from the timeline's workflow.started entries — the timeline IS the link.

import Link from "next/link";
import { useState } from "react";
import { ExternalLink, Play, Workflow as WorkflowIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  if (!status) {
    return (
      <Badge variant="outline" className="border-border text-muted-foreground">
        unknown
      </Badge>
    );
  }
  const cls =
    status === "success"
      ? "border-emerald-500 text-emerald-500"
      : status === "error"
        ? "border-destructive text-destructive"
        : status === "running"
          ? "border-amber-500 text-amber-500"
          : "border-border text-muted-foreground";
  return (
    <Badge variant="outline" className={cls}>
      {status}
    </Badge>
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
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <WorkflowIcon className="h-4 w-4" />
          Automation
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {runs.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No workflow has run for this case. Workflows with a Support trigger start here
            automatically; you can also run one by hand below.
          </p>
        ) : (
          <div className="space-y-2">
            {runs.map((entry) => (
              <div
                key={entry.runId}
                className="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium">
                    {entry.workflowName || "workflow"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {entry.event ?? "event"} · {timeAgo(entry.run?.createdAt ?? "")}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <RunStatusBadge status={entry.run?.status} />
                  <Link
                    href={`/workflows/runs/${entry.runId}`}
                    title="Open run"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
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
            <Play className="mr-1 h-3.5 w-3.5" />
            Run
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          The case is handed to the run as its input — tasks read it as{" "}
          <span className="font-mono">{"{{ctx.caseId}}"}</span>, guards as{" "}
          <span className="font-mono">ctx.priority</span>.
        </p>
      </CardContent>
    </Card>
  );
}
