"use client";

// One policy, at a URL — editable, runnable, deletable. Replaces the editor
// dialog on /remediation.

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ChevronLeft, Loader2, Play, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { PolicyForm } from "@/components/remediation/PolicyForm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  useDeletePolicy,
  useRemediationPolicy,
  useRunPolicy,
} from "@/hooks/api/useRemediation";
import { isApiError } from "@/lib/api";

export default function PolicyDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const policyQuery = useRemediationPolicy(params.id);
  const runPolicy = useRunPolicy();
  const deletePolicy = useDeletePolicy();

  const policy = policyQuery.data;

  async function run() {
    if (!policy) return;
    try {
      const res = await runPolicy.mutateAsync({ id: policy.id });
      toast.success(
        res.enqueued === 0
          ? "No online node matched this policy's target"
          : `Queued on ${res.enqueued} node${res.enqueued === 1 ? "" : "s"}`,
      );
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to run the policy");
    }
  }

  async function remove() {
    if (!policy) return;
    if (!confirm(`Delete policy "${policy.name}"? Its execution history is kept.`)) return;
    try {
      await deletePolicy.mutateAsync(policy.id);
      toast.success("Policy deleted");
      router.push("/remediation");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete the policy");
    }
  }

  return (
    <div className="p-6 space-y-6">
      <Link
        href="/remediation"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" />
        Remediation
      </Link>

      <QueryState
        isLoading={policyQuery.isLoading}
        isError={policyQuery.isError}
        error={policyQuery.error}
        onRetry={() => policyQuery.refetch()}
      >
        {policy && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-bold tracking-tight">{policy.name}</h1>
                  {!policy.enabled ? (
                    <Badge variant="outline">disabled</Badge>
                  ) : policy.dryRun ? (
                    <Badge variant="outline" className="border-primary text-primary">
                      shadow
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="border-amber-500 text-amber-500">
                      live
                    </Badge>
                  )}
                </div>
                {policy.description && (
                  <p className="max-w-2xl text-sm text-muted-foreground">{policy.description}</p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={() => void run()} disabled={runPolicy.isPending}>
                  {runPolicy.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Run now
                </Button>
                <Button
                  variant="outline"
                  className="border-destructive text-destructive hover:text-destructive"
                  onClick={() => void remove()}
                  disabled={deletePolicy.isPending}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </Button>
              </div>
            </div>

            {/* keyed by id so navigating between policies re-seeds the form state */}
            <PolicyForm key={policy.id} policy={policy} />
          </>
        )}
      </QueryState>
    </div>
  );
}
