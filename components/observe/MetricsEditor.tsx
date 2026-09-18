"use client";

// Editor for a service's metric mapping — the "how many metrics do I want and
// what are they" half of a custom dashboard. Rows are ordered client-side; the
// API stores a keyed object, so `entriesToMapping` collapses them on save.

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2 } from "lucide-react";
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
    'Series name (one point per label set), or name{label="v"} · sum/avg/min/max/count(…) · rate(…) · mean(timer) · ratio(a, b) · … * 1000. Rates compare against the previous scrape.',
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
  className?: string;
}

export function MetricsEditor({
  driver,
  entries,
  onChange,
  optional,
  className,
}: MetricsEditorProps) {
  const errors = validateEntries(entries);
  const atLimit = entries.length >= MAX_METRICS_PER_SERVICE;

  const update = (index: number, patch: { key?: string; def?: Partial<MetricDef> }) =>
    onChange(
      entries.map((e, i) =>
        i === index ? { key: patch.key ?? e.key, def: { ...e.def, ...patch.def } } : e,
      ),
    );

  const remove = (index: number) => onChange(entries.filter((_, i) => i !== index));

  return (
    <div className={cn("space-y-2 rounded-lg border border-border/60 p-3", className)}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <Label className="text-xs font-semibold text-muted-foreground">
            Metrics{optional && <span className="font-normal text-muted-foreground/60"> · optional</span>}
          </Label>
          <p className="text-[11px] text-muted-foreground/70">
            {EXPR_HINT[driver]} Add as many as you need — each becomes a series you can plot.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 text-xs shrink-0"
          disabled={atLimit}
          onClick={() => onChange([...entries, emptyMetricEntry()])}
        >
          <Plus className="h-3 w-3 mr-1" />
          Add metric
        </Button>
      </div>

      {driver === "http" && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground/70">
            Probe fields
          </span>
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
                  "rounded-full border px-2 py-0.5 font-mono text-[10px] transition-colors",
                  already
                    ? "border-border/40 text-muted-foreground/40"
                    : "border-border/60 text-muted-foreground hover:border-primary hover:text-primary",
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
          <p className="text-[11px] text-muted-foreground py-2">
            Leave this empty and the check records availability, failed checks, response time,
            status code and page size on its own. Add metrics only to pull extra numbers out of a
            JSON response.
          </p>
        ) : (
          <p className="text-[11px] text-amber-500 py-2">
            No metrics yet — a service with an empty mapping records nothing on each scrape.
          </p>
        ))}

      <div className="space-y-2">
        {entries.map((entry, i) => (
          <div key={i} className="rounded-md border border-border/50 bg-muted/20 p-2 space-y-1.5">
            <div className="grid grid-cols-[9rem_1fr_auto] gap-2">
              <Input
                className={cn("h-8 font-mono text-xs", errors[i] && "border-destructive")}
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
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                onClick={() => remove(i)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="grid grid-cols-[9rem_1fr_7rem_6rem_2rem] gap-2">
              <span className="text-[10px] text-muted-foreground self-center">Display</span>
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
                <SelectTrigger className="h-7 text-xs">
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
                <SelectTrigger className="h-7 text-xs">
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
              <span />
            </div>
            {errors[i] && <p className="text-[11px] text-destructive">{errors[i]}</p>}
          </div>
        ))}
      </div>

      {atLimit && (
        <p className="text-[11px] text-amber-500">
          Limit of {MAX_METRICS_PER_SERVICE} metrics per service reached.
        </p>
      )}
    </div>
  );
}
