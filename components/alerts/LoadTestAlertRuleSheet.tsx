"use client";

// K6_TESTING L3 — an alert rule over performance test runs: a run failed, or the
// latest run of one test was too slow, too error-prone, or slower than its baseline.
//
// The check decides what the number means, so the comparison is not asked for:
// every one of them is "more than". Identity, timing, channels and behaviour are
// the shared rule pieces (`rule-shared`).

import { useState } from "react";
import { Gauge, Loader2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { RuleSheet, RuleSheetContent } from "@/components/alerts/rule-sheet-frame";
import { Notice, Pill, StatusPill } from "@/components/ops";
import { apiErrorText } from "@/lib/api";
import { toast } from "@/components/api/toast";
import { useCreateAlertRule, usePreviewAlertRule, useUpdateAlertRule } from "@/hooks/api/useAlerts";
import { useLoadTests } from "@/hooks/api/useLoadTests";
import type { AlertRule, AlertRulePreview, CreateAlertRuleInput, LoadTestAlertCheck } from "@/lib/api/endpoints/alerts";
import {
  RuleBehaviourEditor,
  RuleIdentityFields,
  RuleNotifyEditor,
  RulePreviewCard,
  RuleSectionHeader,
  RuleTimingFields,
  RuleTransitionsStrip,
  baseConditionExtras,
  baseDraftFromRule,
  baseDraftValid,
  baseRuleBody,
  fieldCls,
  lblCls,
  sectionCls,
  severityStatus,
  useChannelSources,
  type BaseRuleDraft,
} from "@/components/alerts/rule-shared";

const CHECKS: Record<LoadTestAlertCheck, { label: string; unit: string; threshold: string; needsTest: boolean; says: string }> = {
  "run-failure": {
    label: "A run failed",
    unit: "runs",
    threshold: "0",
    needsTest: false,
    says: "Counts runs that failed, crossed a threshold or timed out inside the window.",
  },
  p95: {
    label: "Latest run's p95 is above",
    unit: "ms",
    threshold: "500",
    needsTest: true,
    says: "Reads the most recent run that produced a result — it stays in breach until a better run replaces it.",
  },
  "error-rate": {
    label: "Latest run's error rate is above",
    unit: "%",
    threshold: "1",
    needsTest: true,
    says: "Reads the most recent run that produced a result — it stays in breach until a better run replaces it.",
  },
  regression: {
    label: "Latest run is slower than the baseline by more than",
    unit: "%",
    threshold: "20",
    needsTest: true,
    says: "Compares p95 with the test's baseline run. A test with no baseline cannot be evaluated, and the rule says so rather than reading as fine.",
  },
};

const WINDOWS = ["1h", "6h", "24h", "7d"];
const ANY_TEST = "__any__";

interface Draft extends BaseRuleDraft {
  check: LoadTestAlertCheck;
  testId: string;
  window: string;
}

function draftFromRule(rule: AlertRule | null, presetTestId: string | undefined): Draft {
  const query = rule?.condition?.query;
  const loadtest = query?.kind === "loadtest" ? query : null;
  const check = loadtest?.check ?? (presetTestId ? "regression" : "run-failure");
  return {
    ...baseDraftFromRule(rule, { threshold: CHECKS[check].threshold, severity: "warning" }),
    check,
    testId: loadtest?.testId ?? presetTestId ?? "",
    window: loadtest?.window ?? "24h",
    // a run count has no scale to warn on, and the latest-run checks move once per run
    warningEnabled: false,
    warningThreshold: "",
  };
}

export function LoadTestAlertRuleSheet({
  open,
  onOpenChange,
  rule,
  testId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null when creating */
  rule: AlertRule | null;
  /** creating from a test's own page */
  testId?: string;
  onSaved?: (rule: AlertRule) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFromRule(rule, testId));
  const [preview, setPreview] = useState<AlertRulePreview | null>(null);
  const [activeChannel, setActiveChannel] = useState<number | null>(null);

  const tests = useLoadTests({ limit: 100 }).data?.items ?? [];
  const create = useCreateAlertRule();
  const update = useUpdateAlertRule();
  const previewRule = usePreviewAlertRule();
  const channelSources = useChannelSources();

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const meta = CHECKS[draft.check];
  const test = tests.find((t) => t.id === draft.testId);
  const missingTest = meta.needsTest && !draft.testId;
  const noBaseline = draft.check === "regression" && !!test && !test.baselineRunId;
  const canSave = baseDraftValid(draft) && !missingTest && !create.isPending && !update.isPending;

  function buildBody(): CreateAlertRuleInput {
    return {
      name: draft.name.trim(),
      description: draft.description.trim(),
      severity: draft.severity,
      enabled: draft.enabled,
      autoResolve: draft.autoResolve,
      condition: {
        ...baseConditionExtras(draft),
        query: {
          kind: "loadtest",
          check: draft.check,
          ...(draft.testId ? { testId: draft.testId } : {}),
          ...(draft.check === "run-failure" ? { window: draft.window } : {}),
        },
        operator: ">",
        threshold: Number(draft.threshold),
        forDuration: draft.forDuration,
        evaluateEvery: draft.evaluateEvery,
      },
      ...baseRuleBody(draft),
      labels: { ...(rule?.labels ?? {}), loadtest: draft.check, ...(test ? { test: test.name } : {}) },
    };
  }

  async function runPreview(channelIndex: number | null) {
    if (missingTest) {
      toast.error("Pick the test this rule reads.");
      return;
    }
    const template = channelIndex !== null ? draft.channels[channelIndex]?.template?.trim() || undefined : undefined;
    try {
      const body = buildBody();
      setPreview(
        await previewRule.mutateAsync({
          name: body.name || "Untitled rule",
          description: body.description,
          severity: body.severity,
          condition: body.condition,
          labels: body.labels,
          template,
        }),
      );
      setActiveChannel(channelIndex);
    } catch (err) {
      toast.error(apiErrorText(err, "Preview failed"));
    }
  }

  async function save() {
    try {
      const body = buildBody();
      const saved = rule ? await update.mutateAsync({ id: rule.id, body }) : await create.mutateAsync(body);
      toast.success(rule ? "Alert rule updated" : "Alert rule created");
      onSaved?.(saved);
      onOpenChange(false);
    } catch (err) {
      toast.error(apiErrorText(err, "Failed to save the alert rule"));
    }
  }

  const busy = create.isPending || update.isPending;
  const subject = test ? `"${test.name}"` : meta.needsTest ? "a test" : "any test";
  const summary =
    draft.check === "run-failure"
      ? `more than ${draft.threshold || "?"} failed run${draft.threshold === "0" ? "" : "s"} of ${subject} in ${draft.window}`
      : `${meta.label.toLowerCase()} ${draft.threshold || "?"}${meta.unit} — ${subject}`;

  return (
    <RuleSheet open={open} onOpenChange={onOpenChange}>
      <RuleSheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>{rule ? "Edit performance test rule" : "New performance test rule"}</SheetTitle>
          <SheetDescription>
            Fires on what performance test runs recorded. It does not start a run — schedule one with a workflow, or gate a
            pipeline with a step.
          </SheetDescription>
        </SheetHeader>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className={sectionCls}>
            <RuleSectionHeader title="Rule" meta={<StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>} />
            <RuleIdentityFields draft={draft} onChange={set} namePlaceholder="Checkout load test regressed" />
          </div>

          <div className={sectionCls}>
            <RuleSectionHeader
              title="Condition"
              meta="performance test"
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 shrink-0 text-xs"
                  onClick={() => runPreview(activeChannel)}
                  disabled={previewRule.isPending || missingTest}
                >
                  {previewRule.isPending ? <Loader2 className="mr-1 size-3 animate-spin" /> : <Wand2 className="mr-1 size-3" />}
                  Evaluate now
                </Button>
              }
            />
            <p className="truncate rounded-md border border-border bg-elev-2 px-2.5 py-1.5 tabular-nums text-xs text-muted-foreground">{summary}</p>

            <div className={fieldCls}>
              <Label className={lblCls}>Test</Label>
              <Select value={draft.testId || ANY_TEST} onValueChange={(v) => set({ testId: !v || v === ANY_TEST ? "" : v })}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue>
                    {(v: string) => (v === ANY_TEST ? (meta.needsTest ? "Select a test" : "Every test") : (tests.find((t) => t.id === v)?.name ?? "A test that no longer exists"))}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {!meta.needsTest && (
                    <SelectItem value={ANY_TEST} className="text-xs">
                      Every test
                    </SelectItem>
                  )}
                  {tests.map((t) => (
                    <SelectItem key={t.id} value={t.id} className="text-xs">
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className={fieldCls}>
              <Label className={lblCls}>Fire when</Label>
              <Select
                value={draft.check}
                onValueChange={(v) => {
                  const check = (v ?? "run-failure") as LoadTestAlertCheck;
                  // each check measures something else, so the old number means nothing for the new one
                  set({ check, threshold: CHECKS[check].threshold });
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue>{(v: LoadTestAlertCheck) => CHECKS[v]?.label ?? v}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CHECKS) as LoadTestAlertCheck[]).map((check) => (
                    <SelectItem key={check} value={check} className="text-xs">
                      {CHECKS[check].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-fg-subtle">{meta.says}</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>{draft.check === "run-failure" ? "More than" : "Above"}</Label>
                <div className="flex items-center gap-2">
                  <Input className="h-8 text-xs tabular-nums" inputMode="decimal" value={draft.threshold} onChange={(e) => set({ threshold: e.target.value })} />
                  <span className="shrink-0 text-xs text-fg-subtle">{meta.unit}</span>
                </div>
              </div>
              {draft.check === "run-failure" && (
                <div className={fieldCls}>
                  <Label className={lblCls}>In the last</Label>
                  <Select value={draft.window} onValueChange={(v) => set({ window: v ?? "24h" })}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WINDOWS.map((w) => (
                        <SelectItem key={w} value={w} className="text-xs">
                          {w}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {noBaseline && (
              <Notice tone="warn">
                &ldquo;{test?.name}&rdquo; has no baseline run. Until one is chosen (on a run&apos;s page → Use as baseline) this rule
                cannot be evaluated, and it will report an evaluation error rather than staying quiet.
              </Notice>
            )}

            <RuleTimingFields draft={draft} onChange={set} />

            {preview && (
              <RulePreviewCard
                preview={preview}
                channelLabel={activeChannel !== null ? channelSources.name(draft.channels[activeChannel]?.sourceId ?? "") : null}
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
          <RuleBehaviourEditor draft={draft} onChange={set} autoResolveLabel="Auto-resolve when a later run is back within the limit" />

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <Gauge className="size-3.5 text-fg-subtle" />
            Tagged
            <Pill className="tabular-nums text-[11px]">loadtest={draft.check}</Pill>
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
