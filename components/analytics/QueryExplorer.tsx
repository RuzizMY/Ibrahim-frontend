"use client";

// PLAN_12 D0 — the query-model explorer (§7, §34 "Simple mode").
//
// Pick a dimension, pick a metric, add a filter, run. No SQL is typed and none
// is sent: the browser posts a query model and the server compiles it. "Show the
// statement" exists so the advanced user can check what that produced.

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, LayoutDashboard, Loader2, Play, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { toast } from "@/components/api/toast";
import { usePreviewAnalyticsQuery, useSemanticFields } from "@/hooks/api/useAnalytics";
import { useDataset } from "@/hooks/api/useDatasets";
import { isApiError } from "@/lib/api";
import type {
  AnalyticsQuery,
  AnalyticsResult,
  FilterOperator,
  Granularity,
  SemanticAgg,
  SemanticField,
} from "@/lib/api/endpoints/analytics";
import { caseResultValues } from "@/lib/field-values";
import { SaveAsPanelDialog } from "./SaveAsPanelDialog";

const GRANULARITIES: Granularity[] = ["hour", "day", "week", "month", "quarter", "year"];
const AGGS: SemanticAgg[] = ["sum", "count", "count_distinct", "avg", "min", "max", "median", "percentile"];
const OPERATORS: FilterOperator[] = [
  "equals",
  "not_equals",
  "in",
  "not_in",
  "contains",
  "starts_with",
  "gt",
  "gte",
  "lt",
  "lte",
  "between",
  "is_null",
  "is_not_null",
  "relative_date",
];
const VALUELESS: FilterOperator[] = ["is_null", "is_not_null"];
const LIST_OPERATORS: FilterOperator[] = ["in", "not_in", "between"];
/** Operators that take exactly one of a field's values — the ones a dropdown can answer. */
const PICK_OPERATORS: FilterOperator[] = ["equals", "not_equals"];

const RANGES: { value: string; label: string }[] = [
  { value: "", label: "All time" },
  { value: "now-24h", label: "Last 24 hours" },
  { value: "now-7d", label: "Last 7 days" },
  { value: "now-30d", label: "Last 30 days" },
  { value: "now-3M", label: "Last 3 months" },
  { value: "now-1y", label: "Last 12 months" },
];

const NONE = "__none";
const DATE_TYPES = new Set(["date", "datetime"]);

interface DimensionRow {
  field: string;
  granularity: Granularity | "";
}
interface MetricRow {
  field: string;
  agg: SemanticAgg | "";
}
interface FilterRow {
  field: string;
  operator: FilterOperator;
  value: string;
}

function Row({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
  return (
    <div className="flex items-end gap-2">
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-3">{children}</div>
      <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={onRemove}>
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

function FieldSelect({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  options: SemanticField[];
  placeholder: string;
}) {
  return (
    <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE || v === null ? "" : v)}>
      <SelectTrigger className="h-8 w-full text-xs">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>— pick a field —</SelectItem>
        {options.map((field) => (
          <SelectItem key={field.key} value={field.key}>
            {field.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The value of one filter. A field with a closed set of answers (a yes/no, a
 * drift kind) is picked from them when the operator takes one; a list operator
 * still takes them typed, comma-separated, with the choices shown as the hint.
 */
function FilterValue({
  row,
  options,
  onChange,
}: {
  row: FilterRow;
  options: string[];
  onChange: (value: string) => void;
}) {
  if (options.length > 0 && PICK_OPERATORS.includes(row.operator)) {
    return (
      <Select value={row.value || NONE} onValueChange={(v) => onChange(v === NONE || v === null ? "" : v)}>
        <SelectTrigger className="h-8 w-full text-xs">
          <SelectValue placeholder="Pick a value">{(value) => (value === NONE ? null : String(value))}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>— pick a value —</SelectItem>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  const list = LIST_OPERATORS.includes(row.operator);
  return (
    <Input
      value={row.value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={
        list ? (options.length > 0 ? options.slice(0, 3).join(", ") : "a, b") : "value — as is, no quotes"
      }
      title={list && options.length > 0 ? `One or more of: ${options.join(", ")}` : undefined}
      className="h-8 text-xs"
    />
  );
}

/** `in`/`between` take a comma-separated list; everything else is one value. */
function parseValue(row: FilterRow): AnalyticsQuery["filters"] extends (infer F)[] | undefined
  ? F extends { value?: infer V }
    ? V
    : never
  : never {
  const coerce = (raw: string): string | number => {
    const trimmed = raw.trim();
    if (trimmed !== "" && !Number.isNaN(Number(trimmed))) return Number(trimmed);
    return trimmed;
  };
  if (LIST_OPERATORS.includes(row.operator)) {
    return row.value.split(",").map(coerce) as never;
  }
  return coerce(row.value) as never;
}

/** What a refusal code means to a reader, for the ones the broker and the compilers raise. */
export const REFUSAL_TITLES: Record<string, string> = {
  side_too_large: "A side of this join is too large to read into the broker",
  broker_timeout: "The broker ran out of time",
  broker_error: "The analytics engine rejected the statement",
  unsupported_on_elasticsearch: "Elasticsearch cannot express this",
  unsupported_aggregation: "This aggregation is not available on this source",
  metric_filter_unsupported: "Filtering on an aggregated value is not supported",
  field_masked: "A field in this query is hidden from you by a policy",
};

/**
 * A question handed over ready-made — "show me the rows this join produces".
 * It fills the form and runs once; after that the form is the reader's.
 */
export interface ExplorePreset {
  dimensions: string[];
}

export function QueryExplorer({ datasetId, preset }: { datasetId: string; preset?: ExplorePreset | null }) {
  const fieldsQuery = useSemanticFields(datasetId);
  const preview = usePreviewAnalyticsQuery();
  const datasetQuery = useDataset(datasetId);

  const fields = useMemo(() => (fieldsQuery.data?.items ?? []).filter((f) => !f.hidden), [fieldsQuery.data]);
  const dimensionFields = fields.filter((f) => f.kind === "dimension");
  const metricFields = fields;
  const dateFields = fields.filter((f) => DATE_TYPES.has(f.semanticType));

  const [dimensions, setDimensions] = useState<DimensionRow[]>(() =>
    (preset?.dimensions ?? []).map((field) => ({ field, granularity: "" })),
  );
  const [metrics, setMetrics] = useState<MetricRow[]>([]);
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [timeField, setTimeField] = useState("");
  const [timeFrom, setTimeFrom] = useState("");
  const [limit, setLimit] = useState("100");
  const [result, setResult] = useState<AnalyticsResult | null>(null);
  const [showSql, setShowSql] = useState(false);
  // The query behind `result`. Saving a panel reads this, not the form: the
  // form may have been edited since, and the panel must ask what was answered.
  const [ranQuery, setRanQuery] = useState<AnalyticsQuery | null>(null);
  const [saving, setSaving] = useState(false);
  // FEDERATED_QUERY Tier B — a refusal is part of the result, not a passing
  // toast: the broker says WHY (a side past the row ceiling, a statement the
  // engine rejected) and the reader needs to still be looking at it.
  const [refusal, setRefusal] = useState<{ code: string; message: string } | null>(null);

  const byKey = useMemo(() => new Map(fields.map((f) => [f.key, f])), [fields]);
  const canRun = dimensions.some((d) => d.field) || metrics.some((m) => m.field);

  const buildQuery = (): AnalyticsQuery => ({
    datasetId,
    dimensions: dimensions
      .filter((d) => d.field)
      .map((d) => ({ field: d.field, ...(d.granularity ? { granularity: d.granularity } : {}) })),
    metrics: metrics
      .filter((m) => m.field)
      .map((m) => ({ field: m.field, ...(m.agg ? { agg: m.agg } : {}) })),
    filters: filters
      .filter((f) => f.field)
      .map((f) => ({
        field: f.field,
        operator: f.operator,
        ...(VALUELESS.includes(f.operator) ? {} : { value: parseValue(f) }),
      })),
    ...(timeField && timeFrom ? { timeRange: { field: timeField, from: timeFrom } } : {}),
    limit: Math.max(1, Math.min(Number(limit) || 100, 5000)),
  });

  const run = async () => {
    try {
      setRefusal(null);
      const query = buildQuery();
      setResult(await preview.mutateAsync(query));
      setRanQuery(query);
    } catch (err) {
      setResult(null);
      if (isApiError(err)) setRefusal({ code: err.code, message: err.message });
      else toast.error("The query could not run");
    }
  };

  // A preset is run as soon as it lands, so "Preview joined rows" shows rows
  // rather than a filled-in form with a Run button under it.
  const autoRan = useRef(false);
  useEffect(() => {
    if (!preset || preset.dimensions.length === 0 || autoRan.current) return;
    autoRan.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, with the state the preset seeded
  }, [preset]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ask a question</CardTitle>
          <CardDescription>
            Group by dimensions, measure with metrics, filter and run. The server compiles this into
            one statement against the dataset.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* dimensions */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">Group by</Label>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDimensions((prev) => [...prev, { field: "", granularity: "" }])}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Dimension
              </Button>
            </div>
            {dimensions.length === 0 && (
              <p className="text-xs text-muted-foreground">No grouping — the result is one row.</p>
            )}
            {dimensions.map((row, index) => {
              const field = byKey.get(row.field);
              const isDate = field ? DATE_TYPES.has(field.semanticType) : false;
              return (
                <Row
                  key={index}
                  onRemove={() => setDimensions((prev) => prev.filter((_, i) => i !== index))}
                >
                  <FieldSelect
                    value={row.field}
                    options={dimensionFields}
                    placeholder="Dimension"
                    onChange={(v) =>
                      setDimensions((prev) => prev.map((r, i) => (i === index ? { ...r, field: v } : r)))
                    }
                  />
                  {isDate && (
                    <Select
                      value={row.granularity || NONE}
                      onValueChange={(v) =>
                        setDimensions((prev) =>
                          prev.map((r, i) =>
                            i === index
                              ? { ...r, granularity: v === NONE || v === null ? "" : (v as Granularity) }
                              : r,
                          ),
                        )
                      }
                    >
                      <SelectTrigger className="h-8 w-full text-xs">
                        <SelectValue placeholder="Bucket" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>— exact value —</SelectItem>
                        {GRANULARITIES.map((g) => (
                          <SelectItem key={g} value={g}>
                            by {g}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </Row>
              );
            })}
          </div>

          {/* metrics */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">Measure</Label>
              <Button variant="ghost" size="sm" onClick={() => setMetrics((prev) => [...prev, { field: "", agg: "" }])}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                Metric
              </Button>
            </div>
            {metrics.map((row, index) => (
              <Row key={index} onRemove={() => setMetrics((prev) => prev.filter((_, i) => i !== index))}>
                <FieldSelect
                  value={row.field}
                  options={metricFields}
                  placeholder="Metric"
                  onChange={(v) => setMetrics((prev) => prev.map((r, i) => (i === index ? { ...r, field: v } : r)))}
                />
                <Select
                  value={row.agg || NONE}
                  onValueChange={(v) =>
                    setMetrics((prev) =>
                      prev.map((r, i) =>
                        i === index ? { ...r, agg: v === NONE || v === null ? "" : (v as SemanticAgg) } : r,
                      ),
                    )
                  }
                >
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue placeholder="Aggregation" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>— as defined —</SelectItem>
                    {AGGS.map((agg) => (
                      <SelectItem key={agg} value={agg}>
                        {agg}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Row>
            ))}
          </div>

          {/* filters */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">Filter</Label>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setFilters((prev) => [...prev, { field: "", operator: "equals", value: "" }])}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Filter
              </Button>
            </div>
            {filters.map((row, index) => (
              <Row key={index} onRemove={() => setFilters((prev) => prev.filter((_, i) => i !== index))}>
                <FieldSelect
                  value={row.field}
                  options={dimensionFields}
                  placeholder="Field"
                  // A value picked for one field means nothing on another.
                  onChange={(v) =>
                    setFilters((prev) => prev.map((r, i) => (i === index ? { ...r, field: v, value: "" } : r)))
                  }
                />
                <Select
                  value={row.operator}
                  onValueChange={(v) =>
                    setFilters((prev) =>
                      prev.map((r, i) => (i === index ? { ...r, operator: (v as FilterOperator) ?? "equals" } : r)),
                    )
                  }
                >
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {OPERATORS.map((op) => (
                      <SelectItem key={op} value={op}>
                        {op.replace(/_/g, " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!VALUELESS.includes(row.operator) && (
                  <FilterValue
                    row={row}
                    options={caseResultValues(byKey.get(row.field)?.expression ?? "")}
                    onChange={(value) =>
                      setFilters((prev) => prev.map((r, i) => (i === index ? { ...r, value } : r)))
                    }
                  />
                )}
              </Row>
            ))}
          </div>

          {/* time + limit */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Time field</Label>
              <Select
                value={timeField || NONE}
                onValueChange={(v) => setTimeField(v === NONE || v === null ? "" : v)}
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>— none —</SelectItem>
                  {dateFields.map((field) => (
                    <SelectItem key={field.key} value={field.key}>
                      {field.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Range</Label>
              <Select
                value={timeFrom || NONE}
                onValueChange={(v) => setTimeFrom(v === NONE || v === null ? "" : v)}
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RANGES.map((range) => (
                    <SelectItem key={range.value || NONE} value={range.value || NONE}>
                      {range.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Row limit</Label>
              <Input value={limit} onChange={(e) => setLimit(e.target.value)} className="h-8 text-xs" />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button disabled={!canRun || preview.isPending} onClick={run}>
              {preview.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Play className="mr-2 h-4 w-4" />
              )}
              Run
            </Button>
            {!canRun && (
              <p className="text-xs text-muted-foreground">Pick at least one dimension or metric.</p>
            )}
          </div>
        </CardContent>
      </Card>

      {refusal && (
        <div className="flex items-start gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div className="space-y-1">
            <p className="font-medium text-destructive">{REFUSAL_TITLES[refusal.code] ?? "The query was refused"}</p>
            <p className="text-xs text-muted-foreground">{refusal.message}</p>
            <p className="text-[11px] text-muted-foreground">{refusal.code}</p>
          </div>
        </div>
      )}

      {result && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle className="text-base">Result</CardTitle>
              <CardDescription>
                {result.rowCount} row{result.rowCount === 1 ? "" : "s"} · {result.elapsedMs}ms
                {result.fromCache && " · from cache"}
                {result.truncated && " · truncated"}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {result.sql && (
                <Button variant="outline" size="sm" onClick={() => setShowSql((prev) => !prev)}>
                  {showSql ? "Hide" : "Show"} the statement
                </Button>
              )}
              {ranQuery && (
                <Button size="sm" onClick={() => setSaving(true)}>
                  <LayoutDashboard className="mr-2 h-4 w-4" />
                  Save as panel
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {showSql && result.sql && (
              <pre className="overflow-x-auto rounded-md border border-border bg-muted/30 p-3 text-[11px]">
                {result.sql}
              </pre>
            )}
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {result.fields.map((field) => (
                      <TableHead key={field.key}>
                        <div className="flex items-center gap-2">
                          {field.label}
                          <Badge variant="outline" className="text-[11px]">
                            {field.agg ?? field.semanticType}
                          </Badge>
                        </div>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.rows.map((row, index) => (
                    <TableRow key={index}>
                      {result.fields.map((field) => (
                        <TableCell key={field.key} className="max-w-56 truncate text-xs">
                          {formatCell(row[field.key])}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {result && ranQuery && (
        <SaveAsPanelDialog
          open={saving}
          onOpenChange={setSaving}
          query={ranQuery}
          result={result}
          fields={byKey}
          datasetLabel={datasetQuery.data?.label}
        />
      )}
    </div>
  );
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
