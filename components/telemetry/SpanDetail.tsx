"use client";

// PLAN_7 T3 — one span, plus the log lines emitted inside it.
//
// The correlated-log list is the half that makes traces worth more than a timing
// chart: `trace_id`/`span_id` are on every log document by contract (§4), so
// "what was this span doing" is a query, not a guess.

import { AlertTriangle, Inbox } from "lucide-react";

import { JsonViewer } from "@/components/ui/json-viewer";
import { QueryState } from "@/components/api/QueryState";
import { Pill, StatusPill, type Status } from "@/components/ops";
import { formatDuration, serviceColour } from "@/components/telemetry/TraceWaterfall";
import { useTraceLogs } from "@/hooks/api/useTelemetry";
import type { TraceSpan } from "@/lib/api/endpoints/telemetry";

const str = (v: unknown): string =>
  v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

/** Log severity → chip tone (same mapping as the log drawer header). */
export function severityTone(severity: unknown): Status {
  switch (String(severity)) {
    case "FATAL":
    case "ERROR":
      return "error";
    case "WARN":
      return "warn";
    case "DEBUG":
    case "TRACE":
      return "neutral";
    default:
      return "info";
  }
}

export function SpanDetail({ span }: { span: TraceSpan }) {
  const logs = useTraceLogs(span.trace_id, span.span_id);
  const attributes = span.attributes ?? {};
  const events = span.events ?? [];

  return (
    <div className="space-y-4 text-[13px]">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: serviceColour(span["service.name"]) }}
          />
          <span className="min-w-0 break-words text-sm font-medium text-foreground">{span.name || "(unnamed)"}</span>
          <Pill className="py-0 text-[11px]">{span.kind}</Pill>
          {span.status === "error" ? (
            <StatusPill status="error">error</StatusPill>
          ) : span.status === "ok" ? (
            <StatusPill status="ok">ok</StatusPill>
          ) : null}
        </div>
        {span.statusMessage && (
          <p className="mt-2 flex items-start gap-1.5 rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
            <AlertTriangle className="mt-px size-3.5 shrink-0" />
            <span className="min-w-0 break-words">{span.statusMessage}</span>
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs sm:grid-cols-3">
        <Detail label="Service">{span["service.name"] ?? "—"}</Detail>
        <Detail label="Duration">{formatDuration(span.durationMs)}</Detail>
        <Detail label="Offset">{formatDuration(span.offsetMs)}</Detail>
        <Detail label="Start">{span.startTime}</Detail>
        <Detail label="Span id">{span.span_id}</Detail>
        <Detail label="Parent">{span.parent_span_id ?? "— (root)"}</Detail>
        {span.orphan && (
          <Detail label="Note">
            <span className="text-warn">Parent span not received — shown under the root</span>
          </Detail>
        )}
      </div>

      {Object.keys(attributes).length > 0 && (
        <Section title="Attributes" meta={`${Object.keys(attributes).length} keys`}>
          <JsonViewer data={attributes} />
        </Section>
      )}

      {events.length > 0 && (
        <Section title="Events" meta={`${events.length}`}>
          <JsonViewer data={events} />
        </Section>
      )}

      <Section title="Logs emitted in this span" meta={logs.data ? `${logs.data.items.length} lines` : undefined}>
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
          <ul className="-mx-1 divide-y divide-border">
            {(logs.data?.items ?? []).map((hit) => (
              <li key={hit.id} className="flex items-start gap-2 px-1 py-1.5">
                <StatusPill
                  status={severityTone(hit.source.severity)}
                  className="w-[52px] justify-center lowercase"
                >
                  {str(hit.source.severity) || "info"}
                </StatusPill>
                <span className="shrink-0 pt-0.5 text-[11px] tabular-nums text-fg-subtle">
                  {str(hit.source["@timestamp"]).slice(11, 23)}
                </span>
                <span className="tabular-nums min-w-0 break-words pt-0.5 text-[11px] text-foreground">
                  {str(hit.source.body)}
                </span>
              </li>
            ))}
          </ul>
        </QueryState>
      </Section>
    </div>
  );
}

/** Hairline-topped section: title left, subtle meta right. */
function Section({ title, meta, children }: { title: string; meta?: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-border pt-3">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="font-medium text-foreground">{title}</span>
        {meta && <span className="tabular-nums text-[11px] text-fg-subtle">{meta}</span>}
      </div>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] text-fg-subtle">{label}</p>
      <div className="break-words tabular-nums text-foreground">{children}</div>
    </div>
  );
}
