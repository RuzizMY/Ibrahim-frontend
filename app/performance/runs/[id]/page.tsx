"use client";

// K6_TESTING L0–L5 — one run: live while it executes, a result once it ends,
// then read against its baseline and against what the watched system recorded.
// Live frames arrive over SSE (`status` · `point` · `log`); the stored run is the
// source of truth the moment it settles.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, ClipboardList, Flag, GitCompare, ListTree, Loader2, OctagonX, X } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Frame, KpiRow, KpiTile, LiveIndicator, Notice, PageHeader, Panel, StatusPill } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api/errors";
import { loadTestRunStream } from "@/lib/api/realtime";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { chartAxis, chartGrid, chartLegend, chartLine, chartTooltip } from "@/lib/chart-theme";
import { queryKeys } from "@/hooks/api/queryKeys";
import { isActiveRunStatus, useCancelLoadTestRun, useLoadTestRun, useSetLoadTestBaseline } from "@/hooks/api/useLoadTests";
import type { LoadTestGeneratorRecord, LoadTestLogLine, LoadTestRunStatus, LoadTestSeriesPoint } from "@/lib/api/endpoints/loadtests";
import { RunCorrelation } from "@/components/performance/RunCorrelation";
import { RunRegression } from "@/components/performance/RunRegression";
import { RunStatusPill, fmtCount, fmtDuration, fmtMs, fmtRate } from "@/components/performance/shared";
import { AnswerCard, goalResults, runAnswer, runVerdict } from "@/components/performance/verdict";
import { useCreateSupportCase } from "@/hooks/api/useSupport";
import { Legend } from "recharts";

const STATUS_LINE: Partial<Record<LoadTestRunStatus, string>> = {
  queued: "Waiting for a test machine",
  validating: "Preparing the test machine and checking the test against its limits",
  starting: "Starting",
  running: "Sending simulated visitors",
  stopping: "Stopping",
  completed: "Finished — every goal was met",
  threshold_failed: "Finished — a goal was missed",
  failed: "The test did not finish",
  cancelled: "Stopped before it finished — no final result",
  timeout: "Stopped: it ran past its planned length",
};

/** L5 — a web vital in the reader's words, with the bounds its 75th percentile is judged against. */
const VITALS: Array<{ key: "lcp" | "inp" | "cls" | "fcp" | "ttfb"; label: string; hint: string; good: number; poor: number; score?: boolean }> = [
  { key: "lcp", label: "LCP", hint: "largest thing on the page shown", good: 2500, poor: 4000 },
  { key: "inp", label: "INP", hint: "page answers a click or a key", good: 200, poor: 500 },
  { key: "cls", label: "CLS", hint: "how much the layout moved", good: 0.1, poor: 0.25, score: true },
  { key: "fcp", label: "FCP", hint: "first thing shown", good: 1800, poor: 3000 },
  { key: "ttfb", label: "TTFB", hint: "first byte of the page", good: 800, poor: 1800 },
];

const GENERATOR_TONE: Record<LoadTestGeneratorRecord["status"], "ok" | "info" | "warn" | "error" | "deploy" | "neutral"> = {
  pending: "neutral",
  running: "deploy",
  completed: "ok",
  threshold_failed: "warn",
  failed: "error",
  stopped: "neutral",
};

const GENERATOR_WORD: Record<LoadTestGeneratorRecord["status"], string> = {
  pending: "waiting",
  running: "running",
  completed: "finished",
  threshold_failed: "missed a goal",
  failed: "failed",
  stopped: "stopped",
};

type RunTab = "summary" | "requests" | "tests" | "browser" | "compare" | "details";

/** A point with its status classes lifted to plain keys, which is what a chart line reads. */
type ChartRow = LoadTestSeriesPoint & { c2xx?: number; c3xx?: number; c4xx?: number; c5xx?: number; cNone?: number };

const CODE_LINES: Array<{ key: keyof ChartRow; name: string; color: string }> = [
  { key: "c2xx", name: "2xx", color: "var(--ok)" },
  { key: "c3xx", name: "3xx", color: "var(--info)" },
  { key: "c4xx", name: "4xx", color: "var(--warn)" },
  { key: "c5xx", name: "5xx", color: "var(--error)" },
  { key: "cNone", name: "no response", color: "var(--fg-subtle)" },
];

function SeriesChart({
  data,
  lines,
  format,
}: {
  data: ChartRow[];
  lines: Array<{ key: keyof ChartRow; name: string; color: string }>;
  format: (value: number) => string;
}) {
  return (
    <div className="h-44">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...chartGrid} />
          <XAxis {...chartAxis} dataKey="t" type="number" domain={[0, "dataMax"]} tickFormatter={(v: number) => fmtDuration(v)} />
          <YAxis {...chartAxis} width={56} tickFormatter={(v: number) => format(v)} />
          <Tooltip {...chartTooltip} labelFormatter={(v) => fmtDuration(Number(v))} formatter={(v, name) => [format(Number(v)), String(name)]} />
          {lines.length > 1 && <Legend {...chartLegend} />}
          {lines.map((line) => (
            <Line key={String(line.key)} {...chartLine} type="monotone" dataKey={line.key} name={line.name} stroke={line.color} connectNulls isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function PerformanceRunPage() {
  const { id } = useParams<{ id: string }>();
  const slug = useWorkspaceSlug();
  const qc = useQueryClient();
  const { data: run, isLoading, error } = useLoadTestRun(id);
  const cancel = useCancelLoadTestRun();

  // live overlay: frames received since the page opened, keyed so a replayed
  // frame and a stored one are the same entry
  const [liveStatus, setLiveStatus] = useState<LoadTestRunStatus | null>(null);
  const [livePoints, setLivePoints] = useState<Record<number, LoadTestSeriesPoint>>({});
  const [liveLogs, setLiveLogs] = useState<Record<string, LoadTestLogLine>>({});
  const setBaseline = useSetLoadTestBaseline();
  const createCase = useCreateSupportCase();
  const router = useRouter();
  const logEnd = useRef<HTMLDivElement>(null);
  // K6_TESTING — the result stopped being a single scroll and became sections;
  // one is open at a time so a reader is not asked to scan ten panels to find
  // the one they came for.
  const [tab, setTab] = useState<RunTab>("summary");

  const storedActive = isActiveRunStatus(run?.status);
  useEffect(() => {
    if (!id || !storedActive) return;
    let close: (() => void) | null = null;
    let disposed = false;
    const parse = <T,>(event: MessageEvent): T | null => {
      try {
        return JSON.parse(event.data) as T;
      } catch {
        return null;
      }
    };
    // "0-0" replays the channel's buffer, so opening the page mid-run shows the
    // whole chart rather than only what happens next
    loadTestRunStream(
      id,
      {
        events: {
          status: (event) => {
            const frame = parse<{ status: LoadTestRunStatus }>(event);
            if (!frame) return;
            setLiveStatus(frame.status);
            if (!isActiveRunStatus(frame.status)) void qc.invalidateQueries({ queryKey: queryKeys.loadTestRun(id) });
          },
          point: (event) => {
            const point = parse<LoadTestSeriesPoint>(event);
            if (point) setLivePoints((prev) => ({ ...prev, [point.t]: point }));
          },
          log: (event) => {
            const line = parse<LoadTestLogLine>(event);
            if (line) setLiveLogs((prev) => ({ ...prev, [`${line.t}|${line.line}`]: line }));
          },
        },
      },
      "0-0",
    )
      .then((handle) => {
        if (disposed) handle.close();
        else close = handle.close;
      })
      .catch(() => {
        // no stream: the stored run still refreshes below
      });
    // a safety net under the stream: if a frame is missed, the row still catches up
    const poll = setInterval(() => void qc.invalidateQueries({ queryKey: queryKeys.loadTestRun(id) }), 10_000);
    return () => {
      disposed = true;
      close?.();
      clearInterval(poll);
    };
  }, [id, storedActive, qc]);

  const status: LoadTestRunStatus | undefined = run ? (storedActive && liveStatus ? liveStatus : run.status) : undefined;
  const active = isActiveRunStatus(status);

  const series = useMemo(() => {
    const merged: Record<number, LoadTestSeriesPoint> = {};
    for (const p of run?.series ?? []) merged[p.t] = p;
    if (storedActive) Object.assign(merged, livePoints);
    return Object.values(merged)
      .sort((a, b) => a.t - b.t)
      .map<ChartRow>((p) =>
        p.codes
          ? { ...p, c2xx: p.codes["2xx"] ?? 0, c3xx: p.codes["3xx"] ?? 0, c4xx: p.codes["4xx"] ?? 0, c5xx: p.codes["5xx"] ?? 0, cNone: p.codes.none ?? 0 }
          : p,
      );
  }, [run?.series, livePoints, storedActive]);
  // L2 — builder runs report per-interval percentiles; a script run (or one from
  // before L2) has only the engine's since-the-start p95, and is labelled so
  const windowed = series.some((p) => p.wP95Ms != null);
  const codeLines = CODE_LINES.filter((line) => series.some((p) => Number(p[line.key] ?? 0) > 0));

  const logs = useMemo(() => {
    const merged: Record<string, LoadTestLogLine> = {};
    for (const l of run?.logs ?? []) merged[`${l.t}|${l.line}`] = l;
    if (storedActive) Object.assign(merged, liveLogs);
    return Object.values(merged).sort((a, b) => a.t.localeCompare(b.t));
  }, [run?.logs, liveLogs, storedActive]);

  useEffect(() => {
    if (active) logEnd.current?.scrollIntoView({ block: "nearest" });
  }, [logs.length, active]);

  if (isLoading || !run || !status) {
    return <div className="p-6 text-xs text-fg-subtle">{error ? (isApiError(error) ? error.message : "Could not load the run") : "Loading…"}</div>;
  }

  const summary = run.summary;
  const last = series.at(-1);
  const thresholds = run.thresholds ?? [];
  const generators = run.generators ?? [];
  const browser = summary?.browser ?? null;
  // script mode: the hosts the load generator was allowed to dial
  const scriptHosts = (() => {
    const hosts: string[] = [];
    try {
      if (run.definition.target.baseUrl) hosts.push(new URL(run.definition.target.baseUrl).hostname);
    } catch {
      // an unparseable target was reported when the run was started
    }
    for (const host of run.definition.target.extraHosts ?? []) if (!hosts.includes(host)) hosts.push(host);
    return hosts;
  })();
  // worst first: the check that failed most often is the one to read
  const failedChecks = (summary?.checks.items ?? []).filter((c) => c.fails > 0).sort((a, b) => b.fails - a.fails);
  const elapsed = last?.t ?? 0;
  const statusCodes = Object.entries(summary?.statusCodes ?? {}).sort((a, b) => b[1] - a[1]);
  const statusTotal = statusCodes.reduce((sum, [, count]) => sum + count, 0);
  const goals = goalResults({ ...run, status }, run.definition.thresholds);
  const answer = runAnswer({ ...run, status }, goals);
  const verdict = runVerdict(status);

  const onFollowUp = async () => {
    const missed = goals.filter((g) => !g.ok);
    try {
      const created = await createCase.mutateAsync({
        title: `Load test: ${run.testName} ${verdict === "attention" ? "missed its traffic goals" : "did not finish"}`,
        description: [
          `${answer.title}.`,
          ...answer.lines,
          ...(missed.length ? ["", "Missed goals:", ...missed.map((g) => `- ${g.sentence}${g.actual ? ` (${g.actual})` : ""}`)] : []),
          "",
          `Result: ${window.location.origin}/performance/runs/${run.id}`,
        ].join("\n"),
        type: "problem",
      });
      toast.success("Follow-up task created");
      router.push(`/support/cases/${created.id}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not create the task");
    }
  };

  const onBaseline = async () => {
    try {
      await setBaseline.mutateAsync({ id: run.testId, runId: run.isBaseline ? null : run.id });
      await qc.invalidateQueries({ queryKey: queryKeys.loadTestRun(id) });
      toast.success(run.isBaseline ? "Baseline cleared" : `Run #${run.number} is now the baseline`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not change the baseline");
    }
  };

  const onCancel = async () => {
    if (!window.confirm("Stop this run? Load stops immediately; a stopped run has no final report.")) return;
    try {
      await cancel.mutateAsync(id);
      setLiveStatus("stopping");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not stop the run");
    }
  };

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        eyebrow={
          <Link href={`/performance/tests/${run.testId}`} className="inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="size-3" />
            {run.testName}
          </Link>
        }
        title={
          <span className="inline-flex items-center gap-3">
            Result #{run.number}
            <RunStatusPill status={status} />
            {run.isBaseline && <span className="text-xs font-normal text-fg-subtle">comparison result</span>}
          </span>
        }
        description={STATUS_LINE[status]}
        actions={
          active ? (
            <Button variant="outline" onClick={onCancel} disabled={cancel.isPending || status === "stopping"}>
              {cancel.isPending ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <OctagonX className="mr-1.5 size-4 text-error" />}
              Stop
            </Button>
          ) : summary ? (
            // only a run with a result can be compared against
            <Button variant="outline" onClick={onBaseline} disabled={setBaseline.isPending}>
              <Flag className="mr-1.5 size-4" />
              {run.isBaseline ? "Stop comparing against this" : "Compare future results with this"}
            </Button>
          ) : undefined
        }
      />

      <AnswerCard
        answer={answer}
        meta={`${run.environment} · ${run.definition.target.baseUrl || "set by the script"}`}
        actions={
          summary || verdict === "incomplete" ? (
            <>
              {summary && (
                <Button variant="outline" size="sm" onClick={() => setTab("requests")}>
                  <ListTree className="mr-1.5 size-3.5" />
                  See affected requests
                </Button>
              )}
              {run.baseline && summary && (
                <Button variant="outline" size="sm" onClick={() => setTab("compare")}>
                  <GitCompare className="mr-1.5 size-3.5" />
                  Compare with previous result
                </Button>
              )}
              {(verdict === "attention" || verdict === "incomplete") && (
                <Button variant="outline" size="sm" onClick={() => void onFollowUp()} disabled={createCase.isPending}>
                  <ClipboardList className="mr-1.5 size-3.5" />
                  Create follow-up task
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      {run.error && verdict !== "incomplete" && <Notice tone="error">{run.error}</Notice>}

      <Frame
        crumbs={[slug, "performance", run.testName, `#${run.number}`]}
        right={active ? <LiveIndicator /> : <span className="text-fg-subtle">{run.finishedAt ? new Date(run.finishedAt).toLocaleString() : ""}</span>}
      >
        {summary ? (
          // Reference-style hero strip: one wide row of the eight figures a
          // reader checks first — volume, throughput, the latency distribution,
          // and the two different ways a run can be "bad" (a request erroring vs
          // a check failing).
          <KpiRow className="md:grid-cols-4 xl:grid-cols-8">
            <KpiTile label="Total requests" value={fmtCount(summary.requests)} />
            <KpiTile label="Requests a second" value={summary.rps.toFixed(2)} />
            <KpiTile label="Average response" value={fmtMs(summary.latency.avg)} />
            <KpiTile label="90 of 100 within" value={fmtMs(summary.latency.p90)} hint="p90" />
            <KpiTile
              label="Typical worst-case"
              value={fmtMs(summary.latency.p95)}
              hint={summary.merged?.percentiles === "upper_bound" ? "p95 · highest machine" : "p95 · 95 of 100 within"}
            />
            <KpiTile label="99 of 100 within" value={fmtMs(summary.latency.p99)} hint="p99" />
            <KpiTile label="Failed requests" value={fmtRate(summary.failedRate)} status={summary.failedRate > 0.01 ? "error" : "ok"} />
            <KpiTile
              hint="checks that failed"
              label="Unexpected responses"
              value={summary.checks.passes + summary.checks.fails === 0 ? "—" : fmtRate(summary.checks.fails / (summary.checks.passes + summary.checks.fails))}
              status={summary.checks.fails ? "warn" : "ok"}
            />
          </KpiRow>
        ) : (
          <KpiRow>
            <KpiTile label="Simulated visitors" value={last ? fmtCount(last.vus) : "—"} status={active ? "deploy" : undefined} />
            <KpiTile label="Requests a second" value={last ? last.rps.toFixed(1) : "—"} />
            <KpiTile label="Average response" value={fmtMs(last?.avgMs)} hint={`typical worst-case so far ${fmtMs(last?.p95Ms)}`} />
            <KpiTile label="Failed requests" value={last ? fmtRate(last.errorRate) : "—"} hint={elapsed ? `${fmtDuration(elapsed)} in` : undefined} status={last && last.errorRate > 0.01 ? "error" : undefined} />
          </KpiRow>
        )}

        {/* Section tabs — only the ones with something to show. Active-run reads
            land on Summary; the rest fill in as the result settles. */}
        {(() => {
          const sections: Array<{ id: RunTab; label: string }> = [{ id: "summary", label: "Overview" }];
          if (thresholds.length > 0 || failedChecks.length > 0) sections.push({ id: "tests", label: "Goals" });
          if (summary) sections.push({ id: "requests", label: "Where it happened" });
          if (browser) sections.push({ id: "browser", label: "In the browser" });
          if ((run.baseline && summary) || run.startedAt) sections.push({ id: "compare", label: "What changed" });
          sections.push({ id: "details", label: "Technical details" });
          const activeTab = sections.some((s) => s.id === tab) ? tab : "summary";
          if (activeTab !== tab) {
            // the open tab lost its data (a live run had no summary yet) — snap back
            setTab("summary");
          }
          return (
            <nav className="app-type -mx-1 flex items-center gap-0.5 overflow-x-auto border-b border-border px-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
              {sections.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setTab(s.id)}
                  className={
                    "relative -mb-px inline-flex shrink-0 items-center border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors duration-200 " +
                    (activeTab === s.id ? "border-primary text-foreground" : "border-transparent text-fg-subtle hover:text-foreground")
                  }
                >
                  {s.label}
                </button>
              ))}
            </nav>
          );
        })()}

        {tab === "summary" && summary && summary.merged && (
          <Notice tone="info">
            Merged from {summary.merged.generators} traffic sources. Requests, errors, the average, the fastest and the slowest
            are exact.{" "}
            {summary.merged.percentiles === "histogram"
              ? "Percentiles are read from the users' own response-time buckets across every generator, so they are high by at most 10%."
              : "Percentiles cannot be added up, so each one here is the largest any single generator reported: the true figure is at or below it."}{" "}
            A goal counts as met only when every traffic source met it.
          </Notice>
        )}

        {tab === "browser" && browser && (
          <Panel
            title="In the browser"
            meta={`75th percentile · ${fmtCount(browser.requests)} requests made by the pages${browser.failedRate ? ` · ${fmtRate(browser.failedRate)} failed` : ""}`}
          >
            <KpiRow className="md:grid-cols-5">
              {VITALS.map((v) => {
                const stats = browser.vitals[v.key];
                const value = stats?.p75 ?? null;
                return (
                  <KpiTile
                    key={v.key}
                    label={v.label}
                    value={value === null ? "—" : v.score ? value.toFixed(3) : fmtMs(value)}
                    hint={value === null ? "not reported" : v.hint}
                    status={value === null ? undefined : value <= v.good ? "ok" : value <= v.poor ? "warn" : "error"}
                  />
                );
              })}
            </KpiRow>
            {browser.steps.length > 0 && (
              <Table className="mt-3">
                <TableHeader>
                  <TableRow>
                    <TableHead>Journey step</TableHead>
                    <TableHead className="text-right">Average</TableHead>
                    <TableHead className="text-right">Median</TableHead>
                    <TableHead className="text-right">p95</TableHead>
                    <TableHead className="text-right">Slowest</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {browser.steps.map((step, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium">
                        <span className="mr-2 text-xs tabular-nums text-fg-subtle">{i + 1}</span>
                        {step.name}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtMs(step.avg)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtMs(step.med)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtMs(step.p95)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtMs(step.max)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <p className="mt-2 text-xs text-fg-subtle">
              Measured by real browsers on the test machine, so they include its distance from the target. A vital reads
              &ldquo;not reported&rdquo; when no page got far enough to produce it — INP needs an interaction, and LCP a page that
              finished painting. Colours follow the usual web-vitals bounds. A step with no timing never ran: an earlier one
              failed.{summary && summary.requests === 0 ? " This test made no requests of its own, so the tiles above count none; the pages' requests are counted here." : ""}
            </p>
          </Panel>
        )}

        {tab === "tests" && thresholds.length > 0 && (
          <Panel title="Your performance goals" meta={`${goals.filter((g) => g.ok).length} of ${goals.length} met`}>
            <ul className="space-y-2">
              {goals.map((g, i) => (
                <li key={i} className="flex items-start gap-2 text-[13px]">
                  {g.ok ? <Check className="mt-0.5 size-3.5 shrink-0 text-ok" /> : <X className="mt-0.5 size-3.5 shrink-0 text-error" />}
                  <span className="min-w-0">
                    <span className={g.ok ? "text-muted-foreground" : "text-foreground"}>
                      {g.sentence} — {g.ok ? "met" : "a goal was missed"}
                    </span>
                    {g.actual && <span className="block text-xs text-fg-subtle">{g.actual}</span>}
                    <span className="block font-mono text-[11px] text-fg-subtle">{thresholds[i]?.label}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {tab === "tests" && failedChecks.length > 0 && (
          <Panel title="Responses that were not what we expected" meta={`${failedChecks.length} of ${summary?.checks.items?.length ?? 0} checks failed at least once`}>
            <ul className="space-y-1.5">
              {failedChecks.map((c) => (
                <li key={c.name} className="flex items-center gap-2 text-xs">
                  <X className="size-3.5 shrink-0 text-error" />
                  <span className="min-w-0 flex-1 truncate text-foreground" title={c.name}>
                    {c.name}
                  </span>
                  <span className="shrink-0 tabular-nums text-fg-subtle">
                    {fmtCount(c.fails)} of {fmtCount(c.passes + c.fails)} · {fmtRate(c.fails / (c.passes + c.fails))}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {tab === "summary" && (series.length > 1 ? (
          <div className="grid gap-3 lg:grid-cols-2">
            <Panel title="Simulated visitors">
              <SeriesChart data={series} format={(v) => fmtCount(v)} lines={[{ key: "vus", name: "visitors", color: "var(--deploy)" }]} />
            </Panel>
            <Panel title="Requests per second">
              <SeriesChart data={series} format={(v) => v.toFixed(v < 10 ? 1 : 0)} lines={[{ key: "rps", name: "requests/s", color: "var(--primary)" }]} />
            </Panel>
            {windowed ? (
              <Panel title="Response time" meta="per interval · percentiles read from 10%-wide buckets">
                <SeriesChart
                  data={series}
                  format={(v) => fmtMs(v)}
                  lines={[
                    { key: "wP50Ms", name: "p50", color: "var(--info)" },
                    { key: "wP95Ms", name: "p95", color: "var(--warn)" },
                    { key: "wP99Ms", name: "p99", color: "var(--error)" },
                  ]}
                />
              </Panel>
            ) : (
              <Panel title="Response time" meta="average per interval · p95 since the start">
                <SeriesChart
                  data={series}
                  format={(v) => fmtMs(v)}
                  lines={[
                    { key: "avgMs", name: "average", color: "var(--info)" },
                    { key: "p95Ms", name: generators.length > 1 ? "p95 (cumulative, highest generator)" : "p95 (cumulative)", color: "var(--warn)" },
                  ]}
                />
              </Panel>
            )}
            <Panel title="Failed requests" meta="per interval">
              <SeriesChart data={series} format={(v) => fmtRate(v)} lines={[{ key: "errorRate", name: "failed", color: "var(--error)" }]} />
            </Panel>
            {codeLines.length > 0 && (
              <Panel title="Responses by status" meta="per interval">
                <SeriesChart data={series} format={(v) => fmtCount(v)} lines={codeLines} />
              </Panel>
            )}
          </div>
        ) : (
          active && <p className="text-xs text-fg-subtle">Charts appear once the test machine reports its first samples.</p>
        ))}

        {tab === "requests" && statusCodes.length > 0 && (
          <Panel title="Status codes" meta="from the live samples — a mix to read, not a count to reconcile with Requests">
            <ul className="space-y-1.5">
              {statusCodes.slice(0, 12).map(([code, count]) => {
                const n = Number(code);
                const tone = n >= 500 || n === 0 ? "bg-error/70" : n >= 400 ? "bg-warn/70" : n >= 300 ? "bg-info/70" : "bg-ok/70";
                return (
                  <li key={code} className="flex items-center gap-3 text-xs">
                    <span className="w-24 shrink-0 tabular-nums text-foreground">{n === 0 ? "no response" : code}</span>
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-elev-3">
                      <div className={`h-full ${tone}`} style={{ width: `${(count / statusTotal) * 100}%` }} />
                    </div>
                    <span className="w-28 shrink-0 text-right tabular-nums text-fg-subtle">
                      {fmtCount(count)} · {fmtRate(count / statusTotal)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}

        {tab === "compare" && run.baseline && summary && <RunRegression run={run} baseline={run.baseline} />}

        {tab === "requests" && summary && summary.steps.length > 0 && (
          <Panel title="By page or request" meta="slowest first">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Step</TableHead>
                  <TableHead className="text-right">Requests</TableHead>
                  <TableHead className="text-right">Errors</TableHead>
                  <TableHead className="text-right">Average</TableHead>
                  <TableHead className="text-right">p95</TableHead>
                  <TableHead className="text-right">p99</TableHead>
                  <TableHead className="text-right">Slowest</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...summary.steps]
                  .sort((a, b) => (b.p95 ?? 0) - (a.p95 ?? 0))
                  .map((step) => (
                    <TableRow key={step.name}>
                      <TableCell className="font-medium">{step.name}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtCount(step.requests)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtRate(step.failedRate)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtMs(step.avg)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtMs(step.p95)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtMs(step.p99)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtMs(step.max)}</TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </Panel>
        )}

        {tab === "requests" && generators.length > 1 && (
          <Panel title="By traffic source" meta={`${generators.length} sharing the run`}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Load generator</TableHead>
                  <TableHead className="text-right">Share</TableHead>
                  <TableHead>Ended</TableHead>
                  <TableHead className="text-right">Users</TableHead>
                  <TableHead className="text-right">Requests</TableHead>
                  <TableHead className="text-right">Requests / s</TableHead>
                  <TableHead className="text-right">Errors</TableHead>
                  <TableHead className="text-right">p95</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {generators.map((g, i) => (
                  <TableRow key={i}>
                    <TableCell>
                      <span className="font-medium">{g.label}</span>
                      {g.error && <p className="text-xs text-error">{g.error}</p>}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{Math.round(g.share * 100)}%</TableCell>
                    <TableCell>
                      <StatusPill status={GENERATOR_TONE[g.status] ?? "neutral"} className="w-[74px] justify-center">
                        {GENERATOR_WORD[g.status] ?? g.status}
                      </StatusPill>
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{fmtCount(g.result?.vusMax)}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{fmtCount(g.result?.requests)}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{g.result ? g.result.rps.toFixed(1) : "—"}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{fmtRate(g.result?.failedRate)}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{fmtMs(g.result?.p95Ms)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-2 text-xs text-fg-subtle">
              Each row is that machine&apos;s own report. A generator far slower than the others usually says something about
              where it sits on the network, not about the target.
            </p>
          </Panel>
        )}

        {tab === "compare" && run.startedAt && <RunCorrelation run={run} active={active} />}

        {tab === "details" && <Panel title="How it ran">
          <dl className="grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
            {(
              [
                ["Target", run.definition.target.baseUrl || "set by the script"],
                ["Environment", run.definition.environment],
                [generators.length > 1 ? "Traffic sources" : "Test machine", run.runnerLabel],
                ...(run.mode === "script" && scriptHosts.length > 0 ? ([["May reach", scriptHosts.join(", ")]] as const) : []),
                ["Engine", run.engineImage ?? run.engine],
                ["Test version", `v${run.testVersion}`],
                ["Limits", run.limits ? `${run.limits.maxVus} users · ${fmtDuration(run.limits.maxDurationSeconds)} · ${run.limits.maxRps} requests/s` : "—"],
                ["Started", run.startedAt ? new Date(run.startedAt).toLocaleString() : "—"],
                ["Correlation id", run.id],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex gap-2">
                <dt className="w-28 shrink-0 text-fg-subtle">{label}</dt>
                <dd className="min-w-0 truncate text-muted-foreground">{value}</dd>
              </div>
            ))}
          </dl>
          <details className="mt-3">
            <summary className="cursor-pointer text-xs text-fg-subtle hover:text-foreground">The program that ran</summary>
            <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-elev-3 p-3 font-mono text-xs text-muted-foreground">{run.script}</pre>
          </details>
        </Panel>}

        {tab === "details" && <Panel title="Output" meta={logs.length ? `${logs.length} lines` : undefined}>
          {logs.length === 0 ? (
            <p className="text-xs text-fg-subtle">{active ? "Nothing yet." : "The test machine printed nothing."}</p>
          ) : (
            <pre className="max-h-80 overflow-auto rounded-md bg-elev-3 p-3 font-mono text-xs leading-relaxed">
              {logs.map((line, i) => (
                <div key={i} className={line.stream === "system" ? "text-info" : line.stream === "stderr" ? "text-muted-foreground" : "text-foreground"}>
                  {line.line}
                </div>
              ))}
              <div ref={logEnd} />
            </pre>
          )}
        </Panel>}
      </Frame>
    </div>
  );
}
