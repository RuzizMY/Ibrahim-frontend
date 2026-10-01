"use client";

// TRACKER_SYNC.md — small pieces every tracker surface shares: the provider mark,
// the status tone, and the chip a linked record renders as.
import { Ticket } from "lucide-react";
import { StatusPill, type Status } from "@/components/ops";
import type { TrackerKind, TrackerStatusCategory } from "@/lib/api/endpoints/trackers";
import { cn } from "@/lib/utils";

/** No brand glyphs in the kit (Lucide only) — the mark is the same icon the settings tab uses. */
export function TrackerMark({ provider, className }: { provider: TrackerKind; className?: string }) {
  void provider;
  return <Ticket className={cn("size-3.5 shrink-0 text-fg-subtle", className)} aria-hidden />;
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
