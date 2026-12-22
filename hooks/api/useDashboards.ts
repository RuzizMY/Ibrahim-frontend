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

// ── PLAN_12 D6 §25 — versions and publishing ────────────────────────────────

export function useDashboardVersions(dashboardId: string) {
  return useQuery({
    queryKey: queryKeys.dashboardVersions(dashboardId),
    queryFn: () => api.dashboards.versions.list(dashboardId),
    enabled: !!dashboardId,
  });
}

/**
 * A diff against another version, or against `current` — which is the
 * comparison a reviewer actually wants before they roll anything back.
 */
export function useDashboardVersionDiff(
  dashboardId: string,
  from: number | null,
  to: number | "current" = "current",
) {
  return useQuery({
    queryKey: queryKeys.dashboardVersionDiff(dashboardId, from ?? 0, to),
    queryFn: () => api.dashboards.versions.diff(dashboardId, from!, to),
    enabled: !!dashboardId && from !== null,
  });
}

function useVersionMutation<TArgs extends { id: string }>(mutationFn: (args: TArgs) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (_data, args) => {
      qc.invalidateQueries({ queryKey: queryKeys.dashboardVersions(args.id) });
      qc.invalidateQueries({ queryKey: queryKeys.dashboards() });
    },
  });
}

export function useSnapshotDashboard() {
  return useVersionMutation<{ id: string; note?: string }>(({ id, note }) =>
    api.dashboards.versions.create(id, { note }),
  );
}

export function useRestoreDashboardVersion() {
  return useVersionMutation<{ id: string; version: number; note?: string }>(({ id, version, note }) =>
    api.dashboards.versions.restore(id, version, { note }),
  );
}

export function usePublishDashboard() {
  return useVersionMutation<{ id: string; note?: string }>(({ id, note }) =>
    api.dashboards.publish(id, { note }),
  );
}

export function useUnpublishDashboard() {
  return useVersionMutation<{ id: string }>(({ id }) => api.dashboards.unpublish(id));
}

// ── PLAN_12 D6 §24 — templates ──────────────────────────────────────────────

/** The catalogue never changes at runtime — it is code, so it is cached hard. */
export function useDashboardTemplates() {
  return useQuery({
    queryKey: queryKeys.dashboardTemplates(),
    queryFn: () => api.dashboardTemplates.list(),
    staleTime: Infinity,
  });
}

export function useInstantiateTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      key,
      ...body
    }: {
      key: string;
      datasetId: string;
      bindings: Record<string, string>;
      name?: string;
    }) => api.dashboardTemplates.instantiate(key, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.dashboards() }),
  });
}
