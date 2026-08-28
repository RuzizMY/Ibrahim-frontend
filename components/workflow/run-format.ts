// Shared run/task presentation bits. Lives outside the pages so the list page and
// the run page cannot drift on what "error" or "3.2s" looks like.

export const RUN_STATUS_STYLE: Record<string, string> = {
  success: "border-emerald-500 text-emerald-500",
  running: "border-amber-500 text-amber-500",
  queued: "border-sky-500 text-sky-500",
  error: "border-destructive text-destructive",
  upstream_failed: "border-destructive/60 text-destructive/80",
  skipped: "border-border text-muted-foreground",
  canceled: "border-border text-muted-foreground",
  pending: "border-border text-muted-foreground",
};

/** Fill colour for the last-30-runs strip on the workflow list. */
export const RUN_STRIP_FILL: Record<string, string> = {
  success: "bg-emerald-500",
  error: "bg-destructive",
  running: "bg-amber-500 animate-pulse",
  queued: "bg-sky-500",
  skipped: "bg-muted-foreground/40",
  canceled: "bg-muted-foreground/40",
};

export function formatDuration(ms?: number | null): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}
