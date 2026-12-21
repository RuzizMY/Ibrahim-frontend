// docs/PLATFORM_SETTINGS.md — deployment-wide settings (P0) and build hosts (P1).
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { BuildHostInput } from "@/lib/api/endpoints/platform";
import { queryKeys } from "./queryKeys";

export function usePlatformAccess() {
  return useQuery({ queryKey: queryKeys.platformAccess(), queryFn: () => api.platform.access(), staleTime: 60_000 });
}

export function usePlatformSettings(enabled = true) {
  return useQuery({ queryKey: queryKeys.platformSettings(), queryFn: () => api.platform.settings.list(), enabled });
}

export function usePlatformSettingHistory(key: string | null) {
  return useQuery({
    queryKey: queryKeys.platformSettingHistory(key ?? ""),
    queryFn: () => api.platform.settings.history(key!),
    enabled: !!key,
  });
}

export function usePlatformSettingMutations() {
  const qc = useQueryClient();
  const invalidate = (key: string) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.platformSettings() }),
      qc.invalidateQueries({ queryKey: queryKeys.platformSettingHistory(key) }),
      // runs per worker is shown on the build-hosts page too
      qc.invalidateQueries({ queryKey: queryKeys.buildHosts() }),
    ]);
  return {
    set: useMutation({
      mutationFn: ({ key, value }: { key: string; value: string }) => api.platform.settings.set(key, value),
      onSettled: (_d, _e, v) => invalidate(v.key),
    }),
    reset: useMutation({ mutationFn: (key: string) => api.platform.settings.reset(key), onSettled: (_d, _e, key) => invalidate(key) }),
  };
}

/** Polls every 10 s so "runs building now" stays current. */
export function useBuildHosts(enabled = true) {
  return useQuery({ queryKey: queryKeys.buildHosts(), queryFn: () => api.platform.buildHosts.list(), enabled, refetchInterval: 10_000 });
}

export function useBuildHostMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: queryKeys.buildHosts() });
  return {
    create: useMutation({ mutationFn: (body: BuildHostInput) => api.platform.buildHosts.create(body), onSettled: invalidate }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: string; body: BuildHostInput }) => api.platform.buildHosts.update(id, body),
      onSettled: invalidate,
    }),
    remove: useMutation({ mutationFn: (id: string) => api.platform.buildHosts.remove(id), onSettled: invalidate }),
    test: useMutation({ mutationFn: (id: string) => api.platform.buildHosts.test(id), onSettled: invalidate }),
    testDraft: useMutation({ mutationFn: (body: BuildHostInput & { id?: string }) => api.platform.buildHosts.testDraft(body) }),
  };
}
