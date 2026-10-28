"use client";

// PLAN_10 Phase 1 — case workspace: conversation, timeline, tasks and SLA in one view.
import Link from "next/link";
import { use, useMemo, useRef, useState } from "react";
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
import { Eyebrow, Frame, Meta, Panel, Pill, StatusDot, StatusPill, type Status } from "@/components/ops";
import { cn } from "@/lib/utils";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { CasePriority, CaseStatus } from "@/lib/api/endpoints/support";
import { CASE_PRIORITIES, CASE_STATUSES } from "@/lib/api/endpoints/support";
import {
  useAddSupportCaseMessage,
  useAddSupportCaseTask,
  useDeleteSupportCaseTask,
  useCaseTechnicalLinks,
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
import { TrackerCard } from "@/components/trackers/TrackerCard";
import { CommitTokenText, type CommitSnapshot } from "@/components/support/CommitChip";
import { CommitPickerDialog, type PickedCommit } from "@/components/apps/CommitPicker";
import { commitTargetId, commitToken, hasCommitToken } from "@/lib/support/commit-token";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import {
  CaseStatusBadge,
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
  useWorkspaceSlug,
} from "@/components/support/shared";

/** Timeline dot tone from the free-form event type — colour only where it is state. */
function eventTone(type: string): Status {
  const t = type.toLowerCase();
  if (/breach|fail|error|reject/.test(t)) return "error";
  if (/resolv|closed|done|complet|succe/.test(t)) return "ok";
  if (/risk|reopen|escalat/.test(t)) return "warn";
  if (/workflow|deploy|run/.test(t)) return "deploy";
  return "neutral";
}

/** Label-left / value-right row inside a Panel. */
function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex h-8 items-center justify-between gap-3 text-xs">
      <span className="text-fg-subtle">{label}</span>
      <span className="min-w-0 truncate text-foreground">{children}</span>
    </div>
  );
}

export default function SupportCaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const activeWorkspaceId = useAuthStore((s) => s.activeWorkspaceId);

  const caseQuery = useSupportCase(id);
  const messagesQuery = useSupportCaseMessages(id);
  const timelineQuery = useSupportCaseTimeline(id);
  const tasksQuery = useSupportCaseTasks(id);
  const members = useMembers(activeWorkspaceId ?? "");
  const names = useMemberNames();
  const slug = useWorkspaceSlug();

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

  // Commit references. The picker is opened from a "/" in either textarea, and
  // remembers which one and where the caret was, so the token lands where it was
  // typed rather than at the end.
  const draftBox = useRef<HTMLTextAreaElement>(null);
  const resolutionBox = useRef<HTMLTextAreaElement>(null);
  const [picker, setPicker] = useState<null | { field: "draft" | "resolution"; caret: number }>(null);
  /** snapshots for tokens just inserted, before the server's link row lands */
  const [draftCommits, setDraftCommits] = useState<Map<string, CommitSnapshot>>(new Map());

  const c = caseQuery.data;
  const customerQuery = useSupportCustomer(c?.customerId ?? "");
  // the browser SDK stamps applicationId on the case; without this the link back
  // to the application that produced the report was written and never read
  const applicationQuery = useApplication(c?.applicationId ?? "");
  const channelsQuery = useSupportChannels();
  const conversationsQuery = useSupportCaseConversations(id);
  // same query key CaseTechnicalPanel already uses, so this is deduped, not a
  // second request — it is where a rendered commit chip gets its facts
  const technicalLinks = useCaseTechnicalLinks(id);

  const commitSnapshots = useMemo(() => {
    const map = new Map<string, CommitSnapshot>(draftCommits);
    for (const link of technicalLinks.data?.items ?? []) {
      // the server's snapshot wins: it is the one that was actually read
      if (link.targetType === "commit") map.set(link.targetId, link.data as CommitSnapshot);
    }
    return map;
  }, [technicalLinks.data, draftCommits]);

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

  /**
   * "/" opens the commit picker, but only at a word boundary — otherwise `and/or`,
   * `src/app` and `https://` stop being typeable in a support note.
   */
  const commitTrigger =
    (field: "draft" | "resolution") => (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== "/") return;
      if (field === "draft" && draftDirection !== "internal") return;
      const el = e.currentTarget;
      const caret = el.selectionStart ?? el.value.length;
      const before = caret === 0 ? undefined : el.value[caret - 1];
      if (before !== undefined && !/\s/.test(before)) return;
      e.preventDefault();
      setPicker({ field, caret });
    };

  const insertCommit = (commit: PickedCommit) => {
    if (!picker) return;
    const token = commitToken(commit.projectId, commit.sha);
    setDraftCommits((prev) =>
      new Map(prev).set(commitTargetId(commit.projectId, commit.sha), {
        shortSha: commit.shortSha,
        message: commit.message,
        repo: commit.repo,
        branch: commit.branch,
        author: commit.author,
        at: commit.date,
        url: commit.url,
        runStatus: commit.runStatus,
      }),
    );

    const isDraft = picker.field === "draft";
    const current = isDraft ? draft : (resolution ?? c?.resolutionSummary ?? "");
    const at = Math.min(picker.caret, current.length);
    const next = `${current.slice(0, at)}${token} ${current.slice(at)}`;
    if (isDraft) setDraft(next);
    else setResolution(next);
    setPicker(null);

    // put the caret back where the reader left it, past what was inserted
    const box = isDraft ? draftBox.current : resolutionBox.current;
    requestAnimationFrame(() => {
      box?.focus();
      const pos = at + token.length + 1;
      box?.setSelectionRange(pos, pos);
    });
  };

  const draftHasCommit = hasCommitToken(draft);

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
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <QueryState
        isLoading={caseQuery.isLoading}
        isError={caseQuery.isError}
        error={caseQuery.error}
        onRetry={() => caseQuery.refetch()}
      >
        {c && (
          <>
            <div className="space-y-2 pb-3">
              <Link
                href="/support/inbox"
                className="inline-flex items-center gap-1 text-xs text-fg-subtle transition-colors hover:text-foreground"
              >
                <ArrowLeft className="size-3.5" />
                Inbox
              </Link>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                  <Eyebrow>
                    support · <span className="tabular-nums">{c.key}</span>
                  </Eyebrow>
                  <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">{c.title}</h1>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <CaseStatusBadge status={c.status} />
                    <Pill className="h-5 px-2 py-0 text-[11px]">{TYPE_LABEL[c.type]}</Pill>
                    <SeverityBadge severity={c.severity} />
                    <SlaBadge state={c.sla.firstResponse} />
                    <SlaBadge state={c.sla.resolution} />
                    <Meta
                      parts={[
                        `opened ${timeAgo(c.createdAt)} via ${c.channel}`,
                        c.createdBy ? `by ${names.get(c.createdBy) ?? "member"}` : null,
                      ]}
                    />
                  </div>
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

            <div className="grid gap-3 lg:grid-cols-3">
              {/* left column — conversation + timeline */}
              <div className="min-w-0 space-y-3 lg:col-span-2">
                <Frame
                  crumbs={[slug, "support", c.key, "conversation"]}
                  right={
                    <Meta
                      parts={[
                        messagesQuery.data ? `${messagesQuery.data.items.length} messages` : null,
                        "oldest first",
                      ]}
                    />
                  }
                >
                {c.description && (
                  <Panel title="Description">
                    <p className="whitespace-pre-wrap break-words text-[13px] text-muted-foreground">{c.description}</p>
                  </Panel>
                )}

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
                      <div className="space-y-2">
                        {/* inbound on elev-2, our replies one step up on elev-3 and
                            indented, internal notes dashed with a warn chip — surface
                            and a chip carry the difference, never a coloured card */}
                        {(messagesQuery.data?.items ?? []).map((m) => (
                          <div
                            key={m.id}
                            className={cn(
                              "rounded-lg border p-3",
                              m.direction === "internal"
                                ? "border-dashed border-border-strong bg-elev-2"
                                : m.direction === "inbound"
                                  ? "mr-8 border-border bg-elev-2"
                                  : "ml-8 border-border bg-elev-3",
                            )}
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-foreground">
                                <span className="truncate">{m.authorName || m.authorType}</span>
                                {m.direction === "internal" && <StatusPill status="warn">internal note</StatusPill>}
                                {m.channel !== "manual" && <ChannelBadge channel={m.channel} />}
                              </span>
                              <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">
                                {timeAgo(m.createdAt)}
                              </span>
                            </div>
                            <CommitTokenText
                              text={m.body}
                              snapshots={commitSnapshots}
                              className="whitespace-pre-wrap break-words text-[13px] text-muted-foreground"
                            />
                          </div>
                        ))}
                      </div>
                    </QueryState>

                    <div className="space-y-2 border-t border-border pt-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center gap-0.5 rounded-md border border-border bg-elev-2 p-0.5">
                          {(
                            [
                              ["internal", "Internal note"],
                              ["outbound", "Reply to customer"],
                            ] as const
                          ).map(([dir, label]) => (
                            <button
                              key={dir}
                              type="button"
                              aria-pressed={draftDirection === dir}
                              onClick={() => setDraftDirection(dir)}
                              className={cn(
                                "rounded px-2.5 py-1 text-xs transition-colors duration-200",
                                draftDirection === dir
                                  ? "bg-elev-3 text-foreground"
                                  : "text-fg-subtle hover:text-foreground",
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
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
                        ref={draftBox}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={commitTrigger("draft")}
                        rows={3}
                        placeholder={
                          draftDirection === "internal"
                            ? "Add an internal note — press / to reference a commit…"
                            : "Write a reply — sending stamps first response for SLA…"
                        }
                      />
                      {draftDirection === "internal" ? (
                        <p className="text-[11px] text-fg-subtle">
                          Press <kbd className="rounded border border-border bg-elev-2 px-1 font-mono">/</kbd> to reference a commit.
                          Customers never see internal notes.
                        </p>
                      ) : (
                        <p className="text-[11px] text-fg-subtle">
                          Commit references are internal-only and cannot be sent to a customer.
                        </p>
                      )}
                      <div className="flex items-center justify-end gap-3">
                        {/* the server refuses this too — said here so it is not a surprise
                            at send time, and never by silently editing what they wrote */}
                        {draftDirection === "outbound" && draftHasCommit && (
                          <span className="text-xs text-error">
                            Remove the commit reference before replying to the customer.
                          </span>
                        )}
                        <Button
                          size="sm"
                          onClick={() => void sendMessage()}
                          disabled={addMessage.isPending || (draftDirection === "outbound" && draftHasCommit)}
                        >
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
                </Frame>

                <EvidenceViewer caseId={id} />

                {/* Phase 6 — correlated logs / traces / deployments / alerts */}
                <CaseTechnicalPanel caseId={id} />

                <Frame
                  crumbs={[slug, "support", c.key, "timeline"]}
                  right={<Clock className="size-3.5 text-fg-subtle" />}
                >
                    <QueryState
                      isLoading={timelineQuery.isLoading}
                      isError={timelineQuery.isError}
                      error={timelineQuery.error}
                      isEmpty={(timelineQuery.data?.items.length ?? 0) === 0}
                      emptyTitle="No events"
                      emptyText="Case activity appears here."
                      onRetry={() => timelineQuery.refetch()}
                    >
                      <ol>
                        {(timelineQuery.data?.items ?? []).map((ev) => (
                          <li key={ev.id} className="group flex gap-3">
                            <div className="flex w-1.5 flex-col items-center">
                              <StatusDot status={eventTone(ev.type)} className="mt-1.5" />
                              <span className="w-px flex-1 bg-border group-last:hidden" />
                            </div>
                            <div className="min-w-0 pb-3 group-last:pb-0">
                              <p className="text-[13px] text-foreground">{ev.message || ev.type}</p>
                              <Meta parts={[ev.actorName || "system", timeAgo(ev.createdAt)]} />
                            </div>
                          </li>
                        ))}
                      </ol>
                    </QueryState>
                </Frame>
              </div>

              {/* right column — details, SLA, tasks */}
              <div className="min-w-0 space-y-3">
                <Panel title="Details">
                  <div className="divide-y divide-border">
                    <DetailRow label="Customer">
                      {c.customerId ? (
                        <Link
                          href={`/support/customers/${c.customerId}`}
                          className="transition-colors hover:text-primary"
                        >
                          {customerQuery.data?.name ?? "view"}
                        </Link>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </DetailRow>
                    {c.applicationId && (
                      <DetailRow label="Application">
                        <Link href={`/apps/${c.applicationId}`} className="transition-colors hover:text-primary">
                          {applicationQuery.data?.name ?? "view"}
                        </Link>
                      </DetailRow>
                    )}
                    <DetailRow label="Priority">
                      <PriorityBadge priority={c.priority} />
                    </DetailRow>
                    <DetailRow label="Severity">
                      <SeverityBadge severity={c.severity} />
                    </DetailRow>
                    <DetailRow label="Channel">
                      <ChannelBadge channel={c.channel} />
                    </DetailRow>
                  </div>
                  {c.tags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {c.tags.map((t) => (
                        <Pill key={t} className="h-5 px-2 py-0 text-[11px]">
                          {t}
                        </Pill>
                      ))}
                    </div>
                  )}
                </Panel>

                <CaseAiPanel caseRow={c} />

                <Panel title="SLA" icon={<Clock />}>
                  <div className="space-y-2">
                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-fg-subtle">First response</span>
                        <div className="flex items-center gap-2">
                          <SlaBadge state={c.sla.firstResponse} />
                          {c.sla.firstResponse === "none" && <span className="text-fg-subtle">—</span>}
                        </div>
                      </div>
                      {c.firstResponseDueAt && (
                        <Meta
                          className="mt-1 block"
                          parts={[
                            `due ${timeAgo(c.firstResponseDueAt)}`,
                            c.firstResponseAt ? `responded ${timeAgo(c.firstResponseAt)}` : null,
                          ]}
                        />
                      )}
                    </div>
                    <div className="border-t border-border pt-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-fg-subtle">Resolution</span>
                        <div className="flex items-center gap-2">
                          <SlaBadge state={c.sla.resolution} />
                          {c.sla.resolution === "none" && <span className="text-fg-subtle">—</span>}
                        </div>
                      </div>
                      {c.resolutionDueAt && (
                        <Meta
                          className="mt-1 block"
                          parts={[
                            `due ${timeAgo(c.resolutionDueAt)}`,
                            c.resolvedAt ? `resolved ${timeAgo(c.resolvedAt)}` : null,
                          ]}
                        />
                      )}
                    </div>
                  </div>
                </Panel>

                {/* TRACKER_SYNC.md — tracker records (Jira issues, Notion rows, ClickUp tasks) opened from or linked to this case */}
                <TrackerCard caseId={id} caseTitle={c.title} />

                {/* Phase 5 — workflow runs on this case + run-by-hand */}
                <CaseAutomationPanel caseId={id} />

                <Panel
                  title="Tasks"
                  icon={<ListChecks />}
                  meta={
                    tasksQuery.data
                      ? `${tasksQuery.data.items.filter((t) => t.status === "done").length} / ${tasksQuery.data.items.length} done`
                      : undefined
                  }
                >
                  <div className="space-y-3">
                    <div className="-mx-1">
                      {(tasksQuery.data?.items ?? []).map((t) => (
                        <div
                          key={t.id}
                          className="group flex items-center gap-2 rounded-md px-1 py-1.5 transition-colors hover:bg-elev-3"
                        >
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
                              <CheckCircle2 className="size-3.5 text-ok" />
                            ) : (
                              <Circle className="size-3.5 text-fg-subtle" />
                            )}
                          </button>
                          <span
                            className={`flex-1 text-xs ${
                              t.status === "done" ? "text-fg-subtle line-through" : "text-foreground"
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
                            <Trash2 className="size-3.5 text-fg-subtle hover:text-error" />
                          </button>
                        </div>
                      ))}
                      {(tasksQuery.data?.items.length ?? 0) === 0 && (
                        <p className="px-1 text-[13px] text-muted-foreground">No tasks yet.</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        className="h-8 text-[13px]"
                        placeholder="Add a task…"
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && void createTask()}
                      />
                      <Button size="sm" variant="outline" onClick={() => void createTask()}>
                        <Plus className="size-4" />
                      </Button>
                    </div>
                  </div>
                </Panel>

                <Panel title="Resolution">
                  <div className="space-y-2">
                    <Textarea
                      ref={resolutionBox}
                      rows={3}
                      placeholder="What fixed it? Press / to reference a commit."
                      value={resolution ?? c.resolutionSummary}
                      onChange={(e) => setResolution(e.target.value)}
                      onKeyDown={commitTrigger("resolution")}
                    />
                    {/* a raw token in an editable textarea is unavoidable, so the
                        rendered counterpart sits right beneath it */}
                    {hasCommitToken(resolution ?? c.resolutionSummary) && (
                      <CommitTokenText
                        text={resolution ?? c.resolutionSummary}
                        snapshots={commitSnapshots}
                        className="whitespace-pre-wrap rounded-md border border-border bg-card p-2 text-xs text-muted-foreground"
                      />
                    )}
                    <p className="text-[11px] text-fg-subtle">
                      Commit references are stripped from what the customer sees in the portal.
                    </p>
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
                          className="cta"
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
                  </div>
                </Panel>
              </div>
            </div>

            {/* the case's own application is the natural first answer to "which app" */}
            <CommitPickerDialog
              open={picker !== null}
              onOpenChange={(open) => !open && setPicker(null)}
              onPick={insertCommit}
              defaultApplicationId={c.applicationId}
            />
          </>
        )}
      </QueryState>
    </div>
  );
}
