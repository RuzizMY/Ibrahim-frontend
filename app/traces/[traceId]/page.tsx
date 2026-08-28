"use client";

// PLAN_7 T3 — one trace: waterfall, span detail, correlated logs.
//
// The trace's own logs (every span, not just the selected one) sit below the
// waterfall, so "what happened during this request" is answerable without picking
// a span first — which is usually how an incident starts.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Inbox, RefreshCw } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { severityClass } from "@/components/telemetry/LogDocDrawer";
import { SpanDetail } from "@/components/telemetry/SpanDetail";
import { TraceWaterfall, formatDuration, serviceColour } from "@/components/telemetry/TraceWaterfall";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useTrace, useTraceLogs } from "@/hooks/api/useTelemetry";
import type { TraceSpan } from "@/lib/api/endpoints/telemetry";

const str = (v: unknown): string =>
  v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

export default function TraceDetailPage() {
  const params = useParams<{ traceId: string }>();
  const traceId = params?.traceId ?? "";
  const trace = useTrace(traceId);
  const traceLogs = useTraceLogs(traceId);
  const [selected, setSelected] = useState<TraceSpan | null>(null);

  // land on the root span rather than an empty detail pane
  useEffect(() => {
    const first = trace.data?.spans[0];
    if (first && !selected) setSelected(first);
  }, [trace.data, selected]);

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <Link
            href="/traces"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3 w-3" />
            All traces
          </Link>
          <h1 className="truncate font-mono text-lg font-semibold">{traceId}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* PLAN_9 N7 — the assistant, already pointed at this trace */}
          <ExplainWithAssistant
            scope={{ kind: "trace", id: traceId, label: `Trace ${traceId.slice(0, 12)}` }}
            seed="Where did the time go in this trace?"
          />
          <Button variant="outline" size="sm" onClick={() => void trace.refetch()}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${trace.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      <QueryState
        isLoading={trace.isLoading}
        isError={trace.isError}
        error={trace.error}
        isEmpty={!trace.data}
        emptyIcon={Inbox}
        emptyTitle="Trace not found"
        emptyText="No spans carry this trace id in this workspace. It may have expired, or the exporter may not have flushed yet."
        onRetry={() => void trace.refetch()}
      >
        {trace.data && (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
              <Stat label="Duration" value={formatDuration(trace.data.durationMs)} />
              <Stat label="Spans" value={String(trace.data.spanCount)} />
              <Stat
                label="Errors"
                value={String(trace.data.errorCount)}
                tone={trace.data.errorCount > 0 ? "bad" : undefined}
              />
              <Stat label="Services" value={String(trace.data.services.length)} />
              <Stat label="Started" value={trace.data.startTime.slice(11, 23)} />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {trace.data.services.map((s) => (
                <span
                  key={s}
                  className="inline-flex items-center gap-1 rounded-md border border-border/60 px-2 py-0.5 font-mono text-[11px]"
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: serviceColour(s) }} />
                  {s}
                </span>
              ))}
            </div>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Card className="min-w-0">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm">Waterfall</CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <TraceWaterfall
                    trace={trace.data}
                    selectedSpanId={selected?.span_id}
                    onSelect={setSelected}
                  />
                </CardContent>
              </Card>

              <Card className="min-w-0">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm">Span</CardTitle>
                </CardHeader>
                <CardContent>
                  {selected ? (
                    <SpanDetail span={selected} />
                  ) : (
                    <p className="text-sm text-muted-foreground">Pick a span in the waterfall.</p>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">Logs in this trace</CardTitle>
              </CardHeader>
              <CardContent>
                <QueryState
                  isLoading={traceLogs.isLoading}
                  isError={traceLogs.isError}
                  error={traceLogs.error}
                  isEmpty={(traceLogs.data?.items.length ?? 0) === 0}
                  emptyIcon={Inbox}
                  emptyTitle="No correlated logs"
                  emptyText="No log line carries this trace id. Instrument the logger with the active span context to link them."
                  onRetry={() => void traceLogs.refetch()}
                >
                  <div className="divide-y divide-border/60 rounded-md border border-border/60">
                    {(traceLogs.data?.items ?? []).map((hit) => (
                      <div key={hit.id} className="flex items-start gap-2 px-3 py-1.5">
                        <Badge
                          variant="outline"
                          className={`h-4 shrink-0 px-1 text-[10px] ${severityClass(hit.source.severity)}`}
                        >
                          {str(hit.source.severity) || "INFO"}
                        </Badge>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                          {str(hit.source["@timestamp"]).slice(11, 23)}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                          {str(hit.source["service.name"])}
                        </span>
                        <span className="min-w-0 break-words font-mono text-[11px]">
                          {str(hit.source.body)}
                        </span>
                      </div>
                    ))}
                  </div>
                </QueryState>
              </CardContent>
            </Card>

            {trace.data.spans.some((s) => s.orphan) && (
              <p className="flex items-center gap-1.5 text-xs text-amber-500">
                <AlertTriangle className="h-3.5 w-3.5" />
                Some spans arrived without their parent and are shown under the root. A partial trace is
                normal while a request is still in flight.
              </p>
            )}
          </>
        )}
      </QueryState>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" }) {
  return (
    <div className="rounded-md border border-border/60 p-3">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`font-mono text-lg ${tone === "bad" ? "text-destructive" : ""}`}>{value}</p>
    </div>
  );
}
