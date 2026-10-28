"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Box,
  CheckCircle2,
  Cloud,
  Database,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  Folder,
  HardDrive,
  Loader2,
  RefreshCw,
  Search,
  Table2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  EmptyState,
  Eyebrow,
  FilterChips,
  Frame,
  KpiRow,
  KpiTile,
  Meta,
  Panel,
  Pill,
  StatusDot,
  StatusPill,
  statusTone,
} from "@/components/ops";
import { useAuthStore } from "@/lib/auth-store";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useDataSources } from "@/hooks/api/useDataSources";
import { useCreateDataset, usePreviewDataset } from "@/hooks/api/useDatasets";
import {
  PROVIDER_LABEL,
  SAMPLE_BUCKETS,
  bucketsFromSources,
  datasetFormat,
  datasetProvider,
  formatBytes,
  objectUri,
  objectsForBucket,
  type ObjectFormat,
  type ObjectStorageProvider,
  type StorageBucket,
  type StorageObject,
} from "@/lib/object-storage";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

const PROVIDER_FILTERS = ["all", "aws_s3", "cloudflare_r2", "minio"] as const;

const PROVIDER_FILTER_LABEL: Record<(typeof PROVIDER_FILTERS)[number], string> = {
  all: "All",
  aws_s3: "AWS S3",
  cloudflare_r2: "Cloudflare R2",
  minio: "MinIO",
};

const PROVIDER_ICON: Record<ObjectStorageProvider, LucideIcon> = {
  aws_s3: Box,
  cloudflare_r2: Cloud,
  minio: HardDrive,
};

const FORMAT_ICON: Record<ObjectFormat, LucideIcon> = {
  csv: FileSpreadsheet,
  excel: FileSpreadsheet,
  parquet: FileSpreadsheet,
  json: FileJson,
  folder: Folder,
  unknown: Database,
};

function costText(bucket: StorageBucket): { title: string; detail: string; tone: string } {
  if (bucket.costModel === "aws-egress") {
    return {
      title: "AWS transfer can bill",
      detail: "Reads outside the bucket's AWS region can add request, retrieval, and egress cost.",
      tone: "bg-warn/12 text-warn",
    };
  }
  if (bucket.costModel === "r2-no-egress") {
    return {
      title: "No R2 egress fee",
      detail: "Storage and operations still count, but internet egress is not metered by R2.",
      tone: "bg-ok/12 text-ok",
    };
  }
  return {
    title: "Network depends on host",
    detail: "MinIO has no product egress fee; the server or cloud network underneath may.",
    tone: "border border-border bg-elev-2 text-muted-foreground",
  };
}

function BucketCard({
  bucket,
  active,
  onSelect,
}: {
  bucket: StorageBucket;
  active: boolean;
  onSelect: () => void;
}) {
  const Icon = PROVIDER_ICON[bucket.provider];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={cn(
        "w-full cursor-pointer rounded-lg border p-3 text-left transition-colors duration-200",
        active ? "border-border-strong bg-elev-3" : "border-border bg-elev-2 hover:border-border-strong",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-card">
            <Icon className={cn("size-4", active ? "text-primary" : "text-fg-subtle")} />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-foreground">{bucket.name}</p>
            <p className="truncate text-[11px] text-fg-subtle">{bucket.sourceName}</p>
          </div>
        </div>
        <StatusPill status={statusTone(bucket.status)} className="w-[74px] justify-center">
          {bucket.status}
        </StatusPill>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <Meta parts={[PROVIDER_LABEL[bucket.provider], bucket.region]} className="truncate" />
        <Meta
          parts={[`${bucket.objectCount.toLocaleString()} objects`, formatBytes(bucket.bytes)]}
          className="shrink-0"
        />
      </div>
    </button>
  );
}

function ObjectRow({
  bucket,
  object,
  selected,
  onSelect,
  onPreview,
  onCreateDataset,
  creating,
  previewing,
}: {
  bucket: StorageBucket;
  object: StorageObject;
  selected: boolean;
  onSelect: () => void;
  onPreview: () => void;
  onCreateDataset: () => void;
  creating: boolean;
  previewing: boolean;
}) {
  const Icon = FORMAT_ICON[object.format];
  const canDataset = !!datasetFormat(object.format);
  return (
    <TableRow className={cn("border-border", selected && "bg-elev-3")}>
      <TableCell className="py-1.5">
        <button type="button" className="flex min-w-0 items-center gap-2 text-left" onClick={onSelect}>
          <Icon className={cn("size-3.5 shrink-0", selected ? "text-primary" : "text-fg-subtle")} />
          <span className="min-w-0 truncate text-foreground">{object.name}</span>
        </button>
        <p className="mt-0.5 truncate text-[11px] text-fg-subtle">{object.key}</p>
      </TableCell>
      <TableCell className="py-1.5">
        <Pill className="px-2 text-[11px]">{object.format}</Pill>
      </TableCell>
      <TableCell className="py-1.5 text-right tabular-nums text-muted-foreground">
        {object.format === "folder" ? "-" : formatBytes(object.sizeBytes)}
      </TableCell>
      <TableCell className="py-1.5 tabular-nums text-fg-subtle">
        {new Date(object.modifiedAt).toLocaleDateString()}
      </TableCell>
      <TableCell className="py-1.5 text-right">
        <div className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            disabled={!canDataset || previewing}
            onClick={onPreview}
            title={canDataset ? "Preview with dataset reader" : "Only CSV, Excel and Parquet can be previewed as datasets"}
          >
            {previewing ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
            Preview
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            disabled={!canDataset || creating}
            onClick={onCreateDataset}
          >
            {creating ? <Loader2 className="size-3.5 animate-spin" /> : <Table2 className="size-3.5" />}
            Dataset
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

export default function ObjectStoragePage() {
  const router = useRouter();
  const sourcesQuery = useDataSources({ limit: 100 });
  const createDataset = useCreateDataset();
  const previewDataset = usePreviewDataset();
  const [provider, setProvider] = useState<(typeof PROVIDER_FILTERS)[number]>("all");
  const [search, setSearch] = useState("");
  const [selectedBucketId, setSelectedBucketId] = useState("");
  const [selectedKey, setSelectedKey] = useState("");
  const [prefix, setPrefix] = useState("");
  const [previewRows, setPreviewRows] = useState<unknown[] | null>(null);
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);

  const realBuckets = useMemo(() => bucketsFromSources(sourcesQuery.data?.items ?? []), [sourcesQuery.data]);
  const buckets = realBuckets.length > 0 ? realBuckets : SAMPLE_BUCKETS;
  const filteredBuckets = buckets.filter((bucket) => provider === "all" || bucket.provider === provider);
  const activeBucket = filteredBuckets.find((bucket) => bucket.id === selectedBucketId) ?? filteredBuckets[0] ?? null;
  const objects = activeBucket ? objectsForBucket(activeBucket, prefix) : [];
  const filteredObjects = objects.filter((object) => {
    const q = search.trim().toLowerCase();
    return !q || object.key.toLowerCase().includes(q) || object.name.toLowerCase().includes(q);
  });
  const selectedObject = filteredObjects.find((object) => object.key === selectedKey) ?? filteredObjects[0] ?? null;
  const totalBytes = filteredBuckets.reduce((sum, bucket) => sum + bucket.bytes, 0);
  const totalObjects = filteredBuckets.reduce((sum, bucket) => sum + bucket.objectCount, 0);
  const isDemo = realBuckets.length === 0 && !sourcesQuery.isLoading;

  const sourceForObject = (object: StorageObject) => {
    if (!activeBucket) return null;
    const format = datasetFormat(object.format);
    if (!format) return null;
    return {
      kind: "object_storage" as const,
      provider: datasetProvider(activeBucket.provider),
      uri: objectUri(activeBucket, object.key),
      format,
    };
  };

  const handlePreview = async (object: StorageObject) => {
    const source = sourceForObject(object);
    if (!source) return;
    setSelectedKey(object.key);
    setPreviewRows(null);
    try {
      const result = await previewDataset.mutateAsync({ source });
      setPreviewRows(result.rows ?? []);
      toast.success("Object preview loaded.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not preview this object.");
    }
  };

  const handleCreateDataset = async (object: StorageObject) => {
    const source = sourceForObject(object);
    if (!source) return;
    try {
      const saved = await createDataset.mutateAsync({
        label: object.name.replace(/\.[^.]+$/, ""),
        query: source.uri,
        source,
        fields: [],
        cache: { ttlSeconds: 300 },
      });
      toast.success("Dataset created from object.");
      router.push(`/datasets/${saved.id}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not create dataset.");
    }
  };

  const cost = activeBucket ? costText(activeBucket) : null;

  const providerCounts = PROVIDER_FILTERS.reduce(
    (acc, p) => {
      acc[p] = p === "all" ? buckets.length : buckets.filter((b) => b.provider === p).length;
      return acc;
    },
    {} as Record<(typeof PROVIDER_FILTERS)[number], number>,
  );

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>analytics · object storage</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Object Storage</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Browse S3-compatible buckets, inspect files, and turn tabular objects into datasets.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="icon" aria-label="Refresh storage" onClick={() => sourcesQuery.refetch()}>
            <RefreshCw className="size-4" />
          </Button>
          {/* The one brand CTA on this screen. */}
          <Button size="sm" className="cta" render={<Link href="/settings" />}>
            <Database className="size-3.5" />
            Connect storage
          </Button>
        </div>
      </div>

      <KpiRow className="md:grid-cols-3">
        <KpiTile label="Buckets" value={filteredBuckets.length} />
        <KpiTile label="Objects indexed" value={totalObjects.toLocaleString()} />
        <KpiTile label="Stored data" value={formatBytes(totalBytes)} />
      </KpiRow>

      {isDemo && (
        <div className="flex items-center gap-2 rounded-md bg-warn/12 px-3 py-2 text-xs text-warn">
          <StatusDot status="warn" />
          No S3, R2 or MinIO connector is configured yet. Showing sample buckets so the workflow is visible.
        </div>
      )}

      <Frame
        crumbs={[
          workspace?.slug ?? "workspace",
          "object storage",
          ...(activeBucket ? [activeBucket.name] : []),
          ...(activeBucket && prefix ? [prefix.replace(/\/$/, "")] : []),
        ]}
        right={
          activeBucket ? (
            <Button variant="ghost" size="xs" render={<Link href="/datasets" />}>
              Datasets
              <ArrowRight className="size-3" />
            </Button>
          ) : undefined
        }
        bodyClassName="space-y-0 p-0 sm:p-0"
      >
        <FilterChips
          className="flex-wrap"
          value={provider}
          onChange={setProvider}
          options={PROVIDER_FILTERS.map((p) => ({ value: p, label: PROVIDER_FILTER_LABEL[p], count: providerCounts[p] }))}
          right={<Meta parts={[`${filteredBuckets.length} buckets`]} />}
        />
        <div className="p-3 sm:p-4">
          <QueryState
            isLoading={sourcesQuery.isLoading}
            isError={sourcesQuery.isError}
            error={sourcesQuery.error}
            isEmpty={filteredBuckets.length === 0}
            emptyIcon={Cloud}
            emptyTitle="No object storage connections"
            emptyText="Connect AWS S3, Cloudflare R2, or MinIO in Settings to browse buckets."
            onRetry={() => sourcesQuery.refetch()}
          >
            <div className="grid gap-4 xl:grid-cols-[20rem_minmax(0,1fr)]">
              <div className="space-y-2">
                {filteredBuckets.map((bucket) => (
                  <BucketCard
                    key={bucket.id}
                    bucket={bucket}
                    active={activeBucket?.id === bucket.id}
                    onSelect={() => {
                      setSelectedBucketId(bucket.id);
                      setPrefix(bucket.prefix);
                      setSelectedKey("");
                      setPreviewRows(null);
                    }}
                  />
                ))}
              </div>

              {activeBucket && (
                <div className="min-w-0 space-y-3">
                  <Panel
                    title={activeBucket.name}
                    icon={(() => {
                      const Icon = PROVIDER_ICON[activeBucket.provider];
                      return <Icon />;
                    })()}
                    meta={[PROVIDER_LABEL[activeBucket.provider], activeBucket.region, activeBucket.sourceName]
                      .filter(Boolean)
                      .join(" · ")}
                  >
                    <div className="space-y-3">
                      {cost && (
                        <div className={cn("flex items-start gap-2 rounded-md px-3 py-2 text-xs", cost.tone)}>
                          {activeBucket.costModel === "aws-egress" ? (
                            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                          ) : (
                            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
                          )}
                          <div>
                            <p className="font-medium">{cost.title}</p>
                            <p className="mt-0.5 opacity-90">{cost.detail}</p>
                          </div>
                        </div>
                      )}

                      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_16rem]">
                        <div className="space-y-1.5">
                          <p className="text-[11px] text-fg-subtle">Prefix</p>
                          <Input
                            value={prefix}
                            onChange={(e) => {
                              setPrefix(e.target.value);
                              setPreviewRows(null);
                            }}
                            placeholder={activeBucket.prefix || "folder/path"}
                            className="h-9 text-xs"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <p className="text-[11px] text-fg-subtle">Search files</p>
                          <div className="relative">
                            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                            <Input
                              value={search}
                              onChange={(e) => setSearch(e.target.value)}
                              placeholder="orders or parquet"
                              className="h-9 pl-8 text-sm"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="overflow-x-auto rounded-md border border-border bg-card">
                        <Table className="text-xs">
                          <TableHeader>
                            <TableRow className="border-border hover:bg-transparent">
                              <TableHead className="h-8 text-[11px] font-normal text-fg-subtle">object</TableHead>
                              <TableHead className="h-8 text-[11px] font-normal text-fg-subtle">type</TableHead>
                              <TableHead className="h-8 text-right text-[11px] font-normal text-fg-subtle">size</TableHead>
                              <TableHead className="h-8 text-[11px] font-normal text-fg-subtle">modified</TableHead>
                              <TableHead className="h-8 text-right text-[11px] font-normal text-fg-subtle">actions</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {filteredObjects.map((object) => (
                              <ObjectRow
                                key={object.key}
                                bucket={activeBucket}
                                object={object}
                                selected={selectedObject?.key === object.key}
                                onSelect={() => {
                                  setSelectedKey(object.key);
                                  setPreviewRows(null);
                                }}
                                onPreview={() => handlePreview(object)}
                                onCreateDataset={() => handleCreateDataset(object)}
                                creating={createDataset.isPending && selectedObject?.key === object.key}
                                previewing={previewDataset.isPending && selectedObject?.key === object.key}
                              />
                            ))}
                          </TableBody>
                        </Table>
                        <p className="border-t border-border px-3 py-2 tabular-nums text-[11px] text-fg-subtle">
                          {filteredObjects.length} of {objects.length} objects
                        </p>
                      </div>
                    </div>
                  </Panel>

                  {selectedObject && (
                    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
                      <Panel title="Preview" meta={<span className="truncate">{objectUri(activeBucket, selectedObject.key)}</span>} className="min-w-0">
                        {previewRows ? (
                          <pre className="max-h-72 overflow-auto rounded-md border border-border bg-card p-3 font-mono text-xs leading-5 text-muted-foreground">
                            {JSON.stringify(previewRows.slice(0, 10), null, 2)}
                          </pre>
                        ) : (
                          <EmptyState
                            icon={<Search />}
                            title="No preview yet"
                            description="Select Preview on a CSV, Excel or Parquet object to inspect rows through the dataset reader."
                            className="py-10"
                          />
                        )}
                      </Panel>

                      <Panel title="Object metadata">
                        <div className="space-y-2">
                          <DetailRow label="Key" value={selectedObject.key} />
                          <DetailRow label="Size" value={formatBytes(selectedObject.sizeBytes)} />
                          <DetailRow label="Storage class" value={selectedObject.storageClass} />
                          <DetailRow label="ETag" value={selectedObject.etag} mono />
                          <DetailRow label="Modified" value={new Date(selectedObject.modifiedAt).toLocaleString()} />
                          <a
                            href={`https://console.aws.amazon.com/s3/object/${activeBucket.name}?prefix=${encodeURIComponent(selectedObject.key)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 pt-1 text-xs text-primary hover:underline"
                          >
                            Open provider console
                            <ExternalLink className="size-3" />
                          </a>
                        </div>
                      </Panel>
                    </div>
                  )}
                </div>
              )}
            </div>
          </QueryState>
        </div>
      </Frame>
    </div>
  );
}

/** Label over value — object metadata. */
function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2">
      <p className="text-[11px] text-fg-subtle">{label}</p>
      <p className={cn("mt-0.5 break-all tabular-nums text-[13px] text-foreground", mono && "text-xs")}>{value}</p>
    </div>
  );
}
