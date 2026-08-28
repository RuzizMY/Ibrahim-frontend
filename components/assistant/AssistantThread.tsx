"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, Bot, Loader2, MessageSquare, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
      <div className="flex flex-1 items-center justify-center text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    );
  }

  if (messages.length === 0 && !pending && !pendingUser) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <MessageSquare className="h-8 w-8 text-muted-foreground" />
        <h3 className="text-sm font-medium">Ask about this workspace</h3>
        <p className="max-w-md text-xs text-muted-foreground">
          The assistant runs on the model you registered — nothing leaves your infrastructure when that model is
          self-hosted. It has no platform tools connected yet, so it answers from what you tell it.
        </p>
        {/* a first message that never opened a session lands here, with nothing else
            on screen to carry the reason it failed */}
        {error && <ErrorBanner className="mt-2 max-w-md text-left">{error}</ErrorBanner>}
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-6">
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
          <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-primary align-middle" />
        </Bubble>
      )}
      {pending && !streamingText && !(liveToolCalls && liveToolCalls.length > 0) && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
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
        "flex items-start gap-2 rounded-md border border-destructive/60 bg-destructive/10 p-3 text-xs text-destructive",
        className,
      )}
    >
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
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
          <Badge variant="outline" className="border-amber-500 text-amber-500">
            truncated
          </Badge>
        ) : message.finishReason === "aborted" ? (
          <Badge variant="outline" className="border-amber-500 text-amber-500">
            stopped
          </Badge>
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
          <p className="text-[11px] text-muted-foreground">Answered without reading any live data.</p>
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
          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
          isUser ? "border-border/60 bg-muted" : "border-primary/40 bg-primary/10 text-primary",
        )}
      >
        <Icon className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium">{isUser ? "You" : "Assistant"}</span>
          {timestamp && (
            <span className="text-[11px] text-muted-foreground">
              {new Date(timestamp).toLocaleTimeString()}
            </span>
          )}
          {badge}
        </div>
        {before}
        <p className="whitespace-pre-wrap break-words text-sm text-foreground">{children}</p>
        {after}
        {footer && <p className="text-[11px] text-muted-foreground">{footer}</p>}
      </div>
    </div>
  );
}
