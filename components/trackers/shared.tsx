"use client";

// TRACKER_SYNC.md — small pieces every tracker surface shares: the provider mark,
// the status tone, and the chip a linked record renders as.
import { ListChecks, Table2, Ticket } from "lucide-react";
import { StatusPill, type Status } from "@/components/ops";
import type { TrackerKind, TrackerStatusCategory } from "@/lib/api/endpoints/trackers";
import { cn } from "@/lib/utils";

/** No brand glyphs in the kit (Lucide only): a ticket for an issue tracker, a table for a Notion database, a checklist for ClickUp. */
export function TrackerMark({ provider, className }: { provider: TrackerKind; className?: string }) {
  const Icon = provider === "notion" ? Table2 : provider === "clickup" ? ListChecks : Ticket;
  return <Icon className={cn("size-3.5 shrink-0 text-fg-subtle", className)} aria-hidden />;
}

/** What one record is called in each tracker — the words on buttons and toasts. */
export const RECORD_NOUN: Record<TrackerKind, string> = { jira: "issue", notion: "row", clickup: "task" };

/** The noun for a set of connectors: the provider's own word when they agree, "record" when they don't. */
export function recordNoun(providers: TrackerKind[]): string {
  const kinds = new Set(providers);
  return kinds.size === 1 ? RECORD_NOUN[[...kinds][0]] : "record";
}

/** Colour is state: not started is neutral, in flight is info, finished is ok. */
export function trackerTone(category: TrackerStatusCategory | null): Status {
  if (category === "done") return "ok";
  if (category === "in_progress") return "info";
  return "neutral";
}

export function TrackerStatusPill({ status, category }: { status: string | null; category: TrackerStatusCategory | null }) {
  return (
    <StatusPill status={trackerTone(category)} className="max-w-[110px] justify-center truncate">
      {(status ?? "unknown").toLowerCase()}
    </StatusPill>
  );
}
