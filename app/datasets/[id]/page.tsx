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
  FlaskConical,
  Loader2,
  Lock,
  Pencil,
  Play,
  Table2,
  Trash2,
  Workflow,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
  StatusPill,
} from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { DatasetJoinsPanel } from "@/components/analytics/DatasetJoinsPanel";
import { QueryExplorer, type ExplorePreset } from "@/components/analytics/QueryExplorer";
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
import { useDatasetJoins } from "@/hooks/api/useAnalytics";
import { useDataset, useDeleteDataset, useRunDataset } from "@/hooks/api/useDatasets";
import { useDataSource } from "@/hooks/api/useDataSources";
import { isApiError } from "@/lib/api";
import { useAuthStore } from "@/lib/auth-store";
import type { Dataset, DatasetField } from "@/lib/api/endpoints/datasets";

type DatasetTab =
  | "overview"
  | "schema"
  | "fields"
  | "joins"
  | "explore"
  | "preview"
  | "versions"
  | "quality"
  | "lineage"
  | "processing"
  | "access";

const TABS: { value: DatasetTab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "schema", label: "Schema" },
  // PLAN_12 D0 — what the columns mean, and asking a question of them
  { value: "fields", label: "Semantic layer" },
  // Its own tab: a join is declared once and then lived with, and under the
  // field list it sat below a table most datasets fill a screen with.
  { value: "joins", label: "Joins" },
  { value: "explore", label: "Explore" },
  { value: "preview", label: "Preview" },
  { value: "versions", label: "Versions" },
  { value: "quality", label: "Quality" },
  { value: "lineage", label: "Lineage" },
  { value: "processing", label: "Processing" },
  { value: "access", label: "Access" },
];

/** Label over value — the overview's metadata cells. */
function DetailCell({ label, children, icon }: { label: string; children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-elev-2 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[11px] text-fg-subtle [&_svg]:size-3.5">
        {icon}
        {label}
      </p>
      <div className="mt-1 truncate tabular-nums text-[13px] text-foreground">{children}</div>
    </div>
  );
}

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
    return <EmptyState icon={<Table2 />} title="No preview rows returned" />;
  }

  if (columns.length === 0) {
    return (
      <pre className="max-h-[26rem] overflow-auto rounded-md border border-border bg-elev-2 p-3 font-mono text-xs leading-5 text-muted-foreground">
        {JSON.stringify(rows.slice(0, 20), null, 2)}
      </pre>
    );
  }

  return (
    <div className="overflow-hidden rounded-md border border-border bg-elev-2">
      <Table className="text-xs">
        <TableHeader>
          <TableRow className="border-border hover:bg-transparent">
            {columns.map((column) => (
              <TableHead key={column} className="h-8 text-[11px] font-normal text-fg-subtle">
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(0, 20).map((row, index) => {
            const obj = row as Record<string, unknown>;
            return (
              <TableRow key={index} className="border-border">
                {columns.map((column, ci) => (
                  <TableCell
                    key={column}
                    className={`max-w-56 truncate py-1.5 tabular-nums ${ci === 0 ? "text-foreground" : "text-muted-foreground"}`}
                  >
                    {typeof obj[column] === "object" ? JSON.stringify(obj[column]) : String(obj[column] ?? "")}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <p className="border-t border-border px-3 py-2 tabular-nums text-[11px] text-fg-subtle">
        {Math.min(rows.length, 20)} of {rows.length} rows · {columns.length} columns
      </p>
    </div>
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
  const [tab, setTab] = useState<DatasetTab>("overview");
  // Set by "Preview joined rows": Explore opens already asking for them.
  const [explorePreset, setExplorePreset] = useState<ExplorePreset | null>(null);
  const joinsQuery = useDatasetJoins(id);
  const joinCount = joinsQuery.data?.items.length ?? 0;
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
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
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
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
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <Eyebrow>
                  <Link href="/datasets" className="hover:underline">
                    analytics · datasets
                  </Link>
                </Eyebrow>
                <div className="mt-1.5 flex items-center gap-2">
                  <h1 className="min-w-0 truncate text-2xl font-semibold tracking-tight">{dataset.label}</h1>
                  <Pill className="px-2 text-[11px]">v1</Pill>
                </div>
                <p className="mt-1 text-[13px] tabular-nums text-muted-foreground">
                  {sourceQuery.data?.name ?? sourceTitle(dataset)} · {dataset.fields.length} fields
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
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
                  <Bell className="size-3.5" />
                  Alert
                </Button>
                <Button variant="outline" size="sm" render={<Link href={`/datasets/lab?dataset=${dataset.id}`} />}>
                  <FlaskConical className="size-3.5" />
                  Open in Lab
                </Button>
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <Pencil className="size-3.5" />
                  Edit
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="hover:text-error"
                  onClick={() => {
                    setBlockedBy([]);
                    setConfirmDelete(true);
                  }}
                >
                  <Trash2 className="size-3.5" />
                  Delete
                </Button>
                <Button variant="outline" size="sm" disabled={run.isPending} onClick={handlePreview}>
                  {run.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Eye className="size-3.5" />}
                  Preview
                </Button>
                <Link href="/workflows">
                  <Button size="sm">
                    <Workflow className="size-3.5" />
                    Process
                  </Button>
                </Link>
              </div>
            </div>

            <KpiRow>
              <KpiTile label="Source" value={<span className="block truncate">{sourceQuery.data?.type ?? sourceKind(dataset)}</span>} />
              <KpiTile label="Version" value={1} />
              <KpiTile label="Quality" status="neutral" value="Pending" />
              <KpiTile
                label="Refreshed"
                status={dataset.refreshedAt ? "ok" : "neutral"}
                value={dataset.refreshedAt ? "Yes" : "No"}
                hint={dataset.refreshedAt ? fmtDate(dataset.refreshedAt) : undefined}
              />
            </KpiRow>

            <Frame
              crumbs={[workspace?.slug ?? "workspace", "datasets", dataset.label, tab]}
              right={<Meta parts={[`${dataset.fields.length} fields`, dataset.cache ? `${dataset.cache.ttlSeconds}s cache` : "live"]} />}
              bodyClassName="space-y-0 p-0 sm:p-0"
            >
              <FilterChips className="flex-wrap" value={tab} onChange={setTab} options={TABS} />
              <div className="space-y-4 p-3 sm:p-4">
                {tab === "overview" && (
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    <div className="space-y-3">
                      <Panel title="Query" icon={<Database />}>
                        <pre className="overflow-auto rounded-md border border-border bg-card p-3 font-mono text-xs leading-5 text-muted-foreground">
                          {dataset.source?.kind === "connection" ? dataset.source.query : dataset.query}
                        </pre>
                      </Panel>
                      {dataset.source?.kind === "file" && (
                        <DetailCell label="Uploaded file" icon={<Table2 />}>
                          {dataset.source.filename}
                        </DetailCell>
                      )}
                      {dataset.source?.kind === "google_drive" && (
                        <DetailCell
                          label={`Google Drive${dataset.source.sheet ? ` · ${dataset.source.sheet}` : ""}`}
                          icon={<HardDrive />}
                        >
                          {dataset.source.fileName}
                        </DetailCell>
                      )}
                      {dataset.source?.kind === "object_storage" && (
                        <DetailCell label="Object storage" icon={<Cloud />}>
                          {dataset.source.uri}
                        </DetailCell>
                      )}
                      <DetailCell label="Cache">
                        {dataset.cache ? `${dataset.cache.ttlSeconds} seconds` : "Live query, no cache"}
                      </DetailCell>
                    </div>
                    <div className="space-y-3">
                      <DetailCell label="Created">{fmtDate(dataset.createdAt)}</DetailCell>
                      <DetailCell label="Updated">{fmtDate(dataset.updatedAt)}</DetailCell>
                      <DetailCell label="Last refreshed">{fmtDate(dataset.refreshedAt)}</DetailCell>
                    </div>
                  </div>
                )}

                {tab === "schema" &&
                  (dataset.fields.length === 0 ? (
                    <EmptyState icon={<Table2 />} title="No schema fields have been saved yet" />
                  ) : (
                    <div className="overflow-hidden rounded-md border border-border bg-elev-2">
                      <Table className="text-xs">
                        <TableHeader>
                          <TableRow className="border-border hover:bg-transparent">
                            <TableHead className="h-8 text-[11px] font-normal text-fg-subtle">key</TableHead>
                            <TableHead className="h-8 text-[11px] font-normal text-fg-subtle">label</TableHead>
                            <TableHead className="h-8 text-[11px] font-normal text-fg-subtle">kind</TableHead>
                            <TableHead className="h-8 w-20"></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {dataset.fields.map((field) => (
                            <TableRow key={field.key} className="border-border">
                              <TableCell className="py-1.5 text-foreground">{field.key}</TableCell>
                              <TableCell className="py-1.5 text-muted-foreground">{field.label}</TableCell>
                              <TableCell className="py-1.5">
                                <StatusPill
                                  status={field.kind === "metric" ? "info" : "neutral"}
                                  className="w-[74px] justify-center"
                                >
                                  {field.kind}
                                </StatusPill>
                              </TableCell>
                              <TableCell className="py-1.5 text-right">
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  className="text-fg-subtle hover:text-foreground"
                                  title={`Create alert for ${field.label}`}
                                  onClick={() => setAlertTarget(fieldAlertPreset(dataset, field))}
                                >
                                  <Bell className="size-3.5" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      <p className="border-t border-border px-3 py-2 tabular-nums text-[11px] text-fg-subtle">
                        {dataset.fields.length} fields ·{" "}
                        {dataset.fields.filter((f) => f.kind === "metric").length} metrics
                      </p>
                    </div>
                  ))}

                {tab === "fields" && <SemanticFieldsPanel datasetId={dataset.id} />}

                {tab === "joins" && (
                  <DatasetJoinsPanel
                    datasetId={dataset.id}
                    onPreview={(preset) => {
                      setExplorePreset(preset);
                      setTab("explore");
                    }}
                  />
                )}

                {tab === "explore" && <QueryExplorer datasetId={dataset.id} preset={explorePreset} />}

                {/* The preview runs this dataset's own query and nothing else — which
                    reads as "the join is broken" to anyone who just declared one. */}
                {tab === "preview" && joinCount > 0 && (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-elev-2 px-3 py-2 text-[13px] text-muted-foreground">
                    <span>
                      This preview shows this source only. Rows joined to{" "}
                      {joinCount === 1 ? "the other dataset" : `the ${joinCount} other datasets`} are in Explore.
                    </span>
                    <Button variant="outline" size="sm" onClick={() => setTab("explore")}>
                      Open Explore
                    </Button>
                  </div>
                )}

                {tab === "preview" &&
                  (previewRows == null ? (
                    <EmptyState
                      icon={<Play />}
                      title="No preview yet"
                      description="Run a preview to inspect current rows."
                      action={
                        <Button variant="outline" size="sm" disabled={run.isPending} onClick={handlePreview}>
                          {run.isPending && <Loader2 className="size-3.5 animate-spin" />}
                          Run Preview
                        </Button>
                      }
                    />
                  ) : (
                    <PreviewTable rows={previewRows} />
                  ))}

                {tab === "versions" && (
                  <ul className="rounded-md border border-border bg-elev-2">
                    <li className="flex h-[52px] items-center gap-3 px-3 text-[13px]">
                      <StatusPill status="ok" className="w-[74px] justify-center">
                        current
                      </StatusPill>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-foreground">v1</p>
                        <p className="truncate text-[11px] text-fg-subtle">
                          Seed version from the current saved source query.
                        </p>
                      </div>
                      <Meta parts={[fmtDate(dataset.createdAt)]} className="hidden sm:inline" />
                    </li>
                  </ul>
                )}

                {tab === "quality" && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    {["Schema validation", "Null checks", "Freshness"].map((rule) => (
                      <Panel
                        key={rule}
                        title={rule}
                        icon={<CheckCircle2 />}
                        meta={
                          <StatusPill status="neutral" className="w-[74px] justify-center">
                            no report
                          </StatusPill>
                        }
                      >
                        <p className="text-xs text-fg-subtle">No report yet</p>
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
                            <Bell className="size-3.5" />
                            Alert
                          </Button>
                        )}
                      </Panel>
                    ))}
                  </div>
                )}

                {tab === "lineage" && (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <Panel>
                      <Database className="size-4 text-fg-subtle" />
                      <p className="mt-3 truncate text-[13px] font-medium text-foreground">
                        {sourceQuery.data?.name ?? sourceTitle(dataset)}
                      </p>
                      <p className="mt-1 text-[11px] text-fg-subtle">{sourceKind(dataset)}</p>
                    </Panel>
                    <Panel className="border-border-strong">
                      <Table2 className="size-4 text-primary" />
                      <p className="mt-3 truncate text-[13px] font-medium text-foreground">{dataset.label}</p>
                      <p className="mt-1 text-[11px] text-fg-subtle">Dataset asset</p>
                    </Panel>
                    <div className="rounded-lg border border-dashed border-border p-3.5">
                      <AlertCircle className="size-4 text-fg-subtle" />
                      <p className="mt-3 text-[13px] font-medium text-foreground">No downstream use yet</p>
                      <p className="mt-1 text-[11px] text-fg-subtle">Workflows and models will appear here.</p>
                    </div>
                  </div>
                )}

                {tab === "processing" && (
                  <Panel title="Processing" icon={<Workflow />}>
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <p className="text-[13px] text-muted-foreground">
                        Use Workflows to transform this dataset, validate it and write the next immutable version.
                      </p>
                      <Link href="/workflows">
                        <Button size="sm">
                          <Workflow className="size-3.5" />
                          Open Workflows
                        </Button>
                      </Link>
                    </div>
                  </Panel>
                )}

                {/* PLAN_12 D5 — who reads which rows and which columns of this
                    dataset. Workspace membership still decides who can open it at
                    all; a policy only ever narrows what they see once inside. */}
                {tab === "access" && (
                  <div className="space-y-6">
                    <Panel title="Access" icon={<Lock />}>
                      <p className="text-[13px] text-muted-foreground">
                        Who can open this dataset is the workspace role. What they see once open is the
                        policies below.
                      </p>
                    </Panel>
                    <DatasetPoliciesPanel datasetId={dataset.id} />
                  </div>
                )}
              </div>
            </Frame>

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
                  <div className="rounded-md bg-error/12 px-3 py-2.5 text-xs text-error">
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
                    variant="destructive"
                    disabled={remove.isPending || blockedBy.length > 0}
                    onClick={handleDelete}
                  >
                    {remove.isPending ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="size-3.5" />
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
