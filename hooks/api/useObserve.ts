// Observability hooks: monitored services, overview, topology.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreateMonitoredServiceInput,
  MetricKey,
  ObserveRange,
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
export function useServiceMetricsBatch(
  id: string,
  keys: MetricKey[] | undefined,
  args?: { range?: ObserveRange; step?: number; refetchInterval?: number | false },
) {
  const sorted = keys ? [...keys].sort() : undefined;
  return useQuery({
    queryKey: queryKeys.services({ id, batch: sorted ?? "all", range: args?.range, step: args?.step }),
    queryFn: () =>
      api.observe.services.metricsBatch(id, { keys: sorted, range: args?.range, step: args?.step }),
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
