"use client";

// PLAN_11 §17 — how test results are rendered everywhere they appear.
//
// The counts come from a `test-report` step, which reads the JUnit XML the test
// command wrote. Two renderings of the same numbers: a badge for a row, and a
// panel for a build. Both say "no tests" out loud rather than showing a green
// tick over a suite that never ran — a build with no test results is a fact, not
// a pass.

import { Panel, StatusPill } from "@/components/ops";
import type { TestRun, TestSummary } from "@/lib/api/endpoints/pipelines";
import { cn } from "@/lib/utils";

const seconds = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);

/** One-line verdict for a table row or a release card. */
export function TestSummaryBadge({ summary }: { summary: TestSummary }) {
  if (summary.total === 0) {
    return <StatusPill status="neutral">no tests</StatusPill>;
  }
  const failed = summary.failed > 0;
  return (
    <StatusPill status={failed ? "error" : "ok"} className="tabular-nums">
      {failed ? `${summary.failed} of ${summary.total} failed` : `${summary.passed} passed`}
    </StatusPill>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="space-y-0.5">
      <div className={cn("text-2xl font-semibold tracking-tight tabular-nums", tone)}>{value}</div>
      <div className="text-[11px] text-fg-subtle">{label}</div>
    </div>
  );
}

/**
 * The build's test panel: counts, then the failures themselves. Only failures
 * are listed — the name of a test that passed has never helped anyone, and
 * storing 4000 of them to render none of them would be the wrong trade.
 */
export function TestResultsPanel({
  summary,
  runs,
  className,
}: {
  summary: TestSummary | null;
  runs: TestRun[];
  className?: string;
}) {
  if (!summary || runs.length === 0) {
    return (
      <Panel className={className} title="Tests" meta="no results reported">
        <p className="text-xs text-muted-foreground">
          Add a <code className="font-mono text-foreground">test-report</code> step after the test command to collect
          JUnit results. Without one, a build can only tell you the command exited zero.
        </p>
      </Panel>
    );
  }

  const failures = runs.flatMap((run) => run.failures.map((failure) => ({ ...failure, jobId: run.jobId })));

  return (
    <Panel
      className={className}
      title="Tests"
      meta={`${summary.total} test${summary.total === 1 ? "" : "s"} in ${seconds(summary.durationMs)}${
        runs.length > 1 ? ` across ${runs.length} reports` : ""
      }`}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-6">
          <Count label="Passed" value={summary.passed} tone="text-foreground" />
          <Count label="Failed" value={summary.failed} tone={summary.failed > 0 ? "text-error" : "text-fg-subtle"} />
          <Count label="Skipped" value={summary.skipped} tone={summary.skipped > 0 ? "text-warn" : "text-fg-subtle"} />
        </div>

        {failures.length > 0 && (
          <div>
            <div className="text-xs font-medium text-foreground">Failures</div>
            <ul className="mt-2 divide-y divide-border rounded-md border border-border bg-card">
              {failures.map((failure, index) => (
                <li key={`${failure.suite}-${failure.name}-${index}`} className="px-2.5 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill status="error" className="w-[74px] justify-center">
                      {failure.type === "error" ? "error" : "failed"}
                    </StatusPill>
                    <span className="min-w-0 truncate text-foreground">
                      {failure.classname ? `${failure.classname}.${failure.name}` : failure.name}
                    </span>
                    <span className="ml-auto text-[11px] text-fg-subtle">{failure.jobId}</span>
                  </div>
                  {failure.message && (
                    <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-muted-foreground">
                      {failure.message}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {runs.length > 0 && (
          <div className="space-y-1 border-t border-border pt-3 text-[11px] text-fg-subtle">
            {runs.map((run) => (
              <div key={run.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">{run.reportPath}</span>
                <span className="tabular-nums">
                  {run.suites} suite{run.suites === 1 ? "" : "s"} · {run.total} tests · {seconds(run.durationMs)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
