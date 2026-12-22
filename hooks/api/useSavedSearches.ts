// Saved-search hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreateSavedSearchInput,
  UpdateSavedSearchInput,
} from "@/lib/api/endpoints/saved-searches";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useSavedSearches(args?: ListQuery & { sourceId?: string }) {
  return useQuery({
    queryKey: queryKeys.savedSearches(args),
    queryFn: () => api.savedSearches.list(args),
  });
}

export function useSavedSearch(id: string) {
  return useQuery({
    queryKey: queryKeys.savedSearches({ id }),
    queryFn: () => api.savedSearches.get(id),
    enabled: !!id,
  });
}

export function useCreateSavedSearch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSavedSearchInput) => api.savedSearches.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["saved-searches"] }),
  });
}

export function useUpdateSavedSearch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateSavedSearchInput }) =>
      api.savedSearches.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["saved-searches"] }),
  });
}

export function useDeleteSavedSearch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.savedSearches.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["saved-searches"] }),
  });
}
