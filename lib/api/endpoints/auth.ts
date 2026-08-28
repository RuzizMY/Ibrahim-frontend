// Authentication: register/login/logout, current user, OIDC start.
import { get, post } from "../client";
import { API_BASE } from "../config";
import type { Role } from "../types";

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
}

export interface WorkspaceMembership {
  id: string;
  name: string;
  slug: string;
  role: Role;
}

export interface MeResponse {
  user: User;
  workspaces: WorkspaceMembership[];
}

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export const auth = {
  register: (body: RegisterInput) =>
    post<{ user: User }>("/auth/register", { body, workspaceId: null }),
  login: (body: LoginInput) =>
    post<{ user: User }>("/auth/login", { body, workspaceId: null }),
  logout: () => post<{ ok: true }>("/auth/logout", { workspaceId: null }),
  me: () => get<MeResponse>("/auth/me", { workspaceId: null }),
  /** Provider is `google` | `github`. Returns the URL to navigate the browser to. */
  oidcStartUrl: (provider: "google" | "github") =>
    `${API_BASE}/auth/oidc/${provider}/start`,
};
