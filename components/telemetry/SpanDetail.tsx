"use client";

// PLAN_7 T3 — one span, plus the log lines emitted inside it.
//
// The correlated-log list is the half that makes traces worth more than a timing
// chart: `trace_id`/`span_id` are on every log document by contract (§4), so
// "what was this span doing" is a query, not a guess.

import { Badge } from "@/components/ui/badge";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Separator } from "@/components/ui/separator";
import { QueryState } from "@/components/api/QueryState";
import { severityClass } from "@/components/telemetry/LogDocDrawer";
import { formatDuration, serviceColour } from "@/components/telemetry/TraceWaterfall";
import { useTraceLogs } from "@/hooks/api/useTelemetry";
import type { TraceSpan } from "@/lib/api/endpoints/telemetry";
import { Inbox } from "lucide-react";

const str = (v: unknown): string =>
  v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

export function SpanDetail({ span }: { span: TraceSpan }) {
  const logs = useTraceLogs(span.trace_id, span.span_id);
  const attributes = span.attributes ?? {};
  const events = span.events ?? [];

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: serviceColour(span["service.name"]) }}
          />
          <span className="font-mono text-sm">{span.name || "(unnamed)"}</span>
          <Badge variant="outline" className="border-border/60 text-muted-foreground">
            {span.kind}
          </Badge>
          {span.status === "error" ? (
            <Badge variant="outline" className="border-destructive text-destructive">
              error
            </Badge>
          ) : span.status === "ok" ? (
            <Badge variant="outline" className="border-emerald-500 text-emerald-500">
              ok
            </Badge>
          ) : null}
        </div>
        {span.statusMessage && (
          <p className="mt-2 rounded-md bg-destructive/10 p-2 font-mono text-xs text-destructive">
            {span.statusMessage}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-3">
        <Detail label="Service">{span["service.name"] ?? "—"}</Detail>
        <Detail label="Duration">{formatDuration(span.durationMs)}</Detail>
        <Detail label="Offset">{formatDuration(span.offsetMs)}</Detail>
        <Detail label="Start">{span.startTime}</Detail>
        <Detail label="Span id">
          <span className="font-mono">{span.span_id}</span>
        </Detail>
        <Detail label="Parent">
          <span className="font-mono">{span.parent_span_id ?? "— (root)"}</span>
        </Detail>
        {span.orphan && (
          <Detail label="Note">
            <span className="text-amber-500">Parent span not received — shown under the root</span>
          </Detail>
        )}
      </div>

      {Object.keys(attributes).length > 0 && (
        <>
          <Separator />
          <div className="space-y-1">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Attributes</p>
            <JsonViewer data={attributes} />
          </div>
        </>
      )}

      {events.length > 0 && (
        <>
          <Separator />
          <div className="space-y-1">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Events</p>
            <JsonViewer data={events} />
          </div>
        </>
      )}

      <Separator />

      <div className="space-y-2">
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
          Logs emitted in this span
        </p>
        <QueryState
          isLoading={logs.isLoading}
          isError={logs.isError}
          error={logs.error}
          isEmpty={(logs.data?.items.length ?? 0) === 0}
          emptyIcon={Inbox}
          emptyTitle="No correlated logs"
          emptyText="Nothing was logged with this span id. Instrument the logger with the active span context to link them."
          onRetry={() => void logs.refetch()}
        >
          <div className="divide-y divide-border/60 rounded-md border border-border/60">
            {(logs.data?.items ?? []).map((hit) => (
              <div key={hit.id} className="flex items-start gap-2 px-2 py-1.5">
                <Badge
                  variant="outline"
                  className={`h-4 shrink-0 px-1 text-[10px] ${severityClass(hit.source.severity)}`}
                >
                  {str(hit.source.severity) || "INFO"}
                </Badge>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  {str(hit.source["@timestamp"]).slice(11, 23)}
                </span>
                <span className="min-w-0 break-words font-mono text-[11px]">{str(hit.source.body)}</span>
              </div>
            ))}
          </div>
        </QueryState>
      </div>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="break-words text-foreground">{children}</div>
    </div>
  );
}
