"use client";

// The metric browser: read what the target actually exposes and drag it into the
// mapping, instead of typing a series name from memory.
//
// A Keycloak `/metrics` page is ~500 series under ~150 names. The form shipped as
// blank rows plus a Test button that answered "not found" — which tells you a guess
// was wrong and never what the right guess was. So this panel answers the question
// the editor could not: what is on this page, what does each one mean, and what does
// this expression read RIGHT NOW.
//
// Nothing here is stored. Browsing is one fetch of the target through the same SSRF
// guard and vaulted credential the scheduled scrape uses.

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Loader2,
  Plus,
  Search,
  Telescope,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Notice, StatusPill } from "@/components/ops";
import { useBrowseTarget, useEvaluateExpr } from "@/hooks/api/useObserve";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  BROWSABLE_DRIVERS,
  MAX_METRICS_PER_SERVICE,
  type CatalogMetric,
  type ExprEvaluation,
  type ScrapeConfigInput,
  type ScrapeDriver,
} from "@/lib/api/endpoints/observe";
// type-only: MetricsEditor imports values from here, so this must not be a runtime edge
import type { MetricEntry } from "@/components/observe/MetricsEditor";

/** The payload a dragged catalog row carries into the metrics editor. */
export const METRIC_DND_MIME = "application/x-ibrahim-metric";

export const isBrowsableDriver = (d: ScrapeDriver): boolean =>
  (BROWSABLE_DRIVERS as readonly string[]).includes(d);

// ---- name → mapping row -------------------------------------------------------------

/** MicroProfile scopes every JVM metric with `vendor_`/`base_`/`application_`. They
 * say which registry the number came from and nothing about the number, so they are
 * dropped from the key — the expression keeps the real name either way. */
const SCOPE_PREFIX = /^(vendor|base|application)_/;

export function metricKeyFor(name: string, taken: Iterable<string>): string {
  const base =
    name
      .replace(SCOPE_PREFIX, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .replace(/^[^a-z]+/, "")
      .slice(0, 48) || "metric";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; n < 100; n++) {
    const candidate = `${base}_${n}`;
    if (!used.has(candidate)) return candidate;
  }
  return base;
}

/** A chart label a human reads, derived from the series name. */
export function metricLabelFor(name: string): string {
  const words = name.replace(SCOPE_PREFIX, "").replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function entryForCatalogMetric(
  metric: CatalogMetric,
  taken: Iterable<string>,
  expr = metric.suggested,
): MetricEntry {
  return {
    key: metricKeyFor(metric.name, taken),
    def: {
      expr,
      label: metricLabelFor(metric.name),
      unit: metric.unit,
      // a rate is already per-second; averaging the samples in a bucket is the reading
      agg: "avg",
    },
  };
}

// ---- per-row "evaluate now" ----------------------------------------------------------

export type EvalState = { status: "loading" } | ({ status: ExprEvaluation["status"] } & ExprEvaluation);

export interface ExprEvaluator {
  run: (expr: string) => void;
  state: (expr: string) => EvalState | null;
  supported: boolean;
}

/**
 * "Does this expression read anything" per mapping row. Results are keyed by the
 * EXPRESSION, so editing a row clears its verdict rather than leaving a stale green
 * tick under a string that no longer says that.
 */
export function useExprEvaluator(
  buildScrape: () => ScrapeConfigInput,
  serviceId: string | undefined,
  driver: ScrapeDriver,
): ExprEvaluator {
  const [results, setResults] = useState<Record<string, EvalState>>({});
  const evaluate = useEvaluateExpr();

  return {
    supported: isBrowsableDriver(driver),
    state: (expr) => results[expr] ?? null,
    run: (expr) => {
      const trimmed = expr.trim();
      if (!trimmed) return;
      setResults((r) => ({ ...r, [trimmed]: { status: "loading" } }));
      evaluate.mutate(
        { scrape: buildScrape(), expr: trimmed, serviceId },
        {
          onSuccess: (res) => setResults((r) => ({ ...r, [trimmed]: { ...res, status: res.status } })),
          onError: (err) =>
            setResults((r) => ({
              ...r,
              [trimmed]: {
                status: "invalid",
                ok: false,
                error: isApiError(err) ? err.message : "Could not reach the target",
                values: [],
                matched: 0,
              },
            })),
        },
      );
    },
  };
}

// ---- display helpers -----------------------------------------------------------------

export const fmtMetricValue = (v: number): string =>
  Math.abs(v) >= 1e6 || (Math.abs(v) > 0 && Math.abs(v) < 0.01)
    ? v.toExponential(2)
    : v.toLocaleString(undefined, { maximumFractionDigits: 2 });

const TYPE_TONE: Record<CatalogMetric["type"], string> = {
  counter: "text-info",
  gauge: "text-ok",
  histogram: "text-deploy",
  summary: "text-deploy",
  untyped: "text-fg-subtle",
};

/** First two underscore segments — `vendor_statistics_*`, `base_memory_*`. Enough to
 * turn 150 names into a dozen groups somebody can scan. */
const groupOf = (name: string): string => name.split("_").slice(0, 2).join("_") || name;

// ---- panel ----------------------------------------------------------------------------

interface MetricBrowserProps {
  driver: ScrapeDriver;
  buildScrape: () => ScrapeConfigInput;
  serviceId?: string;
  /** the mapping being edited — for "already added" state and unique key derivation */
  entries: MetricEntry[];
  onAdd: (entry: MetricEntry) => void;
  disabled?: boolean;
  className?: string;
}

export function MetricBrowser({
  driver,
  buildScrape,
  serviceId,
  entries,
  onAdd,
  disabled,
  className,
}: MetricBrowserProps) {
  const browse = useBrowseTarget();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const catalog = browse.data ?? null;
  const takenKeys = useMemo(() => entries.map((e) => e.key.trim()).filter(Boolean), [entries]);
  const mappedExprs = useMemo(
    () => new Set(entries.map((e) => e.def.expr.trim()).filter(Boolean)),
    [entries],
  );
  const atLimit = entries.length >= MAX_METRICS_PER_SERVICE;

  const groups = useMemo(() => {
    if (!catalog) return [];
    const counts = new Map<string, number>();
    for (const m of catalog.metrics) counts.set(groupOf(m.name), (counts.get(groupOf(m.name)) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [catalog]);

  const shown = useMemo(() => {
    if (!catalog) return [];
    const q = query.trim().toLowerCase();
    return catalog.metrics.filter((m) => {
      if (group && groupOf(m.name) !== group) return false;
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || (m.help ?? "").toLowerCase().includes(q);
    });
  }, [catalog, query, group]);

  const add = (metric: CatalogMetric, expr?: string) => {
    if (atLimit) return;
    onAdd(entryForCatalogMetric(metric, takenKeys, expr));
  };

  if (!isBrowsableDriver(driver)) return null;

  return (
    <div className={cn("space-y-3 rounded-lg border border-border bg-elev-2 p-3.5", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground">What this target exposes</p>
          <p className="mt-0.5 text-[11px] text-fg-subtle">
            {catalog
              ? catalog.source === "exposition"
                ? `${catalog.metrics.length} metrics across ${catalog.series} series${catalog.target ? ` · read in ${catalog.target.latencyMs}ms` : ""}. Drag one into Metrics below, or press +.`
                : `${catalog.metrics.length} metric names on the query API. Drag one into Metrics below, or press +.`
              : "Read the target's own catalog, then pick the metrics instead of typing them."}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 shrink-0 text-xs"
          disabled={disabled || browse.isPending}
          onClick={() => browse.mutate({ scrape: buildScrape(), serviceId })}
        >
          {browse.isPending ? (
            <Loader2 className="mr-1 size-3 animate-spin" />
          ) : (
            <Telescope className="mr-1 size-3" />
          )}
          {catalog ? "Read again" : "Browse metrics"}
        </Button>
      </div>

      {browse.isError && (
        <Notice tone="error">
          {isApiError(browse.error) ? browse.error.message : "Could not read the target."}
        </Notice>
      )}

      {catalog && catalog.truncated && (
        <Notice tone="warn">
          This target exposes more metrics than the browser lists — search narrows what is shown, but
          the tail is not loaded.
        </Notice>
      )}

      {catalog && !catalog.labelsKnown && (
        <Notice tone="info">
          Label values are not listed for a query API — enumerating them is one call per metric name.
          The suggested expression is PromQL and the server evaluates it; Evaluate on the row says
          whether it reads anything.
        </Notice>
      )}

      {catalog && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[12rem] flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
              <Input
                className="h-7 pl-7 text-xs"
                placeholder="Search name or description"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <span className="tabular-nums text-[11px] text-fg-subtle">{shown.length} shown</span>
          </div>

          {groups.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setGroup(null)}
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[11px] transition-colors duration-200",
                  group === null
                    ? "border-border-strong bg-elev-3 text-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                all
              </button>
              {groups.slice(0, 14).map(([name, count]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setGroup(group === name ? null : name)}
                  className={cn(
                    "rounded-full border px-2 py-0.5 font-mono text-[11px] transition-colors duration-200",
                    group === name
                      ? "border-border-strong bg-elev-3 text-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {name}_* <span className="tabular-nums text-fg-subtle">{count}</span>
                </button>
              ))}
            </div>
          )}

          <div className="max-h-80 space-y-1 overflow-y-auto pr-1">
            {shown.length === 0 && (
              <EmptyState
                icon={<Search />}
                title="Nothing matches"
                description="No metric on this target has that name or description."
              />
            )}
            {shown.map((m) => {
              const already = mappedExprs.has(m.suggested);
              const open = expanded === m.name;
              const labelKeys = Object.keys(m.labels);
              return (
                <div key={m.name} className="rounded-md border border-border bg-card">
                  <div
                    draggable={!atLimit}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        METRIC_DND_MIME,
                        JSON.stringify(entryForCatalogMetric(m, takenKeys)),
                      );
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    className={cn(
                      "flex items-start gap-2 px-2 py-1.5",
                      !atLimit && "cursor-grab active:cursor-grabbing",
                    )}
                  >
                    <GripVertical className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="truncate font-mono text-[11px] text-foreground">{m.name}</span>
                        <span className={cn("text-[10px]", TYPE_TONE[m.type])}>{m.type}</span>
                        {m.seriesCount > 1 && (
                          <span className="tabular-nums text-[10px] text-fg-subtle">
                            {m.seriesCount} series
                          </span>
                        )}
                        {m.sample != null && !m.allSentinel && (
                          <span className="tabular-nums text-[10px] text-fg-subtle">
                            e.g. {fmtMetricValue(m.sample)}
                          </span>
                        )}
                      </div>
                      {m.help && <p className="mt-0.5 text-[11px] text-muted-foreground">{m.help}</p>}
                      {m.allSentinel && (
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-warn">
                          <AlertTriangle className="size-3 shrink-0" />
                          Every series reads −1 — this statistic is switched off on the target.
                        </p>
                      )}
                      <p className="mt-0.5 truncate font-mono text-[10px] text-fg-subtle">{m.suggested}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      {labelKeys.length > 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-6 text-fg-subtle"
                          onClick={() => setExpanded(open ? null : m.name)}
                          title="Narrow to one label value"
                        >
                          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className={cn("size-6", already ? "text-ok" : "text-fg-subtle hover:text-foreground")}
                        disabled={atLimit}
                        onClick={() => add(m)}
                        title={already ? "Already mapped — adds another row" : "Add to the mapping"}
                      >
                        <Plus className="size-3.5" />
                      </Button>
                    </div>
                  </div>

                  {open && labelKeys.length > 0 && (
                    <div className="space-y-1.5 border-t border-border px-2 py-1.5">
                      {labelKeys.map((key) => (
                        <div key={key} className="flex flex-wrap items-center gap-1">
                          <span className="font-mono text-[10px] text-fg-subtle">{key}</span>
                          {m.labels[key]!.map((value) => (
                            <button
                              key={value}
                              type="button"
                              disabled={atLimit}
                              onClick={() => add(m, withLabel(m.suggested, key, value))}
                              className="rounded-full border border-border bg-elev-2 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors duration-200 hover:border-border-strong hover:text-foreground"
                              title={`Add ${m.name} narrowed to ${key}="${value}"`}
                            >
                              {value}
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {atLimit && (
            <p className="flex items-center gap-1.5 text-[11px] text-warn">
              <AlertTriangle className="size-3.5 shrink-0" />
              Limit of {MAX_METRICS_PER_SERVICE} metrics reached — remove one to add another.
            </p>
          )}
        </>
      )}

      {!catalog && !browse.isPending && !browse.isError && disabled && (
        <p className="text-[11px] text-fg-subtle">Fill in the target URL first.</p>
      )}
    </div>
  );
}

/** `name{label="value"}`, whether the name sits bare or inside `sum(…)`. Mirrors the
 * server's `selectorWithLabel` — the same click has to mean the same thing on both
 * sides of the wire. */
export function withLabel(expr: string, label: string, value: string): string {
  const matcher = `${label}="${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  const brace = expr.indexOf("{");
  if (brace >= 0) {
    const close = expr.indexOf("}", brace);
    if (close > brace) {
      const inner = expr.slice(brace + 1, close).trim();
      return `${expr.slice(0, brace + 1)}${inner ? `${inner},` : ""}${matcher}${expr.slice(close)}`;
    }
  }
  const nameEnd = expr.indexOf("(") >= 0 ? expr.lastIndexOf(")") : expr.length;
  return `${expr.slice(0, nameEnd)}{${matcher}}${expr.slice(nameEnd)}`;
}

/** A row's verdict chip — the same three words the connection test uses, so the two
 * panels do not describe one state in two vocabularies. */
export function EvalVerdict({ state }: { state: EvalState }) {
  if (state.status === "loading") {
    return <Loader2 className="size-3.5 animate-spin text-fg-subtle" />;
  }
  if (state.status === "ok") {
    const first = state.values[0];
    return (
      <span className="flex items-center gap-1.5">
        <StatusPill status="ok">reading</StatusPill>
        <span className="tabular-nums text-[11px] text-foreground">
          {first ? fmtMetricValue(first.value) : ""}
          {state.matched > 1 && (
            <span className="ml-1 text-fg-subtle">· {state.matched} series</span>
          )}
        </span>
      </span>
    );
  }
  const tone = state.status === "pending" ? "info" : state.status === "invalid" ? "error" : "warn";
  const word = state.status === "pending" ? "read once" : state.status === "invalid" ? "invalid" : "no match";
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <StatusPill status={tone}>{word}</StatusPill>
      {state.error && <span className="truncate text-[11px] text-fg-subtle">{state.error}</span>}
    </span>
  );
}
