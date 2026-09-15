"use client";

// PLAN_7 T1 — what this host's telemetry data plane is doing.
//
// The agent stays the control plane; the collector is a child process it supervises —
// on a current agent the "Ibrahim pipeline", the same binary re-exec'd (DATADOG_IMPLT_2
// A3), and on an older one Fluent Bit plus the OpenTelemetry Collector, which is why those
// two labels are still here. This panel reads the two things an operator needs to
// answer "are my logs actually arriving?": the config version the plane wants versus
// the one each collector is running, and the on-disk buffer behind each of them.
//
// T6 made it editable: `LogSourceEditor` below writes the same desired-state document
// through `PUT /telemetry/collectors/:nodeId`. Everything else here stays read-only —
// what a host IS (its platform, its cluster binding) comes from the host at enrollment,
// never from a form.

import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, RefreshCw } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { LogSourceEditor } from "@/components/telemetry/LogSourceEditor";
import { TraceSamplingEditor } from "@/components/telemetry/TraceSamplingEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  useApplyNodeCollectors,
  useNodeCollectors,
  useRenderedCollectors,
} from "@/hooks/api/useTelemetry";
import { isApiError } from "@/lib/api";
import type {
  CollectorReport,
  NodeCollectors,
  TelemetryPlatform,
} from "@/lib/api/endpoints/telemetry";
import { relativeTime } from "@/lib/infra-format";

const COLLECTOR_LABELS: Record<CollectorReport["name"], string> = {
  fluentbit: "Fluent Bit",
  otelcol: "OpenTelemetry Collector",
  pipeline: "Ibrahim pipeline",
};

const COLLECTOR_ROLES: Record<CollectorReport["name"], string> = {
  fluentbit: "Files · journald · docker logs",
  otelcol: "OTLP receive (traces, logs, metrics)",
  pipeline: "Logs · OTLP receive",
};

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

const formatCount = (n: number | null | undefined): string =>
  n === null || n === undefined ? "—" : n.toLocaleString();

const PLATFORM_LABELS: Record<TelemetryPlatform, string> = {
  linux: "Linux host",
  kubernetes: "Kubernetes DaemonSet",
  docker: "Docker host",
  windows: "Windows host",
};

/**
 * PLAN_7 T5 — what this host is, and (for a DaemonSet) whether it joins to a cluster
 * page. An unbound cluster still ships logs carrying `k8s.cluster.name`; saying so
 * here is the difference between "misconfigured" and "silently uncorrelated".
 */
function platformLabel(data: NodeCollectors) {
  const label = PLATFORM_LABELS[data.platform] ?? data.platform;
  if (data.platform !== "kubernetes") return label;
  const cluster = data.resource?.["k8s.cluster.name"];
  if (data.clusterId) {
    return (
      <span className="inline-flex items-center gap-1.5">
        {label}
        <Badge variant="outline" className="border-emerald-500 text-emerald-500">
          {cluster ?? "cluster linked"}
        </Badge>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      {label}
      <Badge
        variant="outline"
        className="border-amber-500 text-amber-500"
        title={`No registered cluster is named "${cluster ?? ""}". Logs still arrive; they will not link to a cluster page until one is connected under Kubernetes.`}
      >
        {cluster ? `${cluster} · unregistered` : "no cluster"}
      </Badge>
    </span>
  );
}

function statusBadge(data: NodeCollectors) {
  if (data.status === "failed") {
    return (
      <Badge variant="outline" className="border-destructive text-destructive">
        failed
      </Badge>
    );
  }
  if (data.status === "applied" && data.appliedVersion === data.version) {
    return (
      <Badge variant="outline" className="border-emerald-500 text-emerald-500">
        applied
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-amber-500 text-amber-500">
      pending
    </Badge>
  );
}

export function CollectorStatus({ nodeId }: { nodeId: string }) {
  const query = useNodeCollectors(nodeId);
  const apply = useApplyNodeCollectors(nodeId);
  const [showConfig, setShowConfig] = useState(false);
  const rendered = useRenderedCollectors(nodeId, showConfig);

  const data = query.data;

  async function reapply() {
    try {
      await apply.mutateAsync();
      toast.success("Reapply requested — the host reconciles on its next check-in");
    } catch (err) {
      // the instant path is allowlisted like every other action; without it the
      // config still lands, one heartbeat later
      toast.error(
        isApiError(err) ? err.message : "Failed to request reapply",
      );
    }
  }

  return (
    <QueryState
      isLoading={query.isLoading}
      isError={query.isError}
      error={query.error}
      onRetry={() => void query.refetch()}
    >
      {data && (
        <div className="space-y-5">
          {/* T6: a host with no config is the normal state right after enrollment, not
              an error — the fix is one form below, so say that instead of an empty box */}
          {data.version === 0 && (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-muted-foreground">
              Nothing is configured to collect on this host yet. Host metrics already arrive over
              the agent&apos;s own channel; add a log source below to start shipping lines to{" "}
              <span className="font-mono">/logs</span>. Kubernetes and Docker hosts get one
              automatically when their agent enrolls.
            </p>
          )}

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm sm:grid-cols-4">
              <Detail label="Status">{statusBadge(data)}</Detail>
              <Detail label="Config version">
                v{data.version}
                {data.appliedVersion !== null && data.appliedVersion !== data.version && (
                  <span className="ml-1 text-xs text-amber-500">host on v{data.appliedVersion}</span>
                )}
              </Detail>
              <Detail label="Sources">{data.sources.length}</Detail>
              <Detail label="Platform">{platformLabel(data)}</Detail>
              <Detail label="Reported">{relativeTime(data.reportedAt)}</Detail>
            </div>
            <Button variant="outline" size="sm" onClick={reapply} disabled={apply.isPending}>
              {apply.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Reapply config
            </Button>
          </div>

          {data.lastError && (
            <p className="rounded-md border border-destructive/60 bg-destructive/10 p-3 text-xs text-destructive">
              {data.lastError}
            </p>
          )}

          <Separator />

          <LogSourceEditor nodeId={nodeId} data={data} />

          <Separator />

          {data.otlp.enabled && (
            <>
              <TraceSamplingEditor key={data.desiredHash} nodeId={nodeId} data={data} />
              <Separator />
            </>
          )}

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Collectors</h3>
            {data.collectors.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                The host has not reported its collectors yet. A config lands on the next heartbeat.
              </p>
            ) : (
              <div className="grid gap-3 xl:grid-cols-2">
                {data.collectors.map((collector) => (
                  <CollectorCard key={collector.name} collector={collector} wanted={data.version} />
                ))}
              </div>
            )}
          </div>

          <Separator />

          <div className="space-y-2">
            <button
              type="button"
              className="flex items-center gap-1 text-sm font-semibold"
              onClick={() => setShowConfig((v) => !v)}
            >
              {showConfig ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
              Advanced — generated config
            </button>
            <p className="text-xs text-muted-foreground">
              Exactly what the agent writes to <code>/etc/ibrahim/collectors</code>. The agent token
              is an environment reference, never a value in the file.
            </p>
            {showConfig &&
              (rendered.isLoading ? (
                <div className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Rendering…
                </div>
              ) : (
                Object.entries(rendered.data?.files ?? {}).map(([name, body]) => (
                  <div key={name} className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">{name}</p>
                    <pre className="max-h-80 overflow-auto rounded-md border border-border/60 bg-muted/50 p-3 text-xs">
                      {body}
                    </pre>
                  </div>
                ))
              ))}
          </div>
        </div>
      )}
    </QueryState>
  );
}

function CollectorCard({ collector, wanted }: { collector: CollectorReport; wanted: number }) {
  const stale = collector.configVersion !== null && collector.configVersion !== wanted;
  return (
    <div className="space-y-3 rounded-md border border-border/60 p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium">{COLLECTOR_LABELS[collector.name]}</p>
          <p className="text-xs text-muted-foreground">{COLLECTOR_ROLES[collector.name]}</p>
        </div>
        <Badge
          variant="outline"
          className={
            collector.running ? "border-emerald-500 text-emerald-500" : "border-destructive text-destructive"
          }
        >
          {collector.running ? "running" : "stopped"}
        </Badge>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
        <Detail label="Config">
          v{collector.configVersion ?? "—"}
          {stale && <span className="ml-1 text-amber-500">stale</span>}
        </Detail>
        <Detail label="Buffer">{formatBytes(collector.bufferBytes)}</Detail>
        <Detail label="PID">{collector.pid ?? "—"}</Detail>
        <Detail label="Shipped">{formatCount(collector.recordsShipped)}</Detail>
        <Detail label="Dropped">
          <span className={collector.recordsDropped ? "text-amber-500" : undefined}>
            {formatCount(collector.recordsDropped)}
          </span>
        </Detail>
        {/* a flapping collector is the thing this panel exists to make visible */}
        <Detail label="Restarts">
          <span className={collector.restarts > 0 ? "text-amber-500" : undefined}>
            {collector.restarts}
          </span>
        </Detail>
      </div>

      {collector.lastError && (
        <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">{collector.lastError}</p>
      )}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="text-foreground">{children}</div>
    </div>
  );
}
