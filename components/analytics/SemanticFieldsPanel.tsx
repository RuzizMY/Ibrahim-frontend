"use client";

// PLAN_12 D0 — the semantic layer editor (§6).
//
// A dataset's columns come back derived (kind guessed from the driver's column
// type). Curating one writes a row that says what it MEANS: label, dimension or
// metric, how a metric aggregates, how to format it, whether it is sensitive.
// Curated always wins over derived, so re-deriving never clobbers a label.

import { useMemo, useState } from "react";
import { Calculator, Loader2, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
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
import {
  useCreateSemanticField,
  useDeleteSemanticField,
  useDeriveSemanticFields,
  useSemanticFields,
  useUpdateSemanticField,
} from "@/hooks/api/useAnalytics";
import { isApiError } from "@/lib/api";
import type {
  CreateSemanticFieldInput,
  SemanticAgg,
  SemanticField,
  SemanticType,
} from "@/lib/api/endpoints/analytics";
import { confirmAction } from "@/components/ops";

const AGGS: SemanticAgg[] = [
  "sum",
  "count",
  "count_distinct",
  "avg",
  "min",
  "max",
  "median",
  "percentile",
];

const SEMANTIC_TYPES: SemanticType[] = [
  "text",
  "number",
  "currency",
  "percentage",
  "date",
  "datetime",
  "boolean",
  "geo",
  "email",
  "phone",
  "id",
];

const NONE = "__none";

interface DraftField {
  key: string;
  label: string;
  description: string;
  kind: "dimension" | "metric";
  expression: string;
  agg: SemanticAgg | "";
  percentile: string;
  semanticType: SemanticType;
  decimals: string;
  currency: string;
  sensitive: boolean;
  hidden: boolean;
}

const emptyDraft = (): DraftField => ({
  key: "",
  label: "",
  description: "",
  kind: "dimension",
  expression: "",
  agg: "",
  percentile: "",
  semanticType: "text",
  decimals: "",
  currency: "",
  sensitive: false,
  hidden: false,
});

const toDraft = (field: SemanticField): DraftField => ({
  key: field.key,
  label: field.label,
  description: field.description,
  kind: field.kind,
  expression: field.expression,
  agg: field.agg ?? "",
  percentile: field.percentile === null ? "" : String(field.percentile),
  semanticType: field.semanticType,
  decimals: field.format?.decimals === undefined ? "" : String(field.format.decimals),
  currency: field.format?.currency ?? "",
  sensitive: field.sensitive,
  hidden: field.hidden,
});

function toInput(draft: DraftField): CreateSemanticFieldInput {
  const format =
    draft.decimals === "" && draft.currency === ""
      ? null
      : {
          ...(draft.decimals === "" ? {} : { decimals: Number(draft.decimals) }),
          ...(draft.currency === "" ? {} : { currency: draft.currency }),
        };
  return {
    key: draft.key.trim(),
    label: draft.label.trim() || draft.key.trim(),
    description: draft.description.trim(),
    kind: draft.kind,
    expression: draft.expression.trim() || draft.key.trim(),
    ...(draft.agg ? { agg: draft.agg } : {}),
    ...(draft.percentile ? { percentile: Number(draft.percentile) } : {}),
    semanticType: draft.semanticType,
    format,
    sensitive: draft.sensitive,
    hidden: draft.hidden,
  };
}

/** A two-state pill — the UI kit has no switch, and a Select for a boolean reads worse. */
function Toggle({
  value,
  onChange,
  label,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <Button
      type="button"
      variant={value ? "default" : "outline"}
      size="sm"
      onClick={() => onChange(!value)}
    >
      {label}
    </Button>
  );
}

function FieldDialog({
  open,
  initial,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  initial: DraftField;
  busy: boolean;
  onClose: () => void;
  onSubmit: (draft: DraftField) => void;
}) {
  const [draft, setDraft] = useState<DraftField>(initial);
  const set = <K extends keyof DraftField>(key: K, value: DraftField[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const isMetric = draft.kind === "metric";
  const canSave = draft.key.trim().length > 0 && (!isMetric || draft.agg !== "");

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{initial.key ? `Edit ${initial.key}` : "New field"}</DialogTitle>
          <DialogDescription>
            The expression is a column name, or arithmetic over columns. Aggregation is declared
            separately — a metric says how rows collapse, not the expression.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Key</Label>
              <Input
                value={draft.key}
                onChange={(e) => set("key", e.target.value)}
                placeholder="revenue"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Label</Label>
              <Input
                value={draft.label}
                onChange={(e) => set("label", e.target.value)}
                placeholder="Revenue"
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Expression</Label>
            <Input
              value={draft.expression}
              onChange={(e) => set("expression", e.target.value)}
              placeholder="revenue — or: revenue - cost"
              className="h-8 font-mono text-xs"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Kind</Label>
              <Select
                value={draft.kind}
                onValueChange={(v) => set("kind", (v as DraftField["kind"]) ?? "dimension")}
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dimension">Dimension</SelectItem>
                  <SelectItem value="metric">Metric</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Aggregation</Label>
              <Select
                value={draft.agg || NONE}
                onValueChange={(v) => set("agg", v === NONE || v === null ? "" : (v as SemanticAgg))}
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>— none —</SelectItem>
                  {AGGS.map((agg) => (
                    <SelectItem key={agg} value={agg}>
                      {agg}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Type</Label>
              <Select
                value={draft.semanticType}
                onValueChange={(v) => set("semanticType", (v as SemanticType) ?? "text")}
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEMANTIC_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {draft.agg === "percentile" && (
              <div className="space-y-1.5">
                <Label className="text-xs">Percentile</Label>
                <Input
                  value={draft.percentile}
                  onChange={(e) => set("percentile", e.target.value)}
                  placeholder="0.95"
                  className="h-8 text-xs"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs">Decimals</Label>
              <Input
                value={draft.decimals}
                onChange={(e) => set("decimals", e.target.value)}
                placeholder="2"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Currency</Label>
              <Input
                value={draft.currency}
                onChange={(e) => set("currency", e.target.value)}
                placeholder="MYR"
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <Toggle value={draft.sensitive} onChange={(v) => set("sensitive", v)} label="Sensitive" />
            <Toggle value={draft.hidden} onChange={(v) => set("hidden", v)} label="Hidden" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!canSave || busy} onClick={() => onSubmit(draft)}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SemanticFieldsPanel({ datasetId }: { datasetId: string }) {
  const fieldsQuery = useSemanticFields(datasetId);
  const createField = useCreateSemanticField();
  const updateField = useUpdateSemanticField();
  const deleteField = useDeleteSemanticField();
  const derive = useDeriveSemanticFields();

  const [editing, setEditing] = useState<{ field: SemanticField | null } | null>(null);

  const items = fieldsQuery.data?.items ?? [];
  const counts = useMemo(
    () => ({
      curated: items.filter((f) => !f.derived).length,
      derived: items.filter((f) => f.derived).length,
    }),
    [items],
  );

  const fail = (err: unknown, fallback: string) =>
    toast.error(isApiError(err) ? err.message : fallback);

  const handleSubmit = async (draft: DraftField) => {
    const body = toInput(draft);
    try {
      if (editing?.field?.id) {
        await updateField.mutateAsync({ datasetId, fieldId: editing.field.id, body });
        toast.success(`${body.key} updated`);
      } else {
        await createField.mutateAsync({ datasetId, body });
        toast.success(`${body.key} defined`);
      }
      setEditing(null);
    } catch (err) {
      fail(err, "Could not save the field");
    }
  };

  const handleDerive = async () => {
    try {
      const result = await derive.mutateAsync({ datasetId });
      toast.success(
        result.created.length > 0
          ? `Defined ${result.created.length} field${result.created.length === 1 ? "" : "s"}`
          : "Every column is already defined",
      );
    } catch (err) {
      fail(err, "Could not read the dataset's columns");
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col items-start justify-between gap-3 space-y-0 sm:flex-row">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Calculator className="h-4 w-4 text-primary" />
              Semantic layer
            </CardTitle>
            <CardDescription>
              {counts.curated} defined · {counts.derived} derived from the dataset&apos;s own result.
              Charts ask for these names — they never write SQL.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={derive.isPending} onClick={handleDerive}>
              {derive.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="mr-2 h-4 w-4" />
              )}
              Define from result
            </Button>
            <Button size="sm" onClick={() => setEditing({ field: null })}>
              <Plus className="mr-2 h-4 w-4" />
              New field
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={fieldsQuery.isLoading}
            isError={fieldsQuery.isError}
            error={fieldsQuery.error}
            isEmpty={items.length === 0}
            emptyIcon={Calculator}
            emptyTitle="No fields yet"
            emptyText="Run “Define from result” to read the dataset's columns, then curate the ones that matter."
            onRetry={() => fieldsQuery.refetch()}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Label</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Aggregation</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Expression</TableHead>
                  <TableHead className="w-24" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((field) => (
                  <TableRow key={field.key}>
                    <TableCell className="text-xs">
                      <div className="flex items-center gap-2">
                        {field.key}
                        {field.derived && (
                          <Badge variant="outline" className="text-[11px]">
                            derived
                          </Badge>
                        )}
                        {field.sensitive && (
                          <Badge variant="outline" className="border-warn text-[11px] text-warn">
                            sensitive
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">{field.label}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[11px]">
                        {field.kind}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{field.agg ?? "—"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{field.semanticType}</TableCell>
                    <TableCell className="max-w-48 truncate font-mono text-[11px] text-muted-foreground">
                      {field.expression}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => setEditing({ field })}
                          title={field.derived ? "Define this column" : "Edit"}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {field.id && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive"
                            title="Remove definition"
                            onClick={async () => {
                              if (
                                !(await confirmAction({
                                  title: `Remove the definition of "${field.key}"?`,
                                  description: "Its curated label and settings are removed.",
                                  confirmLabel: "Remove definition",
                                  tone: "danger",
                                }))
                              )
                                return;
                              try {
                                await deleteField.mutateAsync({ datasetId, fieldId: field.id! });
                              } catch (err) {
                                fail(err, "Could not remove the field");
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </QueryState>
        </CardContent>
      </Card>

      {editing && (
        <FieldDialog
          key={editing.field?.key ?? "new"}
          open
          initial={editing.field ? toDraft(editing.field) : emptyDraft()}
          busy={createField.isPending || updateField.isPending}
          onClose={() => setEditing(null)}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
