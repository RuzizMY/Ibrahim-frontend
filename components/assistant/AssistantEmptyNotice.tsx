"use client";

import { Bot } from "lucide-react";

/**
 * The two states that are not a conversation: the workspace turned the assistant
 * off, or nobody has picked a model yet. Shared by the page and the N7 drawer so
 * both explain the same thing the same way.
 */
export function AssistantEmptyNotice({
  title,
  body,
  action,
  compact,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
  /** the right-panel drawer has a fraction of the page's room */
  compact?: boolean;
}) {
  return (
    <div className={`flex flex-1 flex-col items-center justify-center gap-3 text-center ${compact ? "p-4" : "p-6"}`}>
      <Bot className={compact ? "h-6 w-6 text-muted-foreground" : "h-8 w-8 text-muted-foreground"} />
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="max-w-md text-xs text-muted-foreground">{body}</p>
      {action}
    </div>
  );
}
