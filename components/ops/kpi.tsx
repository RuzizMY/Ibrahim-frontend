import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { StatusDot, statusWashClass, type Status } from "./status";

/** Label with a state dot, then a big tabular value and a subtle unit. A tile with a status is washed in it. */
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
    <div className={cn("rounded-lg border border-border bg-elev-2 p-3.5", statusWashClass(status), className)}>
      <div className="flex items-center gap-2 text-[11px] text-fg-subtle">
        {status && <StatusDot status={status} />}
        <span className="truncate">{label}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
        {value}
        {unit != null && <span className="ml-1 text-xs font-normal text-fg-subtle">{unit}</span>}
      </p>
      {hint != null && <p className="mt-1 truncate tabular-nums text-[11px] text-fg-subtle">{hint}</p>}
    </div>
  );
}

/** Row of KPI tiles: 2 up on mobile, 4 up from md. */
export function KpiRow({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("grid grid-cols-2 gap-3 md:grid-cols-4", className)}>{children}</div>;
}
