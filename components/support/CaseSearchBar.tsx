"use client";

// PLAN_10 — one search + filter + sort control for every case list.
//
// It is the same `<FilterBar />` the SQL / Mongo / ES Discover pages use, driven
// by the same `useQueryFilters()` state, so a support agent gets column · operator
// · value rows and multi-column sort without support inventing a fourth filter
// model. The neutral conditions are handed to the server verbatim (JSON in the
// `filters` param) and compiled there against an allow-list of columns.
//
// The two identifiers people actually arrive with — "which application produced
// this" and "which end user is complaining" — get first-class inputs rather than
// being buried as a generic row, because they are how a case gets found at all.

import { useEffect, useMemo, useState } from "react";
import { Search, User, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FilterBar } from "@/components/query/FilterBar";
import { useQueryFilters } from "@/hooks/useQueryFilters";
import type { FieldDef } from "@/lib/query-filter";
import { usableFilters, usableSorts } from "@/lib/query-filter";
import { useApplications } from "@/hooks/api/useApplications";
import type { CaseListFilters } from "@/lib/api/endpoints/support";
import { CASE_SORT_COLUMNS } from "@/lib/api/endpoints/support";

const ANY = "__any__";

/**
 * Column list offered in the pickers. Mirrors the server's allow-list in
 * `support/case-filters.ts` — a name that is not there is a 400, so the two lists
 * are kept in step deliberately rather than derived from a response.
 */
export const CASE_FILTER_FIELDS: FieldDef[] = [
  { name: "number", type: "number" },
  { name: "title", type: "string" },
  { name: "description", type: "string" },
  { name: "type", type: "string" },
  { name: "status", type: "string" },
  { name: "priority", type: "string" },
  { name: "severity", type: "string" },
  { name: "channel", type: "string" },
  { name: "customerId", type: "string" },
  { name: "contactId", type: "string" },
  { name: "applicationId", type: "string" },
  { name: "serviceId", type: "string" },
  { name: "assigneeId", type: "string" },
  { name: "slaPolicyId", type: "string" },
  { name: "createdBy", type: "string" },
  { name: "resolutionSummary", type: "string" },
  { name: "firstResponseDueAt", type: "date" },
  { name: "resolutionDueAt", type: "date" },
  { name: "firstResponseAt", type: "date" },
  { name: "resolvedAt", type: "date" },
  { name: "closedAt", type: "date" },
  { name: "createdAt", type: "date" },
  { name: "updatedAt", type: "date" },
];

const SORT_LABEL: Record<string, string> = {
  createdAt: "Newest",
  updatedAt: "Last updated",
  number: "Case number",
  title: "Title",
  type: "Type",
  status: "Status",
  priority: "Priority",
  severity: "Severity",
  channel: "Channel",
  firstResponseDueAt: "First response due",
  resolutionDueAt: "Resolution due",
  firstResponseAt: "First response",
  resolvedAt: "Resolved",
  closedAt: "Closed",
};

export interface CaseQueryState {
  /** ready to spread into `useSupportCases()` */
  params: CaseListFilters;
  activeCount: number;
  clear: () => void;
}

/**
 * Owns the search text, the two identifier boxes and the FilterBar state, and
 * derives the query params. The bar itself renders through <CaseSearchBar />;
 * splitting them lets a page put the table and the controls wherever it likes
 * while there is still exactly one source of truth.
 */
export function useCaseQuery(base?: CaseListFilters) {
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [applicationId, setApplicationId] = useState(ANY);
  const [reporterUserId, setReporterUserId] = useState("");
  const [debouncedUser, setDebouncedUser] = useState("");
  const [sort, setSort] = useState<string>(ANY);
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  // typing must not fire a request per keystroke — the list is a server search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedUser(reporterUserId.trim()), 300);
    return () => clearTimeout(t);
  }, [reporterUserId]);

  const control = useQueryFilters({ fields: CASE_FILTER_FIELDS });
  const { applied, appliedSorts } = control;

  const params = useMemo<CaseListFilters>(() => {
    const filters = usableFilters(applied).map((f) => ({
      column: f.column,
      op: f.op,
      value: f.value,
    }));
    // the FilterBar's own sort rows win over the quick Sort select — they are the
    // more specific statement, and the server takes one key
    const barSort = usableSorts(appliedSorts)[0];
    const effectiveSort = barSort ? barSort.column : sort === ANY ? undefined : sort;
    const effectiveOrder = barSort ? barSort.dir : order;
    return {
      ...base,
      q: debouncedQ || undefined,
      applicationId: applicationId === ANY ? base?.applicationId : applicationId,
      reporterUserId: debouncedUser || undefined,
      filters: filters.length ? JSON.stringify(filters) : undefined,
      sort: effectiveSort,
      order: effectiveSort ? effectiveOrder : undefined,
    };
  }, [base, debouncedQ, applicationId, debouncedUser, applied, appliedSorts, sort, order]);

  const activeCount =
    (debouncedQ ? 1 : 0) +
    (applicationId === ANY ? 0 : 1) +
    (debouncedUser ? 1 : 0) +
    control.activeCount +
    (sort === ANY ? 0 : 1);

  const clear = () => {
    setQ("");
    setApplicationId(ANY);
    setReporterUserId("");
    setSort(ANY);
    setOrder("desc");
    control.clear();
  };

  return {
    params,
    activeCount,
    clear,
    // wiring for the bar
    control,
    q,
    setQ,
    applicationId,
    setApplicationId,
    reporterUserId,
    setReporterUserId,
    sort,
    setSort,
    order,
    setOrder,
  };
}

export type CaseQuery = ReturnType<typeof useCaseQuery>;

export function CaseSearchBar({
  query,
  children,
}: {
  query: CaseQuery;
  /** page-specific controls (status / priority selects) rendered on the same row */
  children?: React.ReactNode;
}) {
  const apps = useApplications({ limit: 200 });
  const {
    control,
    q,
    setQ,
    applicationId,
    setApplicationId,
    reporterUserId,
    setReporterUserId,
    sort,
    setSort,
    order,
    setOrder,
    activeCount,
    clear,
  } = query;
  // the FilterBar's sort rows take precedence server-side, so say so here too
  const barSorts = usableSorts(control.appliedSorts).length > 0;

  return (
    <div className="surface-highlight rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
          <Input
            className="h-8 pl-8 text-[13px]"
            placeholder="Search title, description or SUP-number…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>

        {children}

        <Select value={applicationId} onValueChange={(v) => setApplicationId(v ?? ANY)}>
          <SelectTrigger className="h-8 w-48 text-xs">
            <SelectValue placeholder="Application" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>All applications</SelectItem>
            {(apps.data?.items ?? []).map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="relative w-52">
          <User className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
          <Input
            className="h-8 pl-8 text-[13px]"
            placeholder="Reporter user id"
            value={reporterUserId}
            onChange={(e) => setReporterUserId(e.target.value)}
          />
        </div>

        <Select value={sort} onValueChange={(v) => setSort(v ?? ANY)} disabled={barSorts}>
          <SelectTrigger className="h-8 w-44 text-xs">
            <SelectValue placeholder="Sort by" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Newest first</SelectItem>
            {CASE_SORT_COLUMNS.map((c) => (
              <SelectItem key={c} value={c}>
                {SORT_LABEL[c] ?? c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="sm"
          className="h-8"
          disabled={barSorts || sort === ANY}
          onClick={() => setOrder(order === "asc" ? "desc" : "asc")}
        >
          {order === "asc" ? "Ascending" : "Descending"}
        </Button>

        {activeCount > 0 && (
          <Button variant="ghost" size="sm" className="h-8" onClick={clear}>
            <X className="mr-1 size-3.5" />
            Clear
            <Badge variant="secondary" className="ml-1.5">
              {activeCount}
            </Badge>
          </Button>
        )}
      </div>

      {/* the shipped Discover filter + sort bar, unchanged */}
      <FilterBar
        control={control}
        fields={CASE_FILTER_FIELDS}
        className="rounded-b-lg border-b-0 border-t border-border"
        emptyText="No column filters — add one to narrow the list"
      />
    </div>
  );
}
