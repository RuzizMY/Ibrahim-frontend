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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { api, isApiError } from "@/lib/api";
import { PortalShell, PortalStatusBadge, usePortal } from "@/components/portal/PortalShell";
import { timeAgo } from "@/components/support/shared";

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
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading…
      </div>
    );
  }
  const c = caseQuery.data;
  if (!c) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">This case is not available.</p>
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
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Your cases
      </Link>

      <div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-sm text-muted-foreground">{c.key}</span>
          <PortalStatusBadge status={c.status} />
        </div>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">{c.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Opened {timeAgo(c.createdAt)}</p>
      </div>

      {c.description && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">What you told us</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">{c.description}</p>
          </CardContent>
        </Card>
      )}

      {c.status === "resolved" && (
        <Card className="border-emerald-500/30 bg-emerald-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Is this resolved?</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {c.resolutionSummary && (
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">{c.resolutionSummary}</p>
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
                  <CheckCircle2 className="h-4 w-4" />
                  <span className="ml-1">Yes, close it</span>
                </Button>
                <Button size="sm" variant="outline" onClick={() => setRejecting(true)}>
                  <ThumbsDown className="h-4 w-4" />
                  <span className="ml-1">No, it is still happening</span>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <MessageSquare className="h-4 w-4" />
            Conversation
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {c.messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">No replies yet — we will be in touch.</p>
          ) : (
            <div className="space-y-3">
              {c.messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg border p-3 ${
                    m.author === "you"
                      ? "border-border/60 bg-muted/40"
                      : "border-primary/30 bg-primary/5"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium">{m.author === "you" ? "You" : brandName}</span>
                    <span className="text-xs text-muted-foreground">{timeAgo(m.createdAt)}</span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm">{m.body}</p>
                </div>
              ))}
            </div>
          )}

          {closed ? (
            <p className="border-t border-border/60 pt-4 text-sm text-muted-foreground">
              This case is closed. Open a new one if the problem comes back.
            </p>
          ) : (
            <div className="space-y-2 border-t border-border/60 pt-4">
              <Textarea
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Add anything that might help…"
              />
              {error && <p className="text-sm text-destructive">{error}</p>}
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={() => draft.trim() && reply.mutate(draft.trim())}
                  disabled={reply.isPending || !draft.trim()}
                >
                  {reply.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send reply"}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {showTasks && c.tasks.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Progress</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {c.tasks.map((task) => (
              <div key={task.id} className="flex items-center gap-2 py-1 text-sm">
                {task.done ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <Circle className="h-4 w-4 text-muted-foreground" />
                )}
                <span className={task.done ? "text-muted-foreground line-through" : ""}>{task.title}</span>
              </div>
            ))}
          </CardContent>
        </Card>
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
