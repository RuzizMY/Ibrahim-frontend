// PLAN_7 T1 — collector desired state and reported health.
"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { telemetryLogs, type StreamHandle } from "@/lib/api/realtime";
import type {
  CollectorConfigInput,
  DropLabelRule,
  LogSearchInput,
  PromoteServiceInput,
  SaveTelemetryViewInput,
  SavedViewSignal,
  TelemetryFilter,
  TraceSearchInput,
} from "@/lib/api/endpoints/telemetry";
import type { DiscoverDoc } from "@/lib/discover-driver";
import { useAuthStore } from "@/lib/auth-store";
import { queryKeys } from "./queryKeys";

/**
 * Every host in the workspace that has a collector row. T6 reads it to answer one
 * question the onboarding wizard hinges on: has this workspace ever configured a
 * data plane, or is `/logs` empty because nothing was ever installed?
 */
export function useTelemetryCollectors(enabled = true) {
  return useQuery({
    queryKey: queryKeys.telemetryCollectors(),
    queryFn: () => api.telemetry.collectors.list(),
    enabled,
  });
}

/** T6 — the OTLP endpoints for agentless exporters. Static per deployment. */
export function useTelemetryIngestInfo(enabled = true) {
  return useQuery({
    queryKey: queryKeys.telemetryIngestInfo(),
    queryFn: () => api.telemetry.ingest.info(),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useNodeCollectors(nodeId: string) {
  return useQuery({
    queryKey: queryKeys.telemetryCollector(nodeId),
    queryFn: () => api.telemetry.collectors.get(nodeId),
    enabled: !!nodeId,
    // the row is rewritten from the agent's heartbeat, so a polled view is the whole
    // point — a collector that died a minute ago should not still read "running"
    refetchInterval: 15_000,
  });
}

/** The generated fluent-bit / otelcol files. Fetched only when the panel is opened. */
export function useRenderedCollectors(nodeId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.telemetryRendered(nodeId),
    queryFn: () => api.telemetry.collectors.rendered(nodeId),
    enabled: !!nodeId && enabled,
  });
}

export function usePutNodeCollectors(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CollectorConfigInput) => api.telemetry.collectors.put(nodeId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.telemetryCollector(nodeId) });
      void qc.invalidateQueries({ queryKey: queryKeys.telemetryRendered(nodeId) });
    },
  });
}

export function useApplyNodeCollectors(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.telemetry.collectors.apply(nodeId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.telemetryCollector(nodeId) }),
  });
}

// ---- T2: logs ---------------------------------------------------------------

export function useLogFields() {
  return useQuery({
    queryKey: queryKeys.telemetryLogFields(),
    queryFn: () => api.telemetry.logs.fields(),
    staleTime: 60_000,
  });
}

/**
 * One bounded log search — for a panel that shows "the errors inside this
 * window" beside something else. The explorer itself searches through its
 * Discover driver; this is not a second explorer.
 */
// ─── saved views ─────────────────────────────────────────────────────────────

export function useTelemetrySavedViews(signal: SavedViewSignal, enabled = true) {
  return useQuery({
    queryKey: queryKeys.telemetrySavedViews(signal),
    queryFn: () => api.telemetry.savedViews.list(signal),
    enabled,
  });
}

export function useSaveTelemetryView() {
  const qc = useQueryClient();
  return useMutation({
    /** `id` set = overwrite that view (Save over an existing name) */
    mutationFn: ({ id, ...body }: SaveTelemetryViewInput & { id?: string }) =>
      id ? api.telemetry.savedViews.update(id, body) : api.telemetry.savedViews.create(body),
    onSuccess: (view) => qc.invalidateQueries({ queryKey: queryKeys.telemetrySavedViews(view.signal) }),
  });
}

export function useDeleteTelemetryView(signal: SavedViewSignal) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.telemetry.savedViews.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.telemetrySavedViews(signal) }),
  });
}

export function useLogSearch(input: LogSearchInput, enabled = true, opts?: { keepPrevious?: boolean }) {
  return useQuery({
    queryKey: queryKeys.telemetryLogSearch(input),
    queryFn: () => api.telemetry.logs.search(input),
    enabled,
    // a paged table keeps the last page on screen while the next one loads
    placeholderData: opts?.keepPrevious ? (prev) => prev : undefined,
  });
}

/** Bucketed counts for one search — `/logs` → Basic stacks three of these by severity. */
export function useLogHistogram(input: LogSearchInput & { interval: string }, enabled = true) {
  return useQuery({
    queryKey: queryKeys.telemetryLogHistogram(input),
    queryFn: () => api.telemetry.logs.histogram(input),
    enabled,
  });
}

export function useLogFacets(input: LogSearchInput & { size?: number }, enabled = true) {
  return useQuery({
    queryKey: queryKeys.telemetryLogFacets(input),
    queryFn: () => api.telemetry.logs.facets(input),
    enabled,
  });
}

/**
 * Live tail. The SSE channel carries a sampled copy published by the ingest worker,
 * so this buffer is a view of what is arriving — the search behind it still returns
 * everything, which is why capping the buffer is safe.
 */
const TAIL_BUFFER = 500;

export function useLogTail(enabled: boolean) {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const [docs, setDocs] = useState<DiscoverDoc[]>([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled || !workspaceId) {
      setConnected(false);
      return;
    }
    let handle: StreamHandle | null = null;
    let closed = false;
    let seq = 0;

    void telemetryLogs(workspaceId, {
      onOpen: () => setConnected(true),
      onError: () => setConnected(false),
      events: {
        log: (event) => {
          try {
            const source = JSON.parse(event.data) as Record<string, unknown>;
            // the tail has no document id — the stream is a view, and ES assigns
            // ids on write, so a synthetic key is what keeps React rows stable
            const id = `tail-${event.lastEventId || (seq += 1)}`;
            setDocs((prev) => [{ id, index: "", source }, ...prev].slice(0, TAIL_BUFFER));
          } catch {
            /* a malformed frame is one lost line, not a broken tail */
          }
        },
      },
    }).then((h) => {
      if (closed) h.close();
      else handle = h;
    });

    return () => {
      closed = true;
      handle?.close();
      setConnected(false);
    };
  }, [enabled, workspaceId]);

  // a tail that is switched off should not leave stale rows pinned above page 1
  useEffect(() => {
    if (!enabled) setDocs([]);
  }, [enabled]);

  return { docs, connected, clear: () => setDocs([]) };
}

/**
 * PLAN_7 T6 — the wizard's "waiting → receiving" flip.
 *
 * The SSE tail is the *fast* signal but not a sufficient one: it is sampled, and it
 * only carries what arrives while the page is open, so a host that shipped its first
 * batch during the copy-paste would never light up. This poll is the truth; the tail
 * just makes the good case feel instant. Polling stops the moment something lands.
 */
export function useTelemetryArrival(
  filters: TelemetryFilter[],
  enabled: boolean,
  since = "now-1h",
  /** 0 asks once — `/logs` wants the answer, not a watch */
  pollMs = 5_000,
) {
  return useQuery({
    queryKey: queryKeys.telemetryArrival({ filters, since }),
    // O7: a probe, not a search — it stops at the first match, so a 30-day look back is cheap
    // and is not subject to the search range ceiling
    queryFn: () => api.telemetry.logs.arrival({ filters, from: since }),
    enabled,
    refetchInterval: (q) => (!pollMs || q.state.data?.received ? false : pollMs),
    // a brand-new host has nothing; an empty result is the expected first answer
    retry: false,
  });
}

/** Same question for a signal that carries no `nodeId` — an app exporting OTLP direct. */
export function useTraceArrival(enabled: boolean, since = "now-1h") {
  return useQuery({
    queryKey: queryKeys.telemetryArrival({ traces: true, since }),
    queryFn: () => api.telemetry.traces.arrival({ from: since }),
    enabled,
    refetchInterval: (q) => (q.state.data?.received ? false : 5_000),
    retry: false,
  });
}

// ---- O7: events --------------------------------------------------------------

/**
 * Events about one resource inside a window — what the node charts and observe panels draw
 * as markers. Oldest first, so markers and the list under a chart read left to right.
 */
export function useResourceEvents(
  args: { resourceType: string; resourceId: string; from: string; kinds?: string[] },
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.telemetryEvents(args),
    queryFn: () =>
      api.telemetry.events.search({
        from: args.from,
        filters: [
          { field: "resourceType", op: "eq", value: args.resourceType },
          { field: "resourceId", op: "eq", value: args.resourceId },
          ...(args.kinds?.length ? [{ field: "kind", op: "in" as const, value: args.kinds.join(",") }] : []),
        ],
        sorts: [{ field: "@timestamp", direction: "asc" }],
        limit: 200,
      }),
    enabled: enabled && !!args.resourceId,
    refetchInterval: 30_000,
  });
}

// ---- T3: traces -------------------------------------------------------------

export function useTraceSearch(input: TraceSearchInput) {
  return useQuery({
    queryKey: queryKeys.telemetryTraces(input),
    queryFn: () => api.telemetry.traces.search(input),
  });
}

export function useTrace(traceId: string) {
  return useQuery({
    queryKey: queryKeys.telemetryTrace(traceId),
    queryFn: () => api.telemetry.traces.get(traceId),
    enabled: !!traceId,
  });
}

export function useTraceLogs(traceId: string, spanId?: string) {
  return useQuery({
    queryKey: queryKeys.telemetryTraceLogs(traceId, spanId),
    queryFn: () => api.telemetry.traces.logs(traceId, spanId ? { spanId } : undefined),
    enabled: !!traceId,
  });
}

export function useTraceOperations(service?: string) {
  return useQuery({
    queryKey: queryKeys.telemetryTraceOps(service),
    queryFn: () => api.telemetry.traces.operations(service),
    staleTime: 60_000,
  });
}

export function useServiceEdges(params?: { from?: string; to?: string; sampleSize?: number }) {
  return useQuery({
    queryKey: queryKeys.telemetryServiceEdges(params),
    queryFn: () => api.telemetry.traces.serviceEdges(params),
  });
}

// ---- T4: discovered services ------------------------------------------------

/**
 * What telemetry says exists. Polled rather than pushed: the rollup is written by a
 * flush every 30s, so a live stream would only deliver the same row again.
 */
export function useDetectedServices(args?: {
  status?: "all" | "monitored" | "unmonitored";
  staleAfterHours?: number;
}) {
  return useQuery({
    queryKey: queryKeys.telemetryDetectedServices(args),
    queryFn: () => api.telemetry.services.list(args),
    refetchInterval: 60_000,
  });
}

/**
 * Promotion writes a `monitored_services` row, so the monitored list is invalidated
 * too — the service appears there in the same render the detection leaves Detected.
 */
export function usePromoteDetectedService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body?: PromoteServiceInput }) =>
      api.telemetry.services.promote(id, body ?? {}),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["telemetry-detected-services"] });
      void qc.invalidateQueries({ queryKey: ["services"] });
    },
  });
}

export function useForgetDetectedService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.telemetry.services.forget(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["telemetry-detected-services"] }),
  });
}

// ---- DATADOG_IMPLT_2 O2 — ingest guards ---------------------------------------------------

/** Today (and the days before it) against the workspace's limits. Counters move with ingest. */
export function useTelemetryUsage(days = 7) {
  return useQuery({
    queryKey: queryKeys.telemetryUsage(days),
    queryFn: () => api.telemetry.usage.get({ days }),
    refetchInterval: 30_000,
  });
}

export function useTelemetryCardinality() {
  return useQuery({
    queryKey: queryKeys.telemetryCardinality(),
    queryFn: () => api.telemetry.cardinality.get(),
    refetchInterval: 60_000,
  });
}

export function useTelemetryDropLabels() {
  return useQuery({
    queryKey: queryKeys.telemetryDropLabels(),
    queryFn: () => api.telemetry.dropLabels.list(),
  });
}

/** Replaces the list. The cardinality table's `dropped` flags depend on it, so both refresh. */
export function usePutTelemetryDropLabels() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rules: DropLabelRule[]) => api.telemetry.dropLabels.put(rules),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.telemetryDropLabels() });
      qc.invalidateQueries({ queryKey: queryKeys.telemetryCardinality() });
    },
  });
}

// ---- DATADOG_IMPLT_2 O3 — retention + sampling ------------------------------------------

/** Configured retention beside what Elasticsearch applied, plus this workspace's log tier. */
export function useTelemetryRetention() {
  return useQuery({
    queryKey: queryKeys.telemetryRetention(),
    queryFn: () => api.telemetry.retention.get(),
  });
}

/** docs/CLICKHOUSE.md §2.2 — which store each signal is written to and read from. */
export function useTelemetryStore() {
  return useQuery({
    queryKey: queryKeys.telemetryStore(),
    queryFn: () => api.telemetry.store.get(),
  });
}

export function useTelemetrySampling() {
  return useQuery({
    queryKey: queryKeys.telemetrySampling(),
    queryFn: () => api.telemetry.sampling.get(),
  });
}

export function usePutTelemetrySampling() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tracePercent: number | null) => api.telemetry.sampling.put(tracePercent),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.telemetrySampling() }),
  });
}
