"use client";

// PLAN_10 Phase 1 — case workspace: conversation, timeline, tasks and SLA in one view.
import Link from "next/link";
import { use, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Clock,
  ListChecks,
  MessageSquare,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { CasePriority, CaseStatus } from "@/lib/api/endpoints/support";
import { CASE_PRIORITIES, CASE_STATUSES } from "@/lib/api/endpoints/support";
import {
  useAddSupportCaseMessage,
  useAddSupportCaseTask,
  useDeleteSupportCaseTask,
  useSupportCase,
  useSupportCaseConversations,
  useSupportCaseMessages,
  useSupportCaseTasks,
  useSupportCaseTimeline,
  useSupportChannels,
  useSupportCustomer,
  useUpdateSupportCase,
  useUpdateSupportCaseTask,
} from "@/hooks/api/useSupport";
import { useMembers } from "@/hooks/api/useWorkspaces";
import { useApplication } from "@/hooks/api/useApplications";
import { useAuthStore } from "@/lib/auth-store";
import { EvidenceViewer } from "@/components/support/EvidenceViewer";
import { CaseAiPanel } from "@/components/support/CaseAiPanel";
import { CaseAutomationPanel } from "@/components/support/CaseAutomationPanel";
import { CaseTechnicalPanel } from "@/components/support/CaseTechnicalPanel";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import {
  ChannelBadge,
  CHANNEL_LABEL,
  NONE,
  PriorityBadge,
  SeverityBadge,
  SlaBadge,
  STATUS_LABEL,
  TYPE_LABEL,
  timeAgo,
  useMemberNames,
} from "@/components/support/shared";

export default function SupportCaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const activeWorkspaceId = useAuthStore((s) => s.activeWorkspaceId);

  const caseQuery = useSupportCase(id);
  const messagesQuery = useSupportCaseMessages(id);
  const timelineQuery = useSupportCaseTimeline(id);
  const tasksQuery = useSupportCaseTasks(id);
  const members = useMembers(activeWorkspaceId ?? "");
  const names = useMemberNames();

  const updateCase = useUpdateSupportCase();
  const addMessage = useAddSupportCaseMessage();
  const addTask = useAddSupportCaseTask();
  const updateTask = useUpdateSupportCaseTask();
  const deleteTask = useDeleteSupportCaseTask();

  const [draft, setDraft] = useState("");
  const [draftDirection, setDraftDirection] = useState<"internal" | "outbound">("internal");
  const [taskTitle, setTaskTitle] = useState("");
  const [resolution, setResolution] = useState<string | null>(null);
  // Phase 3 — undefined = auto (the channel of the case's conversation), null = platform only
  const [replyChannelId, setReplyChannelId] = useState<string | null | undefined>(undefined);

  const c = caseQuery.data;
  const customerQuery = useSupportCustomer(c?.customerId ?? "");
  // the browser SDK stamps applicationId on the case; without this the link back
  // to the application that produced the report was written and never read
  const applicationQuery = useApplication(c?.applicationId ?? "");
  const channelsQuery = useSupportChannels();
  const conversationsQuery = useSupportCaseConversations(id);

  const enabledChannels = (channelsQuery.data?.items ?? []).filter((ch) => ch.enabled);
  const autoChannelId =
    (conversationsQuery.data?.items ?? []).find((conv) =>
      enabledChannels.some((ch) => ch.id === conv.channelId),
    )?.channelId ?? null;
  const effectiveChannelId = replyChannelId === undefined ? autoChannelId : replyChannelId;
  const effectiveChannel = enabledChannels.find((ch) => ch.id === effectiveChannelId) ?? null;

  const patch = async (body: Parameters<typeof updateCase.mutateAsync>[0]["body"]) => {
    try {
      await updateCase.mutateAsync({ id, body });
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Update failed");
    }
  };

  const sendMessage = async () => {
    if (!draft.trim()) return;
    try {
      await addMessage.mutateAsync({
        id,
        body: {
          body: draft.trim(),
          direction: draftDirection,
          ...(draftDirection === "outbound" && effectiveChannelId
            ? { channelId: effectiveChannelId }
            : {}),
        },
      });
      setDraft("");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to add message");
    }
  };

  const createTask = async () => {
    if (!taskTitle.trim()) return;
    try {
      await addTask.mutateAsync({ id, body: { title: taskTitle.trim() } });
      setTaskTitle("");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to add task");
    }
  };

  return (
    <div className="p-6 space-y-6">
      <QueryState
        isLoading={caseQuery.isLoading}
        isError={caseQuery.isError}
        error={caseQuery.error}
        onRetry={() => caseQuery.refetch()}
      >
        {c && (
          <>
            <div className="space-y-3">
              <Link
                href="/support/inbox"
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Inbox
              </Link>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm text-muted-foreground">{c.key}</span>
                    <Badge variant="outline" className="border-border/60 text-muted-foreground">
                      {TYPE_LABEL[c.type]}
                    </Badge>
                    <SeverityBadge severity={c.severity} />
                    <SlaBadge state={c.sla.firstResponse} />
                    <SlaBadge state={c.sla.resolution} />
                  </div>
                  <h1 className="mt-1 text-2xl font-bold tracking-tight">{c.title}</h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Opened {timeAgo(c.createdAt)} via {c.channel}
                    {c.createdBy ? ` by ${names.get(c.createdBy) ?? "member"}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ExplainWithAssistant
                    scope={{ kind: "support_case", id: c.id, label: `${c.key} — ${c.title}` }}
                    seed="Summarize this case and what to do next"
                    label="Ask about this case"
                    className="h-9"
                  />
                  <Select
                    value={c.status}
                    onValueChange={(v) => v && v !== c.status && void patch({ status: v as CaseStatus })}
                  >
                    <SelectTrigger className="h-9 w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CASE_STATUSES.map((s) => (
                        <SelectItem key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={c.priority}
                    onValueChange={(v) => v && v !== c.priority && void patch({ priority: v as CasePriority })}
                  >
                    <SelectTrigger className="h-9 w-24">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CASE_PRIORITIES.map((p) => (
                        <SelectItem key={p} value={p}>
                          {p}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={c.assigneeId ?? NONE}
                    onValueChange={(v) =>
                      void patch({ assigneeId: !v || v === NONE ? null : v })
                    }
                  >
                    <SelectTrigger className="h-9 w-44">
                      <SelectValue placeholder="Unassigned" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Unassigned</SelectItem>
                      {(members.data?.items ?? []).map((m) => (
                        <SelectItem key={m.userId} value={m.userId}>
                          {m.name || m.email}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              {/* left column — conversation + timeline */}
              <div className="space-y-6 lg:col-span-2">
                {c.description && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">Description</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                        {c.description}
                      </p>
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
                    <QueryState
                      isLoading={messagesQuery.isLoading}
                      isError={messagesQuery.isError}
                      error={messagesQuery.error}
                      isEmpty={(messagesQuery.data?.items.length ?? 0) === 0}
                      emptyIcon={MessageSquare}
                      emptyTitle="No messages yet"
                      emptyText="Replies and internal notes appear here."
                      onRetry={() => messagesQuery.refetch()}
                    >
                      <div className="space-y-3">
                        {(messagesQuery.data?.items ?? []).map((m) => (
                          <div
                            key={m.id}
                            className={`rounded-lg border p-3 ${
                              m.direction === "internal"
                                ? "border-amber-500/30 bg-amber-500/5"
                                : m.direction === "inbound"
                                  ? "border-border/60 bg-muted/40"
                                  : "border-primary/30 bg-primary/5"
                            }`}
                          >
                            <div className="mb-1 flex items-center justify-between gap-2">
                              <span className="flex items-center gap-2 text-xs font-medium">
                                {m.authorName || m.authorType}
                                {m.direction === "internal" && (
                                  <span className="text-amber-500">internal note</span>
                                )}
                                {m.channel !== "manual" && <ChannelBadge channel={m.channel} />}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {timeAgo(m.createdAt)}
                              </span>
                            </div>
                            <p className="whitespace-pre-wrap text-sm">{m.body}</p>
                          </div>
                        ))}
                      </div>
                    </QueryState>

                    <div className="space-y-2 border-t border-border/60 pt-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant={draftDirection === "internal" ? "default" : "outline"}
                          onClick={() => setDraftDirection("internal")}
                        >
                          Internal note
                        </Button>
                        <Button
                          size="sm"
                          variant={draftDirection === "outbound" ? "default" : "outline"}
                          onClick={() => setDraftDirection("outbound")}
                        >
                          Reply to customer
                        </Button>
                        {draftDirection === "outbound" && enabledChannels.length > 0 && (
                          <Select
                            value={effectiveChannelId ?? NONE}
                            onValueChange={(v) => setReplyChannelId(!v || v === NONE ? null : v)}
                          >
                            <SelectTrigger className="h-8 w-48">
                              <SelectValue placeholder="Platform only" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NONE}>Platform only</SelectItem>
                              {enabledChannels.map((ch) => (
                                <SelectItem key={ch.id} value={ch.id}>
                                  {ch.name} · {CHANNEL_LABEL[ch.kind] ?? ch.kind}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                      <Textarea
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        rows={3}
                        placeholder={
                          draftDirection === "internal"
                            ? "Add an internal note (customers never see this)…"
                            : "Write a reply — sending stamps first response for SLA…"
                        }
                      />
                      <div className="flex justify-end">
                        <Button size="sm" onClick={() => void sendMessage()} disabled={addMessage.isPending}>
                          {addMessage.isPending
                            ? "Sending…"
                            : draftDirection === "internal"
                              ? "Add note"
                              : effectiveChannel
                                ? `Send via ${CHANNEL_LABEL[effectiveChannel.kind] ?? effectiveChannel.kind}`
                                : "Send reply"}
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <EvidenceViewer caseId={id} />

                {/* Phase 6 — correlated logs / traces / deployments / alerts */}
                <CaseTechnicalPanel caseId={id} />

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <Clock className="h-4 w-4" />
                      Timeline
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <QueryState
                      isLoading={timelineQuery.isLoading}
                      isError={timelineQuery.isError}
                      error={timelineQuery.error}
                      isEmpty={(timelineQuery.data?.items.length ?? 0) === 0}
                      emptyTitle="No events"
                      emptyText="Case activity appears here."
                      onRetry={() => timelineQuery.refetch()}
                    >
                      <div className="space-y-0">
                        {(timelineQuery.data?.items ?? []).map((ev) => (
                          <div key={ev.id} className="flex gap-3 pb-4 last:pb-0">
                            <div className="flex flex-col items-center">
                              <span className="mt-1 h-2 w-2 rounded-full bg-primary" />
                              <span className="w-px flex-1 bg-border/60" />
                            </div>
                            <div className="min-w-0 pb-1">
                              <p className="text-sm">{ev.message || ev.type}</p>
                              <p className="text-xs text-muted-foreground">
                                {ev.actorName || "system"} · {timeAgo(ev.createdAt)}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </QueryState>
                  </CardContent>
                </Card>
              </div>

              {/* right column — details, SLA, tasks */}
              <div className="space-y-6">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Details</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Customer</span>
                      {c.customerId ? (
                        <Link
                          href={`/support/customers/${c.customerId}`}
                          className="font-medium hover:text-primary"
                        >
                          {customerQuery.data?.name ?? "view"}
                        </Link>
                      ) : (
                        <span>—</span>
                      )}
                    </div>
                    {c.applicationId && (
                      <div className="flex justify-between gap-3">
                        <span className="text-muted-foreground">Application</span>
                        <Link
                          href={`/apps/${c.applicationId}`}
                          className="truncate font-medium hover:text-primary"
                        >
                          {applicationQuery.data?.name ?? "view"}
                        </Link>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Priority</span>
                      <PriorityBadge priority={c.priority} />
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Severity</span>
                      <SeverityBadge severity={c.severity} />
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Channel</span>
                      <ChannelBadge channel={c.channel} />
                    </div>
                    {c.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {c.tags.map((t) => (
                          <Badge key={t} variant="secondary">
                            {t}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <CaseAiPanel caseRow={c} />

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">SLA</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">First response</span>
                      <div className="flex items-center gap-2">
                        <SlaBadge state={c.sla.firstResponse} />
                        {c.sla.firstResponse === "none" && <span>—</span>}
                      </div>
                    </div>
                    {c.firstResponseDueAt && (
                      <p className="text-xs text-muted-foreground">
                        due {timeAgo(c.firstResponseDueAt)}
                        {c.firstResponseAt ? ` · responded ${timeAgo(c.firstResponseAt)}` : ""}
                      </p>
                    )}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-muted-foreground">Resolution</span>
                      <div className="flex items-center gap-2">
                        <SlaBadge state={c.sla.resolution} />
                        {c.sla.resolution === "none" && <span>—</span>}
                      </div>
                    </div>
                    {c.resolutionDueAt && (
                      <p className="text-xs text-muted-foreground">
                        due {timeAgo(c.resolutionDueAt)}
                        {c.resolvedAt ? ` · resolved ${timeAgo(c.resolvedAt)}` : ""}
                      </p>
                    )}
                  </CardContent>
                </Card>

                {/* Phase 5 — workflow runs on this case + run-by-hand */}
                <CaseAutomationPanel caseId={id} />

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <ListChecks className="h-4 w-4" />
                      Tasks
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-1">
                      {(tasksQuery.data?.items ?? []).map((t) => (
                        <div key={t.id} className="group flex items-center gap-2 py-1">
                          <button
                            onClick={() =>
                              void updateTask
                                .mutateAsync({
                                  taskId: t.id,
                                  body: { status: t.status === "done" ? "open" : "done" },
                                })
                                .catch((err) =>
                                  toast.error(isApiError(err) ? err.message : "Task update failed"),
                                )
                            }
                            className="shrink-0"
                          >
                            {t.status === "done" ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                            ) : (
                              <Circle className="h-4 w-4 text-muted-foreground" />
                            )}
                          </button>
                          <span
                            className={`flex-1 text-sm ${
                              t.status === "done" ? "text-muted-foreground line-through" : ""
                            }`}
                          >
                            {t.title}
                          </span>
                          <button
                            onClick={() =>
                              void deleteTask
                                .mutateAsync(t.id)
                                .catch((err) =>
                                  toast.error(isApiError(err) ? err.message : "Delete failed"),
                                )
                            }
                            className="opacity-0 transition-opacity group-hover:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                          </button>
                        </div>
                      ))}
                      {(tasksQuery.data?.items.length ?? 0) === 0 && (
                        <p className="text-sm text-muted-foreground">No tasks yet.</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        className="h-8 text-sm"
                        placeholder="Add a task…"
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && void createTask()}
                      />
                      <Button size="sm" variant="outline" onClick={() => void createTask()}>
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Resolution</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <Textarea
                      rows={3}
                      placeholder="What fixed it? Recorded on resolve."
                      value={resolution ?? c.resolutionSummary}
                      onChange={(e) => setResolution(e.target.value)}
                    />
                    <div className="flex justify-end gap-2">
                      {resolution !== null && resolution !== c.resolutionSummary && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void patch({ resolutionSummary: resolution })}
                        >
                          Save summary
                        </Button>
                      )}
                      {c.status !== "resolved" && c.status !== "closed" && (
                        <Button
                          size="sm"
                          onClick={() =>
                            void patch({
                              status: "resolved",
                              ...(resolution !== null ? { resolutionSummary: resolution } : {}),
                            })
                          }
                        >
                          Resolve case
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </>
        )}
      </QueryState>
    </div>
  );
}
