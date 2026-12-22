"use client";

// FEDERATED_QUERY Tier B — the join editor (§6 build checklist).
//
// A join is a declaration on the dataset: "rows of THIS dataset relate to rows
// of THAT one by these columns", exposed to calculated fields and charts as an
// alias (`_j0.column`). Where it executes is the server's decision, not the
// author's — two datasets on one connection compile into a single statement;
// anything else (another source, a file, Elasticsearch) is read out side by
// side and joined in the analytics broker. The panel says which, so nobody is
// surprised by a row ceiling on a join that used to be free.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Database, Eye, GitMerge, LayoutDashboard, Loader2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { getVizType } from "@/components/viz/registry";
import { queryKeys } from "@/hooks/api/queryKeys";
import {
  useCreateDatasetJoin,
  useDatasetJoins,
  useDeleteDatasetJoin,
  useSemanticFields,
} from "@/hooks/api/useAnalytics";
import { useCreateDashboard } from "@/hooks/api/useDashboards";
import { useDataSources } from "@/hooks/api/useDataSources";
import { useDataset, useDatasets } from "@/hooks/api/useDatasets";
import { api, isApiError } from "@/lib/api";
import type { DatasetJoin, DatasetJoinKind } from "@/lib/api/endpoints/analytics";
import type { Panel } from "@/lib/api/endpoints/dashboards";
import type { Dataset } from "@/lib/api/endpoints/datasets";
import type { VizQueryModel } from "@/lib/api/endpoints/visualizations";
import { COLUMN_RE, matchKeys, planJoinFields } from "@/lib/dataset-join-plan";
import { DOCUMENT_SOURCE_TYPES } from "@/lib/sql-introspect";
import { cn } from "@/lib/utils";
import type { VizType } from "@/lib/viz-types";
import type { ExplorePreset } from "./QueryExplorer";

const NONE = "__none__";
/** Ticked by default — past this the reader is choosing, not accepting. */
const DEFAULT_COLUMNS = 10;
/** Explore groups by at most this many dimensions. */
const MAX_PREVIEW_FIELDS = 8;

/** What a saved join left behind, for the "what now" step of the dialog. */
interface SavedJoin {
  alias: string;
  targetLabel: string;
  preview: ExplorePreset;
  keyField: string;
  driftField: string | null;
  matchedField: string | null;
  columnFields: string[];
  /** fields the server refused — the join itself is saved */
  failed: string[];
}

/** A dataset's rows as it returns them now — the columns it has, and the keys to check. */
function useDatasetRows(datasetId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["dataset-rows", datasetId],
    queryFn: () => api.datasets.run(datasetId),
    enabled: enabled && !!datasetId,
    staleTime: 60_000,
    retry: false,
  });
}

/**
 * Where a join executes — the same rule `needsBroker` applies on the server.
 * `typeOf` resolves a connection id to its connector type: a document source
 * (MongoDB, an HTTP API) and Elasticsearch have no JOIN to push into, and a
 * full join is never pushed at all, so each of those is the broker even when
 * both datasets share one connection.
 */
function placement(
  dataset: Dataset | undefined,
  target: Dataset | undefined,
  kind: DatasetJoinKind,
  typeOf: (sourceId: string | null) => string | undefined,
): "statement" | "broker" | null {
  if (!dataset || !target) return null;
  if (kind === "full") return "broker";
  const sourceOf = (d: Dataset) => (d.source?.kind === "connection" ? d.source.sourceId : d.sourceId) ?? null;
  const kindOf = (d: Dataset) => d.source?.kind ?? (d.sourceId ? "connection" : null);
  if (kindOf(dataset) !== "connection" || kindOf(target) !== "connection") return "broker";
  const primaryType = typeOf(sourceOf(dataset));
  if (primaryType === "elasticsearch" || DOCUMENT_SOURCE_TYPES.some((t) => t === primaryType)) return "broker";
  return sourceOf(dataset) === sourceOf(target) ? "statement" : "broker";
}

const KIND_LABEL: Record<DatasetJoinKind, string> = {
  left: "Left — keep every row of this dataset",
  inner: "Inner — keep only rows with a match",
  full: "Full — keep unmatched rows of both (reconcile)",
};

const isJoinKind = (value: unknown): value is DatasetJoinKind =>
  value === "left" || value === "inner" || value === "full";

function PlacementBadge({ where }: { where: "statement" | "broker" | null }) {
  if (!where) return null;
  return where === "statement" ? (
    <Badge variant="outline" className="gap-1 text-[11px]">
      <Database className="h-3 w-3" /> one statement
    </Badge>
  ) : (
    <Badge variant="outline" className="gap-1 border-warn text-[11px] text-warn">
      <GitMerge className="h-3 w-3" /> analytics broker
    </Badge>
  );
}

interface PairRow {
  left: string;
  right: string;
}

function ColumnPicker({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Array<{ key: string; label: string }>;
  placeholder: string;
}) {
  // A dataset that has never been previewed has no declared columns yet; a
  // typed key is then the only way to say which one, and it is still checked
  // against the field-key grammar server-side.
  if (options.length === 0) {
    return (
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-8 text-xs"
      />
    );
  }
  return (
    <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE || v === null ? "" : v)}>
      <SelectTrigger className="h-8 w-full text-xs">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>— pick a column —</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.key} value={option.key}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function DatasetJoinsPanel({
  datasetId,
  onPreview,
}: {
  datasetId: string;
  /** open Explore on the joined rows — the page owns the tab */
  onPreview?: (preset: ExplorePreset) => void;
}) {
  const qc = useQueryClient();
  const datasetQuery = useDataset(datasetId);
  const datasetsQuery = useDatasets({ limit: 200 });
  const joinsQuery = useDatasetJoins(datasetId);
  const fieldsQuery = useSemanticFields(datasetId);
  const create = useCreateDatasetJoin();
  const remove = useDeleteDatasetJoin();
  const createDashboard = useCreateDashboard();

  const [open, setOpen] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [kind, setKind] = useState<DatasetJoinKind>("left");
  const [pairs, setPairs] = useState<PairRow[]>([{ left: "", right: "" }]);
  // null ⇒ the default selection; a set ⇒ the reader has chosen.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [compare, setCompare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedJoin | null>(null);
  const [driftDashboard, setDriftDashboard] = useState<{ id: string; name: string } | null>(null);

  const targetQuery = useDataset(targetId);
  // Both sides are run while the dialog is open: a dataset that was never
  // previewed has no declared columns, and the keys can only be checked
  // against rows.
  const ownRows = useDatasetRows(datasetId, open);
  const targetRows = useDatasetRows(targetId, open);
  const sourcesQuery = useDataSources({ limit: 100 });
  const typeOf = useMemo(() => {
    const types = new Map((sourcesQuery.data?.items ?? []).map((s) => [s.id, s.type as string]));
    return (sourceId: string | null) => (sourceId ? types.get(sourceId) : undefined);
  }, [sourcesQuery.data]);

  const dataset = datasetQuery.data;
  const joins = joinsQuery.data?.items ?? [];
  const candidates = useMemo(
    () => (datasetsQuery.data?.items ?? []).filter((d) => d.id !== datasetId),
    [datasetsQuery.data, datasetId],
  );
  const byId = useMemo(
    () => new Map((datasetsQuery.data?.items ?? []).map((d) => [d.id, d])),
    [datasetsQuery.data],
  );

  // The compiler owns the alias namespace: the next free `_jN`.
  const nextAlias = useMemo(() => {
    const taken = new Set(joins.map((j) => j.alias));
    for (let n = 0; n < 100; n += 1) if (!taken.has(`_j${n}`)) return `_j${n}`;
    return "_j99";
  }, [joins]);

  const reset = () => {
    setTargetId("");
    setKind("left");
    setPairs([{ left: "", right: "" }]);
    setPicked(null);
    setCompare(true);
    setSaved(null);
    setDriftDashboard(null);
  };

  const close = () => {
    setOpen(false);
    reset();
  };

  const validPairs = useMemo(
    () =>
      pairs
        .filter((p) => p.left.trim() && p.right.trim())
        .map((p) => ({ left: p.left.trim(), right: p.right.trim() })),
    [pairs],
  );
  const canSave = !!targetId && validPairs.length > 0 && !busy;

  const ownColumns = dataset?.fields.length ? dataset.fields : (ownRows.data?.fields ?? []);
  const targetColumns = useMemo(
    () => (targetQuery.data?.fields.length ? targetQuery.data.fields : (targetRows.data?.fields ?? [])),
    [targetQuery.data, targetRows.data],
  );
  const loadingColumns =
    (ownColumns.length === 0 && ownRows.isFetching) || (!!targetId && targetColumns.length === 0 && targetRows.isFetching);

  // What can be brought across: a column the compiler can address, and not the
  // key itself — that one is already on this side.
  const offered = useMemo(() => {
    const keys = new Set(validPairs.map((p) => p.right));
    return targetColumns.filter((column) => COLUMN_RE.test(column.key) && !keys.has(column.key));
  }, [targetColumns, validPairs]);
  const chosen = useMemo(
    () => picked ?? new Set(offered.slice(0, DEFAULT_COLUMNS).map((column) => column.key)),
    [picked, offered],
  );
  const toggleColumn = (key: string) => {
    const next = new Set(chosen);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setPicked(next);
  };

  const keyMatch = useMemo(
    () =>
      validPairs.length > 0 && ownRows.data && targetRows.data
        ? matchKeys(ownRows.data.rows, targetRows.data.rows, validPairs)
        : null,
    [validPairs, ownRows.data, targetRows.data],
  );

  const submit = async () => {
    const target = targetQuery.data;
    if (!dataset || !target) return;
    setBusy(true);
    try {
      const alias = nextAlias;
      await create.mutateAsync({ datasetId, body: { targetDatasetId: targetId, alias, kind, on: validPairs } });

      const plan = planJoinFields({
        alias,
        kind,
        pairs: validPairs,
        columns: offered.filter((column) => chosen.has(column.key)),
        ownColumns: ownColumns.map((column) => column.key),
        datasetLabel: dataset.label,
        targetLabel: target.label,
        takenKeys: (fieldsQuery.data?.items ?? []).map((field) => field.key),
        compare,
      });
      // One at a time: the join is saved either way, and a field the server
      // refuses must not take the others with it.
      const failed: string[] = [];
      for (const field of plan.fields) {
        try {
          await api.analytics.fields.create(datasetId, field);
        } catch {
          failed.push(field.key);
        }
      }
      await qc.invalidateQueries({ queryKey: queryKeys.semanticFields(datasetId) });

      const made = (key: string | null): key is string => !!key && !failed.includes(key);
      setSaved({
        alias,
        targetLabel: target.label,
        keyField: plan.keyField,
        driftField: made(plan.driftField) ? plan.driftField : null,
        matchedField: made(plan.matchedField) ? plan.matchedField : null,
        columnFields: plan.columnFields.filter(made),
        failed,
        preview: {
          dimensions: [plan.keyField, plan.driftField, plan.matchedField, ...plan.columnFields]
            .filter((key): key is string => !!key && !failed.includes(key))
            .slice(0, MAX_PREVIEW_FIELDS),
        },
      });
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "The join could not be saved");
    } finally {
      setBusy(false);
    }
  };

  /**
   * The three panels a reconciliation is read through: how much is wrong, what
   * kind of wrong, and which rows. Built from the fields the join just made.
   */
  const buildDriftDashboard = async () => {
    if (!saved?.driftField || !dataset) return;
    const { keyField, driftField, columnFields } = saved;
    const wrong = { field: driftField, operator: "not_equals", value: "in_sync" };
    const panel = (
      title: string,
      type: VizType,
      layout: Panel["layout"],
      query: VizQueryModel,
      config?: Record<string, unknown>,
    ): Panel => ({
      id: crypto.randomUUID(),
      title,
      inline: {
        name: title,
        description: "",
        type,
        queryMode: "dataset",
        datasetId,
        xKey: query.dimensions?.[0]?.field ?? "",
        seriesKeys: (query.metrics ?? []).map((m) => m.alias ?? m.field),
        compare: "overlay",
        graph: null,
        config: config ?? getVizType(type).defaults,
        query,
      },
      layout,
    });
    const count = { field: keyField, agg: "count" as const, alias: "records" };
    const name = `${dataset.label} ↔ ${saved.targetLabel} drift`;
    try {
      const created = await createDashboard.mutateAsync({
        name,
        pages: [
          {
            id: "overview",
            name: "Overview",
            order: 0,
            panels: [
              panel(
                "Records out of sync",
                "kpi",
                { x: 0, y: 0, w: 4, h: 6 },
                { metrics: [count], filters: [wrong] },
                // No time axis to compare against or to draw a sparkline over.
                { kpi: { compareTo: "none", sparkline: false } },
              ),
              panel("By kind of drift", "donut", { x: 4, y: 0, w: 8, h: 9 }, {
                dimensions: [{ field: driftField }],
                metrics: [count],
              }),
              panel("Records to fix", "table", { x: 0, y: 9, w: 12, h: 12 }, {
                dimensions: [keyField, driftField, ...columnFields].slice(0, MAX_PREVIEW_FIELDS).map((field) => ({ field })),
                filters: [wrong],
                limit: 500,
              }),
            ],
          },
        ],
      });
      setDriftDashboard({ id: created.id, name: created.name });
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "The dashboard could not be created");
    }
  };

  /** An existing join, opened in Explore: its key plus every field that reads the alias. */
  const previewJoin = (join: DatasetJoin) => {
    const reads = new RegExp(`\\b${join.alias}\\s*\\.`);
    const joined = (fieldsQuery.data?.items ?? []).filter((field) => !field.derived && reads.test(field.expression));
    const key = join.on[0]?.left;
    onPreview?.({
      dimensions: [...(key && !joined.some((f) => f.key === "record_key") ? [key] : []), ...joined.map((f) => f.key)].slice(
        0,
        MAX_PREVIEW_FIELDS,
      ),
    });
  };

  const onDelete = async (join: DatasetJoin) => {
    try {
      await remove.mutateAsync({ datasetId, joinId: join.id });
      toast.success(`Removed ${join.alias}`);
    } catch (err) {
      if (isApiError(err) && err.code === "join_in_use") {
        const dependents = (err.details?.dependents as Array<{ name: string }> | undefined) ?? [];
        toast.error(
          `${join.alias} is referenced by ${dependents.map((d) => d.name).join(", ") || "a calculated field"} — remove that first`,
        );
        return;
      }
      toast.error(isApiError(err) ? err.message : "The join could not be removed");
    }
  };

  const where = placement(dataset, targetQuery.data, kind, typeOf);

  return (
    <Card>
      <CardHeader className="flex flex-col items-start justify-between gap-3 space-y-0 sm:flex-row">
        <div>
          <CardTitle className="text-base">Joins</CardTitle>
          <CardDescription>
            Relate this dataset to another by matching columns. A calculated field then reads the
            other side as <code className="font-mono">{joins[0]?.alias ?? "_j0"}.column</code>. Two datasets on
            one connection join in a single statement; anything else — another database, a file, an
            Elasticsearch index, a MongoDB collection, an API — is read out and joined in the
            analytics broker, where each side is capped at the file row ceiling. A full join keeps
            the rows either side is missing, which is how two systems are reconciled.
          </CardDescription>
        </div>
        <Button size="sm" onClick={() => setOpen(true)} disabled={!dataset}>
          <Plus className="mr-2 h-4 w-4" /> Add join
        </Button>
      </CardHeader>
      <CardContent>
        <QueryState
          isLoading={joinsQuery.isLoading}
          isError={joinsQuery.isError}
          error={joinsQuery.error}
          isEmpty={joins.length === 0}
          emptyIcon={GitMerge}
          emptyTitle="No joins yet"
          emptyText="Relate this dataset to another and its columns become addressable from calculated fields."
          onRetry={() => joinsQuery.refetch()}
          className="py-8"
        >
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Alias</TableHead>
                  <TableHead>Joins to</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>On</TableHead>
                  <TableHead>Runs</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {joins.map((join) => {
                  const target = byId.get(join.targetDatasetId);
                  return (
                    <TableRow key={join.id}>
                      <TableCell className="text-xs">{join.alias}</TableCell>
                      <TableCell className="text-sm">{target?.label ?? join.targetDatasetId}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[11px]">
                          {join.kind}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {join.on.map((pair) => `${pair.left} = ${join.alias}.${pair.right}`).join(" AND ")}
                      </TableCell>
                      <TableCell>
                        <PlacementBadge where={placement(dataset, target, join.kind, typeOf)} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {onPreview && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => previewJoin(join)}
                            aria-label={`Preview rows joined as ${join.alias}`}
                            title="Preview joined rows"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => onDelete(join)}
                          disabled={remove.isPending}
                          aria-label={`Remove ${join.alias}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </QueryState>
      </CardContent>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) reset();
        }}
      >
        <DialogContent className="flex max-h-[88vh] flex-col sm:max-w-xl">
          <DialogHeader className="shrink-0">
            <DialogTitle>{saved ? `Joined as ${saved.alias}` : `Add a join as ${nextAlias}`}</DialogTitle>
            <DialogDescription>
              {saved
                ? `${saved.targetLabel} is now readable from this dataset.`
                : "Pick the dataset to relate, the columns that match, and what to bring across. The fields are created for you."}
            </DialogDescription>
          </DialogHeader>

          {saved ? (
            <>
              <div className="space-y-3 text-sm">
                <div className="flex items-start gap-3 rounded-md border border-border bg-elev-2 p-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
                  <div className="min-w-0 space-y-1">
                    <p>
                      {saved.columnFields.length} column{saved.columnFields.length === 1 ? "" : "s"} brought across
                      {saved.driftField ? `, plus ${saved.keyField} and ${saved.driftField}` : ""}
                      {saved.matchedField ? `, plus ${saved.matchedField} (yes / no)` : ""}.
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Find them under Semantic layer, in Explore, and in any chart built on this dataset.
                    </p>
                  </div>
                </div>
                {saved.failed.length > 0 && (
                  <div className="flex items-start gap-3 rounded-md border border-warn/40 bg-warn/12 p-3 text-xs">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                    <p>
                      The join is saved, but these fields were refused and need adding by hand:{" "}
                      <span className="font-mono">{saved.failed.join(", ")}</span>
                    </p>
                  </div>
                )}
                {driftDashboard && (
                  <p className="text-xs text-muted-foreground">
                    Dashboard <span className="font-medium text-foreground">{driftDashboard.name}</span> created.
                  </p>
                )}
              </div>
              <DialogFooter className="shrink-0">
                <Button variant="outline" onClick={close}>
                  Done
                </Button>
                {saved.driftField &&
                  (driftDashboard ? (
                    <Button variant="outline" render={<Link href={`/dashboards?id=${driftDashboard.id}`} />}>
                      <LayoutDashboard className="mr-2 h-4 w-4" />
                      Open dashboard
                    </Button>
                  ) : (
                    <Button variant="outline" disabled={createDashboard.isPending} onClick={buildDriftDashboard}>
                      {createDashboard.isPending ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <LayoutDashboard className="mr-2 h-4 w-4" />
                      )}
                      Create drift dashboard
                    </Button>
                  ))}
                {onPreview && saved.preview.dimensions.length > 0 && (
                  <Button
                    onClick={() => {
                      onPreview(saved.preview);
                      close();
                    }}
                  >
                    <Eye className="mr-2 h-4 w-4" />
                    Preview joined rows
                  </Button>
                )}
              </DialogFooter>
            </>
          ) : (
            <>
              <div className="-mr-1 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
                <div className="space-y-1.5">
                  <Label className="text-xs">Dataset</Label>
                  <Select
                    value={targetId || NONE}
                    onValueChange={(v) => {
                      setTargetId(v === NONE || v === null ? "" : v);
                      setPairs([{ left: "", right: "" }]);
                      setPicked(null);
                    }}
                  >
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue placeholder="Pick a dataset">
                        {(value) => (value === NONE ? null : (byId.get(String(value))?.label ?? null))}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>— pick a dataset —</SelectItem>
                      {candidates.map((candidate) => (
                        <SelectItem key={candidate.id} value={candidate.id}>
                          {candidate.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {where && (
                    <div className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
                      <PlacementBadge where={where} />
                      {where === "statement"
                        ? "Same connection — the database joins them."
                        : "Both sides are read out and joined in the broker."}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Kind</Label>
                  <Select value={kind} onValueChange={(v) => setKind(isJoinKind(v) ? v : "left")}>
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue>{(value) => (isJoinKind(value) ? KIND_LABEL[value] : null)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(KIND_LABEL) as DatasetJoinKind[]).map((value) => (
                        <SelectItem key={value} value={value}>
                          {KIND_LABEL[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {kind === "full" && (
                    <p className="text-[11px] text-muted-foreground">
                      Put the time window in each dataset&apos;s own query — a filter on this dataset is
                      applied after the join, where a row missing on this side has no date to match.
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Label className="text-xs">Matching columns</Label>
                    {loadingColumns && (
                      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Loader2 className="h-3 w-3 animate-spin" /> reading columns
                      </span>
                    )}
                  </div>
                  {pairs.map((pair, index) => (
                    <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2">
                      <ColumnPicker
                        value={pair.left}
                        onChange={(v) => setPairs((prev) => prev.map((p, i) => (i === index ? { ...p, left: v } : p)))}
                        options={ownColumns}
                        placeholder="this dataset"
                      />
                      <span className="text-xs text-muted-foreground">=</span>
                      <ColumnPicker
                        value={pair.right}
                        onChange={(v) => setPairs((prev) => prev.map((p, i) => (i === index ? { ...p, right: v } : p)))}
                        options={targetColumns}
                        placeholder={targetId ? `${nextAlias} column` : "pick a dataset first"}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={pairs.length === 1}
                        onClick={() => setPairs((prev) => prev.filter((_, i) => i !== index))}
                        aria-label="Remove pair"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  <Button variant="outline" size="sm" onClick={() => setPairs((prev) => [...prev, { left: "", right: "" }])}>
                    <Plus className="mr-2 h-3 w-3" /> Another column
                  </Button>

                  {/* The keys, checked against rows before anything is saved: an
                      ObjectId against a number matches nothing, and the only
                      other place that shows is a column of blanks. */}
                  {keyMatch && keyMatch.leftKeys > 0 && (
                    <div
                      className={cn(
                        "space-y-1 rounded-md border p-2.5 text-[11px]",
                        keyMatch.matched === 0 ? "border-warn/40 bg-warn/12" : "border-border bg-elev-2",
                      )}
                    >
                      <p className={cn("tabular-nums", keyMatch.matched === 0 ? "text-warn" : "text-foreground")}>
                        {keyMatch.matched.toLocaleString()} of {keyMatch.leftKeys.toLocaleString()} keys here have a
                        match among {keyMatch.rightKeys.toLocaleString()} there
                        {keyMatch.matched === 0 && " — these columns do not line up"}
                      </p>
                      {keyMatch.leftOnly.length > 0 && (
                        <p className="truncate text-muted-foreground">
                          Only here: <span className="font-mono">{keyMatch.leftOnly.join(", ")}</span>
                        </p>
                      )}
                      {keyMatch.rightOnly.length > 0 && (
                        <p className="truncate text-muted-foreground">
                          Only there: <span className="font-mono">{keyMatch.rightOnly.join(", ")}</span>
                        </p>
                      )}
                      <p className="text-fg-subtle">Counted over the rows each dataset returns right now.</p>
                    </div>
                  )}
                  {validPairs.length > 0 && (ownRows.isError || targetRows.isError) && (
                    <p className="text-[11px] text-muted-foreground">
                      The keys could not be checked — one of the datasets did not run. The join can still be saved.
                    </p>
                  )}
                </div>

                {targetId && offered.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs">
                        Bring across ({chosen.size} of {offered.length})
                      </Label>
                      <button
                        type="button"
                        className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
                        onClick={() => setPicked(chosen.size > 0 ? new Set() : new Set(offered.map((c) => c.key)))}
                      >
                        {chosen.size > 0 ? "None" : "All"}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {offered.map((column) => (
                        <button
                          key={column.key}
                          type="button"
                          aria-pressed={chosen.has(column.key)}
                          onClick={() => toggleColumn(column.key)}
                          className={cn(
                            "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
                            chosen.has(column.key)
                              ? "border-border-strong bg-elev-3 text-foreground"
                              : "border-border text-fg-subtle hover:text-foreground",
                          )}
                        >
                          {column.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Each becomes a field on this dataset — no expression to write.
                    </p>
                  </div>
                )}

                {kind === "left" && (
                  <p className="text-[11px] text-muted-foreground">
                    A left join also gets a yes/no field saying whether the other side has the record — filter
                    it to <span className="font-mono">no</span> to list what is missing there.
                  </p>
                )}

                {kind === "full" && (
                  <div className="space-y-1.5 rounded-md border border-border bg-elev-2 p-2.5">
                    <p className="text-[11px] text-muted-foreground">
                      A full join also gets a <span className="font-mono">drift</span> field: which side a record
                      is missing from, or <span className="font-mono">in_sync</span>.
                    </p>
                    <button
                      type="button"
                      aria-pressed={compare}
                      onClick={() => setCompare((prev) => !prev)}
                      className={cn(
                        "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
                        compare
                          ? "border-border-strong bg-elev-3 text-foreground"
                          : "border-border text-fg-subtle hover:text-foreground",
                      )}
                    >
                      {compare ? "On" : "Off"} — also flag a <span className="font-mono">mismatch</span> when a
                      brought-across column differs from the same-named column here
                    </button>
                    {compare && (
                      <p className="text-[11px] text-fg-subtle">
                        Compared as text, so a date the two systems format differently reads as a mismatch.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <DialogFooter className="shrink-0">
                <Button variant="outline" onClick={close}>
                  Cancel
                </Button>
                <Button onClick={submit} disabled={!canSave}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Save join
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
