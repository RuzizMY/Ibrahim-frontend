"use client";

// PLAN_7 T3 — one trace: waterfall, span detail, correlated logs.
//
// The trace's own logs (every span, not just the selected one) sit below the
// waterfall, so "what happened during this request" is answerable without picking
// a span first — which is usually how an incident starts.

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Inbox, RefreshCw } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { Eyebrow, Frame, KpiRow, KpiTile, Meta, Pill, StatusPill } from "@/components/ops";
import { SpanDetail, severityTone } from "@/components/telemetry/SpanDetail";
import { TraceWaterfall, formatDuration, serviceColour } from "@/components/telemetry/TraceWaterfall";
import { Button } from "@/components/ui/button";
import { useTrace, useTraceLogs } from "@/hooks/api/useTelemetry";
import type { TraceSpan } from "@/lib/api/endpoints/telemetry";
import { useAuthStore } from "@/lib/auth-store";

const str = (v: unknown): string =>
  v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

export default function TraceDetailPage() {
  const params = useParams<{ traceId: string }>();
  const traceId = params?.traceId ?? "";
  const trace = useTrace(traceId);
  const traceLogs = useTraceLogs(traceId);
  const [picked, setSelected] = useState<TraceSpan | null>(null);
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const ws = workspace?.slug ?? "workspace";
  const shortId = traceId.slice(0, 12);

  // land on the root span rather than an empty detail pane
  const selected = picked ?? trace.data?.spans[0] ?? null;

  const root = trace.data?.spans[0];
  const logItems = traceLogs.data?.items ?? [];

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link
            href="/traces"
            className="mb-2 inline-flex items-center gap-1 text-[11px] text-fg-subtle transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3" />
            All traces
          </Link>
          <div>
            <Eyebrow>telemetry · traces</Eyebrow>
          </div>
          <h1 className="mt-1.5 truncate text-2xl font-semibold tracking-tight tabular-nums">{traceId}</h1>
          {root && (
            <p className="mt-1 truncate text-[13px] text-muted-foreground">
              {root["service.name"] ?? "unknown"}
              <span className="text-fg-subtle"> → </span>
              {root.name || "(unnamed)"}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* PLAN_9 N7 — the assistant, already pointed at this trace */}
          <ExplainWithAssistant
            scope={{ kind: "trace", id: traceId, label: `Trace ${traceId.slice(0, 12)}` }}
            seed="Where did the time go in this trace?"
          />
          <Button variant="outline" size="sm" onClick={() => void trace.refetch()}>
            <RefreshCw className={`size-3.5 ${trace.isFetching ? "animate-spin" : ""}`} />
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
            <KpiRow className="md:grid-cols-5">
              <KpiTile label="Duration" value={formatDuration(trace.data.durationMs)} />
              <KpiTile label="Spans" value={trace.data.spanCount} />
              <KpiTile
                label="Errors"
                value={trace.data.errorCount}
                status={trace.data.errorCount > 0 ? "error" : "ok"}
              />
              <KpiTile label="Services" value={trace.data.services.length} />
              <KpiTile label="Started" value={trace.data.startTime.slice(11, 23)} unit="UTC" />
            </KpiRow>

            <div className="flex flex-wrap gap-1.5">
              {trace.data.services.map((s) => (
                <Pill key={s} className="gap-1.5 py-0 text-[11px] leading-5">
                  <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: serviceColour(s) }} />
                  {s}
                </Pill>
              ))}
            </div>

            {trace.data.spans.some((s) => s.orphan) && (
              <p className="flex items-center gap-1.5 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
                <AlertTriangle className="size-3.5 shrink-0" />
                Some spans arrived without their parent and are shown under the root. A partial trace is
                normal while a request is still in flight.
              </p>
            )}

            <div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Frame
                className="min-w-0"
                crumbs={[ws, "traces", shortId, "waterfall"]}
                right={<Meta parts={[`${trace.data.spanCount} spans`, formatDuration(trace.data.durationMs)]} />}
                bodyClassName="overflow-x-auto"
              >
                <TraceWaterfall
                  trace={trace.data}
                  selectedSpanId={selected?.span_id}
                  onSelect={setSelected}
                />
              </Frame>

              <Frame
                className="min-w-0"
                crumbs={[shortId, "span", selected?.span_id.slice(0, 8) ?? "—"]}
                right={selected ? <Meta parts={[formatDuration(selected.durationMs)]} /> : undefined}
              >
                {selected ? (
                  <SpanDetail span={selected} />
                ) : (
                  <p className="text-[13px] text-muted-foreground">Pick a span in the waterfall.</p>
                )}
              </Frame>
            </div>

            <Frame
              crumbs={[ws, "traces", shortId, "logs"]}
              right={traceLogs.data ? <Meta parts={[`${logItems.length} lines`]} /> : undefined}
            >
              <QueryState
                isLoading={traceLogs.isLoading}
                isError={traceLogs.isError}
                error={traceLogs.error}
                isEmpty={logItems.length === 0}
                emptyIcon={Inbox}
                emptyTitle="No correlated logs"
                emptyText="No log line carries this trace id. Instrument the logger with the active span context to link them."
                onRetry={() => void traceLogs.refetch()}
              >
                <ul className="-mx-1 divide-y divide-border">
                  {logItems.map((hit) => (
                    <li key={hit.id} className="flex items-start gap-3 px-1 py-1.5">
                      <StatusPill
                        status={severityTone(hit.source.severity)}
                        className="w-[52px] justify-center lowercase"
                      >
                        {str(hit.source.severity) || "info"}
                      </StatusPill>
                      <span className="shrink-0 pt-0.5 text-[11px] tabular-nums text-fg-subtle">
                        {str(hit.source["@timestamp"]).slice(11, 23)}
                      </span>
                      <span className="hidden shrink-0 pt-0.5 text-[11px] text-muted-foreground sm:inline">
                        {str(hit.source["service.name"])}
                      </span>
                      <span className="min-w-0 break-words pt-0.5 font-mono text-[11px] text-foreground">
                        {str(hit.source.body)}
                      </span>
                    </li>
                  ))}
                </ul>
              </QueryState>
            </Frame>
          </>
        )}
      </QueryState>
    </div>
  );
}
