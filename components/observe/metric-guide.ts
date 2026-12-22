// What each metric on a monitored service actually MEANS, in the words someone
// writing their first alert rule needs.
//
// The rule editor used to show metric keys and nothing else, which is fine if you
// already know that `up` is a 0/1 flag and not a percentage — and a trap if you
// don't: `up < 2` is a rule that fires forever, and the editor happily saved it.
// So this module answers three questions per metric:
//
//   1. what is this number      → `meaning` + `sample`
//   2. what values can it take  → `range`, narrowed by the chosen aggregate
//   3. which direction is bad   → `direction`, and a `suggestion` that is usually right
//
// Everything is derived from what the service already stores — the metric's
// `expr`, `unit` and `label` — so a service with hand-written metrics degrades to
// a unit-shaped description instead of a wrong one. Nothing here is fetched.

import type { MetricDef, MetricUnit, MonitoredService } from "@/lib/api/endpoints/observe";
import type { AlertOperator, MetricConditionAgg } from "@/lib/api/endpoints/alerts";

/** Which way is trouble. `info` = neither end is inherently bad. */
export type MetricDirection = "high-bad" | "low-bad" | "info";

export interface MetricRange {
  min: number | null;
  max: number | null;
  /** integers only — a 0/1 flag or a counter, never 0.5 */
  discrete?: boolean;
}

/** A rule shape that is usually right for this metric, offered as one click. */
export interface MetricSuggestion {
  agg: MetricConditionAgg;
  window: string;
  operator: AlertOperator;
  threshold: number;
  forDuration: string;
  /** the rule read back as a sentence, so the button is not a black box */
  reads: string;
}

export interface MetricGuide {
  key: string;
  label: string;
  /** one sentence: what the number is */
  meaning: string;
  /** what a single raw sample looks like before aggregation */
  sample: string | null;
  /** suffix for the threshold box — "%", "ms", "bytes", "checks" */
  unitLabel: string;
  range: MetricRange | null;
  direction: MetricDirection;
  suggestion: MetricSuggestion | null;
}

const UNIT_LABEL: Record<MetricUnit, string> = {
  none: "",
  percent: "%",
  ms: "milliseconds",
  s: "seconds",
  bytes: "bytes",
  ops: "per second",
  count: "count",
} as Record<MetricUnit, string>;

function unitLabel(unit: MetricUnit | undefined): string {
  return (unit && UNIT_LABEL[unit]) ?? "";
}

/**
 * The probe fields the platform records itself (`HTTP_PROBE_FIELDS` server-side).
 * These are the ones a beginner meets first, because a URL is all it takes to
 * create the service that collects them.
 */
function fromProbeExpr(expr: string): Partial<MetricGuide> | null {
  const e = expr.toLowerCase();

  if (e.includes("probe.up") || e.includes("probe_success")) {
    return {
      meaning: "Whether the check passed — the response matched the expected status, and the body match if you set one.",
      sample: "1 for a passing check, 0 for a failing one — so an average is the share that passed (1 = all good, 0 = all failed).",
      range: { min: 0, max: 1 },
      direction: "low-bad",
      suggestion: {
        agg: "avg",
        window: "5m",
        operator: "<",
        threshold: 1,
        forDuration: "5m",
        reads: "a check failed in the last 5 minutes, and it stayed broken for 5 minutes",
      },
    };
  }

  if (e.includes("probe.down")) {
    return {
      meaning: "Failed checks — the inverse of availability.",
      sample: "1 for a failing check, 0 for a passing one. Summed, it is how many checks failed in the window.",
      range: { min: 0, max: null, discrete: true },
      direction: "high-bad",
      suggestion: {
        agg: "sum",
        window: "15m",
        operator: ">",
        threshold: 2,
        forDuration: "0s",
        reads: "more than 2 checks failed in the last 15 minutes",
      },
    };
  }

  if (e.includes("probe.checks")) {
    return {
      meaning: "How many times we checked — one document per check, which is what uptime is measured against.",
      sample: "always 1 per check, so a sum is the number of checks in the window.",
      range: { min: 0, max: null, discrete: true },
      direction: "info",
      suggestion: {
        agg: "count",
        window: "15m",
        operator: "<",
        threshold: 1,
        forDuration: "0s",
        reads: "no check ran at all in 15 minutes — the monitoring itself stopped",
      },
    };
  }

  if (e.includes("probe.status")) {
    return {
      meaning: "The HTTP status code the target answered with.",
      sample: "200, 301, 404, 500 … the raw code. Averaging codes is meaningless — use “newest sample”.",
      range: { min: 100, max: 599, discrete: true },
      direction: "info",
      suggestion: {
        agg: "last",
        window: "5m",
        operator: ">=",
        threshold: 500,
        forDuration: "0s",
        reads: "the newest response was a server error (5xx)",
      },
    };
  }

  if (e.includes("probe.latency") || e.includes("latency_ms")) {
    return {
      meaning: "How long the request took, start to last byte.",
      sample: "milliseconds per check. p95 answers “the slow ones”, average hides them.",
      range: { min: 0, max: null },
      direction: "high-bad",
      suggestion: {
        agg: "p95",
        window: "15m",
        operator: ">",
        // stands in only when the caller passes no service — `describeMetric`
        // replaces it with the SLO the operator already declared
        threshold: 1000,
        forDuration: "10m",
        reads: "the slowest 5% of requests took over 1 second for 10 minutes",
      },
    };
  }

  if (e.includes("probe.bytes")) {
    return {
      meaning: "Size of the response body.",
      sample: "bytes per check. A sudden collapse usually means an error page replaced the real one.",
      range: { min: 0, max: null },
      direction: "info",
      suggestion: {
        agg: "avg",
        window: "15m",
        operator: "<",
        threshold: 1000,
        forDuration: "0s",
        reads: "the page shrank below 1 KB — probably an error page, not the site",
      },
    };
  }

  if (e.includes("probe.content_match")) {
    return {
      meaning: "Whether the text you told us to look for was in the response.",
      sample: "1 when the string was found, 0 when it was not.",
      range: { min: 0, max: 1 },
      direction: "low-bad",
      suggestion: {
        agg: "min",
        window: "15m",
        operator: "<",
        threshold: 1,
        forDuration: "5m",
        reads: "the expected text went missing from the page",
      },
    };
  }

  return null;
}

/** PLAN_7 telemetry expressions — `count()`, `rate(...)`, `p95(durationMs)`, `avg(field)`. */
function fromTelemetryExpr(expr: string): Partial<MetricGuide> | null {
  const e = expr.toLowerCase().replace(/\s+/g, "");

  if (e.startsWith("rate(")) {
    return {
      meaning: `The share of records matching ${expr.slice(5, -1) || "the filter"} — a ratio, not a percentage.`,
      sample: "between 0 and 1. 0.05 means 5%.",
      range: { min: 0, max: 1 },
      direction: "high-bad",
      suggestion: {
        agg: "avg",
        window: "15m",
        operator: ">",
        threshold: 0.05,
        forDuration: "10m",
        reads: "more than 5% of records matched for 10 minutes",
      },
    };
  }

  if (e.startsWith("count(")) {
    return {
      meaning: "How many records arrived in the window.",
      sample: "a whole number, and 0 is a real answer — “nothing arrived” is itself alertable.",
      range: { min: 0, max: null, discrete: true },
      direction: "high-bad",
      suggestion: {
        agg: "sum",
        window: "5m",
        operator: ">",
        threshold: 10,
        forDuration: "5m",
        reads: "more than 10 in every 5-minute window, sustained",
      },
    };
  }

  if (e.startsWith("p95(") || e.startsWith("p99(") || e.includes("duration")) {
    return {
      meaning: "How long the operation took.",
      sample: "milliseconds per span. The percentile is taken over the window's spans.",
      range: { min: 0, max: null },
      direction: "high-bad",
      suggestion: {
        agg: "p95",
        window: "15m",
        operator: ">",
        threshold: 1000,
        forDuration: "10m",
        reads: "the slow tail passed 1 second for 10 minutes",
      },
    };
  }

  if (e.startsWith("avg(")) {
    const field = expr.slice(4, -1);
    const isUtilization = /utili[sz]ation|percent|usage/.test(field);
    return {
      meaning: `Average of ${field || "the field"} across the window.`,
      sample: isUtilization
        ? "utilization arrives as 0–1 from OpenTelemetry, so 0.9 is 90%."
        : "whatever the instrument reports, averaged.",
      range: isUtilization ? { min: 0, max: 1 } : null,
      direction: "high-bad",
      suggestion: isUtilization
        ? {
            agg: "avg",
            window: "15m",
            operator: ">",
            threshold: 0.9,
            forDuration: "10m",
            reads: "above 90% for 10 minutes — sustained, not a spike",
          }
        : null,
    };
  }

  return null;
}

/** Last resort: the unit alone still says something true. */
function fromUnit(def: MetricDef): Partial<MetricGuide> {
  switch (def.unit) {
    case "percent":
      return {
        meaning: "A percentage.",
        sample: "0–100.",
        range: { min: 0, max: 100 },
        direction: "high-bad",
      };
    case "ms":
      return { meaning: "A duration in milliseconds.", sample: null, range: { min: 0, max: null }, direction: "high-bad" };
    case "s":
      return { meaning: "A duration in seconds.", sample: null, range: { min: 0, max: null }, direction: "high-bad" };
    case "bytes":
      return { meaning: "A size in bytes.", sample: null, range: { min: 0, max: null }, direction: "info" };
    case "ops":
      return { meaning: "A rate — events per second.", sample: null, range: { min: 0, max: null }, direction: "info" };
    case "count":
      return {
        meaning: "A count of things.",
        sample: "a whole number; 0 is a real answer.",
        range: { min: 0, max: null, discrete: true },
        direction: "high-bad",
      };
    default:
      return { meaning: "A number this service collects.", sample: null, range: null, direction: "info" };
  }
}

/** The three reserved keys the SLO summary and computed status read by name. */
const RESERVED_MEANING: Record<string, string> = {
  requests: "Traffic — how much this service handled.",
  errors: "Failures — what went wrong.",
  latency: "Speed — how long it took.",
  up: "Availability — whether it answered at all.",
};

/**
 * Everything the rule editor needs to explain one metric.
 *
 * `service` is optional and only sharpens the suggestion: a latency rule should
 * be proposed at the SLO the operator already declared, not at a number this
 * file invented.
 */
export function describeMetric(
  key: string,
  def: MetricDef | undefined,
  service?: Pick<MonitoredService, "slo"> | null,
): MetricGuide {
  const expr = def?.expr ?? "";
  const fallbackDef: MetricDef = def ?? { expr, unit: "none", agg: "avg" };
  const derived = fromProbeExpr(expr) ?? fromTelemetryExpr(expr) ?? fromUnit(fallbackDef);

  const guide: MetricGuide = {
    key,
    label: def?.label ?? key,
    meaning: def?.description ?? derived.meaning ?? "A number this service collects.",
    sample: derived.sample ?? null,
    unitLabel: unitLabel(def?.unit),
    range: derived.range ?? null,
    direction: derived.direction ?? "info",
    suggestion: derived.suggestion ?? null,
  };

  // Reserved keys carry a headline meaning on top of whatever the expression is,
  // because "errors" mapped to a custom expression is still the errors number the
  // SLO reads.
  const reserved = RESERVED_MEANING[key];
  if (reserved && !def?.description) guide.meaning = `${reserved} ${guide.meaning}`;

  // Pull the proposed threshold from the SLO the operator already set.
  if (guide.suggestion && service?.slo) {
    if (key === "latency" || expr.includes("latency")) {
      guide.suggestion = {
        ...guide.suggestion,
        threshold: service.slo.p95LatencyMs,
        reads: `the slowest 5% of requests went over the ${service.slo.p95LatencyMs} ms SLO for 10 minutes`,
      };
    }
  }

  return guide;
}

/**
 * The range **after** the aggregate is applied — the part that makes a threshold
 * warning trustworthy rather than nagging.
 *
 * A 0/1 flag averaged still lands in 0–1, but the same flag summed is a counter,
 * and `count` never measures the metric at all: it counts how many samples
 * arrived. Getting this wrong in either direction is worse than saying nothing,
 * so an unknown range returns null and the editor stays quiet.
 */
export function rangeForAgg(guide: MetricGuide, agg: MetricConditionAgg): MetricRange | null {
  if (agg === "count") return { min: 0, max: null, discrete: true };
  if (!guide.range) return null;
  if (agg === "sum") return { min: guide.range.min, max: null, discrete: guide.range.discrete };
  return guide.range;
}

/**
 * Is this threshold reachable from both sides?
 *
 * A rule whose comparison can never be false is not an alert — it is a stuck
 * notification, and it never auto-resolves either. A rule whose comparison can
 * never be true is silence dressed up as coverage. Both are caught here, before
 * the rule is saved, using the range above.
 */
export function thresholdWarning(
  range: MetricRange | null,
  operator: AlertOperator,
  threshold: number,
): string | null {
  if (!range || !Number.isFinite(threshold)) return null;
  const { min, max } = range;
  const span =
    min !== null && max !== null ? `${min}–${max}` : min !== null ? `${min} or above` : `up to ${max}`;

  const alwaysTrue =
    (operator === "<" && max !== null && threshold > max) ||
    (operator === "<=" && max !== null && threshold >= max) ||
    (operator === ">" && min !== null && threshold < min) ||
    (operator === ">=" && min !== null && threshold <= min);
  if (alwaysTrue) {
    return `This value is always ${span}, so "${operator} ${threshold}" is true no matter what. The rule would fire immediately and never resolve.`;
  }

  const neverTrue =
    (operator === "<" && min !== null && threshold <= min) ||
    (operator === "<=" && min !== null && threshold < min) ||
    (operator === ">" && max !== null && threshold >= max) ||
    (operator === ">=" && max !== null && threshold > max) ||
    ((operator === "==" || operator === "!=") &&
      ((min !== null && threshold < min) || (max !== null && threshold > max)));
  if (neverTrue) {
    return operator === "!="
      ? `This value is always ${span}, so "!= ${threshold}" is true no matter what — the rule would never resolve.`
      : `This value is always ${span}, so "${operator} ${threshold}" can never happen. The rule would never fire.`;
  }

  return null;
}

/** "0 – 1", "0 or above", "100 – 599" — the range shown as a chip. */
export function rangeLabel(range: MetricRange | null): string | null {
  if (!range) return null;
  if (range.min !== null && range.max !== null) return `${range.min} – ${range.max}`;
  if (range.min !== null) return `${range.min} or above`;
  if (range.max !== null) return `up to ${range.max}`;
  return null;
}

export const DIRECTION_LABEL: Record<MetricDirection, string> = {
  "high-bad": "higher is worse",
  "low-bad": "lower is worse",
  info: "neither end is inherently bad",
};

/**
 * How a threshold is TYPED for this metric — the answer to "is it 0–1 or 0–100?".
 *
 * A share stored as 0–1 (error rate, check pass rate, utilization) is typed as a
 * percentage: the box shows 80 %, the rule stores 0.8. Nobody has to know which
 * scale the collector picked. `factor` converts stored → shown.
 */
export interface ThresholdScale {
  /** shown = stored × factor */
  factor: number;
  /** what sits right of the box: "%", "ms", "checks" — never empty when known */
  suffix: string;
  /** one sentence under the box: the range, and what a typed number means */
  hint: string;
  /** the shown range, for the "did you mean" check */
  shownRange: MetricRange | null;
}

export function thresholdScale(guide: MetricGuide | null, agg: MetricConditionAgg): ThresholdScale {
  if (!guide) return { factor: 1, suffix: "", hint: "Pick a metric to see its scale.", shownRange: null };
  if (agg === "count") {
    return { factor: 1, suffix: "samples", hint: "How many samples arrived in the window — 0 means nothing was collected.", shownRange: { min: 0, max: null, discrete: true } };
  }
  const range = rangeForAgg(guide, agg);
  const isShare = !!range && range.min === 0 && range.max === 1 && !range.discrete;
  if (isShare) {
    return {
      factor: 100,
      suffix: "%",
      hint: "A share from 0% to 100%. Type it as a percentage — 80 means 80%. (Stored as 0.8.)",
      shownRange: { min: 0, max: 100 },
    };
  }
  const isFlag = !!range && range.min === 0 && range.max === 1 && range.discrete;
  if (isFlag) {
    return {
      factor: 1,
      suffix: "",
      hint: "Only 1 or 0: 1 means yes / passing, 0 means no / failing.",
      shownRange: range,
    };
  }
  if (guide.unitLabel === "%") {
    return { factor: 1, suffix: "%", hint: "A percentage from 0 to 100 — type 80 for 80%, not 0.8.", shownRange: range ?? { min: 0, max: 100 } };
  }
  const span = rangeLabel(range);
  const suffix = guide.unitLabel;
  return {
    factor: 1,
    suffix,
    hint:
      span || suffix
        ? `Measured in ${suffix || "plain numbers"}${span ? `, ${span}` : ""}.`
        : "This metric has no known unit — compare with its current value below.",
    shownRange: range,
  };
}

/** stored → what the box shows, without float noise (0.07 × 100 = 7, not 7.000000000000001) */
export function toShown(stored: string, scale: ThresholdScale): string {
  if (stored.trim() === "" || scale.factor === 1) return stored;
  const n = Number(stored);
  return Number.isFinite(n) ? String(Number((n * scale.factor).toFixed(6))) : stored;
}

/** what the box shows → stored */
export function toStored(shown: string, scale: ThresholdScale): string {
  if (shown.trim() === "" || scale.factor === 1) return shown;
  const n = Number(shown);
  return Number.isFinite(n) ? String(Number((n / scale.factor).toFixed(8))) : shown;
}

/**
 * The classic mistake, caught as it is typed: 0.8 into a percentage box, or 80
 * into a box whose current reading is 0.42. Returns the number they probably
 * meant (in SHOWN units), or null.
 */
export function didYouMean(shownThreshold: number, scale: ThresholdScale, currentShown: number | null): number | null {
  if (!Number.isFinite(shownThreshold) || shownThreshold === 0) return null;
  const max = scale.shownRange?.max ?? null;
  // a percentage box with a fraction typed into it
  if (max === 100 && shownThreshold > 0 && shownThreshold < 1) return Number((shownThreshold * 100).toFixed(4));
  // a 0–1 metric with no known scale, but its live value gives it away
  if (max === null && currentShown !== null && currentShown >= 0 && currentShown <= 1 && shownThreshold > 1 && shownThreshold <= 100) {
    return Number((shownThreshold / 100).toFixed(6));
  }
  return null;
}
