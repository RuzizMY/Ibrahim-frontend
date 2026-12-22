"use client";

import { Bot } from "lucide-react";
import { EmptyState } from "@/components/ops";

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
    <div className={`flex flex-1 flex-col items-center justify-center ${compact ? "p-2" : "p-6"}`}>
      <EmptyState icon={<Bot />} title={title} description={body} action={action} className={compact ? "px-4 py-8" : undefined} />
    </div>
  );
}
