"use client";

import { useState } from "react";
import { AlertTriangle, Check, GitPullRequest, Loader2, ShieldAlert, X } from "lucide-react";
import { confirmAction, EmptyState, FilterChips, StatusPill, type Status } from "@/components/ops";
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

  async function approveAndRun() {
    const dangerous = request.risk === "dangerous";
    const ok = await confirmAction({
      title: `Run ${request.tool}: ${request.title}?`,
      description: `${request.description} It runs now${dangerous ? " with your admin permissions" : " with your permissions"}, through the same checks the normal screen uses.`,
      confirmLabel: "Approve and run",
      ...(dangerous ? { tone: "danger" as const, typed: request.tool } : {}),
    });
    if (!ok) return;
    approve.mutate(request);
  }

  return (
    <div
      className={cn(
        "space-y-2.5 rounded-lg border bg-elev-2 p-3.5",
        pending ? "border-border-strong" : "border-border",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-medium text-foreground">{request.title}</p>
          {!compact && <p className="text-[11px] text-fg-subtle">{request.description}</p>}
        </div>
        <StatusBadge request={request} />
      </div>

      <ProposedSql request={request} />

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
                {reject.isPending ? <Loader2 className="size-3 animate-spin" /> : "Reject"}
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" disabled={busy} onClick={() => void approveAndRun()}>
                {approve.isPending ? (
                  <Loader2 className="mr-1 size-3 animate-spin" />
                ) : (
                  <Check className="mr-1 size-3" />
                )}
                Approve and run
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setRejecting(true)}>
                <X className="mr-1 size-3" />
                Reject
              </Button>
            </div>
          )}
        </>
      ) : (
        <Outcome request={request} />
      )}

      {failure && (
        <p className="flex items-start gap-2 rounded-md bg-error/12 px-2.5 py-1.5 text-[11px] text-error">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
          {failure}
        </p>
      )}
    </div>
  );
}

function StatusBadge({ request }: { request: AssistantActionRequest }) {
  if (request.status === "pending") {
    return (
      <StatusPill status={request.risk === "dangerous" ? "error" : "warn"} className="gap-1">
        {request.risk === "dangerous" && <ShieldAlert className="size-3" />}
        needs approval
      </StatusPill>
    );
  }
  const tone: Status =
    request.status === "approved" ? "ok" : request.status === "failed" ? "error" : "neutral";
  return (
    <StatusPill status={tone} className="w-[74px] justify-center">
      {request.status}
    </StatusPill>
  );
}

/**
 * `createDataset` stores SQL the model wrote, so the approver reads the exact
 * statement — never only a title. Shown in compact mode too: approving without
 * the query in view is the one thing this card must not make easy.
 */
function ProposedSql({ request }: { request: AssistantActionRequest }) {
  if (request.tool !== "createDataset") return null;
  const input = request.proposedInput as { query?: string; sourceName?: string; dialect?: string };
  if (!input.query) return null;
  return (
    <div className="space-y-1">
      <p className="text-[11px] text-fg-subtle">
        SQL on {input.sourceName ?? "the connection"}
        {input.dialect ? ` · ${input.dialect}` : ""}
      </p>
      <pre className="max-h-48 overflow-auto rounded-md border border-border bg-elev-3 px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-foreground">
        {input.query}
      </pre>
    </div>
  );
}

/** What actually happened — the module's own summary, or its refusal. */
function Outcome({ request }: { request: AssistantActionRequest }) {
  if (request.status === "approved") {
    const summary = (request.result as { summary?: string } | null)?.summary;
    return <p className="text-[11px] text-ok">{summary ?? "Done."}</p>;
  }
  if (request.status === "failed") {
    return (
      <p className="text-[11px] text-error">
        Approved but refused by the module — nothing was created. {request.error}
      </p>
    );
  }
  return (
    <p className="text-[11px] text-fg-subtle">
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
    <div className="max-h-[40%] space-y-2 overflow-y-auto border-t border-border px-4 py-3 sm:px-6">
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
    <div className="p-4 text-[13px]">
      <FilterChips
        options={[
          { value: "pending", label: "Pending" },
          { value: "all", label: "All" },
        ]}
        value={onlyPending ? "pending" : "all"}
        onChange={(v) => setOnlyPending(v === "pending")}
      />

      <div className="space-y-3 p-4">
      {requests.isLoading && <Loader2 className="size-4 animate-spin text-fg-subtle" />}

      {items.length === 0 && !requests.isLoading && (
        <EmptyState
          icon={<GitPullRequest />}
          title={onlyPending ? "Nothing is waiting for a decision." : "The assistant has not proposed any changes yet."}
          className="py-10"
        />
      )}

      <div className="space-y-2">
        {items.map((request) => (
          <ActionRequestCard key={request.id} request={request} />
        ))}
      </div>
      </div>
    </div>
  );
}
