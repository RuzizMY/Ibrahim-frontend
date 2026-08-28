// Dashboard hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreateDashboardInput,
  UpdateDashboardInput,
} from "@/lib/api/endpoints/dashboards";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useDashboards(args?: ListQuery & { tag?: string }) {
  return useQuery({
    queryKey: queryKeys.dashboards(args),
    queryFn: () => api.dashboards.list(args),
  });
}

export function useDashboard(id: string) {
  return useQuery({
    queryKey: queryKeys.dashboards({ id }),
    queryFn: () => api.dashboards.get(id),
    enabled: !!id,
  });
}

export function useCreateDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateDashboardInput) => api.dashboards.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["dashboards"] }),
  });
}

export function useUpdateDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateDashboardInput }) =>
      api.dashboards.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["dashboards"] }),
  });
}

export function useDeleteDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.dashboards.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["dashboards"] }),
  });
}

export function useShareDashboard() {
  return useMutation({ mutationFn: (id: string) => api.dashboards.share(id) });
}
