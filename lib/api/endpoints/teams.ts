// docs/TEAMS.md (backend) — teams, module access, ownership, per-object grants,
// team service-account tokens and on-call. All workspace-scoped via X-Workspace-Id.
import { get, post, put, patch, del } from "../client";
import type { Role } from "../types";
import type { TokenScope } from "./api-tokens";

/** The backend module catalogue (`src/lib/modules.ts`). */
export const MODULE_KEYS = [
  "apps",
  "observe",
  "alerts",
  "remediation",
  "fleet",
  "kubernetes",
  "cloud",
  "cloudflare",
  "workflows",
  "data",
  "dashboards",
  "api",
  "models",
  "assistant",
  "support",
  "pages",
  "security",
  "testing",
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export type AccessLevel = "none" | "view" | "operate" | "manage";
export type GrantLevel = Exclude<AccessLevel, "none">;
export type TeamRole = "maintainer" | "member";
export type SubjectKind = "team" | "user";

export interface Team {
  id: string;
  slug: string;
  name: string;
  description: string;
  source: "manual" | "scim";
  /** synced from an identity provider — membership is read-only here */
  synced: boolean;
  createdAt: string;
  updatedAt: string;
  memberCount?: number;
  myTeamRole?: TeamRole | null;
}

export interface TeamMember {
  userId: string;
  name: string;
  email: string;
  teamRole: TeamRole;
  addedAt: string;
  workspaceRole: Role | null;
}

export interface TeamDetail extends Team {
  members: TeamMember[];
  serviceAccountId: string | null;
  /** resource type → count of objects this team owns */
  owned: Record<string, number>;
  grants: Array<{ id: string; module: ModuleKey; level: GrantLevel; expiresAt: string | null }>;
  canManage: boolean;
}

export interface MyAccess {
  role: Role;
  privileged: boolean;
  modules: Record<ModuleKey, AccessLevel>;
  restricted: ModuleKey[];
  teams: Array<{ id: string; slug: string; name: string; teamRole: TeamRole }>;
}

export interface ModuleGrant {
  id: string;
  subjectKind: SubjectKind;
  subjectId: string;
  subjectName: string | null;
  level: GrantLevel;
  expiresAt: string | null;
  expired: boolean;
  createdAt?: string;
}

export interface ModuleAccessRow {
  key: ModuleKey;
  name: string;
  description: string;
  restricted: boolean;
  /** empty for non-admins */
  grants: ModuleGrant[];
}

export interface SimulatedAccess {
  user: { id: string; name: string | null; email: string | null };
  role: Role;
  privileged: boolean;
  teams: MyAccess["teams"];
  modules: Array<{
    key: ModuleKey;
    name: string;
    restricted: boolean;
    level: AccessLevel;
    via: Array<{ kind: "role" | "user" | "team"; id: string | null; name: string | null; level: GrantLevel }>;
  }>;
  /** resource type → how many restricted objects this member cannot see */
  hiddenObjects: Record<string, number>;
}

export type OwnableType =
  | "application"
  | "monitored_service"
  | "infra_node"
  | "k8s_cluster"
  | "workflow"
  | "dashboard"
  | "cloud_account"
  | "data_source";

export interface OwnerTeam {
  teamId: string;
  slug: string;
  name: string;
}

export interface OwnerRow {
  resourceType: OwnableType;
  resourceId: string;
  team: OwnerTeam;
  createdAt?: string;
}

/** Per-object restriction (TM3). */
export type RestrictableType = "application" | "environment" | "k8s_cluster" | "infra_node";

export interface ObjectAccess {
  resourceType: RestrictableType;
  resourceId: string;
  restricted: boolean;
  grants: Array<Omit<ModuleGrant, "level" | "createdAt"> & { level: "view" | "operate" }>;
}

export interface TeamToken {
  id: string;
  name: string;
  scopes: TokenScope[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface Shift {
  userId: string;
  userName?: string | null;
  from: string;
  to: string;
  override: boolean;
}

export interface OncallOverride {
  userId: string;
  from: string;
  to: string;
}

export interface OncallInput {
  rotation: string[];
  handoffHours: number;
  startsAt: string;
  overrides: OncallOverride[];
}

export interface TeamOncall {
  teamId: string;
  schedule: (OncallInput & { rotationNames: Array<string | null>; updatedAt: string }) | null;
  now: Shift | null;
  upcoming: Array<Shift | null>;
}

export const teams = {
  list: () => get<{ items: Team[] }>("/teams"),
  get: (id: string) => get<TeamDetail>(`/teams/${id}`),
  create: (body: { name: string; slug?: string; description?: string }) => post<Team>("/teams", { body }),
  update: (id: string, body: { name?: string; slug?: string; description?: string }) =>
    patch<Team>(`/teams/${id}`, { body }),
  remove: (id: string) => del<void>(`/teams/${id}`),
  importLegacy: () => post<{ teamsCreated: string[]; ownersSet: number }>("/teams/import-legacy", { body: {} }),

  members: {
    add: (teamId: string, body: { userId: string; teamRole?: TeamRole }) =>
      post<{ teamId: string; userId: string; teamRole: TeamRole }>(`/teams/${teamId}/members`, { body }),
    update: (teamId: string, userId: string, body: { teamRole: TeamRole }) =>
      patch<{ teamId: string; userId: string; teamRole: TeamRole }>(`/teams/${teamId}/members/${userId}`, { body }),
    remove: (teamId: string, userId: string) => del<void>(`/teams/${teamId}/members/${userId}`),
  },

  tokens: {
    list: (teamId: string) => get<{ serviceAccountId: string | null; items: TeamToken[] }>(`/teams/${teamId}/tokens`),
    create: (teamId: string, body: { name: string; scopes: TokenScope[]; expiresAt?: string }) =>
      post<TeamToken & { token: string; serviceAccountId: string }>(`/teams/${teamId}/tokens`, { body }),
    revoke: (teamId: string, tokenId: string) => del<void>(`/teams/${teamId}/tokens/${tokenId}`),
  },

  oncall: {
    get: (teamId: string) => get<TeamOncall>(`/teams/${teamId}/oncall`),
    put: (teamId: string, body: OncallInput) => put<{ teamId: string; now: Shift | null }>(`/teams/${teamId}/oncall`, { body }),
    remove: (teamId: string) => del<void>(`/teams/${teamId}/oncall`),
    now: () =>
      get<{ items: Array<{ teamId: string; teamName: string; slug: string; now: Shift | null }> }>("/oncall/now"),
  },
};

export const owners = {
  list: (q?: { resourceType?: OwnableType; teamId?: string }) =>
    get<{ ownableTypes: Array<{ type: OwnableType; module: ModuleKey; label: string }>; items: OwnerRow[] }>("/owners", {
      query: q,
    }),
  forIds: (resourceType: OwnableType, ids: string[]) =>
    get<{ items: OwnerRow[] }>("/owners", { query: { resourceType, ids: ids.join(",") } }),
  set: (resourceType: OwnableType, resourceId: string, teamId: string) =>
    put<OwnerRow>(`/owners/${resourceType}/${resourceId}`, { body: { teamId } }),
  clear: (resourceType: OwnableType, resourceId: string) => del<void>(`/owners/${resourceType}/${resourceId}`),
};

export const access = {
  me: () => get<MyAccess>("/me/access"),
  modules: () => get<{ levels: GrantLevel[]; items: ModuleAccessRow[] }>("/access/modules"),
  setRestricted: (module: ModuleKey, restricted: boolean) =>
    put<{ module: ModuleKey; restricted: boolean }>(`/access/modules/${module}`, { body: { restricted } }),
  grant: (body: { subjectKind: SubjectKind; subjectId: string; module: ModuleKey; level: GrantLevel; expiresAt?: string | null }) =>
    post<ModuleGrant>("/access/grants", { body }),
  revoke: (grantId: string) => del<void>(`/access/grants/${grantId}`),
  simulate: (userId: string) => get<SimulatedAccess>("/access/simulate", { query: { userId } }),

  objects: {
    get: (type: RestrictableType, id: string) => get<ObjectAccess>(`/access/objects/${type}/${id}`),
    grant: (
      type: RestrictableType,
      id: string,
      body: { subjectKind: SubjectKind; subjectId: string; level: "view" | "operate"; expiresAt?: string | null },
    ) => post<{ id: string; restrictedNow: boolean }>(`/access/objects/${type}/${id}/grants`, { body }),
    revoke: (grantId: string) => del<void>(`/access/objects/grants/${grantId}`),
  },
};
