"use client";

import { use } from "react";
import { QueryState } from "@/components/api/QueryState";
import { useWorkflow } from "@/hooks/api/useWorkflows";
import { SimpleWorkflowEditor } from "@/components/workflow/SimpleWorkflowEditor";
import { VisualWorkflowEditor } from "@/components/workflow/VisualWorkflowEditor";
import type { Workflow } from "@/lib/api/endpoints/workflows";

/**
 * Which editor opens. A stored `tasks` array is a DAG and can only be edited on
 * the canvas; otherwise the legacy trio keeps its form editor, and a pre-W1
 * canvas layout still routes to the canvas.
 */
function isVisual(wf: Workflow): boolean {
  if (wf.tasks && wf.tasks.length > 0) return true;
  const g = wf.graph as { nodes?: unknown[]; version?: number } | null;
  return !!g && ((Array.isArray(g.nodes) && g.nodes.length > 0) || g.version === 2);
}

export default function EditWorkflowPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useWorkflow(id);

  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      {q.data &&
        (isVisual(q.data) ? (
          // keyed by id: the editor seeds its state at mount, never syncs from props
          <VisualWorkflowEditor key={q.data.id} workflow={q.data} />
        ) : (
          <SimpleWorkflowEditor workflow={q.data} />
        ))}
    </QueryState>
  );
}
