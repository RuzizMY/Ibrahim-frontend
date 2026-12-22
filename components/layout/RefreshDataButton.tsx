"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Topbar refresh: re-fetches the data on screen, not the page. Only ACTIVE
 * queries (mounted by something on screen) run; everything else is marked stale
 * and refetches when its page next mounts. Data already shown stays while the
 * new answer arrives, so filters, drawers, scroll and half-typed forms survive.
 *
 * Shift+R does the same outside a text field. ⌘R stays the browser's reload.
 */
export function RefreshDataButton() {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const busyRef = useRef(false);

  const refresh = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFailed(false);
    const started = Date.now();
    try {
      // Marks every query stale and refetches the active ones in one call.
      await client.invalidateQueries({ refetchType: "active" });
    } finally {
      const errored = client
        .getQueryCache()
        .findAll({ type: "active" })
        .some((q) => q.state.status === "error" && q.state.errorUpdatedAt >= started);
      setFailed(errored);
      busyRef.current = false;
      setBusy(false);
    }
  }, [client]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "r") return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || el.closest("input, textarea, select, [contenteditable], .monaco-editor"))) return;
      e.preventDefault();
      void refresh();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [refresh]);

  const label = busy
    ? "Refreshing data…"
    : failed
      ? "Some data could not refresh — click to try again (Shift+R)"
      : "Refresh data (Shift+R)";

  return (
    <Button
      variant="ghost"
      size="icon"
      title={label}
      aria-label={label}
      aria-busy={busy}
      disabled={busy}
      onClick={() => void refresh()}
      className={cn(
        "relative h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-100",
        failed && "text-warn",
      )}
    >
      <RotateCw className={cn("size-4", busy && "animate-spin")} />
      {failed && !busy && <span aria-hidden className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-warn" />}
    </Button>
  );
}
