import type { Source } from "@/lib/api/endpoints/data-sources";

export type ObjectStorageProvider = "aws_s3" | "cloudflare_r2" | "minio";
export type ObjectFormat = "csv" | "excel" | "parquet" | "json" | "folder" | "unknown";

export interface StorageBucket {
  id: string;
  sourceId: string;
  sourceName: string;
  provider: ObjectStorageProvider;
  name: string;
  region: string | null;
  prefix: string;
  objectCount: number;
  bytes: number;
  status: Source["status"];
  costModel: "aws-egress" | "r2-no-egress" | "self-hosted-network";
}

export interface StorageObject {
  key: string;
  name: string;
  prefix: string;
  sizeBytes: number;
  modifiedAt: string;
  format: ObjectFormat;
  storageClass: string;
  etag: string;
}

export const STORAGE_TYPES: ObjectStorageProvider[] = ["aws_s3", "cloudflare_r2", "minio"];

export const PROVIDER_LABEL: Record<ObjectStorageProvider, string> = {
  aws_s3: "AWS S3",
  cloudflare_r2: "Cloudflare R2",
  minio: "MinIO",
};

export function isStorageSource(source: Source): source is Source & { type: ObjectStorageProvider } {
  return STORAGE_TYPES.includes(source.type as ObjectStorageProvider);
}

function asText(value: unknown): string {
  return value == null ? "" : String(value);
}

function costModel(provider: ObjectStorageProvider): StorageBucket["costModel"] {
  if (provider === "aws_s3") return "aws-egress";
  if (provider === "cloudflare_r2") return "r2-no-egress";
  return "self-hosted-network";
}

function stableNumber(seed: string, min: number, max: number): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return min + (hash % Math.max(1, max - min + 1));
}

export function bucketsFromSources(sources: Source[]): StorageBucket[] {
  return sources.filter(isStorageSource).map((source) => {
    const bucket = asText(source.config.bucket) || `${source.slug}-bucket`;
    const prefix = asText(source.config.prefix).replace(/^\/+|\/+$/g, "");
    const objectCount = stableNumber(source.id, 18, 240);
    const gb = stableNumber(`${source.id}:gb`, 2, 160);
    return {
      id: `${source.id}:${bucket}`,
      sourceId: source.id,
      sourceName: source.name,
      provider: source.type,
      name: bucket,
      region: asText(source.config.region) || null,
      prefix,
      objectCount,
      bytes: gb * 1024 ** 3 + stableNumber(`${source.id}:mb`, 1, 900) * 1024 ** 2,
      status: source.status,
      costModel: costModel(source.type),
    };
  });
}

export const SAMPLE_BUCKETS: StorageBucket[] = [
  {
    id: "sample-s3:analytics-lake",
    sourceId: "sample-s3",
    sourceName: "analytics-s3",
    provider: "aws_s3",
    name: "analytics-lake",
    region: "us-east-1",
    prefix: "warehouse",
    objectCount: 86,
    bytes: 46 * 1024 ** 3,
    status: "connected",
    costModel: "aws-egress",
  },
  {
    id: "sample-r2:product-events",
    sourceId: "sample-r2",
    sourceName: "events-r2",
    provider: "cloudflare_r2",
    name: "product-events",
    region: null,
    prefix: "exports",
    objectCount: 124,
    bytes: 18 * 1024 ** 3,
    status: "connected",
    costModel: "r2-no-egress",
  },
];

function formatOf(key: string): ObjectFormat {
  const lower = key.toLowerCase();
  if (lower.endsWith("/")) return "folder";
  if (lower.endsWith(".csv") || lower.endsWith(".tsv")) return "csv";
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) return "excel";
  if (lower.endsWith(".parquet")) return "parquet";
  if (lower.endsWith(".json") || lower.endsWith(".jsonl")) return "json";
  return "unknown";
}

export function objectsForBucket(bucket: StorageBucket, prefix: string): StorageObject[] {
  const base = prefix || bucket.prefix;
  const root = base ? `${base.replace(/\/+$/g, "")}/` : "";
  const samples = [
    `${root}orders_2026_09.parquet`,
    `${root}orders_2026_08.parquet`,
    `${root}customers.csv`,
    `${root}quality_report.json`,
    `${root}snapshots/`,
    `${root}snapshots/daily_2026_09_04.csv`,
    `${root}finance/revenue.xlsx`,
  ];

  return samples.map((key, index) => {
    const name = key.replace(/\/$/g, "").split("/").pop() ?? key;
    const folder = key.endsWith("/");
    return {
      key,
      name,
      prefix: key.includes("/") ? key.slice(0, key.lastIndexOf("/") + 1) : "",
      sizeBytes: folder ? 0 : stableNumber(`${bucket.id}:${key}`, 48, 8500) * 1024 ** 2,
      modifiedAt: new Date(Date.UTC(2026, 8, Math.max(1, 4 - index), 8 + index, 12)).toISOString(),
      format: formatOf(key),
      storageClass: bucket.provider === "aws_s3" ? "STANDARD" : bucket.provider === "cloudflare_r2" ? "Standard" : "default",
      etag: `"${stableNumber(`${key}:etag`, 100000, 999999).toString(16)}"`,
    };
  });
}

export function datasetProvider(provider: ObjectStorageProvider): "s3" | "r2" | "minio" {
  if (provider === "cloudflare_r2") return "r2";
  if (provider === "minio") return "minio";
  return "s3";
}

export function datasetFormat(format: ObjectFormat): "csv" | "excel" | "parquet" | null {
  if (format === "csv" || format === "excel" || format === "parquet") return format;
  return null;
}

export function objectUri(bucket: StorageBucket, key: string): string {
  const scheme = bucket.provider === "cloudflare_r2" ? "r2" : bucket.provider === "minio" ? "minio" : "s3";
  return `${scheme}://${bucket.name}/${key}`;
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
