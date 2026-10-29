// Observability hooks: monitored services, overview, topology.
"use client";

import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreateMonitoredServiceInput,
  MetricKey,
  MetricsBatchResponse,
  ObserveRange,
  ScrapeConfigInput,
  UpdateMonitoredServiceInput,
} from "@/lib/api/endpoints/observe";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useServices(args?: ListQuery, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.services(args),
    queryFn: () => api.observe.services.list(args),
    enabled: opts?.enabled ?? true,
  });
}

export function useService(id: string) {
  return useQuery({
    queryKey: queryKeys.services({ id }),
    queryFn: () => api.observe.services.get(id),
    enabled: !!id,
  });
}

/** SLO rollup for one service over a range — uptime, error rate, p95, request rate. */
export function useServiceSummary(id: string | null | undefined, args?: { range?: ObserveRange }) {
  return useQuery({
    queryKey: queryKeys.services({ id, summary: true, range: args?.range }),
    queryFn: () => api.observe.services.summary(id!, args),
    enabled: !!id,
  });
}

/**
 * The same rollup for a list of services — one query each, keyed exactly like
 * `useServiceSummary`, so opening a service reuses the list's answer.
 */
export function useServiceSummaries(ids: string[], args?: { range?: ObserveRange }) {
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.services({ id, summary: true, range: args?.range }),
      queryFn: () => api.observe.services.summary(id, args),
    })),
  });
}

export function useServiceMetrics(
  id: string,
  metric: MetricKey,
  args?: { range?: ObserveRange; step?: number },
) {
  return useQuery({
    queryKey: queryKeys.services({ id, metric, ...args }),
    queryFn: () => api.observe.services.metrics(id, metric, args),
    enabled: !!id,
  });
}

/**
 * Read many metrics in one request — what a user-built dashboard needs, since a
 * page may plot a dozen keys and one query per panel would fan out badly.
 * Passing no keys reads everything the service maps.
 */
/** Server cap per batch read (`MAX_BATCH_METRICS`): one request is one ES aggregation of
 * keys × buckets. A service may map up to 60 metrics, so a wider dashboard is split. */
const MAX_BATCH_KEYS = 20;

export function useServiceMetricsBatch(
  id: string,
  keys: MetricKey[] | undefined,
  args?: { range?: ObserveRange; step?: number; refetchInterval?: number | false },
) {
  const sorted = keys ? [...keys].sort() : undefined;
  return useQuery({
    queryKey: queryKeys.services({ id, batch: sorted ?? "all", range: args?.range, step: args?.step }),
    queryFn: async (): Promise<MetricsBatchResponse> => {
      const read = (chunk: MetricKey[] | undefined) =>
        api.observe.services.metricsBatch(id, { keys: chunk, range: args?.range, step: args?.step });
      if (!sorted || sorted.length <= MAX_BATCH_KEYS) return read(sorted);
      const chunks: MetricKey[][] = [];
      for (let i = 0; i < sorted.length; i += MAX_BATCH_KEYS) chunks.push(sorted.slice(i, i + MAX_BATCH_KEYS));
      // same range + step on every chunk, so the server picks the same buckets for each
      const parts = await Promise.all(chunks.map(read));
      return {
        ...parts[0]!,
        metrics: Object.assign({}, ...parts.map((p) => p.metrics)) as MetricsBatchResponse["metrics"],
        series: Object.assign({}, ...parts.map((p) => p.series)) as MetricsBatchResponse["series"],
      };
    },
    // a service with no mapped metrics has nothing to batch
    enabled: !!id && (keys == null || keys.length > 0),
    refetchInterval: args?.refetchInterval ?? false,
  });
}

export function useObserveTemplates() {
  return useQuery({
    queryKey: queryKeys.observeTemplates(),
    queryFn: () => api.observe.templates.list(),
    // built-in catalog — never changes within a session
    staleTime: Infinity,
  });
}

export function useObserveTemplate(templateId: string | null) {
  return useQuery({
    queryKey: queryKeys.observeTemplates({ id: templateId }),
    queryFn: () => api.observe.templates.get(templateId!),
    enabled: !!templateId,
    staleTime: Infinity,
  });
}

export function useApplyTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, templateId }: { id: string; templateId: string }) =>
      api.observe.services.applyTemplate(id, templateId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["services"] }),
  });
}

/** Dry-run scrape for the service form — reads nothing back into the cache. */
export function useTestScrape() {
  return useMutation({
    mutationFn: (body: { scrape: ScrapeConfigInput; serviceId?: string }) => api.observe.services.test(body),
  });
}

/** The target's metric catalog. A mutation, not a query: it makes the server fetch a
 * URL, so it runs when the reader asks and never on mount. */
export function useBrowseTarget() {
  return useMutation({
    mutationFn: (body: { scrape: ScrapeConfigInput; serviceId?: string }) => api.observe.services.browse(body),
  });
}

export function useEvaluateExpr() {
  return useMutation({
    mutationFn: (body: { scrape: ScrapeConfigInput; expr: string; serviceId?: string }) =>
      api.observe.services.evaluate(body),
  });
}

export function useCreateService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateMonitoredServiceInput) => api.observe.services.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["services"] }),
  });
}

export function useUpdateService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateMonitoredServiceInput }) =>
      api.observe.services.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["services"] }),
  });
}

export function useDeleteService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.observe.services.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["services"] }),
  });
}

export function useOverview() {
  return useQuery({ queryKey: queryKeys.overview(), queryFn: () => api.observe.overview() });
}

export function useTopologyGraph() {
  return useQuery({ queryKey: queryKeys.topology(), queryFn: () => api.observe.topologyGraph() });
}
