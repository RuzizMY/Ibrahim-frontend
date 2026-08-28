"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Eye,
  GitFork,
  Layers,
  Loader2,
  Lock,
  Play,
  Table2,
  Workflow,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { useDataset, useRunDataset } from "@/hooks/api/useDatasets";
import { useDataSource } from "@/hooks/api/useDataSources";
import { isApiError } from "@/lib/api";

function asId(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? "" : v ?? "";
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString();
}

function PreviewTable({ rows }: { rows: unknown[] }) {
  const columns = useMemo(() => {
    const first = rows[0];
    if (!first || typeof first !== "object" || Array.isArray(first)) return [];
    return Object.keys(first as Record<string, unknown>).slice(0, 8);
  }, [rows]);

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No preview rows returned.</p>;
  }

  if (columns.length === 0) {
    return (
      <pre className="max-h-[26rem] overflow-auto rounded-md border border-border bg-muted/30 p-3 text-xs">
        {JSON.stringify(rows.slice(0, 20), null, 2)}
      </pre>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead key={column}>{column}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.slice(0, 20).map((row, index) => {
          const obj = row as Record<string, unknown>;
          return (
            <TableRow key={index}>
              {columns.map((column) => (
                <TableCell key={column} className="max-w-56 truncate">
                  {typeof obj[column] === "object" ? JSON.stringify(obj[column]) : String(obj[column] ?? "")}
                </TableCell>
              ))}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export default function DatasetDetailPage() {
  const params = useParams();
  const id = asId(params.id);
  const datasetQuery = useDataset(id);
  const dataset = datasetQuery.data;
  const sourceQuery = useDataSource(dataset?.sourceId ?? "");
  const run = useRunDataset();
  const [previewRows, setPreviewRows] = useState<unknown[] | null>(null);

  const handlePreview = async () => {
    if (!dataset) return;
    try {
      const result = await run.mutateAsync({ id: dataset.id });
      setPreviewRows(result.rows ?? []);
      toast.success("Dataset preview loaded.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not run dataset preview.");
    }
  };

  return (
    <div className="space-y-6 p-6">
      <QueryState
        isLoading={datasetQuery.isLoading}
        isError={datasetQuery.isError}
        error={datasetQuery.error}
        isEmpty={!dataset}
        emptyIcon={Table2}
        emptyTitle="Dataset not found"
        emptyText="This dataset may have been removed or you may not have access."
        onRetry={() => datasetQuery.refetch()}
      >
        {dataset && (
          <>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-3xl font-bold tracking-tight">{dataset.label}</h1>
                  <Badge variant="outline">v1</Badge>
                </div>
                <p className="mt-2 text-muted-foreground">
                  {sourceQuery.data?.name ?? dataset.sourceId} · {dataset.fields.length} fields
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" disabled={run.isPending} onClick={handlePreview}>
                  {run.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Eye className="mr-2 h-4 w-4" />
                  )}
                  Preview
                </Button>
                <Link href="/workflows">
                  <Button>
                    <Workflow className="mr-2 h-4 w-4" />
                    Process
                  </Button>
                </Link>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">Source</p>
                  <p className="mt-1 truncate text-2xl font-bold">{sourceQuery.data?.type ?? "source"}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">Version</p>
                  <p className="mt-1 text-2xl font-bold">1</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">Quality</p>
                  <p className="mt-1 text-2xl font-bold">Pending</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">Refreshed</p>
                  <p className="mt-1 truncate text-2xl font-bold">{dataset.refreshedAt ? "Yes" : "No"}</p>
                </CardContent>
              </Card>
            </div>

            <Tabs defaultValue="overview" className="space-y-4">
              <TabsList className="flex w-full flex-wrap justify-start">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="schema">Schema</TabsTrigger>
                <TabsTrigger value="preview">Preview</TabsTrigger>
                <TabsTrigger value="versions">Versions</TabsTrigger>
                <TabsTrigger value="quality">Quality</TabsTrigger>
                <TabsTrigger value="lineage">Lineage</TabsTrigger>
                <TabsTrigger value="processing">Processing</TabsTrigger>
                <TabsTrigger value="access">Access</TabsTrigger>
              </TabsList>

              <TabsContent value="overview">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Dataset Asset</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-4 lg:grid-cols-2">
                    <div className="space-y-3">
                      <div>
                        <p className="text-xs text-muted-foreground">Query</p>
                        <pre className="mt-2 overflow-auto rounded-md border border-border bg-muted/30 p-3 text-xs">
                          {dataset.query}
                        </pre>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Cache</p>
                        <p className="mt-1 text-sm">
                          {dataset.cache ? `${dataset.cache.ttlSeconds} seconds` : "Live query, no cache"}
                        </p>
                      </div>
                    </div>
                    <div className="space-y-3">
                      <div className="rounded-md border border-border p-3">
                        <p className="text-xs text-muted-foreground">Created</p>
                        <p className="mt-1 text-sm">{fmtDate(dataset.createdAt)}</p>
                      </div>
                      <div className="rounded-md border border-border p-3">
                        <p className="text-xs text-muted-foreground">Updated</p>
                        <p className="mt-1 text-sm">{fmtDate(dataset.updatedAt)}</p>
                      </div>
                      <div className="rounded-md border border-border p-3">
                        <p className="text-xs text-muted-foreground">Last refreshed</p>
                        <p className="mt-1 text-sm">{fmtDate(dataset.refreshedAt)}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="schema">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Table2 className="h-4 w-4 text-primary" />
                      Schema
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {dataset.fields.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No schema fields have been saved yet.</p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Key</TableHead>
                            <TableHead>Label</TableHead>
                            <TableHead>Kind</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {dataset.fields.map((field) => (
                            <TableRow key={field.key}>
                              <TableCell className="font-mono">{field.key}</TableCell>
                              <TableCell>{field.label}</TableCell>
                              <TableCell>
                                <Badge variant="outline">{field.kind}</Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="preview">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Eye className="h-4 w-4 text-primary" />
                      Preview
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {previewRows == null ? (
                      <div className="flex flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border p-10 text-center">
                        <Play className="h-6 w-6 text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">Run a preview to inspect current rows.</p>
                        <Button variant="outline" disabled={run.isPending} onClick={handlePreview}>
                          {run.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          Run Preview
                        </Button>
                      </div>
                    ) : (
                      <PreviewTable rows={previewRows} />
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="versions">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Layers className="h-4 w-4 text-primary" />
                      Versions
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="rounded-md border border-border p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="font-medium">v1</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Seed version from the current saved source query.
                          </p>
                        </div>
                        <Badge variant="outline">current</Badge>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="quality">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      Quality
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-3 md:grid-cols-3">
                    {["Schema validation", "Null checks", "Freshness"].map((rule) => (
                      <div key={rule} className="rounded-md border border-border p-4">
                        <p className="font-medium">{rule}</p>
                        <p className="mt-1 text-xs text-muted-foreground">No report yet</p>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="lineage">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <GitFork className="h-4 w-4 text-primary" />
                      Lineage
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-3 md:grid-cols-3">
                      <div className="rounded-md border border-border p-4">
                        <Database className="h-4 w-4 text-primary" />
                        <p className="mt-3 font-medium">{sourceQuery.data?.name ?? "Source"}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Upstream connection</p>
                      </div>
                      <div className="rounded-md border border-primary/40 bg-primary/5 p-4">
                        <Table2 className="h-4 w-4 text-primary" />
                        <p className="mt-3 font-medium">{dataset.label}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Dataset asset</p>
                      </div>
                      <div className="rounded-md border border-dashed border-border p-4">
                        <AlertCircle className="h-4 w-4 text-muted-foreground" />
                        <p className="mt-3 font-medium">No downstream use yet</p>
                        <p className="mt-1 text-xs text-muted-foreground">Workflows and models will appear here.</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="processing">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Workflow className="h-4 w-4 text-primary" />
                      Processing
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <p className="text-sm text-muted-foreground">
                      Use Workflows to transform this dataset, validate it and write the next immutable version.
                    </p>
                    <Link href="/workflows">
                      <Button>
                        <Workflow className="mr-2 h-4 w-4" />
                        Open Workflows
                      </Button>
                    </Link>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="access">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Lock className="h-4 w-4 text-primary" />
                      Access
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm text-muted-foreground">
                    <p>Access is currently inherited from the active workspace.</p>
                    <p>Project and dataset-level policies are planned in P7.</p>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </>
        )}
      </QueryState>
    </div>
  );
}
