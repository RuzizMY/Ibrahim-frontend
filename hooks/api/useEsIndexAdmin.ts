// Elasticsearch index administration — settings read/write, ILM policy list and
// the index-level actions (refresh, forcemerge, close, split, …).
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  EsIndexActionInput,
  EsIndexSettingsPatch,
} from "@/lib/api/endpoints/query";
import { queryKeys } from "./queryKeys";

/**
 * A settings write moves shard/refresh/lifecycle state that the dashboard cards
 * also read, so both the settings snapshot and the meta card are invalidated —
 * a stale "Refresh Interval: 1s" next to a saved "30s" is worse than a spinner.
 */
function invalidateIndex(
  qc: ReturnType<typeof useQueryClient>,
  sourceId: string,
  index: string,
) {
  qc.invalidateQueries({ queryKey: queryKeys.esIndexSettings(sourceId, index) });
  qc.invalidateQueries({ queryKey: queryKeys.esIndexMeta(sourceId, index) });
  // the indices listing carries health/docs/size, which an action can change too
  qc.invalidateQueries({ queryKey: ["es-dashboard-indices", sourceId] });
  qc.invalidateQueries({ queryKey: ["es-dashboard-index-meta", sourceId, index] });
}

export function useEsIndexSettings(sourceId: string | null, index: string) {
  return useQuery({
    queryKey: queryKeys.esIndexSettings(sourceId ?? "", index),
    queryFn: () => api.query.es.indexSettings(sourceId!, index),
    enabled: !!sourceId,
  });
}

export function useEsIlmPolicies(sourceId: string | null) {
  return useQuery({
    queryKey: queryKeys.esIlmPolicies(sourceId ?? ""),
    queryFn: () => api.query.es.ilmPolicies(sourceId!),
    enabled: !!sourceId,
    staleTime: 60_000,
  });
}

/** Retention of the data stream behind `name` (a stream or a `.ds-` backing index). */
export function useEsDataStreamRetention(sourceId: string | null, name: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.esDataStreamRetention(sourceId ?? "", name),
    queryFn: () => api.query.es.dataStreamRetention(sourceId!, name),
    enabled: !!sourceId && !!name && enabled,
    retry: false,
  });
}

export function useUpdateEsDataStreamRetention(sourceId: string | null, name: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (retention: string | null) =>
      api.query.es.updateDataStreamRetention(sourceId!, name, retention),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.esDataStreamRetention(sourceId ?? "", name) });
      // the ILM path rewrites index.lifecycle.name on every backing index
      invalidateIndex(qc, sourceId ?? "", name);
      qc.invalidateQueries({ queryKey: queryKeys.esIlmPolicies(sourceId ?? "") });
    },
  });
}

export function useUpdateEsIndexSettings(sourceId: string | null, index: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: EsIndexSettingsPatch) =>
      api.query.es.updateIndexSettings(sourceId!, index, settings),
    onSuccess: () => invalidateIndex(qc, sourceId ?? "", index),
  });
}

export function useEsIndexAction(sourceId: string | null, index: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: EsIndexActionInput) => api.query.es.indexAction(sourceId!, body),
    onSuccess: () => invalidateIndex(qc, sourceId ?? "", index),
  });
}
