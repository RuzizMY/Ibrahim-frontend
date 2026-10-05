"use client";

// K6_TESTING L2 — what the watched system was doing while a run pushed on it:
// traces and error logs of the service, the application's metrics, the host's.
//
// Every panel is a read the platform already had, bounded to the run's window.
// What ties a trace to this run is TIME and SERVICE, nothing stronger — a span
// carries the run id only if the application copies the `X-Ibrahim-Test-Run`
// header onto it — so the wording throughout is "during", never "caused by".
import { useMemo } from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Notice, Panel, StatusDot } from "@/components/ops";
import { useAppMetrics, useApplication } from "@/hooks/api/useApplications";
import { useInfraNode, useNodeMetrics } from "@/hooks/api/useInfra";
import { useLogSearch, useTraceSearch } from "@/hooks/api/useTelemetry";
import type { AppMetricKey } from "@/lib/api/endpoints/applications";
import type { NodeMetric } from "@/lib/api/endpoints/infra";
import type { LoadTestRun, LoadTestWatch } from "@/lib/api/endpoints/loadtests";
import { normalizePoints } from "@/lib/infra-format";
import { rangeCovering, windowStats } from "@/lib/loadtest-compare";
import { fmtCount, fmtMs } from "./shared";

interface RunWindow {
  from: string;
  to: string;
  fromMs: number;
  toMs: number;
  /** the relative range the metric charts must be asked for to reach this window; null = too old */
  range: ReturnType<typeof rangeCovering>;
}

const OPEN = "inline-flex items-center gap-1 text-fg-subtle hover:text-foreground";

function TracesPanel({ service, window, slowerThanMs }: { service: string; window: RunWindow; slowerThanMs: number | null }) {
  const errors = useTraceSearch({ service, from: window.from, to: window.to, errorsOnly: true, limit: 6 });
  const slow = useTraceSearch({ service, from: window.from, to: window.to, minDurationMs: slowerThanMs ?? 0, limit: 6 });
  const list = (title: string, query: typeof errors, empty: string) => (
    <div className="min-w-0 space-y-1.5">
      <p className="text-[11px] text-fg-subtle">
        {title}
        {query.data ? <span className="ml-1.5 tabular-nums">{fmtCount(query.data.total)}</span> : null}
      </p>
      {query.isError ? (
        // a refused or failed read is not "no traces"
        <p className="text-xs text-error">Could not read traces for this window.</p>
      ) : query.isLoading ? (
        <p className="text-xs text-fg-subtle">Loading…</p>
      ) : (query.data?.items.length ?? 0) === 0 ? (
        <p className="text-xs text-fg-subtle">{empty}</p>
      ) : (
        <ul className="space-y-1">
          {[...(query.data?.items ?? [])]
            .sort((a, b) => b.durationMs - a.durationMs)
            .map((trace) => (
              <li key={trace.traceId}>
                <Link href={`/traces/${trace.traceId}`} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-elev-3">
                  <StatusDot status={trace.errorCount > 0 ? "error" : "ok"} />
                  <span className="min-w-0 flex-1 truncate text-foreground">{trace.rootOperation ?? trace.traceId.slice(0, 16)}</span>
                  <span className="shrink-0 tabular-nums text-fg-subtle">{trace.spanCount} spans</span>
                  <span className="w-16 shrink-0 text-right tabular-nums text-muted-foreground">{fmtMs(trace.durationMs)}</span>
                </Link>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
  return (
    <Panel
      title={`Traces of ${service}`}
      meta={
        <Link href="/traces" className={OPEN}>
          traces <ExternalLink className="size-3" />
        </Link>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        {list("With an error", errors, "No trace of this service recorded an error during the run.")}
        {list(
          slowerThanMs != null ? `Slower than this run's p95 (${fmtMs(slowerThanMs)})` : "Recorded during the run",
          slow,
          "No trace of this service in this window. Either none was slow, or the service sends no traces.",
        )}
      </div>
    </Panel>
  );
}

function LogsPanel({ service, window }: { service: string; window: RunWindow }) {
  const query = useLogSearch({
    from: window.from,
    to: window.to,
    filters: [
      { field: "service.name", op: "eq", value: service },
      { field: "severity", op: "in", value: "ERROR,FATAL" },
    ],
    sorts: [{ field: "@timestamp", direction: "desc" }],
    limit: 8,
  });
  const items = query.data?.items ?? [];
  return (
    <Panel
      title={`Error logs of ${service}`}
      meta={
        <Link href={`/logs?service=${encodeURIComponent(service)}`} className={OPEN}>
          {query.data ? `${fmtCount(query.data.total)} in window · ` : ""}logs <ExternalLink className="size-3" />
        </Link>
      }
    >
      {query.isError ? (
        <p className="text-xs text-error">Could not read logs for this window.</p>
      ) : query.isLoading ? (
        <p className="text-xs text-fg-subtle">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-fg-subtle">No error-level line from this service during the run.</p>
      ) : (
        <ul className="space-y-1">
          {items.map((hit) => (
            <li key={hit.id} className="flex gap-2 text-xs">
              <span className="shrink-0 tabular-nums text-fg-subtle">{new Date(String(hit.source["@timestamp"] ?? "")).toLocaleTimeString()}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground" title={String(hit.source.body ?? "")}>
                {String(hit.source.body ?? "")}
              </span>
            </li>
          ))}
        </ul>
      )}
      {query.data?.partial && <p className="mt-2 text-[11px] text-warn">The search was cut short — this is not every line.</p>}
    </Panel>
  );
}

/** One measured series inside the window: its peak and its mean, or why there is neither. */
function StatRow({ label, stats, format, absent }: { label: string; stats: ReturnType<typeof windowStats>; format: (v: number) => string; absent: string }) {
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="w-28 shrink-0 text-fg-subtle">{label}</span>
      {stats ? (
        <>
          <span className="tabular-nums text-foreground">peak {format(stats.peak)}</span>
          <span className="tabular-nums text-muted-foreground">average {format(stats.avg)}</span>
          <span className="ml-auto tabular-nums text-fg-subtle">{stats.samples} samples</span>
        </>
      ) : (
        <span className="text-fg-subtle">{absent}</span>
      )}
    </div>
  );
}

const APP_SERIES: Array<{ key: AppMetricKey; label: string; format: (v: number) => string }> = [
  { key: "latency", label: "Latency (p95)", format: (v) => fmtMs(v) },
  { key: "requests", label: "Requests", format: (v) => fmtCount(v) },
  { key: "errors", label: "Errors", format: (v) => fmtCount(v) },
  { key: "cpu", label: "CPU", format: (v) => `${Math.round(v)}m` },
  { key: "memory", label: "Memory", format: (v) => `${(v / 1024 / 1024).toFixed(0)} MB` },
  { key: "instances", label: "Instances", format: (v) => String(Math.round(v)) },
  { key: "restarts", label: "Restarts", format: (v) => String(Math.round(v)) },
];

function AppPanel({ appId, window }: { appId: string; window: RunWindow }) {
  const range = window.range;
  const app = useApplication(appId);
  const metrics = useAppMetrics(range ? appId : null, range ? { range } : undefined);
  const name = app.data?.name ?? "the application";
  return (
    <Panel
      title={`Application: ${name}`}
      meta={
        <Link href={`/apps/${appId}/metrics`} className={OPEN}>
          metrics, with this run shaded <ExternalLink className="size-3" />
        </Link>
      }
    >
      {!range ? (
        <p className="text-xs text-fg-subtle">This run is older than the seven days the application charts reach back.</p>
      ) : metrics.isError ? (
        <p className="text-xs text-error">Could not read the application&apos;s metrics.</p>
      ) : !metrics.data ? (
        <p className="text-xs text-fg-subtle">Loading…</p>
      ) : (
        <div className="space-y-1.5">
          {APP_SERIES.map((series) => (
            <StatRow
              key={series.key}
              label={series.label}
              format={series.format}
              stats={windowStats(
                (metrics.data.series[series.key] ?? []).map((p) => ({ ts: Date.parse(p.time), value: p.value })),
                window.fromMs,
                window.toMs,
              )}
              // "nothing collects this" and "no sample landed in the window" are different answers
              absent={metrics.data.sources[series.key] === "none" ? "nothing measures this yet" : "no sample during the run"}
            />
          ))}
        </div>
      )}
    </Panel>
  );
}

const NODE_SERIES: Array<{ key: NodeMetric; label: string }> = [
  { key: "cpu", label: "CPU" },
  { key: "memory", label: "Memory" },
  { key: "disk", label: "Disk" },
];

function NodeStat({ nodeId, metric, label, range, window }: { nodeId: string; metric: NodeMetric; label: string; range: NonNullable<RunWindow["range"]>; window: RunWindow }) {
  const query = useNodeMetrics(nodeId, { metric, range });
  const stats = useMemo(() => windowStats(normalizePoints(query.data?.points ?? []), window.fromMs, window.toMs), [query.data, window.fromMs, window.toMs]);
  return (
    <StatRow
      label={label}
      stats={stats}
      format={(v) => `${v.toFixed(1)}%`}
      absent={query.isError ? "could not be read" : query.isLoading ? "loading…" : "no sample during the run"}
    />
  );
}

function NodePanel({ nodeId, window }: { nodeId: string; window: RunWindow }) {
  const range = window.range;
  const node = useInfraNode(nodeId);
  return (
    <Panel
      title={`Host: ${node.data?.name ?? "the node"}`}
      meta={
        <Link href={`/infrastructure/nodes/${nodeId}`} className={OPEN}>
          host charts, with this run marked <ExternalLink className="size-3" />
        </Link>
      }
    >
      {!range ? (
        <p className="text-xs text-fg-subtle">This run is older than the seven days the host charts reach back.</p>
      ) : (
        <div className="space-y-1.5">
          {NODE_SERIES.map((series) => (
            <NodeStat key={series.key} nodeId={nodeId} metric={series.key} label={series.label} range={range} window={window} />
          ))}
        </div>
      )}
    </Panel>
  );
}

export const watchesAnything = (watch: LoadTestWatch | undefined): boolean =>
  !!watch && (!!watch.service.trim() || !!watch.appId || !!watch.nodeId || !!watch.serviceId);

export function RunCorrelation({ run, active }: { run: LoadTestRun; active: boolean }) {
  const watch = run.definition.watch;
  // A finished run's window is fixed. A live one ends "now", rounded to the
  // half minute so the queries below are not re-keyed on every render.
  const window = useMemo<RunWindow | null>(() => {
    if (!run.startedAt) return null;
    const fromMs = Date.parse(run.startedAt);
    const toMs = run.finishedAt ? Date.parse(run.finishedAt) : Math.ceil(Date.now() / 30_000) * 30_000;
    return { from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString(), fromMs, toMs, range: rangeCovering(fromMs, Date.now()) };
    // `active` re-evaluates the open end each time the run reports a change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.startedAt, run.finishedAt, active, run.series.length]);

  if (!watchesAnything(watch)) {
    return (
      <Notice tone="info">
        <span>
          This test watches nothing, so there is nothing to read beside its numbers. Name the service, application or host it
          loads under <Link href={`/performance/tests/${run.testId}`} className="underline underline-offset-2">the test → What to watch</Link>,
          and the next run shows their traces, logs and metrics here.
        </span>
      </Notice>
    );
  }
  if (!window) return null;

  const service = watch.service.trim();
  return (
    <div className="space-y-3">
      <p className="text-xs text-fg-subtle">
        What the watched system recorded between {new Date(window.fromMs).toLocaleTimeString()} and{" "}
        {new Date(window.toMs).toLocaleTimeString()}. Matched to this run by time{service ? " and service" : ""} — it happened during
        the test, which is not proof the test caused it.
      </p>
      {service && <TracesPanel service={service} window={window} slowerThanMs={run.summary?.latency.p95 ?? null} />}
      {service && <LogsPanel service={service} window={window} />}
      <div className="grid gap-3 lg:grid-cols-2">
        {watch.appId && <AppPanel appId={watch.appId} window={window} />}
        {watch.nodeId && <NodePanel nodeId={watch.nodeId} window={window} />}
      </div>
      {watch.serviceId && (
        <p className="text-xs text-fg-subtle">
          This run is marked on the panels of{" "}
          <Link href={`/observe/${watch.serviceId}`} className="underline underline-offset-2">
            the monitored service
          </Link>
          .
        </p>
      )}
    </div>
  );
}
