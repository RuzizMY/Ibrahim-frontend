"use client";

// PLAN_6 A7 §11 — the pending release.
//
// A gated environment stops the deploy and leaves a request. This is where it is
// answered: what commit, to which environment, approve or reject. Approving
// deploys the image that was already built for that commit, so the wait costs a
// click and not a rebuild.

import { useState } from "react";
import { Check, Loader2, ShieldCheck, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/api/toast";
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
  const pending = approvals.filter((a) => a.status === "pending");
  if (pending.length === 0) return null;

  const nameOf = (environmentId: string) =>
    environments?.find((e) => e.id === environmentId)?.name ?? "this environment";

  const act = (approval: DeployApproval, decision: "approve" | "reject") =>
    decide.mutate(
      { id: appId, approvalId: approval.id, decision, reason: reason.trim() || undefined },
      {
        onSuccess: (result) => {
          setReason("");
          toast.success(result.message);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not record the decision"),
      },
    );

  return (
    <Card className="border-amber-500/50 bg-amber-500/5">
      <CardContent className="space-y-3 p-4">
        {pending.map((approval) => (
          <div key={approval.id} className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 text-amber-500" />
              <div>
                <p className="text-sm">
                  A release to <span className="font-medium">{nameOf(approval.environmentId)}</span> is waiting for
                  your approval.
                </p>
                <p className="text-xs text-muted-foreground">
                  {approval.commitSha ? (
                    <span className="font-mono">{approval.commitSha.slice(0, 7)}</span>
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
              <Button size="sm" disabled={decide.isPending} onClick={() => act(approval, "approve")}>
                {decide.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Approve and deploy
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={decide.isPending}
                onClick={() => act(approval, "reject")}
              >
                <X className="h-3.5 w-3.5" />
                Reject
              </Button>
            </div>
          </div>
        ))}
        {pending.length > 1 && (
          <Badge variant="outline" className="text-muted-foreground">
            {pending.length} releases waiting
          </Badge>
        )}
      </CardContent>
    </Card>
  );
}
