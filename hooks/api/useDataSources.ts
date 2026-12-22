// Data source hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreateSourceInput,
  UpdateSourceInput,
} from "@/lib/api/endpoints/data-sources";
import type { ListQuery, SourceStatus } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

type ListArgs = ListQuery & { type?: string; status?: SourceStatus };

export function useDataSources(args?: ListArgs) {
  return useQuery({
    queryKey: queryKeys.dataSources(args),
    queryFn: () => api.dataSources.list(args),
  });
}

export function useDataSource(id: string) {
  return useQuery({
    queryKey: queryKeys.dataSource(id),
    queryFn: () => api.dataSources.get(id),
    enabled: !!id,
  });
}

export function useCreateDataSource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSourceInput) => api.dataSources.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["data-sources"] }),
  });
}

export function useUpdateDataSource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateSourceInput }) =>
      api.dataSources.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["data-sources"] }),
  });
}

export function useDeleteDataSource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.dataSources.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["data-sources"] }),
  });
}

export function useTestDataSource() {
  return useMutation({ mutationFn: (id: string) => api.dataSources.test(id) });
}

// ─── Schema introspection (lazy; enable when a tree node expands) ───────────

export function useEsIndices(id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...queryKeys.dataSource(id), "es-indices"],
    queryFn: () => api.dataSources.esIndices(id),
    enabled: enabled && !!id,
    staleTime: 60_000,
  });
}

export function useSqlSchemas(id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...queryKeys.dataSource(id), "sql-schemas"],
    queryFn: () => api.dataSources.sqlSchemas(id),
    enabled: enabled && !!id,
    staleTime: 60_000,
  });
}

/** Columns of one table; the caller parses with `lib/sql-introspect.ts`. */
export function useSqlTable(id: string, schema: string, table: string, enabled: boolean) {
  return useQuery({
    queryKey: [...queryKeys.dataSource(id), "sql-table", schema, table],
    queryFn: () => api.dataSources.sqlTable(id, schema, table),
    enabled: enabled && !!id && !!schema && !!table,
    staleTime: 60_000,
  });
}

export function useMongoCollections(id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...queryKeys.dataSource(id), "mongo-collections"],
    queryFn: () => api.dataSources.mongoCollections(id),
    enabled: enabled && !!id,
    staleTime: 60_000,
  });
}
