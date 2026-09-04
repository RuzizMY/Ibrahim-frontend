// §22.4 egress allow-list — which private hosts the SERVER may fetch for this
// workspace. Reads are viewer-level; adding and removing are admin-only, so a
// caller that is not an admin will see the entries and get a 403 on a write.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import { queryKeys } from "./queryKeys";

export function useEgressAllowlist(enabled = true) {
  return useQuery({
    queryKey: queryKeys.egressAllowlist(),
    queryFn: () => api.query.egress.list(),
    enabled,
  });
}

export function useAllowEgressHost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (host: string) => api.query.egress.allow(host),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["egress-allowlist"] }),
  });
}

export function useRevokeEgressHost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.query.egress.revoke(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["egress-allowlist"] }),
  });
}

/**
 * Whether this member may change the allow-list, so a screen can offer the
 * action instead of a button that answers 403. The server decides either way —
 * this only keeps the UI honest about what it is offering.
 */
export function useCanGovernEgress(): boolean {
  const workspaces = useAuthStore((s) => s.workspaces);
  const activeId = useAuthStore((s) => s.activeWorkspaceId);
  const role = workspaces.find((w) => w.id === activeId)?.role;
  return role === "admin" || role === "owner";
}
