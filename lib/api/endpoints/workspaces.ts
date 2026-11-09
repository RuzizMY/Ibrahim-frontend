// Workspaces + membership management. Membership is checked against the path id,
// not the X-Workspace-Id header, so these calls omit the header (workspaceId: null).
import { get, post, patch, del } from "../client";
import type { Role } from "../types";

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  role: Role;
}

export interface Member {
  userId: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
  /**
   * Whether the caller may reset this member's password. `reason` says why not —
   * a reset needs admin in EVERY workspace the member belongs to.
   */
  passwordReset: { allowed: boolean; reason: string | null };
  /** docs/TEAMS.md TM4 — set on a team's service account (a token owner that cannot sign in) */
  serviceTeamId?: string | null;
}

/** `name` + `password` create the account when no one has one under `email`. */
export interface AddMemberInput {
  email: string;
  role: Role;
  name?: string;
  password?: string;
}

export const workspaces = {
  list: () => get<{ items: Workspace[] }>("/workspaces", { workspaceId: null }),
  create: (body: { name: string }) =>
    post<Workspace>("/workspaces", { body, workspaceId: null }),
  remove: (id: string) => del<void>(`/workspaces/${id}`, { workspaceId: null }),

  members: {
    list: (workspaceId: string) =>
      get<{ items: Member[] }>(`/workspaces/${workspaceId}/members`, { workspaceId: null }),
    add: (workspaceId: string, body: AddMemberInput) =>
      post<{ userId: string; role: Role; accountCreated: boolean }>(`/workspaces/${workspaceId}/members`, {
        body,
        workspaceId: null,
      }),
    updateRole: (workspaceId: string, userId: string, body: { role: Role }) =>
      patch<{ userId: string; role: Role }>(
        `/workspaces/${workspaceId}/members/${userId}`,
        { body, workspaceId: null },
      ),
    resetPassword: (workspaceId: string, userId: string, body: { password: string }) =>
      post<{ userId: string; signedOut: boolean }>(
        `/workspaces/${workspaceId}/members/${userId}/password`,
        { body, workspaceId: null },
      ),
    remove: (workspaceId: string, userId: string) =>
      del<void>(`/workspaces/${workspaceId}/members/${userId}`, { workspaceId: null }),
  },
};
