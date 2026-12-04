// docs/PLAN.md §7A N2 — "Run it where we recommended": servers Ibrahim creates in the
// customer's own AWS account, behind an approval. N4 adds DigitalOcean beside it. Types
// mirror ibrahim-public-service `src/modules/cloud-servers/*`.

import { get, post, put } from "../client";

// The private edition has no Capacity module; these mirror the public edition's
// `endpoints/capacity.ts` types for the one route that returns them.
export type EquivalenceCloud = "aws" | "digitalocean" | "azure" | "gcp" | "linode" | "hetzner" | "vultr" | "ibrahim";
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

/** Clouds Ibrahim can create a server in (docs/BARE_HOST.md C1–C3). */
export type ServerCloud = "aws" | "digitalocean" | "linode" | "hetzner" | "vultr" | "gcp" | "azure";
/** C2 — connected with one pasted token, like DigitalOcean */
export type TokenCloud = "linode" | "hetzner" | "vultr";
/** C3 — a service-account key (GCP) or a service principal (Azure) */
export type KeyCloud = "gcp" | "azure";

export interface TokenCloudInfo {
  cloud: TokenCloud;
  label: string;
  regions: string[];
  /** where to create the token */
  createUrl: string;
  /** the scopes / kind of token to create */
  scopes: string[];
  /** what the token can reach, said before connecting */
  reach: string;
}

export interface KeyCloudsInfo {
  gcp: { regions: string[]; permissions: string[] };
  azure: { regions: string[]; actions: string[] };
}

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
  /** docs/BARE_HOST.md C1 — regions the wizard offers for this cloud */
  regions: string[];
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

// ---- docs/BARE_HOST.md C1 — the create-server wizard ------------------------------------

export type StackPreset = "none" | "nginx-php" | "nginx-node" | "caddy" | "traefik";

export interface ServerSetupInput {
  preset: StackPreset;
  harden: boolean;
  ssh: { mode: "off" | "restricted"; cidr?: string; publicKey?: string };
}

/** `ok` proven · `denied` Create hidden, `missing` says what to grant · `unknown` confirmed on the first create */
export interface ServerCapability {
  state: "ok" | "denied" | "unknown";
  missing: string | null;
  detail: string;
}

export interface ServerSizeOption {
  name: string;
  vcpu: number;
  memoryGb: number;
  monthlyUsd: number | null;
  note: string;
  available: boolean;
}

export type SetupStepStatus = "waiting" | "running" | "done" | "failed" | "not_run";

export interface ServerSetupProgress {
  preset: StackPreset;
  harden: boolean;
  approvedBy: string;
  steps: Array<{ id: string; label: string; status: SetupStepStatus; commandId?: string | null; detail?: string | null }>;
  finishedAt?: string | null;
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
  /** what was asked for — never the key itself */
  setup: {
    preset: StackPreset;
    presetLabel: string;
    harden: boolean;
    ssh: { mode: "off" | "restricted"; cidr: string | null; hasKey: boolean };
  } | null;
  /** the preset's steps as the node runs them; null until the server exists */
  progress: ServerSetupProgress | null;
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
  tokenClouds: () => get<{ items: TokenCloudInfo[] }>("/cloud-servers/token-clouds"),
  connectToken: (cloud: TokenCloud, body: { name: string; region: string; token: string; acknowledgeTokenReach: true }) =>
    post<GrantTestResult>(`/cloud-servers/token/${cloud}/accounts`, { body }),
  setCloudToken: (cloud: TokenCloud, accountId: string, token: string) =>
    put<GrantTestResult>(`/cloud-servers/token/${cloud}/accounts/${accountId}/token`, { body: { token } }),
  keyClouds: () => get<KeyCloudsInfo>("/cloud-servers/key-clouds"),
  connectGcp: (body: { name: string; projectId: string; region: string; serviceAccountJson: string }) =>
    post<GrantTestResult>("/cloud-servers/gcp/accounts", { body }),
  setGcpKey: (accountId: string, serviceAccountJson: string) =>
    put<GrantTestResult>(`/cloud-servers/gcp/accounts/${accountId}/key`, { body: { serviceAccountJson } }),
  connectAzure: (body: { name: string; subscriptionId: string; region: string; tenantId: string; clientId: string; clientSecret: string }) =>
    post<GrantTestResult>("/cloud-servers/azure/accounts", { body }),
  setAzureCredential: (accountId: string, body: { tenantId: string; clientId: string; clientSecret: string }) =>
    put<GrantTestResult>(`/cloud-servers/azure/accounts/${accountId}/credential`, { body }),
  awsAccounts: () => get<{ configured: boolean; items: ProvisioningAccount[] }>("/cloud-servers/aws/accounts"),
  awsTemplate: () => get<Record<string, unknown>>("/cloud-servers/aws/template"),
  connectAws: (body: { name: string; region: string }) => post<ProvisioningAccount>("/cloud-servers/aws/accounts", { body }),
  setRole: (accountId: string, roleArn: string) =>
    put<GrantTestResult>(`/cloud-servers/aws/accounts/${accountId}/role`, { body: { roleArn } }),
  testAws: (accountId: string) => post<GrantTestResult>(`/cloud-servers/aws/accounts/${accountId}/test`),
  preflight: (cloudAccountId: string, instanceType: string, region?: string) =>
    get<{ preflight: PreflightResult; price: ServerPriceQuote }>("/cloud-servers/preflight", {
      query: { cloudAccountId, instanceType, ...(region ? { region } : {}) },
    }),
  sizes: (cloudAccountId: string, region?: string) =>
    get<{ region: string; regions: string[]; sizes: ServerSizeOption[] }>("/cloud-servers/sizes", {
      query: { cloudAccountId, ...(region ? { region } : {}) },
    }),
  capability: (accountId: string, refresh = false) =>
    get<{ capability: ServerCapability; checkedAt: string }>(`/cloud-servers/accounts/${accountId}/capability`, {
      query: refresh ? { refresh: "1" } : undefined,
    }),
  myIp: () => get<{ ip: string; cidr: string }>("/cloud-servers/my-ip"),
  list: (applicationId?: string) =>
    get<{ items: CloudServer[] }>("/cloud-servers", { query: applicationId ? { applicationId } : undefined }),
  request: (body: {
    cloudAccountId: string;
    applicationId?: string;
    environmentId?: string;
    instanceType: string;
    reportId?: string;
    name?: string;
    region?: string;
    setup?: ServerSetupInput;
  }) => post<CloudServer>("/cloud-servers", { body }),
  approve: (id: string) => post<CloudServer>(`/cloud-servers/${id}/approve`),
  reject: (id: string) => post<CloudServer>(`/cloud-servers/${id}/reject`),
  /** `confirm` = the server's name typed back */
  terminate: (id: string, confirm?: string) =>
    post<CloudServer>(`/cloud-servers/${id}/terminate`, { body: confirm === undefined ? {} : { confirm } }),
  orphans: (cloudAccountId: string) => get<{ items: ManagedInstance[] }>("/cloud-servers/orphans", { query: { cloudAccountId } }),
  adopt: (cloudAccountId: string, instanceId: string) =>
    post<CloudServer>("/cloud-servers/orphans/adopt", { body: { cloudAccountId, instanceId } }),
};
