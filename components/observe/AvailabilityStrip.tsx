import { StatusLegend, StatusStrip, type StatusCell } from "@/components/ops";
import type { ObserveRange } from "@/lib/api/endpoints/observe";

export interface UptimeBucket {
  time: string;
  up: boolean;
}

/** `uptimeBuckets` off the summary response; undefined from an API that predates it. */
export function readUptimeBuckets(summary: Record<string, unknown> | undefined): UptimeBucket[] | undefined {
  const raw = summary?.uptimeBuckets;
  if (!Array.isArray(raw)) return undefined;
  return raw.filter(
    (b): b is UptimeBucket => !!b && typeof (b as UptimeBucket).time === "string" && typeof (b as UptimeBucket).up === "boolean",
  );
}

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * The uptime figure, unrolled: one slot per bucket the server counted it from,
 * so the strip and the Uptime tile are the same calculation and cannot disagree.
 * A slot is up when a sample arrived in it. Time before the service existed is
 * not in the list — it was never measured, so it is not drawn at all.
 */
export function AvailabilityStrip({ buckets, range }: { buckets: UptimeBucket[] | undefined; range: ObserveRange }) {
  if (!buckets) return null;
  const cells: StatusCell[] = buckets.map((b) => ({
    key: b.time,
    status: b.up ? "ok" : "error",
    label: `${timeLabel(b.time)} · ${b.up ? "samples received" : "no sample — counted as down"}`,
  }));
  const up = buckets.filter((b) => b.up).length;
  return (
    <div className="rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">Availability</span>
        <span className="tabular-nums text-[11px] text-fg-subtle">what the uptime figure counts · {range}</span>
      </div>
      {cells.length === 0 ? (
        <p className="mt-3 text-[11px] text-fg-subtle">no whole interval measured in this window yet</p>
      ) : (
        <>
          <StatusStrip className="mt-3" cells={cells} />
          <div className="mt-2 flex items-center justify-between gap-3">
            <StatusLegend
              segments={[
                { status: "ok", label: "up", value: up },
                { status: "error", label: "no sample", value: buckets.length - up },
              ]}
            />
            <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">oldest → now</span>
          </div>
        </>
      )}
    </div>
  );
}
