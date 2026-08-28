"use client";

// One node, at a URL. Replaces the node dialog on /infrastructure so a terminal
// session or a file transfer survives a stray click outside, and so an operator
// can hand someone the link to the host they are talking about.

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ChevronLeft, Loader2, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { NodeDetail } from "@/components/infra/NodeDetail";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDeleteInfraNode, useInfraNode } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import { relativeTime, statusColor } from "@/lib/infra-format";

export default function NodeDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const nodeQuery = useInfraNode(params.id);
  const deleteNode = useDeleteInfraNode();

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
    <div className="p-6 space-y-6">
      <Link
        href="/infrastructure"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" />
        Infrastructure
      </Link>

      <QueryState
        isLoading={nodeQuery.isLoading}
        isError={nodeQuery.isError}
        error={nodeQuery.error}
        onRetry={() => nodeQuery.refetch()}
      >
        {node && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold tracking-tight">{node.name}</h1>
                  <Badge variant="outline" className={statusColor(node.status)}>
                    {node.status}
                  </Badge>
                  {node.roleTags.map((tag) => (
                    <Badge key={tag} variant="outline" className="text-xs">
                      {tag}
                    </Badge>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground">
                  Agent {node.agentVersion ?? "unknown"} · last seen{" "}
                  {relativeTime(node.lastSeenAt)}
                </p>
              </div>

              <Button
                variant="outline"
                className="border-destructive text-destructive hover:text-destructive"
                onClick={() => void handleDelete()}
                disabled={deleteNode.isPending}
              >
                {deleteNode.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                Delete node
              </Button>
            </div>

            <NodeDetail node={node} />
          </>
        )}
      </QueryState>
    </div>
  );
}
