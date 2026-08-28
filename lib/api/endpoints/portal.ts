// PLAN_10 Phase 7 — the customer portal's own API surface.
//
// Deliberately a separate module from `support.ts`. Every call here passes
// `workspaceId: null`, which tells the client not to send `X-Workspace-Id`: the
// portal caller is a customer, not a workspace member, and the backend resolves
// the tenant from the portal session cookie. Sending the staff header would be
// harmless (the routes ignore it) but it would also be a lie about who is asking.
import { get, post } from "../client";

/** Statuses collapsed for the customer — the internal set never reaches here. */
export type PortalCaseStatus =
  | "received"
  | "in_progress"
  | "waiting_on_you"
  | "resolved"
  | "closed";

export interface PortalCase {
  id: string;
  key: string;
  title: string;
  description: string;
  status: PortalCaseStatus;
  awaitingYou: boolean;
  priority: "P1" | "P2" | "P3" | "P4";
  channel: string;
  resolutionSummary: string;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  firstResponseDueAt: string | null;
  answered: boolean;
}

export interface PortalMessage {
  id: string;
  direction: "inbound" | "outbound";
  author: "you" | "support";
  body: string;
  attachments: Array<{ name: string; contentType: string; size: number; url?: string }>;
  createdAt: string;
}

export interface PortalTask {
  id: string;
  title: string;
  done: boolean;
  dueAt: string | null;
}

export interface PortalCaseDetail extends PortalCase {
  messages: PortalMessage[];
  tasks: PortalTask[];
}

/** What an anonymous visitor may know — branding, and nothing about customers. */
export interface PortalPublicSettings {
  enabled: boolean;
  brandName: string;
  brandColor: string;
  welcomeMessage: string;
  allowCaseCreation: boolean;
  knowledgeEnabled: boolean;
  /** false when no email channel is wired: the UI says so instead of failing later */
  signInAvailable: boolean;
}

export interface PortalSessionInfo {
  identity: { email: string; customerId: string };
  settings: PortalPublicSettings;
  showTasks: boolean;
}

export interface PortalKnowledgeItem {
  id: string;
  title: string;
  excerpt: string;
  updatedAt: string;
}

const opts = { workspaceId: null as null };

export const portal = {
  /** Branding for the sign-in screen. Safe before any session exists. */
  publicSettings: (workspaceId: string) =>
    get<PortalPublicSettings>(`/portal/${workspaceId}/settings`, opts),

  /**
   * Ask for a sign-in link. Always resolves the same way whatever happened —
   * the backend refuses to tell an anonymous caller whether an address is known.
   */
  requestLink: (workspaceId: string, email: string) =>
    post<{ accepted: true }>(`/portal/${workspaceId}/auth/request`, { ...opts, body: { email } }),

  verify: (workspaceId: string, token: string) =>
    post<{ identity: { name: string; email: string }; settings: PortalPublicSettings }>(
      "/portal/auth/verify",
      { ...opts, body: { workspaceId, token } },
    ),

  logout: () => post<{ ok: true }>("/portal/auth/logout", { ...opts, body: {} }),

  session: () => get<PortalSessionInfo>("/portal/session", opts),

  cases: () => get<{ items: PortalCase[] }>("/portal/cases", opts),

  case: (id: string) => get<PortalCaseDetail>(`/portal/cases/${id}`, opts),

  createCase: (body: { title: string; description: string; urgency?: "low" | "normal" | "high" }) =>
    post<PortalCase>("/portal/cases", { ...opts, body }),

  reply: (id: string, body: string) =>
    post<PortalMessage>(`/portal/cases/${id}/messages`, { ...opts, body: { body } }),

  /** Confirm closes the case; rejecting reopens it with the comment as a reply. */
  confirmResolution: (id: string, confirmed: boolean, comment = "") =>
    post<PortalCase>(`/portal/cases/${id}/confirm-resolution`, {
      ...opts,
      body: { confirmed, comment },
    }),

  knowledge: (q?: string) =>
    get<{ enabled: boolean; items: PortalKnowledgeItem[] }>("/portal/knowledge", {
      ...opts,
      query: { q },
    }),

  article: (id: string) =>
    get<{ title: string; content: string; updatedAt: string | null }>(`/portal/knowledge/${id}`, opts),
};
