"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Activity, BookOpen, Bot, Cloud, GitPullRequest, Plus, Settings2, ServerCog, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow, Meta, Pill, StatusDot, StatusPill } from "@/components/ops";
import { DiscoverFrame } from "@/components/query/DiscoverFrame";
import { AssistantActionRequestsPanel, SessionActionRequests } from "./AssistantActionRequests";
import { AssistantEmptyNotice } from "./AssistantEmptyNotice";
import { AssistantComposer } from "./AssistantComposer";
import { AssistantHealthPanel } from "./AssistantHealthPanel";
import { AssistantKnowledgePanel } from "./AssistantKnowledgePanel";
import { AssistantModeSelect, modeLabel } from "./AssistantModeSelect";
import { AssistantSettingsPanel } from "./AssistantSettingsPanel";
import { AssistantThread } from "./AssistantThread";
import { timeAgo } from "@/components/apps/BuildRuns";
import {
  useAssistantMessages,
  useAssistantSessions,
  useAssistantSettings,
  useAssistantStream,
  useCreateAssistantSession,
  useDeleteAssistantSession,
  useUpdateAssistantSession,
} from "@/hooks/api/useAssistant";
import { useModelProviders, useModels } from "@/hooks/api/useModels";
import { isApiError } from "@/lib/api";
import type { AssistantMode } from "@/lib/api/endpoints/assistant";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * PLAN_9 N1/N2 — sessions on the left, one streamed conversation on the right.
 *
 * Model choice, the hosted-provider gate and the kill switch all live in the
 * settings drawer, because they are workspace facts rather than per-conversation
 * ones. Tool calls and citations land in N3 and slot into this same thread
 * without moving anything.
 */
export function AssistantShell() {
  const [mode, setMode] = useState<AssistantMode>("ops");
  /**
   * PLAN_9 N7 — `?session=<id>` is how the scoped drawer hands its conversation over
   * to the full page. Read once as the initial state: a later navigation inside the
   * page owns the selection, so re-syncing it from the URL would fight the user.
   */
  const initialSession = useSearchParams().get("session");
  const [sessionId, setSessionId] = useState<string | null>(initialSession);
  /**
   * A first message has to open a session before it can be streamed, and that call
   * refuses for reasons the user can act on — no model, a model with no chat API, a
   * hosted model in a self-hosted-only workspace, or too small a role. The composer
   * has already cleared the box by then, so swallowing it looks like the send button
   * doing nothing at all.
   */
  const [createError, setCreateError] = useState<string | null>(null);
  /** bumped to hand the cursor to the composer — see `startDraft` */
  const [composerFocus, setComposerFocus] = useState(0);

  const settings = useAssistantSettings();
  const sessions = useAssistantSessions();
  const messages = useAssistantMessages(sessionId);
  const createSession = useCreateAssistantSession();
  const updateSession = useUpdateAssistantSession();
  const deleteSession = useDeleteAssistantSession();
  const turn = useAssistantStream();
  const models = useModels({ limit: 100 });
  const providers = useModelProviders();
  const { setRightPanel } = useLayoutStore();

  const openSettings = () => setRightPanel("Assistant settings", <AssistantSettingsPanel />);
  // PLAN_9 N4 — what the assistant has read, and whether retrieval is semantic
  const openKnowledge = () => setRightPanel("Assistant knowledge", <AssistantKnowledgePanel />);
  // PLAN_9 N5 — requests, latency and tool failures, from the platform's own metrics
  const openHealth = () => setRightPanel("Assistant health", <AssistantHealthPanel />);
  // PLAN_9 N6 — the approval queue; a proposal is inert until someone decides
  const openApprovals = () => setRightPanel("Proposed changes", <AssistantActionRequestsPanel />);

  const active = sessions.data?.items.find((s) => s.id === sessionId) ?? null;

  /** The model that will actually answer, and whether it leaves your infrastructure. */
  const activeModel = useMemo(() => {
    const id = active?.modelId ?? settings.data?.defaultModelId;
    const model = models.data?.items.find((m) => m.id === id);
    if (!model || model.source.kind !== "provider") return null;
    const provider = model.source.provider;
    return { model, meta: providers.data?.items.find((p) => p.kind === provider) ?? null };
  }, [active?.modelId, settings.data?.defaultModelId, models.data, providers.data]);

  const disabled = isApiError(sessions.error) && sessions.error.code === "assistant_disabled";
  const noModel = !settings.isLoading && !settings.data?.defaultModelId;
  const busy = turn.isStreaming || createSession.isPending;

  const handleSend = async (content: string) => {
    setCreateError(null);
    let id = sessionId;
    if (!id) {
      try {
        const created = await createSession.mutateAsync({ mode });
        id = created.id;
        setSessionId(id);
      } catch (err) {
        setCreateError(
          isApiError(err) ? err.message : "Could not start a conversation — the assistant did not respond.",
        );
        return;
      }
    }
    await turn.send(id, content);
  };

  /**
   * A conversation only exists once it has been asked something — the first message
   * is what creates the row, and what names it. Until then "new conversation" is a
   * draft: shown in the list so the button visibly does something, and bumped here
   * so the composer takes the cursor.
   */
  const startDraft = () => {
    setSessionId(null);
    setCreateError(null);
    setComposerFocus((n) => n + 1);
  };

  const handleMode = (next: AssistantMode) => {
    setMode(next);
    if (active) updateSession.mutate({ id: active.id, body: { mode: next } });
  };

  return (
    <div className="flex h-[calc(100vh-3.5rem)] min-h-0 flex-col overflow-hidden">
      {/* page header */}
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-4 pt-4">
        <div className="min-w-0">
          <Eyebrow>ai · assistant</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Assistant</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Ask about this workspace — answers cite the live data they read, and writes wait for approval.
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" title="Proposed changes" onClick={openApprovals}>
            <GitPullRequest className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" title="Assistant health" onClick={openHealth}>
            <Activity className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" title="Assistant knowledge" onClick={openKnowledge}>
            <BookOpen className="size-4" />
          </Button>
          <Button variant="ghost" size="icon" title="Assistant settings" onClick={openSettings}>
            <Settings2 className="size-4" />
          </Button>
        </div>
      </div>

      <DiscoverFrame
        crumbs={["assistant", active?.title || "New conversation"]}
        right={
          <>
            {/* N7: a conversation started from a page keeps its subject here, so the
                narrower tool set it answers under is visible rather than mysterious */}
            {active?.scope && active.scope.kind !== "global" && (
              <Pill className="h-5 max-w-48 truncate py-0 text-[11px]">{active.scope.label ?? active.scope.kind}</Pill>
            )}
            {activeModel && (
              <StatusPill
                status={activeModel.meta?.selfHosted ? "ok" : "warn"}
                className="max-w-56 gap-1"
                title={activeModel.model.source.kind === "provider" ? activeModel.model.source.modelId : ""}
              >
                {activeModel.meta?.selfHosted ? <ServerCog className="size-3" /> : <Cloud className="size-3" />}
                <span className="truncate">{activeModel.model.name}</span>
              </StatusPill>
            )}
          </>
        }
      >
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* sessions */}
          <aside className="flex max-h-40 w-full shrink-0 flex-col border-b border-r border-border md:max-h-none md:w-64 md:border-b-0">
            <div className="flex h-10 items-center justify-between border-b border-border px-3">
              <span className="text-xs font-medium text-foreground">Conversations</span>
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                title="New conversation"
                onClick={startDraft}
                disabled={disabled}
              >
                <Plus className="size-4" />
              </Button>
            </div>
            <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
              {/* the draft, holding the selected slot until the first message saves it */}
              {!disabled && sessionId === null && (
                <button
                  type="button"
                  className="flex h-[52px] w-full items-center gap-2.5 rounded-md border border-dashed border-border-strong bg-elev-3 px-2 text-left"
                  onClick={() => setComposerFocus((n) => n + 1)}
                >
                  <StatusDot status="info" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-foreground">New conversation</p>
                    <p className="truncate text-[11px] text-fg-subtle">
                      {modeLabel(mode)} · saved when you send the first message
                    </p>
                  </div>
                </button>
              )}
              {(sessions.data?.items ?? []).map((session) => {
                const selected = session.id === sessionId;
                return (
                  <div
                    key={session.id}
                    className={cn(
                      "group flex h-[52px] items-center gap-2 rounded-md px-2 transition-colors duration-200",
                      selected ? "bg-elev-3" : "hover:bg-elev-3",
                    )}
                  >
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => {
                        setSessionId(session.id);
                        setMode(session.mode);
                        setCreateError(null);
                      }}
                    >
                      <p
                        className={cn(
                          "truncate text-xs font-medium",
                          selected ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {session.title || "New conversation"}
                      </p>
                      <Meta parts={[modeLabel(session.mode), timeAgo(session.updatedAt)]} className="block truncate" />
                    </button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-6 opacity-100 md:opacity-0 md:group-hover:opacity-100"
                      title="Delete conversation"
                      onClick={() => {
                        deleteSession.mutate(session.id);
                        if (session.id === sessionId) setSessionId(null);
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                );
              })}
              {/* no "nothing here yet" line: the draft row above is always the answer to it */}
            </div>
          </aside>

          {/* conversation */}
          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
              <div className="flex min-w-0 items-center gap-2">
                <Bot className="size-4 shrink-0 text-fg-subtle" />
                <span className="truncate text-xs font-medium text-foreground">{active?.title || "New conversation"}</span>
              </div>
              <AssistantModeSelect value={mode} onChange={handleMode} disabled={disabled} />
            </div>

            {disabled ? (
              <AssistantEmptyNotice
                title="The assistant is turned off for this workspace"
                body="An admin disabled it. Its health numbers are still readable, and it can be turned back on in settings."
                action={
                  <div className="flex gap-2">
                    <Button onClick={openSettings}>Open settings</Button>
                    <Button variant="outline" onClick={openHealth}>
                      View health
                    </Button>
                  </div>
                }
              />
            ) : noModel ? (
              <AssistantEmptyNotice
                title="Pick a model to talk to"
                body="The assistant runs on a model from your registry — an Ollama or OpenAI-compatible endpoint keeps every prompt on your own infrastructure."
                action={
                  <Button className="cta" onClick={openSettings}>
                    Choose a model
                  </Button>
                }
              />
            ) : (
              <>
                <AssistantThread
                  messages={messages.data?.items ?? []}
                  isLoading={!!sessionId && messages.isLoading}
                  pending={busy}
                  error={createError ?? turn.error}
                  streamingText={turn.text}
                  pendingUser={turn.pendingUser}
                  liveToolCalls={turn.toolCalls}
                />
                {/* N6: what the turn proposed, waiting on a human, above the composer */}
                <SessionActionRequests sessionId={sessionId} />
                <AssistantComposer
                  onSend={(content) => void handleSend(content)}
                  onStop={turn.stop}
                  pending={busy}
                  focusSignal={composerFocus}
                  notice={
                    activeModel && activeModel.meta && !activeModel.meta.selfHosted
                      ? `This conversation is sent to ${activeModel.meta.label}, a hosted provider.`
                      : null
                  }
                />
              </>
            )}
          </section>
        </div>
      </DiscoverFrame>
    </div>
  );
}
