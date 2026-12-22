"use client";

// PLAN_12 D3 §12 — the filter bar.
//
// One control per stored filter. The options are not typed by anyone: a list
// control asks the server for the field's distinct values and a range control
// asks for its bounds, both through the planner, so a filter over "branch" is
// still right the week a branch opens. The bar sends `{ filterId: value }` and
// the server does the rest — this component never names a column.

import { useQuery } from "@tanstack/react-query";
import { Filter, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { queryKeys } from "@/hooks/api/queryKeys";
import { cn } from "@/lib/utils";
import { useDashboardInteraction } from "./DashboardInteraction";
import type { DashboardFilter, FilterOptions, FilterValue } from "@/lib/api/endpoints/dashboards";

const ALL = "__all__";

/** PLAN_12 D4 — an embed has no session, so it injects its own token-signed loader. */
export type FilterOptionsLoader = (filterId: string) => Promise<FilterOptions>;

function useFilterOptions(
  dashboardId: string,
  filter: DashboardFilter,
  enabled: boolean,
  load?: FilterOptionsLoader,
) {
  return useQuery({
    queryKey: queryKeys.dashboardFilterValues(dashboardId, filter.id),
    queryFn: () => (load ? load(filter.id) : api.dashboards.filterValues(dashboardId, filter.id)),
    enabled,
    staleTime: 60_000,
  });
}

const asArray = (value: FilterValue | undefined): Array<string | number> =>
  Array.isArray(value) ? value : value === undefined || value === null || value === "" ? [] : [value as string];

const asRange = (value: FilterValue | undefined): { from?: string | number; to?: string | number } =>
  value && typeof value === "object" && !Array.isArray(value) ? value : {};

function FilterControl({
  dashboardId,
  filter,
  value,
  locked,
  loadOptions,
  onChange,
}: {
  dashboardId: string;
  filter: DashboardFilter;
  value: FilterValue | undefined;
  /** PLAN_12 D4 — pinned by an embed; shown, and not changeable */
  locked?: boolean;
  loadOptions?: FilterOptionsLoader;
  onChange: (next: FilterValue) => void;
}) {
  const listKind = ["dropdown", "radio", "multi_select", "checkbox"].includes(filter.kind);
  const rangeKind = ["number_range", "slider", "date_range"].includes(filter.kind);
  // A pinned filter's options are refused by the embed door, so do not ask:
  // the value is fixed and the list would only describe rows kept out of view.
  const options = useFilterOptions(dashboardId, filter, (listKind || rangeKind) && !locked, loadOptions);

  if (locked) {
    return (
      <span className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-elev-2 px-2 tabular-nums text-xs text-muted-foreground">
        <Lock className="size-3 text-fg-subtle" />
        {value === undefined || value === null
          ? "pinned"
          : Array.isArray(value)
            ? value.join(", ")
            : typeof value === "object"
              ? [value.from, value.to].filter(Boolean).join(" → ")
              : String(value)}
      </span>
    );
  }

  if (filter.kind === "search") {
    return (
      <Input
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`Search ${filter.label.toLowerCase()}`}
        className="h-8 w-44 text-xs"
      />
    );
  }

  if (rangeKind) {
    const range = asRange(value);
    const isDate = filter.kind === "date_range";
    const bounds = options.data;
    return (
      <div className="flex items-center gap-1">
        <Input
          type={isDate ? "date" : "number"}
          value={String(range.from ?? "")}
          placeholder={bounds?.min !== undefined ? String(bounds.min).slice(0, 10) : "from"}
          onChange={(e) => onChange({ ...range, from: e.target.value || undefined })}
          className="h-8 w-28 text-xs"
        />
        <span className="text-xs text-fg-subtle">→</span>
        <Input
          type={isDate ? "date" : "number"}
          value={String(range.to ?? "")}
          placeholder={bounds?.max !== undefined ? String(bounds.max).slice(0, 10) : "to"}
          onChange={(e) => onChange({ ...range, to: e.target.value || undefined })}
          className="h-8 w-28 text-xs"
        />
      </div>
    );
  }

  const values = options.data?.values ?? filter.values ?? [];

  if (filter.kind === "multi_select" || filter.kind === "checkbox") {
    const selected = asArray(value);
    return (
      <div className="flex max-w-md flex-wrap gap-1">
        {values.length === 0 && (
          <span className="text-[11px] text-fg-subtle">
            {options.isLoading ? "loading…" : "no values"}
          </span>
        )}
        {values.map((option) => {
          const on = selected.includes(option);
          return (
            <button
              key={String(option)}
              type="button"
              onClick={() =>
                onChange(on ? selected.filter((v) => v !== option) : [...selected, option])
              }
              className={cn(
                "cursor-pointer rounded-md px-2 py-1 tabular-nums text-xs transition-colors duration-200",
                on ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
              )}
            >
              {String(option)}
            </button>
          );
        })}
      </div>
    );
  }

  // dropdown / radio — one value, with an "All" entry unless the filter is required
  const current = value === undefined || value === null || value === "" ? ALL : String(value);
  return (
    <Select value={current} onValueChange={(v) => onChange(v === ALL || v === null ? null : v)}>
      <SelectTrigger className="h-8 w-44 text-xs">
        <SelectValue placeholder={options.isLoading ? "loading…" : "All"} />
      </SelectTrigger>
      <SelectContent>
        {!filter.required && <SelectItem value={ALL}>All</SelectItem>}
        {values.map((option) => (
          <SelectItem key={String(option)} value={String(option)}>
            {String(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function DashboardFilterBar({
  dashboardId,
  filters,
  pageId,
  lockedIds = [],
  loadOptions,
}: {
  dashboardId: string;
  filters: DashboardFilter[];
  pageId: string;
  /** PLAN_12 D4 — ids the embed pinned; the server applies them either way */
  lockedIds?: string[];
  loadOptions?: FilterOptionsLoader;
}) {
  const { filterValues, setFilterValue, resetFilters, crossFilters, removeCrossFilter, clearCrossFilters } =
    useDashboardInteraction();

  // A page-scoped filter belongs on its own page; showing it elsewhere would be
  // a control that does nothing where it is standing.
  const visible = filters.filter(
    (filter) => filter.scope.type !== "page" || filter.scope.pageId === pageId,
  );

  if (visible.length === 0 && crossFilters.length === 0) return null;

  return (
    <div className="surface-highlight flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card px-3 py-2.5 sm:px-4">
      {visible.length > 0 && <Filter className="mb-2 size-4 shrink-0 text-fg-subtle" />}
      {visible.map((filter) => (
        <div key={filter.id} className="space-y-1">
          <Label className="text-[11px] font-normal text-fg-subtle">
            {filter.label}
            {filter.scope.type === "panels" && (
              <span className="ml-1 tabular-nums text-fg-subtle/80">· {filter.scope.panelIds.length} panels</span>
            )}
          </Label>
          <FilterControl
            dashboardId={dashboardId}
            filter={filter}
            value={filterValues[filter.id]}
            locked={lockedIds.includes(filter.id)}
            loadOptions={loadOptions}
            onChange={(next) => setFilterValue(filter.id, next)}
          />
        </div>
      ))}

      {crossFilters.length > 0 && (
        <div className="space-y-1">
          <Label className="text-[11px] font-normal text-fg-subtle">From a click</Label>
          <div className="flex flex-wrap items-center gap-1">
            {crossFilters.map((cf, index) => (
              <button
                key={`${cf.sourcePanelId}-${cf.field}-${index}`}
                type="button"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-elev-2 px-2.5 py-0.5 tabular-nums text-[11px] text-muted-foreground transition-colors duration-200 hover:border-border-strong hover:text-foreground"
                onClick={() => removeCrossFilter(index)}
              >
                {cf.label}
                <X className="size-3 text-fg-subtle" />
              </button>
            ))}
            <Button variant="ghost" size="sm" className="h-6 text-[11px]" onClick={clearCrossFilters}>
              Clear
            </Button>
          </div>
        </div>
      )}

      <Button variant="outline" size="sm" className="ml-auto h-8 text-xs" onClick={resetFilters}>
        Reset
      </Button>
    </div>
  );
}
