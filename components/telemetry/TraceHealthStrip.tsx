"use client";

import { useMemo } from "react";
import { CircleAlert, Layers, Network, Timer } from "lucide-react";

import { HealthStrip, thinSpark, type HealthTone } from "@/components/ops";
import { formatDuration } from "@/components/telemetry/TraceWaterfall";
import type { AssembledTrace, TraceSpan } from "@/lib/api/endpoints/telemetry";

/** Slots the trace's own timeline is cut into for the sparklines. */
const SLOTS = 32;

/** How many spans (matching `keep`) are open in each slot of the trace's timeline. */
function activeOverTime(spans: TraceSpan[], total: number, keep: (s: TraceSpan) => boolean = () => true) {
  const width = total > 0 ? total / SLOTS : 1;
  const counts = Array.from({ length: SLOTS }, () => 0);
  for (const s of spans) {
    if (!keep(s)) continue;
    const from = Math.min(SLOTS - 1, Math.floor(s.offsetMs / width));
    const to = Math.min(SLOTS - 1, Math.floor((s.offsetMs + s.durationMs) / width));
    for (let i = from; i <= to; i++) counts[i] += 1;
  }
  return counts;
}

/**
 * A trace's headline numbers. There is no history behind one request, so the
 * sparklines are the request's OWN timeline: how many spans were open at each
 * moment of it, and how many of those were failing.
 */
export function TraceHealthStrip({ trace }: { trace: AssembledTrace }) {
  const { spans, durationMs, errorCount, spanCount, services } = trace;
  const root = spans[0];

  const facts = useMemo(() => {
    const active = activeOverTime(spans, durationMs);
    const errors = activeOverTime(spans, durationMs, (s) => s.status === "error");
    // the slowest span below the root says where the time went; the root is always ~100%
    const slowest = spans.slice(1).reduce<TraceSpan | null>((m, s) => (!m || s.durationMs > m.durationMs ? s : m), null);
    const byService = new Map<string, number>();
    for (const s of spans) {
      const name = s["service.name"] ?? "unknown";
      byService.set(name, (byService.get(name) ?? 0) + 1);
    }
    const busiest = [...byService.entries()].sort((a, b) => b[1] - a[1])[0];
    const firstError = spans.find((s) => s.status === "error");
    return {
      active: thinSpark(active),
      peak: Math.max(0, ...active),
      errors: thinSpark(errors),
      slowest,
      busiest,
      firstError,
    };
  }, [spans, durationMs]);

  const rootFailed = root?.status === "error";
  const durationTone: HealthTone = rootFailed ? "error" : "info";
  const errorTone: HealthTone = errorCount > 0 ? "error" : "ok";
  const errorShare = spanCount > 0 ? (errorCount / spanCount) * 100 : 0;
  const slowShare = facts.slowest && durationMs > 0 ? (facts.slowest.durationMs / durationMs) * 100 : null;

  const started = trace.startTime.slice(11, 23);
  const sentence =
    `Started ${started} UTC in ${root?.["service.name"] ?? "unknown"} → ${root?.name || "(unnamed)"}` +
    (errorCount > 0
      ? `; ${errorCount} of ${spanCount} spans failed${rootFailed ? ", including the root" : ""}.`
      : `; ${spanCount} spans across ${services.length} ${services.length === 1 ? "service" : "services"}, no errors.`);

  return (
    <HealthStrip
      title="Trace summary"
      sentence={sentence}
      cells={[
        {
          icon: <Timer />,
          label: "Duration",
          value: formatDuration(durationMs),
          tone: durationTone,
          chip: slowShare != null ? `${slowShare.toFixed(0)}% one span` : null,
          chipTone: slowShare != null && slowShare >= 50 ? "warn" : "neutral",
          note: facts.slowest ? `slowest: ${facts.slowest.name || "(unnamed)"}` : "a single span",
        },
        {
          icon: <Layers />,
          label: "Spans",
          value: spanCount,
          tone: "info",
          spark: facts.active,
          chip: `${facts.peak} at once`,
          chipTone: "neutral",
          note: "open spans across the request",
        },
        {
          icon: <CircleAlert />,
          label: "Errors",
          value: errorCount,
          tone: errorTone,
          spark: errorCount > 0 ? facts.errors : undefined,
          chip: `${errorShare.toFixed(errorShare > 0 && errorShare < 1 ? 1 : 0)}% of spans`,
          note: facts.firstError
            ? (facts.firstError.statusMessage ?? `first in ${facts.firstError.name || "(unnamed)"}`)
            : "every span finished cleanly",
        },
        {
          icon: <Network />,
          label: "Services",
          value: services.length,
          tone: "info",
          chip: facts.busiest ? `${facts.busiest[1]} spans` : null,
          chipTone: "neutral",
          note: facts.busiest ? `most in ${facts.busiest[0]}` : undefined,
        },
      ]}
    />
  );
}
