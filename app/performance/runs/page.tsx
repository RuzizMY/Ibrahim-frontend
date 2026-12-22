"use client";

// Results — every test that ran, each with its answer first: ready, needs
// attention, or incomplete, and the sentence that explains it.
import { useState } from "react";
import Link from "next/link";
import { History, OctagonX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, FilterChips, Frame, PageHeader, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api/errors";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { isActiveRunStatus, useCancelAllLoadTestRuns, useLoadTestRuns } from "@/hooks/api/useLoadTests";
import { RunStatusPill, fmtCount } from "@/components/performance/shared";
import { goalResults, runAnswer } from "@/components/performance/verdict";

const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString() : "—");

export default function ResultsPage() {
  const slug = useWorkspaceSlug();
  const [filter, setFilter] = useState<"all" | "active" | "completed" | "failed">("all");
  const { data, isLoading, error } = useLoadTestRuns(filter === "all" ? undefined : { status: filter });
  const active = useLoadTestRuns({ status: "active" });
  const cancelAll = useCancelAllLoadTestRuns();
  const running = (active.data?.items ?? []).filter((r) => isActiveRunStatus(r.status)).length;
  const items = data?.items ?? [];

  const stopAll = async () => {
    if (
      !(await confirmAction({
        title: `Stop ${running} running test${running === 1 ? "" : "s"}?`,
        description: "Traffic stops immediately; a stopped test has no final result.",
        confirmLabel: "Stop all",
        tone: "danger",
      }))
    )
      return;
    try {
      const result = await cancelAll.mutateAsync();
      toast.info(`${result.cancelled} test${result.cancelled === 1 ? "" : "s"} stopping`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not stop the tests");
    }
  };

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Results"
        description="Did the app cope? Every test that ran, with its answer first."
        empty={!isLoading && !error && filter === "all" && items.length === 0}
        actions={
          running > 0 ? (
            <Button variant="outline" onClick={stopAll} disabled={cancelAll.isPending}>
              <OctagonX className="mr-1.5 size-4 text-error" />
              Stop all ({running})
            </Button>
          ) : undefined
        }
      />
      <Frame crumbs={[slug, "load testing", "Results"]} bodyClassName="p-0 space-y-0 sm:p-0">
        <FilterChips
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "active", label: "Running", count: running || undefined },
            { value: "completed", label: "Ready" },
            { value: "failed", label: "Needs attention or incomplete" },
          ]}
        />
        {isLoading && <p className="p-4 text-xs text-fg-subtle">Loading…</p>}
        {error && <p className="p-4 text-xs text-error">{isApiError(error) ? error.message : "Could not load results"}</p>}
        {!isLoading && !error && items.length === 0 && (
          <EmptyState icon={<History />} title="No results here" description="Open a saved test and press Start test." />
        )}
        {items.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Test</TableHead>
                <TableHead>Outcome</TableHead>
                <TableHead>What happened</TableHead>
                <TableHead className="text-right">Requests</TableHead>
                <TableHead>Started</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((run) => {
                const answer = runAnswer(run, goalResults(run));
                return (
                  <TableRow key={run.id}>
                    <TableCell>
                      <Link href={`/performance/runs/${run.id}`} className="font-medium text-foreground hover:underline">
                        {run.testName} <span className="tabular-nums text-fg-subtle">#{run.number}</span>
                      </Link>
                      <p className="text-xs text-fg-subtle">{run.environment}</p>
                    </TableCell>
                    <TableCell>
                      <RunStatusPill status={run.status} />
                    </TableCell>
                    <TableCell className="max-w-[420px] text-xs text-muted-foreground">
                      <span className="line-clamp-2">{answer.lines.join(" ") || answer.title}</span>
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{fmtCount(run.summary?.requests)}</TableCell>
                    <TableCell className="text-xs tabular-nums text-fg-subtle">{when(run.startedAt ?? run.createdAt)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Frame>
    </div>
  );
}
