// What panel to draw for the metrics somebody just picked.
//
// The panel editor asks six questions — type, series colours, unit, y-range,
// thresholds, size — and a service that maps twenty metrics makes every one of
// them twenty times. The answers are not arbitrary: a percentage belongs on a
// fixed 0–100 axis, a rate reads as an area, a 0/1 flag is a stat and not a
// gauge, a series called "limit" must never be stacked under the thing it
// limits, and a latency panel's red line is the SLO the operator already
// declared. All of that is derivable from the mapping the service already
// stores, so it is derived here rather than typed in twenty times.
//
// Deterministic and offline, the `MetricBrowser` precedent: this is a proposal a
// human accepts, never something written behind their back — `suggestPanel`
// returns the panel AND the `reasons` it chose, so the button is not a black box.
// Nothing here fetches, and a metric it cannot read degrades to the neutral
// answer (a line, auto axis, no threshold) instead of a confident wrong one.

import type {
  MetricDef,
  MetricMapping,
  MonitoredService,
  PanelColor,
  PanelConfig,
  PanelThreshold,
  PanelType,
  MetricUnit,
} from "@/lib/api/endpoints/observe";
import { describeMetric } from "./metric-guide";
import { metricLabel, newPanelId } from "./panel-utils";

export interface PanelSuggestion {
  panel: PanelConfig;
  /** one short line per decision, shown beside the Apply button */
  reasons: string[];
  /** something the shape cannot fix — mixed units on one axis */
  warning: string | null;
}

/** Series whose value is a ceiling, not a contribution: never stacked, drawn flat. */
const LIMIT_WORDS = /\b(max|limit|capacity|total|quota|allowed|size)\b/i;
/** Series that mean something went wrong: coloured as trouble, never as the headline. */
const BAD_WORDS = /\b(error|errors|fail|failed|failure|abort|aborted|refus|reject|drop|dropped|denied|timeout|slow|lock|wait|waits|evict|miss|misses|breach|down|stale|retry|retries|5xx)\b/i;
/** Series that mean pressure rather than a fault — warned about, not alarmed. */
const WARN_WORDS = /\b(pending|queue|queued|backlog|lag|behind|idle|dirty|disk|throttl|restart)\b/i;

function words(key: string, def: MetricDef | undefined): string {
  return `${key} ${def?.label ?? ""} ${def?.description ?? ""}`.replace(/[_.]/g, " ");
}

function isLimit(key: string, def: MetricDef | undefined): boolean {
  // `agg: last` alone is not enough — uptime is a last-valued counter, not a ceiling
  return LIMIT_WORDS.test(words(key, def));
}

/** Colour by what the number MEANS, so red is a fault and nothing else. */
function colorFor(key: string, def: MetricDef | undefined, index: number): PanelColor {
  const w = words(key, def);
  if (isLimit(key, def)) return "slate";
  if (BAD_WORDS.test(w)) return "red";
  if (WARN_WORDS.test(w)) return "amber";
  const rotation: PanelColor[] = ["primary", "emerald", "sky", "violet", "pink"];
  return rotation[index % rotation.length];
}

/** The unit every selected metric agrees on, or null when they disagree. */
function sharedUnit(keys: string[], mapping: MetricMapping): MetricUnit | null {
  const units = new Set(keys.map((k) => mapping[k]?.unit ?? "none"));
  return units.size === 1 ? ([...units][0] as MetricUnit) : null;
}

function titleFor(keys: string[], mapping: MetricMapping): string {
  if (keys.length === 1) return metricLabel(keys[0], mapping[keys[0]]);
  const labels = keys.map((k) => metricLabel(k, mapping[k]));
  // "Bytes in/s" + "Bytes out/s" → "Bytes"; nothing in common → the first two
  const first = labels[0].split(/\s+/);
  let shared = 0;
  while (
    shared < first.length &&
    labels.every((l) => l.split(/\s+/)[shared]?.toLowerCase() === first[shared].toLowerCase())
  ) {
    shared++;
  }
  if (shared > 0) return first.slice(0, shared).join(" ");
  return labels.length === 2 ? `${labels[0]} vs ${labels[1]}` : labels[0];
}

interface Shape {
  type: PanelType;
  w: number;
  h: number;
  reason: string;
}

/**
 * Pick the form. One number that does not move between scrapes is a stat; a
 * percentage with both ends known is a gauge; a rate is an area; everything
 * plotted against everything else is a line.
 */
function shapeFor(keys: string[], mapping: MetricMapping, unit: MetricUnit | null): Shape {
  const multi = keys.length > 1;
  const def = mapping[keys[0]];
  const guide = describeMetric(keys[0], def);

  if (!multi) {
    // a 0/1 flag has no useful axis — a gauge of it reads as "50% up"
    if (guide.range?.discrete && guide.range.max === 1) {
      return { type: "stat", w: 4, h: 6, reason: "A 0/1 flag has no axis worth drawing, so it reads as a single value." };
    }
    if (def?.agg === "last" && unit !== "percent") {
      return { type: "stat", w: 4, h: 6, reason: "Kept as the last value rather than averaged, so the current number is the answer." };
    }
    if (unit === "percent" && guide.range?.max === 100) {
      return { type: "gauge", w: 4, h: 6, reason: "A percentage with both ends known fills a gauge." };
    }
    if (unit === "ops" || unit === "bytes") {
      return { type: "area", w: 6, h: 8, reason: "A rate reads as filled area — the shape is the volume." };
    }
    return { type: "line", w: 6, h: 8, reason: "Plotted over time as a line." };
  }

  if (keys.length >= 4) {
    return { type: "line", w: 12, h: 8, reason: `${keys.length} series need the full width to stay legible.` };
  }
  if (unit === "ops" || unit === "bytes" || unit === "count") {
    return { type: "line", w: 6, h: 8, reason: "Several series compared against each other, so lines rather than fills." };
  }
  return { type: "line", w: 6, h: 8, reason: "Plotted over time as a line." };
}

/**
 * Stacking claims the series ADD UP. That is true for a breakdown of one total
 * and false for anything measured against a ceiling, so a limit series or a
 * percentage turns it off — a stacked percent panel would run to 300%.
 */
function stackFor(keys: string[], mapping: MetricMapping, unit: MetricUnit | null): boolean {
  if (keys.length < 2) return false;
  if (unit === "percent" || unit === null) return false;
  if (unit === "ms" || unit === "s") return false; // durations do not sum into a total
  return !keys.some((k) => isLimit(k, mapping[k]));
}

/**
 * Thresholds are only drawn where the number they compare against is real: a
 * percentage has a known scale, and a latency panel has the SLO the operator
 * already set. Everything else gets none — a reference line at an invented value
 * is worse than no line, because it reads as a limit somebody chose.
 */
function thresholdsFor(
  keys: string[],
  mapping: MetricMapping,
  unit: MetricUnit | null,
  service?: Pick<MonitoredService, "slo"> | null,
): { thresholds: PanelThreshold[]; reason: string | null } {
  const guide = describeMetric(keys[0], mapping[keys[0]], service);
  if (unit === "percent" && guide.range?.max === 100) {
    if (guide.direction === "low-bad") {
      return { thresholds: [], reason: null };
    }
    return {
      thresholds: [
        { value: 70, color: "amber" },
        { value: 85, color: "red" },
      ],
      reason: "Percent bands at 70 and 85, the same ones the built-in templates use.",
    };
  }
  if (keys.length === 1 && (unit === "ms" || unit === "s") && service?.slo?.p95LatencyMs) {
    const value = unit === "s" ? service.slo.p95LatencyMs / 1000 : service.slo.p95LatencyMs;
    return {
      thresholds: [{ value, color: "red" }],
      reason: `Red line at the ${service.slo.p95LatencyMs} ms latency SLO this service already declares.`,
    };
  }
  return { thresholds: [], reason: null };
}

/**
 * Propose a whole panel for the metrics `keys`, keeping whatever the caller has
 * already decided (`base`) for id and position.
 */
export function suggestPanel(
  keys: string[],
  mapping: MetricMapping,
  opts: { base?: PanelConfig; existing?: PanelConfig[]; service?: Pick<MonitoredService, "slo"> | null } = {},
): PanelSuggestion | null {
  const picked = keys.filter((k) => k in mapping).slice(0, 8);
  if (picked.length === 0) return null;

  const reasons: string[] = [];
  const unit = sharedUnit(picked, mapping);
  const shape = shapeFor(picked, mapping, unit);
  reasons.push(shape.reason);

  const stacked = stackFor(picked, mapping, unit);
  if (stacked) reasons.push("Stacked, because these add up to one total.");

  const percentiles = picked.length === 1 && mapping[picked[0]]?.agg === "p95";
  if (percentiles) reasons.push("Drawn as p50 / p95 / p99 — the metric is aggregated at p95.");

  // Axis. A percentage is pinned to 0–100 so two panels of it are comparable;
  // everything with a floor of zero gets that floor, so a flat line near zero
  // does not fill the chart with noise. A mixed-unit panel gets no axis opinion.
  let min: number | undefined;
  let max: number | undefined;
  if (unit === "percent") {
    const guide = describeMetric(picked[0], mapping[picked[0]]);
    if (guide.range?.max === 100) {
      min = 0;
      max = 100;
      reasons.push("Axis pinned to 0–100 so panels of the same kind read alike.");
    }
  } else if (unit && unit !== "none") {
    min = 0;
    reasons.push("Axis starts at zero — none of these can go negative.");
  }

  const warning =
    unit === null
      ? "These metrics do not share a unit, so one y-axis cannot label both. Split them into two panels unless you only care about the shape."
      : null;

  const series = picked.map((key, i) => ({
    key,
    label: metricLabel(key, mapping[key]),
    color: colorFor(key, mapping[key], i),
  }));
  if (series.some((s) => s.color === "red")) reasons.push("Failure series drawn in red, limits in grey.");

  const { thresholds, reason: thresholdReason } = thresholdsFor(picked, mapping, unit, opts.service);
  if (thresholdReason) reasons.push(thresholdReason);

  const base = opts.base;
  const panel: PanelConfig = {
    id: base?.id ?? newPanelId(opts.existing ?? []),
    title: titleFor(picked, mapping),
    ...(base?.description ? { description: base.description } : {}),
    type: shape.type,
    series,
    ...(unit && unit !== "none" ? { unit } : {}),
    ...(min != null ? { min } : {}),
    ...(max != null ? { max } : {}),
    stacked,
    percentiles,
    thresholds,
    layout: { x: base?.layout.x ?? 0, y: base?.layout.y ?? 0, w: shape.w, h: shape.h },
  };

  return { panel, reasons, warning };
}

/** True when the draft already matches the proposal — the editor then stays quiet. */
export function matchesSuggestion(draft: PanelConfig, suggestion: PanelConfig): boolean {
  const shape = (p: PanelConfig) =>
    JSON.stringify({
      type: p.type,
      unit: p.unit ?? null,
      min: p.min ?? null,
      max: p.max ?? null,
      stacked: p.stacked,
      percentiles: p.percentiles,
      thresholds: p.thresholds,
      w: p.layout.w,
      h: p.layout.h,
      colors: p.series.map((s) => s.color ?? null),
    });
  return shape(draft) === shape(suggestion);
}
