// Cloud provider account credentials (AWS / GCP / Azure / DigitalOcean / Linode /
// Cloudflare). Secret material is vault-backed and masked in every response;
// plaintext is only returned by the reveal endpoint (admin + session, credential
// class). Read endpoints (resources, cost) let the UI view what the account owns.
import { get, post, patch, del } from "../client";
import type { ListQuery, Page, PingResult } from "../types";

export type CloudAccountProvider =
  | "aws"
  | "gcp"
  | "azure"
  | "digitalocean"
  | "linode"
  | "cloudflare";

export type CloudAccountStatus = "connected" | "error" | "unknown";

export interface CloudAccount {
  id: string;
  workspaceId: string;
  name: string;
  provider: CloudAccountProvider;
  /** Non-secret settings (region, projectId, subscriptionId, accountId, roleArn…). */
  config: Record<string, unknown>;
  /** Masked secret presence flags — plaintext never serialized here. */
  secrets: Record<string, { set: true }>;
  status: CloudAccountStatus;
  statusMessage: string | null;
  lastCheckedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** Provider-specific secret material (write-only → vault). Send only the keys the
 *  provider declares; PATCH is merge (absent = keep, empty string = clear). */
export interface CloudAccountSecrets {
  // aws
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  // gcp
  serviceAccountJson?: string;
  // azure
  clientId?: string;
  clientSecret?: string;
  tenantId?: string;
  // digitalocean / linode
  token?: string;
  // cloudflare
  apiToken?: string;
}

export interface CreateCloudAccountInput {
  name: string;
  provider: CloudAccountProvider;
  config?: Record<string, unknown>;
  secrets?: CloudAccountSecrets;
}

export interface UpdateCloudAccountInput {
  name?: string;
  config?: Record<string, unknown>;
  secrets?: CloudAccountSecrets;
}

export interface CloudResource {
  id: string;
  /** compute | database | storage | loadbalancer | network | cdn | serverless … */
  type: string;
  name: string;
  region: string | null;
  status: string;
  metadata: Record<string, unknown>;
}

export interface CloudCostItem {
  service: string;
  sku: string;
  cost: number;
  currency: string;
  unit: string;
}

/** AWS Budgets entry (from `DescribeBudgets`). Present only on AWS cost responses,
 *  best-effort — omitted/empty when budget access is not granted. */
export interface CloudBudget {
  name: string;
  type: string;
  timeUnit: string;
  limit: number;
  actual: number;
  forecast: number;
  currency: string;
}

export interface CloudCost {
  provider: CloudAccountProvider;
  currency: string;
  total: number;
  items: CloudCostItem[];
  period: { from: string; to: string };
  /** AWS-only budgets snapshot; absent for other providers. */
  budgets?: CloudBudget[];
}

/** CloudWatch metric point (AWS accounts only). */
export interface CloudMetricPoint {
  t: string;
  value: number;
}

export interface CloudMetrics {
  namespace: string;
  metric: string;
  stat: string;
  range: string;
  period: number;
  points: CloudMetricPoint[];
}

export interface CloudMetricsQuery {
  namespace?: string;
  metric?: string;
  stat?: "Average" | "Sum" | "Minimum" | "Maximum" | "SampleCount";
  dimensionName?: string;
  dimensionValue?: string;
  range?: "15m" | "1h" | "6h" | "24h" | "7d";
  period?: number;
}

export const cloudAccounts = {
  list: (query?: ListQuery & { provider?: CloudAccountProvider }) =>
    get<Page<CloudAccount>>("/cloud-accounts", { query }),
  get: (id: string) => get<CloudAccount>(`/cloud-accounts/${id}`),
  create: (body: CreateCloudAccountInput) => post<CloudAccount>("/cloud-accounts", { body }),
  update: (id: string, body: UpdateCloudAccountInput) =>
    patch<CloudAccount>(`/cloud-accounts/${id}`, { body }),
  remove: (id: string) => del<void>(`/cloud-accounts/${id}`),
  /** Validate stored credentials against the provider (persists fresh status). */
  test: (id: string) => post<PingResult>(`/cloud-accounts/${id}/test`),
  /** Reveal plaintext credentials — admin + session only. */
  reveal: (id: string) => post<{ secrets: Record<string, string> }>(`/cloud-accounts/${id}/reveal`),
  /** Live-discovered resources owned by the account. */
  resources: (id: string, query?: { type?: string; region?: string }) =>
    get<{ items: CloudResource[] }>(`/cloud-accounts/${id}/resources`, { query }),
  /** Billing / cost breakdown for the account's current period. */
  cost: (id: string, query?: { from?: string; to?: string }) =>
    get<CloudCost>(`/cloud-accounts/${id}/cost`, { query }),
  /** CloudWatch timeseries for one metric — AWS accounts only. */
  metrics: (id: string, query?: CloudMetricsQuery) =>
    get<CloudMetrics>(`/cloud-accounts/${id}/metrics`, { query }),
};
