"use client";

// PLAN_10 Phase 1 — the case list with filters, shared by /support/cases and (DATADOG_IMPLT_2
// O4) /incidents. An incident IS a support case of type `incident`, so the incidents screen
// is this list with the type pinned and one extra column — never a second case list.
import Link from "next/link";
import { useMemo, useState } from "react";
import { LifeBuoy, Plus, RefreshCw, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import {
  Eyebrow,
  FilterChips,
  KpiRow,
  KpiTile,
  Meta,
  StatusDot,
  StatusPill,
} from "@/components/ops";
import { useSupportCases } from "@/hooks/api/useSupport";
import {
  CaseFormSheet,
  PRIORITY_TONE,
  SLA_TONE,
  SLA_WORD,
  STATUS_LABEL,
  STATUS_TONE,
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
import { CaseBoard, CaseCalendar, CaseViewSwitcher, useCaseView } from "@/components/support/CaseViews";

const CLOSED_STATUSES: CaseStatus[] = ["resolved", "closed", "cancelled"];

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
  eyebrow,
  fixedType,
  showAlertColumn = false,
  emptyTitle = "No cases",
  emptyText = "No cases match the current filters.",
  newLabel = "New case",
}: {
  title: string;
  description: string;
  /** small group heading above the title; defaults to "support · <title>" */
  eyebrow?: string;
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
  const [view, setView] = useCaseView();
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
  const items = useMemo(() => cases.data?.items ?? [], [cases.data]);

  // tallies over the rows this view loaded — the numbers the page exists for
  const tally = useMemo(() => {
    let open = 0;
    let p1 = 0;
    let breached = 0;
    let atRisk = 0;
    let unassigned = 0;
    for (const c of items) {
      const isOpen = !CLOSED_STATUSES.includes(c.status);
      if (isOpen) open++;
      if (isOpen && c.priority === "P1") p1++;
      const sla = worstSla(c);
      if (sla === "breached") breached++;
      else if (sla === "at_risk") atRisk++;
      if (isOpen && !c.assigneeId) unassigned++;
    }
    return { open, p1, breached, atRisk, unassigned };
  }, [items]);
  const loading = cases.isLoading;
  // a pinned status filter leaves one column; otherwise every status gets one
  const boardStatuses = useMemo<CaseStatus[]>(
    () => (status === ANY ? CASE_STATUSES : [status as CaseStatus]),
    [status],
  );
  const noun = fixedType === "incident" ? "incidents" : "cases";

  return (
    <div className="space-y-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>{eyebrow ?? `support · ${title.toLowerCase()}`}</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void cases.refetch()}>
            <RefreshCw className={`size-3.5 ${cases.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {/* the one brand CTA on this screen */}
          <Button size="sm" className="cta" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            {newLabel}
          </Button>
        </div>
      </div>

      <KpiRow>
        <KpiTile
          label={`Open ${noun}`}
          status={tally.open > 0 ? "info" : "ok"}
          value={loading ? "…" : tally.open}
          unit={loading ? undefined : `/ ${items.length}`}
          hint="in this view"
        />
        <KpiTile
          label="Open P1"
          status={tally.p1 > 0 ? "error" : "neutral"}
          value={loading ? "…" : tally.p1}
          hint={tally.p1 > 0 ? "highest priority" : "no P1 open"}
        />
        <KpiTile
          label="SLA breached"
          status={tally.breached > 0 ? "error" : tally.atRisk > 0 ? "warn" : "ok"}
          value={loading ? "…" : tally.breached}
          hint={tally.atRisk > 0 ? `${tally.atRisk} at risk` : "none at risk"}
        />
        <KpiTile
          label="Unassigned"
          status={tally.unassigned > 0 ? "warn" : "neutral"}
          value={loading ? "…" : tally.unassigned}
          hint={tally.unassigned > 0 ? "open with no owner" : "every open one has an owner"}
        />
      </KpiRow>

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

      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between gap-3 px-3 pt-3 text-[13px] sm:px-4">
          <span className="flex items-center gap-2 font-medium text-foreground">
            {fixedType === "incident" ? (
              <Siren className="size-4 text-fg-subtle" />
            ) : (
              <LifeBuoy className="size-4 text-fg-subtle" />
            )}
            {title}
          </span>
          <div className="flex items-center gap-3">
            {view !== "calendar" && (
              <Meta
                className="hidden sm:block"
                parts={[loading ? null : `${items.length} ${noun}`, view === "board" ? "by status" : "newest first"]}
              />
            )}
            <CaseViewSwitcher value={view} onChange={setView} />
          </div>
        </div>
        <FilterChips<string>
          className="mt-2 flex-wrap"
          value={priority}
          onChange={setPriority}
          options={[
            { value: ANY, label: "All priorities" },
            ...CASE_PRIORITIES.map((p) => ({ value: p, label: p })),
          ]}
        />
        {view === "calendar" ? (
          <div className="mt-2 border-t border-border">
            <CaseCalendar params={query.params} />
          </div>
        ) : (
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
          {view === "board" ? (
            <CaseBoard
              items={items}
              statuses={boardStatuses}
              names={names}
              footnote={
                cases.data?.nextCursor || cases.data?.nextOffset != null
                  ? `Showing the ${items.length} newest ${noun} in this view.`
                  : undefined
              }
            />
          ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">case</TableHead>
                  {!fixedType && <TableHead>type</TableHead>}
                  {showAlertColumn && <TableHead>from alert</TableHead>}
                  <TableHead>status</TableHead>
                  <TableHead>priority</TableHead>
                  <TableHead>sla</TableHead>
                  <TableHead>assignee</TableHead>
                  <TableHead className="pr-4 text-right">opened</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((c) => {
                  const origin = showAlertColumn ? alertOrigin(c) : null;
                  const sla = worstSla(c);
                  const tone = STATUS_TONE[c.status] ?? "neutral";
                  return (
                    <TableRow key={c.id}>
                      <TableCell className="pl-4">
                        <Link href={`/support/cases/${c.id}`} className="group block min-w-0">
                          <div className="flex items-center gap-2.5">
                            <StatusDot status={tone} />
                            <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">{c.key}</span>
                            <span className="truncate text-[13px] text-foreground transition-colors group-hover:text-primary">
                              {c.title}
                            </span>
                          </div>
                        </Link>
                      </TableCell>
                      {!fixedType && (
                        <TableCell className="text-xs text-muted-foreground">{TYPE_LABEL[c.type]}</TableCell>
                      )}
                      {showAlertColumn && (
                        <TableCell className="text-xs text-muted-foreground">
                          {origin ? (
                            <Link href="/alerts" className="hover:text-primary" title={origin.ruleId}>
                              {origin.ruleName}
                            </Link>
                          ) : (
                            <span className="text-fg-subtle">—</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell>
                        <StatusPill status={tone} className="min-w-[74px] justify-center">
                          {(STATUS_LABEL[c.status] ?? c.status).toLowerCase()}
                        </StatusPill>
                      </TableCell>
                      <TableCell>
                        <StatusPill status={PRIORITY_TONE[c.priority] ?? "neutral"} className="w-9 justify-center">
                          {c.priority}
                        </StatusPill>
                      </TableCell>
                      <TableCell>
                        {sla === "none" ? (
                          <span className="text-[11px] text-fg-subtle">—</span>
                        ) : (
                          <StatusPill status={SLA_TONE[sla]} className="w-[74px] justify-center">
                            {SLA_WORD[sla]}
                          </StatusPill>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {c.assigneeId ? (names.get(c.assigneeId) ?? "—") : <span className="text-fg-subtle">—</span>}
                      </TableCell>
                      <TableCell className="pr-4 text-right tabular-nums text-[11px] text-fg-subtle">
                        {timeAgo(c.createdAt)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          )}
        </QueryState>
        )}
      </div>

      <CaseFormSheet open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
