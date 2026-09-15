"use client";

// DATADOG_IMPLT_2 O2 — ingest guards, from the workspace's side.
//
// Three questions, one card each: how much has this workspace sent today against what
// it is allowed; which metrics are growing series the store will have to carry; and
// which labels are stripped at ingest because a human decided they should not be a
// dimension.
//
// Limits are shown, never edited here — a workspace raising its own quota would make
// the quota a suggestion. Drop rules are the workspace's own policy over its own data,
// so an admin edits them. Cardinality only ever WARNS: an estimate cannot say which
// series is the new one, so nothing is dropped until someone adds a rule.
//
// DATADOG_IMPLT_2 O3 adds two more: how long each signal is kept — configured beside what
// Elasticsearch actually applied, since a retention that never reached a stream is a promise
// nothing keeps — and what share of agentless traces this workspace keeps.

import { useState } from "react";
import {
  AlertTriangle,
  Archive,
  BarChart3,
  Filter,
  Gauge,
  Loader2,
  Plus,
  ShieldCheck,
  Tags,
  Trash2,
} from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  usePutTelemetryDropLabels,
  usePutTelemetrySampling,
  useTelemetryCardinality,
  useTelemetryDropLabels,
  useTelemetryRetention,
  useTelemetrySampling,
  useTelemetryUsage,
} from "@/hooks/api/useTelemetry";
import { isApiError } from "@/lib/api";
import type {
  CardinalityMetric,
  DropLabelRule,
  AppliedLifecycle,
  IngestRefusalCounts,
  ResolvedTelemetryLimit,
  TelemetrySignalName,
} from "@/lib/api/endpoints/telemetry";
import { useAuthStore } from "@/lib/auth-store";

const SIGNALS: TelemetrySignalName[] = ["logs", "traces", "metrics"];

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = n / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

const formatCount = (n: number) => n.toLocaleString();

const totalOf = (counts: IngestRefusalCounts) =>
  Object.values(counts).reduce(
    (sum, bySignal) => sum + Object.values(bySignal ?? {}).reduce((s, n) => s + (n ?? 0), 0),
    0,
  );

function useIsWorkspaceAdmin(): boolean {
  const workspaces = useAuthStore((s) => s.workspaces);
  const activeId = useAuthStore((s) => s.activeWorkspaceId);
  const role = workspaces.find((w) => w.id === activeId)?.role;
  return role === "admin" || role === "owner";
}

export function TelemetryLimitsPanel() {
  return (
    <div className="space-y-6 p-8">
      <UsageCard />
      <RetentionCard />
      <SamplingCard />
      <CardinalityCard />
      <DropRulesCard />
    </div>
  );
}

// ─── usage ────────────────────────────────────────────────────────────────────

function LimitSource({ limit }: { limit: ResolvedTelemetryLimit }) {
  return (
    <span className="text-[10px] text-muted-foreground">
      {limit.source === "workspace" ? "set for this workspace" : "deployment default"}
    </span>
  );
}

function Meter({ used, limit }: { used: number; limit: number | null }) {
  if (limit === null) return <div className="h-1.5 rounded-full bg-muted" />;
  const pct = Math.min(100, (used / limit) * 100);
  const tone = pct >= 100 ? "bg-destructive" : pct >= 80 ? "bg-amber-500" : "bg-primary";
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
      <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function UsageCard() {
  const q = useTelemetryUsage(7);
  const data = q.data;
  const today = data?.days[0];
  const refusedToday = today ? totalOf(today.refused) : 0;
  const wouldToday = today ? totalOf(today.wouldRefuse) : 0;

  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      {data && today && (
        <Card className="max-w-4xl">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Gauge className="h-4 w-4" />
                Ingest today
              </CardTitle>
              {data.enforced ? (
                <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                  limits enforced
                </Badge>
              ) : (
                <Badge variant="outline" className="border-amber-500 text-amber-500">
                  counting only — nothing is refused
                </Badge>
              )}
            </div>
            <CardDescription className="text-xs">
              Decoded bytes and records across every ingest path — OTLP over HTTP or gRPC, and plain
              log batches. The day resets at 00:00 UTC.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium">
                  {formatBytes(today.bytes)}
                  <span className="text-muted-foreground">
                    {" "}
                    of {data.limits.bytesPerDay.value === null ? "unlimited" : formatBytes(data.limits.bytesPerDay.value)}
                  </span>
                </span>
                <LimitSource limit={data.limits.bytesPerDay} />
              </div>
              <Meter used={today.bytes} limit={data.limits.bytesPerDay.value} />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {SIGNALS.map((signal) => (
                <div key={signal} className="rounded-md border border-border/60 p-3">
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{signal}</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">{formatBytes(today.signals[signal].bytes)}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {formatCount(today.signals[signal].records)} records
                  </p>
                </div>
              ))}
            </div>

            <div className="grid gap-3 text-xs sm:grid-cols-3">
              <LimitLine
                label="Records per second, per signal"
                limit={data.limits.recordsPerSecond}
                render={formatCount}
              />
              <LimitLine label="Bytes per second, per signal" limit={data.limits.bytesPerSecond} render={formatBytes} />
              <LimitLine label="Metric series per day (soft)" limit={data.limits.metricSeriesPerDay} render={formatCount} />
            </div>

            {refusedToday > 0 && (
              <p className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {formatCount(refusedToday)} batch{refusedToday === 1 ? " was" : "es were"} refused today (
                {describeCounts(today.refused)}). Shippers retry after the delay they were given.
              </p>
            )}
            {wouldToday > 0 && (
              <p className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {formatCount(wouldToday)} batch{wouldToday === 1 ? " was" : "es were"} over a limit today (
                {describeCounts(today.wouldRefuse)}) and admitted because enforcement is off. Once it is on, these get
                429.
              </p>
            )}

            {data.days.length > 1 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-left text-muted-foreground">
                    <tr className="border-b border-border/60">
                      <th className="py-1.5 font-medium">Day (UTC)</th>
                      {SIGNALS.map((s) => (
                        <th key={s} className="py-1.5 text-right font-medium capitalize">
                          {s}
                        </th>
                      ))}
                      <th className="py-1.5 text-right font-medium">Total</th>
                      <th className="py-1.5 text-right font-medium">Over limit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.days.map((day) => {
                      const over = totalOf(day.refused) + totalOf(day.wouldRefuse);
                      return (
                        <tr key={day.day} className="border-b border-border/40 last:border-0">
                          <td className="py-1.5 font-mono">{day.day}</td>
                          {SIGNALS.map((s) => (
                            <td key={s} className="py-1.5 text-right tabular-nums text-muted-foreground">
                              {formatBytes(day.signals[s].bytes)}
                            </td>
                          ))}
                          <td className="py-1.5 text-right tabular-nums">{formatBytes(day.bytes)}</td>
                          <td className={`py-1.5 text-right tabular-nums ${over ? "text-amber-500" : "text-muted-foreground"}`}>
                            {formatCount(over)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <p className="text-[11px] text-muted-foreground">
              Limits are set by whoever operates this deployment, not from this page.
            </p>
          </CardContent>
        </Card>
      )}
    </QueryState>
  );
}

function describeCounts(counts: IngestRefusalCounts): string {
  const parts: string[] = [];
  for (const [code, bySignal] of Object.entries(counts)) {
    const label = code === "ingest_quota_exceeded" ? "daily quota" : "rate limit";
    for (const [signal, n] of Object.entries(bySignal ?? {})) parts.push(`${n} ${signal} · ${label}`);
  }
  return parts.join(", ");
}

function LimitLine({
  label,
  limit,
  render,
}: {
  label: string;
  limit: ResolvedTelemetryLimit;
  render: (n: number) => string;
}) {
  return (
    <div className="rounded-md border border-border/60 px-3 py-2">
      <p className="text-muted-foreground">{label}</p>
      <p className="font-medium tabular-nums">{limit.value === null ? "unlimited" : render(limit.value)}</p>
      <LimitSource limit={limit} />
    </div>
  );
}

// ─── retention ───────────────────────────────────────────────────────────────

const UNITS: Record<string, [string, string]> = {
  d: ["day", "days"],
  h: ["hour", "hours"],
  m: ["minute", "minutes"],
  s: ["second", "seconds"],
};

function formatRetention(value: string | null): string {
  if (value === null) return "forever";
  const m = /^(\d+)([dhms])$/.exec(value);
  if (!m) return value;
  const n = Number(m[1]);
  return `${n} ${UNITS[m[2]][n === 1 ? 0 : 1]}`;
}

function AppliedBadge({ configured, applied }: { configured: string | null; applied: AppliedLifecycle }) {
  if (!applied.exists) {
    return (
      <Badge variant="outline" className="border-border/60 text-[10px] text-muted-foreground">
        stream not created yet
      </Badge>
    );
  }
  if (applied.managed && applied.retention === configured) {
    return (
      <Badge variant="outline" className="border-emerald-500 text-[10px] text-emerald-500">
        applied
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-amber-500 text-[10px] text-amber-500">
      {applied.managed ? `cluster says ${formatRetention(applied.retention)}` : "not applied"}
    </Badge>
  );
}

function RetentionCard() {
  const q = useTelemetryRetention();
  const data = q.data;

  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      {data && (
        <Card className="max-w-4xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Archive className="h-4 w-4" />
              Retention
            </CardTitle>
            <CardDescription className="text-xs">
              How long each signal is kept before Elasticsearch deletes it. Set by whoever operates this deployment;
              the right-hand column is what the cluster reports, not what was asked for.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!data.reachable && (
              <p className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Elasticsearch is unreachable, so what is actually applied cannot be read right now.
              </p>
            )}
            {data.reachable && !data.supported && (
              <p className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Elasticsearch {data.esVersion ?? "(unknown version)"} has no data stream lifecycle — it needs{" "}
                {data.minVersion} or later. Nothing below expires; documents are kept until deleted by hand.
              </p>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground">
                  <tr className="border-b border-border/60">
                    <th className="py-1.5 font-medium">Signal</th>
                    <th className="py-1.5 font-medium">Stream</th>
                    <th className="py-1.5 font-medium">Kept for</th>
                    <th className="py-1.5 text-right font-medium">In the cluster</th>
                  </tr>
                </thead>
                <tbody>
                  {data.signals.map((row) => {
                    // this workspace's logs may live in a tier stream rather than the default one
                    const tier = row.signal === "logs" && data.logs.stream !== row.stream
                      ? data.tiers.find((t) => t.stream === data.logs.stream)
                      : undefined;
                    const stream = tier?.stream ?? row.stream;
                    const configured = tier ? tier.tier : row.configured;
                    const applied = tier?.applied ?? row.applied;
                    return (
                      <tr key={row.signal} className="border-b border-border/40 last:border-0">
                        <td className="py-1.5 capitalize">{row.signal}</td>
                        <td className="py-1.5 font-mono text-muted-foreground">{stream}</td>
                        <td className="py-1.5 tabular-nums">{formatRetention(configured)}</td>
                        <td className="py-1.5 text-right">
                          {data.reachable && data.supported ? (
                            <AppliedBadge configured={configured} applied={applied} />
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {data.logs.tier && !data.logs.tierUnknown && (
              <p className="text-[11px] text-muted-foreground">
                This workspace is on the <span className="font-mono">{data.logs.tier}</span> log tier. A tier change
                applies to logs written from then on; lines already stored expire on their old stream&apos;s schedule.
              </p>
            )}
            {data.logs.tierUnknown && (
              <p className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                This workspace is assigned the log tier &ldquo;{data.logs.tier}&rdquo;, which this deployment does not
                define ({data.tiers.map((t) => t.tier).join(", ") || "no tiers"}). Its logs go to the default stream
                until the tier is corrected.
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              Keeping data past these windows is an Elasticsearch snapshot to object storage, run by the operator.
            </p>
          </CardContent>
        </Card>
      )}
    </QueryState>
  );
}

// ─── sampling ────────────────────────────────────────────────────────────────

function SamplingCard() {
  const q = useTelemetrySampling();
  const putSampling = usePutTelemetrySampling();
  const isAdmin = useIsWorkspaceAdmin();
  const [draft, setDraft] = useState<string | null>(null);
  const current = q.data?.traces.percent ?? null;
  const value = draft ?? (current === null ? "" : String(current));
  const pct = Number(value);
  const valid = value.trim() !== "" && Number.isFinite(pct) && pct >= 0 && pct <= 100;

  const save = (tracePercent: number | null) =>
    putSampling.mutate(tracePercent, {
      onSuccess: () => {
        setDraft(null);
        toast.success(
          tracePercent === null || tracePercent >= 100
            ? "Every agentless trace is kept again."
            : `Keeping ${tracePercent}% of agentless traces, plus every error, from the next batch on.`,
        );
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save the sampling policy"),
    });

  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      {q.data && (
        <Card className="max-w-4xl">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Filter className="h-4 w-4" />
                Trace sampling — apps without an agent
              </CardTitle>
              {current === null || current >= 100 ? (
                <Badge variant="outline" className="border-border/60 text-muted-foreground">
                  every trace kept
                </Badge>
              ) : (
                <Badge variant="outline" className="border-amber-500 text-amber-500">
                  keeping {current}% + errors
                </Badge>
              )}
            </div>
            <CardDescription className="text-xs">
              Applies to spans an application sends straight to Ibrahim with a token. A trace is kept or left out as a
              whole, and every span with an error status is always kept. Each stored span records the rate it was kept
              at (<span className="font-mono">sample_rate</span>), so counts can be scaled back up.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isAdmin ? (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={value}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="100"
                  className="h-8 w-28 text-xs"
                  aria-label="Percent of traces to keep"
                />
                <span className="text-xs text-muted-foreground">% of traces kept</span>
                <Button
                  size="sm"
                  className="h-8 text-xs"
                  disabled={!valid || pct === current || putSampling.isPending}
                  onClick={() => save(pct)}
                >
                  {putSampling.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save
                </Button>
                {current !== null && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={putSampling.isPending}
                    onClick={() => save(null)}
                  >
                    Keep everything
                  </Button>
                )}
              </div>
            ) : (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5" />
                Only a workspace admin can change sampling.
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              What this cannot do: keep a whole trace because one of its spans was slow. That needs every span held
              until the trace ends, and the plane does not buffer. Hosts running the agent sample on the host instead,
              where slow traces can be kept — Infrastructure → a node → Collectors → Trace sampling.
            </p>
          </CardContent>
        </Card>
      )}
    </QueryState>
  );
}

// ─── cardinality ─────────────────────────────────────────────────────────────

function CardinalityCard() {
  const q = useTelemetryCardinality();
  const rulesQ = useTelemetryDropLabels();
  const putRules = usePutTelemetryDropLabels();
  const isAdmin = useIsWorkspaceAdmin();
  const data = q.data;

  const drop = (metric: string, label: string) => {
    const current = rulesQ.data?.rules ?? [];
    putRules.mutate([...current, { metric, label }], {
      onSuccess: () => toast.success(`${label} is stripped from ${metric} from the next batch on.`),
      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not add the drop rule"),
    });
  };

  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      {data && (
        <Card className="max-w-4xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <BarChart3 className="h-4 w-4" />
              Metric cardinality
            </CardTitle>
            <CardDescription className="text-xs">
              Estimated distinct series today (UTC {data.day}). A label whose values are ids — a request, a
              session, a user — turns one metric into one series per request. Estimates are within about 1%.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium tabular-nums">
                  {formatCount(data.estimate)} series
                  <span className="text-muted-foreground">
                    {" "}
                    · soft limit {data.limit === null ? "none" : formatCount(data.limit)}
                  </span>
                </span>
                <span className="text-[10px] text-muted-foreground">{formatCount(data.trackedMetrics)} metrics</span>
              </div>
              <Meter used={data.estimate} limit={data.limit} />
            </div>

            {data.exceeded && (
              <p className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Past the soft limit. Nothing is dropped automatically — an estimate cannot tell which series is the
                new one. Drop a label below that should not be a dimension.
              </p>
            )}
            {data.overflow && (
              <p className="text-[11px] text-muted-foreground">
                More metric names arrived today than are tracked individually; the rest share one estimate.
              </p>
            )}

            {data.metrics.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border/60 px-3 py-8 text-center">
                <BarChart3 className="h-5 w-5 text-muted-foreground" />
                <p className="text-sm font-medium">No metrics today</p>
                <p className="text-xs text-muted-foreground">
                  Series are counted as OTLP metrics arrive; host charts from the agent heartbeat are not included.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/40 rounded-md border border-border/60">
                {data.metrics.map((metric) => (
                  <MetricRow
                    key={metric.metric}
                    metric={metric}
                    canDrop={isAdmin}
                    pending={putRules.isPending}
                    onDrop={drop}
                  />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </QueryState>
  );
}

function MetricRow({
  metric,
  canDrop,
  pending,
  onDrop,
}: {
  metric: CardinalityMetric;
  canDrop: boolean;
  pending: boolean;
  onDrop: (metric: string, label: string) => void;
}) {
  const suspects = metric.labels.filter((l) => l.suspect && !l.dropped).length;
  const [open, setOpen] = useState(suspects > 0);

  return (
    <div className="px-3 py-2">
      <button type="button" className="flex w-full items-center gap-3 text-left" onClick={() => setOpen((v) => !v)}>
        <code className="flex-1 truncate font-mono text-xs">
          {metric.metric === "__overflow__" ? "(untracked metric names)" : metric.metric}
        </code>
        {suspects > 0 && (
          <Badge variant="outline" className="border-amber-500 text-[10px] text-amber-500">
            {suspects} id-like label{suspects === 1 ? "" : "s"}
          </Badge>
        )}
        <span className="text-xs tabular-nums text-muted-foreground">{formatCount(metric.series)} series</span>
      </button>

      {open && metric.labels.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 font-medium">Label</th>
                <th className="py-1 text-right font-medium">Values</th>
                <th className="py-1 pl-4 font-medium">Sample</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {metric.labels.map((label) => (
                <tr key={label.key} className="border-t border-border/30">
                  <td className="py-1.5 font-mono">{label.key}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatCount(label.values)}</td>
                  <td className="max-w-[16rem] truncate py-1.5 pl-4 font-mono text-muted-foreground" title={label.sample.join("\n")}>
                    {label.sample.slice(0, 2).join(", ")}
                  </td>
                  <td className="py-1.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {label.dropped ? (
                        <Badge variant="outline" className="border-border/60 text-[10px] text-muted-foreground">
                          dropped
                        </Badge>
                      ) : (
                        <>
                          {label.suspect && (
                            <Badge variant="outline" className="border-amber-500 text-[10px] text-amber-500">
                              {label.reason === "name" ? "id-shaped name" : "id-shaped values"}
                            </Badge>
                          )}
                          {canDrop && label.suspect && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 text-[11px]"
                              disabled={pending}
                              onClick={() => onDrop(metric.metric, label.key)}
                            >
                              Drop this label
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── drop rules ──────────────────────────────────────────────────────────────

function DropRulesCard() {
  const q = useTelemetryDropLabels();
  const putRules = usePutTelemetryDropLabels();
  const isAdmin = useIsWorkspaceAdmin();
  const [metric, setMetric] = useState("");
  const [label, setLabel] = useState("");
  const rules = q.data?.rules ?? [];

  const save = (next: DropLabelRule[], success: string, reset = false) =>
    putRules.mutate(next, {
      onSuccess: () => {
        toast.success(success);
        if (reset) {
          setMetric("");
          setLabel("");
        }
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save the drop rules"),
    });

  const add = () => {
    const rule = { metric: metric.trim(), label: label.trim() };
    if (!rule.metric || !rule.label) return;
    save([...rules, rule], `${rule.label} is stripped from ${rule.metric} from the next batch on.`, true);
  };

  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      <Card className="max-w-4xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Tags className="h-4 w-4" />
            Label drop rules
          </CardTitle>
          <CardDescription className="text-xs">
            A matching label is removed at ingest, before the point is counted or stored — the metric keeps arriving,
            aggregated over that label. It applies to new data only; nothing already stored changes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isAdmin ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={metric}
                onChange={(e) => setMetric(e.target.value)}
                placeholder="metric or glob — http.server.*"
                className="h-8 min-w-[14rem] flex-1 font-mono text-xs"
                spellCheck={false}
              />
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    add();
                  }
                }}
                placeholder="label — request_id"
                className="h-8 w-48 font-mono text-xs"
                spellCheck={false}
              />
              <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={add} disabled={putRules.isPending}>
                {putRules.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Add rule
              </Button>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5" />
              Only a workspace admin can change drop rules.
            </p>
          )}

          {rules.length === 0 ? (
            <p className="rounded-md border border-dashed border-border/60 px-3 py-6 text-center text-xs text-muted-foreground">
              No rules — every label that arrives is kept.
            </p>
          ) : (
            <div className="divide-y divide-border/40 rounded-md border border-border/60">
              {rules.map((rule) => (
                <div key={`${rule.metric} ${rule.label}`} className="flex items-center gap-3 px-3 py-2 text-xs">
                  <code className="flex-1 truncate font-mono">{rule.metric}</code>
                  <span className="text-muted-foreground">drops</span>
                  <code className="w-40 truncate font-mono">{rule.label}</code>
                  {isAdmin && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove rule for ${rule.label} on ${rule.metric}`}
                      disabled={putRules.isPending}
                      onClick={() =>
                        save(
                          rules.filter((r) => r !== rule),
                          `${rule.label} is kept on ${rule.metric} again.`,
                        )
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </QueryState>
  );
}
