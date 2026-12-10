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

import { useState, type ReactNode } from "react";
import { AlertTriangle, BarChart3, ChevronDown, ChevronRight, Loader2, Plus, ShieldCheck, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { EmptyState, Frame, KpiTile, Meta, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  usePutTelemetryDropLabels,
  usePutTelemetrySampling,
  useTelemetryCardinality,
  useTelemetryDropLabels,
  useTelemetryRetention,
  useTelemetrySampling,
  useTelemetryStore,
  useTelemetryUsage,
} from "@/hooks/api/useTelemetry";
import { isApiError } from "@/lib/api";
import type {
  CardinalityMetric,
  DropLabelRule,
  AppliedLifecycle,
  IngestRefusalCounts,
  ResolvedTelemetryLimit,
  TelemetryBackup,
  TelemetryRetention,
  TelemetrySignalName,
  TelemetryStoreSignal,
} from "@/lib/api/endpoints/telemetry";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";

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
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      <UsageCard />
      <RetentionCard />
      <StoreCard />
      <SamplingCard />
      <CardinalityCard />
      <DropRulesCard />
    </div>
  );
}

// ─── shared chrome ───────────────────────────────────────────────────────────

/** Tinted notice — status is the tint, never a coloured card. */
function Notice({ tone, children }: { tone: "info" | "warn" | "error"; children: ReactNode }) {
  return (
    <p
      className={cn(
        "flex items-start gap-2 rounded-md px-2.5 py-2 text-xs",
        tone === "info" ? "bg-info/12 text-info" : tone === "warn" ? "bg-warn/12 text-warn" : "bg-error/12 text-error",
      )}
    >
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** Full-bleed table inside a Frame body. */
function FrameTable({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-3 overflow-x-auto border-t border-border sm:-mx-4">
      <table className="w-full text-xs">{children}</table>
    </div>
  );
}

const th = "px-3 py-2 font-normal sm:px-4";
const td = "px-3 py-2 sm:px-4";

function AdminOnly({ what }: { what: string }) {
  return (
    <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
      <ShieldCheck className="size-3.5 text-fg-subtle" />
      Only a workspace admin can change {what}.
    </p>
  );
}

// ─── usage ────────────────────────────────────────────────────────────────────

function limitSourceLabel(limit: ResolvedTelemetryLimit): string {
  return limit.source === "workspace" ? "set for this workspace" : "deployment default";
}

/** Usage against a limit: bg-elev-3 track, ok → warn at 80% → error at 100%. */
function Meter({ used, limit }: { used: number; limit: number | null }) {
  if (limit === null) return <div className="h-1.5 rounded-full bg-elev-3" />;
  const pct = Math.min(100, (used / limit) * 100);
  const tone = pct >= 100 ? "bg-error" : pct >= 80 ? "bg-warn" : "bg-ok";
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-elev-3">
      <div
        className={cn("h-full rounded-full transition-[width] duration-700 ease-out-expo", tone)}
        style={{ width: `${pct}%` }}
      />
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
        <Frame
          crumbs={["telemetry", "ingest today"]}
          right={
            data.enforced ? (
              <StatusPill status="ok">limits enforced</StatusPill>
            ) : (
              <StatusPill status="warn">counting only — nothing is refused</StatusPill>
            )
          }
        >
          <p className="text-[13px] text-muted-foreground">
            Decoded bytes and records across every ingest path — OTLP over HTTP or gRPC, and plain log batches. The
            day resets at 00:00 UTC.
          </p>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="font-medium tabular-nums text-foreground">
                {formatBytes(today.bytes)}
                <span className="font-normal text-fg-subtle">
                  {" "}
                  of {data.limits.bytesPerDay.value === null ? "unlimited" : formatBytes(data.limits.bytesPerDay.value)}
                </span>
              </span>
              <span className="text-[11px] text-fg-subtle">{limitSourceLabel(data.limits.bytesPerDay)}</span>
            </div>
            <Meter used={today.bytes} limit={data.limits.bytesPerDay.value} />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {SIGNALS.map((signal) => (
              <KpiTile
                key={signal}
                label={signal}
                value={formatBytes(today.signals[signal].bytes)}
                hint={`${formatCount(today.signals[signal].records)} records`}
              />
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <LimitLine label="Records per second, per signal" limit={data.limits.recordsPerSecond} render={formatCount} />
            <LimitLine label="Bytes per second, per signal" limit={data.limits.bytesPerSecond} render={formatBytes} />
            <LimitLine label="Metric series per day (soft)" limit={data.limits.metricSeriesPerDay} render={formatCount} />
          </div>

          {refusedToday > 0 && (
            <Notice tone="error">
              {formatCount(refusedToday)} batch{refusedToday === 1 ? " was" : "es were"} refused today (
              {describeCounts(today.refused)}). Shippers retry after the delay they were given.
            </Notice>
          )}
          {wouldToday > 0 && (
            <Notice tone="warn">
              {formatCount(wouldToday)} batch{wouldToday === 1 ? " was" : "es were"} over a limit today (
              {describeCounts(today.wouldRefuse)}) and admitted because enforcement is off. Once it is on, these get
              429.
            </Notice>
          )}

          {data.days.length > 1 && (
            <FrameTable>
              <thead>
                <tr className="border-b border-border text-left text-[11px] text-fg-subtle">
                  <th className={th}>day (utc)</th>
                  {SIGNALS.map((s) => (
                    <th key={s} className={cn(th, "text-right")}>
                      {s}
                    </th>
                  ))}
                  <th className={cn(th, "text-right")}>total</th>
                  <th className={cn(th, "text-right")}>over limit</th>
                </tr>
              </thead>
              <tbody>
                {data.days.map((day) => {
                  const over = totalOf(day.refused) + totalOf(day.wouldRefuse);
                  return (
                    <tr key={day.day} className="border-b border-border last:border-b-0">
                      <td className={cn(td, "tabular-nums text-foreground")}>{day.day}</td>
                      {SIGNALS.map((s) => (
                        <td key={s} className={cn(td, "text-right tabular-nums text-muted-foreground")}>
                          {formatBytes(day.signals[s].bytes)}
                        </td>
                      ))}
                      <td className={cn(td, "text-right tabular-nums text-foreground")}>{formatBytes(day.bytes)}</td>
                      <td className={cn(td, "text-right tabular-nums", over ? "text-warn" : "text-muted-foreground")}>
                        {formatCount(over)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </FrameTable>
          )}

          <p className="text-[11px] text-fg-subtle">Limits are set by whoever operates this deployment, not from this page.</p>
        </Frame>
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
    <div className="rounded-lg border border-border bg-elev-2 px-3.5 py-2.5">
      <p className="truncate text-[11px] text-fg-subtle">{label}</p>
      <p className="mt-1 text-sm font-medium tabular-nums text-foreground">
        {limit.value === null ? "unlimited" : render(limit.value)}
      </p>
      <p className="text-[11px] text-fg-subtle">{limitSourceLabel(limit)}</p>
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
    return <StatusPill status="neutral">stream not created yet</StatusPill>;
  }
  if (applied.managed && applied.retention === configured) {
    return <StatusPill status="ok">applied</StatusPill>;
  }
  return (
    <StatusPill status="warn">
      {applied.managed ? `cluster says ${formatRetention(applied.retention)}` : "not applied"}
    </StatusPill>
  );
}

function RetentionCard() {
  const q = useTelemetryRetention();
  const data = q.data;

  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      {data && (
        <Frame
          crumbs={["telemetry", "retention"]}
          right={data.esVersion ? <Meta parts={[`elasticsearch ${data.esVersion}`]} /> : undefined}
        >
          <p className="text-[13px] text-muted-foreground">
            How long each signal is kept before the telemetry store deletes it. Set by whoever operates this deployment; the
            right-hand column is what the cluster reports, not what was asked for.
          </p>
          {data.esInUse === false && (
            <Notice tone="info">
              Telemetry is stored in ClickHouse only. Each signal expires by its table TTL after the period below;
              Elasticsearch is not used by this deployment.
            </Notice>
          )}
          {data.esInUse !== false && !data.reachable && (
            <Notice tone="warn">
              Elasticsearch is unreachable, so what is actually applied cannot be read right now.
            </Notice>
          )}
          {data.reachable && !data.supported && data.mechanism === "ilm" && (
            <Notice tone="info">
              Elasticsearch {data.esVersion ?? "(unknown version)"} has no data stream lifecycle (it needs{" "}
              {data.minVersion}), so retention runs on ILM policies instead — one per stream, rollover then delete.
              A stream reading &ldquo;not applied&rdquo; picks its policy up the next time the API server boots.
            </Notice>
          )}
          {data.reachable && !data.supported && data.mechanism !== "ilm" && (
            <Notice tone="error">
              Elasticsearch {data.esVersion ?? "(unknown version)"} has no data stream lifecycle — it needs{" "}
              {data.minVersion} or later. Nothing below expires; documents are kept until deleted by hand.
            </Notice>
          )}

          <FrameTable>
            <thead>
              <tr className="border-b border-border text-left text-[11px] text-fg-subtle">
                <th className={th}>signal</th>
                <th className={th}>stream</th>
                <th className={th}>kept for</th>
                {data.esInUse !== false && <th className={cn(th, "text-right")}>in the cluster</th>}
              </tr>
            </thead>
            <tbody>
              {data.signals.map((row) => {
                // this workspace's logs may live in a tier stream rather than the default one
                const tier =
                  row.signal === "logs" && data.logs.stream !== row.stream
                    ? data.tiers.find((t) => t.stream === data.logs.stream)
                    : undefined;
                const stream = tier?.stream ?? row.stream;
                const configured = tier ? tier.tier : row.configured;
                const applied = tier?.applied ?? row.applied;
                return (
                  <tr key={row.signal} className="border-b border-border last:border-b-0">
                    <td className={cn(td, "capitalize text-foreground")}>{row.signal}</td>
                    <td className={cn(td, "text-muted-foreground")}>{stream}</td>
                    <td className={cn(td, "tabular-nums text-muted-foreground")}>{formatRetention(configured)}</td>
                    {data.esInUse !== false && (
                      <td className={cn(td, "text-right")}>
                        {data.reachable && (data.supported || data.mechanism === "ilm") ? (
                          <AppliedBadge configured={configured} applied={applied} />
                        ) : (
                          <span className="text-fg-subtle">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </FrameTable>

          {data.logs.tier && !data.logs.tierUnknown && (
            <p className="text-[11px] text-fg-subtle">
              This workspace is on the <span className="text-muted-foreground">{data.logs.tier}</span> log tier. A tier
              change applies to logs written from then on; lines already stored expire on their old stream&apos;s
              schedule.
            </p>
          )}
          {data.logs.tierUnknown && (
            <Notice tone="warn">
              This workspace is assigned the log tier &ldquo;{data.logs.tier}&rdquo;, which this deployment does not
              define ({data.tiers.map((t) => t.tier).join(", ") || "no tiers"}). Its logs go to the default stream until
              the tier is corrected.
            </Notice>
          )}
          {data.reachable && <LongTermStorage storage={data.storage} backup={data.backup ?? null} />}
        </Frame>
      )}
    </QueryState>
  );
}

// ─── store (docs/CLICKHOUSE.md §9) ────────────────────────────────────────────

function sinceDay(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

function storeLabel(row: TelemetryStoreSignal): string {
  const since = sinceDay(row.dualSince);
  switch (row.store) {
    case "elasticsearch":
      return "Elasticsearch";
    case "dual":
      return since ? `Elasticsearch · ClickHouse collecting since ${since}` : "Elasticsearch · ClickHouse collecting";
    case "shadow":
      return since ? `Elasticsearch · ClickHouse compared (collecting since ${since})` : "Elasticsearch · ClickHouse compared";
    case "clickhouse":
      return row.write === "dual" ? "ClickHouse · Elasticsearch still written" : "ClickHouse";
  }
}

/** Read-only: where each signal lives while the platform moves its telemetry to ClickHouse. */
function StoreCard() {
  const q = useTelemetryStore();
  const data = q.data;
  if (!data) return null;
  const anyClickHouse = data.signals.some((s) => s.store !== "elasticsearch");
  return (
    <Frame crumbs={["telemetry", "store"]}>
      <p className="text-[13px] text-muted-foreground">
        Where each signal is stored and read from. Set by whoever operates this deployment.
      </p>
      {anyClickHouse && !data.clickhouse.reachable && (
        <Notice tone="warn">ClickHouse is not answering. Reads that use it fail until it is back.</Notice>
      )}
      <FrameTable>
        <thead>
          <tr className="border-b border-border text-left text-[11px] text-fg-subtle">
            <th className={th}>signal</th>
            <th className={th}>store</th>
          </tr>
        </thead>
        <tbody>
          {data.signals.map((row) => (
            <tr key={row.signal} className="border-b border-border last:border-b-0">
              <td className={cn(td, "capitalize text-foreground")}>{row.signal}</td>
              <td className={cn(td, "text-muted-foreground")}>{storeLabel(row)}</td>
            </tr>
          ))}
        </tbody>
      </FrameTable>
    </Frame>
  );
}

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** The newer of the two invocations decides the state; an older failure is history. */
function backupState(backup: TelemetryBackup): { tone: "ok" | "info" | "error" | "neutral"; label: string } {
  if (!backup.repository.exists) {
    return backup.configured ? { tone: "error", label: "no repository" } : { tone: "neutral", label: "off" };
  }
  if (!backup.policy) return backup.configured ? { tone: "error", label: "not applied" } : { tone: "neutral", label: "off" };
  const ok = backup.policy.lastSuccess?.at ? Date.parse(backup.policy.lastSuccess.at) : 0;
  const bad = backup.policy.lastFailure?.at ? Date.parse(backup.policy.lastFailure.at) : 0;
  if (bad > ok) return { tone: "error", label: "last run failed" };
  if (!ok) return { tone: "info", label: "no run yet" };
  return { tone: "ok", label: "backing up" };
}

/**
 * ILM keeps live data searchable until its retention; SLM keeps a COPY in object storage
 * past it. Both are deployment env, so this only reports what the cluster holds.
 */
function LongTermStorage({
  storage,
  backup,
}: {
  storage: TelemetryRetention["storage"];
  backup: TelemetryBackup | null;
}) {
  const state = backup ? backupState(backup) : null;
  const policy = backup?.policy;
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-[13px] font-medium text-foreground">Backup to object storage</h4>
        {state && <StatusPill status={state.tone}>{state.label}</StatusPill>}
      </div>
      {!backup ? (
        <p className="text-[12px] text-muted-foreground">This cluster exposes no snapshot API, so backup status cannot be read.</p>
      ) : !backup.repository.exists && !backup.configured ? (
        <p className="text-[12px] text-muted-foreground">
          Not configured. Set <code className="font-mono text-[11px]">ES_SNAPSHOT_S3_BUCKET</code> and{" "}
          <code className="font-mono text-[11px]">ES_SLM_SCHEDULE</code> on the API server to keep a nightly copy of
          every signal in S3 past the windows above.
        </p>
      ) : (
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-[12px]">
          <dt className="text-fg-subtle">repository</dt>
          <dd className="text-muted-foreground">
            {backup.repository.exists
              ? `${backup.repository.name} · ${backup.repository.type}${backup.repository.bucket ? ` · ${backup.repository.bucket}${backup.repository.basePath ? `/${backup.repository.basePath}` : ""}` : ""}`
              : `${backup.repository.name} — not registered (check the API server log)`}
          </dd>
          {policy && (
            <>
              <dt className="text-fg-subtle">schedule</dt>
              <dd className="text-muted-foreground">
                <code className="font-mono text-[11px]">{policy.schedule}</code> (UTC) · next {formatWhen(policy.nextAt)}
              </dd>
              <dt className="text-fg-subtle">kept for</dt>
              <dd className="tabular-nums text-muted-foreground">
                {formatRetention(policy.expireAfter)}
                {policy.maxCount ? `, at most ${policy.maxCount} snapshots` : ""}
              </dd>
              <dt className="text-fg-subtle">last success</dt>
              <dd className="tabular-nums text-muted-foreground">
                {policy.lastSuccess ? formatWhen(policy.lastSuccess.at) : "none yet"} · {policy.taken} taken
                {policy.failed ? `, ${policy.failed} failed` : ""}
              </dd>
            </>
          )}
        </dl>
      )}
      {policy?.lastFailure && state?.tone === "error" && (
        <Notice tone="error">
          {policy.lastFailure.snapshot} failed {formatWhen(policy.lastFailure.at)}
          {policy.lastFailure.reason ? `: ${policy.lastFailure.reason}` : ""}
        </Notice>
      )}
      {storage?.enabled && (
        <p className="text-[11px] text-fg-subtle">
          Live data tiers: {storage.warmAfter ? `warm after ${formatRetention(storage.warmAfter)}` : "no warm phase"}
          {storage.coldAfter
            ? `, then searchable from ${storage.snapshotRepo} after ${formatRetention(storage.coldAfter)} (Enterprise licence)`
            : ""}
          . Retention above runs on ILM while tiers are on.
        </p>
      )}
      <p className="text-[11px] text-fg-subtle">
        A snapshot is a copy, not a searchable index — reading data past its window means restoring it into the cluster.
      </p>
    </div>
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
        <Frame
          crumbs={["telemetry", "trace sampling", "apps without an agent"]}
          right={
            current === null || current >= 100 ? (
              <StatusPill status="neutral">every trace kept</StatusPill>
            ) : (
              <StatusPill status="warn">keeping {current}% + errors</StatusPill>
            )
          }
        >
          <p className="text-[13px] text-muted-foreground">
            Applies to spans an application sends straight to Ibrahim with a token. A trace is kept or left out as a
            whole, and every span with an error status is always kept. Each stored span records the rate it was kept
            at (<code className="font-mono text-xs text-foreground">sample_rate</code>), so counts can be scaled back
            up.
          </p>
          {isAdmin ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="number"
                min={0}
                max={100}
                value={value}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="100"
                className="h-8 w-28 text-xs tabular-nums"
                aria-label="Percent of traces to keep"
              />
              <span className="text-xs text-muted-foreground">% of traces kept</span>
              <Button
                size="sm"
                className="h-8 text-xs"
                disabled={!valid || pct === current || putSampling.isPending}
                onClick={() => save(pct)}
              >
                {putSampling.isPending && <Loader2 className="size-3.5 animate-spin" />}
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
            <AdminOnly what="sampling" />
          )}
          <p className="text-[11px] text-fg-subtle">
            What this cannot do: keep a whole trace because one of its spans was slow. That needs every span held until
            the trace ends, and the plane does not buffer. Hosts running the agent sample on the host instead, where
            slow traces can be kept — Infrastructure → a node → Collectors → Trace sampling.
          </p>
        </Frame>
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
        <Frame
          crumbs={["telemetry", "metric cardinality"]}
          right={<Meta parts={[`utc ${data.day}`, `${formatCount(data.trackedMetrics)} metrics`]} />}
        >
          <p className="text-[13px] text-muted-foreground">
            Estimated distinct series today. A label whose values are ids — a request, a session, a user — turns one
            metric into one series per request. Estimates are within about 1%.
          </p>
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="font-medium tabular-nums text-foreground">
                {formatCount(data.estimate)} series
                <span className="font-normal text-fg-subtle">
                  {" "}
                  · soft limit {data.limit === null ? "none" : formatCount(data.limit)}
                </span>
              </span>
            </div>
            <Meter used={data.estimate} limit={data.limit} />
          </div>

          {data.exceeded && (
            <Notice tone="warn">
              Past the soft limit. Nothing is dropped automatically — an estimate cannot tell which series is the new
              one. Drop a label below that should not be a dimension.
            </Notice>
          )}
          {data.overflow && (
            <p className="text-[11px] text-fg-subtle">
              More metric names arrived today than are tracked individually; the rest share one estimate.
            </p>
          )}

          {data.metrics.length === 0 ? (
            <EmptyState
              icon={<BarChart3 />}
              title="No metrics today"
              description="Series are counted as OTLP metrics arrive; host charts from the agent heartbeat are not included."
              className="py-10"
            />
          ) : (
            <div className="-mx-3 divide-y divide-border border-t border-border sm:-mx-4">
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
        </Frame>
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
    <div>
      <button
        type="button"
        className="flex h-9 w-full items-center gap-3 px-3 text-left text-xs transition-colors duration-200 hover:bg-elev-3 sm:px-4"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />
        )}
        <span className="min-w-0 flex-1 truncate text-foreground">
          {metric.metric === "__overflow__" ? "(untracked metric names)" : metric.metric}
        </span>
        {suspects > 0 && (
          <StatusPill status="warn">
            {suspects} id-like label{suspects === 1 ? "" : "s"}
          </StatusPill>
        )}
        <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">{formatCount(metric.series)} series</span>
      </button>

      {open && metric.labels.length > 0 && (
        <div className="overflow-x-auto border-t border-border bg-elev-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border text-left text-[11px] text-fg-subtle">
                <th className={th}>label</th>
                <th className={cn(th, "text-right")}>values</th>
                <th className={th}>sample</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {metric.labels.map((label) => (
                <tr key={label.key} className="border-b border-border last:border-b-0">
                  <td className={cn(td, "text-foreground")}>{label.key}</td>
                  <td className={cn(td, "text-right tabular-nums text-muted-foreground")}>{formatCount(label.values)}</td>
                  <td className={cn(td, "max-w-[16rem] truncate text-fg-subtle")} title={label.sample.join("\n")}>
                    {label.sample.slice(0, 2).join(", ")}
                  </td>
                  <td className={cn(td, "text-right")}>
                    <div className="flex items-center justify-end gap-2">
                      {label.dropped ? (
                        <StatusPill status="neutral">dropped</StatusPill>
                      ) : (
                        <>
                          {label.suspect && (
                            <StatusPill status="warn">
                              {label.reason === "name" ? "id-shaped name" : "id-shaped values"}
                            </StatusPill>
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
      <Frame
        crumbs={["telemetry", "label drop rules"]}
        right={<Meta parts={[`${rules.length} rule${rules.length === 1 ? "" : "s"}`]} />}
      >
        <p className="text-[13px] text-muted-foreground">
          A matching label is removed at ingest, before the point is counted or stored — the metric keeps arriving,
          aggregated over that label. It applies to new data only; nothing already stored changes.
        </p>
        {isAdmin ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={metric}
              onChange={(e) => setMetric(e.target.value)}
              placeholder="metric or glob — http.server.*"
              className="h-8 min-w-[14rem] flex-1 text-xs"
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
              className="h-8 w-48 text-xs"
              spellCheck={false}
            />
            <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={add} disabled={putRules.isPending}>
              {putRules.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              Add rule
            </Button>
          </div>
        ) : (
          <AdminOnly what="drop rules" />
        )}

        {rules.length === 0 ? (
          <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-[13px] text-muted-foreground">
            No rules — every label that arrives is kept.
          </p>
        ) : (
          <FrameTable>
            <thead>
              <tr className="border-b border-border text-left text-[11px] text-fg-subtle">
                <th className={th}>metric</th>
                <th className={th}>drops label</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={`${rule.metric} ${rule.label}`} className="border-b border-border last:border-b-0">
                  <td className={cn(td, "max-w-0 truncate text-foreground")}>{rule.metric}</td>
                  <td className={cn(td, "w-48 truncate text-muted-foreground")}>{rule.label}</td>
                  <td className={cn(td, "w-10 py-1 text-right")}>
                    {isAdmin && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        aria-label={`Remove rule for ${rule.label} on ${rule.metric}`}
                        disabled={putRules.isPending}
                        onClick={() =>
                          save(
                            rules.filter((r) => r !== rule),
                            `${rule.label} is kept on ${rule.metric} again.`,
                          )
                        }
                      >
                        <Trash2 className="size-3.5 text-fg-subtle" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </FrameTable>
        )}
      </Frame>
    </QueryState>
  );
}
