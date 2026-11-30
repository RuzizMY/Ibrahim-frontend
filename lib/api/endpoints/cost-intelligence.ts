// Cost Intelligence (docs/CCC.md): Terraform/OpenTofu cost estimates, cost
// diffs and cross-cloud candidates, priced from Compare Cloud Costs when the
// server has a key and from the Vantage reference catalogue otherwise.
// Every number is an on-demand LIST price in USD — never the bill.
import { get, post } from "../client";

export type CiProvider = "aws" | "azure" | "gcp" | "digitalocean";
export type CiConfidence = "high" | "medium" | "low";
export type CiFreshness = "fresh" | "stale";
export type CiSource = "ccc" | "vantage" | "static";
export type CiCategory =
  "compute" | "database" | "cache" | "kubernetes" | "storage" | "network" | "usage" | "free" | "unknown";

export interface CiSourceFile {
  name: string;
  content: string;
}

export interface CiEstimateLine {
  address: string;
  component: string;
  provider: CiProvider | "other";
  category: CiCategory;
  resourceType: string;
  sku: string | null;
  region: string | null;
  quantity: number;
  unitMonthlyUsd: number;
  monthlyUsd: number;
  source: CiSource;
  freshness: CiFreshness;
  confidence: CiConfidence;
  vcpu: number | null;
  memoryGb: number | null;
  caveats: string[];
}

export interface CiUnpriced {
  address: string;
  resourceType: string;
  reason: "usage_based" | "not_in_catalog" | "unresolved" | "unrecognized" | "module";
  detail: string;
}

export interface CiAlternative {
  provider: CiProvider;
  sku: string;
  region: string;
  regionChanged: boolean;
  regionNote: string | null;
  vcpu: number | null;
  memoryGb: number | null;
  unitMonthlyUsd: number;
  monthlyUsd: number;
  savingsMonthlyUsd: number;
  savingsPercent: number;
  confidence: CiConfidence;
  reasons: string[];
  caveats: string[];
  source: CiSource;
  freshness: CiFreshness;
}

export interface CiLineAlternatives {
  address: string;
  component: string;
  current: {
    provider: string;
    sku: string | null;
    region: string | null;
    monthlyUsd: number;
  };
  candidates: CiAlternative[];
  missing: { provider: CiProvider; reason: string }[];
}

export interface CiProviderSummary {
  provider: CiProvider;
  computeMonthlyUsd: number;
  comparedCurrentUsd: number;
  matchedLines: number;
  unmatchedLines: number;
  regionChanged: boolean;
  confidence: CiConfidence;
}

export interface CiEstimate {
  basis: "on_demand_list_price";
  currency: "USD";
  monthlyUsd: number;
  annualUsd: number;
  lines: CiEstimateLine[];
  unpriced: CiUnpriced[];
  freeResources: number;
  alternatives: CiLineAlternatives[];
  providers: CiProviderSummary[];
  pricingFreshness: CiFreshness;
  sources: CiSource[];
  gaps: { source: CiSource; reason: string }[];
  warnings: string[];
  confidence: CiConfidence;
}

export interface CiDiffChange {
  address: string;
  component: string;
  status: "added" | "removed" | "changed";
  beforeMonthlyUsd: number;
  afterMonthlyUsd: number;
  deltaMonthlyUsd: number;
  before: { sku: string | null; quantity: number } | null;
  after: { sku: string | null; quantity: number } | null;
}

export interface CiDiff {
  before: CiEstimate;
  after: CiEstimate;
  deltaMonthlyUsd: number;
  deltaAnnualUsd: number;
  deltaPercent: number | null;
  changes: CiDiffChange[];
  topDrivers: CiDiffChange[];
  newlyUnpriced: CiUnpriced[];
  confidence: CiConfidence;
  markdown: string;
}

export interface CiStatus {
  ccc: {
    configured: boolean;
    baseUrl: string;
    circuit: "closed" | "open" | "half-open";
    cacheTtlSeconds: number;
    staleTtlSeconds: number;
    stats: {
      requests: number;
      errors: number;
      avgLatencyMs: number | null;
      lastLatencyMs: number | null;
      rateLimitRemaining: number | null;
      unmappedRecords: number;
      lastError: string | null;
      lastErrorAt: string | null;
    };
    cache: { hits: number; misses: number; staleServed: number };
  };
  catalog: { enabled: boolean };
  providers: CiProvider[];
}

export interface CiGeography {
  id: string;
  name: string;
  regions: Record<CiProvider, string[]>;
  fallback: string | null;
}

export interface CiEstimateOptions {
  defaultRegion?: string;
  variables?: Record<string, string | number | boolean>;
  targets?: CiProvider[];
  alternatives?: boolean;
}

export const costIntelligence = {
  status: () => get<CiStatus>("/cost-intelligence/status"),
  regions: () => get<{ geographies: CiGeography[] }>("/cost-intelligence/regions"),
  estimate: (body: CiEstimateOptions & { files: CiSourceFile[] }) =>
    post<CiEstimate>("/cost-intelligence/terraform/estimate", { body }),
  diff: (body: CiEstimateOptions & { before: CiSourceFile[]; after: CiSourceFile[] }) =>
    post<CiDiff>("/cost-intelligence/terraform/diff", { body }),
};
