import { cn } from "@/lib/utils";

/** Thin progress bar: deploy purple in flight, ok green when done. */
export function ProgressBar({
  label,
  pct,
  done,
  className,
}: {
  label?: string;
  pct: number;
  done?: boolean;
  className?: string;
}) {
  const p = Math.max(0, Math.min(100, pct));
  const finished = done ?? p >= 100;
  return (
    <div className={className}>
      {label != null && (
        <div className="flex items-center justify-between tabular-nums text-xs">
          <span className="text-muted-foreground">{label}</span>
          <span className={cn("tabular-nums", finished ? "text-ok" : "text-deploy")}>{Math.round(p)}%</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={Math.round(p)}
        aria-valuemin={0}
        aria-valuemax={100}
        className={cn("h-1.5 overflow-hidden rounded-full bg-muted", label != null && "mt-1.5")}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width,background-color] duration-700 ease-out-expo",
            finished ? "bg-ok" : "bg-deploy",
          )}
          style={{ width: `${p}%` }}
        />
      </div>
    </div>
  );
}
