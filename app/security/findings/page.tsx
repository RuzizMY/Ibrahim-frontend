"use client";

// BURPSUITE Phase 3 — issues (findings) triage: filter, group, decide. A row
// opens the issue beside the list; a selection takes one decision for many.
import { Fragment, Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Layers, LifeBuoy, Loader2, ShieldAlert, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, FilterChips, Frame, PageHeader } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useBulkUpdateSecurityFindings, usePrioritizeSecurityFindings, useSecurityFindings, useSecurityRole, useSecurityTargets } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityCheckCategory, SecurityFindingBrief, SecurityFindingStatus, SecuritySeverity } from "@/lib/api/endpoints/security";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { aiError } from "@/components/security/AiAnalysis";
import { ClustersDialog } from "@/components/security/ClustersDialog";
import { FindingDetail } from "@/components/security/FindingDetail";
import {
  CATEGORY_LABEL,
  EndpointLabel,
  FINDING_STATUSES,
  FINDING_STATUS_LABEL,
  FindingStatusPill,
  SEVERITIES,
  SEVERITY_RANK,
  SeverityPill,
  categoryLabel,
  categoryPlain,
  day,
} from "@/components/security/shared";

type StatusFilter = "all" | SecurityFindingStatus;
type GroupBy = "none" | "target" | "category";

const ANY = "any";

function Findings() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { canWrite } = useSecurityRole();

  // what a link can carry: which target or run to look at, and which finding is open
  const targetId = params.get("target") ?? undefined;
  const runId = params.get("run") ?? undefined;
  const openId = params.get("finding");
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  // a link to one run or one finding should show it whatever its status; the plain page opens on what needs a decision
  const [status, setStatus] = useState<StatusFilter>(runId || openId ? "all" : "open");
  const [severity, setSeverity] = useState<SecuritySeverity | typeof ANY>(ANY);
  const [category, setCategory] = useState<SecurityCheckCategory | typeof ANY>(ANY);
  const [groupBy, setGroupBy] = useState<GroupBy>("none");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [clustering, setClustering] = useState(false);
  // "AI order" is a way of reading the list, chosen by the reader — never the default
  const [aiOrder, setAiOrder] = useState(false);
  const prioritize = usePrioritizeSecurityFindings();

  const targets = useSecurityTargets({ limit: 200 });
  const targetName = useMemo(() => new Map((targets.data?.items ?? []).map((t) => [t.id, t.name])), [targets.data]);

  const { data, isLoading, error } = useSecurityFindings({
    targetId,
    runId,
    ...(status === "all" ? {} : { status }),
    ...(severity === ANY ? {} : { severity }),
    ...(category === ANY ? {} : { category }),
    limit: 200,
  });
  const bulk = useBulkUpdateSecurityFindings();

  // the API pages by time; triage reads by rank — severity, or the AI analyst's order when asked for
  const items = useMemo(() => {
    const bySeverity = (a: SecurityFindingBrief, b: SecurityFindingBrief) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.lastSeenAt.localeCompare(a.lastSeenAt);
    const rows = [...(data?.items ?? [])];
    if (!aiOrder) return rows.sort(bySeverity);
    // ranked findings first, in rank order; what was never ranked follows by severity
    return rows.sort((a, b) => (a.aiPriority?.rank ?? Infinity) - (b.aiPriority?.rank ?? Infinity) || bySeverity(a, b));
  }, [data, aiOrder]);
  const ranked = (data?.items ?? []).some((f) => f.aiPriority);

  const onPrioritize = async () => {
    try {
      const result = await prioritize.mutateAsync(targetId);
      if (result.total === 0) toast.info("There are no unresolved issues to prioritize");
      else {
        toast.success(`Put ${result.ranking.length} of ${result.total} unresolved issue${result.total === 1 ? "" : "s"} in order`);
        setAiOrder(true);
      }
    } catch (err) {
      toast.error(aiError(err, "Could not prioritize the issues"));
    }
  };

  const groups = useMemo((): Array<{ key: string; label: string; items: SecurityFindingBrief[] }> => {
    if (groupBy === "none") return [{ key: "all", label: "", items }];
    const map = new Map<string, SecurityFindingBrief[]>();
    for (const f of items) {
      const key = groupBy === "target" ? f.targetId : f.category;
      map.set(key, [...(map.get(key) ?? []), f]);
    }
    return [...map.entries()].map(([key, rows]) => ({
      key,
      label: groupBy === "target" ? (targetName.get(key) ?? "Unknown app") : categoryLabel(key),
      items: rows,
    }));
  }, [items, groupBy, targetName]);

  // a selection only ever means rows that are on screen
  const chosen = items.filter((f) => selected.has(f.id));
  const allChosen = items.length > 0 && chosen.length === items.length;
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const decide = async (next: SecurityFindingStatus) => {
    try {
      const result = await bulk.mutateAsync({ ids: chosen.map((f) => f.id), status: next });
      if (result.failed > 0) toast.error(`${result.updated} updated, ${result.failed} could not be updated`);
      else toast.success(`${result.updated} issue${result.updated === 1 ? "" : "s"} marked ${FINDING_STATUS_LABEL[next]}`);
      setSelected(new Set());
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not update the issues");
    }
  };

  const columns = canWrite ? 7 : 6;

  return (
    <div className="p-3 sm:p-4 space-y-4">
      <PageHeader
        title="Issues"
        description="What checks have found, one row per issue however many checks have seen it. Open one to see what it means and what to do — a decision made here sticks."
        empty={!isLoading && !error && items.length === 0}
      />

      <Frame crumbs={[slug, "security", "Issues"]} bodyClassName="p-0 space-y-0 sm:p-0">
        <FilterChips
          value={status}
          onChange={(v) => {
            setStatus(v);
            setSelected(new Set());
          }}
          options={[
            { value: "all" as StatusFilter, label: "All" },
            ...FINDING_STATUSES.map((s) => ({ value: s as StatusFilter, label: FINDING_STATUS_LABEL[s][0].toUpperCase() + FINDING_STATUS_LABEL[s].slice(1) })),
          ]}
        />
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 sm:px-4">
          <Select value={severity} onValueChange={(v) => setSeverity((v ?? ANY) as SecuritySeverity | typeof ANY)}>
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue>{(v: string) => (v === ANY ? "Any severity" : v)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any severity</SelectItem>
              {SEVERITIES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={category} onValueChange={(v) => setCategory((v ?? ANY) as SecurityCheckCategory | typeof ANY)}>
            <SelectTrigger className="h-8 w-56 text-xs">
              <SelectValue>{(v: string) => (v === ANY ? "Any kind" : categoryLabel(v))}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any kind</SelectItem>
              {(Object.keys(CATEGORY_LABEL) as SecurityCheckCategory[]).map((c) => (
                <SelectItem key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={targetId ?? ANY} onValueChange={(v) => setParam("target", !v || v === ANY ? null : v)}>
            <SelectTrigger className="h-8 w-56 text-xs">
              <SelectValue>{(v: string) => (v === ANY ? "Any app" : (targetName.get(v) ?? "App"))}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any app</SelectItem>
              {(targets.data?.items ?? []).map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {runId && (
            <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setParam("run", null)}>
              Last seen by check {runId.slice(0, 8)}
              <X className="size-3" />
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setClustering(true)}>
              <Layers className="mr-1.5 size-3.5" />
              Similar issues
            </Button>
            {canWrite && (
              <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onPrioritize} disabled={prioritize.isPending}>
                {prioritize.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Sparkles className="mr-1.5 size-3.5" />}
                {ranked ? "Prioritize again" : "Help me prioritize"}
              </Button>
            )}
            {ranked && (
              <Button variant={aiOrder ? "outline" : "ghost"} size="sm" className="h-8 text-xs" aria-pressed={aiOrder} onClick={() => setAiOrder((v) => !v)}>
                {aiOrder ? "Suggested order" : "Severity order"}
              </Button>
            )}
            <span className="text-[11px] text-fg-subtle">Group by</span>
            <Select value={groupBy} onValueChange={(v) => setGroupBy((v ?? "none") as GroupBy)}>
              <SelectTrigger className="h-8 w-32 text-xs">
                <SelectValue>{(v: string) => (v === "none" ? "Nothing" : v === "target" ? "App" : "Kind")}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Nothing</SelectItem>
                <SelectItem value="target">App</SelectItem>
                <SelectItem value="category">Kind</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {canWrite && chosen.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-elev-2 px-3 py-2 text-xs sm:px-4">
            <span className="tabular-nums text-foreground">{chosen.length} selected</span>
            <span className="text-fg-subtle">Mark as</span>
            {FINDING_STATUSES.map((s) => (
              <Button key={s} variant="outline" size="sm" className="h-7 text-xs" disabled={bulk.isPending} onClick={() => decide(s)}>
                {FINDING_STATUS_LABEL[s]}
              </Button>
            ))}
            {bulk.isPending && <Loader2 className="size-3.5 animate-spin text-fg-subtle" />}
            <Button variant="ghost" size="sm" className="ml-auto h-7 text-xs" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        )}

        {isLoading && <p className="p-4 text-xs text-fg-subtle">Loading…</p>}
        {error && <p className="p-4 text-xs text-error">{isApiError(error) ? error.message : "Could not load issues"}</p>}
        {!isLoading && !error && items.length === 0 && (
          <EmptyState
            icon={<ShieldAlert />}
            title={status === "open" ? "Nothing needs a decision" : "No issues here"}
            description={
              status === "open" ? (
                <>
                  Every issue has been decided. Check a{" "}
                  <Link href="/security/targets" className="underline underline-offset-2">
                    protected app
                  </Link>{" "}
                  again to look for new ones.
                </>
              ) : (
                "Nothing matches these filters."
              )
            }
          />
        )}
        {items.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                {canWrite && (
                  <TableHead className="w-8">
                    <input
                      type="checkbox"
                      className="size-3.5 accent-primary"
                      checked={allChosen}
                      onChange={() => setSelected(allChosen ? new Set() : new Set(items.map((f) => f.id)))}
                      aria-label="Select all issues shown"
                    />
                  </TableHead>
                )}
                <TableHead className="w-[82px]">Severity</TableHead>
                <TableHead>Issue</TableHead>
                <TableHead>App</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last seen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((group) => (
                <Fragment key={group.key}>
                  {groupBy !== "none" && (
                    <TableRow className="bg-elev-2 hover:bg-elev-2">
                      <TableCell colSpan={columns} className="py-1.5 text-xs font-medium text-foreground">
                        {group.label} <span className="font-normal tabular-nums text-fg-subtle">{group.items.length}</span>
                      </TableCell>
                    </TableRow>
                  )}
                  {group.items.map((f) => (
                    <TableRow key={f.id} data-state={openId === f.id ? "selected" : undefined} className="cursor-pointer" onClick={() => setParam("finding", f.id)}>
                      {canWrite && (
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            className="size-3.5 accent-primary"
                            checked={selected.has(f.id)}
                            onChange={() => toggle(f.id)}
                            aria-label={`Select: ${f.title}`}
                          />
                        </TableCell>
                      )}
                      <TableCell>
                        <SeverityPill severity={f.severity} />
                      </TableCell>
                      <TableCell className="max-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-foreground">{f.title}</span>
                          {f.caseId && <LifeBuoy className="size-3.5 shrink-0 text-fg-subtle" aria-label="Has a support case" />}
                        </span>
                        {categoryPlain(f.category) && <p className="truncate text-[11px] text-muted-foreground">{categoryPlain(f.category)}</p>}
                        <EndpointLabel method={f.method} path={f.path} className="text-[11px]" />
                        {aiOrder && f.aiPriority && (
                          <p className="truncate text-[11px] text-fg-subtle" title={f.aiPriority.reason}>
                            <span className="tabular-nums text-muted-foreground">Suggested #{f.aiPriority.rank}</span> · {f.aiPriority.reason}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="max-w-[180px] truncate text-xs text-muted-foreground">{targetName.get(f.targetId) ?? "—"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{categoryLabel(f.category)}</TableCell>
                      <TableCell>
                        <FindingStatusPill status={f.status} />
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-fg-subtle">{day(f.lastSeenAt)}</TableCell>
                    </TableRow>
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        )}
        {data?.nextCursor && (
          <p className="border-t border-border px-4 py-2 text-xs text-fg-subtle">Showing the first {items.length}. Narrow the filters to see the rest.</p>
        )}
      </Frame>

      {clustering && (
        <ClustersDialog
          targetId={targetId}
          targetName={(id) => targetName.get(id) ?? "Unknown app"}
          onSelect={(ids) => {
            // a cluster is of unresolved findings; show them all, then select them
            setStatus("all");
            setSelected(new Set(ids));
          }}
          onClose={() => setClustering(false)}
        />
      )}

      <Sheet open={!!openId} onOpenChange={(next) => !next && setParam("finding", null)}>
        <SheetContent className="w-full overflow-y-auto p-5 data-[side=right]:sm:max-w-xl">
          <SheetHeader className="p-0 pr-8">
            <SheetTitle className="text-xs font-normal text-fg-subtle">Issue</SheetTitle>
            <SheetDescription className="sr-only">What happened, how serious it is, what to do, and the technical details of one security issue.</SheetDescription>
          </SheetHeader>
          {openId && <FindingDetail key={openId} id={openId} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

export default function SecurityFindingsPage() {
  return (
    <Suspense fallback={<p className="p-6 text-xs text-fg-subtle">Loading…</p>}>
      <Findings />
    </Suspense>
  );
}
