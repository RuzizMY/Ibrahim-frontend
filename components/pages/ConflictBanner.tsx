"use client";

import { useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ops";

/**
 * Shown when a remote edit landed or the autosave gave up after a second stale
 * version. Reloading discards local edits, so it is always the user's call —
 * we never silently replace what they are typing.
 */
export function ConflictBanner({
  variant,
  onReload,
}: {
  variant: "remote-edit" | "conflict";
  onReload: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  const blocking = variant === "conflict";

  return (
    <div role="status" className="flex items-center gap-3 rounded-md bg-warn/12 px-3 py-1.5 text-[13px] text-warn">
      <StatusDot status="warn" />
      <span className="flex-1">
        {blocking
          ? "Autosave paused — this page changed while you were editing. Reload to continue."
          : "Someone else edited this page. Reload to see their changes."}
      </span>
      <Button variant="outline" size="sm" onClick={onReload}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
        Reload
      </Button>
      {!blocking && (
        <Button variant="ghost" size="icon" className="text-warn hover:text-foreground" onClick={() => setDismissed(true)} aria-label="Dismiss">
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}
