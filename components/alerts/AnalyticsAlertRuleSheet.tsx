"use client";

// PLAN_12 D6 §21 — an alert over the analytics semantic layer.
//
// The rule IS a query model. A threshold on "revenue this hour" is the same
// object a chart sends, resolved by the same planner and executed by the same
// read-only proxy — so there is no second query language to learn, and no
// second engine to keep honest. The dataset names the data source, which is why
// this editor never asks for a connection.
//
// `compare` is what makes it more than a level check: it re-runs the same model
// over the preceding window and compares, which is §21's "percentage change"
// with no extra machinery. There is deliberately no anomaly option — the honest
// version needs a baseline model, and a fabricated one fires on noise until
// everyone mutes it.
//
// Everything that is not the condition — identity, threshold, timing, channels,
// templates, escalation — comes from `rule-shared`, the same pieces the metric
// and telemetry editors use.

import { useEffect, useMemo, useState } from "react";
import { Bell, Loader2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { RuleSheet, RuleSheetContent } from "@/components/alerts/rule-sheet-frame";
import { toast } from "@/components/api/toast";
import { Pill, StatusPill } from "@/components/ops";
import { apiErrorText } from "@/lib/api";
import { useCreateAlertRule, usePreviewAlertRule, useUpdateAlertRule } from "@/hooks/api/useAlerts";
import { useSemanticFields } from "@/hooks/api/useAnalytics";
import { useDatasets } from "@/hooks/api/useDatasets";
import type {
  AlertRule,
  AlertRulePreview,
  CreateAlertRuleInput,
} from "@/lib/api/endpoints/alerts";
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
  RuleSectionHeader,
  fieldCls,
  helpCls,
  lblCls,
  sectionCls,
  severityStatus,
  useChannelSources,
  type BaseRuleDraft,
} from "@/components/alerts/rule-shared";

/** s/m/h is the alerts module's whole duration vocabulary — a day is 24h here. */
const WINDOWS = ["15m", "1h", "6h", "24h"];

const AGGS = ["sum", "count", "count_distinct", "avg", "min", "max", "median"] as const;
type Agg = (typeof AGGS)[number];

const COMPARE_LABEL = {
  none: "the value itself",
  percent: "% change vs the previous period",
  absolute: "change vs the previous period",
} as const;

type Compare = keyof typeof COMPARE_LABEL;

interface Draft extends BaseRuleDraft {
  datasetId: string;
  metric: string;
  agg: Agg | "";
  timeField: string;
  window: string;
  compare: Compare;
}

/** Prefill — e.g. the dataset a person was exploring when they clicked "alert on this". */
export interface AnalyticsAlertPreset {
  datasetId?: string;
  metric?: string;
  name?: string;
  labels?: Record<string, string>;
  agg?: Agg;
  timeField?: string;
  window?: string;
  compare?: Compare;
  operator?: BaseRuleDraft["operator"];
  threshold?: string;
  description?: string;
}

function draftFromRule(rule: AlertRule | null, preset?: AnalyticsAlertPreset): Draft {
  const query = rule?.condition?.query;
  const analytics = query?.kind === "analytics" ? query : null;
  return {
    ...baseDraftFromRule(rule, {
      name: preset?.name,
      operator: preset?.operator,
      threshold: preset?.threshold,
    }),
    description: rule?.description ?? preset?.description ?? "",
    datasetId: analytics?.datasetId ?? preset?.datasetId ?? "",
    metric: analytics?.metric ?? preset?.metric ?? "",
    agg: (analytics?.agg as Agg | undefined) ?? preset?.agg ?? "",
    timeField: analytics?.timeField ?? preset?.timeField ?? "",
    window: analytics?.window ?? preset?.window ?? "1h",
    compare: (analytics?.compare as Compare | undefined) ?? preset?.compare ?? "none",
  };
}

export function AnalyticsAlertRuleSheet({
  open,
  onOpenChange,
  rule,
  preset,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null when creating */
  rule: AlertRule | null;
  preset?: AnalyticsAlertPreset;
  onSaved?: (rule: AlertRule) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFromRule(rule, preset));
  const [preview, setPreview] = useState<AlertRulePreview | null>(null);
  const [activeChannel, setActiveChannel] = useState<number | null>(null);

  const create = useCreateAlertRule();
  const update = useUpdateAlertRule();
  const previewRule = usePreviewAlertRule();
  const channelSources = useChannelSources();

  const datasets = useDatasets();
  const fields = useSemanticFields(draft.datasetId);

  const { metrics, dateFields } = useMemo(() => {
    const items = fields.data?.items ?? [];
    return {
      metrics: items.filter((f) => f.kind === "metric"),
      // only a date or datetime dimension can carry a window — the planner
      // refuses anything else rather than pretending
      dateFields: items.filter(
        (f) => f.kind === "dimension" && (f.semanticType === "date" || f.semanticType === "datetime"),
      ),
    };
  }, [fields.data]);

  useEffect(() => {
    if (open) {
      setDraft(draftFromRule(rule, preset));
      setPreview(null);
      setActiveChannel(null);
    }
    // the preset object is rebuilt by the caller on every render — key off the
    // rule, the same way the metric and telemetry sheets do
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rule]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const thresholdValue = Number(draft.threshold);
  const thresholdValid = draft.threshold.trim() !== "" && Number.isFinite(thresholdValue);
  // The server refuses both of these too; catching them here means the person
  // finds out while they are still looking at the control that fixes it.
  const windowNeedsField = !!draft.window && !draft.timeField;
  const compareNeedsWindow = draft.compare !== "none" && !draft.window;
  const conditionValid =
    !!draft.datasetId && !!draft.metric && !windowNeedsField && !compareNeedsWindow;
  const canSave =
    baseDraftValid(draft) && conditionValid && !create.isPending && !update.isPending;

  function buildBody(): CreateAlertRuleInput {
    return {
      name: draft.name.trim(),
      description: draft.description.trim(),
      severity: draft.severity,
      enabled: draft.enabled,
      autoResolve: draft.autoResolve,
      condition: {
        query: {
          kind: "analytics",
          datasetId: draft.datasetId,
          metric: draft.metric,
          ...(draft.agg ? { agg: draft.agg } : {}),
          ...(draft.timeField ? { timeField: draft.timeField } : {}),
          ...(draft.window ? { window: draft.window } : {}),
          compare: draft.compare,
        },
        ...baseConditionExtras(draft),
        operator: draft.operator,
        threshold: thresholdValue,
        forDuration: draft.forDuration,
        evaluateEvery: draft.evaluateEvery,
      },
      ...baseRuleBody(draft),
      labels: {
        ...(rule?.labels ?? {}),
        analytics: "dataset",
        datasetId: draft.datasetId,
        ...(preset?.labels ?? {}),
      },
    };
  }

  async function runPreview(channelIndex: number | null) {
    if (!thresholdValid) {
      toast.error("Set a threshold first.");
      return;
    }
    if (!conditionValid) {
      toast.error(
        windowNeedsField
          ? "Pick the date field the window is measured on."
          : "Pick a dataset and a metric first.",
      );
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
  const metricLabel = metrics.find((m) => m.key === draft.metric)?.label ?? (draft.metric || "metric");
  const measured =
    draft.compare === "none"
      ? metricLabel
      : `${metricLabel} ${draft.compare === "percent" ? "% change" : "change"}`;
  const conditionSummary = `${measured}${draft.window ? ` over ${draft.window}` : ""} ${
    draft.operator
  } ${draft.threshold || "?"}${draft.forDuration !== "0s" ? ` for ${draft.forDuration}` : ""}`;

  return (
    <RuleSheet open={open} onOpenChange={onOpenChange}>
      <RuleSheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>{rule ? "Edit alert rule" : "New analytics alert"}</SheetTitle>
          <SheetDescription>
            Watches one metric from a dataset&apos;s semantic layer. It asks the same question a chart does,
            through the same planner — so no SQL is written here and nothing new reaches your database.
          </SheetDescription>
        </SheetHeader>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className={sectionCls}>
            <RuleSectionHeader
              title="Rule"
              meta={<StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>}
            />
            <RuleIdentityFields draft={draft} onChange={set} namePlaceholder="Revenue dropped" />
          </div>

          <div className={sectionCls}>
            <RuleSectionHeader
              title="Condition"
              meta="analytics"
              actions={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 text-xs"
                onClick={() => runPreview(activeChannel)}
                disabled={previewRule.isPending || !thresholdValid || !conditionValid}
              >
                {previewRule.isPending ? (
                  <Loader2 className="mr-1 size-3 animate-spin" />
                ) : (
                  <Wand2 className="mr-1 size-3" />
                )}
                Evaluate now
              </Button>
              }
            />
            <p className="truncate rounded-md border border-border bg-elev-2 px-2.5 py-1.5 tabular-nums text-xs text-muted-foreground">
              {conditionSummary}
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>Dataset</Label>
                <Select
                  value={draft.datasetId}
                  onValueChange={(v) => set({ datasetId: v ?? "", metric: "", timeField: "" })}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Pick a dataset" />
                  </SelectTrigger>
                  <SelectContent>
                    {(datasets.data?.items ?? []).map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className={fieldCls}>
                <Label className={lblCls}>Metric</Label>
                <Select value={draft.metric} onValueChange={(v) => set({ metric: v ?? "" })}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder={draft.datasetId ? "Pick a metric" : "Pick a dataset first"} />
                  </SelectTrigger>
                  <SelectContent>
                    {metrics.map((m) => (
                      <SelectItem key={m.key} value={m.key}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className={helpCls}>
                  Fields a policy hides from you are not listed — and would be refused if they were.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>Aggregate as</Label>
                <Select value={draft.agg} onValueChange={(v) => set({ agg: (v as Agg) ?? "" })}>
                  <SelectTrigger className="tabular-nums text-xs">
                    <SelectValue placeholder="the field's own aggregation" />
                  </SelectTrigger>
                  <SelectContent>
                    {AGGS.map((a) => (
                      <SelectItem key={a} value={a}>
                        {a.replace(/_/g, " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className={fieldCls}>
                <Label className={lblCls}>Alert on</Label>
                <Select
                  value={draft.compare}
                  onValueChange={(v) => set({ compare: (v as Compare) ?? "none" })}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(COMPARE_LABEL) as Compare[]).map((c) => (
                      <SelectItem key={c} value={c}>
                        {COMPARE_LABEL[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>Date field</Label>
                <Select value={draft.timeField} onValueChange={(v) => set({ timeField: v ?? "" })}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder={dateFields.length ? "Pick a date field" : "none available"} />
                  </SelectTrigger>
                  <SelectContent>
                    {dateFields.map((f) => (
                      <SelectItem key={f.key} value={f.key}>
                        {f.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {windowNeedsField && (
                  <p className="text-[11px] text-warn">
                    A window needs a date field to measure it on, or it would quietly mean &quot;all
                    time&quot;.
                  </p>
                )}
              </div>
              <div className={fieldCls}>
                <Label className={lblCls}>Window</Label>
                <Select value={draft.window} onValueChange={(v) => set({ window: v ?? "" })}>
                  <SelectTrigger className="tabular-nums text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WINDOWS.map((w) => (
                      <SelectItem key={w} value={w}>
                        {w}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {compareNeedsWindow && (
                  <p className="text-[11px] text-warn">
                    Comparing against the previous period needs a window to compare.
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-border pt-3">
              <RuleThresholdFields allowWarning
                draft={draft}
                onChange={set}
                unit={draft.compare === "percent" ? "percent change" : undefined}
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
            autoResolveLabel="Auto-resolve when the metric comes back over the threshold"
          />

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <Bell className="size-3.5 text-fg-subtle" />
            Tagged
            <Pill className="tabular-nums text-[11px]">analytics=dataset</Pill>
            <StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>
          </div>
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t border-border px-4 py-4 sm:px-6">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button className="cta" onClick={save} disabled={!canSave}>
            {busy ? "Saving…" : rule ? "Save rule" : "Create rule"}
          </Button>
        </SheetFooter>
      </RuleSheetContent>
    </RuleSheet>
  );
}
