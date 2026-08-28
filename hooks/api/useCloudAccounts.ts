// Cloud account hooks: connect provider credentials, view resources/cost, reveal.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CloudAccountProvider,
  CloudMetricsQuery,
  CreateCloudAccountInput,
  UpdateCloudAccountInput,
} from "@/lib/api/endpoints/cloud-accounts";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useCloudAccounts(args?: ListQuery & { provider?: CloudAccountProvider }) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts(args),
    queryFn: () => api.cloudAccounts.list(args),
  });
}

export function useCloudAccount(id: string) {
  return useQuery({
    queryKey: queryKeys.cloudAccount(id),
    queryFn: () => api.cloudAccounts.get(id),
    enabled: !!id,
  });
}

export function useCloudResources(id: string, args?: { type?: string; region?: string }) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts({ id, resources: true, ...args }),
    queryFn: () => api.cloudAccounts.resources(id, args),
    enabled: !!id,
  });
}

export function useCloudCost(id: string, args?: { from?: string; to?: string }) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts({ id, cost: true, ...args }),
    queryFn: () => api.cloudAccounts.cost(id, args),
    enabled: !!id,
  });
}

/** CloudWatch metrics — AWS accounts only. Pass `enabled=false` to defer. */
export function useCloudMetrics(id: string, args?: CloudMetricsQuery, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts({ id, metrics: true, ...args }),
    queryFn: () => api.cloudAccounts.metrics(id, args),
    enabled: !!id && enabled,
  });
}

export function useCreateCloudAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateCloudAccountInput) => api.cloudAccounts.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cloud-accounts"] }),
  });
}

export function useUpdateCloudAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateCloudAccountInput }) =>
      api.cloudAccounts.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cloud-accounts"] }),
  });
}

export function useDeleteCloudAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.cloudAccounts.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cloud-accounts"] }),
  });
}

export function useTestCloudAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.cloudAccounts.test(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cloud-accounts"] }),
  });
}

export function useRevealCloudAccount() {
  return useMutation({
    mutationFn: (id: string) => api.cloudAccounts.reveal(id),
  });
}
