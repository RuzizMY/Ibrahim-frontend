"use client";

// PLAN_6 A7 §11 — the pending release.
//
// A gated environment stops the deploy and leaves a request. This is where it is
// answered: what commit, to which environment, approve or reject. Approving
// deploys the image that was already built for that commit, so the wait costs a
// click and not a rebuild.

import { useState } from "react";
import { Check, Loader2, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pill, confirmAction, confirmEnvironmentAction } from "@/components/ops";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/api/toast";
import { useOpenAttempt } from "@/components/apps/useOpenAttempt";
import { useDecideApproval } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { AppEnvironment, DeployApproval } from "@/lib/api/endpoints/applications";

export function ApprovalBanner({
  appId,
  approvals,
  environments,
}: {
  appId: string;
  approvals: DeployApproval[];
  environments?: AppEnvironment[];
}) {
  const [reason, setReason] = useState("");
  const decide = useDecideApproval();
  const openAttempt = useOpenAttempt(appId);
  const pending = approvals.filter((a) => a.status === "pending");
  if (pending.length === 0) return null;

  const nameOf = (environmentId: string) =>
    environments?.find((e) => e.id === environmentId)?.name ?? "this environment";

  const act = async (approval: DeployApproval, decision: "approve" | "reject") => {
    const env = environments?.find((e) => e.id === approval.environmentId) ?? null;
    const name = nameOf(approval.environmentId);
    const commit = approval.commitSha ? approval.commitSha.slice(0, 7) : "the latest commit";
    // approving releases to the environment — production asks for its name typed back
    const ok =
      decision === "approve"
        ? (await confirmEnvironmentAction(env, {
            title: `Approve the release to ${name}?`,
            description: `Deploys ${commit}${approval.branch ? ` on ${approval.branch}` : ""} to ${name} now.`,
            confirmLabel: "Approve and deploy",
          })) !== null
        : await confirmAction({
            title: `Reject the release to ${name}?`,
            description: `Nothing is deployed. Whoever asked will see it was rejected${reason.trim() ? " and your note" : ""}.`,
            confirmLabel: "Reject",
          });
    if (!ok) return;
    decide.mutate(
      { id: appId, approvalId: approval.id, decision, reason: reason.trim() || undefined },
      {
        onSuccess: (result) => {
          setReason("");
          toast.success(result.message);
          openAttempt(result.deploy);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not record the decision"),
      },
    );
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-elev-2 px-3.5 py-3">
        {pending.map((approval) => (
          <div key={approval.id} className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-warn" />
              <div>
                <p className="text-[13px] text-muted-foreground">
                  A release to <span className="font-medium text-foreground">{nameOf(approval.environmentId)}</span> is waiting for
                  your approval.
                </p>
                <p className="tabular-nums text-[11px] text-fg-subtle">
                  {approval.commitSha ? (
                    <span className="text-muted-foreground">{approval.commitSha.slice(0, 7)}</span>
                  ) : (
                    "latest commit"
                  )}
                  {approval.branch && <span> on {approval.branch}</span>}
                  <span> · requested {new Date(approval.createdAt).toLocaleString()}</span>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={reason}
                placeholder="Note (optional)"
                className="h-8 w-44 text-xs"
                onChange={(e) => setReason(e.target.value)}
              />
              <Button size="sm" disabled={decide.isPending} onClick={() => void act(approval, "approve")}>
                {decide.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                Approve and deploy
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={decide.isPending}
                onClick={() => void act(approval, "reject")}
              >
                <X className="size-3.5" />
                Reject
              </Button>
            </div>
          </div>
        ))}
        {pending.length > 1 && (
          <Pill className="px-2 py-0 text-[11px] tabular-nums">{pending.length} releases waiting</Pill>
        )}
    </div>
  );
}
