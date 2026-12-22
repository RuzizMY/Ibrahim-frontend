// Alert rules + alert instances hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  AlertRulePreviewInput,
  AlertStatus,
  CreateAlertRuleInput,
  UpdateAlertRuleInput,
} from "@/lib/api/endpoints/alerts";
import type { ListQuery, Severity } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useAlertRules(
  args?: ListQuery & { enabled?: boolean; severity?: Severity; serviceId?: string },
) {
  return useQuery({
    queryKey: queryKeys.alertRules(args),
    queryFn: () => api.alerts.rules.list(args),
  });
}

/** Rules attached to one monitored service (metric condition or service label). */
export function useServiceAlertRules(serviceId: string, args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.alertRules({ ...args, serviceId }),
    queryFn: () => api.alerts.rules.list({ ...args, serviceId }),
    enabled: !!serviceId,
  });
}

export function useAlertRule(id: string) {
  return useQuery({
    queryKey: queryKeys.alertRules({ id }),
    queryFn: () => api.alerts.rules.get(id),
    enabled: !!id,
  });
}

export function useCreateAlertRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAlertRuleInput) => api.alerts.rules.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alert-rules"] }),
  });
}

/** "Apply to other services" — one copy per ticked service. */
export function useCopyAlertRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, serviceIds }: { id: string; serviceIds: string[] }) => api.alerts.rules.copy(id, serviceIds),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alert-rules"] }),
  });
}

export function useUpdateAlertRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateAlertRuleInput }) =>
      api.alerts.rules.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alert-rules"] }),
  });
}

export function useDeleteAlertRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.alerts.rules.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alert-rules"] }),
  });
}

/** O4 — how a rule's status changed over time, newest first. */
export function useAlertRuleTransitions(ruleId: string, limit = 50) {
  return useQuery({
    queryKey: [...queryKeys.alertRules({ id: ruleId }), "transitions", limit],
    queryFn: () => api.alerts.rules.transitions(ruleId, { limit }),
    enabled: !!ruleId,
    refetchInterval: 30_000,
  });
}

/** Evaluate a saved rule now — no state change, no notifications. */
export function useTestAlertRule() {
  return useMutation({ mutationFn: (id: string) => api.alerts.rules.test(id) });
}

/** Dry-run an unsaved rule: real value + the message its channels would send. */
export function usePreviewAlertRule() {
  return useMutation({
    mutationFn: (body: AlertRulePreviewInput) => api.alerts.rules.preview(body),
  });
}

export function useAlerts(
  args?: ListQuery & { status?: AlertStatus; severity?: Severity; ruleId?: string },
) {
  return useQuery({
    queryKey: queryKeys.alerts(args),
    queryFn: () => api.alerts.instances.list(args),
  });
}

export function useAcknowledgeAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.alerts.instances.acknowledge(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}

export function useResolveAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) =>
      api.alerts.instances.resolve(id, { note }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}

export function useSilenceAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, until }: { id: string; until: string }) =>
      api.alerts.instances.silence(id, { until }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}
