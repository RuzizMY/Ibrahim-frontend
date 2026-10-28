import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** The five state tones. Colour in the UI means state and nothing else. */
export type Status = "ok" | "info" | "warn" | "error" | "deploy" | "neutral";

const dotTone: Record<Status, string> = {
  ok: "bg-ok",
  info: "bg-info",
  warn: "bg-warn",
  error: "bg-error",
  deploy: "bg-deploy",
  neutral: "bg-fg-subtle",
};

// ReUI badge tint: 10% fill + 15% hairline in light, 15% + 25% in dark.
const chipTone: Record<Status, string> = {
  ok: "border-ok/15 bg-ok/10 text-ok dark:border-ok/25 dark:bg-ok/15",
  info: "border-info/15 bg-info/10 text-info dark:border-info/25 dark:bg-info/15",
  warn: "border-warn/15 bg-warn/10 text-warn dark:border-warn/25 dark:bg-warn/15",
  error: "border-error/15 bg-error/10 text-error dark:border-error/25 dark:bg-error/15",
  deploy: "border-deploy/15 bg-deploy/10 text-deploy dark:border-deploy/25 dark:bg-deploy/15",
  neutral: "border-border bg-transparent text-muted-foreground dark:bg-input/30",
};

const textTone: Record<Status, string> = {
  ok: "text-ok",
  info: "text-info",
  warn: "text-warn",
  error: "text-error",
  deploy: "text-deploy",
  neutral: "text-fg-subtle",
};

/** 8px state dot. `pulse` for a live indicator. */
export function StatusDot({
  status,
  pulse,
  className,
  ...props
}: ComponentProps<"span"> & { status: Status; pulse?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("size-2 shrink-0 rounded-full", dotTone[status], pulse && "animate-pulse-dot", className)}
      {...props}
    />
  );
}

/**
 * Tinted status chip (a 6px corner, not a pill). Pass a short lowercase word (`healthy`, `firing`) — it
 * renders as written, in the UI face, so status reads as a word, not a stamp. In a list give it a fixed width (`w-[74px] justify-center`)
 * so the column lines up.
 */
export function StatusPill({ status, className, ...props }: ComponentProps<"span"> & { status: Status }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-sm border px-1.5 text-xs font-medium whitespace-nowrap tabular-nums",
        chipTone[status],
        className,
      )}
      {...props}
    />
  );
}

/** Neutral tag — env names, labels, counts. */
export function Pill({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-sm border border-border bg-transparent px-1.5 text-xs font-medium tabular-nums text-muted-foreground dark:bg-input/30",
        className,
      )}
      {...props}
    />
  );
}

/** Pulsing dot + "live" in the status colour. */
export function LiveIndicator({
  status = "ok",
  label = "live",
  className,
}: {
  status?: Status;
  label?: string;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 tabular-nums text-xs", textTone[status], className)}>
      <StatusDot status={status} pulse />
      {label}
    </span>
  );
}

/** Small group heading above a page title — plain case, muted. */
export function Eyebrow({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      className={cn(
        "inline-flex items-center gap-2 text-xs font-medium text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Map a free-form status string from the API onto a tone. Covers the words the
 * backend actually emits across modules; anything unknown reads neutral.
 */
export function statusTone(value: string | null | undefined): Status {
  const v = (value ?? "").toLowerCase();
  if (/^(ok|healthy|up|online|connected|active|running|ready|success|succeeded|passed|green|resolved|available|enabled|live|completed|done)$/.test(v)) return "ok";
  if (/^(warn|warning|degraded|pending|queued|yellow|paused|stale|silenced|acknowledged|acked|inconclusive|skipped)$/.test(v)) return "warn";
  if (/^(error|failed|failing|failure|firing|critical|down|offline|red|unhealthy|crashed|cancelled|canceled|revoked|breached)$/.test(v)) return "error";
  if (/^(deploying|building|rolling|upgrading|promoting|provisioning|in_progress|in-progress|started)$/.test(v)) return "deploy";
  if (/^(info|new|open|triaged|scheduled)$/.test(v)) return "info";
  return "neutral";
}

export const statusTextClass = (s: Status) => textTone[s];
export const statusBgClass = (s: Status) => dotTone[s];
/** Gradient wash + tinted hairline for a card that carries a state (globals.css `.tone-wash`). Neutral stays plain. */
export const statusWashClass = (s: Status | null | undefined) => (s && s !== "neutral" ? `tone-wash tone-${s}` : "");
