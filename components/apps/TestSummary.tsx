"use client";

// PLAN_11 §17 — how test results are rendered everywhere they appear.
//
// The counts come from a `test-report` step, which reads the JUnit XML the test
// command wrote. Two renderings of the same numbers: a badge for a row, and a
// panel for a build. Both say "no tests" out loud rather than showing a green
// tick over a suite that never ran — a build with no test results is a fact, not
// a pass.

import { CheckCircle2, CircleSlash, FlaskConical, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TestRun, TestSummary } from "@/lib/api/endpoints/pipelines";
import { cn } from "@/lib/utils";

const seconds = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);

/** One-line verdict for a table row or a release card. */
export function TestSummaryBadge({ summary }: { summary: TestSummary }) {
  if (summary.total === 0) {
    return (
      <Badge variant="outline" className="border-border/60 text-muted-foreground">
        <FlaskConical className="mr-1 h-3 w-3" />
        no tests
      </Badge>
    );
  }
  const failed = summary.failed > 0;
  return (
    <Badge
      variant="outline"
      className={cn(failed ? "border-destructive text-destructive" : "border-emerald-500 text-emerald-500")}
    >
      {failed ? <XCircle className="mr-1 h-3 w-3" /> : <CheckCircle2 className="mr-1 h-3 w-3" />}
      {failed ? `${summary.failed} of ${summary.total} failed` : `${summary.passed} passed`}
    </Badge>
  );
}

function Count({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="space-y-0.5">
      <div className={cn("text-lg font-semibold tabular-nums", tone)}>{value}</div>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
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
      <Card className={className}>
        <CardHeader>
          <CardTitle className="text-sm">Tests</CardTitle>
          <CardDescription>No test results were reported by this build</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground">
            Add a <span className="font-mono">test-report</span> step after the test command to collect JUnit
            results. Without one, a build can only tell you the command exited zero.
          </p>
        </CardContent>
      </Card>
    );
  }

  const failures = runs.flatMap((run) => run.failures.map((failure) => ({ ...failure, jobId: run.jobId })));

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="text-sm">Tests</CardTitle>
        <CardDescription>
          {summary.total} test{summary.total === 1 ? "" : "s"} in {seconds(summary.durationMs)}
          {runs.length > 1 ? ` across ${runs.length} reports` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-6">
          <Count label="Passed" value={summary.passed} tone="text-emerald-500" />
          <Count
            label="Failed"
            value={summary.failed}
            tone={summary.failed > 0 ? "text-destructive" : "text-muted-foreground"}
          />
          <Count
            label="Skipped"
            value={summary.skipped}
            tone={summary.skipped > 0 ? "text-amber-500" : "text-muted-foreground"}
          />
        </div>

        {failures.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-medium">Failures</div>
            {failures.map((failure, index) => (
              <div
                key={`${failure.suite}-${failure.name}-${index}`}
                className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {failure.type === "error" ? (
                    <CircleSlash className="h-3 w-3 shrink-0 text-destructive" />
                  ) : (
                    <XCircle className="h-3 w-3 shrink-0 text-destructive" />
                  )}
                  <span className="font-mono">
                    {failure.classname ? `${failure.classname}.${failure.name}` : failure.name}
                  </span>
                  <span className="text-muted-foreground">{failure.jobId}</span>
                </div>
                {failure.message && (
                  <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap break-words text-[11px] text-muted-foreground">
                    {failure.message}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}

        {runs.length > 0 && (
          <div className="space-y-1 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
            {runs.map((run) => (
              <div key={run.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono">{run.reportPath}</span>
                <span>
                  {run.suites} suite{run.suites === 1 ? "" : "s"} · {run.total} tests · {seconds(run.durationMs)}
                </span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
