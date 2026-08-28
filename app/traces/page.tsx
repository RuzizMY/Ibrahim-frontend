"use client";

// PLAN_7 T3 — the trace list. The signal Ibrahim has never had.
//
// Filters map one-to-one onto the read API's trace-level predicates: a trace is
// slow or broken as a whole, so "min duration" and "errors only" are applied to
// the assembled trace rather than to individual spans (see `traces.ts`).

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, BellPlus, GitBranch, Inbox, RefreshCw, Search } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { AlertRuleSheetHost, type AlertTarget } from "@/components/alerts/AlertRuleLauncher";
import { serviceColour, formatDuration } from "@/components/telemetry/TraceWaterfall";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTraceOperations, useTraceSearch } from "@/hooks/api/useTelemetry";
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

export default function TracesPage() {
  const [range, setRange] = useState("now-1h");
  const [service, setService] = useState(ANY);
  const [operation, setOperation] = useState(ANY);
  const [minDuration, setMinDuration] = useState("0");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [text, setText] = useState("");
  /** the rule being built from the filters on screen */
  const [alertTarget, setAlertTarget] = useState<AlertTarget | null>(null);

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
    <div className="space-y-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Traces</h1>
          <p className="text-sm text-muted-foreground">
            Distributed traces from applications shipping OTLP to this workspace.
          </p>
        </div>
        <div className="flex items-center gap-2">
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
            <BellPlus className="mr-1.5 h-3.5 w-3.5" />
            Alert on these spans
          </Button>
          <Button variant="outline" size="sm" onClick={() => void traces.refetch()}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${traces.isFetching ? "animate-spin" : ""}`} />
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

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Filters</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-9 pl-9 font-mono text-sm"
              placeholder="Search span names and attributes…"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>

          <Select value={service} onValueChange={(v) => { setService(v ?? ANY); setOperation(ANY); }}>
            <SelectTrigger className="h-9 w-48">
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
            <SelectTrigger className="h-9 w-56">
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
            <SelectTrigger className="h-9 w-40">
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
            <SelectTrigger className="h-9 w-44">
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

          <Button
            variant={errorsOnly ? "default" : "outline"}
            size="sm"
            className="h-9"
            onClick={() => setErrorsOnly((v) => !v)}
          >
            <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
            Errors only
          </Button>
        </CardContent>
      </Card>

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
        <div className="divide-y divide-border/60 overflow-hidden rounded-md border border-border/60">
          {items.map((trace) => (
            <Link
              key={trace.traceId}
              href={`/traces/${trace.traceId}`}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-3 hover:bg-muted/50"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: serviceColour(trace.rootService ?? undefined) }}
                  />
                  <span className="truncate text-sm font-medium">
                    {trace.rootService ?? "unknown"}
                    <span className="text-muted-foreground"> · </span>
                    <span className="font-mono">{trace.rootOperation ?? "(no root span)"}</span>
                  </span>
                  {trace.errorCount > 0 && (
                    <Badge variant="outline" className="border-destructive text-destructive">
                      {trace.errorCount} error{trace.errorCount === 1 ? "" : "s"}
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-mono">{trace.traceId.slice(0, 16)}…</span>
                  <span>{trace.spanCount} spans</span>
                  <span>{trace.services.length} services</span>
                  <span>{relativeTime(trace.startTime)}</span>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-mono text-sm tabular-nums">{formatDuration(trace.durationMs)}</div>
                <div className="flex justify-end gap-1 pt-1">
                  {trace.services.slice(0, 5).map((s) => (
                    <span
                      key={s}
                      title={s}
                      className="h-1.5 w-4 rounded-full"
                      style={{ backgroundColor: serviceColour(s) }}
                    />
                  ))}
                </div>
              </div>
            </Link>
          ))}
        </div>
        <p className="pt-2 text-xs text-muted-foreground">
          <GitBranch className="mr-1 inline h-3 w-3" />
          {traces.data?.total ?? 0} traces matched in this window.
        </p>
      </QueryState>
    </div>
  );
}
