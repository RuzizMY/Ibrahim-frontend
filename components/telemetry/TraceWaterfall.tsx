"use client";

// PLAN_7 T3 — the waterfall.
//
// The backend already flattened the span tree depth-first and stamped each span
// with `depth` and `offsetMs` (see `traces.ts`), so this renders a list, not a
// tree: bar width is duration over trace duration, bar offset is span start over
// trace duration, indentation is depth. That split keeps the assembly rules —
// orphan reparenting, cycle guard, missing-root fallback — testable server-side
// instead of buried in a component.
//
// Drawn as the STYLING_WEB.md §6 timeline: a label column (status chip + muted
// span name), an elev-2 track with 1px tick gridlines, and a status-toned bar.

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";

import { StatusPill, type Status } from "@/components/ops";
import { cn } from "@/lib/utils";
import type { AssembledTrace, TraceSpan } from "@/lib/api/endpoints/telemetry";

/** Stable per-service colour, so the same service is the same colour in every trace. */
const PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
];

export function serviceColour(service: string | undefined): string {
  if (!service) return "var(--fg-subtle)";
  let hash = 0;
  for (let i = 0; i < service.length; i += 1) hash = (hash * 31 + service.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

export function formatDuration(ms: number): string {
  if (ms < 1) return `${(ms * 1000).toFixed(0)}µs`;
  if (ms < 1000) return `${ms.toFixed(ms < 10 ? 2 : 0)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

/** Span status → the timeline's tone. `unset` is the OTel default, not a problem. */
function spanTone(status: TraceSpan["status"]): Status {
  return status === "error" ? "error" : status === "ok" ? "ok" : "info";
}

const BAR: Record<"ok" | "info" | "error", string> = {
  ok: "bg-ok/70",
  info: "bg-info/70",
  error: "bg-error/70",
};

const BAR_SELECTED: Record<"ok" | "info" | "error", string> = {
  ok: "bg-ok",
  info: "bg-info",
  error: "bg-error",
};

/** Gridline positions across the track (percent of trace duration). */
const TICKS = [0, 25, 50, 75, 100];

const ROW_GRID =
  "grid w-full grid-cols-[180px_minmax(0,1fr)_4rem] items-center gap-3 sm:grid-cols-[220px_minmax(0,1fr)_4.5rem] lg:grid-cols-[260px_minmax(0,1fr)_4.5rem]";

export function TraceWaterfall({
  trace,
  selectedSpanId,
  onSelect,
}: {
  trace: AssembledTrace;
  selectedSpanId?: string;
  onSelect: (span: TraceSpan) => void;
}) {
  // a zero-duration trace (one instantaneous span) would divide by zero and render
  // every bar at 0% — clamp so the single span still reads as "the whole trace"
  const total = Math.max(trace.durationMs, 0.001);

  // entrance: bars grow from the left once, per trace. `motion-reduce:` below keeps
  // them at full width with no transition for reduced-motion readers.
  const [enteredFor, setEnteredFor] = useState<string | null>(null);
  const entered = enteredFor === trace.traceId;
  useEffect(() => {
    const id = requestAnimationFrame(() => setEnteredFor(trace.traceId));
    return () => cancelAnimationFrame(id);
  }, [trace.traceId]);

  return (
    <div className="min-w-[560px] text-xs">
      {/* time axis — the same ticks the track gridlines sit on */}
      <div className={cn(ROW_GRID, "h-7 border-b border-border px-2")}>
        <span className="text-[11px] text-fg-subtle">span</span>
        <div className="relative h-full">
          {TICKS.map((t) => (
            <span
              key={t}
              className={cn(
                "absolute top-1/2 -translate-y-1/2 whitespace-nowrap tabular-nums text-[11px] text-fg-subtle",
                t === 0 ? "" : t === 100 ? "-translate-x-full" : "-translate-x-1/2",
              )}
              style={{ left: `${t}%` }}
            >
              {formatDuration((total * t) / 100)}
            </span>
          ))}
        </div>
        <span className="text-right text-[11px] text-fg-subtle">duration</span>
      </div>

      <div className="py-1">
        {trace.spans.map((span, i) => {
          const widthPct = Math.max(0.4, (span.durationMs / total) * 100);
          const leftPct = Math.min(99.6, (span.offsetMs / total) * 100);
          const selected = span.span_id === selectedSpanId;
          const tone = spanTone(span.status) as "ok" | "info" | "error";
          return (
            <button
              key={span.span_id}
              type="button"
              onClick={() => onSelect(span)}
              aria-pressed={selected}
              className={cn(
                ROW_GRID,
                "h-8 rounded-md px-2 text-left transition-colors duration-200 hover:bg-elev-3",
                selected && "bg-elev-3",
              )}
            >
              <div className="flex min-w-0 items-center gap-2" style={{ paddingLeft: span.depth * 12 }}>
                <StatusPill status={tone} className="w-[70px] justify-center">
                  {span.status}
                </StatusPill>
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: serviceColour(span["service.name"]) }}
                  title={span["service.name"] ?? "unknown"}
                />
                <span
                  className={cn("truncate", selected ? "text-foreground" : "text-muted-foreground")}
                  title={span.name}
                >
                  {span.name || "(unnamed)"}
                </span>
                {/* a partial trace is normal — say so rather than drawing a fake parent */}
                {span.orphan && (
                  <AlertTriangle
                    className="size-3.5 shrink-0 text-warn"
                    aria-label="Parent span not received — reparented to the root"
                  />
                )}
              </div>

              <div className="relative h-6 min-w-0 overflow-hidden rounded bg-elev-2">
                {TICKS.slice(1, -1).map((t) => (
                  <span
                    key={t}
                    aria-hidden
                    className="absolute inset-y-0 w-px bg-border"
                    style={{ left: `${t}%` }}
                  />
                ))}
                <div
                  className={cn(
                    "absolute inset-y-1 origin-left rounded-sm transition-transform duration-700 ease-out-expo motion-reduce:scale-x-100 motion-reduce:transition-none",
                    selected ? BAR_SELECTED[tone] : BAR[tone],
                    entered ? "scale-x-100" : "scale-x-0",
                  )}
                  style={{
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    minWidth: 6,
                    transitionDelay: entered ? `${Math.min(i, 8) * 60}ms` : undefined,
                  }}
                  title={`${span["service.name"] ?? "unknown"} · ${formatDuration(span.durationMs)}`}
                />
              </div>

              <span className="text-right text-[11px] tabular-nums text-muted-foreground">
                {formatDuration(span.durationMs)}
              </span>
            </button>
          );
        })}
      </div>

      {trace.truncated && (
        <p className="mt-1 flex items-center gap-1.5 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
          <AlertTriangle className="size-3.5 shrink-0" />
          This trace has more spans than the waterfall reads ({trace.spanCount} shown). The tail is not
          displayed.
        </p>
      )}
    </div>
  );
}
