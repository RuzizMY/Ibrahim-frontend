"use client";

// PLAN_7 × alerts — create/edit an alert rule over the telemetry the platform
// collects itself: log lines (`ibrahim-logs`) and spans (`ibrahim-traces`).
//
// The condition IS the search. A log rule carries the same `{ q, filters }` the
// `/logs` explorer sends, so "alert on this search" ships what the person was
// looking at rather than a translation of it — and the backend evaluates it
// through the same `buildQuery` the explorer searches with.
//
// Everything that is not the condition (identity, channels, templates,
// escalation) comes from `rule-shared`, shared with the metric rule editor.

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Bell, Loader2, Plus, Trash2, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { isApiError } from "@/lib/api";
import { toast } from "@/components/api/toast";
import {
  useCreateAlertRule,
  usePreviewAlertRule,
  useUpdateAlertRule,
} from "@/hooks/api/useAlerts";
import { useLogFields, useTraceOperations } from "@/hooks/api/useTelemetry";
import {
  LOG_ALERT_AGGS,
  TRACE_ALERT_CHECKS,
  TRACE_SPAN_KINDS,
  type AlertRule,
  type AlertRulePreview,
  type CreateAlertRuleInput,
  type LogAlertAgg,
  type TraceAlertCheck,
  type TraceSpanKind,
} from "@/lib/api/endpoints/alerts";
import type { TelemetryFilter, TelemetryFilterOp } from "@/lib/api/endpoints/telemetry";
import {
  RuleBehaviourEditor,
  RuleTransitionsStrip,
  baseConditionExtras,
  RuleIdentityFields,
  RuleNotifyEditor,
  RulePreviewCard,
  RuleThresholdFields,
  RuleTimingFields,
  baseDraftFromRule,
  baseDraftValid,
  baseRuleBody,
  fieldCls,
  lblCls,
  severityTone,
  useChannelSources,
  type BaseRuleDraft,
} from "@/components/alerts/rule-shared";

/** What this editor can watch. `service`/`app` rules stay in AlertRuleSheet. */
export type TelemetryAlertKind = "logs" | "traces";

/** Prefill — e.g. the search a person had open in `/logs`. */
export interface TelemetryAlertPreset {
  q?: string;
  filters?: TelemetryFilter[];
  service?: string;
  operation?: string;
  /** shown in the header so the rule's origin is visible */
  label?: string;
  name?: string;
  labels?: Record<string, string>;
}

const WINDOWS = ["1m", "5m", "15m", "30m", "1h", "6h"];

const FILTER_OPS: TelemetryFilterOp[] = [
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "in",
  "like",
  "ilike",
  "exists",
  "missing",
];

const OP_LABEL: Record<TelemetryFilterOp, string> = {
  eq: "is",
  neq: "is not",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  in: "is one of",
  like: "contains",
  ilike: "contains (any case)",
  exists: "exists",
  missing: "is missing",
};

const AGG_HELP: Record<LogAlertAgg, string> = {
  count: "how many lines matched (0 is a valid answer — the logs went quiet)",
  distinct: "how many different values of a field matched — approximate above ~40k",
};

const CHECK_LABEL: Record<TraceAlertCheck, string> = {
  "error-spans": "failed spans",
  "error-rate": "error rate (%)",
  "latency-p95": "p95 latency (ms)",
  "latency-p99": "p99 latency (ms)",
  "latency-avg": "average latency (ms)",
  "span-count": "spans",
  "trace-count": "traces (distinct trace ids)",
};

const CHECK_UNIT: Partial<Record<TraceAlertCheck, string>> = {
  "error-rate": "percent of matching spans",
  "latency-p95": "milliseconds",
  "latency-p99": "milliseconds",
  "latency-avg": "milliseconds",
};

interface Draft extends BaseRuleDraft {
  q: string;
  filters: TelemetryFilter[];
  window: string;
  // logs
  agg: LogAlertAgg;
  field: string;
  // traces
  check: TraceAlertCheck;
  service: string;
  operation: string;
  spanKind: TraceSpanKind | "any";
}

function draftFromRule(
  rule: AlertRule | null,
  kind: TelemetryAlertKind,
  preset?: TelemetryAlertPreset,
): Draft {
  const query = rule?.condition?.query;
  const logs = query?.kind === "logs" ? query : null;
  const traces = query?.kind === "traces" ? query : null;
  return {
    ...baseDraftFromRule(rule, {
      name: preset?.name,
      threshold: rule ? undefined : kind === "logs" ? "10" : "",
    }),
    q: logs?.q ?? traces?.q ?? preset?.q ?? "",
    filters: (logs?.filters ?? traces?.filters ?? preset?.filters ?? []).map((f) => ({ ...f })),
    window: logs?.window ?? traces?.window ?? (kind === "logs" ? "5m" : "15m"),
    agg: logs?.agg ?? "count",
    field: logs?.field ?? "",
    check: traces?.check ?? "error-rate",
    service: traces?.service ?? preset?.service ?? "",
    operation: traces?.operation ?? preset?.operation ?? "",
    spanKind: traces?.spanKind ?? "any",
  };
}

export function TelemetryAlertRuleSheet({
  open,
  onOpenChange,
  kind,
  rule,
  preset,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: TelemetryAlertKind;
  /** null when creating */
  rule: AlertRule | null;
  preset?: TelemetryAlertPreset;
  onSaved?: (rule: AlertRule) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFromRule(rule, kind, preset));
  const [preview, setPreview] = useState<AlertRulePreview | null>(null);
  const [activeChannel, setActiveChannel] = useState<number | null>(null);

  const create = useCreateAlertRule();
  const update = useUpdateAlertRule();
  const previewRule = usePreviewAlertRule();
  const channelSources = useChannelSources();

  const logFields = useLogFields();
  const traceOps = useTraceOperations(kind === "traces" ? draft.service || undefined : undefined);

  const fieldNames = useMemo(
    () => (logFields.data?.items ?? []).map((f) => f.name),
    [logFields.data],
  );

  useEffect(() => {
    if (open) {
      setDraft(draftFromRule(rule, kind, preset));
      setPreview(null);
      setActiveChannel(null);
    }
    // the preset object is rebuilt by the caller on every render — key off the
    // rule and the kind, the same way the metric sheet keys off the rule
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rule, kind]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const thresholdValue = Number(draft.threshold);
  const thresholdValid = draft.threshold.trim() !== "" && Number.isFinite(thresholdValue);
  const distinctNeedsField = kind === "logs" && draft.agg === "distinct" && !draft.field.trim();
  const canSave =
    baseDraftValid(draft) && !distinctNeedsField && !create.isPending && !update.isPending;

  const filters = draft.filters.filter((f) => f.field.trim());

  function buildBody(): CreateAlertRuleInput {
    const query =
      kind === "logs"
        ? ({
            kind: "logs" as const,
            ...(draft.q.trim() ? { q: draft.q.trim() } : {}),
            filters,
            agg: draft.agg,
            ...(draft.agg === "distinct" ? { field: draft.field.trim() } : {}),
            window: draft.window,
          })
        : ({
            kind: "traces" as const,
            check: draft.check,
            ...(draft.q.trim() ? { q: draft.q.trim() } : {}),
            filters,
            ...(draft.service.trim() ? { service: draft.service.trim() } : {}),
            ...(draft.operation.trim() ? { operation: draft.operation.trim() } : {}),
            ...(draft.spanKind !== "any" ? { spanKind: draft.spanKind } : {}),
            window: draft.window,
          });

    // labels are how the rest of the platform finds this rule: `service` is what
    // the observe timeline correlates on, and a filter that already names a
    // service or an app is a better source for it than a second input box
    const filterValue = (name: string) =>
      filters.find((f) => f.field === name && f.op === "eq")?.value?.trim();
    const service = kind === "traces" ? draft.service.trim() : filterValue("service.name");
    const appId = filterValue("appId");

    return {
      name: draft.name.trim(),
      description: draft.description.trim(),
      severity: draft.severity,
      enabled: draft.enabled,
      autoResolve: draft.autoResolve,
      condition: {
        query,
        ...baseConditionExtras(draft),
        operator: draft.operator,
        threshold: thresholdValue,
        forDuration: draft.forDuration,
        evaluateEvery: draft.evaluateEvery,
      },
      ...baseRuleBody(draft),
      labels: {
        ...(rule?.labels ?? {}),
        telemetry: kind,
        ...(service ? { service } : {}),
        ...(appId ? { appId } : {}),
        ...(preset?.labels ?? {}),
      },
    };
  }

  async function runPreview(channelIndex: number | null) {
    if (!thresholdValid) {
      toast.error("Set a threshold first.");
      return;
    }
    if (distinctNeedsField) {
      toast.error("Pick the field to count distinct values of.");
      return;
    }
    const template =
      channelIndex !== null ? draft.channels[channelIndex]?.template?.trim() || undefined : undefined;
    try {
      const body = buildBody();
      const result = await previewRule.mutateAsync({
        name: body.name || "Untitled rule",
        description: body.description,
        severity: body.severity,
        condition: body.condition,
        labels: body.labels,
        template,
      });
      setPreview(result);
      setActiveChannel(channelIndex);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Preview failed");
    }
  }

  async function save() {
    try {
      const body = buildBody();
      const saved = rule
        ? await update.mutateAsync({ id: rule.id, body })
        : await create.mutateAsync(body);
      toast.success(rule ? "Alert rule updated" : "Alert rule created");
      onSaved?.(saved);
      onOpenChange(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to save the alert rule");
    }
  }

  const busy = create.isPending || update.isPending;

  const measured =
    kind === "logs"
      ? draft.agg === "distinct"
        ? `distinct ${draft.field || "field"}`
        : "matching lines"
      : CHECK_LABEL[draft.check];
  const conditionSummary = `${measured} over ${draft.window} ${draft.operator} ${
    draft.threshold || "?"
  }${draft.forDuration !== "0s" ? ` for ${draft.forDuration}` : ""}`;

  const setFilter = (i: number, patch: Partial<TelemetryFilter>) =>
    set({ filters: draft.filters.map((f, j) => (j === i ? { ...f, ...patch } : f)) });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-border/60 px-6 py-4 pr-12">
          <SheetTitle>
            {rule ? "Edit alert rule" : kind === "logs" ? "New log alert" : "New trace alert"}
          </SheetTitle>
          <SheetDescription>
            {kind === "logs"
              ? "Counts the log lines this search matches in a moving window, then notifies the connectors you pick."
              : "Measures the spans this search matches — failures, latency or volume — then notifies the connectors you pick."}
            {preset?.label ? ` Starting from ${preset.label}.` : ""}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 grid gap-5 content-start">
          <RuleIdentityFields
            draft={draft}
            onChange={set}
            namePlaceholder={
              kind === "logs" ? "Errors in the payment service" : "Checkout latency regression"
            }
          />

          {/* ── Condition ── */}
          <div className="space-y-3 rounded-lg border border-border/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <Label className={lblCls}>Condition</Label>
                <p className="truncate text-[11px] text-muted-foreground/70 font-mono">
                  {conditionSummary}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs shrink-0"
                onClick={() => runPreview(activeChannel)}
                disabled={previewRule.isPending || !thresholdValid || distinctNeedsField}
              >
                {previewRule.isPending ? (
                  <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                ) : (
                  <Wand2 className="h-3 w-3 mr-1" />
                )}
                Evaluate now
              </Button>
            </div>

            {/* what is measured */}
            {kind === "logs" ? (
              <div className="grid grid-cols-2 gap-3">
                <div className={fieldCls}>
                  <Label className={lblCls}>Count</Label>
                  <Select
                    value={draft.agg}
                    onValueChange={(v) => set({ agg: (v as LogAlertAgg) ?? "count" })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Count" />
                    </SelectTrigger>
                    <SelectContent>
                      {LOG_ALERT_AGGS.map((a) => (
                        <SelectItem key={a} value={a}>
                          {a === "count" ? "matching lines" : "distinct values of a field"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground/70">{AGG_HELP[draft.agg]}</p>
                </div>
                {draft.agg === "distinct" && (
                  <div className={fieldCls}>
                    <Label className={lblCls}>Field</Label>
                    <Input
                      value={draft.field}
                      list="telemetry-log-fields"
                      placeholder="host.name"
                      onChange={(e) => set({ field: e.target.value })}
                    />
                    <p className="text-[11px] text-muted-foreground/70">
                      Approximate above ~40k values.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className={fieldCls}>
                  <Label className={lblCls}>Measure</Label>
                  <Select
                    value={draft.check}
                    onValueChange={(v) => set({ check: (v as TraceAlertCheck) ?? "error-rate" })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Measure" />
                    </SelectTrigger>
                    <SelectContent>
                      {TRACE_ALERT_CHECKS.map((c) => (
                        <SelectItem key={c} value={c}>
                          {CHECK_LABEL[c]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground/70">
                    Measured over spans{draft.check === "trace-count" ? "" : " that matched"} —
                    a trace-level count is the one named for it.
                  </p>
                </div>
                <div className={fieldCls}>
                  <Label className={lblCls}>Span kind</Label>
                  <Select
                    value={draft.spanKind}
                    onValueChange={(v) => set({ spanKind: (v as TraceSpanKind | "any") ?? "any" })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Any" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="any">any span</SelectItem>
                      {TRACE_SPAN_KINDS.map((k) => (
                        <SelectItem key={k} value={k}>
                          {k}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground/70">
                    A client span is us calling someone else — pick <code>server</code> for &ldquo;we
                    are failing&rdquo;.
                  </p>
                </div>
              </div>
            )}

            {kind === "traces" && (
              <div className="grid grid-cols-2 gap-3">
                <div className={fieldCls}>
                  <Label className={lblCls}>Service</Label>
                  <Input
                    value={draft.service}
                    list="telemetry-trace-services"
                    placeholder="every service"
                    onChange={(e) => set({ service: e.target.value })}
                  />
                </div>
                <div className={fieldCls}>
                  <Label className={lblCls}>Operation</Label>
                  <Input
                    value={draft.operation}
                    list="telemetry-trace-operations"
                    placeholder="every operation"
                    onChange={(e) => set({ operation: e.target.value })}
                  />
                </div>
                <datalist id="telemetry-trace-services">
                  {(traceOps.data?.services ?? []).map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
                <datalist id="telemetry-trace-operations">
                  {(traceOps.data?.operations ?? []).map((o) => (
                    <option key={o} value={o} />
                  ))}
                </datalist>
              </div>
            )}

            {/* the search */}
            <div className={fieldCls}>
              <Label className={lblCls}>Search</Label>
              <Input
                value={draft.q}
                className="font-mono text-xs"
                placeholder={
                  kind === "logs"
                    ? 'severity:ERROR AND "connection refused"'
                    : 'attributes.http.route:"/checkout"'
                }
                onChange={(e) => set({ q: e.target.value })}
              />
              <p className="text-[11px] text-muted-foreground/70">
                Same query syntax as the explorer — bare words match the log body.
              </p>
            </div>

            {/* pinned filters */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className={lblCls}>Filters</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  disabled={draft.filters.length >= 30}
                  onClick={() =>
                    set({ filters: [...draft.filters, { field: "", op: "eq", value: "" }] })
                  }
                >
                  <Plus className="h-3 w-3 mr-1" />
                  Add filter
                </Button>
              </div>

              {draft.filters.length === 0 && (
                <p className="text-[11px] text-muted-foreground/70">
                  No filters — the rule counts everything the search matches.
                </p>
              )}

              {draft.filters.map((f, i) => {
                const valueless = f.op === "exists" || f.op === "missing";
                return (
                  <div key={i} className="flex items-center gap-2">
                    <Input
                      value={f.field}
                      list="telemetry-log-fields"
                      className="h-8 flex-1 text-xs font-mono"
                      placeholder="service.name"
                      onChange={(e) => setFilter(i, { field: e.target.value })}
                    />
                    <Select
                      value={f.op}
                      onValueChange={(v) => setFilter(i, { op: (v as TelemetryFilterOp) ?? "eq" })}
                    >
                      <SelectTrigger className="h-8 w-36 text-xs">
                        <SelectValue placeholder="is" />
                      </SelectTrigger>
                      <SelectContent>
                        {FILTER_OPS.map((op) => (
                          <SelectItem key={op} value={op}>
                            {OP_LABEL[op]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      value={valueless ? "" : (f.value ?? "")}
                      disabled={valueless}
                      className="h-8 flex-1 text-xs font-mono"
                      placeholder={f.op === "in" ? "a, b, c" : "value"}
                      onChange={(e) => setFilter(i, { value: e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0"
                      onClick={() => set({ filters: draft.filters.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                );
              })}
              <datalist id="telemetry-log-fields">
                {fieldNames.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </div>

            {/* window + comparison */}
            <div className="grid grid-cols-3 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>Over</Label>
                <Select value={draft.window} onValueChange={(v) => set({ window: v ?? "5m" })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Window" />
                  </SelectTrigger>
                  <SelectContent>
                    {WINDOWS.map((w) => (
                      <SelectItem key={w} value={w}>
                        {w}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <RuleThresholdFields allowWarning
                draft={draft}
                onChange={set}
                unit={kind === "traces" ? CHECK_UNIT[draft.check] : undefined}
              />
            </div>

            <RuleTimingFields draft={draft} onChange={set} />

            {preview && (
              <RulePreviewCard
                preview={preview}
                channelLabel={
                  activeChannel !== null
                    ? channelSources.name(draft.channels[activeChannel]?.sourceId ?? "")
                    : null
                }
              />
            )}
          </div>

          <RuleNotifyEditor
            draft={draft}
            onChange={set}
            activeChannel={activeChannel}
            onActiveChannel={setActiveChannel}
            onPreview={(i) => runPreview(i)}
            previewing={previewRule.isPending}
          />

          {rule && <RuleTransitionsStrip ruleId={rule.id} />}
          <RuleBehaviourEditor
            draft={draft}
            onChange={set}
            autoResolveLabel={
              kind === "logs"
                ? "Auto-resolve when the matching lines fall back below the threshold"
                : "Auto-resolve when the spans come back under the threshold"
            }
          />

          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <Bell className="h-3 w-3" />
            Tagged
            <Badge variant="outline" className="h-5 text-[10px] border-border/60">
              telemetry={kind}
            </Badge>
            <Badge variant="outline" className={cn("h-5 text-[10px]", severityTone[draft.severity])}>
              {draft.severity}
            </Badge>
          </div>
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t border-border/60 px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!canSave}>
            {busy ? "Saving…" : rule ? "Save rule" : "Create rule"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
