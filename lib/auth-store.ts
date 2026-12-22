// Auth/session state: the current user (loaded via /auth/me by AuthProvider) and
// the active workspace selection. The active workspace id is persisted and bridged
// to the API client via registerWorkspaceGetter so requests carry X-Workspace-Id.

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { registerWorkspaceGetter } from "./api/workspace";
import type { MeResponse, User, WorkspaceMembership } from "./api/endpoints/auth";

interface AuthStore {
  user: User | null;
  workspaces: WorkspaceMembership[];
  activeWorkspaceId: string | null;
  /** Populate from a /auth/me response; defaults the active workspace if unset/stale. */
  setMe: (me: MeResponse | null) => void;
  switchWorkspace: (id: string) => void;
  clear: () => void;
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      user: null,
      workspaces: [],
      activeWorkspaceId: null,
      setMe: (me) => {
        if (!me) {
          set({ user: null, workspaces: [], activeWorkspaceId: null });
          return;
        }
        const current = get().activeWorkspaceId;
        const stillValid = current && me.workspaces.some((w) => w.id === current);
        set({
          user: me.user,
          workspaces: me.workspaces,
          activeWorkspaceId: stillValid ? current : (me.workspaces[0]?.id ?? null),
        });
      },
      switchWorkspace: (id) => set({ activeWorkspaceId: id }),
      clear: () => set({ user: null, workspaces: [], activeWorkspaceId: null }),
    }),
    {
      name: "ibrahim-auth",
      // Only the workspace choice needs to survive reloads; user is re-fetched.
      partialize: (s) => ({ activeWorkspaceId: s.activeWorkspaceId }),
    },
  ),
);

// Bridge the client's workspace getter to this store (module-load side effect).
registerWorkspaceGetter(() => useAuthStore.getState().activeWorkspaceId);

export const activeWorkspaceId = () => useAuthStore.getState().activeWorkspaceId;

/** Active workspace slug — the first crumb of every `Frame`. */
export const useWorkspaceSlug = (): string =>
  useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId)?.slug ?? "workspace");
