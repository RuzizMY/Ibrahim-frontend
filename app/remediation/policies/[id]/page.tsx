"use client";

// One policy, at a URL — editable, runnable, deletable. Replaces the editor
// dialog on /remediation.

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ChevronLeft, Loader2, Play, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { StatusPill, confirmAction } from "@/components/ops";
import { PolicyForm } from "@/components/remediation/PolicyForm";
import { confirmRunPolicy } from "@/components/remediation/confirm-run";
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
    if (!(await confirmRunPolicy(policy))) return;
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
    if (
      !(await confirmAction({
        title: `Delete policy ${policy.name}?`,
        description: "It stops running automatically. Its execution history is kept.",
        confirmLabel: "Delete policy",
        tone: "danger",
      }))
    )
      return;
    try {
      await deletePolicy.mutateAsync(policy.id);
      toast.success("Policy deleted");
      router.push("/remediation");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete the policy");
    }
  }

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <Link
        href="/remediation"
        className="inline-flex items-center gap-1 text-xs text-fg-subtle transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-3.5" />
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
            <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-semibold tracking-tight">{policy.name}</h1>
                  {!policy.enabled ? (
                    <StatusPill status="neutral">disabled</StatusPill>
                  ) : policy.dryRun ? (
                    <StatusPill status="info">shadow</StatusPill>
                  ) : (
                    <StatusPill status="warn">live</StatusPill>
                  )}
                </div>
                {policy.description && (
                  <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">{policy.description}</p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={() => void run()} disabled={runPolicy.isPending}>
                  {runPolicy.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Play className="size-4" />
                  )}
                  Run now
                </Button>
                <Button
                  variant="outline"
                  className="hover:border-error/60 hover:bg-error/12 hover:text-error"
                  onClick={() => void remove()}
                  disabled={deletePolicy.isPending}
                >
                  <Trash2 className="size-4" />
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
