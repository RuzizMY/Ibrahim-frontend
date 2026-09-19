"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { StatusDot, StatusPill, type Status } from "./status";

/**
 * Status mix as one thin stacked bar plus a dot legend — the frame look's
 * replacement for a status donut (colour is a dot, a chip or a bar).
 */
export function StatusMix({
  segments,
  total,
  className,
}: {
  segments: { status: Status; label: string; value: number }[];
  /** Denominator; defaults to the sum of the segments. */
  total?: number;
  className?: string;
}) {
  const sum = total ?? segments.reduce((n, s) => n + s.value, 0);
  const bg: Record<Status, string> = {
    ok: "bg-ok",
    info: "bg-info",
    warn: "bg-warn",
    error: "bg-error",
    deploy: "bg-deploy",
    neutral: "bg-fg-subtle/50",
  };
  return (
    <div className={className}>
      <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-elev-3">
        {segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <div
              key={s.label}
              title={`${s.label}: ${s.value}`}
              className={cn("h-full transition-[width] duration-700 ease-out-expo", bg[s.status])}
              style={{ width: `${(s.value / Math.max(sum, 1)) * 100}%` }}
            />
          ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 tabular-nums text-[11px] text-fg-subtle">
        {segments.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5 tabular-nums">
            <StatusDot status={s.status} />
            {s.value} {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Compact 36px selectable row: dot → mono name → subtle secondary → chip.
 * Hover and selected both land on elev-3.
 */
export function FocusRow({
  status,
  name,
  secondary,
  chip,
  active,
  onSelect,
}: {
  status: Status;
  name: ReactNode;
  secondary?: ReactNode;
  /** Chip label; defaults to none. */
  chip?: ReactNode;
  active?: boolean;
  onSelect?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={cn(
        "flex h-9 w-full items-center gap-3 rounded-md px-2 text-left text-xs transition-colors duration-200 hover:bg-elev-3",
        active && "bg-elev-3",
      )}
    >
      <StatusDot status={status} />
      <span className={cn("truncate tabular-nums", active ? "text-foreground" : "text-muted-foreground")}>{name}</span>
      {secondary != null && (
        <span className="ml-auto hidden whitespace-nowrap tabular-nums text-[11px] text-fg-subtle sm:inline">
          {secondary}
        </span>
      )}
      {chip != null && (
        <StatusPill status={status} className={cn("w-[74px] justify-center", secondary == null && "ml-auto")}>
          {chip}
        </StatusPill>
      )}
    </button>
  );
}
