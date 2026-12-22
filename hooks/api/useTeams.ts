// docs/TEAMS.md — teams, ownership, module + object access, team tokens, on-call.
"use client";

import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { moduleForPath } from "@/lib/module-routes";
import { api } from "@/lib/api";
import type {
  GrantLevel,
  ModuleKey,
  OncallInput,
  OwnableType,
  RestrictableType,
  SubjectKind,
  TeamRole,
} from "@/lib/api/endpoints/teams";
import type { TokenScope } from "@/lib/api/endpoints/api-tokens";
import { queryKeys } from "./queryKeys";

/**
 * Any team, membership, grant or owner change can move what someone may see, so
 * every access-shaped cache goes together. Keys are `[domain, workspace, …]`, so
 * a domain-only prefix reaches every workspace's copy.
 */
function invalidateAccess(qc: QueryClient) {
  for (const domain of ["teams", "my-access", "module-access", "access-simulate", "owners", "object-access", "oncall-now"]) {
    qc.invalidateQueries({ queryKey: [domain] });
  }
}

// ---- teams --------------------------------------------------------------------

export function useTeams() {
  return useQuery({ queryKey: queryKeys.teams(), queryFn: () => api.teams.list() });
}

export function useTeam(id: string | null) {
  return useQuery({ queryKey: queryKeys.team(id ?? ""), queryFn: () => api.teams.get(id!), enabled: !!id });
}

export function useCreateTeam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; slug?: string; description?: string }) => api.teams.create(body),
    onSuccess: () => invalidateAccess(qc),
  });
}

export function useUpdateTeam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; slug?: string; description?: string }) =>
      api.teams.update(id, body),
    onSuccess: () => invalidateAccess(qc),
  });
}

export function useDeleteTeam() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.teams.remove(id), onSuccess: () => invalidateAccess(qc) });
}

export function useImportLegacyTeams() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api.teams.importLegacy(), onSuccess: () => invalidateAccess(qc) });
}

export function useAddTeamMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ teamId, userId, teamRole }: { teamId: string; userId: string; teamRole?: TeamRole }) =>
      api.teams.members.add(teamId, { userId, teamRole }),
    onSuccess: () => invalidateAccess(qc),
  });
}

export function useUpdateTeamMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ teamId, userId, teamRole }: { teamId: string; userId: string; teamRole: TeamRole }) =>
      api.teams.members.update(teamId, userId, { teamRole }),
    onSuccess: () => invalidateAccess(qc),
  });
}

export function useRemoveTeamMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ teamId, userId }: { teamId: string; userId: string }) => api.teams.members.remove(teamId, userId),
    onSuccess: () => invalidateAccess(qc),
  });
}

// ---- team service-account tokens (TM4) ------------------------------------------

export function useTeamTokens(teamId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.teamTokens(teamId ?? ""),
    queryFn: () => api.teams.tokens.list(teamId!),
    enabled: !!teamId && enabled,
  });
}

export function useCreateTeamToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ teamId, ...body }: { teamId: string; name: string; scopes: TokenScope[]; expiresAt?: string }) =>
      api.teams.tokens.create(teamId, body),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: queryKeys.teamTokens(v.teamId) });
      qc.invalidateQueries({ queryKey: queryKeys.team(v.teamId) });
    },
  });
}

export function useRevokeTeamToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ teamId, tokenId }: { teamId: string; tokenId: string }) => api.teams.tokens.revoke(teamId, tokenId),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: queryKeys.teamTokens(v.teamId) }),
  });
}

// ---- on-call (TM4) --------------------------------------------------------------

export function useTeamOncall(teamId: string | null) {
  return useQuery({
    queryKey: queryKeys.teamOncall(teamId ?? ""),
    queryFn: () => api.teams.oncall.get(teamId!),
    enabled: !!teamId,
  });
}

export function useSaveTeamOncall() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ teamId, ...body }: OncallInput & { teamId: string }) => api.teams.oncall.put(teamId, body),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: queryKeys.teamOncall(v.teamId) });
      qc.invalidateQueries({ queryKey: queryKeys.oncallNow() });
    },
  });
}

export function useDeleteTeamOncall() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (teamId: string) => api.teams.oncall.remove(teamId),
    onSuccess: (_d, teamId) => {
      qc.invalidateQueries({ queryKey: queryKeys.teamOncall(teamId) });
      qc.invalidateQueries({ queryKey: queryKeys.oncallNow() });
    },
  });
}

export function useOncallNow() {
  return useQuery({ queryKey: queryKeys.oncallNow(), queryFn: () => api.teams.oncall.now() });
}

// ---- ownership (TM1) --------------------------------------------------------------

export function useOwner(resourceType: OwnableType, resourceId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.owners({ resourceType, ids: resourceId }),
    queryFn: () => api.owners.forIds(resourceType, [resourceId!]),
    enabled: !!resourceId,
    select: (d) => d.items[0]?.team ?? null,
  });
}

export function useSetOwner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ resourceType, resourceId, teamId }: { resourceType: OwnableType; resourceId: string; teamId: string | null }) => {
      if (teamId) await api.owners.set(resourceType, resourceId, teamId);
      else await api.owners.clear(resourceType, resourceId);
    },
    onSuccess: () => invalidateAccess(qc),
  });
}

// ---- module access (TM2) ------------------------------------------------------------

export function useMyAccess(enabled = true) {
  return useQuery({
    queryKey: queryKeys.myAccess(),
    queryFn: () => api.access.me(),
    enabled,
    staleTime: 60_000,
  });
}

export function useModuleAccess() {
  return useQuery({ queryKey: queryKeys.moduleAccess(), queryFn: () => api.access.modules() });
}

export function useSetModuleRestricted() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ module, restricted }: { module: ModuleKey; restricted: boolean }) =>
      api.access.setRestricted(module, restricted),
    onSuccess: () => invalidateAccess(qc),
  });
}

export function useGrantModule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { subjectKind: SubjectKind; subjectId: string; module: ModuleKey; level: GrantLevel; expiresAt?: string | null }) =>
      api.access.grant(body),
    onSuccess: () => invalidateAccess(qc),
  });
}

export function useRevokeModuleGrant() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (grantId: string) => api.access.revoke(grantId), onSuccess: () => invalidateAccess(qc) });
}

export function useSimulateAccess(userId: string | null) {
  return useQuery({
    queryKey: queryKeys.accessSimulate(userId ?? ""),
    queryFn: () => api.access.simulate(userId!),
    enabled: !!userId,
  });
}

// ---- per-object access (TM3) ----------------------------------------------------------

export function useObjectAccess(type: RestrictableType, id: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.objectAccess(type, id ?? ""),
    queryFn: () => api.access.objects.get(type, id!),
    enabled: !!id && enabled,
    retry: false,
  });
}

export function useGrantObject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      type,
      id,
      ...body
    }: {
      type: RestrictableType;
      id: string;
      subjectKind: SubjectKind;
      subjectId: string;
      level: "view" | "operate";
      expiresAt?: string | null;
    }) => api.access.objects.grant(type, id, body),
    onSuccess: () => invalidateAccess(qc),
  });
}

export function useRevokeObjectGrant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (grantId: string) => api.access.objects.revoke(grantId),
    onSuccess: () => invalidateAccess(qc),
  });
}

/**
 * `(href) => boolean` — false only when /me/access says the route's module is
 * `none`. Unknown (loading, failed, core route) is shown: hiding a page because a
 * request has not answered yet would be a worse lie than showing one the server
 * will refuse.
 */
export function useRouteVisible(): (href: string) => boolean {
  const access = useMyAccess();
  const modules = access.data?.modules;
  return useCallback(
    (href: string) => {
      if (!modules) return true;
      const m = moduleForPath(href);
      return !m || modules[m] !== "none";
    },
    [modules],
  );
}
