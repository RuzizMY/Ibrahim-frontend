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
  | "hetzner"
  | "vultr"
  | "cloudflare";

/**
 * Providers that sit IN FRONT of the infrastructure (edge, DNS, CDN) rather than
 * running it. They share the `cloud_accounts` credential store, but they have no
 * servers, no bill we read and no instance catalogue, so `/cloud` leaves them out
 * and their own section (`/cloudflare`) is where they are managed.
 */
export const EDGE_PROVIDERS: ReadonlySet<CloudAccountProvider> = new Set<CloudAccountProvider>(["cloudflare"]);

/** True for a provider that runs infrastructure — what `/cloud` is about. */
export const isInfraProvider = (provider: string): boolean =>
  !EDGE_PROVIDERS.has(provider as CloudAccountProvider);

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

// --- cost detail (the dimension under a summary line item) -----------------

export type CostGroupBy =
  | "service"
  | "usage_type"
  | "region"
  | "instance_type"
  | "linked_account"
  | "record_type"
  | "operation"
  | "purchase_type"
  | "resource_group"
  | "resource"
  | "tag";

export type CostGranularity = "DAILY" | "MONTHLY";

/**
 * What a provider can actually tell us about its bill. Read BEFORE offering a
 * drill control, so the UI never shows a dimension the provider would refuse —
 * and `reason` is why a `false` is false, which is what the panel says instead
 * of rendering an empty chart.
 */
export interface CloudCostCapabilities {
  provider: CloudAccountProvider;
  breakdown: boolean;
  dimensions: CostGroupBy[];
  granularities: CostGranularity[];
  dimensionValues: boolean;
  extras: {
    credits: boolean;
    commitments: boolean;
    anomalies: boolean;
    rightsizing: boolean;
    forecast: boolean;
  };
  reason: string | null;
}

export interface CostGroupRow {
  key: string;
  cost: number;
  /** 0..1 of the window's total */
  share: number;
  prevCost: number | null;
  /** null means "nothing to compare against" — a new line, not an infinite rise */
  changePct: number | null;
}

export interface CostSeriesPoint {
  start: string;
  end: string;
  groups: Array<{ key: string; cost: number }>;
}

export interface CloudCostBreakdown {
  provider: CloudAccountProvider;
  dimension: CostGroupBy;
  tagKey: string | null;
  granularity: CostGranularity;
  currency: string;
  total: number;
  prevTotal: number | null;
  items: CostGroupRow[];
  series: CostSeriesPoint[];
  period: { from: string; to: string };
  /** the tail the limit cut off — named, never silently dropped */
  truncated: { count: number; cost: number } | null;
  service: string | null;
}

export interface CostBreakdownQuery {
  from?: string;
  to?: string;
  groupBy?: CostGroupBy;
  tagKey?: string;
  granularity?: CostGranularity;
  /** narrow the window to one service — this is the drill-down itself */
  service?: string;
  limit?: number;
  compare?: boolean;
}

export interface CostAnomaly {
  id: string;
  service: string;
  region: string | null;
  usageType: string | null;
  startDate: string;
  endDate: string | null;
  totalImpact: number;
  impactPct: number | null;
}

export interface RightsizingRec {
  resourceId: string;
  name: string;
  service: string;
  region: string | null;
  action: "terminate" | "modify";
  currentType: string | null;
  recommendedType: string | null;
  monthlyCost: number | null;
  estimatedMonthlySaving: number | null;
  currency: string;
}

/** Every field degrades on its own: `null` is "the provider would not say", not zero. */
export interface CloudCostExtras {
  credits: CloudCostItem[] | null;
  savingsPlans: {
    utilizationPct: number;
    totalCommitment: number;
    usedCommitment: number;
    unusedCommitment: number;
    netSavings: number | null;
  } | null;
  reservations: {
    utilizationPct: number;
    purchasedHours: number;
    usedHours: number;
    netSavings: number | null;
  } | null;
  anomalies: CostAnomaly[];
  rightsizing: RightsizingRec[];
  forecast: { amount: number; currency: string; from: string; to: string } | null;
}

/** Waste the platform derived deterministically, plus the provider's own priced recs. */
export interface CostSignal {
  kind: "stopped_instance" | "idle_load_balancer" | "nat_gateway" | "unhealthy_targets" | "rightsizing";
  resourceId: string;
  name: string;
  region: string;
  service: string;
  detail: string;
  /** only ever from the provider's own recommendation */
  estimatedMonthlySaving: number | null;
  currency: string | null;
}

export interface CostAnalysis {
  summary: string;
  drivers: Array<{ service: string; cost: number; share: number; changePct: number | null; why: string }>;
  findings: Array<{
    kind: string;
    severity: "high" | "medium" | "low";
    title: string;
    service: string | null;
    resourceId: string | null;
    label: "FACT" | "INFERENCE";
    evidence: string[];
    confidence: number;
    estimatedMonthlySaving: number | null;
    currency: string | null;
  }>;
  recommendations: Array<{
    title: string;
    action: string;
    effort: "low" | "medium" | "high";
    risk: string;
    steps: string[];
    resourceId: string | null;
    savingBasis: "provider_estimate" | "not_priced";
    estimatedMonthlySaving: number | null;
    currency: string | null;
    addresses: string[];
  }>;
  pricedMonthlySaving: { amount: number; currency: string; from: number } | null;
  /** what the server's validator dropped, and why. Shown, never hidden. */
  warnings: string[];
  /** sources that could not be read for this window */
  gaps: string[];
  model: string;
  period: { from: string; to: string };
  generatedAt: string;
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

/** Hourly CPU % for one VM, the same shape for every provider that publishes it. */
export interface ObservedCpu {
  provider: CloudAccountProvider;
  source: "CloudWatch" | "Azure Monitor" | "Cloud Monitoring";
  range: "24h" | "7d";
  period: number;
  points: CloudMetricPoint[];
  /** null = no datapoints in the window — not observed, never "0% busy" */
  peakPct: number | null;
}

export interface ObservedCpuQuery {
  resourceId: string;
  /** AWS only */
  service?: "ec2" | "rds";
  range?: "24h" | "7d";
}

/** docs/CONNECT_APPS.md §4.7 — Connect AWS (a read-only CloudFormation role, not OAuth). */
export interface AwsConnectStatus {
  configured: boolean;
  principalArn: string | null;
  /** a published template exists, so the stack opens pre-filled */
  quickCreate: boolean;
  /** the stack reports the role back on its own (PUBLIC_URL reachable from AWS) */
  callback: boolean;
  templatePath: string;
  policy: Record<string, unknown>;
}

export interface AwsConnectPending {
  id: string;
  state: "waiting" | "connected" | "failed";
  stackName: string;
  region: string;
  accountId: string | null;
  awsAccountId: string | null;
  error: string | null;
}

export interface AwsConnectStart extends AwsConnectPending {
  /** CloudFormation parameter values; CallbackUrl + ConnectToken are blank without a callback */
  parameters: Record<"PlatformPrincipalArn" | "ExternalId" | "CallbackUrl" | "ConnectToken", string>;
  quickCreateUrl: string | null;
  templatePath: string;
}

export const cloudAccounts = {
  list: (query?: ListQuery & { provider?: CloudAccountProvider }) =>
    get<Page<CloudAccount>>("/cloud-accounts", { query }),
  get: (id: string) => get<CloudAccount>(`/cloud-accounts/${id}`),
  create: (body: CreateCloudAccountInput) => post<CloudAccount>("/cloud-accounts", { body }),
  update: (id: string, body: UpdateCloudAccountInput) =>
    patch<CloudAccount>(`/cloud-accounts/${id}`, { body }),
  remove: (id: string) => del<void>(`/cloud-accounts/${id}`),
  awsConnect: {
    status: () => get<AwsConnectStatus>("/connect/aws"),
    template: () => get<Record<string, unknown>>("/connect/aws/template"),
    start: (body: { name: string; region: string }) => post<AwsConnectStart>("/connect/aws/start", { body }),
    pending: (id: string) => get<AwsConnectPending>(`/connect/aws/pending/${id}`),
    /** paste the stack's RoleArn output when it did not report back on its own */
    pasteRole: (id: string, roleArn: string) =>
      post<AwsConnectPending>(`/connect/aws/pending/${id}/role`, { body: { roleArn } }),
  },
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
  /** Observed CPU for one VM — AWS (CloudWatch), Azure (Azure Monitor), GCP (Cloud Monitoring). */
  observedCpu: (id: string, query: ObservedCpuQuery) =>
    get<ObservedCpu>(`/cloud-accounts/${id}/observed-cpu`, { query }),

  // --- cost detail ---------------------------------------------------------

  /** Static per provider and free to call — no provider API is contacted. */
  costCapabilities: (id: string) =>
    get<CloudCostCapabilities>(`/cloud-accounts/${id}/cost/capabilities`),
  /** One dimension under the bill; `service` narrows it to a single line item. */
  costBreakdown: (id: string, query?: CostBreakdownQuery) =>
    get<CloudCostBreakdown>(`/cloud-accounts/${id}/cost/breakdown`, { query }),
  /** Credits, commitments, anomalies, rightsizing, forecast. */
  costExtras: (id: string, query?: { from?: string; to?: string }) =>
    get<CloudCostExtras>(`/cloud-accounts/${id}/cost/extras`, { query }),
  /** Real values a dimension took in the window, for the drill picker. */
  costDimensionValues: (id: string, query: { dimension: CostGroupBy; from?: string; to?: string }) =>
    get<{ dimension: CostGroupBy; values: string[] }>(`/cloud-accounts/${id}/cost/dimension-values`, { query }),
  /** The model-free half: what the inventory and the provider already say. */
  costSignals: (id: string, query?: { from?: string; to?: string }) =>
    get<{ signals: CostSignal[] }>(`/cloud-accounts/${id}/cost/signals`, { query }),
  /** The last analysis for this window, if one was run. Never starts a model call. */
  costAnalysis: (id: string, query?: { from?: string; to?: string }) =>
    get<{ analysis: CostAnalysis | null; period: { from: string; to: string } }>(
      `/cloud-accounts/${id}/cost/analysis`,
      { query },
    ),
  /** Spends a model turn — editor only, and audited server-side. */
  analyzeCost: (id: string, body?: { from?: string; to?: string; force?: boolean; modelId?: string | null }) =>
    post<{ analysis: CostAnalysis; cached: boolean; period: { from: string; to: string } }>(
      `/cloud-accounts/${id}/cost/analyze`,
      { body: body ?? {} },
    ),
};
