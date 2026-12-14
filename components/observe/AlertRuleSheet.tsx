"use client";

// Create/edit one alert rule for a monitored service.
//
// The condition always reads a metric this service already collects, so the
// metric picker is the service's own mapping rather than a free-form query.
// Everything that is NOT the condition — identity, channels and their message
// templates, escalation, behaviour — comes from `components/alerts/rule-shared`,
// which the log/trace rule editor uses too.

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { CopyRuleDialog } from "@/components/alerts/CopyRuleDialog";
import { SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { RuleSheet, RuleSheetContent } from "@/components/alerts/rule-sheet-frame";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Minus,
  TrendingDown,
  TrendingUp,
  Wand2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Pill, StatusPill } from "@/components/ops";
import { apiErrorText } from "@/lib/api";
import { toast } from "@/components/api/toast";
import {
  useCreateAlertRule,
  usePreviewAlertRule,
  useUpdateAlertRule,
} from "@/hooks/api/useAlerts";
import {
  ALERT_OPERATORS,
  METRIC_CONDITION_AGGS,
  OPERATOR_WORDS,
  type AlertOperator,
  type AlertRule,
  type AlertRulePreview,
  type CreateAlertRuleInput,
  type MetricConditionAgg,
} from "@/lib/api/endpoints/alerts";
import type { MetricMapping, MonitoredService } from "@/lib/api/endpoints/observe";
import {
  RuleBehaviourEditor,
  RuleTransitionsStrip,
  baseConditionExtras,
  RuleIdentityFields,
  RuleNotifyEditor,
  RulePreviewCard,
  RuleThresholdFields,
  RuleTimingFields,
  ScaledInput,
  WINDOWS,
  FOR_DURATIONS,
  SEVERITIES,
  baseDraftFromRule,
  baseDraftValid,
  baseRuleBody,
  RuleSectionHeader,
  fieldCls,
  helpCls,
  lblCls,
  sectionCls,
  severityStatus,
  useChannelSources,
  type BaseRuleDraft,
} from "@/components/alerts/rule-shared";
import { metricLabel } from "./panel-utils";
import {
  DIRECTION_LABEL,
  describeMetric,
  didYouMean,
  rangeForAgg,
  rangeLabel,
  thresholdScale,
  thresholdWarning,
  toShown,
  toStored,
  type MetricDirection,
  type MetricGuide,
} from "./metric-guide";

const DIRECTION_ICON: Record<MetricDirection, typeof TrendingUp> = {
  "high-bad": TrendingUp,
  "low-bad": TrendingDown,
  info: Minus,
};

const AGG_HELP: Record<MetricConditionAgg, string> = {
  avg: "average of the samples in the window",
  sum: "samples added up",
  min: "lowest sample",
  max: "highest sample",
  last: "newest sample",
  p95: "95th percentile of the samples",
  count: "how many samples arrived (0 = nothing scraped)",
};

/**
 * One metric, explained: what the number is, what values it can take, which
 * direction is trouble. `agg` narrows the range chip when a rule is being built
 * around it (a 0/1 flag summed is a counter, not a flag); the catalog passes null
 * because it is describing the metric itself, not one rule's reading of it.
 */
function MetricGuideBody({
  guide,
  agg,
  expr,
}: {
  guide: MetricGuide;
  agg: MetricConditionAgg | null;
  expr?: string;
}) {
  const range = agg ? rangeForAgg(guide, agg) : guide.range;
  const label = rangeLabel(range);
  const DirIcon = DIRECTION_ICON[guide.direction];
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-foreground">{guide.label}</span>
        <span className="tabular-nums text-[11px] text-fg-subtle">{guide.key}</span>
        {label && <Pill className="py-0 tabular-nums text-[11px]">{label}</Pill>}
        <StatusPill status={guide.direction === "info" ? "neutral" : "warn"} className="gap-1">
          <DirIcon className="size-3" />
          {DIRECTION_LABEL[guide.direction]}
        </StatusPill>
      </div>
      <p className="text-xs text-muted-foreground">{guide.meaning}</p>
      {guide.sample && <p className={helpCls}>Each sample: {guide.sample}</p>}
      {expr && (
        <p className="break-all text-[11px] text-fg-subtle">
          collected as <code className="font-mono text-muted-foreground">{expr}</code>
        </p>
      )}
    </div>
  );
}

/** The guide for the metric a rule is being written against, plus its one-click
 *  starting point — the rule most people actually want for that metric. */
function MetricGuideCard({
  guide,
  agg,
  expr,
  onUseSuggestion,
}: {
  guide: MetricGuide;
  agg: MetricConditionAgg;
  expr?: string;
  onUseSuggestion: () => void;
}) {
  const s = guide.suggestion;
  return (
    <div className="space-y-2 rounded-md border border-border bg-card px-3 py-2.5">
      <MetricGuideBody guide={guide} agg={agg} expr={expr} />
      {s && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 px-2 text-[11px]"
            onClick={onUseSuggestion}
          >
            <Wand2 className="mr-1 size-3" />
            Use the usual rule
          </Button>
          <span className="tabular-nums text-[11px] text-muted-foreground">
            {s.agg}({guide.key}) over {s.window} {s.operator} {s.threshold}
            {s.forDuration !== "0s" ? ` for ${s.forDuration}` : ""}
          </span>
          <span className="text-[11px] text-fg-subtle">— fires when {s.reads}.</span>
        </div>
      )}
    </div>
  );
}

interface Draft extends BaseRuleDraft {
  metric: string;
  agg: MetricConditionAgg;
  window: string;
}

function draftFromRule(rule: AlertRule | null, mapping: MetricMapping): Draft {
  const firstMetric = Object.keys(mapping)[0] ?? "";
  const query = rule?.condition?.query;
  const metricQuery = query && query.kind === "metric" ? query : null;
  return {
    ...baseDraftFromRule(rule),
    metric: metricQuery?.metric ?? firstMetric,
    agg: metricQuery?.agg ?? "avg",
    window: metricQuery?.window ?? "5m",
  };
}

/** "5m" → "5 minutes"; "0s" → "right away". */
function durationWords(d: string): string {
  if (d === "0s") return "right away";
  const m = /^(\d+)(s|m|h)$/.exec(d);
  if (!m) return d;
  const n = Number(m[1]);
  const unit = m[2] === "s" ? "second" : m[2] === "m" ? "minute" : "hour";
  return `for ${n} ${unit}${n === 1 ? "" : "s"}`;
}

const SEVERITY_WORDS: Record<string, string> = {
  critical: "Urgent — wake someone up",
  warning: "Important — look today",
  info: "Just so I know",
};

/**
 * A rule that uses anything the Basic form does not show opens in Advanced, so
 * editing it in Basic can never silently keep a setting nobody can see.
 */
function needsAdvanced(rule: AlertRule | null): boolean {
  if (!rule) return false;
  const q = rule.condition?.query as { agg?: string; window?: string } | undefined;
  return (
    (q?.agg ?? "avg") !== "avg" ||
    (q?.window ?? "5m") !== "5m" ||
    (rule.condition?.evaluateEvery ?? "1m") !== "1m" ||
    !!rule.condition?.warning ||
    !!rule.condition?.openIncident ||
    !!rule.escalation ||
    !rule.autoResolve ||
    (rule.channels ?? []).some((c) => !!c.template?.trim()) ||
    !!rule.description?.trim()
  );
}

interface AlertRuleSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  service: MonitoredService;
  /** null when creating */
  rule: AlertRule | null;
  /** extra rule labels — e.g. the application a rule was created from */
  extraLabels?: Record<string, string>;
  onSaved?: (rule: AlertRule) => void;
}

export function AlertRuleSheet({
  open,
  onOpenChange,
  service,
  rule,
  extraLabels,
  onSaved,
}: AlertRuleSheetProps) {
  const mapping = useMemo(() => service.scrape?.mapping ?? {}, [service.scrape]);
  const metricKeys = Object.keys(mapping);

  const [draft, setDraft] = useState<Draft>(() => draftFromRule(rule, mapping));
  const [preview, setPreview] = useState<AlertRulePreview | null>(null);
  /** which channel's template the palette/preview is aimed at */
  const [activeChannel, setActiveChannel] = useState<number | null>(null);
  /** the "what can I alert on?" list — closed by default, it is reference material */
  const [catalogOpen, setCatalogOpen] = useState(false);
  /** Basic = one sentence + who to tell; Advanced = every setting. Per form, never global. */
  const [mode, setMode] = useState<"basic" | "advanced">(() => (needsAdvanced(rule) ? "advanced" : "basic"));
  const [copyOpen, setCopyOpen] = useState(false);

  const create = useCreateAlertRule();
  const update = useUpdateAlertRule();
  const previewRule = usePreviewAlertRule();
  const channelSources = useChannelSources();

  useEffect(() => {
    if (open) {
      setDraft(draftFromRule(rule, mapping));
      setPreview(null);
      setActiveChannel(null);
      setMode(needsAdvanced(rule) ? "advanced" : "basic");
    }
    // mapping identity changes on every service refetch — key off the rule only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rule]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  // The metric's value RIGHT NOW, read as soon as a metric is picked — the one
  // number that settles "is this 0–1 or 0–100" without reading any docs.
  const livePreview = usePreviewAlertRule();
  const [live, setLive] = useState<{ key: string; value: number | null; error: string | null } | null>(null);
  const liveKey = `${service.id}:${draft.metric}:${draft.agg}:${draft.window}`;
  useEffect(() => {
    if (!open || !draft.metric) return;
    const key = liveKey;
    const timer = setTimeout(() => {
      livePreview
        .mutateAsync({
          name: "Current value",
          condition: {
            query: { kind: "metric", serviceId: service.id, metric: draft.metric, agg: draft.agg, window: draft.window },
            operator: ">",
            threshold: 0,
            forDuration: "0s",
            evaluateEvery: "1m",
          },
        })
        .then((r) => setLive({ key, value: r.value, error: r.error }))
        .catch(() => setLive({ key, value: null, error: "could not be read" }));
    }, 400);
    return () => clearTimeout(timer);
    // livePreview is stable per mount; the key covers everything the read depends on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, liveKey]);
  const liveNow = live?.key === liveKey ? live : null;

  const thresholdValue = Number(draft.threshold);
  const thresholdValid = draft.threshold.trim() !== "" && Number.isFinite(thresholdValue);

  // What the selected metric is, in words — and what values it can take once the
  // aggregate is applied, which is what makes the threshold check below honest.
  const guide = useMemo(
    () => (draft.metric ? describeMetric(draft.metric, mapping[draft.metric], service) : null),
    [draft.metric, mapping, service],
  );
  const aggRange = guide ? rangeForAgg(guide, draft.agg) : null;
  /** an unreachable threshold is a rule that fires forever or never — say so now */
  /** how the threshold is typed: a 0–1 share becomes a percentage, every box gets its unit */
  const scale = thresholdScale(guide, draft.agg);
  const shownThreshold = Number(toShown(draft.threshold, scale));
  // checked in SHOWN units, so the sentence talks about the same numbers the user typed
  const rangeWarning = thresholdValid
    ? thresholdWarning(scale.factor === 1 ? aggRange : scale.shownRange, draft.operator, shownThreshold)
    : null;

  const applySuggestion = (g: MetricGuide) => {
    if (!g.suggestion) return;
    const s = g.suggestion;
    set({
      metric: g.key,
      agg: s.agg,
      window: s.window,
      operator: s.operator,
      threshold: String(s.threshold),
      forDuration: s.forDuration,
    });
    setPreview(null);
  };
  /** a Basic rule needs no name typed: the sentence IS the name */
  const autoName = `${service.name}: ${metricLabel(draft.metric, mapping[draft.metric])} ${OPERATOR_WORDS[draft.operator]} ${
    toShown(draft.threshold, scale) || "?"
  }${scale.suffix ? ` ${scale.suffix}` : ""}`.slice(0, 120);
  const currentShown =
    liveNow?.value !== null && liveNow?.value !== undefined ? Number(toShown(String(liveNow.value), scale)) : null;
  const meant = thresholdValid ? didYouMean(shownThreshold, scale, liveNow?.value ?? null) : null;
  const scaleBelow = (
    <div className="space-y-1">
      <p className="text-[11px] text-muted-foreground">
        Right now:{" "}
        {!draft.metric ? (
          "—"
        ) : !liveNow ? (
          <span className="inline-flex items-center gap-1">
            <Loader2 className="size-3 animate-spin" /> reading…
          </span>
        ) : currentShown !== null ? (
          <b className="tabular-nums text-foreground">
            {Number(currentShown.toFixed(4))}
            {scale.suffix ? ` ${scale.suffix}` : ""}
          </b>
        ) : (
          <span>no value yet{liveNow.error ? ` (${liveNow.error})` : ""}</span>
        )}
      </p>
      {meant !== null && (
        <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-warn">
          <AlertTriangle className="size-3" />
          {scale.shownRange?.max === 100
            ? `This box is a percentage — ${shownThreshold} means ${shownThreshold}%, not ${Number((shownThreshold * 100).toFixed(4))}%.`
            : `It reads ${currentShown} right now, so it looks like a 0–1 number.`}
          <button
            type="button"
            className="underline underline-offset-2 hover:text-foreground"
            onClick={() => set({ threshold: toStored(String(meant), scale) })}
          >
            Use {meant}
            {scale.suffix ? ` ${scale.suffix}` : ""}
          </button>
        </p>
      )}
    </div>
  );

  const canSave =
    baseDraftValid({ ...draft, name: draft.name.trim() || autoName }) &&
    !!draft.metric &&
    metricKeys.includes(draft.metric) &&
    !create.isPending &&
    !update.isPending;

  function buildBody(): CreateAlertRuleInput {
    return {
      name: draft.name.trim() || autoName,
      description: draft.description.trim(),
      severity: draft.severity,
      enabled: draft.enabled,
      autoResolve: draft.autoResolve,
      condition: {
        query: {
          kind: "metric",
          serviceId: service.id,
          metric: draft.metric,
          agg: draft.agg,
          window: draft.window,
        },
        ...baseConditionExtras(draft),
        operator: draft.operator,
        threshold: thresholdValue,
        forDuration: draft.forDuration,
        evaluateEvery: draft.evaluateEvery,
      },
      ...baseRuleBody(draft),
      // labels tie the rule to the service: the service timeline correlates on
      // `service`, the rules list filters on `serviceId`
      labels: {
        ...(rule?.labels ?? {}),
        service: service.slug,
        serviceId: service.id,
        env: String(service.env),
        ...(service.team ? { team: service.team } : {}),
        ...(extraLabels ?? {}),
      },
    };
  }

  async function runPreview(channelIndex: number | null) {
    const template =
      channelIndex !== null ? draft.channels[channelIndex]?.template?.trim() || undefined : undefined;
    if (!thresholdValid) {
      toast.error("Set a threshold first.");
      return;
    }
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
      toast.error(apiErrorText(err, "Preview failed"));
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
      toast.error(apiErrorText(err, "Failed to save the alert rule"));
    }
  }

  const busy = create.isPending || update.isPending;

  const conditionSummary = `Tell me when ${metricLabel(draft.metric, mapping[draft.metric]) || "the metric"} (${
    draft.agg
  } over ${draft.window}) ${OPERATOR_WORDS[draft.operator]} ${toShown(draft.threshold, scale) || "?"}${
    scale.suffix ? ` ${scale.suffix}` : ""
  } ${durationWords(draft.forDuration)}`;

  const evaluateButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-7 shrink-0 text-xs"
      onClick={() => runPreview(activeChannel)}
      disabled={previewRule.isPending || !thresholdValid || !draft.metric}
    >
      {previewRule.isPending ? <Loader2 className="mr-1 size-3 animate-spin" /> : <Wand2 className="mr-1 size-3" />}
      Check it now
    </Button>
  );

  return (
    <RuleSheet open={open} onOpenChange={onOpenChange}>
      <RuleSheetContent
        side="right"
        className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>{rule ? "Edit alert rule" : "New alert rule"}</SheetTitle>
          <SheetDescription>
            Fires when a metric {service.name} collects crosses your threshold, then notifies the
            connectors you pick.
          </SheetDescription>
          <div className="mt-2 inline-flex w-fit rounded-md border border-border bg-muted/50 p-0.5 text-xs">
            {(["basic", "advanced"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn(
                  "rounded px-2.5 py-1 transition-colors",
                  mode === m ? "bg-card font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {m === "basic" ? "Basic" : "Advanced"}
              </button>
            ))}
          </div>
        </SheetHeader>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 sm:px-6">
          {metricKeys.length === 0 && (
            <div className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>This service maps no metrics yet — map one before building a rule.</span>
            </div>
          )}

          {mode === "basic" ? (
            <div className={sectionCls}>
              <RuleSectionHeader title="What should we watch?" actions={evaluateButton} />
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="text-muted-foreground">Tell me when</span>
                <Select
                  value={draft.metric}
                  onValueChange={(v) => {
                    set({ metric: v ?? draft.metric });
                    setPreview(null);
                  }}
                  disabled={metricKeys.length === 0}
                >
                  <SelectTrigger className="h-8 w-auto min-w-40 text-[13px]">
                    <SelectValue placeholder="pick something" />
                  </SelectTrigger>
                  <SelectContent>
                    {metricKeys.map((k) => (
                      <SelectItem key={k} value={k}>
                        {metricLabel(k, mapping[k])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={draft.operator} onValueChange={(v) => set({ operator: (v as AlertOperator) ?? ">" })}>
                  <SelectTrigger className="h-8 w-auto text-[13px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ALERT_OPERATORS.map((o) => (
                      <SelectItem key={o} value={o}>
                        {OPERATOR_WORDS[o]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <ScaledInput
                  className="h-8 w-32"
                  value={toShown(draft.threshold, scale)}
                  suffix={scale.suffix}
                  placeholder={scale.suffix === "%" ? "80" : "100"}
                  onChange={(v) => set({ threshold: toStored(v, scale) })}
                />
                <Select value={draft.forDuration} onValueChange={(v) => set({ forDuration: v ?? "0s" })}>
                  <SelectTrigger className="h-8 w-auto text-[13px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FOR_DURATIONS.map((d) => (
                      <SelectItem key={d} value={d}>
                        {durationWords(d)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className={helpCls}>
                {draft.forDuration === "0s"
                  ? "You are told the first time it happens."
                  : `It has to stay that way ${durationWords(draft.forDuration)} before you are told, so a short blip stays quiet.`}{" "}
                Values are averaged over the last 5 minutes. {scale.hint}
              </p>
              {scaleBelow}

              {guide && (
                <MetricGuideCard
                  guide={guide}
                  agg={draft.agg}
                  expr={mapping[draft.metric]?.expr}
                  onUseSuggestion={() => applySuggestion(guide)}
                />
              )}
              {rangeWarning && (
                <div className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  <span>{rangeWarning}</span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className={fieldCls}>
                  <Label className={lblCls}>How urgent is it?</Label>
                  <Select value={draft.severity} onValueChange={(v) => set({ severity: (v as Draft["severity"]) ?? "warning" })}>
                    <SelectTrigger className="text-[13px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SEVERITIES.map((sv) => (
                        <SelectItem key={sv} value={sv}>
                          {SEVERITY_WORDS[sv] ?? sv}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className={fieldCls}>
                  <Label className={lblCls}>Name (optional)</Label>
                  <Input
                    className="text-[13px]"
                    value={draft.name}
                    placeholder={autoName}
                    onChange={(e) => set({ name: e.target.value })}
                  />
                </div>
              </div>

              {preview && (
                <RulePreviewCard
                  preview={preview}
                  channelLabel={
                    activeChannel !== null ? channelSources.name(draft.channels[activeChannel]?.sourceId ?? "") : null
                  }
                />
              )}
            </div>
          ) : (
            <>
          {/* ── Identity ── */}
          <div className={sectionCls}>
            <RuleSectionHeader
              title="Rule"
              meta={<StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>}
            />
            <RuleIdentityFields draft={draft} onChange={set} />
          </div>

          {/* ── Condition ── */}
          <div className={sectionCls}>
            <RuleSectionHeader
              title="Condition"
              meta="metric"
              actions={evaluateButton}
            />
            <p className="truncate rounded-md border border-border bg-card px-2.5 py-1.5 tabular-nums text-xs text-muted-foreground">
              {conditionSummary}
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>Metric</Label>
                <Select
                  value={draft.metric}
                  onValueChange={(v) => set({ metric: v ?? draft.metric })}
                  disabled={metricKeys.length === 0}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Metric" />
                  </SelectTrigger>
                  <SelectContent>
                    {metricKeys.map((k) => (
                      <SelectItem key={k} value={k}>
                        {metricLabel(k, mapping[k])}
                        <span className="ml-1.5 tabular-nums text-[11px] text-fg-subtle">{k}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className={fieldCls}>
                <Label className={lblCls}>Aggregate</Label>
                <Select
                  value={draft.agg}
                  onValueChange={(v) => set({ agg: (v as MetricConditionAgg) ?? "avg" })}
                >
                  <SelectTrigger className="tabular-nums text-xs">
                    <SelectValue placeholder="Aggregate" />
                  </SelectTrigger>
                  <SelectContent>
                    {METRIC_CONDITION_AGGS.map((a) => (
                      <SelectItem key={a} value={a}>
                        {a}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className={helpCls}>{AGG_HELP[draft.agg]}</p>
              </div>
            </div>

            {/* ── What this metric actually is ──
                The picker used to show a key and nothing else, which only works
                if you already know that `up` is a 0/1 flag rather than a
                percentage. */}
            {guide && (
              <MetricGuideCard
                guide={guide}
                agg={draft.agg}
                expr={mapping[draft.metric]?.expr}
                onUseSuggestion={() => applySuggestion(guide)}
              />
            )}

            <div className="grid grid-cols-3 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>Over</Label>
                <Select value={draft.window} onValueChange={(v) => set({ window: v ?? "5m" })}>
                  <SelectTrigger className="tabular-nums text-xs">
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
              <RuleThresholdFields allowWarning draft={draft} onChange={set} scale={scale} below={scaleBelow} />
            </div>

            {/* A threshold outside the metric's range is not a strict rule — it is
                a rule with only one possible answer, and it never resolves. */}
            {rangeWarning && (
              <div className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{rangeWarning}</span>
              </div>
            )}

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

          {/* ── Every metric this service collects, explained ──
              Reference material, so it is collapsed: picking a row is the same as
              picking it in the dropdown, with the reasoning visible first. */}
          {metricKeys.length > 0 && (
            <div className="rounded-lg border border-border bg-elev-2">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left transition-colors duration-200 hover:text-foreground"
                onClick={() => setCatalogOpen((v) => !v)}
              >
                {catalogOpen ? (
                  <ChevronDown className="size-3.5 text-fg-subtle" />
                ) : (
                  <ChevronRight className="size-3.5 text-fg-subtle" />
                )}
                <span className="text-[13px] font-medium text-foreground">What can I alert on?</span>
                <span className="ml-auto tabular-nums text-[11px] text-fg-subtle">
                  {metricKeys.length} metrics on {service.name}
                </span>
              </button>
              {catalogOpen && (
                <div className="space-y-2 border-t border-border px-3.5 py-3">
                  {metricKeys.map((k) => {
                    const g = describeMetric(k, mapping[k], service);
                    const selected = k === draft.metric;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          set({ metric: k });
                          setPreview(null);
                        }}
                        className={cn(
                          "block w-full rounded-md border px-3 py-2 text-left transition-colors duration-200",
                          selected
                            ? "border-border-strong bg-elev-3"
                            : "border-border bg-card hover:bg-elev-3",
                        )}
                      >
                        <MetricGuideBody guide={g} agg={null} expr={mapping[k]?.expr} />
                      </button>
                    );
                  })}
                  <p className={helpCls}>
                    These are the metrics this service&apos;s scrape is configured to record. To
                    watch something else, add it under Edit metrics first.
                  </p>
                </div>
              )}
            </div>
          )}
            </>
          )}

          {/* ── Channels ── */}
          <RuleNotifyEditor
            draft={draft}
            onChange={set}
            activeChannel={activeChannel}
            onActiveChannel={setActiveChannel}
            onPreview={(i) => runPreview(i)}
            previewing={previewRule.isPending}
          />

          {/* ── Escalation + behaviour ── */}
          {rule && <RuleTransitionsStrip ruleId={rule.id} />}
          {mode === "advanced" ? (
            <RuleBehaviourEditor
              draft={draft}
              onChange={set}
              autoResolveLabel="Auto-resolve when the metric returns below the threshold"
            />
          ) : (
            <p className={helpCls}>
              The alert clears by itself once things are back to normal. Escalation, an earlier warning, incidents and
              message templates are under Advanced.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <Bell className="size-3.5 text-fg-subtle" />
            Tagged
            <Pill className="tabular-nums text-[11px]">service={service.slug}</Pill>
            <StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>
          </div>
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t border-border px-4 py-4 sm:px-6">
          {rule && (
            <Button variant="outline" className="mr-auto" onClick={() => setCopyOpen(true)}>
              <Copy className="size-3.5" /> Copy to other services
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!canSave}>
            {busy ? "Saving…" : rule ? "Save rule" : "Create rule"}
          </Button>
        </SheetFooter>
      </RuleSheetContent>
      {rule && copyOpen && <CopyRuleDialog rule={rule} open={copyOpen} onOpenChange={setCopyOpen} />}
    </RuleSheet>
  );
}
