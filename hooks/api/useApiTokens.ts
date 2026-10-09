// API token hooks (admin + session).
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { TokenScope } from "@/lib/api/endpoints/api-tokens";
import { queryKeys } from "./queryKeys";

export function useApiTokens() {
  return useQuery({ queryKey: queryKeys.apiTokens(), queryFn: () => api.apiTokens.list() });
}

export function useCreateApiToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; scopes: TokenScope[]; expiresAt?: string }) =>
      api.apiTokens.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-tokens"] }),
  });
}

export function useUpdateApiToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; scopes?: TokenScope[] }) =>
      api.apiTokens.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-tokens"] }),
  });
}

export function useRevokeApiToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.apiTokens.revoke(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-tokens"] }),
  });
}
