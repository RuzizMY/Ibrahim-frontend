"use client";

import { Loader2 } from "lucide-react";
import type { SaveState } from "@/hooks/api/usePageEditor";
import { StatusDot, type Status } from "@/components/ops";
import { cn } from "@/lib/utils";

const COPY: Record<SaveState, { label: string; tone: Status | null; className: string }> = {
  idle: { label: "", tone: "ok", className: "text-fg-subtle" },
  saving: { label: "Saving…", tone: null, className: "text-fg-subtle" },
  saved: { label: "Saved", tone: "ok", className: "text-fg-subtle" },
  offline: { label: "Offline — retrying", tone: "warn", className: "text-warn" },
  conflict: { label: "Someone else is editing", tone: "warn", className: "text-warn" },
  error: { label: "Could not save", tone: "error", className: "text-error" },
};

export function SaveIndicator({ state, lastSavedAt }: { state: SaveState; lastSavedAt: Date | null }) {
  const copy = COPY[state];
  if (state === "idle" && !lastSavedAt) return null;

  const label =
    state === "idle" && lastSavedAt
      ? `Saved ${lastSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
      : copy.label;

  return (
    <span className={cn("flex items-center gap-1.5 text-[11px] tabular-nums", copy.className)} aria-live="polite">
      {copy.tone ? (
        <StatusDot status={copy.tone} pulse={state === "offline"} />
      ) : (
        <Loader2 className="size-3 animate-spin" />
      )}
      {label}
    </span>
  );
}
