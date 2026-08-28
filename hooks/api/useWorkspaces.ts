// Workspace + membership hooks. Membership is path-scoped, not header-scoped.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Role } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useWorkspaces() {
  return useQuery({ queryKey: queryKeys.workspaces(), queryFn: () => api.workspaces.list() });
}

export function useCreateWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.workspaces.create({ name }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.workspaces() });
      qc.invalidateQueries({ queryKey: queryKeys.me() });
    },
  });
}

export function useDeleteWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.workspaces.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.workspaces() });
      qc.invalidateQueries({ queryKey: queryKeys.me() });
    },
  });
}

export function useMembers(workspaceId: string) {
  return useQuery({
    queryKey: ["members", workspaceId],
    queryFn: () => api.workspaces.members.list(workspaceId),
    enabled: !!workspaceId,
  });
}

export function useAddMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, email, role }: { workspaceId: string; email: string; role: Role }) =>
      api.workspaces.members.add(workspaceId, { email, role }),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ["members", v.workspaceId] }),
  });
}

export function useUpdateMemberRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, userId, role }: { workspaceId: string; userId: string; role: Role }) =>
      api.workspaces.members.updateRole(workspaceId, userId, { role }),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ["members", v.workspaceId] }),
  });
}

export function useRemoveMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ workspaceId, userId }: { workspaceId: string; userId: string }) =>
      api.workspaces.members.remove(workspaceId, userId),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ["members", v.workspaceId] }),
  });
}
