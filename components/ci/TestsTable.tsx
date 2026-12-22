"use client";

// docs/CI.md — failing tests across every `test-report` step. Only failures are
// stored, so "flaky" here means: another report from the same job and step, on
// the same commit, did not list this test.

import { Fragment, useState } from "react";
import { FlaskConical } from "lucide-react";
import { EmptyState, KpiRow, KpiTile, LedgerCard, ListSearch, ListToolbar, Notice, StatusPill, ledgerRow, TableSkeleton } from "@/components/ops";
import { useCiTests } from "@/hooks/api/useCi";
import type { CiWindowQuery } from "@/lib/api/endpoints/ci";
import { timeAgo } from "./shared";

export function TestsTable({ q }: { q: CiWindowQuery }) {
  const { data, isLoading, error } = useCiTests(q);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const rows = (data?.items ?? []).filter(
    (t) =>
      (kind === "all" || (kind === "flaky" ? t.flaky : !t.flaky)) &&
      (!search || `${t.suite ?? ""} ${t.classname ?? ""} ${t.name}`.toLowerCase().includes(search.toLowerCase())),
  );

  return (
    <div className="space-y-3">
      <KpiRow className="md:grid-cols-3">
        <KpiTile label="Test reports read" value={data?.reports ?? "—"} />
        <KpiTile label="Failing tests" value={data?.failingTests ?? "—"} status={data?.failingTests ? "error" : undefined} />
        <KpiTile label="Flaky tests" value={data?.flakyTests ?? "—"} status={data?.flakyTests ? "warn" : undefined} hint="failed and passed on the same commit" />
      </KpiRow>
      <LedgerCard
        title="Failing tests"
        description="From the JUnit reports your pipeline's test-report steps parse. Passing tests are never stored."
        toolbar={
          <>
            <ListToolbar
              status={{
                options: [
                  { value: "all", label: "All" },
                  { value: "flaky", label: "Flaky" },
                  { value: "consistent", label: "Consistently failing" },
                ],
                value: kind,
                onChange: setKind,
              }}
              narrowed={!!search || kind !== "all"}
              onClear={() => {
                setSearch("");
                setKind("all");
              }}
            >
              <ListSearch value={search} onChange={setSearch} placeholder="Search tests…" />
            </ListToolbar>
          </>
        }
      >
        {error ? (
          <Notice tone="error" className="m-3">Could not load tests: {(error as Error).message}</Notice>
        ) : isLoading ? (
          <TableSkeleton rows={6} columns={4} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<FlaskConical />}
            title="No failing tests"
            description="Either everything passed, or no pipeline has a test-report step yet. Add one after your test command to see tests here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-[13px]">
              <thead>
                <tr className="[&>th]:h-10 [&>th]:border-b [&>th]:border-border [&>th]:px-4 [&>th]:text-left [&>th]:font-normal [&>th]:text-muted-foreground">
                  <th>Test</th>
                  <th>Pipeline</th>
                  <th>Job</th>
                  <th>Failures</th>
                  <th>Kind</th>
                  <th>Last failed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <Fragment key={t.key}>
                    <tr className={`${ledgerRow} cursor-pointer`} onClick={() => setOpen(open === t.key ? null : t.key)}>
                      <td className="max-w-[360px]">
                        <div className="truncate font-medium">{t.name}</div>
                        <div className="truncate text-xs text-muted-foreground">{[t.suite, t.classname].filter(Boolean).join(" › ")}</div>
                      </td>
                      <td className="text-muted-foreground">{t.applicationName ?? t.projectName ?? "—"}</td>
                      <td className="text-muted-foreground">{t.jobs.join(", ")}</td>
                      <td className="tabular-nums">
                        {t.failures}
                        {t.flakyFailures > 0 && <span className="ml-1 text-xs text-warn">({t.flakyFailures} flaky)</span>}
                      </td>
                      <td>
                        <StatusPill status={t.flaky ? "warn" : "error"} className="w-[74px] justify-center">
                          {t.flaky ? "flaky" : "failing"}
                        </StatusPill>
                      </td>
                      <td className="whitespace-nowrap text-muted-foreground">{timeAgo(t.lastFailedAt)}</td>
                    </tr>
                    {open === t.key && t.lastMessage && (
                      <tr className="border-b border-border bg-muted/30">
                        <td colSpan={6} className="px-4 py-3">
                          <pre className="max-h-48 overflow-auto whitespace-pre-wrap font-mono text-xs text-muted-foreground">{t.lastMessage}</pre>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LedgerCard>
    </div>
  );
}
