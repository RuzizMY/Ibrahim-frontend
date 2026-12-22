"use client";

import { useMemo } from "react";
import { useMembers } from "@/hooks/api";
import { useAuthStore } from "@/lib/auth-store";

/** Members of the active workspace, for person cells, pickers and board lanes. */
export function useWorkspaceMembers() {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const { data, isLoading } = useMembers(workspaceId ?? "");
  const members = useMemo(() => data?.items ?? [], [data]);
  const byId = useMemo(() => new Map(members.map((m) => [m.userId, m])), [members]);
  return {
    members,
    isLoading,
    nameOf: (userId: string) => {
      const m = byId.get(userId);
      return m ? m.name || m.email : undefined;
    },
  };
}
