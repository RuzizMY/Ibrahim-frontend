"use client";

// Load testing, answered first. Every result screen opens with the same three
// questions — did it cope, why, what next — before any load-testing vocabulary.
// This file turns a run's numbers and goals into those sentences, so the landing
// page, the saved-tests list and the result page say the same thing about the
// same run.
import type { ReactNode } from "react";
import { CircleCheck, CircleAlert, CircleDashed, Loader2 } from "lucide-react";
import type {
  LoadTestRunBrief,
  LoadTestRunStatus,
  LoadTestSummary,
  LoadTestThreshold,
  LoadTestThresholdMetric,
} from "@/lib/api/endpoints/loadtests";
import { cn } from "@/lib/utils";
import { fmtCount, fmtMs } from "./shared";

export type Verdict = "ready" | "attention" | "incomplete" | "running";

export function runVerdict(status: LoadTestRunStatus): Verdict {
  if (status === "completed") return "ready";
  if (status === "threshold_failed") return "attention";
  if (status === "failed" || status === "cancelled" || status === "timeout") return "incomplete";
  return "running";
}

export const VERDICT_WORD: Record<Verdict, string> = {
  ready: "Ready",
  attention: "Needs attention",
  incomplete: "Test incomplete",
  running: "Running",
};

const VERDICT_TONE: Record<Verdict, { icon: typeof CircleCheck; text: string; ring: string }> = {
  ready: { icon: CircleCheck, text: "text-ok", ring: "border-ok/15 bg-ok/10" },
  attention: { icon: CircleAlert, text: "text-error", ring: "border-error/15 bg-error/10" },
  incomplete: { icon: CircleDashed, text: "text-warn", ring: "border-warn/15 bg-warn/10" },
  running: { icon: Loader2, text: "text-deploy", ring: "border-deploy/15 bg-deploy/10" },
};

const pct = (value: number): string => {
  if (value === 0) return "0%";
  if (value < 1) return `${value.toFixed(2)}%`;
  return `${value % 1 === 0 ? value : value.toFixed(1)}%`;
};

/** "About 7 in every 100 requests failed" — a 0..1 failure share, in words. */
export function failedInWords(rate: number): string {
  if (rate <= 0) return "No requests failed";
  const per100 = rate * 100;
  if (per100 < 1) return `Fewer than 1 in every 100 requests failed (${pct(per100)})`;
  return `About ${Math.round(per100)} in every 100 requests failed (${pct(per100)})`;
}

/** "95 out of every 100 requests finished within 840 ms" */
export const p95InWords = (ms: number | null | undefined): string =>
  ms == null ? "Response times were not reported" : `95 out of every 100 requests finished within ${fmtMs(ms)}`;

export const succeededShare = (summary: LoadTestSummary): string => pct(Math.max(0, 100 - summary.failedRate * 100));

const LATENCY_SHARE: Partial<Record<LoadTestThresholdMetric, string>> = {
  p50: "Half of all requests",
  p90: "90 out of every 100 requests",
  p95: "95 out of every 100 requests",
  p99: "99 out of every 100 requests",
};

const VITAL_PHRASE: Partial<Record<LoadTestThresholdMetric, string>> = {
  lcp: "Pages show their main content",
  fcp: "Pages start to appear",
  ttfb: "The server starts answering",
  inp: "Pages react to a click or key",
};

/** A goal in the words a person would set it: "95 out of every 100 requests finish within 2s". */
export function goalSentence(t: LoadTestThreshold): string {
  const below = t.op.startsWith("<");
  const share = LATENCY_SHARE[t.metric];
  if (share) return below ? `${share} finish within ${fmtMs(t.value)}` : `${share} take longer than ${fmtMs(t.value)}`;
  const vital = VITAL_PHRASE[t.metric];
  if (vital) return `${vital} ${below ? "within" : "after"} ${fmtMs(t.value)}`;
  switch (t.metric) {
    case "avg":
      return `Requests take ${below ? "under" : "over"} ${fmtMs(t.value)} on average`;
    case "max":
      return below ? `No request takes longer than ${fmtMs(t.value)}` : `The slowest request takes over ${fmtMs(t.value)}`;
    case "error_rate":
      return below ? `Fewer than ${pct(t.value)} of requests fail` : `More than ${pct(t.value)} of requests fail`;
    case "checks_rate":
      return below
        ? `Fewer than ${pct(t.value)} of responses are what we expected`
        : `At least ${pct(t.value)} of responses are what we expected`;
    case "rps":
      return `The app handles ${below ? "fewer" : "more"} than ${t.value} requests a second`;
    case "cls":
      return `The page layout ${below ? "barely moves" : "moves"} while loading (shift ${below ? "below" : "above"} ${t.value})`;
    default:
      return `${t.metric} ${t.op} ${t.value}`;
  }
}

/** What the run actually measured for a goal's metric, in the goal's own unit. */
export function goalActual(t: LoadTestThreshold, summary: LoadTestSummary | null): string | null {
  if (!summary) return null;
  const l = summary.latency;
  const latency: Partial<Record<LoadTestThresholdMetric, number | null>> = {
    p50: l.med,
    p90: l.p90,
    p95: l.p95,
    p99: l.p99,
    avg: l.avg,
    max: l.max,
  };
  if (t.metric in latency) {
    const v = latency[t.metric];
    return v == null ? null : `measured ${fmtMs(v)}`;
  }
  if (t.metric === "error_rate") return failedInWords(summary.failedRate);
  if (t.metric === "checks_rate") {
    const total = summary.checks.passes + summary.checks.fails;
    return total === 0 ? null : `${pct((summary.checks.passes / total) * 100)} were as expected`;
  }
  if (t.metric === "rps") return `handled ${summary.rps.toFixed(1)} a second`;
  const vital = summary.browser?.vitals[t.metric as "lcp" | "fcp" | "ttfb" | "inp" | "cls"];
  if (vital?.p75 != null) return t.metric === "cls" ? `measured ${vital.p75.toFixed(3)}` : `measured ${fmtMs(vital.p75)}`;
  return null;
}

const LABEL_METRIC: Record<string, LoadTestThresholdMetric> = {
  p50: "p50",
  p90: "p90",
  p95: "p95",
  p99: "p99",
  average: "avg",
  max: "max",
  "error rate": "error_rate",
  "checks passing": "checks_rate",
  "requests/s": "rps",
  "LCP (p75)": "lcp",
  "FCP (p75)": "fcp",
  "TTFB (p75)": "ttfb",
  "INP (p75)": "inp",
  "CLS (p75)": "cls",
};

/**
 * The server labels a builder goal the way the reader wrote it ("p95 < 500ms",
 * "error rate < 1%"), so a run that arrives without its definition — every row
 * of a list — can still be read back as a goal.
 */
export function parseGoalLabel(label: string): LoadTestThreshold | null {
  const m = /^(.+?) (<=|>=|<|>) ([\d.]+)(ms|%)?$/.exec(label.trim());
  const metric = m ? LABEL_METRIC[m[1]] : undefined;
  if (!m || !metric) return null;
  return { metric, op: m[2] as LoadTestThreshold["op"], value: Number(m[3]) };
}

export interface GoalResult {
  sentence: string;
  actual: string | null;
  ok: boolean;
}

/**
 * The run's goals as sentences. A builder test reports its goals in the order it
 * declared them, so they pair with the definition by index; a script names its
 * own, which are shown as written.
 */
export function goalResults(
  run: LoadTestRunBrief & { definition?: { thresholds: LoadTestThreshold[] } },
  declared?: LoadTestThreshold[],
): GoalResult[] {
  const results = run.thresholds ?? [];
  const defs = declared ?? run.definition?.thresholds ?? [];
  const paired = run.mode === "builder" && defs.length === results.length;
  return results.map((r, i) => {
    const def = paired ? defs[i] : run.mode === "builder" ? (parseGoalLabel(r.label) ?? undefined) : undefined;
    return def
      ? { sentence: goalSentence(def), actual: goalActual(def, run.summary), ok: r.ok }
      : { sentence: r.label, actual: null, ok: r.ok };
  });
}

const STOPPED_WHY: Partial<Record<LoadTestRunStatus, string>> = {
  failed: "the test could not finish, so there is no result to judge",
  cancelled: "it was stopped before it finished, so there is no final result",
  timeout: "it ran past its planned length and was stopped",
};

export interface RunAnswer {
  verdict: Verdict;
  title: string;
  lines: string[];
}

/** The one-paragraph answer a result opens with. */
export function runAnswer(run: LoadTestRunBrief, goals: GoalResult[]): RunAnswer {
  const verdict = runVerdict(run.status);
  const s = run.summary;
  const visitors = s ? `${fmtCount(s.vusMax)} simulated visitor${s.vusMax === 1 ? "" : "s"}` : null;
  if (verdict === "running") {
    return { verdict, title: "Test in progress", lines: ["Results appear here as the simulated visitors arrive."] };
  }
  if (verdict === "incomplete") {
    return {
      verdict,
      title: `Test incomplete — ${STOPPED_WHY[run.status] ?? "there is no result"}`,
      lines: run.error ? [run.error] : ["Check the setup and run it again."],
    };
  }
  const missed = goals.filter((g) => !g.ok);
  const lines: string[] = [];
  if (verdict === "attention") {
    for (const g of missed.slice(0, 2)) lines.push(`${g.actual ? `${upperFirst(g.actual)}. ` : ""}Your goal: ${lowerFirst(g.sentence)}.`);
    if (missed.length > 2) lines.push(`${missed.length - 2} more goal${missed.length - 2 === 1 ? " was" : "s were"} missed.`);
    const held = goals.filter((g) => g.ok);
    if (held[0]) lines.push(`Met: ${lowerFirst(held[0].sentence)}.`);
    return {
      verdict,
      title: `Needs attention — the app missed ${missed.length === 1 ? "a traffic goal" : `${missed.length} traffic goals`}`,
      lines: [visitors ? `At ${visitors}:` : "", ...lines].filter(Boolean),
    };
  }
  if (s) {
    lines.push(`${succeededShare(s)} of requests succeeded.`);
    lines.push(`${p95InWords(s.latency.p95)}.`);
  }
  return {
    verdict,
    title: goals.length === 0 ? "Finished — no goals were set, so nothing was judged" : "Ready — the app met its traffic goals",
    lines: [visitors ? `Tested with ${visitors}.` : "", ...lines].filter(Boolean),
  };
}

const lowerFirst = (s: string): string => (s ? s[0].toLowerCase() + s.slice(1) : s);
const upperFirst = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The answer card: verdict, the sentences behind it, and what to do next. */
export function AnswerCard({ answer, meta, actions }: { answer: RunAnswer; meta?: ReactNode; actions?: ReactNode }) {
  const tone = VERDICT_TONE[answer.verdict];
  const Icon = tone.icon;
  return (
    <section className="surface-highlight rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border", tone.ring)}>
          <Icon className={cn("size-4", tone.text, answer.verdict === "running" && "animate-spin")} />
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <h2 className="text-base font-semibold tracking-tight text-foreground">{answer.title}</h2>
          {meta && <p className="text-xs text-fg-subtle">{meta}</p>}
          {answer.lines.length > 0 && (
            <ul className="space-y-0.5 text-[13px] text-muted-foreground">
              {answer.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
          {actions && <div className="flex flex-wrap gap-2 pt-2">{actions}</div>}
        </div>
      </div>
    </section>
  );
}
