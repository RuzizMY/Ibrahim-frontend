import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { StatusDot, statusWashClass, type Status } from "./status";

/**
 * Label with a state dot, then a tabular value and a muted unit. On its own it
 * is a card; inside a `KpiRow` it is one cell of the joined strip. A tile with a
 * status is washed in it.
 */
export function KpiTile({
  label,
  value,
  unit,
  status,
  hint,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  status?: Status;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "surface-highlight flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-card p-4",
        statusWashClass(status),
        className,
      )}
    >
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {status && <StatusDot status={status} />}
        <span className="truncate">{label}</span>
      </div>
      <p className="text-xl font-semibold tabular-nums text-foreground">
        {value}
        {unit != null && <span className="ml-1 text-xs font-normal text-muted-foreground">{unit}</span>}
      </p>
      {hint != null && <p className="truncate tabular-nums text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/**
 * The Tempo KPI strip: tiles joined into one card with hairline dividers —
 * 2 up on mobile, 4 up from md. Each cell draws its own right and bottom
 * hairline as a shadow; the strip clips the ones that land on its outer edge,
 * so the dividers are right for any column count and an unfilled last row
 * stays plain card.
 */
export function KpiRow({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "surface-highlight grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card md:grid-cols-4",
        "[&>*]:rounded-none [&>*]:border-0 [&>*]:shadow-[1px_0_0_0_var(--color-border),0_1px_0_0_var(--color-border)]",
        className,
      )}
    >
      {children}
    </div>
  );
}
