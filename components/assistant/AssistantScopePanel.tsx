"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Bot, ExternalLink, Plus, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Meta } from "@/components/ops";
import { AssistantComposer } from "./AssistantComposer";
import { AssistantEmptyNotice } from "./AssistantEmptyNotice";
import { AssistantThread } from "./AssistantThread";
import { SessionActionRequests } from "./AssistantActionRequests";
import {
  useAssistantMessages,
  useAssistantScopes,
  useAssistantSettings,
  useAssistantStream,
  useCreateAssistantSession,
  useScopedAssistantSessions,
} from "@/hooks/api/useAssistant";
import { isApiError } from "@/lib/api";
import type { AssistantScope, AssistantScopeKind } from "@/lib/api/endpoints/assistant";
import { useLayoutStore } from "@/lib/store";

/**
 * PLAN_9 N7 — the assistant, in the right panel, pointed at one thing.
 *
 * This is not a second assistant. It is the same sessions, the same streamed turn,
 * the same tools and the same audit trail as `/assistant`; the only difference is
 * that its session carries a `scope`, which the server reads to narrow the tool
 * set, retrieve for the subject as well as the question, and read that subject's
 * live state before the model answers.
 *
 * Two consequences worth stating, because they are what make the drawer usable:
 * reopening it on the same subject continues the conversation it already had
 * (the session list is queried by scope), and the same thread is waiting on
 * `/assistant` afterwards — there is nowhere for a scoped conversation to hide.
 */

/** Openers per scope: the question a person actually arrives with, not a menu. */
const SUGGESTIONS: Record<AssistantScopeKind, string[]> = {
  global: ["What is unhealthy right now?"],
  application: ["Why did the last deploy fail?", "Summarize this application's health"],
  cluster: ["What is unhealthy in this cluster?", "Why are pods not starting?"],
  alert: ["Why is this alert firing?", "What should I do about it?"],
  service: ["Is this service healthy?", "What changed when the error rate rose?"],
  model: ["How is this model performing?", "Is it safe to promote?"],
  datasource: ["Why is this connector failing?", "What should I check first?"],
  trace: ["Where did the time go in this trace?", "What failed here?"],
  log: ["Summarize what these logs are saying", "What is the most common error?"],
  workflow: ["What does this workflow do?", "Why did the last run fail?"],
  node: ["Why is this host down?", "What is using this machine?", "What happened on it in the last 24 hours?"],
  cloudflare_zone: [
    "Where does this domain point?",
    "Is the firewall blocking real users?",
    "How much traffic is the edge serving?",
  ],
  page: ["Explain what this page is showing"],
  support_case: [
    "Summarize this case and what to do next",
    "What does the technical evidence show?",
    "Have we seen this problem before?",
  ],
  cloud_account: [
    "What is driving this bill?",
    "What changed since last month?",
    "What can we safely turn off?",
  ],
};

export function AssistantScopePanel({
  scope,
  seed,
  icon,
  actions,
  title,
}: {
  scope: AssistantScope;
  seed?: string;
  /**
   * What the header shows. The scope's own `label` is written for the MODEL (it
   * carries the route so the answer knows where the question came from), which is
   * more than a 26rem header should read out.
   */
  title?: string;
  /** replaces the bot mark — the dock puts the product logo here */
  icon?: React.ReactNode;
  /** extra buttons in the header, e.g. the dock's close control */
  actions?: React.ReactNode;
}) {
  // null = "start a fresh one on the next message", which is also the state a
  // subject with no conversation yet is in
  const [override, setOverride] = useState<string | null | undefined>(undefined);

  const settings = useAssistantSettings();
  const scopes = useAssistantScopes();
  const sessions = useScopedAssistantSessions(scope);
  const createSession = useCreateAssistantSession();
  const turn = useAssistantStream();
  const { closeRightPanel } = useLayoutStore();

  const recipe = scopes.data?.items.find((item) => item.kind === scope.kind) ?? null;
  // newest first from the server; the drawer resumes the latest thread about this
  // subject unless the user explicitly asked for a new one
  const latest = sessions.data?.items[0] ?? null;
  const sessionId = override === undefined ? (latest?.id ?? null) : override;
  const messages = useAssistantMessages(sessionId);

  const disabled = isApiError(sessions.error) && sessions.error.code === "assistant_disabled";
  const noModel = !settings.isLoading && !settings.data?.defaultModelId;
  const busy = turn.isStreaming || createSession.isPending;

  const openers = useMemo(() => {
    const base = SUGGESTIONS[scope.kind] ?? [];
    return seed ? [seed, ...base.filter((s) => s !== seed)] : base;
  }, [scope.kind, seed]);

  const send = async (content: string) => {
    let id = sessionId;
    if (!id) {
      const created = await createSession.mutateAsync({ scope, mode: recipe?.mode });
      id = created.id;
      setOverride(id);
    }
    await turn.send(id, content);
  };

  const hasThread = (messages.data?.items.length ?? 0) > 0 || busy || !!turn.pendingUser;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <div className="flex min-w-0 items-center gap-2">
          {icon ?? <Bot className="size-4 shrink-0 text-fg-subtle" />}
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-foreground">{title ?? scope.label ?? recipe?.label ?? scope.kind}</p>
            {/* what this drawer can actually reach, rather than an unqualified "AI" */}
            <Meta
              className="block truncate"
              parts={[
                recipe ? `Scoped to this ${recipe.label}` : "Scoped conversation",
                recipe?.tools.length ? `${recipe.tools.length} tools` : null,
              ]}
            />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            title="New conversation about this subject"
            onClick={() => setOverride(null)}
            disabled={disabled || busy}
          >
            <Plus className="size-3.5" />
          </Button>
          {/* the same session, on the full page — one store, two surfaces */}
          <Link href={sessionId ? `/assistant?session=${sessionId}` : "/assistant"} onClick={closeRightPanel}>
            <Button variant="ghost" size="icon" className="size-7" title="Open in the assistant">
              <ExternalLink className="size-3.5" />
            </Button>
          </Link>
          {actions}
        </div>
      </div>

      {disabled ? (
        <AssistantEmptyNotice
          compact
          title="The assistant is turned off"
          body="An admin disabled it for this workspace. It can be turned back on in the assistant's settings."
        />
      ) : noModel ? (
        <AssistantEmptyNotice
          compact
          title="Pick a model first"
          body="The assistant runs on a model from your registry. Choose one on the assistant page and this drawer starts working everywhere."
          action={
            <Link href="/assistant" onClick={closeRightPanel}>
              <Button size="sm">Open the assistant</Button>
            </Link>
          }
        />
      ) : (
        <>
          {!hasThread && (
            <div className="space-y-3 p-4">
              {recipe?.brief && (
                <p className="text-[11px] text-fg-subtle">
                  This conversation reads the {recipe.label}&apos;s current state before it answers, so you do not
                  have to describe it.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {openers.map((opener) => (
                  <button
                    key={opener}
                    type="button"
                    className="rounded-lg border border-border bg-elev-2 px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors duration-200 hover:border-border-strong hover:bg-elev-3 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                    disabled={busy}
                    onClick={() => void send(opener)}
                  >
                    {opener}
                  </button>
                ))}
              </div>
              {recipe && recipe.tools.length > 0 && (
                <p className="flex items-start gap-1.5 text-[11px] text-fg-subtle">
                  <Wrench className="mt-0.5 size-3 shrink-0" />
                  <span>Can read: {recipe.tools.slice(0, 6).join(", ")}
                    {recipe.tools.length > 6 ? ` +${recipe.tools.length - 6} more` : ""}</span>
                </p>
              )}
            </div>
          )}

          {/* the openers above are this drawer's empty state — the thread's own
              general-purpose one would contradict them */}
          {hasThread ? (
            <AssistantThread
              messages={messages.data?.items ?? []}
              isLoading={!!sessionId && messages.isLoading}
              pending={busy}
              error={turn.error}
              streamingText={turn.text}
              pendingUser={turn.pendingUser}
              liveToolCalls={turn.toolCalls}
            />
          ) : (
            <div className="flex-1" />
          )}
          {/* a proposal made from a drawer is the same pending request everywhere else */}
          <SessionActionRequests sessionId={sessionId} />
          <AssistantComposer
            onSend={(content) => void send(content)}
            onStop={turn.stop}
            pending={busy}
            placeholder={`Ask about this ${recipe?.label ?? "subject"}…`}
          />
        </>
      )}
    </div>
  );
}
