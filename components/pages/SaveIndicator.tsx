"use client";

import { AlertTriangle, Check, CloudOff, Loader2, TriangleAlert } from "lucide-react";
import type { SaveState } from "@/hooks/api/usePageEditor";
import { cn } from "@/lib/utils";

const COPY: Record<SaveState, { label: string; icon: React.ReactNode; className: string }> = {
  idle: { label: "", icon: null, className: "text-muted-foreground" },
  saving: {
    label: "Saving…",
    icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />,
    className: "text-muted-foreground",
  },
  saved: { label: "Saved", icon: <Check className="h-3.5 w-3.5" />, className: "text-muted-foreground" },
  offline: {
    label: "Offline — retrying",
    icon: <CloudOff className="h-3.5 w-3.5" />,
    className: "text-amber-500",
  },
  conflict: {
    label: "Someone else is editing",
    icon: <TriangleAlert className="h-3.5 w-3.5" />,
    className: "text-amber-500",
  },
  error: {
    label: "Could not save",
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
    className: "text-destructive",
  },
};

export function SaveIndicator({ state, lastSavedAt }: { state: SaveState; lastSavedAt: Date | null }) {
  const copy = COPY[state];
  if (state === "idle" && !lastSavedAt) return null;

  const label =
    state === "idle" && lastSavedAt
      ? `Saved ${lastSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
      : copy.label;

  return (
    <span className={cn("flex items-center gap-1.5 text-xs", copy.className)} aria-live="polite">
      {copy.icon}
      {label}
    </span>
  );
}
