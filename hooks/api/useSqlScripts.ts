// Saved SQL script hooks — the SQL console's script library.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreateSqlScriptInput,
  ListSqlScriptsQuery,
  UpdateSqlScriptInput,
} from "@/lib/api/endpoints/sql-scripts";
import { queryKeys } from "./queryKeys";

export function useSqlScripts(args?: ListSqlScriptsQuery) {
  return useQuery({
    queryKey: queryKeys.sqlScripts(args),
    queryFn: () => api.sqlScripts.list(args),
  });
}

export function useSqlScript(id: string) {
  return useQuery({
    queryKey: queryKeys.sqlScript(id),
    queryFn: () => api.sqlScripts.get(id),
    enabled: !!id,
  });
}

export function useCreateSqlScript() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSqlScriptInput) => api.sqlScripts.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sql-scripts"] }),
  });
}

export function useUpdateSqlScript() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateSqlScriptInput }) =>
      api.sqlScripts.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sql-scripts"] }),
  });
}

export function useDeleteSqlScript() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.sqlScripts.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sql-scripts"] }),
  });
}
