"use client";

// PLAN_7 T3 — the waterfall.
//
// The backend already flattened the span tree depth-first and stamped each span
// with `depth` and `offsetMs` (see `traces.ts`), so this renders a list, not a
// tree: bar width is duration over trace duration, bar offset is span start over
// trace duration, indentation is depth. That split keeps the assembly rules —
// orphan reparenting, cycle guard, missing-root fallback — testable server-side
// instead of buried in a component.

import { AlertTriangle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { AssembledTrace, TraceSpan } from "@/lib/api/endpoints/telemetry";

/** Stable per-service colour, so the same service is the same colour in every trace. */
const PALETTE = [
  "var(--chart-1, #60a5fa)",
  "var(--chart-2, #34d399)",
  "var(--chart-3, #fbbf24)",
  "var(--chart-4, #c084fc)",
  "var(--chart-5, #f87171)",
  "#22d3ee",
  "#a3e635",
];

export function serviceColour(service: string | undefined): string {
  if (!service) return "var(--muted-foreground)";
  let hash = 0;
  for (let i = 0; i < service.length; i += 1) hash = (hash * 31 + service.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

export function formatDuration(ms: number): string {
  if (ms < 1) return `${(ms * 1000).toFixed(0)}µs`;
  if (ms < 1000) return `${ms.toFixed(ms < 10 ? 2 : 0)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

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

  return (
    <div className="divide-y divide-border/60 rounded-md border border-border/60">
      {trace.spans.map((span) => {
        const widthPct = Math.max(0.4, (span.durationMs / total) * 100);
        const leftPct = Math.min(99.6, (span.offsetMs / total) * 100);
        const selected = span.span_id === selectedSpanId;
        return (
          <button
            key={span.span_id}
            type="button"
            onClick={() => onSelect(span)}
            className={cn(
              "grid w-full grid-cols-[minmax(0,22rem)_minmax(0,1fr)_5rem] items-center gap-3 px-3 py-1.5 text-left hover:bg-muted/50",
              selected && "bg-primary/10",
            )}
          >
            <div className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: span.depth * 14 }}>
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: serviceColour(span["service.name"]) }}
              />
              <span className="truncate font-mono text-xs" title={span.name}>
                {span.name || "(unnamed)"}
              </span>
              {span.status === "error" && (
                <Badge variant="outline" className="h-4 shrink-0 border-destructive px-1 text-[10px] text-destructive">
                  error
                </Badge>
              )}
              {/* a partial trace is normal — say so rather than drawing a fake parent */}
              {span.orphan && (
                <AlertTriangle
                  className="h-3 w-3 shrink-0 text-amber-500"
                  aria-label="Parent span not received — reparented to the root"
                />
              )}
            </div>

            <div className="relative h-4 min-w-0 rounded bg-muted/40">
              <div
                className="absolute top-0.5 h-3 rounded"
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  backgroundColor:
                    span.status === "error" ? "var(--destructive)" : serviceColour(span["service.name"]),
                  opacity: selected ? 1 : 0.85,
                }}
                title={`${span["service.name"] ?? "unknown"} · ${formatDuration(span.durationMs)}`}
              />
            </div>

            <span className="text-right font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatDuration(span.durationMs)}
            </span>
          </button>
        );
      })}

      {trace.truncated && (
        <p className="px-3 py-2 text-xs text-amber-500">
          This trace has more spans than the waterfall reads ({trace.spanCount} shown). The tail is not
          displayed.
        </p>
      )}
    </div>
  );
}
