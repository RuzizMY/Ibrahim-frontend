"use client";

// PLAN_10 Phase 7 — one case, as the customer sees it: the conversation they are
// part of, and the two actions they own — reply, and say whether a resolution
// actually resolved it. Internal notes, evidence, linked telemetry and AI analysis
// are absent from the response, not hidden by this page.
import { use, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Circle, Loader2, MessageSquare, ThumbsDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api, isApiError } from "@/lib/api";
import { StatusDot } from "@/components/ops";
import { PortalShell, PortalStatusBadge, usePortal } from "@/components/portal/PortalShell";
import { timeAgo } from "@/components/support/shared";

/** Plain hairline card — white-label, no window chrome. */
const CARD = "surface-highlight rounded-lg border border-border bg-card p-4 sm:p-5";
const CARD_TITLE = "text-sm font-semibold text-foreground";

function CaseDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const { brandName, showTasks } = usePortal();
  const [draft, setDraft] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const caseQuery = useQuery({
    queryKey: ["portal-case", id],
    queryFn: () => api.portal.case(id),
    retry: false,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["portal-case", id] });
    qc.invalidateQueries({ queryKey: ["portal-cases"] });
  };

  const reply = useMutation({
    mutationFn: (body: string) => api.portal.reply(id, body),
    onSuccess: () => {
      setDraft("");
      invalidate();
    },
    onError: (err) => setError(isApiError(err) ? err.message : "Could not send your reply"),
  });

  const confirm = useMutation({
    mutationFn: ({ confirmed, comment }: { confirmed: boolean; comment?: string }) =>
      api.portal.confirmResolution(id, confirmed, comment ?? ""),
    onSuccess: () => {
      setRejecting(false);
      setRejectNote("");
      invalidate();
    },
    onError: (err) => setError(isApiError(err) ? err.message : "Could not record your answer"),
  });

  if (caseQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading…
      </div>
    );
  }
  const c = caseQuery.data;
  if (!c) {
    return (
      <div className="space-y-4">
        <p className="text-[13px] text-muted-foreground">This case is not available.</p>
        <Link href="/portal/support/cases">
          <Button variant="outline">Back to your cases</Button>
        </Link>
      </div>
    );
  }

  const closed = c.status === "closed";

  return (
    <div className="space-y-6">
      <Link
        href="/portal/support/cases"
        className="inline-flex items-center gap-1 text-xs text-fg-subtle transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Your cases
      </Link>

      <div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs tabular-nums text-fg-subtle">{c.key}</span>
          <PortalStatusBadge status={c.status} />
        </div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-balance text-foreground">{c.title}</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">Opened {timeAgo(c.createdAt)}</p>
      </div>

      {c.description && (
        <section className={CARD}>
          <h2 className={CARD_TITLE}>What you told us</h2>
          <p className="mt-3 whitespace-pre-wrap text-[13px] text-muted-foreground">{c.description}</p>
        </section>
      )}

      {c.status === "resolved" && (
        <section className={CARD}>
          <h2 className={`${CARD_TITLE} flex items-center gap-2`}>
            <StatusDot status="ok" />
            Is this resolved?
          </h2>
          <div className="mt-3 space-y-3">
            {c.resolutionSummary && (
              <p className="whitespace-pre-wrap text-[13px] text-muted-foreground">{c.resolutionSummary}</p>
            )}
            {rejecting ? (
              <div className="space-y-2">
                <Textarea
                  rows={3}
                  value={rejectNote}
                  onChange={(e) => setRejectNote(e.target.value)}
                  placeholder="What is still wrong? This goes straight to the person handling your case."
                />
                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => setRejecting(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => confirm.mutate({ confirmed: false, comment: rejectNote })}
                    disabled={confirm.isPending}
                  >
                    Reopen the case
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={() => confirm.mutate({ confirmed: true })}
                  disabled={confirm.isPending}
                >
                  <CheckCircle2 className="size-4" />
                  Yes, close it
                </Button>
                <Button size="sm" variant="outline" onClick={() => setRejecting(true)}>
                  <ThumbsDown className="size-4" />
                  No, it is still happening
                </Button>
              </div>
            )}
          </div>
        </section>
      )}

      <section className={CARD}>
        <h2 className={`${CARD_TITLE} flex items-center gap-2`}>
          <MessageSquare className="size-4 text-fg-subtle" />
          Conversation
        </h2>
        <div className="mt-3 space-y-4">
          {c.messages.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No replies yet — we will be in touch.</p>
          ) : (
            <div className="space-y-3">
              {c.messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg border border-border p-3 ${
                    m.author === "you" ? "ml-6 bg-elev-3 sm:ml-12" : "mr-6 bg-elev-2 sm:mr-12"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">{m.author === "you" ? "You" : brandName}</span>
                    <span className="text-[11px] tabular-nums text-fg-subtle">{timeAgo(m.createdAt)}</span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-[13px] text-muted-foreground">{m.body}</p>
                </div>
              ))}
            </div>
          )}

          {closed ? (
            <p className="border-t border-border pt-4 text-[13px] text-muted-foreground">
              This case is closed. Open a new one if the problem comes back.
            </p>
          ) : (
            <div className="space-y-2 border-t border-border pt-4">
              <Textarea
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Add anything that might help…"
              />
              {error && <p className="text-[13px] text-error">{error}</p>}
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={() => draft.trim() && reply.mutate(draft.trim())}
                  disabled={reply.isPending || !draft.trim()}
                >
                  {reply.isPending ? <Loader2 className="size-4 animate-spin" /> : "Send reply"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>

      {showTasks && c.tasks.length > 0 && (
        <section className={CARD}>
          <h2 className={CARD_TITLE}>Progress</h2>
          <ul className="mt-3 space-y-1.5">
            {c.tasks.map((task) => (
              <li key={task.id} className="flex items-center gap-2 text-[13px]">
                {task.done ? (
                  <CheckCircle2 className="size-3.5 shrink-0 text-ok" />
                ) : (
                  <Circle className="size-3.5 shrink-0 text-fg-subtle" />
                )}
                <span className={task.done ? "text-fg-subtle line-through" : "text-foreground"}>{task.title}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default function PortalCaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <PortalShell active="cases">
      <CaseDetail id={id} />
    </PortalShell>
  );
}
