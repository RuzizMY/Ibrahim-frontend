// API Builder hooks: collections + runtime endpoints.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  AdhocSendInput,
  CollectionItem,
  CollectionVariable,
  DeployEndpointInput,
  EnvVariable,
  MockRouteDto,
  SendOverrides,
} from "@/lib/api/endpoints/api-builder";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useApiCollections(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.apiCollections(args),
    queryFn: () => api.apiBuilder.collections.list(args),
  });
}

export function useApiCollection(id: string) {
  return useQuery({
    queryKey: queryKeys.apiCollections({ id }),
    queryFn: () => api.apiBuilder.collections.get(id),
    enabled: !!id,
  });
}

export function useCreateApiCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; items?: CollectionItem[] }) =>
      api.apiBuilder.collections.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-collections"] }),
  });
}

export function usePutCollectionItems() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, items }: { id: string; items: CollectionItem[] }) =>
      api.apiBuilder.collections.putItems(id, { items }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-collections"] }),
  });
}

export function useRenameApiCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.apiBuilder.collections.rename(id, { name }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-collections"] }),
  });
}

export function useDeleteApiCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.apiBuilder.collections.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-collections"] }),
  });
}

export function useSetCollectionVariables() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, variables }: { id: string; variables: CollectionVariable[] }) =>
      api.apiBuilder.collections.setVariables(id, { variables }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-collections"] }),
  });
}

export function useShareCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; email?: string; access?: "view" | "edit"; link?: boolean }) =>
      api.apiBuilder.collections.share(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-collections"] }),
  });
}

export function useApiEnvironments() {
  return useQuery({
    queryKey: queryKeys.apiEnvironments(),
    queryFn: () => api.apiBuilder.environments.list(),
  });
}

export function useCreateApiEnvironment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; values?: EnvVariable[] }) => api.apiBuilder.environments.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-environments"] }),
  });
}

export function useUpdateApiEnvironment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; values?: EnvVariable[] }) =>
      api.apiBuilder.environments.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-environments"] }),
  });
}

export function useDeleteApiEnvironment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.apiBuilder.environments.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-environments"] }),
  });
}

// ── Mock servers ──────────────────────────────────────────────────────────

export function useMockServers(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.mockServers(args),
    queryFn: () => api.apiBuilder.mocks.list(args),
  });
}

export function useMockServer(id: string) {
  return useQuery({
    queryKey: queryKeys.mockServers({ id }),
    queryFn: () => api.apiBuilder.mocks.get(id),
    enabled: !!id,
  });
}

export function useCreateMockServer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; routes?: MockRouteDto[] }) => api.apiBuilder.mocks.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mock-servers"] }),
  });
}

export function usePutMockRoutes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, routes }: { id: string; routes: MockRouteDto[] }) =>
      api.apiBuilder.mocks.putRoutes(id, { routes }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mock-servers"] }),
  });
}

export function useDeleteMockServer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.apiBuilder.mocks.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mock-servers"] }),
  });
}

export function useImportOpenApiMock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) => api.apiBuilder.mocks.importOpenApi({ format: "openapi", data }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mock-servers"] }),
  });
}

export function useImportCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      api.apiBuilder.collections.import({ format: "postman", data }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-collections"] }),
  });
}

export function useSendApiRequest() {
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      params?: Record<string, string | number | boolean>;
      timeoutMs?: number;
      variables?: Record<string, string>;
      overrides?: SendOverrides;
      environmentId?: string;
    }) => api.apiBuilder.requests.send(id, body),
  });
}

/**
 * Send a request the workspace has not saved (the API catalog's "Try it"). Same
 * server-side path as a stored send, so nothing has to be written to a collection
 * before an operation can be exercised.
 */
export function useSendAdhocRequest() {
  return useMutation({
    mutationFn: (body: AdhocSendInput) => api.apiBuilder.requests.sendAdhoc(body),
  });
}

export function useEndpoints(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.endpoints(args),
    queryFn: () => api.apiBuilder.endpoints.list(args),
  });
}

export function useDeployEndpoint() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DeployEndpointInput) => api.apiBuilder.endpoints.deploy(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["endpoints"] }),
  });
}

export function useUpdateEndpoint() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<DeployEndpointInput> }) =>
      api.apiBuilder.endpoints.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["endpoints"] }),
  });
}

export function useUndeployEndpoint() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.apiBuilder.endpoints.undeploy(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["endpoints"] }),
  });
}

export function useEndpointStats(id: string) {
  return useQuery({
    queryKey: queryKeys.endpoints({ id, stats: true }),
    queryFn: () => api.apiBuilder.endpoints.stats(id),
    enabled: !!id,
  });
}
