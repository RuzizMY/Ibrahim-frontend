"use client";

// Topbar scope on a workflow's pages.
//   /workflows/<id>/edit     → `workspace / nightly-sync ● active ⌄`
//   /workflows/runs/<runId>  → `workspace / nightly-sync ● active ⌄ / run 3f9a2c1 ● success ⌄`
// The first menu switches workflow (landing on its editor), the second switches
// between that workflow's recent runs. Both lists are only read while open.

import { useState } from "react";
import { EntityCrumb } from "@/components/layout/EntityNav";
import { statusWord, taskTone } from "@/components/workflow/RunDag";
import { useWorkflow, useWorkflowRun, useWorkflowRuns, useWorkflows } from "@/hooks/api/useWorkflows";

const NOT_A_WORKFLOW = new Set(["new", "builder", "runs"]);

/** `/workflows/<id>/edit` → the workflow id. */
export function workflowIdFromPath(pathname: string): string | null {
  const m = /^\/workflows\/([^/]+)\/edit\/?$/.exec(pathname);
  return m && !NOT_A_WORKFLOW.has(m[1]!) ? decodeURIComponent(m[1]!) : null;
}

/** `/workflows/runs/<runId>` → the run id. */
export function workflowRunIdFromPath(pathname: string): string | null {
  const m = /^\/workflows\/runs\/([^/]+)/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : null;
}

const workflowState = (status: "active" | "paused") =>
  status === "active" ? { tone: "ok" as const, label: "active" } : { tone: "neutral" as const, label: "paused" };

export function WorkflowCrumb({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const wf = useWorkflow(id).data;
  const list = useWorkflows({ limit: 100, sort: "name" }, { enabled: open });

  return (
    <EntityCrumb
      title={wf?.name ?? "Workflow"}
      status={wf ? workflowState(wf.status) : null}
      currentId={id}
      items={(list.data?.items ?? []).map((w) => ({
        id: w.id,
        name: w.name,
        status: workflowState(w.status).tone,
      }))}
      isLoading={list.isLoading}
      open={open}
      onOpenChange={setOpen}
      hrefFor={(wid) => `/workflows/${wid}/edit`}
      listHref="/workflows"
      listLabel="All workflows"
      noun="workflows"
    />
  );
}

export function WorkflowRunCrumb({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const run = useWorkflowRun(id).data;
  // an empty id leaves the query disabled until the menu opens
  const runs = useWorkflowRuns(open ? (run?.workflowId ?? "") : "", { limit: 25 });
  const items = runs.data?.items ?? [];

  return (
    <>
      {run && <WorkflowCrumb id={run.workflowId} />}
      <span aria-hidden className="select-none text-muted-foreground/50">
        /
      </span>
      <EntityCrumb
        title={`run ${id.slice(0, 7)}`}
        status={run ? { tone: taskTone(run.status), label: statusWord(run.status) } : null}
        currentId={id}
        items={items.map((r) => ({
          id: r.id,
          name: `run ${r.id.slice(0, 7)}`,
          hint: `${r.trigger} · ${new Date(r.createdAt).toLocaleString()}`,
          status: taskTone(r.status),
        }))}
        isLoading={open && runs.isLoading}
        open={open}
        onOpenChange={setOpen}
        hrefFor={(rid) => `/workflows/runs/${rid}`}
        listHref="/workflows"
        listLabel="All workflows"
        noun="runs"
      />
    </>
  );
}
