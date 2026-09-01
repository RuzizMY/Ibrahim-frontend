// Dataset hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CreateDatasetInput, UpdateDatasetInput } from "@/lib/api/endpoints/datasets";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useDatasets(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.datasets(args),
    queryFn: () => api.datasets.list(args),
  });
}

export function useDataset(id: string) {
  return useQuery({
    queryKey: queryKeys.datasets({ id }),
    queryFn: () => api.datasets.get(id),
    enabled: !!id,
  });
}

export function useCreateDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateDatasetInput) => api.datasets.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["datasets"] }),
  });
}

export function useUpdateDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateDatasetInput }) =>
      api.datasets.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["datasets"] }),
  });
}

export function useDeleteDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.datasets.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["datasets"] }),
  });
}

/** Builder preview — an unsaved (sourceId, query) pair, hard row cap, no cache. */
export function usePreviewDataset() {
  return useMutation({
    mutationFn: (body: { sourceId: string; query: string; variables?: Record<string, unknown> }) =>
      api.datasets.preview(body),
  });
}

export function useRunDataset() {
  return useMutation({
    mutationFn: ({ id, variables }: { id: string; variables?: Record<string, unknown> }) =>
      api.datasets.run(id, { variables }),
  });
}
