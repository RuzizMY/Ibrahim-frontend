"use client";

// One node, at a URL. Replaces the node dialog on /infrastructure so a terminal
// session or a file transfer survives a stray click outside, and so an operator
// can hand someone the link to the host they are talking about.

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { NodeDetail } from "@/components/infra/NodeDetail";
import { ObjectAccess } from "@/components/teams/ObjectAccess";
import { OwnerChip } from "@/components/teams/OwnerChip";
import { Meta, Pill, StatusDot, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { useDeleteInfraNode, useInfraNode } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import { nodeStatus, relativeTime } from "@/lib/infra-format";
import { useAuthStore } from "@/lib/auth-store";

export default function NodeDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const nodeQuery = useInfraNode(params.id);
  const deleteNode = useDeleteInfraNode();
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);

  const node = nodeQuery.data;

  async function handleDelete() {
    if (!node) return;
    if (!window.confirm(`Delete node "${node.name}"? This cannot be undone.`)) return;
    try {
      await deleteNode.mutateAsync(node.id);
      toast.success("Node deleted");
      router.push("/infrastructure");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete node");
    }
  }

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      {/* breadcrumb — workspace / fleet / node, in the frame's mono voice */}
      <nav className="flex items-center tabular-nums text-xs text-fg-subtle" aria-label="Breadcrumb">
        <span>{workspace?.slug ?? "workspace"}</span>
        <span className="px-1.5 text-fg-subtle/60">/</span>
        <Link href="/infrastructure" className="transition-colors hover:text-foreground">
          fleet
        </Link>
        <span className="px-1.5 text-fg-subtle/60">/</span>
        <span className="min-w-0 truncate text-muted-foreground">{node?.name ?? "…"}</span>
      </nav>

      <QueryState
        isLoading={nodeQuery.isLoading}
        isError={nodeQuery.isError}
        error={nodeQuery.error}
        onRetry={() => nodeQuery.refetch()}
      >
        {node && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4 pb-3">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <StatusDot
                    status={nodeStatus(node.status)}
                    pulse={nodeStatus(node.status) === "ok"}
                    className="size-2"
                  />
                  <h1 className="truncate tabular-nums text-2xl font-semibold tracking-tight">{node.name}</h1>
                  <StatusPill status={nodeStatus(node.status)}>{node.status}</StatusPill>
                  {node.roleTags.map((tag) => (
                    <Pill key={tag} className="px-2 py-0 tabular-nums text-[11px]">
                      {tag}
                    </Pill>
                  ))}
                </div>
                <Meta
                  className="block pl-[18px]"
                  parts={[`agent ${node.agentVersion ?? "unknown"}`, `last seen ${relativeTime(node.lastSeenAt)}`]}
                />
              </div>

              <div className="flex items-center gap-1">
                {/* docs/TEAMS.md §8 — the team responsible for this host */}
                <OwnerChip resourceType="infra_node" resourceId={node.id} />
                {/* Wave 1 (docs/AI_ASSISTANT_TOOLS.md §10.1): the page where "why is this host
                    down?" is asked had no drawer at all. The scope carries the node id, which is
                    what narrows searchEvents to this host's own lifecycle. */}
                <ExplainWithAssistant
                  scope={{ kind: "node", id: node.id, label: node.name }}
                  seed={
                    nodeStatus(node.status) === "ok"
                      ? `What is using ${node.name}, and is it healthy?`
                      : `Why is the host ${node.name} ${node.status}? What happened to it?`
                  }
                  variant="ghost"
                  size="sm"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-error hover:bg-error/12 hover:text-error"
                  onClick={() => void handleDelete()}
                  disabled={deleteNode.isPending}
                >
                  {deleteNode.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="size-3.5" />
                  )}
                  Delete node
                </Button>
              </div>
            </div>

            <NodeDetail node={node} />
            {/* docs/TEAMS.md TM3 — renders only for admins and Fleet managers */}
            <ObjectAccess resourceType="infra_node" resourceId={node.id} className="mt-5" />
          </>
        )}
      </QueryState>
    </div>
  );
}
