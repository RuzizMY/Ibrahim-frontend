// Model registry hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreateModelInput,
  ProviderTestInput,
  UpdateModelInput,
} from "@/lib/api/endpoints/models";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useModels(args?: ListQuery) {
  return useQuery({ queryKey: queryKeys.models(args), queryFn: () => api.models.list(args) });
}

export function useModel(id: string) {
  return useQuery({
    queryKey: queryKeys.models({ id }),
    queryFn: () => api.models.get(id),
    enabled: !!id,
  });
}

export function useCreateModel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateModelInput) => api.models.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["models"] }),
  });
}

export function useUpdateModel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateModelInput }) =>
      api.models.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["models"] }),
  });
}

export function useDeleteModel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.models.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["models"] }),
  });
}

export function useSetModelApiEnabled() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      enabled ? api.models.enableApi(id) : api.models.disableApi(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["models"] }),
  });
}

/** Provider catalog — static per deployment, so it is cached for the session. */
export function useModelProviders() {
  return useQuery({
    queryKey: queryKeys.modelProviders(),
    queryFn: () => api.models.providers(),
    staleTime: 10 * 60_000,
  });
}

/** Connectivity + model listing for credentials that are not saved yet. */
export function useTestModelProvider() {
  return useMutation({
    mutationFn: (body: ProviderTestInput) => api.models.testProvider(body),
  });
}

/** Same probe for a registered model, using its vaulted credential. */
export function useTestModel() {
  return useMutation({ mutationFn: (id: string) => api.models.test(id) });
}

/** Whether this model already has an Observe service watching its call traffic. */
export function useModelMonitor(id: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.models({ id, monitor: true }),
    queryFn: () => api.models.monitorStatus(id),
    enabled: !!id && enabled,
  });
}

/** Create that service. Idempotent server-side, so a double click is harmless. */
export function useMonitorModel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.models.monitor(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["models"] });
      qc.invalidateQueries({ queryKey: ["services"] });
    },
  });
}

export function usePredict() {
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: Record<string, unknown> | FormData }) =>
      api.models.predict(id, input),
  });
}
