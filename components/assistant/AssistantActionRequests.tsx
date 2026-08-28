"use client";

import { useState } from "react";
import { AlertTriangle, Check, Loader2, ShieldAlert, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  useApproveActionRequest,
  useAssistantActionRequests,
  useRejectActionRequest,
} from "@/hooks/api/useAssistant";
import { isApiError } from "@/lib/api";
import type { AssistantActionRequest } from "@/lib/api/endpoints/assistant";
import { cn } from "@/lib/utils";

/**
 * PLAN_9 N6 — proposed changes, and the two buttons that decide them.
 *
 * Nothing in a pending request has happened. The card is written to make that
 * unmissable: it says what *would* change, it shows the risk, and approving is a
 * deliberate act rather than the default-looking button on a notification.
 */

export function ActionRequestCard({
  request,
  compact = false,
}: {
  request: AssistantActionRequest;
  compact?: boolean;
}) {
  const approve = useApproveActionRequest();
  const reject = useRejectActionRequest();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");

  const busy = approve.isPending || reject.isPending;
  // a module refusal comes back as a 409 with the failed row — that is a decision,
  // not a transport error, so it is shown as the outcome rather than as a crash
  const failure =
    (approve.error && isApiError(approve.error) ? approve.error.message : null) ??
    (reject.error && isApiError(reject.error) ? reject.error.message : null);

  const pending = request.status === "pending";

  return (
    <div
      className={cn(
        "space-y-2 rounded-md border p-3",
        pending ? "border-amber-500/60 bg-amber-500/5" : "border-border/60",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-medium">{request.title}</p>
          {!compact && <p className="text-[11px] text-muted-foreground">{request.description}</p>}
        </div>
        <StatusBadge request={request} />
      </div>

      {pending ? (
        <>
          <p className="text-[11px] text-muted-foreground">
            Nothing has changed yet.{" "}
            {request.risk === "dangerous"
              ? "This needs an admin to approve, and runs with that admin's permissions."
              : "Approving runs it with your permissions, through the same checks the normal screen uses."}
          </p>
          {rejecting ? (
            <div className="flex gap-2">
              <Input
                autoFocus
                value={reason}
                placeholder="Why not? (optional)"
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") reject.mutate({ request, reason: reason || undefined });
                  if (e.key === "Escape") setRejecting(false);
                }}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => reject.mutate({ request, reason: reason || undefined })}
              >
                {reject.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : "Reject"}
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" disabled={busy} onClick={() => approve.mutate(request)}>
                {approve.isPending ? (
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                ) : (
                  <Check className="mr-1 h-3 w-3" />
                )}
                Approve and run
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setRejecting(true)}>
                <X className="mr-1 h-3 w-3" />
                Reject
              </Button>
            </div>
          )}
        </>
      ) : (
        <Outcome request={request} />
      )}

      {failure && (
        <p className="flex items-start gap-2 text-[11px] text-destructive">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          {failure}
        </p>
      )}
    </div>
  );
}

function StatusBadge({ request }: { request: AssistantActionRequest }) {
  if (request.status === "pending") {
    return (
      <Badge
        variant="outline"
        className={
          request.risk === "dangerous" ? "border-destructive text-destructive" : "border-amber-500 text-amber-500"
        }
      >
        {request.risk === "dangerous" && <ShieldAlert className="mr-1 h-3 w-3" />}
        needs approval
      </Badge>
    );
  }
  const tone =
    request.status === "approved"
      ? "border-emerald-500 text-emerald-500"
      : request.status === "failed"
        ? "border-destructive text-destructive"
        : "border-border/60 text-muted-foreground";
  return (
    <Badge variant="outline" className={tone}>
      {request.status}
    </Badge>
  );
}

/** What actually happened — the module's own summary, or its refusal. */
function Outcome({ request }: { request: AssistantActionRequest }) {
  if (request.status === "approved") {
    const summary = (request.result as { summary?: string } | null)?.summary;
    return <p className="text-[11px] text-emerald-500">{summary ?? "Done."}</p>;
  }
  if (request.status === "failed") {
    return (
      <p className="text-[11px] text-destructive">
        Approved but refused by the module — nothing was created. {request.error}
      </p>
    );
  }
  return (
    <p className="text-[11px] text-muted-foreground">
      Rejected{request.reason ? `: ${request.reason}` : ""}. Nothing was changed.
    </p>
  );
}

/**
 * The pending proposals for one conversation, rendered under the thread. Decided
 * ones drop out of view here — the full history lives in the queue panel.
 */
export function SessionActionRequests({ sessionId }: { sessionId: string | null }) {
  const requests = useAssistantActionRequests(sessionId ? { sessionId, limit: 20 } : undefined);
  if (!sessionId) return null;
  const pending = (requests.data?.items ?? []).filter((request) => request.status === "pending");
  if (pending.length === 0) return null;
  return (
    <div className="space-y-2 border-t border-border/60 px-6 py-3">
      {pending.map((request) => (
        <ActionRequestCard key={request.id} request={request} />
      ))}
    </div>
  );
}

/** Every proposal in the workspace, newest first — the right-panel queue. */
export function AssistantActionRequestsPanel() {
  const [onlyPending, setOnlyPending] = useState(true);
  const requests = useAssistantActionRequests(onlyPending ? { status: "pending", limit: 100 } : { limit: 100 });
  const items = requests.data?.items ?? [];

  return (
    <div className="space-y-3 p-4 text-sm">
      <header className="flex items-center justify-between">
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Proposed changes</h4>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => setOnlyPending((v) => !v)}>
          {onlyPending ? "Show all" : "Pending only"}
        </Button>
      </header>

      {requests.isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}

      {items.length === 0 && !requests.isLoading && (
        <p className="rounded-md border border-dashed border-border/60 p-6 text-center text-[11px] text-muted-foreground">
          {onlyPending ? "Nothing is waiting for a decision." : "The assistant has not proposed any changes yet."}
        </p>
      )}

      <div className="space-y-2">
        {items.map((request) => (
          <ActionRequestCard key={request.id} request={request} />
        ))}
      </div>
    </div>
  );
}
