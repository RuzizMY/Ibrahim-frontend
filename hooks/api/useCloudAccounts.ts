// Cloud account hooks: connect provider credentials, view resources/cost, reveal.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  ObservedCpuQuery,
  CloudAccountProvider,
  CloudMetricsQuery,
  CostBreakdownQuery,
  CostGroupBy,
  CreateCloudAccountInput,
  UpdateCloudAccountInput,
} from "@/lib/api/endpoints/cloud-accounts";
import { isInfraProvider } from "@/lib/api/endpoints/cloud-accounts";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useCloudAccounts(args?: ListQuery & { provider?: CloudAccountProvider }) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts(args),
    queryFn: () => api.cloudAccounts.list(args),
  });
}

/**
 * Accounts that run infrastructure — every provider except the edge ones
 * (Cloudflare). What `/cloud`'s tabs pick from; same cache entry as
 * `useCloudAccounts()`, filtered with `select`.
 */
export function useInfraCloudAccounts() {
  return useQuery({
    queryKey: queryKeys.cloudAccounts(undefined),
    queryFn: () => api.cloudAccounts.list(),
    select: (data) => ({ ...data, items: data.items.filter((a) => isInfraProvider(a.provider)) }),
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

// --- cost detail ----------------------------------------------------------
// Every one of these is a provider call the customer may be billed for (AWS
// Cost Explorer charges per request), so nothing here fetches until the panel
// that needs it is actually open — `enabled` is the point, not an optimization.

/** What this provider can be asked about its bill. Free; no provider API call. */
export function useCloudCostCapabilities(id: string) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts({ id, costCapabilities: true }),
    queryFn: () => api.cloudAccounts.costCapabilities(id),
    enabled: !!id,
    staleTime: Infinity,
  });
}

export function useCloudCostBreakdown(id: string, query: CostBreakdownQuery, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts({ id, breakdown: true, ...query }),
    queryFn: () => api.cloudAccounts.costBreakdown(id, query),
    enabled: !!id && enabled,
  });
}

export function useCloudCostExtras(id: string, query?: { from?: string; to?: string }, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts({ id, extras: true, ...query }),
    queryFn: () => api.cloudAccounts.costExtras(id, query),
    enabled: !!id && enabled,
  });
}

export function useCloudCostDimensionValues(
  id: string,
  query: { dimension: CostGroupBy; from?: string; to?: string },
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts({ id, dimValues: true, ...query }),
    queryFn: () => api.cloudAccounts.costDimensionValues(id, query),
    enabled: !!id && enabled,
  });
}

export function useCloudCostSignals(id: string, query?: { from?: string; to?: string }, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts({ id, signals: true, ...query }),
    queryFn: () => api.cloudAccounts.costSignals(id, query),
    enabled: !!id && enabled,
  });
}

/** The stored analysis for a window. Reading one never spends a model call. */
export function useCloudCostAnalysis(id: string, query?: { from?: string; to?: string }, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts({ id, analysis: true, ...query }),
    queryFn: () => api.cloudAccounts.costAnalysis(id, query),
    enabled: !!id && enabled,
  });
}

/** Spends a model turn, so it is a mutation and never fires on render. */
export function useAnalyzeCloudCost(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body?: { from?: string; to?: string; force?: boolean }) =>
      api.cloudAccounts.analyzeCost(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cloud-accounts"] }),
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

export function useObservedCpu(id: string, args: ObservedCpuQuery, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudAccounts({ id, observedCpu: true, ...args }),
    queryFn: () => api.cloudAccounts.observedCpu(id, args),
    enabled: !!id && !!args.resourceId && enabled,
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

/** docs/CONNECT_APPS.md §4.7 — whether Connect AWS is set up on this deployment. */
export function useAwsConnectStatus() {
  return useQuery({
    queryKey: ["cloud-accounts", "aws-connect"],
    queryFn: () => api.cloudAccounts.awsConnect.status(),
    staleTime: 60_000,
  });
}

export function useStartAwsConnect() {
  return useMutation({
    mutationFn: (body: { name: string; region: string }) => api.cloudAccounts.awsConnect.start(body),
  });
}

/** Polls while the stack is being created; stops once it connected or failed. */
export function useAwsConnectPending(id: string | null) {
  return useQuery({
    queryKey: ["cloud-accounts", "aws-connect", "pending", id],
    queryFn: () => api.cloudAccounts.awsConnect.pending(id!),
    enabled: Boolean(id),
    refetchInterval: (q) => (q.state.status === "error" || (q.state.data && q.state.data.state !== "waiting") ? false : 4000),
  });
}

export function usePasteAwsRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, roleArn }: { id: string; roleArn: string }) => api.cloudAccounts.awsConnect.pasteRole(id, roleArn),
    onSuccess: (p) => {
      qc.setQueryData(["cloud-accounts", "aws-connect", "pending", p.id], p);
      if (p.accountId) qc.invalidateQueries({ queryKey: ["cloud-accounts"] });
    },
  });
}
