// docs/PLAN.md §7A N2 — "Run it where we recommended": servers Ibrahim creates in the
// customer's own AWS account, behind an approval. N4 adds DigitalOcean beside it. Types
// mirror ibrahim-public-service `src/modules/cloud-servers/*`.

import { get, post, put } from "../client";

// The private edition has no Capacity module; these mirror the public edition's
// `endpoints/capacity.ts` types for the one route that returns them.
export type EquivalenceCloud = "aws" | "digitalocean" | "azure" | "gcp" | "linode" | "ibrahim";
export type EquivalenceRuntime = "vm" | "serverless_container" | "function" | "kubernetes";

export interface Equivalent {
  runtime: EquivalenceRuntime;
  /** null = the cloud has no such product */
  product: string | null;
  priceProvider: string | null;
  provisionable: boolean;
  note?: string;
}

export interface EquivalenceEntry {
  cloud: EquivalenceCloud;
  name: string;
  grant: string;
  scoping: "strong" | "good" | "weak" | "n/a";
  equivalents: Equivalent[];
}

/** Clouds Ibrahim can create a server in. */
export type ServerCloud = "aws" | "digitalocean";

export interface AwsConnectInstructions {
  stackName: string;
  principalArn: string;
  externalId: string;
  /** null when the operator published no template to S3 — download it instead */
  quickCreateUrl: string | null;
  templatePath: string;
}

export interface ProvisioningAccount {
  id: string;
  provider: ServerCloud;
  name: string;
  region: string;
  roleArn: string | null;
  externalId: string | null;
  provisioningReady: boolean;
  status: "connected" | "error" | "unknown";
  statusMessage: string | null;
  lastCheckedAt: string | null;
  connect: AwsConnectInstructions | null;
}

export interface GrantCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface GrantTestResult {
  account: ProvisioningAccount;
  checks: GrantCheck[];
  ok: boolean;
}

export interface PreflightCheck {
  id: "quota" | "offering" | "network" | "image" | "account";
  ok: boolean;
  label: string;
  detail: string;
  fix?: string;
}

export interface PreflightResult {
  ok: boolean;
  checks: PreflightCheck[];
  /** per cloud: AWS { subnetId, imageId, vpcId } · DigitalOcean { region, size, image } */
  plan: Record<string, string> | null;
  checkedAt: string;
}

export interface ServerPriceQuote {
  monthlyUsd: number | null;
  note: string;
}

export type CloudServerStatus =
  | "pending_create"
  | "creating"
  | "running"
  | "failed"
  | "rejected"
  | "pending_terminate"
  | "terminating"
  | "terminated";

export interface CloudServerApproval {
  action: "create" | "terminate";
  requestedBy: string;
  requestedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  decision?: "approved" | "rejected";
  solo?: boolean;
  note?: string;
}

export interface CloudServer {
  id: string;
  cloudAccountId: string;
  applicationId: string | null;
  environmentId: string | null;
  reportId: string | null;
  provider: string;
  region: string;
  instanceType: string;
  name: string;
  status: CloudServerStatus;
  priceId: string | null;
  monthlyUsd: number | null;
  instanceId: string | null;
  publicIp: string | null;
  nodeId: string | null;
  node: { id: string; name: string; status: string } | null;
  preflight: PreflightResult | null;
  approval: CloudServerApproval | null;
  error: string | null;
  requestedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ManagedInstance {
  instanceId: string;
  state: string;
  instanceType: string;
  publicIp: string | null;
  launchedAt: string | null;
  tags: Record<string, string>;
}

export interface ServerAccounts {
  clouds: Array<{ cloud: ServerCloud; configured: boolean }>;
  items: ProvisioningAccount[];
}

export interface DoScopes {
  scopes: { read: string[]; write: string[] };
  regions: string[];
}

export const cloudServers = {
  accounts: () => get<ServerAccounts>("/cloud-servers/accounts"),
  testAccount: (accountId: string) => post<GrantTestResult>(`/cloud-servers/accounts/${accountId}/test`),
  equivalence: () => get<{ version: string; clouds: EquivalenceEntry[]; provisionable: ServerCloud[] }>("/cloud-servers/equivalence"),
  doScopes: () => get<DoScopes>("/cloud-servers/digitalocean/scopes"),
  connectDo: (body: { name: string; region: string; token: string; acknowledgeTokenReach: true }) =>
    post<GrantTestResult>("/cloud-servers/digitalocean/accounts", { body }),
  setDoToken: (accountId: string, token: string) =>
    put<GrantTestResult>(`/cloud-servers/digitalocean/accounts/${accountId}/token`, { body: { token } }),
  awsAccounts: () => get<{ configured: boolean; items: ProvisioningAccount[] }>("/cloud-servers/aws/accounts"),
  awsTemplate: () => get<Record<string, unknown>>("/cloud-servers/aws/template"),
  connectAws: (body: { name: string; region: string }) => post<ProvisioningAccount>("/cloud-servers/aws/accounts", { body }),
  setRole: (accountId: string, roleArn: string) =>
    put<GrantTestResult>(`/cloud-servers/aws/accounts/${accountId}/role`, { body: { roleArn } }),
  testAws: (accountId: string) => post<GrantTestResult>(`/cloud-servers/aws/accounts/${accountId}/test`),
  preflight: (cloudAccountId: string, instanceType: string) =>
    get<{ preflight: PreflightResult; price: ServerPriceQuote }>("/cloud-servers/preflight", { query: { cloudAccountId, instanceType } }),
  list: (applicationId?: string) =>
    get<{ items: CloudServer[] }>("/cloud-servers", { query: applicationId ? { applicationId } : undefined }),
  request: (body: { cloudAccountId: string; applicationId: string; environmentId: string; instanceType: string; reportId?: string }) =>
    post<CloudServer>("/cloud-servers", { body }),
  approve: (id: string) => post<CloudServer>(`/cloud-servers/${id}/approve`),
  reject: (id: string) => post<CloudServer>(`/cloud-servers/${id}/reject`),
  terminate: (id: string) => post<CloudServer>(`/cloud-servers/${id}/terminate`),
  orphans: (cloudAccountId: string) => get<{ items: ManagedInstance[] }>("/cloud-servers/orphans", { query: { cloudAccountId } }),
  adopt: (cloudAccountId: string, instanceId: string) =>
    post<CloudServer>("/cloud-servers/orphans/adopt", { body: { cloudAccountId, instanceId } }),
};
