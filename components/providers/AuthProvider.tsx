"use client";

// Loads the current session (/auth/me) into the auth store and exposes it via
// context. Must sit inside QueryProvider. Does not gate rendering (structure-only
// pass) — it surfaces `user`/`isLoading` so pages/guards can decide later.
import { createContext, useContext, type ReactNode } from "react";
import { useMe } from "@/hooks/api/useAuth";
import { useAuthStore } from "@/lib/auth-store";
import type { User, WorkspaceMembership } from "@/lib/api/endpoints/auth";

interface AuthContextValue {
  user: User | null;
  workspaces: WorkspaceMembership[];
  activeWorkspaceId: string | null;
  switchWorkspace: (id: string) => void;
  isLoading: boolean;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { isLoading, isError } = useMe();
  const user = useAuthStore((s) => s.user);
  const workspaces = useAuthStore((s) => s.workspaces);
  const activeWorkspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const switchWorkspace = useAuthStore((s) => s.switchWorkspace);

  const value: AuthContextValue = {
    user,
    workspaces,
    activeWorkspaceId,
    switchWorkspace,
    isLoading,
    isAuthenticated: !!user && !isError,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
