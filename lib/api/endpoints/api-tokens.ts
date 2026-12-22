// API token management (admin + session only). Plaintext returned only on create.
import { get, post, patch, del } from "../client";

export type TokenScope =
  | "read:*"
  | "write:workflows"
  | "run:workflows"
  | "write:connectors"
  | "read:alerts"
  | "write:alerts"
  | "run:pipelines"
  | "deploy:*"
  | "predict:models"
  | "invoke:apis"
  | "write:state-machines"
  | "write:infra"
  | "write:pages"
  /** PLAN_7 T0 — OTLP ingest for apps with no agent. Write-only: grants no read. */
  | "ingest:telemetry"
  /** PLAN_9 N1 — assistant sessions, messages, approval decisions. Reads ride read:*. */
  | "write:assistant"
  /** PLAN_10 Phase 1 — support cases/customers/tasks/SLA. Reads ride read:*. */
  | "write:support"
  /** PLAN_10 Phase 2 — browser diagnostic SDK ingest. Write-only: grants no read. */
  | "ingest:support"
  /** docs/TEAMS.md TM4 — an identity provider syncing users and groups over SCIM 2.0 (admin-owned tokens only). */
  | "write:scim";

export interface ApiToken {
  id: string;
  name: string;
  scopes: TokenScope[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedApiToken extends ApiToken {
  /** Plaintext (prefix `ibr_`) — shown only once. */
  token: string;
}

export const apiTokens = {
  list: () => get<{ items: ApiToken[] }>("/api-tokens"),
  create: (body: { name: string; scopes: TokenScope[]; expiresAt?: string }) =>
    post<CreatedApiToken>("/api-tokens", { body }),
  /** Same secret, new name and/or scope set — applies to the token's next request. */
  update: (id: string, body: { name?: string; scopes?: TokenScope[] }) =>
    patch<ApiToken>(`/api-tokens/${id}`, { body }),
  revoke: (id: string) => del<void>(`/api-tokens/${id}`),
};
