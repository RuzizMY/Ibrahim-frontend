"use client";

import { useMemo } from "react";

import { StatusLegend, StatusStrip, type Status, type StatusCell } from "@/components/ops";
import { useServiceMetricsBatch } from "@/hooks/api/useObserve";
import type { MetricMapping, MetricSeriesPoint, ObserveRange, Slo } from "@/lib/api/endpoints/observe";

const MAX_SLOTS = 90;
const RANK: Record<Status, number> = { neutral: 0, ok: 1, info: 1, deploy: 1, warn: 2, error: 3 };

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * Availability over the window as one slot per time bucket. Read from metrics
 * the service already maps: the probe's `up` when there is one, otherwise
 * errors against requests judged by the service's own SLO. A bucket with no
 * sample is neutral — "not measured" is never drawn as up.
 */
export function AvailabilityStrip({
  serviceId,
  mapping,
  slo,
  range,
}: {
  serviceId: string;
  mapping: MetricMapping | undefined;
  slo: Slo;
  range: ObserveRange;
}) {
  const source: "up" | "errors" | null = mapping?.up ? "up" : mapping?.requests && mapping?.errors ? "errors" : null;
  const keys = source === "up" ? ["up"] : source === "errors" ? ["errors", "requests"] : [];
  const query = useServiceMetricsBatch(serviceId, keys, { range });

  const cells = useMemo<StatusCell[]>(() => {
    const series = query.data?.series;
    if (!series || !source) return [];
    const base: MetricSeriesPoint[] = (source === "up" ? series.up : series.requests) ?? [];
    const errors = new Map((series.errors ?? []).map((p) => [p.time, p.value]));
    const judged = base.map((p): StatusCell => {
      const at = timeLabel(p.time);
      if (p.value == null) return { key: p.time, status: "neutral", label: `${at} · no sample` };
      if (source === "up") {
        const status: Status = p.value >= 1 ? "ok" : p.value > 0 ? "warn" : "error";
        return { key: p.time, status, label: `${at} · ${(p.value * 100).toFixed(0)}% of checks passed` };
      }
      if (p.value <= 0) return { key: p.time, status: "neutral", label: `${at} · no requests` };
      const pct = ((errors.get(p.time) ?? 0) / p.value) * 100;
      const status: Status = pct > slo.errorRatePct ? "error" : pct > 0 ? "warn" : "ok";
      return { key: p.time, status, label: `${at} · ${pct.toFixed(2)}% errors` };
    });
    if (judged.length <= MAX_SLOTS) return judged;
    // More buckets than slots: merge neighbours, and the worst one names the slot.
    const per = Math.ceil(judged.length / MAX_SLOTS);
    const merged: StatusCell[] = [];
    for (let i = 0; i < judged.length; i += per) {
      const group = judged.slice(i, i + per);
      merged.push(group.reduce((worst, c) => (RANK[c.status] > RANK[worst.status] ? c : worst)));
    }
    return merged;
  }, [query.data, source, slo.errorRatePct]);

  if (!source) return null;

  const count = (s: Status) => cells.filter((c) => c.status === s).length;
  return (
    <div className="rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">Availability</span>
        <span className="tabular-nums text-[11px] text-fg-subtle">
          {source === "up" ? "probe checks" : "errors against requests"} · {range}
        </span>
      </div>
      {query.isError ? (
        <p className="mt-3 text-[11px] text-warn">The availability series could not be read.</p>
      ) : cells.length === 0 ? (
        <p className="mt-3 text-[11px] text-fg-subtle">{query.isLoading ? "reading…" : "no samples in this window"}</p>
      ) : (
        <>
          <StatusStrip className="mt-3" cells={cells} />
          <div className="mt-2 flex items-center justify-between gap-3">
            <StatusLegend
              segments={[
                { status: "ok", label: "ok", value: count("ok") },
                { status: "warn", label: "partial", value: count("warn") },
                { status: "error", label: source === "up" ? "down" : "over SLO", value: count("error") },
                { status: "neutral", label: "no data", value: count("neutral") },
              ]}
            />
            <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">oldest → now</span>
          </div>
        </>
      )}
    </div>
  );
}
