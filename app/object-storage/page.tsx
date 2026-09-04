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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
      tone: "border-amber-500/30 bg-amber-500/8 text-amber-600",
    };
  }
  if (bucket.costModel === "r2-no-egress") {
    return {
      title: "No R2 egress fee",
      detail: "Storage and operations still count, but internet egress is not metered by R2.",
      tone: "border-emerald-500/30 bg-emerald-500/8 text-emerald-600",
    };
  }
  return {
    title: "Network depends on host",
    detail: "MinIO has no product egress fee; the server or cloud network underneath may.",
    tone: "border-border bg-muted/30 text-muted-foreground",
  };
}

function StatusBadge({ status }: { status: StorageBucket["status"] }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        status === "connected" && "border-emerald-500 text-emerald-600",
        status === "error" && "border-destructive text-destructive",
        status === "unknown" && "border-amber-500 text-amber-600",
      )}
    >
      {status}
    </Badge>
  );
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
      className={cn(
        "w-full cursor-pointer rounded-md border p-3 text-left transition-colors",
        active ? "border-primary bg-primary/8" : "border-border hover:bg-muted/40",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="rounded-md bg-muted p-2">
            <Icon className="h-4 w-4 text-primary" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{bucket.name}</p>
            <p className="truncate text-xs text-muted-foreground">{bucket.sourceName}</p>
          </div>
        </div>
        <StatusBadge status={bucket.status} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border border-border/60 bg-background/50 p-2">
          <p className="text-muted-foreground">Objects</p>
          <p className="mt-1 font-medium">{bucket.objectCount.toLocaleString()}</p>
        </div>
        <div className="rounded-md border border-border/60 bg-background/50 p-2">
          <p className="text-muted-foreground">Size</p>
          <p className="mt-1 font-medium">{formatBytes(bucket.bytes)}</p>
        </div>
      </div>
      <p className="mt-2 truncate text-[11px] text-muted-foreground">
        {PROVIDER_LABEL[bucket.provider]}{bucket.region ? ` · ${bucket.region}` : ""}
      </p>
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
    <TableRow className={cn(selected && "bg-muted/60")}>
      <TableCell>
        <button type="button" className="flex min-w-0 items-center gap-2 text-left" onClick={onSelect}>
          <Icon className={cn("h-4 w-4 shrink-0", object.format === "folder" ? "text-sky-500" : "text-primary")} />
          <span className="min-w-0 truncate font-medium">{object.name}</span>
        </button>
        <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{object.key}</p>
      </TableCell>
      <TableCell>
        <Badge variant="outline" className="text-[10px]">
          {object.format}
        </Badge>
      </TableCell>
      <TableCell className="text-right font-mono text-xs">
        {object.format === "folder" ? "-" : formatBytes(object.sizeBytes)}
      </TableCell>
      <TableCell className="text-xs text-muted-foreground">{new Date(object.modifiedAt).toLocaleDateString()}</TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            disabled={!canDataset || previewing}
            onClick={onPreview}
            title={canDataset ? "Preview with dataset reader" : "Only CSV, Excel and Parquet can be previewed as datasets"}
          >
            {previewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            Preview
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            disabled={!canDataset || creating}
            onClick={onCreateDataset}
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Table2 className="h-3.5 w-3.5" />}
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

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Object Storage</h1>
          <p className="mt-2 text-muted-foreground">
            Browse S3-compatible buckets, inspect files, and turn tabular objects into datasets.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="icon" aria-label="Refresh storage" onClick={() => sourcesQuery.refetch()}>
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button render={<Link href="/settings" />}>
            <Database className="h-4 w-4" />
            Connect storage
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Cloud className="h-5 w-5 text-primary" />
            <div>
              <p className="text-2xl font-bold">{filteredBuckets.length}</p>
              <p className="text-xs text-muted-foreground">Buckets</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <FileSpreadsheet className="h-5 w-5 text-sky-500" />
            <div>
              <p className="text-2xl font-bold">{totalObjects.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground">Objects indexed</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <HardDrive className="h-5 w-5 text-emerald-500" />
            <div>
              <p className="text-2xl font-bold">{formatBytes(totalBytes)}</p>
              <p className="text-xs text-muted-foreground">Stored data</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {isDemo && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/8 px-3 py-2 text-xs text-amber-600">
          No S3, R2 or MinIO connector is configured yet. Showing sample buckets so the workflow is visible.
        </div>
      )}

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
        <div className="grid gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
          <div className="space-y-3">
            <div className="flex gap-2">
              <Select value={provider} onValueChange={(v) => setProvider((v as typeof provider) ?? "all")}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All providers</SelectItem>
                  <SelectItem value="aws_s3">AWS S3</SelectItem>
                  <SelectItem value="cloudflare_r2">Cloudflare R2</SelectItem>
                  <SelectItem value="minio">MinIO</SelectItem>
                </SelectContent>
              </Select>
            </div>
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
          </div>

          {activeBucket && (
            <div className="space-y-4">
              <Card>
                <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">{activeBucket.name}</CardTitle>
                    <CardDescription>
                      {PROVIDER_LABEL[activeBucket.provider]}
                      {activeBucket.region ? ` · ${activeBucket.region}` : ""} · {activeBucket.sourceName}
                    </CardDescription>
                  </div>
                  <Button variant="outline" size="sm" render={<Link href="/datasets" />}>
                    Datasets
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </CardHeader>
                <CardContent className="space-y-4">
                  {cost && (
                    <div className={cn("flex items-start gap-2 rounded-md border px-3 py-2 text-xs", cost.tone)}>
                      {activeBucket.costModel === "aws-egress" ? (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      )}
                      <div>
                        <p className="font-medium">{cost.title}</p>
                        <p className="mt-0.5">{cost.detail}</p>
                      </div>
                    </div>
                  )}

                  <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_16rem]">
                    <div className="space-y-1.5">
                      <p className="text-xs text-muted-foreground">Prefix</p>
                      <Input
                        value={prefix}
                        onChange={(e) => {
                          setPrefix(e.target.value);
                          setPreviewRows(null);
                        }}
                        placeholder={activeBucket.prefix || "folder/path"}
                        className="h-9 font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-xs text-muted-foreground">Search files</p>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder="orders or parquet"
                          className="h-9 pl-8 text-sm"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-md border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Object</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead className="text-right">Size</TableHead>
                          <TableHead>Modified</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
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
                  </div>
                </CardContent>
              </Card>

              {selectedObject && (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Preview</CardTitle>
                      <CardDescription className="font-mono">{objectUri(activeBucket, selectedObject.key)}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      {previewRows ? (
                        <pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/30 p-3 text-xs">
                          {JSON.stringify(previewRows.slice(0, 10), null, 2)}
                        </pre>
                      ) : (
                        <div className="flex min-h-40 flex-col items-center justify-center rounded-md border border-dashed border-border p-6 text-center">
                          <Search className="h-6 w-6 text-muted-foreground" />
                          <p className="mt-3 text-sm text-muted-foreground">
                            Select Preview on a CSV, Excel or Parquet object to inspect rows through the dataset reader.
                          </p>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Object Metadata</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <Meta label="Key" value={selectedObject.key} mono />
                      <Meta label="Size" value={formatBytes(selectedObject.sizeBytes)} />
                      <Meta label="Storage class" value={selectedObject.storageClass} />
                      <Meta label="ETag" value={selectedObject.etag} mono />
                      <Meta label="Modified" value={new Date(selectedObject.modifiedAt).toLocaleString()} />
                      <a
                        href={`https://console.aws.amazon.com/s3/object/${activeBucket.name}?prefix=${encodeURIComponent(selectedObject.key)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs text-primary"
                      >
                        Open provider console
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </CardContent>
                  </Card>
                </div>
              )}
            </div>
          )}
        </div>
      </QueryState>
    </div>
  );
}

function Meta({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-md border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 break-all", mono && "font-mono text-xs")}>{value}</p>
    </div>
  );
}
