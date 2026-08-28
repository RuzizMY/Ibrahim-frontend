"use client";

import { useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";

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
    <div className="flex items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
      <span className="flex-1 text-amber-500">
        {blocking
          ? "Autosave paused — this page changed while you were editing. Reload to continue."
          : "Someone else edited this page. Reload to see their changes."}
      </span>
      <Button variant="outline" size="sm" onClick={onReload}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
        Reload
      </Button>
      {!blocking && (
        <Button variant="ghost" size="icon" onClick={() => setDismissed(true)} aria-label="Dismiss">
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}
