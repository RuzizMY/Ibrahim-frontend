"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, Bot, Loader2, MessageSquare, User } from "lucide-react";
import { EmptyState, StatusPill } from "@/components/ops";
import { AssistantCitationList } from "./AssistantCitationList";
import { AssistantToolTimeline } from "./AssistantToolTimeline";
import type { LiveToolCall } from "@/hooks/api/useAssistant";
import type { AssistantMessage } from "@/lib/api/endpoints/assistant";
import { cn } from "@/lib/utils";

/**
 * The conversation, with the evidence attached: the tools an answer ran, and links
 * back to what they read. An answer with neither is labelled as unsourced rather
 * than dressed up as a report.
 */
export function AssistantThread({
  messages,
  isLoading,
  pending,
  error,
  streamingText,
  pendingUser,
  liveToolCalls,
}: {
  messages: AssistantMessage[];
  isLoading: boolean;
  /** the user's turn is in flight — the model has not answered yet */
  pending: boolean;
  error?: string | null;
  /** tokens of the in-flight reply (N2), rendered before any row exists */
  streamingText?: string;
  /** local echo of the question while its stored row is still being fetched */
  pendingUser?: string | null;
  /** tools running right now (N3), before the stored rows arrive */
  liveToolCalls?: LiveToolCall[];
}) {
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pending, streamingText, liveToolCalls?.length]);

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center text-fg-subtle">
        <Loader2 className="size-4 animate-spin" />
      </div>
    );
  }

  if (messages.length === 0 && !pending && !pendingUser) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6">
        <EmptyState
          icon={<MessageSquare />}
          title="Ask about this workspace"
          description="The assistant runs on the model you registered — nothing leaves your infrastructure when that model is self-hosted. It has no platform tools connected yet, so it answers from what you tell it."
          // a first message that never opened a session lands here, with nothing else
          // on screen to carry the reason it failed
          action={error ? <ErrorBanner className="max-w-md text-left">{error}</ErrorBanner> : undefined}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
      {messages.map((message) => (
        <MessageRow key={message.id} message={message} />
      ))}
      {/* local echo while the turn runs; the stored rows arrive when it ends */}
      {pendingUser && <Bubble role="user">{pendingUser}</Bubble>}
      {liveToolCalls && liveToolCalls.length > 0 && (
        <div className="pl-10">
          <AssistantToolTimeline calls={liveToolCalls} />
        </div>
      )}
      {streamingText && (
        <Bubble role="assistant">
          {streamingText}
          <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-fg-subtle align-middle" />
        </Bubble>
      )}
      {pending && !streamingText && !(liveToolCalls && liveToolCalls.length > 0) && (
        <div className="flex items-center gap-2 pl-10 text-xs text-fg-subtle">
          <Loader2 className="size-3.5 animate-spin" />
          Thinking — a local model can take a while on the first token.
        </div>
      )}
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <div ref={bottom} />
    </div>
  );
}

function ErrorBanner({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-md bg-error/12 px-3 py-2 text-xs text-error",
        className,
      )}
    >
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

function MessageRow({ message }: { message: AssistantMessage }) {
  const isUser = message.role === "user";
  return (
    <Bubble
      role={isUser ? "user" : "assistant"}
      timestamp={message.createdAt}
      badge={
        message.finishReason === "length" ? (
          <StatusPill status="warn">truncated</StatusPill>
        ) : message.finishReason === "aborted" ? (
          <StatusPill status="warn">stopped</StatusPill>
        ) : null
      }
      footer={
        !isUser && (message.tokensIn != null || message.tokensOut != null)
          ? `${message.tokensIn ?? 0} in · ${message.tokensOut ?? 0} out`
          : null
      }
      before={!isUser && message.toolCalls.length > 0 ? <AssistantToolTimeline calls={message.toolCalls} /> : null}
      after={
        isUser ? null : message.citations.length > 0 ? (
          <AssistantCitationList citations={message.citations} />
        ) : message.toolCalls.length === 0 ? (
          // PLAN_9 risk register: an answer with no tool call is the model talking
          // from memory, and the UI must not let that pass for evidence
          <p className="text-[11px] text-fg-subtle">Answered without reading any live data.</p>
        ) : null
      }
    >
      {message.content}
    </Bubble>
  );
}

function Bubble({
  role,
  children,
  timestamp,
  badge,
  footer,
  before,
  after,
}: {
  role: "user" | "assistant";
  children: React.ReactNode;
  timestamp?: string;
  badge?: React.ReactNode;
  footer?: string | null;
  /** evidence the answer was built from, above the text */
  before?: React.ReactNode;
  /** citations (or the lack of them), below the text */
  after?: React.ReactNode;
}) {
  const isUser = role === "user";
  const Icon = isUser ? User : Bot;
  return (
    <div className="flex gap-3">
      <div
        className={cn(
          "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border border-border",
          isUser ? "bg-elev-3 text-muted-foreground" : "bg-elev-2 text-fg-subtle",
        )}
      >
        <Icon className="size-3.5" />
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-foreground">{isUser ? "You" : "Assistant"}</span>
          {timestamp && (
            <span className="tabular-nums text-[11px] text-fg-subtle">
              {new Date(timestamp).toLocaleTimeString()}
            </span>
          )}
          {badge}
        </div>
        {before}
        <div
          className={cn(
            "rounded-lg border border-border px-3.5 py-2.5",
            isUser ? "bg-elev-3" : "bg-elev-2",
          )}
        >
          <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-foreground">{children}</p>
        </div>
        {after}
        {footer && <p className="tabular-nums text-[11px] text-fg-subtle">{footer}</p>}
      </div>
    </div>
  );
}
