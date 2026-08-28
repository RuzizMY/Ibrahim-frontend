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
}

export const workspaces = {
  list: () => get<{ items: Workspace[] }>("/workspaces", { workspaceId: null }),
  create: (body: { name: string }) =>
    post<Workspace>("/workspaces", { body, workspaceId: null }),
  remove: (id: string) => del<void>(`/workspaces/${id}`, { workspaceId: null }),

  members: {
    list: (workspaceId: string) =>
      get<{ items: Member[] }>(`/workspaces/${workspaceId}/members`, { workspaceId: null }),
    add: (workspaceId: string, body: { email: string; role: Role }) =>
      post<{ userId: string; role: Role }>(`/workspaces/${workspaceId}/members`, {
        body,
        workspaceId: null,
      }),
    updateRole: (workspaceId: string, userId: string, body: { role: Role }) =>
      patch<{ userId: string; role: Role }>(
        `/workspaces/${workspaceId}/members/${userId}`,
        { body, workspaceId: null },
      ),
    remove: (workspaceId: string, userId: string) =>
      del<void>(`/workspaces/${workspaceId}/members/${userId}`, { workspaceId: null }),
  },
};
