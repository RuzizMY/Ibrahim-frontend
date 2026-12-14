"use client";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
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
      <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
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
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 tabular-nums text-xs text-muted-foreground">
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
  className,
}: {
  status: Status;
  name: ReactNode;
  secondary?: ReactNode;
  /** Chip label; defaults to none. */
  chip?: ReactNode;
  active?: boolean;
  onSelect?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={cn(
        "flex h-9 w-full items-center gap-3 rounded-md px-2 text-left text-sm transition-colors duration-150 hover:bg-muted/40",
        active && "bg-muted/50",
        className,
      )}
    >
      <StatusDot status={status} />
      <span className={cn("truncate tabular-nums", active ? "text-foreground" : "text-muted-foreground")}>{name}</span>
      {secondary != null && (
        <span className="ml-auto hidden whitespace-nowrap tabular-nums text-xs text-muted-foreground sm:inline">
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

const CELL_TONE: Record<Status, string> = {
  ok: "bg-ok/70",
  info: "bg-info/70",
  warn: "bg-warn/80",
  error: "bg-error/85",
  deploy: "bg-deploy/70",
  neutral: "bg-elev-3",
};

export interface StatusCell {
  key: string;
  status: Status;
  /** Shown on hover — the grid hides which one is bad until then. */
  label?: string;
}

/**
 * One hover bubble shared by every cell of a grid or strip. Portalled to the
 * body: cells sit inside cards that clip (`overflow-hidden`) and blur, and the
 * native `title` tooltip is slow enough to read as "nothing happens".
 */
function useCellTip() {
  const [tip, setTip] = useState<{ label: string; x: number; y: number } | null>(null);
  const bind = (label: string | undefined) =>
    label
      ? {
          onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
            const r = e.currentTarget.getBoundingClientRect();
            setTip({ label, x: r.left + r.width / 2, y: r.top });
          },
          onMouseLeave: () => setTip(null),
        }
      : {};
  const bubble =
    tip && typeof document !== "undefined"
      ? createPortal(
          <div
            role="tooltip"
            style={{ left: Math.min(Math.max(tip.x, 90), window.innerWidth - 90), top: tip.y - 6 }}
            className="pointer-events-none fixed z-[100] max-w-[260px] -translate-x-1/2 -translate-y-full rounded-lg border border-border bg-popover px-2.5 py-1.5 text-center text-xs tabular-nums text-popover-foreground shadow-sm"
          >
            {tip.label}
          </div>,
          document.body,
        )
      : null;
  return { bind, bubble };
}

/** Dot legend with counts, the line under a status bar or grid. */
export function StatusLegend({
  segments,
  className,
}: {
  segments: { status: Status; label: string; value: number }[];
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap gap-x-3 gap-y-1 tabular-nums text-xs text-muted-foreground", className)}>
      {segments.map((s) => (
        <span key={s.label} className="inline-flex items-center gap-1.5">
          <StatusDot status={s.status} />
          {s.value} {s.label}
        </span>
      ))}
    </div>
  );
}

/**
 * Population heatmap: one square per thing, coloured by its state. For many
 * things with one state each (services, pods, containers) — not for a
 * magnitude over time. Past `max` the rest is named as a count, never dropped.
 */
export function StatusGrid({
  cells,
  max = 120,
  size = "md",
  activeKey,
  onSelect,
  className,
}: {
  cells: StatusCell[];
  max?: number;
  size?: "sm" | "md";
  activeKey?: string | null;
  onSelect?: (key: string) => void;
  className?: string;
}) {
  const { bind, bubble } = useCellTip();
  const shown = cells.slice(0, max);
  const rest = cells.length - shown.length;
  const box = size === "sm" ? "size-2 rounded-[2px]" : "size-3 rounded-[3px]";
  return (
    <div className={cn("flex flex-wrap items-center", size === "sm" ? "gap-[3px]" : "gap-1", className)}>
      {shown.map((c) => {
        const cls = cn(
          box,
          "shrink-0 transition-opacity duration-200",
          CELL_TONE[c.status],
          activeKey === c.key && "ring-1 ring-foreground ring-offset-1 ring-offset-card",
        );
        return onSelect ? (
          <button
            key={c.key}
            type="button"
            aria-label={c.label}
            {...bind(c.label)}
            aria-pressed={activeKey === c.key}
            onClick={() => onSelect(c.key)}
            className={cn(cls, "hover:opacity-70")}
          />
        ) : (
          <span key={c.key} className={cls} {...bind(c.label)} />
        );
      })}
      {rest > 0 && <span className="pl-1 tabular-nums text-xs text-muted-foreground">+{rest}</span>}
      {bubble}
    </div>
  );
}

/**
 * One row of equal slots over time (oldest left) — the status-page strip.
 * A slot with nothing recorded is neutral, never green.
 */
export function StatusStrip({
  cells,
  className,
}: {
  cells: StatusCell[];
  className?: string;
}) {
  const { bind, bubble } = useCellTip();
  return (
    <div className={cn("flex h-6 w-full gap-[2px]", className)}>
      {cells.map((c) => (
        <span
          key={c.key}
          className={cn("h-full min-w-0 flex-1 rounded-[2px] transition-opacity duration-200 hover:opacity-70", CELL_TONE[c.status])}
          {...bind(c.label)}
        />
      ))}
      {bubble}
    </div>
  );
}
