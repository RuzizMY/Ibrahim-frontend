// Visualization hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreateVisualizationInput,
  UpdateVisualizationInput,
} from "@/lib/api/endpoints/visualizations";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useVisualizations(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.visualizations(args),
    queryFn: () => api.visualizations.list(args),
  });
}

export function useVisualization(id: string) {
  return useQuery({
    queryKey: queryKeys.visualizations({ id }),
    queryFn: () => api.visualizations.get(id),
    enabled: !!id,
  });
}

export function useCreateVisualization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateVisualizationInput) => api.visualizations.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["visualizations"] }),
  });
}

export function useUpdateVisualization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateVisualizationInput }) =>
      api.visualizations.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["visualizations"] }),
  });
}

export function useDeleteVisualization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.visualizations.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["visualizations"] }),
  });
}
