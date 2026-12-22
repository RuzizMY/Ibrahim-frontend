"use client";

// BURPSUITE Phase 3 — every security run of the workspace, newest first.
import { RunsTabs } from "@/components/security/RunsTabs";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { History, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, FilterChips, Frame, PageHeader, Pill } from "@/components/ops";
import { useSecurityRuns, useSecurityTarget } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityRunStatus } from "@/lib/api/endpoints/security";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { SEVERITIES, SEVERITY_TONE, SecurityRunStatusPill, when } from "@/components/security/shared";
import { StatusDot } from "@/components/ops";

type Filter = "all" | Extract<SecurityRunStatus, "completed" | "failed" | "cancelled">;

function Runs() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const targetId = useSearchParams().get("target") ?? undefined;
  const target = useSecurityTarget(targetId ?? null);
  const [filter, setFilter] = useState<Filter>("all");
  const { data, isLoading, error } = useSecurityRuns({ targetId, ...(filter === "all" ? {} : { status: filter }), limit: 100 });
  const items = data?.items ?? [];

  return (
    <div className="p-3 sm:p-4 space-y-4">
      <RunsTabs />
      <PageHeader
        title="Check history"
        description="Every check that ran, what it looked at and what it found. Start a new one from a protected app."
        empty={!isLoading && !error && filter === "all" && items.length === 0}
      />
      <Frame crumbs={[slug, "security", "Check history"]} bodyClassName="p-0 space-y-0 sm:p-0">
        <FilterChips
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "completed", label: "Completed" },
            { value: "failed", label: "Failed" },
            { value: "cancelled", label: "Cancelled" },
          ]}
          right={
            targetId ? (
              <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => router.replace("/security/runs")}>
                Target: {target.data?.name ?? "…"}
                <X className="size-3" />
              </Button>
            ) : undefined
          }
        />
        {isLoading && <p className="p-4 text-xs text-fg-subtle">Loading…</p>}
        {error && <p className="p-4 text-xs text-error">{isApiError(error) ? error.message : "Could not load runs"}</p>}
        {!isLoading && !error && items.length === 0 && (
          <EmptyState
            icon={<History />}
            title="No checks here"
            description={
              <>
                Open a{" "}
                <Link href="/security/targets" className="underline underline-offset-2">
                  protected app
                </Link>{" "}
                and start a check.
              </>
            }
          />
        )}
        {items.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Target</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead className="text-right">Checks</TableHead>
                <TableHead>Findings</TableHead>
                <TableHead>Started</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((run) => {
                const s = run.summary;
                const filed = s ? s.findingsCreated + s.findingsUpdated : 0;
                return (
                  <TableRow key={run.id}>
                    <TableCell>
                      <Link href={`/security/runs/${run.id}`} className="font-medium text-foreground hover:underline">
                        {run.targetName || "Run"}
                      </Link>
                      {run.error && <p className="max-w-[320px] truncate text-xs text-error">{run.error}</p>}
                    </TableCell>
                    <TableCell>
                      <SecurityRunStatusPill status={run.status} />
                    </TableCell>
                    <TableCell>
                      <Pill>{run.mode === "passive" ? "passive" : run.mode.replace("_", " ")}</Pill>
                      {run.trigger !== "manual" && <span className="ml-1.5 text-[11px] text-fg-subtle">{run.trigger}</span>}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{s?.checks ?? "—"}</TableCell>
                    <TableCell className="text-xs tabular-nums text-muted-foreground">
                      {!s ? (
                        "—"
                      ) : filed === 0 ? (
                        <span className="text-fg-subtle">none</span>
                      ) : (
                        <span className="inline-flex flex-wrap items-center gap-x-2.5">
                          <span>
                            {s.findingsCreated} new · {s.findingsUpdated} seen again
                          </span>
                          {SEVERITIES.filter((sev) => (s.bySeverity?.[sev] ?? 0) > 0).map((sev) => (
                            <span key={sev} className="inline-flex items-center gap-1 text-fg-subtle">
                              <StatusDot status={SEVERITY_TONE[sev]} />
                              {s.bySeverity[sev]} {sev}
                            </span>
                          ))}
                        </span>
                      )}
                    </TableCell>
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

export default function SecurityRunsPage() {
  return (
    <Suspense fallback={<p className="p-6 text-xs text-fg-subtle">Loading…</p>}>
      <Runs />
    </Suspense>
  );
}
