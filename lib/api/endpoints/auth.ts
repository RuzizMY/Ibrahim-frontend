// Authentication: register/login/logout, current user, OIDC start.
import { get, patch, post } from "../client";
import { API_BASE } from "../config";
import type { Role } from "../types";

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  preferences?: UserPreferences;
}

/**
 * Which dashboard opens as the first page, per user. It NAMES a dashboard
 * rather than describing one: the panels and their layout live in the
 * dashboards module, so the first page is a dashboard somebody built and not a
 * second, parallel dashboard system that would drift from it. Absent or null ⇒
 * the built-in workspace overview.
 */
export interface FirstPageDashboardPreference {
  dashboardId: string;
}

export interface UserPreferences {
  firstPageDashboard?: FirstPageDashboardPreference | null;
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

export interface UpdateUserPreferencesInput {
  firstPageDashboard?: FirstPageDashboardPreference | null;
}

/** One sign-in option the backend has configured. `sso` is the deployment's own OIDC provider. */
export interface AuthProvider {
  id: string;
  name: string;
}

/** What the login page may offer — read before anybody is signed in. */
export interface AuthProvidersResponse {
  passwordLogin: boolean;
  registration: boolean;
  /** A provider id to go straight to instead of showing the page, or null. */
  autoLogin: string | null;
  providers: AuthProvider[];
}

export interface LogoutResponse {
  ok: true;
  /** Set for an SSO session: where the provider's own session is ended. */
  redirectUrl?: string | null;
}

export const auth = {
  register: (body: RegisterInput) =>
    post<{ user: User }>("/auth/register", { body, workspaceId: null }),
  login: (body: LoginInput) =>
    post<{ user: User }>("/auth/login", { body, workspaceId: null }),
  logout: () => post<LogoutResponse>("/auth/logout", { workspaceId: null }),
  providers: () => get<AuthProvidersResponse>("/auth/providers", { workspaceId: null }),
  me: () => get<MeResponse>("/auth/me", { workspaceId: null }),
  updatePreferences: (body: UpdateUserPreferencesInput) =>
    patch<User>("/auth/me/preferences", { body, workspaceId: null }),
  /** `provider` is an id from `providers()`. Returns the URL to navigate the browser to. */
  oidcStartUrl: (provider: string) =>
    `${API_BASE}/auth/oidc/${encodeURIComponent(provider)}/start`,
};
