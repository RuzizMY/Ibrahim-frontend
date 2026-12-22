"use client";

// Editor for a service's metric mapping — the "how many metrics do I want and
// what are they" half of a custom dashboard. Rows are ordered client-side; the
// API stores a keyed object, so `entriesToMapping` collapses them on save.

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertTriangle, Play, Plus, Trash2 } from "lucide-react";
import {
  EvalVerdict,
  METRIC_DND_MIME,
  type ExprEvaluator,
} from "@/components/observe/MetricBrowser";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type {
  MetricAgg,
  MetricDef,
  MetricMapping,
  MetricUnit,
  ScrapeDriver,
} from "@/lib/api/endpoints/observe";
import {
  MAX_METRICS_PER_SERVICE,
  METRIC_AGGS,
  METRIC_KEY_PATTERN,
  METRIC_UNITS,
} from "@/lib/api/endpoints/observe";

export interface MetricEntry {
  key: string;
  def: MetricDef;
}

export function mappingToEntries(mapping: MetricMapping | undefined): MetricEntry[] {
  return Object.entries(mapping ?? {}).map(([key, def]) => ({ key, def }));
}

export function entriesToMapping(entries: MetricEntry[]): MetricMapping {
  const out: MetricMapping = {};
  for (const e of entries) {
    const key = e.key.trim();
    const expr = e.def.expr.trim();
    if (!key || !expr) continue;
    out[key] = {
      expr,
      unit: e.def.unit,
      agg: e.def.agg,
      ...(e.def.label?.trim() ? { label: e.def.label.trim() } : {}),
    };
  }
  return out;
}

/** Row-level problems, keyed by index — blocks submit and annotates the field. */
export function validateEntries(entries: MetricEntry[]): Record<number, string> {
  const errors: Record<number, string> = {};
  const seen = new Map<string, number>();
  entries.forEach((e, i) => {
    const key = e.key.trim();
    // a wholly blank row is a row the user has not filled in yet, not an error —
    // entriesToMapping drops it
    if (!key && !e.def.expr.trim()) return;
    if (!key) {
      errors[i] = "Name required";
    } else if (!METRIC_KEY_PATTERN.test(key)) {
      errors[i] = "Lowercase letters, digits and _ only; must start with a letter";
    } else if (seen.has(key)) {
      errors[i] = "Duplicate name";
    } else if (!e.def.expr.trim()) {
      errors[i] = "Expression required";
    }
    seen.set(key, i);
  });
  return errors;
}

export const emptyMetricEntry = (): MetricEntry => ({
  key: "",
  def: { expr: "", unit: "none", agg: "avg" },
});

/** What a mapping value means per driver — drives the expression placeholder. */
const EXPR_PLACEHOLDER: Record<ScrapeDriver, string> = {
  http: "probe.latency_ms",
  prometheus: 'sum(jvm_memory_used_bytes{area="heap"})',
  promql: "sum(rate(http_requests_total[5m]))",
  elasticsearch: "response_time_ms",
  telemetry: "p95(durationMs)",
  model: "model.latency_ms",
};

const EXPR_HINT: Record<ScrapeDriver, string> = {
  http: "A probe field (below), or a dotted path into a JSON response body.",
  prometheus:
    'Series name (one point per label set), or name{label="v"} · {__name__=~"a(_total)?"} · sum/avg/min/max/count(…) · rate(…) · mean(timer) · ratio(a, b) · … * 1000. Rates compare against the previous scrape.',
  promql: "PromQL expression, evaluated server-side each interval.",
  elasticsearch: "Numeric field on the index, aggregated over each interval.",
  telemetry: "count() · rate(severity>=ERROR) · p95(durationMs) · avg(system.cpu.utilization)",
  model: "A model.* field: model.calls · model.errors · model.latency_ms · model.error_rate.",
};

/**
 * One-click rows for the `http` probe. Keys default to the reserved names where
 * the meaning matches (`requests`/`errors`/`latency`), so the SLO summary and
 * computed status work on a plain website with no extra setup.
 */
const PROBE_SUGGESTIONS: Array<MetricEntry & { hint: string }> = [
  {
    key: "requests",
    def: { expr: "probe.checks", label: "Checks", unit: "count", agg: "sum" },
    hint: "one per check — the uptime denominator",
  },
  {
    key: "errors",
    def: { expr: "probe.down", label: "Failed checks", unit: "count", agg: "sum" },
    hint: "1 whenever the check fails",
  },
  {
    key: "latency",
    def: { expr: "probe.latency_ms", label: "Response time", unit: "ms", agg: "p95" },
    hint: "time to last byte",
  },
  {
    key: "up",
    def: { expr: "probe.up", label: "Availability", unit: "percent", agg: "avg" },
    hint: "1 up / 0 down",
  },
  {
    key: "status_code",
    def: { expr: "probe.status", label: "HTTP status", unit: "none", agg: "last" },
    hint: "last status code",
  },
  {
    key: "page_bytes",
    def: { expr: "probe.bytes", label: "Page size", unit: "bytes", agg: "avg" },
    hint: "response body size",
  },
];

interface MetricsEditorProps {
  driver: ScrapeDriver;
  entries: MetricEntry[];
  onChange: (entries: MetricEntry[]) => void;
  /** true when leaving this empty is fine — the probe fills its own defaults */
  optional?: boolean;
  /** per-row "does this read anything", from `useExprEvaluator`. Absent for a driver
   * with no target to evaluate against. */
  evaluator?: ExprEvaluator;
  className?: string;
}

export function MetricsEditor({
  driver,
  entries,
  onChange,
  optional,
  evaluator,
  className,
}: MetricsEditorProps) {
  const errors = validateEntries(entries);
  const atLimit = entries.length >= MAX_METRICS_PER_SERVICE;
  const [dragOver, setDragOver] = useState(false);

  /** A metric dragged out of the browser. The dropped row carries its own key, which
   * the browser derived against the keys in use at drag time — a second drop of the
   * same metric would collide, so it is re-derived here against what is in the list
   * now. */
  const acceptDrop = (raw: string) => {
    let dropped: MetricEntry;
    try {
      dropped = JSON.parse(raw) as MetricEntry;
    } catch {
      return;
    }
    if (!dropped?.def?.expr) return;
    const kept = entries.filter((e) => e.key.trim() || e.def.expr.trim());
    if (kept.length >= MAX_METRICS_PER_SERVICE) return;
    const taken = new Set(kept.map((e) => e.key.trim()));
    let key = dropped.key;
    for (let n = 2; taken.has(key); n++) key = `${dropped.key}_${n}`;
    onChange([...kept, { ...dropped, key }]);
  };

  const update = (index: number, patch: { key?: string; def?: Partial<MetricDef> }) =>
    onChange(
      entries.map((e, i) =>
        i === index ? { key: patch.key ?? e.key, def: { ...e.def, ...patch.def } } : e,
      ),
    );

  const remove = (index: number) => onChange(entries.filter((_, i) => i !== index));

  return (
    <div
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(METRIC_DND_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        // a drag moving between children fires leave on the parent; ignore those
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setDragOver(false);
      }}
      onDrop={(e) => {
        const raw = e.dataTransfer.getData(METRIC_DND_MIME);
        if (!raw) return;
        e.preventDefault();
        setDragOver(false);
        acceptDrop(raw);
      }}
      className={cn(
        "space-y-3 rounded-lg border bg-elev-2 p-3.5 transition-colors duration-200",
        dragOver ? "border-primary bg-primary/5" : "border-border",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground">
            Metrics{optional && <span className="font-normal text-fg-subtle"> · optional</span>}
          </p>
          <p className="mt-0.5 text-[11px] text-fg-subtle">
            {EXPR_HINT[driver]} Add as many as you need — each becomes a series you can plot.
            {evaluator?.supported && " Drag a metric in from the browser above."}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="tabular-nums text-[11px] text-fg-subtle">
            {entries.length} / {MAX_METRICS_PER_SERVICE}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 shrink-0 text-xs"
            disabled={atLimit}
            onClick={() => onChange([...entries, emptyMetricEntry()])}
          >
            <Plus className="mr-1 size-3" />
            Add metric
          </Button>
        </div>
      </div>

      {driver === "http" && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-fg-subtle">Probe fields</span>
          {PROBE_SUGGESTIONS.map((s) => {
            const already = entries.some((e) => e.def.expr === s.def.expr);
            return (
              <button
                key={s.def.expr}
                type="button"
                title={s.hint}
                disabled={already || atLimit}
                onClick={() =>
                  onChange([
                    // a blank starter row would otherwise sit above the added metric
                    ...entries.filter((e) => e.key.trim() || e.def.expr.trim()),
                    { key: s.key, def: { ...s.def } },
                  ])
                }
                className={cn(
                  "rounded-full border border-border px-2 py-0.5 font-mono text-[11px] transition-colors duration-200",
                  already
                    ? "bg-elev-3 text-fg-subtle/60"
                    : "bg-card text-muted-foreground hover:border-border-strong hover:text-foreground",
                )}
              >
                {s.def.expr}
              </button>
            );
          })}
        </div>
      )}

      {entries.length === 0 &&
        (optional ? (
          <p className="py-1 text-[11px] text-fg-subtle">
            Leave this empty and the check records availability, failed checks, response time,
            status code and page size on its own. Add metrics only to pull extra numbers out of a
            JSON response.
          </p>
        ) : (
          <div className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>No metrics yet — a service with an empty mapping records nothing on each scrape.</span>
          </div>
        ))}

      <div className="space-y-2">
        {entries.map((entry, i) => (
          <div key={i} className="space-y-1.5 rounded-md border border-border bg-card p-2.5">
            <div className="grid grid-cols-[7rem_1fr_auto] gap-2 sm:grid-cols-[9rem_1fr_auto]">
              <Input
                className={cn("h-8 tabular-nums text-xs", errors[i] && "border-error")}
                placeholder="metric_name"
                value={entry.key}
                onChange={(e) => update(i, { key: e.target.value })}
              />
              <Input
                className="h-8 font-mono text-xs"
                placeholder={EXPR_PLACEHOLDER[driver]}
                value={entry.def.expr}
                onChange={(e) => update(i, { def: { expr: e.target.value } })}
              />
              <div className="flex items-center gap-0.5">
                {evaluator?.supported && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 text-fg-subtle hover:text-foreground"
                    disabled={!entry.def.expr.trim()}
                    onClick={() => evaluator.run(entry.def.expr)}
                    title="Evaluate this expression against the target now"
                  >
                    <Play className="size-3.5" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 text-fg-subtle hover:text-error"
                  onClick={() => remove(i)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-[9rem_1fr_7rem_6rem_2rem]">
              <span className="self-center text-[11px] text-fg-subtle">Display</span>
              <Input
                className="h-7 text-xs"
                placeholder="Label shown on charts"
                value={entry.def.label ?? ""}
                onChange={(e) => update(i, { def: { label: e.target.value } })}
              />
              <Select
                value={entry.def.unit}
                onValueChange={(v) => update(i, { def: { unit: (v as MetricUnit) ?? "none" } })}
              >
                <SelectTrigger className="h-7 tabular-nums text-xs">
                  <SelectValue placeholder="Unit" />
                </SelectTrigger>
                <SelectContent>
                  {METRIC_UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {u}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={entry.def.agg}
                onValueChange={(v) => update(i, { def: { agg: (v as MetricAgg) ?? "avg" } })}
              >
                <SelectTrigger className="h-7 tabular-nums text-xs">
                  <SelectValue placeholder="Agg" />
                </SelectTrigger>
                <SelectContent>
                  {METRIC_AGGS.map((a) => (
                    <SelectItem key={a} value={a}>
                      {a}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="hidden sm:block" />
            </div>
            {(() => {
              const verdict = evaluator?.state(entry.def.expr.trim());
              return verdict ? <EvalVerdict state={verdict} /> : null;
            })()}
            {errors[i] && <p className="text-[11px] text-error">{errors[i]}</p>}
          </div>
        ))}
      </div>

      {atLimit && (
        <p className="flex items-center gap-1.5 text-[11px] text-warn">
          <AlertTriangle className="size-3.5 shrink-0" />
          Limit of {MAX_METRICS_PER_SERVICE} metrics per service reached.
        </p>
      )}
    </div>
  );
}
