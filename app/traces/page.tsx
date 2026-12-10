"use client";

// PLAN_7 T3 — the trace list. The signal Ibrahim has never had.
//
// Filters map one-to-one onto the read API's trace-level predicates: a trace is
// slow or broken as a whole, so "min duration" and "errors only" are applied to
// the assembled trace rather than to individual spans (see `traces.ts`).

import { useMemo, useState } from "react";
import Link from "next/link";
import { BellPlus, Inbox, RefreshCw, Search } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { AlertRuleSheetHost, type AlertTarget } from "@/components/alerts/AlertRuleLauncher";
import { Eyebrow, FilterChips, Frame, Meta, StatusPill } from "@/components/ops";
import { QueryBarFeedback } from "@/components/telemetry/QueryBarFeedback";
import { QuerySyntaxHelp } from "@/components/telemetry/QuerySyntaxHelp";
import { serviceColour, formatDuration } from "@/components/telemetry/TraceWaterfall";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTraceOperations, useTraceSearch } from "@/hooks/api/useTelemetry";
import { useAuthStore } from "@/lib/auth-store";
import { relativeTime } from "@/lib/infra-format";

const RANGES = [
  { label: "Last 15 minutes", value: "now-15m" },
  { label: "Last 1 hour", value: "now-1h" },
  { label: "Last 24 hours", value: "now-24h" },
  { label: "Last 7 days", value: "now-7d" },
];

const MIN_DURATIONS = [
  { label: "Any duration", value: "0" },
  { label: "> 100 ms", value: "100" },
  { label: "> 500 ms", value: "500" },
  { label: "> 1 s", value: "1000" },
  { label: "> 5 s", value: "5000" },
];

const ANY = "__any__";

function readTraceParams(): { range: string; service: string; errorsOnly: boolean } {
  const fallback = { range: "now-1h", service: ANY, errorsOnly: false };
  if (typeof window === "undefined") return fallback;
  const params = new URLSearchParams(window.location.search);
  const range = params.get("range");
  return {
    range: range && RANGES.some((r) => r.value === range) ? range : range === "now-6h" ? "now-24h" : fallback.range,
    service: params.get("service") || ANY,
    errorsOnly: params.get("errors") === "1",
  };
}

export default function TracesPage() {
  // `?service=&range=&errors=1` — an application's context lands here already
  // scoped (docs/APPS.md). Read once off window so the page needs no Suspense.
  const [initial] = useState(readTraceParams);
  const [range, setRange] = useState(initial.range);
  const [service, setService] = useState(initial.service);
  const [operation, setOperation] = useState(ANY);
  const [minDuration, setMinDuration] = useState("0");
  const [errorsOnly, setErrorsOnly] = useState(initial.errorsOnly);
  const [text, setText] = useState("");
  /** the rule being built from the filters on screen */
  const [alertTarget, setAlertTarget] = useState<AlertTarget | null>(null);
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);

  // operations are scoped to the chosen service — a global operation list is
  // mostly other services' endpoints
  const picker = useTraceOperations(service === ANY ? undefined : service);

  const input = useMemo(
    () => ({
      from: range,
      q: text.trim() || undefined,
      service: service === ANY ? undefined : service,
      operation: operation === ANY ? undefined : operation,
      minDurationMs: Number(minDuration) || undefined,
      errorsOnly,
      limit: 50,
    }),
    [range, text, service, operation, minDuration, errorsOnly],
  );

  const traces = useTraceSearch(input);
  const items = traces.data?.items ?? [];

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>telemetry · traces</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Traces</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Distributed traces from applications shipping OTLP to this workspace.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* PLAN_7 × alerts — carry the filters on screen into a rule over the
              spans they match, rather than retyping them in the alert editor */}
          <Button
            variant="outline"
            size="sm"
            title="Create an alert rule over the spans these filters match"
            onClick={() =>
              setAlertTarget({
                telemetry: "traces",
                preset: {
                  q: text.trim() || undefined,
                  service: service === ANY ? undefined : service,
                  operation: operation === ANY ? undefined : operation,
                  name:
                    service === ANY ? "Trace error rate" : `${service} error rate`,
                  label: "the filters on screen",
                },
              })
            }
          >
            <BellPlus className="size-3.5" />
            Alert on these spans
          </Button>
          <Button variant="outline" size="sm" onClick={() => void traces.refetch()}>
            <RefreshCw className={`size-3.5 ${traces.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      <AlertRuleSheetHost
        target={alertTarget}
        rule={null}
        open={!!alertTarget}
        onOpenChange={(o) => {
          if (!o) setAlertTarget(null);
        }}
      />

      <Frame
        crumbs={[workspace?.slug ?? "workspace", "telemetry", "traces"]}
        description="One row per trace. Open one to see its spans."
        right={
          traces.data ? (
            <Meta parts={[`${traces.data.total} matched`, RANGES.find((r) => r.value === range)?.label.toLowerCase()]} />
          ) : undefined
        }
        bodyClassName="space-y-0 p-0 sm:p-0"
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5 sm:px-4">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              className="h-8 pl-8 text-[13px]"
              placeholder='Search span names… (e.g. checkout OR attributes.http.route:/api/*)'
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <QuerySyntaxHelp signal="traces" compact />

          <Select value={service} onValueChange={(v) => { setService(v ?? ANY); setOperation(ANY); }}>
            <SelectTrigger className="h-8 w-44 text-xs">
              <SelectValue placeholder="Service" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>All services</SelectItem>
              {(picker.data?.services ?? []).map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={operation} onValueChange={(v) => setOperation(v ?? ANY)}>
            <SelectTrigger className="h-8 w-52 text-xs">
              <SelectValue placeholder="Operation" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>All operations</SelectItem>
              {(picker.data?.operations ?? []).map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={minDuration} onValueChange={(v) => setMinDuration(v ?? "0")}>
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue placeholder="Duration" />
            </SelectTrigger>
            <SelectContent>
              {MIN_DURATIONS.map((d) => (
                <SelectItem key={d.value} value={d.value}>
                  {d.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={range} onValueChange={(v) => setRange(v ?? "now-1h")}>
            <SelectTrigger className="h-8 w-40 text-xs">
              <SelectValue placeholder="Range" />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {(traces.isError || traces.data?.warnings) && (
          <div className="border-b border-border px-3 py-2 sm:px-4">
            <QueryBarFeedback
              error={traces.error}
              warnings={traces.isError ? undefined : traces.data?.warnings}
              query={text.trim()}
            />
          </div>
        )}

        <FilterChips
          options={[
            { value: "all", label: "All traces" },
            { value: "errors", label: "Errors only" },
          ]}
          value={errorsOnly ? "errors" : "all"}
          onChange={(v) => setErrorsOnly(v === "errors")}
        />

        <div className="p-3 sm:p-4">
          <QueryState
            isLoading={traces.isLoading}
            isError={traces.isError}
            error={traces.error}
            isEmpty={items.length === 0}
            emptyIcon={Inbox}
            emptyTitle="No traces"
            emptyText="Nothing matched. Point an OTLP exporter at this workspace's ingest endpoint, or widen the time range."
            onRetry={() => void traces.refetch()}
          >
            <ul className="-mx-1">
              {items.map((trace) => (
                <li key={trace.traceId} className="border-b border-border last:border-b-0">
                  <Link
                    href={`/traces/${trace.traceId}`}
                    className="flex h-[52px] items-center gap-3 rounded-md px-2 text-[13px] transition-colors duration-200 hover:bg-elev-3"
                  >
                    <StatusPill
                      status={trace.errorCount > 0 ? "error" : "ok"}
                      className="w-[74px] shrink-0 justify-center"
                    >
                      {trace.errorCount > 0
                        ? `${trace.errorCount} error${trace.errorCount === 1 ? "" : "s"}`
                        : "ok"}
                    </StatusPill>
                    <div className="min-w-0 flex-1">
                      <p className="flex min-w-0 items-center gap-2 text-xs">
                        <span
                          aria-hidden
                          className="size-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: serviceColour(trace.rootService ?? undefined) }}
                        />
                        <span className="truncate text-foreground">
                          {trace.rootService ?? "unknown"}
                          <span className="text-fg-subtle"> → </span>
                          {trace.rootOperation ?? "(no root span)"}
                        </span>
                      </p>
                      <Meta
                        className="block truncate"
                        parts={[
                          `${trace.traceId.slice(0, 16)}…`,
                          `${trace.spanCount} spans`,
                          `${trace.services.length} services`,
                          relativeTime(trace.startTime),
                        ]}
                      />
                    </div>
                    <div className="hidden shrink-0 gap-1 sm:flex">
                      {trace.services.slice(0, 5).map((s) => (
                        <span
                          key={s}
                          title={s}
                          className="h-1.5 w-4 rounded-full"
                          style={{ backgroundColor: serviceColour(s) }}
                        />
                      ))}
                    </div>
                    <span className="w-16 shrink-0 text-right text-xs tabular-nums text-foreground">
                      {formatDuration(trace.durationMs)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </QueryState>
        </div>

        <p className="border-t border-border px-3 py-2 text-[11px] tabular-nums text-fg-subtle sm:px-4">
          {traces.data?.total ?? 0} traces matched in this window
          {items.length > 0 && ` · ${items.length} shown`}
        </p>
      </Frame>
    </div>
  );
}
