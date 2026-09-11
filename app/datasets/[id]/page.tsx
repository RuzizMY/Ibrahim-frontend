"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Cloud,
  HardDrive,
  Database,
  Eye,
  GitFork,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Play,
  Table2,
  Trash2,
  Workflow,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { QueryState } from "@/components/api/QueryState";
import { DatasetJoinsPanel } from "@/components/analytics/DatasetJoinsPanel";
import { QueryExplorer } from "@/components/analytics/QueryExplorer";
import { SemanticFieldsPanel } from "@/components/analytics/SemanticFieldsPanel";
import { DatasetPoliciesPanel } from "@/components/analytics/DatasetPoliciesPanel";
import { AlertRuleSheetHost, type AlertTarget } from "@/components/alerts/AlertRuleLauncher";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/api/toast";
import { DatasetEditorDialog } from "@/components/datasets/DatasetEditorDialog";
import { useDataset, useDeleteDataset, useRunDataset } from "@/hooks/api/useDatasets";
import { useDataSource } from "@/hooks/api/useDataSources";
import { isApiError } from "@/lib/api";
import type { Dataset, DatasetField } from "@/lib/api/endpoints/datasets";

function asId(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? "" : v ?? "";
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString();
}

function sourceTitle(dataset: Dataset): string {
  const source = dataset.source;
  if (!source || source.kind === "connection") return dataset.sourceId ?? source?.sourceId ?? "source";
  if (source.kind === "file") return source.filename;
  if (source.kind === "google_drive") return source.fileName;
  return source.uri;
}

function sourceKind(dataset: Dataset): string {
  const source = dataset.source;
  if (!source) return "connection";
  if (source.kind === "file") return `${source.format.toUpperCase()} upload`;
  if (source.kind === "object_storage") return `${source.provider.toUpperCase()} ${source.format.toUpperCase()}`;
  if (source.kind === "google_drive") {
    // A native Sheet has no file format to name, and naming its tab instead is
    // the thing a reader is actually trying to tell apart.
    return source.format
      ? `Google Drive ${source.format.toUpperCase()}`
      : `Google Sheet${source.sheet ? ` · ${source.sheet}` : ""}`;
  }
  return "connection";
}

function fieldAlertPreset(dataset: Dataset, field: DatasetField): AlertTarget {
  return {
    analytics: true,
    preset: {
      datasetId: dataset.id,
      metric: field.key,
      name: `${field.label} threshold`,
      description: `Watches ${field.label} from ${dataset.label}.`,
      labels: { datasetId: dataset.id, metric: field.key },
      agg: field.kind === "metric" ? "sum" : "count",
      operator: ">",
      threshold: "0",
    },
  };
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
  const router = useRouter();
  const remove = useDeleteDataset();
  const [previewRows, setPreviewRows] = useState<unknown[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [alertTarget, setAlertTarget] = useState<AlertTarget | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // A dataset a chart is built on cannot be deleted: the server answers 409 with
  // what still points at it, and naming them is more use than the status code.
  const [blockedBy, setBlockedBy] = useState<string[]>([]);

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

  const handleDelete = async () => {
    if (!dataset) return;
    try {
      await remove.mutateAsync(dataset.id);
      toast.success("Dataset deleted.");
      router.push("/datasets");
    } catch (err) {
      if (isApiError(err) && err.code === "dataset_in_use") {
        const dependents = err.details?.dependents;
        setBlockedBy(
          Array.isArray(dependents)
            ? dependents.map((d) => {
                const o = d as { name?: unknown; id?: unknown };
                return typeof o.name === "string" ? o.name : String(o.id ?? "a visualization");
              })
            : [],
        );
        return;
      }
      setConfirmDelete(false);
      toast.error(isApiError(err) ? err.message : "Could not delete the dataset.");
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
                  {sourceQuery.data?.name ?? sourceTitle(dataset)} · {dataset.fields.length} fields
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    setAlertTarget({
                      analytics: true,
                      preset: {
                        datasetId: dataset.id,
                        name: `${dataset.label} metric alert`,
                        labels: { datasetId: dataset.id },
                      },
                    })
                  }
                >
                  <Bell className="mr-2 h-4 w-4" />
                  Alert
                </Button>
                <Button variant="outline" onClick={() => setEditing(true)}>
                  <Pencil className="mr-2 h-4 w-4" />
                  Edit
                </Button>
                <Button
                  variant="outline"
                  className="text-destructive"
                  onClick={() => {
                    setBlockedBy([]);
                    setConfirmDelete(true);
                  }}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </Button>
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
                  <p className="mt-1 truncate text-2xl font-bold">
                    {sourceQuery.data?.type ?? sourceKind(dataset)}
                  </p>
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
                {/* PLAN_12 D0 — what the columns mean, and asking a question of them */}
                <TabsTrigger value="fields">Fields</TabsTrigger>
                <TabsTrigger value="explore">Explore</TabsTrigger>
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
                          {dataset.source?.kind === "connection" ? dataset.source.query : dataset.query}
                        </pre>
                      </div>
                      {dataset.source?.kind === "file" && (
                        <div className="rounded-md border border-border p-3">
                          <p className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Table2 className="h-3.5 w-3.5" />
                            Uploaded file
                          </p>
                          <p className="mt-1 truncate text-sm">{dataset.source.filename}</p>
                        </div>
                      )}
                      {dataset.source?.kind === "google_drive" && (
                        <div className="rounded-md border border-border p-3">
                          <p className="flex items-center gap-2 text-xs text-muted-foreground">
                            <HardDrive className="h-3.5 w-3.5" />
                            Google Drive
                            {dataset.source.sheet ? ` · ${dataset.source.sheet}` : ""}
                          </p>
                          <p className="mt-1 truncate text-sm">{dataset.source.fileName}</p>
                        </div>
                      )}
                      {dataset.source?.kind === "object_storage" && (
                        <div className="rounded-md border border-border p-3">
                          <p className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Cloud className="h-3.5 w-3.5" />
                            Object storage
                          </p>
                          <p className="mt-1 truncate font-mono text-sm">{dataset.source.uri}</p>
                        </div>
                      )}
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
                            <TableHead className="w-20"></TableHead>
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
                              <TableCell className="text-right">
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  title={`Create alert for ${field.label}`}
                                  onClick={() => setAlertTarget(fieldAlertPreset(dataset, field))}
                                >
                                  <Bell className="h-3.5 w-3.5" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="fields" className="space-y-6">
                <SemanticFieldsPanel datasetId={dataset.id} />
                <DatasetJoinsPanel datasetId={dataset.id} />
              </TabsContent>

              <TabsContent value="explore">
                <QueryExplorer datasetId={dataset.id} />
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
                        {rule === "Freshness" && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="mt-3"
                            onClick={() =>
                              setAlertTarget({
                                analytics: true,
                                preset: {
                                  datasetId: dataset.id,
                                  metric: "__freshness_minutes",
                                  name: `${dataset.label} freshness stale`,
                                  description: "Fires when the dataset has not refreshed within two hours.",
                                  operator: ">",
                                  threshold: "120",
                                  window: "",
                                  labels: { datasetId: dataset.id, quality: "freshness" },
                                },
                              })
                            }
                          >
                            <Bell className="mr-1.5 h-3.5 w-3.5" />
                            Alert
                          </Button>
                        )}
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
                        <p className="mt-3 truncate font-medium">{sourceQuery.data?.name ?? sourceTitle(dataset)}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{sourceKind(dataset)}</p>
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

              {/* PLAN_12 D5 — who reads which rows and which columns of this
                  dataset. Workspace membership still decides who can open it at
                  all; a policy only ever narrows what they see once inside. */}
              <TabsContent value="access" className="space-y-6">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Lock className="h-4 w-4 text-primary" />
                      Access
                    </CardTitle>
                    <p className="text-sm text-muted-foreground">
                      Who can open this dataset is the workspace role. What they see once open is the
                      policies below.
                    </p>
                  </CardHeader>
                </Card>
                <DatasetPoliciesPanel datasetId={dataset.id} />
              </TabsContent>
            </Tabs>

            <DatasetEditorDialog
              open={editing}
              onOpenChange={setEditing}
              dataset={dataset}
              onSaved={() => datasetQuery.refetch()}
            />

            <AlertRuleSheetHost
              target={alertTarget}
              rule={null}
              open={!!alertTarget}
              onOpenChange={(open) => {
                if (!open) setAlertTarget(null);
              }}
            />

            <Dialog
              open={confirmDelete}
              onOpenChange={(next) => {
                setConfirmDelete(next);
                if (!next) setBlockedBy([]);
              }}
            >
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Delete {dataset.label}?</DialogTitle>
                  <DialogDescription>
                    The saved query, its semantic fields and its access policies go with it. The
                    data in the source is untouched.
                  </DialogDescription>
                </DialogHeader>

                {blockedBy.length > 0 && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                    <p className="font-medium">Still in use — nothing was deleted.</p>
                    <p className="mt-1">
                      Remove or repoint these first: {blockedBy.join(", ")}.
                    </p>
                  </div>
                )}

                <DialogFooter>
                  <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    className="bg-destructive text-white hover:bg-destructive/90"
                    disabled={remove.isPending || blockedBy.length > 0}
                    onClick={handleDelete}
                  >
                    {remove.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="mr-2 h-4 w-4" />
                    )}
                    Delete dataset
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        )}
      </QueryState>
    </div>
  );
}
