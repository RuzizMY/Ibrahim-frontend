"use client";

// PLAN_10 Phase 1 — the case list with filters, shared by /support/cases and (DATADOG_IMPLT_2
// O4) /incidents. An incident IS a support case of type `incident`, so the incidents screen
// is this list with the type pinned and one extra column — never a second case list.
import Link from "next/link";
import { useMemo, useState } from "react";
import { LifeBuoy, Plus, RefreshCw, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { QueryState } from "@/components/api/QueryState";
import { useSupportCases } from "@/hooks/api/useSupport";
import {
  CaseFormSheet,
  CaseStatusBadge,
  PriorityBadge,
  SlaBadge,
  STATUS_LABEL,
  TYPE_LABEL,
  timeAgo,
  useMemberNames,
  worstSla,
} from "@/components/support/shared";
import type {
  CaseListFilters,
  CasePriority,
  CaseSeverity,
  CaseStatus,
  CaseType,
  SupportCase,
} from "@/lib/api/endpoints/support";
import {
  CASE_PRIORITIES,
  CASE_SEVERITIES,
  CASE_STATUSES,
  CASE_TYPES,
} from "@/lib/api/endpoints/support";
import { CaseSearchBar, useCaseQuery } from "@/components/support/CaseSearchBar";

const ANY = "__any__";

/** The alert rule an incident came from, when an alert rule opened it (O4). */
function alertOrigin(c: SupportCase): { ruleId: string; ruleName: string } | null {
  if (c.channel !== "alert") return null;
  const alert = (c.metadata as { alert?: { ruleId?: unknown; ruleName?: unknown } }).alert;
  if (!alert || typeof alert.ruleId !== "string") return null;
  return { ruleId: alert.ruleId, ruleName: typeof alert.ruleName === "string" ? alert.ruleName : "alert rule" };
}

export function CaseListView({
  title,
  description,
  fixedType,
  showAlertColumn = false,
  emptyTitle = "No cases",
  emptyText = "No cases match the current filters.",
  newLabel = "New case",
}: {
  title: string;
  description: string;
  /** pins the type filter and hides its select */
  fixedType?: CaseType;
  /** O4 — a "From alert" column naming the rule that opened the case */
  showAlertColumn?: boolean;
  emptyTitle?: string;
  emptyText?: string;
  newLabel?: string;
}) {
  const [status, setStatus] = useState(ANY);
  const [priority, setPriority] = useState(ANY);
  const [type, setType] = useState(ANY);
  const [severity, setSeverity] = useState(ANY);
  const [createOpen, setCreateOpen] = useState(false);
  const names = useMemberNames();

  // the enum selects are this view's own; search, application, reporter, the
  // column filters and the sort all live in the shared control
  const base = useMemo<CaseListFilters>(
    () => ({
      status: status === ANY ? undefined : (status as CaseStatus),
      priority: priority === ANY ? undefined : (priority as CasePriority),
      type: fixedType ?? (type === ANY ? undefined : (type as CaseType)),
      severity: severity === ANY ? undefined : (severity as CaseSeverity),
      limit: 100,
    }),
    [status, priority, type, severity, fixedType],
  );
  const query = useCaseQuery(base);

  const cases = useSupportCases(query.params);
  const items = cases.data?.items ?? [];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void cases.refetch()}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${cases.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            {newLabel}
          </Button>
        </div>
      </div>

      <CaseSearchBar query={query}>
        <Select value={status} onValueChange={(v) => setStatus(v ?? ANY)}>
          <SelectTrigger className="h-9 w-44">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>All statuses</SelectItem>
            {CASE_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={priority} onValueChange={(v) => setPriority(v ?? ANY)}>
          <SelectTrigger className="h-9 w-36">
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>All priorities</SelectItem>
            {CASE_PRIORITIES.map((p) => (
              <SelectItem key={p} value={p}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!fixedType && (
          <Select value={type} onValueChange={(v) => setType(v ?? ANY)}>
            <SelectTrigger className="h-9 w-44">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>All types</SelectItem>
              {CASE_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {TYPE_LABEL[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select value={severity} onValueChange={(v) => setSeverity(v ?? ANY)}>
          <SelectTrigger className="h-9 w-40">
            <SelectValue placeholder="Severity" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>All severities</SelectItem>
            {CASE_SEVERITIES.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CaseSearchBar>

      <Card>
        <CardContent className="pt-6">
          <QueryState
            isLoading={cases.isLoading}
            isError={cases.isError}
            error={cases.error}
            isEmpty={items.length === 0}
            emptyIcon={fixedType === "incident" ? Siren : LifeBuoy}
            emptyTitle={emptyTitle}
            emptyText={emptyText}
            onRetry={() => cases.refetch()}
          >
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Case</TableHead>
                    {!fixedType && <TableHead>Type</TableHead>}
                    {showAlertColumn && <TableHead>From alert</TableHead>}
                    <TableHead>Status</TableHead>
                    <TableHead>Priority</TableHead>
                    <TableHead>SLA</TableHead>
                    <TableHead>Assignee</TableHead>
                    <TableHead className="text-right">Opened</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((c) => {
                    const origin = showAlertColumn ? alertOrigin(c) : null;
                    return (
                      <TableRow key={c.id}>
                        <TableCell>
                          <Link href={`/support/cases/${c.id}`} className="block min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-muted-foreground">{c.key}</span>
                              <span className="truncate text-sm font-medium hover:text-primary">{c.title}</span>
                            </div>
                          </Link>
                        </TableCell>
                        {!fixedType && (
                          <TableCell className="text-sm text-muted-foreground">{TYPE_LABEL[c.type]}</TableCell>
                        )}
                        {showAlertColumn && (
                          <TableCell className="text-sm text-muted-foreground">
                            {origin ? (
                              <Link href="/alerts" className="hover:text-primary" title={origin.ruleId}>
                                {origin.ruleName}
                              </Link>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                        )}
                        <TableCell>
                          <CaseStatusBadge status={c.status} />
                        </TableCell>
                        <TableCell>
                          <PriorityBadge priority={c.priority} />
                        </TableCell>
                        <TableCell>
                          <SlaBadge state={worstSla(c)} />
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {c.assigneeId ? (names.get(c.assigneeId) ?? "—") : "—"}
                        </TableCell>
                        <TableCell className="text-right text-sm text-muted-foreground">
                          {timeAgo(c.createdAt)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </QueryState>
        </CardContent>
      </Card>

      <CaseFormSheet open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
