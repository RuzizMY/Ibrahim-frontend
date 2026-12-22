"use client";

// The one chart frame (the /ci look): a card with a semibold title, an optional
// help mark whose text is the hover, and a quiet headline number on the right.
// CI health, Fleet Agent metrics and Observe panels all draw inside it, so a
// chart reads the same wherever it lives; each keeps its own extras inside.

import { HelpCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/** Recharts margin that pulls the Y axis into the card's padding, as /ci does. */
export const CHART_CARD_MARGIN = { top: 4, right: 4, bottom: 0, left: -12 };

export function ChartCard({
  title,
  help,
  headline,
  actions,
  legend,
  className,
  children,
}: {
  title: React.ReactNode;
  help?: string;
  headline?: React.ReactNode;
  /** Replaces the headline — e.g. a panel's edit controls. */
  actions?: React.ReactNode;
  legend?: { label: string; color: string; dashed?: boolean }[];
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("surface-highlight flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-4", className)}>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
          <span className="truncate">{title}</span>
          {help && (
            <HelpCircle className="size-3.5 shrink-0 text-muted-foreground" aria-label={help}>
              <title>{help}</title>
            </HelpCircle>
          )}
        </span>
        {actions ?? (headline != null && <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{headline}</span>)}
      </div>
      {legend && legend.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          {legend.map((l) => (
            <span key={l.label} className="flex items-center gap-1.5">
              {l.dashed ? (
                <span className="inline-block w-3 border-t border-dashed" style={{ borderColor: l.color }} />
              ) : (
                <span className="inline-block size-1.5 rounded-full" style={{ backgroundColor: l.color }} />
              )}
              {l.label}
            </span>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}
