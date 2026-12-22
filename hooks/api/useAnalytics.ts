// PLAN_12 D0 — semantic layer + query model hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  AnalyticsQuery,
  CreateJoinInput,
  CreatePolicyInput,
  CreateSemanticFieldInput,
  UpdatePolicyInput,
  UpdateSemanticFieldInput,
} from "@/lib/api/endpoints/analytics";
import { queryKeys } from "./queryKeys";

/** Every addressable field of a dataset — curated rows first, derived columns after. */
export function useSemanticFields(datasetId: string) {
  return useQuery({
    queryKey: queryKeys.semanticFields(datasetId),
    queryFn: () => api.analytics.fields.list(datasetId),
    enabled: !!datasetId,
  });
}

export function useDatasetJoins(datasetId: string) {
  return useQuery({
    queryKey: queryKeys.datasetJoins(datasetId),
    queryFn: () => api.analytics.joins.list(datasetId),
    enabled: !!datasetId,
  });
}

/**
 * A saved query model. Disabled until the model selects something, so a builder
 * that has not been filled in yet does not fire a request per keystroke.
 */
export function useAnalyticsQuery(query: AnalyticsQuery | null, ctx?: { dashboardId?: string; panelId?: string }) {
  const ready =
    !!query?.datasetId && ((query.dimensions?.length ?? 0) > 0 || (query.metrics?.length ?? 0) > 0);
  return useQuery({
    queryKey: queryKeys.analyticsQuery({ query, ctx }),
    queryFn: () => api.analytics.run(query!, ctx),
    enabled: ready,
  });
}

/** Editor preview — unsaved model, capped rows, and the compiled statement back. */
export function usePreviewAnalyticsQuery() {
  return useMutation({
    mutationFn: (query: AnalyticsQuery) => api.analytics.preview(query),
  });
}

function useFieldMutation<TArgs>(
  mutationFn: (args: TArgs & { datasetId: string }) => Promise<unknown>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (_data, args) => {
      qc.invalidateQueries({ queryKey: queryKeys.semanticFields(args.datasetId) });
      qc.invalidateQueries({ queryKey: ["analytics-query"] });
    },
  });
}

export function useCreateSemanticField() {
  return useFieldMutation<{ body: CreateSemanticFieldInput }>(({ datasetId, body }) =>
    api.analytics.fields.create(datasetId, body),
  );
}

export function useUpdateSemanticField() {
  return useFieldMutation<{ fieldId: string; body: UpdateSemanticFieldInput }>(
    ({ datasetId, fieldId, body }) => api.analytics.fields.update(datasetId, fieldId, body),
  );
}

export function useDeleteSemanticField() {
  return useFieldMutation<{ fieldId: string }>(({ datasetId, fieldId }) =>
    api.analytics.fields.remove(datasetId, fieldId),
  );
}

/** Typed on its own — the caller reads back which keys were created. */
export function useDeriveSemanticFields() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ datasetId, overwrite }: { datasetId: string; overwrite?: boolean }) =>
      api.analytics.fields.derive(datasetId, { overwrite }),
    onSuccess: (_data, args) => {
      qc.invalidateQueries({ queryKey: queryKeys.semanticFields(args.datasetId) });
      qc.invalidateQueries({ queryKey: ["analytics-query"] });
    },
  });
}

export function useCreateDatasetJoin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ datasetId, body }: { datasetId: string; body: CreateJoinInput }) =>
      api.analytics.joins.create(datasetId, body),
    onSuccess: (_d, args) => qc.invalidateQueries({ queryKey: queryKeys.datasetJoins(args.datasetId) }),
  });
}

export function useDeleteDatasetJoin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ datasetId, joinId }: { datasetId: string; joinId: string }) =>
      api.analytics.joins.remove(datasetId, joinId),
    onSuccess: (_d, args) => {
      qc.invalidateQueries({ queryKey: queryKeys.datasetJoins(args.datasetId) });
      qc.invalidateQueries({ queryKey: queryKeys.semanticFields(args.datasetId) });
    },
  });
}

// ── PLAN_12 D5 — row/column policies ────────────────────────────────────────

/**
 * The policies on a dataset. Admin-only server-side, so a 403 here is the
 * expected answer for an editor rather than a bug — the panel that uses it is
 * only rendered for someone who can act on it.
 */
export function useDatasetPolicies(datasetId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.datasetPolicies(datasetId),
    queryFn: () => api.analytics.policies.list(datasetId),
    enabled: !!datasetId && enabled,
    retry: false,
  });
}

/**
 * What the CURRENT viewer is subject to. Readable by anyone who can open the
 * dataset, because "you are seeing a filtered view" is information the person
 * looking at the numbers needs more than the admin does.
 */
export function useEffectivePolicy(datasetId: string) {
  return useQuery({
    queryKey: queryKeys.datasetPolicyEffect(datasetId),
    queryFn: () => api.analytics.policies.effective(datasetId),
    enabled: !!datasetId,
  });
}

function usePolicyMutation<TArgs extends { datasetId: string }>(
  mutationFn: (args: TArgs) => Promise<unknown>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (_data, args) => {
      qc.invalidateQueries({ queryKey: queryKeys.datasetPolicies(args.datasetId) });
      qc.invalidateQueries({ queryKey: queryKeys.datasetPolicyEffect(args.datasetId) });
      // A policy changes which rows and columns every chart on this dataset
      // may read, so cached results for it are no longer answers to anything.
      qc.invalidateQueries({ queryKey: queryKeys.semanticFields(args.datasetId) });
      qc.invalidateQueries({ queryKey: ["analytics-query"] });
    },
  });
}

export function useCreateDatasetPolicy() {
  return usePolicyMutation<{ datasetId: string; body: CreatePolicyInput }>(({ datasetId, body }) =>
    api.analytics.policies.create(datasetId, body),
  );
}

export function useUpdateDatasetPolicy() {
  return usePolicyMutation<{ datasetId: string; policyId: string; body: UpdatePolicyInput }>(
    ({ datasetId, policyId, body }) => api.analytics.policies.update(datasetId, policyId, body),
  );
}

export function useDeleteDatasetPolicy() {
  return usePolicyMutation<{ datasetId: string; policyId: string }>(({ datasetId, policyId }) =>
    api.analytics.policies.remove(datasetId, policyId),
  );
}

/** "What would this subject see" — a mutation because it is a question, not a resource. */
export function useSimulatePolicy() {
  return useMutation({
    mutationFn: ({
      datasetId,
      ...body
    }: {
      datasetId: string;
      userId?: string;
      role?: string;
      embedId?: string;
      claims?: Record<string, unknown>;
    }) => api.analytics.policies.simulate(datasetId, body),
  });
}

// ── PLAN_12 D6 — AI ─────────────────────────────────────────────────────────

/** Proposes a dashboard; stores nothing. Creating it stays a separate, deliberate act. */
export function useGenerateDashboard() {
  return useMutation({
    mutationFn: (body: { datasetId: string; prompt: string; modelId?: string }) =>
      api.analytics.ai.generateDashboard(body),
  });
}

/** Describes results the SERVER just ran — every line labelled with where it came from. */
export function useAnalyticsInsights() {
  return useMutation({
    mutationFn: (body: { query: AnalyticsQuery; question?: string; modelId?: string }) =>
      api.analytics.ai.insights(body),
  });
}
