"use client";

// PLAN_12 D2 — the panel's query model (the D0 seam).
//
// This is the difference between "a chart is two column names" and a chart that
// asks a question. With it off, the panel charts whatever the dataset's own
// query returned. With it on, the panel names dimensions and metrics from the
// semantic layer and the SERVER groups, orders and limits — which is also what
// makes a KPI a single figure and a table pageable.

import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSemanticFields } from "@/hooks/api/useAnalytics";
import { cn } from "@/lib/utils";
import type {
  GranularityName,
  SemanticAggName,
  VizQueryModel,
} from "@/lib/api/endpoints/visualizations";
import type { SemanticField } from "@/lib/api/endpoints/analytics";

const GRANULARITIES: GranularityName[] = ["hour", "day", "week", "month", "quarter", "year"];
const AGGS: SemanticAggName[] = ["sum", "count", "count_distinct", "avg", "min", "max", "median"];
const DATE_TYPES = new Set(["date", "datetime"]);

export interface PanelQueryEditorProps {
  datasetId: string;
  value: VizQueryModel | null;
  onChange: (next: VizQueryModel | null) => void;
}

export function PanelQueryEditor({ datasetId, value, onChange }: PanelQueryEditorProps) {
  const fieldsQuery = useSemanticFields(datasetId);
  const fields = (fieldsQuery.data?.items ?? []).filter((f) => !f.hidden && !f.sensitive);
  const dimensions = fields.filter((f) => f.kind === "dimension");
  const metrics = fields.filter((f) => f.kind === "metric");

  const model = value ?? null;
  const selectedDimensions = model?.dimensions ?? [];
  const selectedMetrics = model?.metrics ?? [];

  const patch = (next: Partial<VizQueryModel>) => onChange({ ...(model ?? {}), ...next });

  const toggleDimension = (field: SemanticField) => {
    const has = selectedDimensions.some((d) => d.field === field.key);
    patch({
      dimensions: has
        ? selectedDimensions.filter((d) => d.field !== field.key)
        : [
            ...selectedDimensions,
            // A date dimension with no granularity groups by the raw timestamp,
            // which is one bucket per row; month is the answer people mean.
            DATE_TYPES.has(field.semanticType)
              ? { field: field.key, granularity: "month" as GranularityName }
              : { field: field.key },
          ],
    });
  };

  const toggleMetric = (field: SemanticField) => {
    const has = selectedMetrics.some((m) => m.field === field.key);
    patch({
      metrics: has
        ? selectedMetrics.filter((m) => m.field !== field.key)
        : [...selectedMetrics, { field: field.key, agg: (field.agg ?? "sum") as SemanticAggName }],
    });
  };

  const orderKey = model?.orderBy?.[0]?.key ?? "";
  const orderDirection = model?.orderBy?.[0]?.direction ?? "desc";
  const selectableKeys = [
    ...selectedDimensions.map((d) => ({ key: d.alias ?? d.field, label: d.alias ?? d.field })),
    ...selectedMetrics.map((m) => ({ key: m.alias ?? m.field, label: m.alias ?? m.field })),
  ];

  const enabled = model !== null;

  return (
    <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <Label className="text-xs font-medium text-foreground">Aggregate in the database</Label>
          <p className="mt-0.5 text-[11px] text-fg-subtle">
            {enabled
              ? "The server groups and orders these fields before anything is drawn."
              : "Off — the panel charts the dataset's own result as it comes back."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange(enabled ? null : { dimensions: [], metrics: [] })}
          className={cn(
            "shrink-0 cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
            enabled ? "border-border-strong bg-elev-3 text-foreground" : "border-border text-fg-subtle hover:text-foreground",
          )}
        >
          {enabled ? "On" : "Off"}
        </button>
      </div>

      {enabled && (
        <>
          {fields.length === 0 && !fieldsQuery.isLoading && (
            <p className="text-[11px] text-fg-subtle">
              This dataset has no fields yet — define them under Datasets → Semantic layer, or derive them from
              a run.
            </p>
          )}

          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Group by</Label>
            <div className="flex flex-wrap gap-1.5">
              {dimensions.map((field) => {
                const chosen = selectedDimensions.find((d) => d.field === field.key);
                return (
                  <button
                    key={field.key}
                    type="button"
                    onClick={() => toggleDimension(field)}
                    className={cn(
                      "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
                      chosen
                        ? "border-border-strong bg-elev-3 text-foreground"
                        : "border-border text-fg-subtle hover:text-foreground",
                    )}
                  >
                    {field.label}
                  </button>
                );
              })}
            </div>
            {selectedDimensions
              .filter((d) => DATE_TYPES.has(fields.find((f) => f.key === d.field)?.semanticType ?? ""))
              .map((dimension) => (
                <div key={dimension.field} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 truncate text-[11px] text-fg-subtle">
                    {dimension.field}
                  </span>
                  <Select
                    value={dimension.granularity ?? "month"}
                    onValueChange={(v) =>
                      patch({
                        dimensions: selectedDimensions.map((d) =>
                          d.field === dimension.field
                            ? { ...d, granularity: (v ?? "month") as GranularityName }
                            : d,
                        ),
                      })
                    }
                  >
                    <SelectTrigger className="h-7 flex-1 text-[11px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GRANULARITIES.map((g) => (
                        <SelectItem key={g} value={g}>
                          per {g}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
          </div>

          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Measure</Label>
            <div className="flex flex-wrap gap-1.5">
              {metrics.map((field) => {
                const chosen = selectedMetrics.find((m) => m.field === field.key);
                return (
                  <button
                    key={field.key}
                    type="button"
                    onClick={() => toggleMetric(field)}
                    className={cn(
                      "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
                      chosen
                        ? "border-border-strong bg-elev-3 text-foreground"
                        : "border-border text-fg-subtle hover:text-foreground",
                    )}
                  >
                    {field.label}
                  </button>
                );
              })}
            </div>
            {selectedMetrics.map((metric) => (
              <div key={metric.field} className="flex items-center gap-2">
                <span className="w-24 shrink-0 truncate text-[11px] text-fg-subtle">
                  {metric.field}
                </span>
                <Select
                  value={metric.agg ?? "sum"}
                  onValueChange={(v) =>
                    patch({
                      metrics: selectedMetrics.map((m) =>
                        m.field === metric.field ? { ...m, agg: (v ?? "sum") as SemanticAggName } : m,
                      ),
                    })
                  }
                >
                  <SelectTrigger className="h-7 flex-1 text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AGGS.map((agg) => (
                      <SelectItem key={agg} value={agg}>
                        {agg.replace("_", " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">Sort by</Label>
              <Select
                value={orderKey || null}
                onValueChange={(v) =>
                  patch({ orderBy: v ? [{ key: v, direction: orderDirection }] : [] })
                }
              >
                <SelectTrigger className="h-7 w-full text-[11px]">
                  <SelectValue placeholder="Source order" />
                </SelectTrigger>
                <SelectContent>
                  {selectableKeys.map((item) => (
                    <SelectItem key={item.key} value={item.key}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">Direction</Label>
              <Select
                value={orderDirection}
                onValueChange={(v) =>
                  orderKey
                    ? patch({ orderBy: [{ key: orderKey, direction: (v ?? "desc") as "asc" | "desc" }] })
                    : undefined
                }
              >
                <SelectTrigger className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="desc">Highest first</SelectItem>
                  <SelectItem value="asc">Lowest first</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Row limit</Label>
            <Input
              value={model?.limit ?? ""}
              placeholder="500"
              onChange={(e) => {
                const n = Number(e.target.value);
                patch({ limit: e.target.value === "" ? undefined : Number.isFinite(n) ? n : undefined });
              }}
              className="h-7 text-[11px]"
            />
          </div>
        </>
      )}
    </div>
  );
}
