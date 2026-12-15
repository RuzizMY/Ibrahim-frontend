"use client";

// The headline of one load-test run as StatCards (components/ops/stat-card.tsx):
// each figure with its shape over the run and the one item worth opening.
//
// Finished run (a summary exists): Traffic · Response time · Failed requests ·
// Checks · Goals. Running (only live points so far): Visitors · Throughput ·
// Response time · Failed requests, all drawn from the streamed series.
//
// Every number is read off the stored run or its live points — nothing is
// recomputed here that the summary already states. `onOpen` switches the page's
// section tab, so a card leads to the evidence behind it.

import { Activity, AlertTriangle, Gauge, ListChecks, Target, Timer, Users } from "lucide-react";
import {
  Legend,
  SegmentBar,
  StatCard,
  StatDetail,
  TickStrip,
  TrendLine,
  ValueBars,
  statusBgClass,
  type Status,
} from "@/components/ops";
import { cn } from "@/lib/utils";
import type { LoadTestRun, LoadTestSeriesPoint, LoadTestSummary } from "@/lib/api/endpoints/loadtests";
import type { GoalResult } from "@/components/performance/verdict";
import { fmtBytes, fmtCount, fmtDuration, fmtMs, fmtRate } from "@/components/performance/shared";

type Tab = "summary" | "tests" | "requests" | "browser" | "compare" | "details";

/** above 1% of requests failing is a failed run's territory — the threshold the old tiles used */
const FAIL_RATE = 0.01;

const grid = "grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-5";

/** p95 per interval where the engine reported one (L2); else the since-the-start p95 */
const p95Series = (series: LoadTestSeriesPoint[]) =>
  series.some((p) => p.wP95Ms != null) ? series.map((p) => p.wP95Ms ?? null) : series.map((p) => p.p95Ms);

/** responses by class, folded from exact codes ("503") or classes ("5xx") */
function codeClasses(codes: Record<string, number> | undefined) {
  const out = { ok: 0, redirect: 0, client: 0, server: 0 };
  for (const [code, count] of Object.entries(codes ?? {})) {
    const lead = code === "none" ? 0 : Number(code[0]);
    if (lead === 2) out.ok += count;
    else if (lead === 3) out.redirect += count;
    else if (lead === 4) out.client += count;
    else out.server += count; // 5xx and "no response" are both the server's failure to answer
  }
  return out;
}

export function RunCards({
  run,
  summary,
  series,
  goals,
  active,
  onOpen,
}: {
  run: LoadTestRun;
  summary: LoadTestSummary | null;
  series: LoadTestSeriesPoint[];
  goals: GoalResult[];
  active: boolean;
  onOpen?: (tab: Tab) => void;
}) {
  const open = (tab: Tab) => (onOpen ? () => onOpen(tab) : undefined);
  const last = series.at(-1);
  const elapsed = last?.t ?? 0;
  const p95s = p95Series(series);
  const windowed = series.some((p) => p.wP95Ms != null);
  const peakVus = series.reduce((m, p) => Math.max(m, p.vus), 0);
  const peakRps = series.reduce<LoadTestSeriesPoint | null>((b, p) => (!b || p.rps > b.rps ? p : b), null);
  const worstErr = series.reduce<LoadTestSeriesPoint | null>((b, p) => (p.errorRate > 0 && (!b || p.errorRate > b.errorRate) ? p : b), null);
  const errIntervals = series.filter((p) => p.errorRate > 0).length;

  // ── live: no summary yet ──
  if (!summary) {
    const failing = last != null && last.errorRate > FAIL_RATE;
    return (
      <div className="@container">
        <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-4">
          <StatCard
            icon={<Users />}
            title="Simulated visitors"
            subtitle={elapsed ? `${fmtDuration(elapsed)} in` : "starting"}
            value={last ? fmtCount(last.vus) : "—"}
            context={last ? "now" : "no samples yet"}
            badge={active ? { status: "deploy", label: "running" } : null}
            detail={peakVus ? <StatDetail label="Most">{`${fmtCount(peakVus)} at once`}</StatDetail> : undefined}
            chart={<TrendLine values={series.map((p) => p.vus)} />}
          />
          <StatCard
            icon={<Activity />}
            title="Requests a second"
            subtitle="last interval"
            value={last ? last.rps.toFixed(1) : "—"}
            detail={peakRps ? <StatDetail label="Peak" aside={`${fmtDuration(peakRps.t)} in`}>{peakRps.rps.toFixed(1)}</StatDetail> : undefined}
            chart={<TrendLine values={series.map((p) => p.rps)} />}
          />
          <StatCard
            icon={<Timer />}
            title="Response time"
            subtitle="average, last interval"
            value={fmtMs(last?.avgMs)}
            detail={
              last?.p95Ms != null ? (
                <StatDetail label="Typical worst-case">{`${fmtMs(windowed ? last.wP95Ms : last.p95Ms)} p95`}</StatDetail>
              ) : undefined
            }
            chart={<TrendLine values={series.map((p) => p.avgMs)} />}
          />
          <StatCard
            icon={<AlertTriangle />}
            title="Failed requests"
            subtitle="last interval"
            value={last ? fmtRate(last.errorRate) : "—"}
            badge={last ? (failing ? { status: "error", label: "failing" } : { status: "ok", label: "under 1%" }) : null}
            detail={worstErr ? <StatDetail label="Worst" aside={`${fmtDuration(worstErr.t)} in`}>{fmtRate(worstErr.errorRate)}</StatDetail> : undefined}
            chart={<ValueBars values={series.map((p) => p.errorRate)} status="error" />}
          />
        </div>
      </div>
    );
  }

  // ── finished ──
  const lat = summary.latency;
  const upperBound = summary.merged?.percentiles === "upper_bound";
  const steps = summary.steps ?? [];
  const slowestStep = [...steps].filter((s) => s.p95 != null).sort((a, b) => (b.p95 ?? 0) - (a.p95 ?? 0))[0];
  const worstStep = [...steps].filter((s) => (s.failedRate ?? 0) > 0).sort((a, b) => (b.failedRate ?? 0) - (a.failedRate ?? 0))[0];
  const failed = summary.failedRate > FAIL_RATE;
  const codes = codeClasses(summary.statusCodes);
  const hasCodes = codes.ok + codes.redirect + codes.client + codes.server > 0;

  const checkTotal = summary.checks.passes + summary.checks.fails;
  const worstCheck = (summary.checks.items ?? []).filter((c) => c.fails > 0).sort((a, b) => b.fails - a.fails)[0];

  const missed = goals.filter((g) => !g.ok);
  const goalStatus: Status | null = goals.length === 0 ? null : missed.length ? "error" : "ok";

  return (
    <div className="@container">
      <div className={grid}>
        
            <StatCard
              icon={<Users />}
              title="Traffic"
              subtitle={`${fmtDuration(summary.durationMs / 1000)}, up to ${fmtCount(summary.vusMax)} visitors`}
              value={fmtCount(summary.requests)}
              context="requests"
              detail={
                peakRps ? (
                  <StatDetail label="Peak" aside={`${fmtDuration(peakRps.t)} in`}>
                    {`${peakRps.rps.toFixed(1)} a second`}
                  </StatDetail>
                ) : undefined
              }
              chart={<TrendLine values={series.map((p) => p.rps)} />}
              footer={
                <>
                  <span className="tabular-nums">{summary.rps.toFixed(2)} a second avg</span>
                  <span className="tabular-nums">{fmtCount(summary.iterations)} iterations</span>
                  <span className="tabular-nums">{fmtBytes(summary.dataReceivedBytes)} received</span>
                </>
              }
              onClick={open("details")}
            />

        
            <StatCard
              icon={<Timer />}
              title="Typical worst-case"
              subtitle={upperBound ? "p95, highest machine" : "p95, 95 of 100 within"}
              value={fmtMs(lat.p95)}
              context={`avg ${fmtMs(lat.avg)}`}
              detail={
                slowestStep && steps.length > 1 ? (
                  <StatDetail label="Slowest" aside={`${fmtMs(slowestStep.p95)} p95`}>
                    {slowestStep.name}
                  </StatDetail>
                ) : lat.max != null ? (
                  <StatDetail label="Slowest request">{fmtMs(lat.max)}</StatDetail>
                ) : undefined
              }
              chart={<TrendLine values={p95s} />}
              footer={
                <>
                  <span className="tabular-nums">p90 {fmtMs(lat.p90)}</span>
                  <span className="tabular-nums">p99 {fmtMs(lat.p99)}</span>
                  <span className="tabular-nums">max {fmtMs(lat.max)}</span>
                  {!windowed && series.length > 0 && <span>line is since the start</span>}
                </>
              }
              onClick={open("requests")}
            />

        
            <StatCard
              icon={<AlertTriangle />}
              title="Failed requests"
              subtitle="did not get an answer, or got an error"
              value={fmtRate(summary.failedRate)}
              context={`${fmtCount(Math.round(summary.failedRate * summary.requests))} of ${fmtCount(summary.requests)}`}
              badge={failed ? { status: "error", label: "over 1%" } : summary.failedRate > 0 ? { status: "warn", label: "a few" } : { status: "ok", label: "none failed" }}
              detail={
                worstStep ? (
                  <StatDetail label="Worst" aside={fmtRate(worstStep.failedRate)}>
                    {worstStep.name}
                  </StatDetail>
                ) : worstErr ? (
                  <StatDetail label="Worst moment" aside={`${fmtDuration(worstErr.t)} in`}>
                    {fmtRate(worstErr.errorRate)}
                  </StatDetail>
                ) : undefined
              }
              chart={<ValueBars values={series.map((p) => p.errorRate)} status="error" />}
              footer={
                hasCodes ? (
                  <Legend
                    items={[
                      { status: "ok", label: "2xx", value: codes.ok },
                      { status: "info", label: "3xx", value: codes.redirect },
                      { status: "warn", label: "4xx", value: codes.client },
                      { status: "error", label: "5xx / none", value: codes.server },
                    ]}
                  />
                ) : (
                  <span className="tabular-nums">
                    {errIntervals === 0 ? "no interval with errors" : `${errIntervals} interval${errIntervals === 1 ? "" : "s"} with errors`}
                  </span>
                )
              }
              onClick={open("requests")}
            />

        
            <StatCard
              icon={<ListChecks />}
              title="Unexpected responses"
              subtitle="checks on what came back"
              value={checkTotal === 0 ? "—" : fmtRate(summary.checks.fails / checkTotal)}
              context={checkTotal === 0 ? "no checks in this test" : `${fmtCount(summary.checks.fails)} of ${fmtCount(checkTotal)} checks`}
              badge={checkTotal === 0 ? null : summary.checks.fails ? { status: "warn", label: "some failed" } : { status: "ok", label: "all passed" }}
              detail={
                worstCheck ? (
                  <StatDetail label="Worst" aside={`${fmtCount(worstCheck.fails)} failed`}>
                    {worstCheck.name}
                  </StatDetail>
                ) : undefined
              }
              chart={
                checkTotal > 0 ? (
                  <SegmentBar
                    parts={[
                      { status: "ok", value: summary.checks.passes },
                      { status: "warn", value: summary.checks.fails },
                    ]}
                  />
                ) : undefined
              }
              footer={
                checkTotal > 0 ? (
                  <Legend
                    keepZero
                    items={[
                      { status: "warn", label: "failed", value: summary.checks.fails },
                      { status: "ok", label: "passed", value: summary.checks.passes },
                    ]}
                  />
                ) : undefined
              }
              onClick={summary.checks.fails > 0 || goals.length > 0 ? open("tests") : undefined}
            />

        
            <StatCard
              icon={<Target />}
              title="Goals"
              subtitle={run.isBaseline ? "this run is the baseline" : "what this test promised"}
              value={goals.length === 0 ? "—" : String(goals.length - missed.length)}
              context={goals.length === 0 ? "no goals set" : `of ${goals.length} met`}
              badge={goalStatus ? { status: goalStatus, label: missed.length ? `${missed.length} missed` : "all met" } : null}
              detail={
                missed[0] ? (
                  <StatDetail label="Missed" aside={missed[0].actual ?? undefined}>
                    {missed[0].sentence}
                  </StatDetail>
                ) : goals[0] ? (
                  <StatDetail label="Met" aside={goals[0].actual ?? undefined}>
                    {goals[0].sentence}
                  </StatDetail>
                ) : undefined
              }
              chart={goals.length ? <TickStrip items={goals.map((g) => (g.ok ? "ok" : "error"))} /> : undefined}
              footer={
                goals.length ? (
                  <Legend
                    keepZero
                    items={[
                      { status: "error", label: "missed", value: missed.length },
                      { status: "ok", label: "met", value: goals.length - missed.length },
                    ]}
                  />
                ) : (
                  <span>Add a goal to the test to get a pass or fail</span>
                )
              }
              onClick={goals.length ? open("tests") : undefined}
            />
      </div>
    </div>
  );
}

// ── In the browser: Core Web Vitals ─────────────────────────────────────────

type VitalKey = "lcp" | "inp" | "cls" | "fcp" | "ttfb";

/** Google's good / poor lines (web.dev) — the same ones the RUM pages rate by. */
const VITAL_DEFS: Array<{ key: VitalKey; title: string; subtitle: string; good: number; poor: number; score?: boolean }> = [
  { key: "lcp", title: "Largest paint", subtitle: "LCP — the main content shown", good: 2500, poor: 4000 },
  { key: "inp", title: "Response to input", subtitle: "INP — page answers a click or key", good: 200, poor: 500 },
  { key: "cls", title: "Layout shift", subtitle: "CLS — how much the page moved", good: 0.1, poor: 0.25, score: true },
  { key: "fcp", title: "First paint", subtitle: "FCP — first thing shown", good: 1800, poor: 3000 },
  { key: "ttfb", title: "First byte", subtitle: "TTFB — server starts answering", good: 800, poor: 1800 },
];

const rate = (v: number, d: { good: number; poor: number }): Status => (v <= d.good ? "ok" : v <= d.poor ? "warn" : "error");
const RATE_WORD: Record<string, string> = { ok: "good", warn: "needs work", error: "poor" };

/**
 * Where a figure lands against its good/poor lines: three faint zones, a solid
 * marker for p75 (what the rating is) and a thin one for p95 (the tail). The scale
 * runs to 1.5× the poor line, so a value past it pins to the end rather than
 * squeezing the zones flat.
 */
function ThresholdBar({ p75, p95, good, poor }: { p75: number | null; p95: number | null; good: number; poor: number }) {
  const end = Math.max(poor * 1.5, (p75 ?? 0) * 1.05);
  const at = (v: number) => `${Math.min(100, (v / end) * 100)}%`;
  return (
    <div aria-hidden className="relative h-5">
      <div className="absolute inset-x-0 top-1/2 flex h-1.5 -translate-y-1/2 overflow-hidden rounded-full">
        <span className="bg-ok/25" style={{ width: at(good) }} />
        <span className="bg-warn/25" style={{ width: `calc(${at(poor)} - ${at(good)})` }} />
        <span className="flex-1 bg-error/25" />
      </div>
      {p95 != null && (
        <span className={cn("absolute top-1/2 h-3 w-px -translate-y-1/2 opacity-60", statusBgClass(rate(p95, { good, poor })))} style={{ left: at(p95) }} />
      )}
      {p75 != null && (
        <span
          className={cn("absolute top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card", statusBgClass(rate(p75, { good, poor })))}
          style={{ left: at(p75) }}
        />
      )}
    </div>
  );
}

export function BrowserVitalCards({ vitals }: { vitals: Record<VitalKey, { p75: number | null; avg: number | null; med: number | null; p95: number | null; max: number | null } | null> }) {
  return (
    <div className="@container">
      <div className={grid}>
        {VITAL_DEFS.map((d) => {
          const s = vitals[d.key];
          const fmt = (v: number | null | undefined) => (v == null ? "—" : d.score ? v.toFixed(3) : fmtMs(v));
          const p75 = s?.p75 ?? null;
          const st = p75 == null ? null : rate(p75, d);
          return (
            <StatCard
              key={d.key}
              icon={<Gauge />}
              title={d.title}
              subtitle={d.subtitle}
              value={fmt(p75)}
              context={p75 == null ? "not reported" : "p75"}
              badge={st ? { status: st, label: RATE_WORD[st]! } : null}
              detail={
                s?.p95 != null ? (
                  <StatDetail label="Slowest 5%" aside={s.max != null ? `max ${fmt(s.max)}` : undefined}>
                    {`${fmt(s.p95)} or more`}
                  </StatDetail>
                ) : undefined
              }
              chart={p75 != null ? <ThresholdBar p75={p75} p95={s?.p95 ?? null} good={d.good} poor={d.poor} /> : undefined}
              footer={
                <>
                  <span className="tabular-nums">good ≤ {fmt(d.good)}</span>
                  <span className="tabular-nums">poor &gt; {fmt(d.poor)}</span>
                  {s?.med != null && <span className="tabular-nums">median {fmt(s.med)}</span>}
                </>
              }
            />
          );
        })}
      </div>
    </div>
  );
}
