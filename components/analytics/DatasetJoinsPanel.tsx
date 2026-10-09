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
import { Copy, Database, GitMerge, Loader2, Plus, Trash2 } from "lucide-react";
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
import { useCreateDatasetJoin, useDatasetJoins, useDeleteDatasetJoin } from "@/hooks/api/useAnalytics";
import { useDataSources } from "@/hooks/api/useDataSources";
import { useDataset, useDatasets } from "@/hooks/api/useDatasets";
import { isApiError } from "@/lib/api";
import type { DatasetJoin, DatasetJoinKind } from "@/lib/api/endpoints/analytics";
import type { Dataset } from "@/lib/api/endpoints/datasets";
import { DOCUMENT_SOURCE_TYPES } from "@/lib/sql-introspect";

const NONE = "__none__";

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

export function DatasetJoinsPanel({ datasetId }: { datasetId: string }) {
  const datasetQuery = useDataset(datasetId);
  const datasetsQuery = useDatasets({ limit: 200 });
  const joinsQuery = useDatasetJoins(datasetId);
  const create = useCreateDatasetJoin();
  const remove = useDeleteDatasetJoin();

  const [open, setOpen] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [kind, setKind] = useState<DatasetJoinKind>("left");
  const [pairs, setPairs] = useState<PairRow[]>([{ left: "", right: "" }]);

  const targetQuery = useDataset(targetId);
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
  };

  const validPairs = pairs.filter((p) => p.left.trim() && p.right.trim());
  const canSave = !!targetId && validPairs.length > 0 && !create.isPending;

  const submit = async () => {
    try {
      await create.mutateAsync({
        datasetId,
        body: {
          targetDatasetId: targetId,
          alias: nextAlias,
          kind,
          on: validPairs.map((p) => ({ left: p.left.trim(), right: p.right.trim() })),
        },
      });
      toast.success(`Joined as ${nextAlias}`);
      setOpen(false);
      reset();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "The join could not be saved");
    }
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

  // The calculated field a full join is for. Offered rather than explained:
  // the CASE is short, but which side is NULL when is easy to get backwards.
  const firstPair = validPairs[0];
  const driftExpression = firstPair
    ? `CASE WHEN ${nextAlias}.${firstPair.right.trim()} IS NULL THEN 'missing_in_target' WHEN ${firstPair.left.trim()} IS NULL THEN 'missing_here' ELSE 'in_sync' END`
    : null;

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
                  <TableHead className="w-10" />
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
                      <TableCell>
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
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Add a join as {nextAlias}</DialogTitle>
            <DialogDescription>
              Pick the dataset to relate and the columns that match. The alias is assigned by the
              compiler.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Dataset</Label>
              <Select
                value={targetId || NONE}
                onValueChange={(v) => {
                  setTargetId(v === NONE || v === null ? "" : v);
                  setPairs([{ left: "", right: "" }]);
                }}
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue placeholder="Pick a dataset" />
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
              <Label className="text-xs">Matching columns</Label>
              {pairs.map((pair, index) => (
                <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2">
                  <ColumnPicker
                    value={pair.left}
                    onChange={(v) => setPairs((prev) => prev.map((p, i) => (i === index ? { ...p, left: v } : p)))}
                    options={dataset?.fields ?? []}
                    placeholder="this dataset"
                  />
                  <span className="text-xs text-muted-foreground">=</span>
                  <ColumnPicker
                    value={pair.right}
                    onChange={(v) => setPairs((prev) => prev.map((p, i) => (i === index ? { ...p, right: v } : p)))}
                    options={targetQuery.data?.fields ?? []}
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
            </div>

            {kind === "full" && driftExpression && (
              <div className="space-y-1.5">
                <Label className="text-xs">Calculated field to add after saving</Label>
                <pre className="overflow-x-auto whitespace-pre-wrap rounded-md border border-border bg-elev-2 p-2 font-mono text-[11px] text-muted-foreground">
                  {driftExpression}
                </pre>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(driftExpression)
                        .then(() => toast.success("Expression copied"))
                        .catch(() => toast.error("Could not copy — select the text instead"));
                    }}
                  >
                    <Copy className="mr-2 h-3 w-3" /> Copy
                  </Button>
                  <span className="text-[11px] text-muted-foreground">
                    Add it as a dimension, then filter it to anything but in_sync.
                  </span>
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={!canSave}>
              {create.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save join
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
